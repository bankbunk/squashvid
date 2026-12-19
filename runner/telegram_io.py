"""Fast Telegram MTProto downloader (up to 4 GB) & uploader (up to 2 GB) for Squash runner.

Uses Telethon in `receive_updates=False` mode (zero conflict with Vercel's Bot API webhook)
with multi-connection parallel DC chunk transfer, FloodWait/FileReference refresh handling,
FFmpeg thumbnail generation, and safe fallback to standard Telethon / Bot API transfers.
"""

from __future__ import annotations

import asyncio
import hashlib
import html
import json
import math
import os
import random
import re
import subprocess
import threading
import time
import urllib.parse
from dataclasses import dataclass
from typing import Any, Callable

import requests

from bunkr import sanitize_filename
from crypto_util import log_info, mask_value
from webhook import JobCancelledError

BOT_API_BASE = "https://api.telegram.org"
BOT_API_DL_LIMIT = 19 * 1024 * 1024   # 19 MiB (cloud Bot API hard cap is 20 MB)
BOT_API_UP_LIMIT = 48 * 1024 * 1024   # 48 MiB (cloud Bot API hard cap is 50 MB)
MTPROTO_UP_LIMIT = 2_000_000_000      # 2000 MB safe bot upload limit
PART_SIZE = 512 * 1024                # 512 KiB max MTProto file part

VIDEO_STREAM_EXTS = {".mp4", ".m4v", ".mov", ".webm", ".mkv"}

DownloadProgressFn = Callable[[float, str | None, int | None, str | None], None]
UploadProgressFn = Callable[[int, int, float], None]


def parse_telegram_url(url: str) -> tuple[str | None, int | None, str | None]:
    """Parse `telegram://<chat_id>/<message_id>?name=<filename>`."""
    try:
        u = urllib.parse.urlparse(url.strip())
        if u.scheme.lower() != "telegram":
            return None, None, None
        chat_id = (u.netloc or "").strip() or None
        seg = u.path.strip("/").split("/")[0] if u.path else ""
        msg_id = int(seg) if seg.isdigit() else None
        qs = urllib.parse.parse_qs(u.query)
        name = qs.get("name", [None])[0]
        return chat_id, msg_id, name
    except Exception:
        return None, None, None


def get_telegram_env() -> tuple[int, str, str, str]:
    """Return (api_id, api_hash, bot_token, owner_id) and mask all secrets from logs."""
    api_id_raw = (os.environ.get("TG_API_ID") or "").strip()
    api_hash = (os.environ.get("TG_API_HASH") or "").strip()
    bot_token = (os.environ.get("TG_BOT_TOKEN") or "").strip()
    owner_id = (os.environ.get("TG_OWNER_ID") or "").strip()
    mask_value(api_id_raw)
    mask_value(api_hash)
    mask_value(bot_token)
    mask_value(owner_id)
    api_id = int(api_id_raw) if api_id_raw.isdigit() else 0
    return api_id, api_hash, bot_token, owner_id


def resolve_telegram_recipients(
    tg_meta: dict[str, Any] | None = None,
    recipients: list[str] | tuple[str, ...] | None = None,
) -> list[str]:
    """Return deduplicated numeric target chat IDs. Never falls back to TG_OWNER_ID."""
    out: list[str] = []
    seen: set[str] = set()
    if recipients:
        for raw in recipients:
            cid = str(raw or "").strip()
            if cid.isdigit() and 5 <= len(cid) <= 16 and cid not in seen:
                seen.add(cid)
                mask_value(cid)
                out.append(cid)
    if not out and tg_meta:
        cid = str(tg_meta.get("chatId") or "").strip()
        if cid.isdigit() and 5 <= len(cid) <= 16:
            mask_value(cid)
            out.append(cid)
    return out


def check_telegram_upload_ready(
    tg_meta: dict[str, Any] | None = None,
    recipients: list[str] | tuple[str, ...] | None = None,
) -> None:
    """Fail fast before encoding if Telegram delivery credentials or explicit recipients are missing."""
    api_id, api_hash, bot_token, _owner_id = get_telegram_env()
    target_chats = resolve_telegram_recipients(tg_meta, recipients)
    if not bot_token:
        raise RuntimeError("TG_BOT_TOKEN secret is not configured in GitHub Actions.")
    if not target_chats:
        raise RuntimeError("No Telegram recipient(s) specified for this job.")
    if not api_id or not api_hash:
        raise RuntimeError("TG_API_ID / TG_API_HASH secrets are required for large (>50 MB) Telegram uploads.")

    # Fast preflight reachability check so jobs don't waste hours encoding for unreachable chats
    explicit_errors: list[str] = []
    any_ok = False
    for cid in target_chats:
        res = _bot_api_post(bot_token, "getChat", {"chat_id": cid}, timeout=10)
        if res.get("ok"):
            any_ok = True
        else:
            desc = str(res.get("description") or "").strip()
            low = desc.lower()
            if any(k in low for k in ("chat not found", "blocked", "deactivated", "forbidden", "can't initiate")):
                explicit_errors.append(desc)
            else:
                # Transient or non-fatal network glitch — do not false-fail preflight
                any_ok = True
    if not any_ok and explicit_errors:
        raise RuntimeError(
            f"None of the {len(target_chats)} selected Telegram recipient(s) can receive bot DMs "
            f"({explicit_errors[0]}). Each user must send /start to the bot first."
        )


def _fmt_size(b: int | None) -> str:
    if not b or b <= 0:
        return "?"
    if b >= 1_000_000_000:
        return f"{b / 1_000_000_000:.2f} GB"
    return f"{b / 1_000_000:.1f} MB"


def _fmt_wall(sec: int | None) -> str:
    if not sec or sec <= 0:
        return ""
    m, s = divmod(int(sec), 60)
    h, m = divmod(m, 60)
    if h > 0:
        return f" · {h}h {m}m"
    if m > 0:
        return f" · {m}m {s}s"
    return f" · {s}s"


def _bot_api_post(bot_token: str, method: str, payload: dict[str, Any], timeout: int = 30) -> dict[str, Any]:
    try:
        r = requests.post(f"{BOT_API_BASE}/bot{bot_token}/{method}", json=payload, timeout=timeout)
        return r.json()
    except Exception as exc:
        return {"ok": False, "description": str(exc)}


def _token_tag(bot_token: str) -> str:
    return hashlib.sha256(bot_token.strip().encode("utf-8")).hexdigest()[:16]


class _InvalidPooledSession(Exception):
    """Raised when a pooled MTProto StringSession is rejected/invalidated by Telegram."""
    pass


class _AuthFloodWaitSignal(Exception):
    """Raised when auth.importBotAuthorization hits FloodWait so the outer lease loop can coordinate cooldown."""
    def __init__(self, seconds: int, invalidate_session: bool = False) -> None:
        super().__init__(f"Telegram auth FloodWait ({seconds}s)")
        self.seconds = max(5, int(seconds))
        self.invalidate_session = invalidate_session


@dataclass
class _AcquiredSlot:
    slot_id: int | None
    session_str: str | None
    renew_cb: Callable[[], None]
    save_session_cb: Callable[[str | None, bool], None]
    is_pooled: bool = False


def _is_session_invalid_error(exc: BaseException) -> bool:
    name = exc.__class__.__name__
    if name in (
        "AuthKeyDuplicatedError",
        "AuthKeyUnregisteredError",
        "AuthKeyInvalidError",
        "SessionRevokedError",
        "SessionExpiredError",
        "UnauthorizedError",
        "UserDeactivatedError",
        "UserDeactivatedBanError",
    ):
        return True
    msg = str(exc).upper()
    return any(
        tok in msg
        for tok in ("AUTH_KEY_DUPLICATED", "AUTH_KEY_UNREGISTERED", "AUTH_KEY_INVALID", "SESSION_REVOKED")
    )


def _sleep_interruptible(
    seconds: float,
    webhook_client: Any,
    stage: str,
    label: str,
    base_pct: float,
) -> None:
    """Sleep in short slices, checking for single-job cancellation and keeping heartbeats warm."""
    end = time.monotonic() + max(0.0, seconds)
    last_ping = time.monotonic()
    while True:
        rem = end - time.monotonic()
        if rem <= 0:
            return
        time.sleep(min(rem, 15.0))
        if webhook_client is not None:
            if getattr(webhook_client, "cancelled", False):
                raise JobCancelledError("Cancelled by user")
            now = time.monotonic()
            if now - last_ping >= 45.0:
                last_ping = now
                rem_min = max(1, math.ceil((end - now) / 60.0))
                webhook_client.progress(stage, f"{label} ({rem_min}m left)", base_pct, force=True)


def _run_with_mtproto_slot(
    webhook_client: Any,
    bot_token: str,
    label: str,
    stage: str,
    base_pct: float,
    work_fn: Callable[[_AcquiredSlot], Any],
    max_wait_sec: int = 7200,
) -> Any:
    """Acquire a 3-slot pooled MTProto lease, coordinate auth cooldowns, and self-heal dead sessions.

    Never fails open during transient API/Vercel blips (preventing thundering-herd auth floods).
    """
    token_tag = _token_tag(bot_token)

    if webhook_client is None or not hasattr(webhook_client, "tg_lease"):
        slot = _AcquiredSlot(
            slot_id=None,
            session_str=None,
            renew_cb=lambda: None,
            save_session_cb=lambda _s, _inv: None,
            is_pooled=False,
        )
        return work_fn(slot)

    deadline = time.monotonic() + max_wait_sec
    attempt = 0
    consecutive_err = 0
    session_heal_attempts = 0
    cooldown_attempts = 0

    while time.monotonic() < deadline:
        if getattr(webhook_client, "cancelled", False):
            raise JobCancelledError("Cancelled by user")

        attempt += 1
        res = webhook_client.tg_lease(
            "acquire",
            ttl_sec=240,
            supports_pool=True,
            has_local_session=False,
            token_tag=token_tag,
        )
        if res is None:
            consecutive_err += 1
            if consecutive_err == 1 or consecutive_err % 6 == 0:
                log_info(
                    f"[telegram] lease endpoint temporarily unreachable (attempt {consecutive_err}); retrying safely...",
                    flush=True,
                )
                webhook_client.progress(
                    stage,
                    "Waiting for Squash API / Telegram slot...",
                    base_pct,
                    force=(consecutive_err == 1),
                )
            # Bounded exponential backoff (8s -> 25s + jitter) — NEVER fail open into a login storm!
            backoff = min(25.0, 6.0 + consecutive_err * 2.5) + random.uniform(1.0, 4.0)
            time.sleep(backoff)
            continue

        consecutive_err = 0
        if res.get("cancelled"):
            raise JobCancelledError("Cancelled by user")

        if not res.get("acquired"):
            reason = str(res.get("reason") or "")
            auth_blocked_until = int(res.get("authBlockedUntil") or 0)
            wait_label = label
            if reason == "auth_cooldown" and auth_blocked_until > 0:
                rem_s = max(5, int((auth_blocked_until - int(time.time() * 1000)) / 1000))
                rem_m = max(1, math.ceil(rem_s / 60))
                wait_label = f"Telegram auth cooldown ({rem_m}m left)..."
            elif reason == "slot_cooldown":
                wait_label = "Waiting for Telegram session cooldown..."
            if attempt == 1 or attempt % 4 == 0:
                webhook_client.progress(stage, wait_label, base_pct, force=(attempt == 1))
            sleep_s = float(res.get("retryAfterSec") or 8) + random.uniform(0.5, 3.0)
            time.sleep(min(sleep_s, 30.0))
            continue

        # Slot acquired!
        slot_id = res.get("slotId")
        raw_enc = res.get("sessionEnc")
        pooled_session_str: str | None = None
        if isinstance(raw_enc, str) and raw_enc.strip():
            try:
                dec = webhook_client.decrypt_secret_blob(raw_enc.strip())
                s_val = str(dec.get("s") or "").strip()
                t_val = str(dec.get("t") or "").strip()
                if s_val and (not t_val or t_val == token_tag):
                    pooled_session_str = s_val
                    mask_value(pooled_session_str)
            except Exception:
                pooled_session_str = None

        if attempt > 1 or pooled_session_str:
            mode_txt = "warm pooled session" if pooled_session_str else "fresh login slot"
            log_info(f"[telegram] acquired slot #{slot_id} ({mode_txt}) after {attempt} check(s)", flush=True)

        last_renew = time.monotonic()
        pending_session_enc: dict[str, Any] = {"enc": None, "invalidate": False}

        def _maybe_renew() -> None:
            nonlocal last_renew
            now = time.monotonic()
            if now - last_renew >= 80.0:
                last_renew = now
                r = webhook_client.tg_lease("renew", ttl_sec=240)
                if isinstance(r, dict) and r.get("cancelled"):
                    raise JobCancelledError("Cancelled by user")

        def _save_session(new_session_str: str | None, invalidate: bool = False) -> None:
            if invalidate:
                pending_session_enc["enc"] = None
                pending_session_enc["invalidate"] = True
                webhook_client.tg_lease(
                    "save_session",
                    ttl_sec=240,
                    slot_id=slot_id,
                    invalidate_session=True,
                )
                return
            if new_session_str:
                mask_value(new_session_str)
                try:
                    enc = webhook_client.encrypt_secret_blob({"s": new_session_str, "t": token_tag})
                    pending_session_enc["enc"] = enc
                    pending_session_enc["invalidate"] = False
                    webhook_client.tg_lease(
                        "save_session",
                        ttl_sec=240,
                        slot_id=slot_id,
                        session_enc=enc,
                        token_tag=token_tag,
                    )
                except Exception:
                    pass

        slot = _AcquiredSlot(
            slot_id=slot_id if isinstance(slot_id, int) else None,
            session_str=pooled_session_str,
            renew_cb=_maybe_renew,
            save_session_cb=_save_session,
            is_pooled=bool(pooled_session_str),
        )

        released_already = False
        try:
            return work_fn(slot)
        except _AuthFloodWaitSignal as fw:
            cooldown_attempts += 1
            wait_s = fw.seconds + 5
            log_info(
                f"[telegram] auth FloodWait {fw.seconds}s — broadcasting shared cooldown & releasing slot #{slot_id}",
                flush=True,
            )
            webhook_client.tg_lease(
                "cooldown",
                cooldown_sec=wait_s,
                invalidate_session=fw.invalidate_session,
            )
            released_already = True
            if wait_s > 5400 or cooldown_attempts > 3 or (time.monotonic() + wait_s + 120) > deadline:
                raise RuntimeError(
                    f"Telegram auth rate limit ({fw.seconds}s FloodWait) exceeded safe runner wait budget."
                ) from fw
            rem_min = max(1, math.ceil(wait_s / 60))
            webhook_client.progress(
                stage,
                f"Telegram auth cooldown (waiting {rem_min}m)...",
                base_pct,
                force=True,
            )
            _sleep_interruptible(
                wait_s + random.uniform(3.0, 12.0),
                webhook_client,
                stage,
                "Telegram auth cooldown",
                base_pct,
            )
            continue
        except _InvalidPooledSession as inv:
            session_heal_attempts += 1
            log_info(
                f"[telegram] pooled slot #{slot_id} invalidated ({inv}); clearing slot & retrying ({session_heal_attempts}/2)",
                flush=True,
            )
            pending_session_enc["enc"] = None
            pending_session_enc["invalidate"] = True
            if session_heal_attempts > 2:
                raise RuntimeError(f"Telegram session repeatedly invalidated: {inv}") from inv
            # Release with invalidate_session=True in finally, then re-acquire cleanly
            time.sleep(2.0)
            continue
        finally:
            if not released_already:
                # Brief socket drain after Telethon disconnect() before releasing pooled slot for other IPs
                time.sleep(2.0)
                webhook_client.tg_lease(
                    "release",
                    slot_id=slot_id,
                    session_enc=pending_session_enc["enc"],
                    token_tag=token_tag if pending_session_enc["enc"] else None,
                    invalidate_session=bool(pending_session_enc["invalidate"]),
                )

    raise RuntimeError(f"Timed out waiting for a Telegram MTProto slot after {max_wait_sec // 60} minutes.")


def _try_bot_api_small_download(
    bot_token: str,
    file_id: str,
    out_dir: str,
    fallback_name: str,
    progress_cb: DownloadProgressFn | None = None,
) -> str | None:
    """Instant HTTP download via cloud Bot API for small files (<= 19 MiB)."""
    info = _bot_api_post(bot_token, "getFile", {"file_id": file_id}, timeout=20)
    if not info.get("ok"):
        return None
    result = info.get("result") or {}
    file_path = result.get("file_path")
    file_size = int(result.get("file_size") or 0)
    if not file_path or file_size > BOT_API_DL_LIMIT:
        return None

    name = sanitize_filename(fallback_name or os.path.basename(file_path) or "telegram_video.mp4")
    mask_value(name)
    out_path = os.path.join(out_dir, name)
    dl_url = f"{BOT_API_BASE}/file/bot{bot_token}/{file_path}"
    started = time.monotonic()
    done = 0
    with requests.get(dl_url, stream=True, timeout=120) as resp:
        if resp.status_code != 200:
            return None
        total = int(resp.headers.get("Content-Length") or file_size or 0)
        with open(out_path, "wb") as fh:
            for chunk in resp.iter_content(chunk_size=256 * 1024):
                if not chunk:
                    continue
                fh.write(chunk)
                done += len(chunk)
                if progress_cb and total > 0:
                    elapsed = max(0.05, time.monotonic() - started)
                    mbps = done / elapsed / 1_000_000
                    eta = int((total - done) / max(1.0, done / elapsed))
                    progress_cb(min(99.0, (done / total) * 100.0), f"{mbps:.1f} MB/s", eta, "Downloading from Telegram")
    if done <= 0:
        return None
    if progress_cb:
        progress_cb(100.0, None, 0, "Downloaded from Telegram")
    log_info(f"[telegram] small file fetched via Bot API ({done / 1_000_000:.1f} MB)", flush=True)
    return out_path


async def _start_bot_client(
    api_id: int,
    api_hash: str,
    bot_token: str,
    slot: _AcquiredSlot | None = None,
) -> Any:
    from telethon import TelegramClient
    from telethon.errors import FloodWaitError
    from telethon.sessions import StringSession

    # 1. Fast zero-login path: reuse pooled encrypted StringSession (0 auth.importBotAuthorization calls!)
    if slot and slot.session_str:
        pooled_client = TelegramClient(
            StringSession(slot.session_str),
            api_id,
            api_hash,
            receive_updates=False,
            connection_retries=5,
            retry_delay=2,
            flood_sleep_threshold=120,
        )
        try:
            await pooled_client.connect()
            if await pooled_client.is_user_authorized():
                return pooled_client
            await pooled_client.disconnect()
            raise _InvalidPooledSession("Pooled session reported unauthorized")
        except _InvalidPooledSession:
            raise
        except Exception as exc:
            try:
                await pooled_client.disconnect()
            except Exception:
                pass
            if _is_session_invalid_error(exc):
                raise _InvalidPooledSession(exc.__class__.__name__) from exc
            raise

    # 2. Fresh bot login path (only runs once per empty pool slot!)
    client = TelegramClient(
        StringSession(),
        api_id,
        api_hash,
        receive_updates=False,
        connection_retries=6,
        retry_delay=2,
        flood_sleep_threshold=120,
    )
    try:
        await client.connect()
        for attempt in range(1, 3):
            try:
                await client.sign_in(bot_token=bot_token)
                new_sess = client.session.save()
                if new_sess and slot is not None:
                    slot.save_session_cb(new_sess, False)
                return client
            except FloodWaitError as fw:
                wait_s = int(getattr(fw, "seconds", 10))
                log_info(f"[telegram] auth FloodWait {wait_s}s (attempt {attempt}/2)...", flush=True)
                if wait_s <= 45 and attempt == 1:
                    await asyncio.sleep(wait_s + 2)
                    continue
                await client.disconnect()
                raise _AuthFloodWaitSignal(wait_s, invalidate_session=False) from fw
        return client
    except Exception:
        try:
            await client.disconnect()
        except Exception:
            pass
        raise


def _doc_filename(doc: Any, fallback: str) -> str:
    from telethon.tl.types import DocumentAttributeFilename

    for attr in getattr(doc, "attributes", None) or []:
        if isinstance(attr, DocumentAttributeFilename) and getattr(attr, "file_name", None):
            return str(attr.file_name)
    return fallback


async def _fetch_message_by_id(client: Any, msg_id: int) -> tuple[Any, list[Any]]:
    from telethon.tl.functions.messages import GetMessagesRequest
    from telethon.tl.types import InputMessageID, Message

    res = await client(GetMessagesRequest(id=[InputMessageID(id=int(msg_id))]))
    users = list(getattr(res, "users", None) or [])
    messages = list(getattr(res, "messages", None) or [])
    for m in messages:
        if isinstance(m, Message) and getattr(m, "id", None) == int(msg_id):
            return m, users
    return None, users


def _write_at(fd: int, lock: threading.Lock, offset: int, data: bytes) -> None:
    if hasattr(os, "pwrite"):
        os.pwrite(fd, data, offset)
    else:
        with lock:
            os.lseek(fd, offset, os.SEEK_SET)
            os.write(fd, data)


async def _parallel_download_document(
    client: Any,
    msg_id: int,
    doc: Any,
    out_path: str,
    progress_cb: DownloadProgressFn | None,
    renew_cb: Callable[[], None],
) -> None:
    from telethon.errors import FileReferenceExpiredError, FloodWaitError
    from telethon.tl.functions.upload import GetFileRequest
    from telethon.tl.types import InputDocumentFileLocation

    total = int(doc.size)
    dc_id = int(doc.dc_id)
    part_count = max(1, math.ceil(total / PART_SIZE))
    num_workers = min(part_count, 6 if total >= 80_000_000 else 4)

    offsets: asyncio.Queue[int] = asyncio.Queue()
    for i in range(part_count):
        offsets.put_nowait(i * PART_SIZE)

    ref_state = {"file_reference": bytes(doc.file_reference)}
    ref_lock = asyncio.Lock()
    write_lock = threading.Lock()
    done_bytes = 0
    started = time.monotonic()
    last_report = 0.0
    abort_err: list[BaseException] = []

    with open(out_path, "wb") as init_fh:
        init_fh.truncate(total)
    fd = os.open(out_path, os.O_RDWR | getattr(os, "O_BINARY", 0))

    async def _borrow(idx: int) -> tuple[Any, bool]:
        # Worker 0 on home DC can also use a dedicated borrowed sender for smooth pipelining
        sender = await client._borrow_exported_sender(dc_id)
        return sender, True

    borrowed: list[Any] = []
    try:
        for i in range(num_workers):
            s, _ = await _borrow(i)
            borrowed.append(s)

        async def _worker(sender: Any) -> None:
            nonlocal done_bytes, last_report
            retries_by_off: dict[int, int] = {}
            while not abort_err:
                try:
                    off = offsets.get_nowait()
                except asyncio.QueueEmpty:
                    return
                try:
                    req = GetFileRequest(
                        location=InputDocumentFileLocation(
                            id=doc.id,
                            access_hash=doc.access_hash,
                            file_reference=ref_state["file_reference"],
                            thumb_size="",
                        ),
                        offset=off,
                        limit=PART_SIZE,
                    )
                    res = await sender.send(req)
                    chunk = bytes(res.bytes)
                    if not chunk:
                        raise RuntimeError(f"Empty chunk at offset {off}")
                    expected = min(PART_SIZE, total - off)
                    if len(chunk) > expected:
                        chunk = chunk[:expected]
                    _write_at(fd, write_lock, off, chunk)
                    done_bytes += len(chunk)
                    now = time.monotonic()
                    renew_cb()
                    if progress_cb and (now - last_report >= 1.2 or done_bytes >= total):
                        last_report = now
                        elapsed = max(0.1, now - started)
                        bps = done_bytes / elapsed
                        pct = min(99.5, (done_bytes / max(1, total)) * 100.0)
                        eta = int((total - done_bytes) / max(1.0, bps))
                        progress_cb(
                            pct,
                            f"{bps / 1_000_000:.1f} MB/s",
                            eta,
                            f"Downloading from Telegram ({pct:.0f}%)",
                        )
                except JobCancelledError as cancel_exc:
                    abort_err.append(cancel_exc)
                    return
                except FloodWaitError as fw:
                    wait_s = int(getattr(fw, "seconds", 5)) + 1
                    log_info(f"[telegram] chunk FloodWait {wait_s}s", flush=True)
                    await asyncio.sleep(min(wait_s, 120))
                    offsets.put_nowait(off)
                except FileReferenceExpiredError:
                    old_ref = ref_state["file_reference"]
                    async with ref_lock:
                        if ref_state["file_reference"] == old_ref:
                            fresh_msg, _ = await _fetch_message_by_id(client, msg_id)
                            if fresh_msg and getattr(fresh_msg, "media", None) and getattr(fresh_msg.media, "document", None):
                                ref_state["file_reference"] = bytes(fresh_msg.media.document.file_reference)
                                log_info("[telegram] refreshed expired file_reference", flush=True)
                            else:
                                raise
                    cnt = retries_by_off.get(off, 0) + 1
                    if cnt > 4:
                        raise
                    retries_by_off[off] = cnt
                    offsets.put_nowait(off)
                except Exception as exc:
                    if _is_session_invalid_error(exc):
                        abort_err.append(exc)
                        return
                    cnt = retries_by_off.get(off, 0) + 1
                    if cnt <= 3 and not abort_err:
                        retries_by_off[off] = cnt
                        await asyncio.sleep(1.5 * cnt)
                        offsets.put_nowait(off)
                    else:
                        abort_err.append(exc)
                        return

        await asyncio.gather(*(_worker(s) for s in borrowed))
        if abort_err:
            raise abort_err[0]
    finally:
        try:
            os.close(fd)
        except OSError:
            pass
        for s in borrowed:
            try:
                await client._return_exported_sender(s)
            except Exception:
                try:
                    await s.disconnect()
                except Exception:
                    pass

    actual = os.path.getsize(out_path)
    if actual != total:
        raise RuntimeError(f"Incomplete Telegram download ({actual}/{total} bytes)")


async def _mtproto_download_async(
    api_id: int,
    api_hash: str,
    bot_token: str,
    msg_id: int,
    out_dir: str,
    fallback_name: str,
    progress_cb: DownloadProgressFn | None,
    slot: _AcquiredSlot,
) -> str:
    renew_cb = slot.renew_cb
    client = await _start_bot_client(api_id, api_hash, bot_token, slot=slot)
    try:
        msg, _ = await _fetch_message_by_id(client, msg_id)
        if not msg or not getattr(msg, "media", None) or not getattr(msg.media, "document", None):
            raise RuntimeError(
                f"Telegram message #{msg_id} was not found or has no downloadable file (was the message deleted?)."
            )
        doc = msg.media.document
        total = int(doc.size)
        raw_name = _doc_filename(doc, fallback_name or f"tg_video_{msg_id}.mp4")
        safe_name = sanitize_filename(raw_name)
        mask_value(safe_name)
        out_path = os.path.join(out_dir, safe_name)

        log_info(f"[telegram] starting MTProto download ({total / 1_000_000:.1f} MB, dc={doc.dc_id})", flush=True)
        started = time.monotonic()
        used_parallel = False
        if total >= 8 * 1024 * 1024 and hasattr(client, "_borrow_exported_sender"):
            try:
                await _parallel_download_document(client, msg_id, doc, out_path, progress_cb, renew_cb)
                used_parallel = True
            except JobCancelledError:
                raise
            except Exception as exc:
                if slot.is_pooled and _is_session_invalid_error(exc):
                    raise _InvalidPooledSession(exc.__class__.__name__) from exc
                log_info(f"[telegram] parallel download fallback ({exc.__class__.__name__}); using standard stream", flush=True)
                try:
                    if os.path.exists(out_path):
                        os.remove(out_path)
                except OSError:
                    pass

        if not used_parallel:
            last_rep = 0.0

            def _std_cb(cur: int, tot: int) -> None:
                nonlocal last_rep
                renew_cb()
                now = time.monotonic()
                if progress_cb and tot > 0 and (now - last_rep >= 1.2 or cur >= tot):
                    last_rep = now
                    el = max(0.1, now - started)
                    bps = cur / el
                    pct = min(99.5, (cur / tot) * 100.0)
                    eta = int((tot - cur) / max(1.0, bps))
                    progress_cb(pct, f"{bps / 1_000_000:.1f} MB/s", eta, f"Downloading from Telegram ({pct:.0f}%)")

            await client.download_media(msg, file=out_path, progress_callback=_std_cb)

        if not os.path.isfile(out_path) or os.path.getsize(out_path) <= 0:
            raise RuntimeError("Telegram download produced an empty file.")
        elapsed = max(0.1, time.monotonic() - started)
        final_sz = os.path.getsize(out_path)
        log_info(
            f"[telegram] downloaded {final_sz / 1_000_000:.1f} MB in {elapsed:.1f}s "
            f"({final_sz / elapsed / 1_000_000:.1f} MB/s, mode={'parallel' if used_parallel else 'stream'})",
            flush=True,
        )
        if progress_cb:
            progress_cb(100.0, f"{final_sz / elapsed / 1_000_000:.1f} MB/s", 0, "Downloaded from Telegram")
        return out_path
    except Exception as exc:
        if slot.is_pooled and not isinstance(exc, (_InvalidPooledSession, _AuthFloodWaitSignal, JobCancelledError)) and _is_session_invalid_error(exc):
            raise _InvalidPooledSession(exc.__class__.__name__) from exc
        raise
    finally:
        await client.disconnect()


def download_telegram_source(
    url: str,
    raw_dir: str,
    tg_meta: dict[str, Any] | None = None,
    webhook_client: Any = None,
    progress_cb: DownloadProgressFn | None = None,
) -> list[str]:
    """Download a file from Telegram private DM (supports up to 4 GB via MTProto)."""
    meta = tg_meta or {}
    u_chat, u_msg, u_name = parse_telegram_url(url)
    msg_id = int(meta.get("messageId") or u_msg or 0)
    file_id = str(meta.get("fileId") or "").strip()
    known_sz = meta.get("sizeBytes")
    fallback_name = str(meta.get("fileName") or u_name or f"tg_video_{msg_id}.mp4").strip()
    mask_value(fallback_name)
    if u_chat:
        mask_value(u_chat)

    api_id, api_hash, bot_token, _ = get_telegram_env()
    if not bot_token:
        raise RuntimeError("TG_BOT_TOKEN secret is not configured in GitHub Actions.")

    os.makedirs(raw_dir, exist_ok=True)

    # Fast path for small files (<= 19 MiB): zero MTProto login overhead
    if file_id and (known_sz is None or int(known_sz) <= BOT_API_DL_LIMIT):
        small_path = _try_bot_api_small_download(bot_token, file_id, raw_dir, fallback_name, progress_cb)
        if small_path:
            return [small_path]

    if not api_id or not api_hash:
        raise RuntimeError("TG_API_ID and TG_API_HASH secrets are required to download files larger than 20 MB from Telegram.")
    if msg_id <= 0:
        raise RuntimeError("Missing Telegram message_id for MTProto download.")

    path = _run_with_mtproto_slot(
        webhook_client,
        bot_token=bot_token,
        label="Waiting for Telegram download slot...",
        stage="downloading",
        base_pct=12.0,
        work_fn=lambda slot: asyncio.run(
            _mtproto_download_async(
                api_id=api_id,
                api_hash=api_hash,
                bot_token=bot_token,
                msg_id=msg_id,
                out_dir=raw_dir,
                fallback_name=fallback_name,
                progress_cb=progress_cb,
                slot=slot,
            )
        ),
    )
    return [path]


def _make_video_thumbnail(video_path: str, duration_sec: float, out_thumb: str) -> str | None:
    """Extract a crisp <=320px JPEG thumbnail (<200 KB) for Telegram video previews."""
    try:
        seek = max(0.5, min(duration_sec * 0.2, max(0.5, duration_sec - 1.0))) if duration_sec > 2 else 0.0
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{seek:.2f}", "-i", video_path,
            "-frames:v", "1",
            "-vf", "scale='min(320,iw)':'min(320,ih)':force_original_aspect_ratio=decrease",
            "-q:v", "5",
            out_thumb,
        ]
        res = subprocess.run(cmd, capture_output=True, timeout=30)
        if res.returncode == 0 and os.path.isfile(out_thumb) and 0 < os.path.getsize(out_thumb) <= 200_000:
            return out_thumb
    except Exception:
        pass
    return None


def _format_bunkr_album_url(url: str | None) -> str | None:
    """Append ?advanced=1 to Bunkr /a/<id> album links so Bunkr shows all files beyond the 100-item page cap."""
    raw = str(url or "").strip()
    if not raw or not raw.startswith(("http://", "https://")):
        return raw or None
    try:
        parsed = urllib.parse.urlparse(raw)
        host = (parsed.hostname or "").lower()
        path = parsed.path or ""
        if re.search(r"(^|\.)bunkr[a-z0-9-]*\.[a-z]{2,}$", host) and re.match(r"^/a/[A-Za-z0-9_-]+/?$", path, re.I):
            q = urllib.parse.parse_qsl(parsed.query, keep_blank_values=True)
            if not any(k.lower() == "advanced" for k, _ in q):
                q.append(("advanced", "1"))
            return urllib.parse.urlunparse(parsed._replace(query=urllib.parse.urlencode(q)))
    except Exception:
        pass
    return raw


def _build_upload_caption(
    display_name: str,
    input_bytes: int | None,
    output_bytes: int,
    part_index: int,
    part_total: int,
    wall_sec: int | None,
    bunkr_url: str | None,
    album_name: str | None,
    album_url: str | None,
) -> str:
    part_tag = f" (part {part_index}/{part_total})" if part_total > 1 else ""
    if part_total > 1:
        if input_bytes and input_bytes > 0 and part_index == 1:
            size_txt = f"{_fmt_size(output_bytes)} (of {_fmt_size(input_bytes)} total)"
        else:
            size_txt = _fmt_size(output_bytes)
    elif input_bytes and input_bytes > 0 and abs(input_bytes - output_bytes) >= max(1024, int(input_bytes * 0.002)):
        pct = f" (−{((input_bytes - output_bytes) / input_bytes) * 100:.1f}%)"
        size_txt = f"{_fmt_size(input_bytes)} → {_fmt_size(output_bytes)}{pct}"
    else:
        size_txt = _fmt_size(output_bytes)
    lines = [
        f"✅ <b>{html.escape(display_name[:180])}{part_tag}</b>",
        f"📦 <code>{size_txt}</code>{_fmt_wall(wall_sec)}",
    ]
    if album_name:
        lines.append(f"📁 Album: <b>{html.escape(album_name[:80])}</b>")
    if bunkr_url and bunkr_url.startswith(("http://", "https://")):
        lines.append(f"🔗 {html.escape(bunkr_url)}")
    fmt_alb = _format_bunkr_album_url(album_url)
    if fmt_alb and fmt_alb.startswith(("http://", "https://")) and fmt_alb != bunkr_url:
        lines.append(f"📂 {html.escape(fmt_alb)}")
    return "\n".join(lines)[:1020]


def _build_inline_reply_markup(
    bunkr_url: str | None,
    album_url: str | None,
) -> dict[str, Any] | None:
    buttons: list[dict[str, str]] = []
    if bunkr_url and bunkr_url.startswith(("http://", "https://")):
        buttons.append({"text": "🔗 Direct Link", "url": bunkr_url})
    fmt_alb = _format_bunkr_album_url(album_url)
    if fmt_alb and fmt_alb.startswith(("http://", "https://")):
        buttons.append({"text": "📂 Open Album", "url": fmt_alb})
    if not buttons:
        return None
    return {"inline_keyboard": [buttons]}


def _is_permanent_recipient_error(desc: str) -> bool:
    low = (desc or "").lower()
    return any(k in low for k in ("blocked", "chat not found", "deactivated", "user_is_blocked", "can't initiate", "forbidden"))


def _copy_messages_to_recipients(
    bot_token: str,
    from_chat_id: str,
    message_ids: list[int],
    extra_chat_ids: list[str],
    *,
    bunkr_url: str | None = None,
    album_url: str | None = None,
) -> tuple[dict[str, int], dict[str, str]]:
    """Instantly deliver already-uploaded bot message(s) to more recipients (zero re-upload, no 'Forwarded from' header).

    One message -> copyMessage (keeps inline link buttons). Several messages (video + contact-sheet album,
    or photo + document) -> copyMessages, which keeps Telegram album grouping intact.
    """
    delivered: dict[str, int] = {}
    failed: dict[str, str] = {}
    ids = [int(m) for m in message_ids if int(m or 0) > 0]
    if not ids:
        return delivered, {c: "no source message to copy" for c in extra_chat_ids}
    single = len(ids) == 1
    method = "copyMessage" if single else "copyMessages"
    markup = _build_inline_reply_markup(bunkr_url, album_url) if single else None

    for target_cid in extra_chat_ids:
        payload: dict[str, Any] = {"chat_id": target_cid, "from_chat_id": from_chat_id}
        if single:
            payload["message_id"] = ids[0]
            if markup:
                payload["reply_markup"] = markup
        else:
            payload["message_ids"] = ids

        last_err = f"{method} failed"
        ok = False
        for attempt in range(1, 3):
            res = _bot_api_post(bot_token, method, payload, timeout=40)
            result = res.get("result")
            first_new: Any = None
            if res.get("ok"):
                if isinstance(result, dict):
                    first_new = result.get("message_id")
                elif isinstance(result, list) and result and isinstance(result[0], dict):
                    first_new = result[0].get("message_id")
            if first_new:
                delivered[target_cid] = int(first_new)
                ok = True
                break
            last_err = str(res.get("description") or f"{method} failed").strip()
            retry_after = int(((res.get("parameters") or {}).get("retry_after") or 0))
            if _is_permanent_recipient_error(last_err):
                break
            if attempt < 2:
                time.sleep(min(max(retry_after, 2), 30))
        if not ok:
            failed[target_cid] = last_err
    return delivered, failed


def _try_bot_api_small_upload(
    bot_token: str,
    chat_id: str,
    file_path: str,
    display_name: str,
    caption: str,
    width: int,
    height: int,
    duration: int,
    thumb_path: str | None,
    is_video: bool,
    reply_to: int | None,
    bunkr_url: str | None,
    album_url: str | None,
) -> tuple[int | None, str | None]:
    size = os.path.getsize(file_path)
    if size > BOT_API_UP_LIMIT:
        return None, None
    method = "sendVideo" if is_video else "sendDocument"
    field = "video" if is_video else "document"
    data: dict[str, Any] = {
        "chat_id": chat_id,
        "caption": caption,
        "parse_mode": "HTML",
    }
    if reply_to and reply_to > 0:
        data["reply_to_message_id"] = str(reply_to)
        data["allow_sending_without_reply"] = "true"
    if is_video:
        data["supports_streaming"] = "true"
        if duration > 0:
            data["duration"] = str(duration)
        if width > 0:
            data["width"] = str(width)
        if height > 0:
            data["height"] = str(height)

    markup = _build_inline_reply_markup(bunkr_url, album_url)
    if markup:
        data["reply_markup"] = json.dumps(markup)

    files: dict[str, Any] = {}
    fh = open(file_path, "rb")
    tfh = open(thumb_path, "rb") if (thumb_path and os.path.isfile(thumb_path)) else None
    try:
        files[field] = (display_name, fh, "video/mp4" if is_video else "application/octet-stream")
        if tfh is not None:
            files["thumbnail"] = ("thumb.jpg", tfh, "image/jpeg")
        resp = requests.post(f"{BOT_API_BASE}/bot{bot_token}/{method}", data=data, files=files, timeout=300)
        j = resp.json()
        if j.get("ok") and j.get("result", {}).get("message_id"):
            log_info(f"[telegram] uploaded small file via Bot API ({size / 1_000_000:.1f} MB)", flush=True)
            return int(j["result"]["message_id"]), None
        return None, str(j.get("description") or f"HTTP {resp.status_code}").strip()
    except Exception as exc:
        return None, str(exc)
    finally:
        fh.close()
        if tfh is not None:
            tfh.close()


SHEET_MAX_BYTES = 9_900_000  # Telegram photo cap is 10 MB


def _sheet_usable(sheet_path: str | None) -> bool:
    try:
        return bool(sheet_path and os.path.isfile(sheet_path) and 0 < os.path.getsize(sheet_path) <= SHEET_MAX_BYTES)
    except OSError:
        return False


def _reply_parameters(reply_to: int | None) -> str | None:
    if reply_to and reply_to > 0:
        return json.dumps({"message_id": int(reply_to), "allow_sending_without_reply": True})
    return None


def _try_bot_api_photo(
    bot_token: str,
    chat_id: str,
    photo_path: str,
    reply_to: int | None,
) -> tuple[int | None, str | None]:
    """Send the contact sheet as a standalone photo (used in front of document/zip deliveries)."""
    try:
        if not _sheet_usable(photo_path):
            return None, "contact sheet missing or too large"
        data: dict[str, Any] = {"chat_id": chat_id}
        rp = _reply_parameters(reply_to)
        if rp:
            data["reply_parameters"] = rp
        with open(photo_path, "rb") as fh:
            resp = requests.post(
                f"{BOT_API_BASE}/bot{bot_token}/sendPhoto",
                data=data,
                files={"photo": ("contact_sheet.jpg", fh, "image/jpeg")},
                timeout=120,
            )
        j = resp.json()
        if j.get("ok") and j.get("result", {}).get("message_id"):
            return int(j["result"]["message_id"]), None
        return None, str(j.get("description") or f"HTTP {resp.status_code}").strip()
    except Exception as exc:
        return None, str(exc)


def _try_bot_api_album(
    bot_token: str,
    chat_id: str,
    file_path: str,
    caption: str,
    width: int,
    height: int,
    duration: int,
    thumb_path: str | None,
    sheet_path: str,
    reply_to: int | None,
) -> tuple[list[int] | None, str | None]:
    """Send [video + 12-frame contact sheet] as ONE Telegram album (caption lives on the video)."""
    try:
        if not _sheet_usable(sheet_path):
            return None, "contact sheet missing or too large"
        if os.path.getsize(file_path) + os.path.getsize(sheet_path) > BOT_API_UP_LIMIT:
            return None, None
        vid_item: dict[str, Any] = {
            "type": "video",
            "media": "attach://vid",
            "caption": caption,
            "parse_mode": "HTML",
            "supports_streaming": True,
        }
        if duration > 0:
            vid_item["duration"] = int(duration)
        if width > 0:
            vid_item["width"] = int(width)
        if height > 0:
            vid_item["height"] = int(height)
        has_thumb = bool(thumb_path and os.path.isfile(thumb_path))
        if has_thumb:
            vid_item["thumbnail"] = "attach://thumb"
        media = [vid_item, {"type": "photo", "media": "attach://sheet"}]
        data: dict[str, Any] = {"chat_id": chat_id, "media": json.dumps(media)}
        rp = _reply_parameters(reply_to)
        if rp:
            data["reply_parameters"] = rp
        handles: list[Any] = []
        try:
            files: dict[str, Any] = {}
            fv = open(file_path, "rb")
            handles.append(fv)
            files["vid"] = (os.path.basename(file_path), fv, "video/mp4")
            fs = open(sheet_path, "rb")
            handles.append(fs)
            files["sheet"] = ("contact_sheet.jpg", fs, "image/jpeg")
            if has_thumb:
                ft = open(thumb_path, "rb")  # type: ignore[arg-type]
                handles.append(ft)
                files["thumb"] = ("thumb.jpg", ft, "image/jpeg")
            resp = requests.post(f"{BOT_API_BASE}/bot{bot_token}/sendMediaGroup", data=data, files=files, timeout=300)
            j = resp.json()
        finally:
            for h in handles:
                try:
                    h.close()
                except Exception:
                    pass
        result = j.get("result")
        if j.get("ok") and isinstance(result, list) and len(result) >= 1:
            ids = [int(m["message_id"]) for m in result if isinstance(m, dict) and m.get("message_id")]
            if ids:
                log_info(f"[telegram] sent video + contact-sheet album via Bot API ({len(ids)} items)", flush=True)
                return ids, None
        return None, str(j.get("description") or f"HTTP {resp.status_code}").strip()
    except Exception as exc:
        return None, str(exc)


async def _parallel_upload_file(
    client: Any,
    file_path: str,
    display_name: str,
    progress_cb: UploadProgressFn | None,
    renew_cb: Callable[[], None],
) -> Any:
    from telethon.errors import FloodWaitError
    from telethon.tl.functions.upload import SaveBigFilePartRequest
    from telethon.tl.types import InputFileBig

    total = os.path.getsize(file_path)
    total_parts = max(1, math.ceil(total / PART_SIZE))
    file_id = random.getrandbits(63)
    dc_id = int(client.session.dc_id)
    num_workers = min(total_parts, 4)

    queue: asyncio.Queue[int] = asyncio.Queue()
    for p in range(total_parts):
        queue.put_nowait(p)

    done_bytes = 0
    started = time.monotonic()
    last_rep = 0.0
    abort_err: list[BaseException] = []
    read_lock = threading.Lock()
    fd = os.open(file_path, os.O_RDONLY | getattr(os, "O_BINARY", 0))

    borrowed: list[Any] = []
    try:
        for _ in range(num_workers):
            borrowed.append(await client._borrow_exported_sender(dc_id))

        async def _worker(sender: Any) -> None:
            nonlocal done_bytes, last_rep
            retries: dict[int, int] = {}
            while not abort_err:
                try:
                    part_idx = queue.get_nowait()
                except asyncio.QueueEmpty:
                    return
                off = part_idx * PART_SIZE
                length = min(PART_SIZE, total - off)
                if hasattr(os, "pread"):
                    chunk = os.pread(fd, length, off)
                else:
                    with read_lock:
                        os.lseek(fd, off, os.SEEK_SET)
                        chunk = os.read(fd, length)
                try:
                    await sender.send(
                        SaveBigFilePartRequest(
                            file_id=file_id,
                            file_part=part_idx,
                            file_total_parts=total_parts,
                            bytes=chunk,
                        )
                    )
                    done_bytes += len(chunk)
                    now = time.monotonic()
                    renew_cb()
                    if progress_cb and (now - last_rep >= 1.2 or done_bytes >= total):
                        last_rep = now
                        el = max(0.1, now - started)
                        progress_cb(done_bytes, total, done_bytes / el / 1_000_000)
                except JobCancelledError as cancel_exc:
                    abort_err.append(cancel_exc)
                    return
                except FloodWaitError as fw:
                    wait_s = int(getattr(fw, "seconds", 5)) + 1
                    log_info(f"[telegram] upload FloodWait {wait_s}s", flush=True)
                    await asyncio.sleep(min(wait_s, 120))
                    queue.put_nowait(part_idx)
                except Exception as exc:
                    if _is_session_invalid_error(exc):
                        abort_err.append(exc)
                        return
                    cnt = retries.get(part_idx, 0) + 1
                    if cnt <= 3 and not abort_err:
                        retries[part_idx] = cnt
                        await asyncio.sleep(1.5 * cnt)
                        queue.put_nowait(part_idx)
                    else:
                        abort_err.append(exc)
                        return

        await asyncio.gather(*(_worker(s) for s in borrowed))
        if abort_err:
            raise abort_err[0]
        return InputFileBig(id=file_id, parts=total_parts, name=display_name)
    finally:
        try:
            os.close(fd)
        except OSError:
            pass
        for s in borrowed:
            try:
                await client._return_exported_sender(s)
            except Exception:
                try:
                    await s.disconnect()
                except Exception:
                    pass


async def _resolve_user_peer(
    client: Any,
    bot_token: str,
    chat_id_int: int,
    *,
    reply_to: int | None = None,
    probe_text: str = "📤 Preparing Telegram delivery…",
) -> tuple[Any, int | None]:
    """Resolve an InputPeerUser for chat_id_int, returning (peer, optional_temp_probe_msg_id)."""
    from telethon.tl.types import InputPeerUser

    if reply_to and reply_to > 0:
        _, users = await _fetch_message_by_id(client, int(reply_to))
        for u in users:
            if int(getattr(u, "id", 0)) == chat_id_int and getattr(u, "access_hash", None) is not None:
                return InputPeerUser(user_id=chat_id_int, access_hash=int(u.access_hash)), None

    temp_probe_id: int | None = None
    probe_res = _bot_api_post(
        bot_token,
        "sendMessage",
        {
            "chat_id": str(chat_id_int),
            "text": probe_text,
            "disable_notification": True,
        },
        timeout=15,
    )
    if probe_res.get("ok") and probe_res.get("result", {}).get("message_id"):
        temp_probe_id = int(probe_res["result"]["message_id"])
        _, users = await _fetch_message_by_id(client, temp_probe_id)
        for u in users:
            if int(getattr(u, "id", 0)) == chat_id_int and getattr(u, "access_hash", None) is not None:
                return InputPeerUser(user_id=chat_id_int, access_hash=int(u.access_hash)), temp_probe_id
    else:
        desc = str(probe_res.get("description") or "").strip()
        if _is_permanent_recipient_error(desc):
            raise RuntimeError(desc)

    try:
        peer = await client.get_input_entity(chat_id_int)
        return peer, temp_probe_id
    except Exception:
        if temp_probe_id:
            _bot_api_post(bot_token, "deleteMessage", {"chat_id": str(chat_id_int), "message_id": temp_probe_id}, timeout=10)
        raise


async def _mtproto_upload_async(
    api_id: int,
    api_hash: str,
    bot_token: str,
    chat_ids: list[int],
    reply_to_chat_id: int | None,
    reply_to: int | None,
    file_path: str,
    display_name: str,
    caption: str,
    width: int,
    height: int,
    duration: int,
    thumb_path: str | None,
    is_video: bool,
    sheet_path: str | None,
    bunkr_url: str | None,
    album_url: str | None,
    progress_cb: UploadProgressFn | None,
    slot: _AcquiredSlot,
) -> tuple[str, int, dict[str, int], dict[str, str]]:
    from telethon.tl.types import (
        DocumentAttributeFilename,
        DocumentAttributeVideo,
        InputMediaUploadedDocument,
        InputMediaUploadedPhoto,
    )

    renew_cb = slot.renew_cb
    client = await _start_bot_client(api_id, api_hash, bot_token, slot=slot)
    temp_probes: list[tuple[str, int]] = []
    delivered: dict[str, int] = {}
    failed: dict[str, str] = {}
    try:
        total = os.path.getsize(file_path)
        probe_msg = f"📤 Uploading to Telegram ({_fmt_size(total)})…"

        # 1. Resolve the first reachable recipient as primary upload target
        primary_cid: int | None = None
        primary_peer: Any = None
        remaining_ids: list[int] = []
        for idx_c, cid_int in enumerate(chat_ids):
            try:
                use_reply = reply_to if (reply_to and reply_to_chat_id and cid_int == reply_to_chat_id) else None
                peer, probe_id = await _resolve_user_peer(
                    client,
                    bot_token,
                    cid_int,
                    reply_to=use_reply,
                    probe_text=probe_msg,
                )
                if probe_id:
                    temp_probes.append((str(cid_int), probe_id))
                primary_cid = cid_int
                primary_peer = peer
                remaining_ids = chat_ids[idx_c + 1 :]
                break
            except Exception as exc:
                if slot.is_pooled and _is_session_invalid_error(exc):
                    raise _InvalidPooledSession(exc.__class__.__name__) from exc
                failed[str(cid_int)] = str(exc)

        if primary_cid is None or primary_peer is None:
            first_err = next(iter(failed.values()), "Could not reach any selected Telegram recipient")
            raise RuntimeError(f"Telegram delivery failed for all {len(chat_ids)} recipient(s): {first_err}")

        # 2. Upload primary file ONCE via MTProto
        started = time.monotonic()
        log_info(
            f"[telegram] starting MTProto upload ({total / 1_000_000:.1f} MB for {len(chat_ids)} recipient(s))",
            flush=True,
        )

        uploaded_handle: Any = None
        used_parallel = False
        if total > 10 * 1024 * 1024 and hasattr(client, "_borrow_exported_sender"):
            try:
                uploaded_handle = await _parallel_upload_file(client, file_path, display_name, progress_cb, renew_cb)
                used_parallel = True
            except JobCancelledError:
                raise
            except Exception as exc:
                if slot.is_pooled and _is_session_invalid_error(exc):
                    raise _InvalidPooledSession(exc.__class__.__name__) from exc
                log_info(f"[telegram] parallel upload fallback ({exc.__class__.__name__}); using standard stream", flush=True)

        if uploaded_handle is None:
            last_rep = 0.0

            def _std_cb(cur: int, tot: int) -> None:
                nonlocal last_rep
                renew_cb()
                now = time.monotonic()
                if progress_cb and tot > 0 and (now - last_rep >= 1.2 or cur >= tot):
                    last_rep = now
                    el = max(0.1, now - started)
                    progress_cb(cur, tot, cur / el / 1_000_000)

            uploaded_handle = await client.upload_file(
                file_path,
                part_size_kb=512,
                file_name=display_name,
                progress_callback=_std_cb,
            )

        attrs: list[Any] = [DocumentAttributeFilename(file_name=display_name)]
        if is_video:
            attrs.insert(
                0,
                DocumentAttributeVideo(
                    duration=max(1, int(duration or 0)),
                    w=max(1, int(width or 0)),
                    h=max(1, int(height or 0)),
                    supports_streaming=True,
                ),
            )

        # Inline link buttons are purely cosmetic: build defensively so a Telethon API difference can NEVER fail a delivery
        mt_markup: Any = None
        try:
            from telethon import Button

            mt_btns: list[Any] = []
            if bunkr_url and bunkr_url.startswith(("http://", "https://")):
                mt_btns.append(Button.url("🔗 Direct Link", bunkr_url))
            fmt_mt_alb = _format_bunkr_album_url(album_url)
            if fmt_mt_alb and fmt_mt_alb.startswith(("http://", "https://")):
                mt_btns.append(Button.url("📂 Open Album", fmt_mt_alb))
            mt_markup = [mt_btns] if mt_btns else None
        except Exception as btn_exc:
            log_info(f"[telegram] inline buttons unavailable ({btn_exc.__class__.__name__}); sending without buttons", flush=True)
            mt_markup = None

        has_sheet = _sheet_usable(sheet_path)
        sheet_handle: Any = None
        if has_sheet and sheet_path:
            try:
                sheet_handle = await client.upload_file(sheet_path, file_name="contact_sheet.jpg")
            except Exception as sh_exc:
                log_info(f"[telegram] contact-sheet upload skipped ({sh_exc})", flush=True)
                sheet_handle = None

        thumb_handle: Any = None
        if thumb_path and os.path.isfile(thumb_path):
            try:
                thumb_handle = await client.upload_file(thumb_path, file_name="thumb.jpg")
            except Exception:
                thumb_handle = None

        mime_guess = "video/mp4" if (is_video and display_name.lower().endswith(".mp4")) else (
            "video/x-matroska" if (is_video and display_name.lower().endswith(".mkv")) else (
                "video/webm" if (is_video and display_name.lower().endswith(".webm")) else "video/mp4"
            )
        )

        primary_reply = reply_to if (reply_to and reply_to_chat_id and primary_cid == reply_to_chat_id) else None
        sent_msgs: list[Any] = []
        sent_as_album = False

        # Case A: Streamable video + contact sheet -> send as ONE Telegram album [video, photo].
        # Note: Telegram SendMultiMedia does not render inline URL buttons, so the caption already includes 🔗/📂 URLs.
        if is_video and sheet_handle is not None:
            try:
                v_media = InputMediaUploadedDocument(
                    file=uploaded_handle,
                    mime_type=mime_guess,
                    attributes=attrs,
                    thumb=thumb_handle,
                    nosound_video=True,
                )
                p_media = InputMediaUploadedPhoto(file=sheet_handle)
                res_alb = await client.send_file(
                    primary_peer,
                    [v_media, p_media],
                    caption=[caption, ""],
                    parse_mode="html",
                    reply_to=primary_reply,
                )
                sent_msgs = list(res_alb) if isinstance(res_alb, (list, tuple)) else [res_alb]
                sent_as_album = len(sent_msgs) >= 1
                log_info(f"[telegram] sent video + contact-sheet album ({len(sent_msgs)} items)", flush=True)
            except JobCancelledError:
                raise
            except Exception as alb_exc:
                log_info(f"[telegram] album send failed ({alb_exc}); sending video + separate sheet", flush=True)
                sent_msgs = []
                sent_as_album = False

        # Case B: Non-video (e.g. .zip, split archive) or album unavailable ->
        # send contact sheet photo first if we have one, then send the file cleanly.
        if not sent_as_album:
            if sheet_handle is not None:
                try:
                    sh_msg = await client.send_file(
                        primary_peer,
                        sheet_handle,
                        reply_to=primary_reply,
                        force_document=False,
                    )
                    if sh_msg and getattr(sh_msg, "id", 0):
                        sent_msgs.append(sh_msg)
                except Exception as sh_send_exc:
                    log_info(f"[telegram] contact-sheet photo skipped ({sh_send_exc})", flush=True)

            send_kwargs: dict[str, Any] = dict(
                caption=caption,
                parse_mode="html",
                thumb=thumb_path if (thumb_path and os.path.isfile(thumb_path)) else None,
                attributes=attrs,
                supports_streaming=is_video,
                force_document=not is_video,
                reply_to=primary_reply,
                mime_type=mime_guess if is_video else None,
            )
            try:
                main_sent = await client.send_file(
                    primary_peer,
                    uploaded_handle,
                    **({**send_kwargs, "buttons": mt_markup} if mt_markup else send_kwargs),
                )
            except (TypeError, ValueError, AttributeError) as btn_err:
                if not mt_markup:
                    raise
                log_info(f"[telegram] send_file with buttons failed ({btn_err.__class__.__name__}); retrying without buttons", flush=True)
                mt_markup = None
                main_sent = await client.send_file(primary_peer, uploaded_handle, **send_kwargs)
            sent_msgs.append(main_sent)

        primary_msg_ids = [int(getattr(m, "id", 0)) for m in sent_msgs if int(getattr(m, "id", 0)) > 0]
        main_msg_obj = sent_msgs[0] if sent_as_album and sent_msgs else (sent_msgs[-1] if sent_msgs else None)
        primary_msg_id = int(getattr(main_msg_obj, "id", 0)) if main_msg_obj else (primary_msg_ids[0] if primary_msg_ids else 0)
        delivered[str(primary_cid)] = primary_msg_id
        el = max(0.1, time.monotonic() - started)
        log_info(
            f"[telegram] uploaded {total / 1_000_000:.1f} MB in {el:.1f}s "
            f"({total / el / 1_000_000:.1f} MB/s, mode={'parallel' if used_parallel else 'stream'})",
            flush=True,
        )

        # 3. Fan out instantly to all remaining recipients (zero re-upload; copyMessages preserves album grouping!)
        if remaining_ids and primary_msg_ids:
            extra_strs = [str(x) for x in remaining_ids]
            copied_ok, copied_err = _copy_messages_to_recipients(
                bot_token,
                str(primary_cid),
                primary_msg_ids,
                extra_strs,
                bunkr_url=bunkr_url,
                album_url=album_url,
            )
            delivered.update(copied_ok)

            # For any non-permanent copy error, fall back to in-session MTProto media references (still zero re-upload)
            for fail_cid, fail_desc in copied_err.items():
                if _is_permanent_recipient_error(fail_desc) or not sent_msgs:
                    failed[fail_cid] = fail_desc
                    continue
                try:
                    other_cid_int = int(fail_cid)
                    other_reply = reply_to if (reply_to and reply_to_chat_id and other_cid_int == reply_to_chat_id) else None
                    other_peer, other_probe = await _resolve_user_peer(
                        client,
                        bot_token,
                        other_cid_int,
                        reply_to=other_reply,
                        probe_text="📤 Sending video…",
                    )
                    if other_probe:
                        temp_probes.append((fail_cid, other_probe))
                    medias = [getattr(m, "media", None) for m in sent_msgs if getattr(m, "media", None) is not None]
                    if sent_as_album and len(medias) >= 2:
                        ex = await client.send_file(
                            other_peer,
                            medias,
                            caption=[caption] + [""] * (len(medias) - 1),
                            parse_mode="html",
                            reply_to=other_reply,
                        )
                        ex_list = list(ex) if isinstance(ex, (list, tuple)) else [ex]
                        delivered[fail_cid] = int(getattr(ex_list[0], "id", 0))
                    else:
                        last_id = 0
                        for m_idx, m_obj in enumerate(sent_msgs):
                            med = getattr(m_obj, "media", None)
                            if med is None:
                                continue
                            is_main = m_idx == len(sent_msgs) - 1
                            ex_kw: dict[str, Any] = dict(reply_to=other_reply)
                            if is_main:
                                ex_kw.update(caption=caption, parse_mode="html", supports_streaming=is_video)
                                if mt_markup:
                                    ex_kw["buttons"] = mt_markup
                            sent_extra = await client.send_file(other_peer, med, **ex_kw)
                            last_id = int(getattr(sent_extra, "id", 0))
                        delivered[fail_cid] = last_id
                except Exception as fb_exc:
                    failed[fail_cid] = f"{fail_desc}; MTProto fallback: {fb_exc}"

        return str(primary_cid), primary_msg_id, primary_msg_ids, delivered, failed
    except Exception as exc:
        if slot.is_pooled and not isinstance(exc, (_InvalidPooledSession, _AuthFloodWaitSignal, JobCancelledError)) and _is_session_invalid_error(exc):
            raise _InvalidPooledSession(exc.__class__.__name__) from exc
        raise
    finally:
        await client.disconnect()
        for p_cid, p_mid in temp_probes:
            _bot_api_post(bot_token, "deleteMessage", {"chat_id": p_cid, "message_id": p_mid}, timeout=10)


def upload_telegram_output(
    file_path: str,
    display_name: str,
    *,
    input_bytes: int | None = None,
    width: int = 0,
    height: int = 0,
    duration_sec: float = 0.0,
    part_index: int = 1,
    part_total: int = 1,
    wall_sec: int | None = None,
    bunkr_url: str | None = None,
    album_name: str | None = None,
    album_url: str | None = None,
    tg_meta: dict[str, Any] | None = None,
    recipients: list[str] | tuple[str, ...] | None = None,
    contact_sheet_path: str | None = None,
    webhook_client: Any = None,
    progress_cb: UploadProgressFn | None = None,
) -> dict[str, Any]:
    """Upload media once (up to 2 GB), pair with 12-frame contact sheet when available, and fan out to all selected recipients."""
    api_id, api_hash, bot_token, _owner_id = get_telegram_env()
    meta = tg_meta or {}
    target_ids = resolve_telegram_recipients(meta, recipients)
    if not bot_token:
        raise RuntimeError("Missing TG_BOT_TOKEN for Telegram delivery.")
    if not target_ids:
        raise RuntimeError("No Telegram recipient(s) specified for this job.")
    mask_value(display_name)

    size = os.path.getsize(file_path)
    if size > MTPROTO_UP_LIMIT:
        raise RuntimeError(f"Output file ({size / 1_000_000:.1f} MB) exceeds Telegram's 2000 MB bot upload limit.")

    ext = os.path.splitext(display_name)[1].lower()
    is_video = ext in VIDEO_STREAM_EXTS and width > 0 and height > 0
    origin_chat_id = str(meta.get("chatId") or "").strip()
    origin_chat_int = int(origin_chat_id) if origin_chat_id.isdigit() else None
    reply_to_raw = meta.get("replyToMessageId") or meta.get("messageId")
    reply_to = int(reply_to_raw) if reply_to_raw and str(reply_to_raw).isdigit() else None
    has_sheet = _sheet_usable(contact_sheet_path)

    caption = _build_upload_caption(
        display_name=display_name,
        input_bytes=input_bytes,
        output_bytes=size,
        part_index=part_index,
        part_total=part_total,
        wall_sec=wall_sec,
        bunkr_url=bunkr_url,
        album_name=album_name,
        album_url=album_url,
    )

    thumb_path = f"{file_path}.tgthumb.jpg" if is_video else None
    if thumb_path:
        thumb_path = _make_video_thumbnail(file_path, duration_sec, thumb_path)

    try:
        # Fast path for <= 48 MiB: upload ONCE via Bot API, then copyMessage/copyMessages to remaining recipients
        sheet_bytes = os.path.getsize(contact_sheet_path) if (has_sheet and contact_sheet_path) else 0
        if size + sheet_bytes <= BOT_API_UP_LIMIT:
            bot_failed: dict[str, str] = {}
            primary_cid: str | None = None
            primary_mids: list[int] = []
            remaining_cids: list[str] = []
            for idx_t, cid in enumerate(target_ids):
                use_reply = reply_to if (reply_to and origin_chat_id and cid == origin_chat_id) else None
                if is_video and has_sheet and contact_sheet_path:
                    mids, err = _try_bot_api_album(
                        bot_token=bot_token,
                        chat_id=cid,
                        file_path=file_path,
                        caption=caption,
                        width=width,
                        height=height,
                        duration=int(round(duration_sec)),
                        thumb_path=thumb_path,
                        sheet_path=contact_sheet_path,
                        reply_to=use_reply,
                    )
                    if mids:
                        primary_cid = cid
                        primary_mids = mids
                        remaining_cids = target_ids[idx_t + 1 :]
                        break
                    if err and _is_permanent_recipient_error(err):
                        bot_failed[cid] = err
                        continue
                    # Fall back to single sendVideo or MTProto below if sendMediaGroup failed transiently

                sent_mids: list[int] = []
                if not is_video and has_sheet and contact_sheet_path:
                    sh_id, sh_err = _try_bot_api_photo(bot_token, cid, contact_sheet_path, use_reply)
                    if sh_id:
                        sent_mids.append(sh_id)
                    elif sh_err and _is_permanent_recipient_error(sh_err):
                        bot_failed[cid] = sh_err
                        continue

                mid, err = _try_bot_api_small_upload(
                    bot_token=bot_token,
                    chat_id=cid,
                    file_path=file_path,
                    display_name=display_name,
                    caption=caption,
                    width=width,
                    height=height,
                    duration=int(round(duration_sec)),
                    thumb_path=thumb_path,
                    is_video=is_video,
                    reply_to=use_reply,
                    bunkr_url=bunkr_url,
                    album_url=album_url,
                )
                if mid:
                    sent_mids.append(mid)
                    primary_cid = cid
                    primary_mids = sent_mids
                    remaining_cids = target_ids[idx_t + 1 :]
                    break
                if err and _is_permanent_recipient_error(err):
                    bot_failed[cid] = err
                else:
                    primary_cid = None
                    break

            if primary_cid and primary_mids:
                lead_mid = primary_mids[0] if (is_video and len(primary_mids) > 1) else primary_mids[-1]
                delivered: dict[str, int] = {primary_cid: lead_mid}
                if remaining_cids:
                    c_ok, c_err = _copy_messages_to_recipients(
                        bot_token,
                        primary_cid,
                        primary_mids,
                        remaining_cids,
                        bunkr_url=bunkr_url,
                        album_url=album_url,
                    )
                    delivered.update(c_ok)
                    bot_failed.update(c_err)
                if progress_cb:
                    progress_cb(size, size, 0.0)
                if len(target_ids) > 1:
                    log_info(
                        f"[telegram] delivered to {len(delivered)}/{len(target_ids)} recipient(s) via Bot API",
                        flush=True,
                    )
                return {
                    "message_id": lead_mid,
                    "primary_chat_id": primary_cid,
                    "primary_message_ids": primary_mids,
                    "url": f"telegram://{primary_cid}/{lead_mid}",
                    "name": display_name,
                    "size": size,
                    "delivered_chat_ids": list(delivered.keys()),
                    "failed_recipients": bot_failed,
                    "recipient_count": len(target_ids),
                }
            if len(bot_failed) == len(target_ids):
                first_err = next(iter(bot_failed.values()), "Telegram delivery failed")
                raise RuntimeError(f"Telegram delivery failed for all {len(target_ids)} recipient(s): {first_err}")

        if not api_id or not api_hash:
            raise RuntimeError("TG_API_ID and TG_API_HASH are required to upload files larger than 50 MB to Telegram.")

        primary_cid_mt, sent_id, primary_mids_mt, delivered_mt, failed_mt = _run_with_mtproto_slot(
            webhook_client,
            bot_token=bot_token,
            label="Waiting for Telegram upload slot...",
            stage="uploading",
            base_pct=88.0,
            work_fn=lambda slot: asyncio.run(
                _mtproto_upload_async(
                    api_id=api_id,
                    api_hash=api_hash,
                    bot_token=bot_token,
                    chat_ids=[int(c) for c in target_ids],
                    reply_to_chat_id=origin_chat_int,
                    reply_to=reply_to,
                    file_path=file_path,
                    display_name=display_name,
                    caption=caption,
                    width=width,
                    height=height,
                    duration=int(round(duration_sec)),
                    thumb_path=thumb_path,
                    is_video=is_video,
                    sheet_path=contact_sheet_path if has_sheet else None,
                    bunkr_url=bunkr_url,
                    album_url=album_url,
                    progress_cb=progress_cb,
                    slot=slot,
                )
            ),
        )
        if len(target_ids) > 1:
            log_info(
                f"[telegram] delivered to {len(delivered_mt)}/{len(target_ids)} recipient(s) via MTProto",
                flush=True,
            )
        return {
            "message_id": sent_id,
            "primary_chat_id": primary_cid_mt,
            "primary_message_ids": primary_mids_mt,
            "url": f"telegram://{primary_cid_mt}/{sent_id}",
            "name": display_name,
            "size": size,
            "delivered_chat_ids": list(delivered_mt.keys()),
            "failed_recipients": failed_mt,
            "recipient_count": len(target_ids),
        }
    finally:
        if thumb_path and os.path.isfile(thumb_path):
            try:
                os.remove(thumb_path)
            except OSError:
                pass
