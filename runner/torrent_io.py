"""BitTorrent & magnet engine backed by genuine Transmission 4.x (with private-tracker compliance & passkey redaction)."""

from __future__ import annotations

import base64
import json
import os
import random
import re
import shutil
import socket
import subprocess
import time
import urllib.parse
from typing import Any, Callable

import requests

from crypto_util import mask_value

VIDEO_EXTS = {
    ".mp4", ".mkv", ".mov", ".avi", ".wmv", ".flv", ".webm", ".m4v",
    ".ts", ".m2ts", ".mts", ".mpg", ".mpeg", ".vob", ".ogv", ".3gp",
    ".divx", ".rmvb", ".asf", ".f4v",
}

PUBLIC_TRACKERS = [
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://open.stealth.si:80/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://open.tracker.cl:1337/announce",
    "udp://tracker.openbittorrent.com:6969/announce",
    "udp://exodus.desync.com:6969/announce",
    "udp://tracker.tiny-vps.com:6969/announce",
    "https://tracker.tamersunion.org:443/announce",
    "udp://tracker.dler.org:6969/announce",
    "udp://explodie.org:6969/announce",
]

SENSITIVE_QUERY_KEYS = {
    "uk", "passkey", "key", "authkey", "pid", "token", "secret", "auth", "uid", "h",
}

ProgressFn = Callable[[float, str | None, int | None, str | None], None]


def _bdecode_at(buf: bytes, pos: int) -> tuple[Any, int]:
    if pos >= len(buf):
        raise ValueError("Unexpected end of bencode data")
    ch = buf[pos : pos + 1]
    if ch == b"i":
        end = buf.index(b"e", pos + 1)
        return int(buf[pos + 1 : end]), end + 1
    if ch == b"l":
        out: list[Any] = []
        i = pos + 1
        while i < len(buf) and buf[i : i + 1] != b"e":
            val, i = _bdecode_at(buf, i)
            out.append(val)
        return out, i + 1
    if ch == b"d":
        out_d: dict[bytes, Any] = {}
        i = pos + 1
        while i < len(buf) and buf[i : i + 1] != b"e":
            k, i = _bdecode_at(buf, i)
            v, i = _bdecode_at(buf, i)
            out_d[k] = v
        return out_d, i + 1
    if b"0" <= ch <= b"9":
        colon = buf.index(b":", pos)
        length = int(buf[pos:colon])
        start = colon + 1
        end = start + length
        if end > len(buf):
            raise ValueError("Bencode byte string out of bounds")
        return buf[start:end], end
    raise ValueError(f"Unexpected bencode token {ch!r} at offset {pos}")


def _bstr(val: Any, default: str = "") -> str:
    if isinstance(val, bytes):
        return val.decode("utf-8", errors="replace")
    if isinstance(val, str):
        return val
    return default


def parse_torrent_file(torrent_path: str) -> dict[str, Any]:
    """Parse a .torrent file purely in Python (tracks private flag, trackers, and exact file indices)."""
    with open(torrent_path, "rb") as fh:
        raw = fh.read()
    root, _ = _bdecode_at(raw, 0)
    if not isinstance(root, dict) or not isinstance(root.get(b"info"), dict):
        raise ValueError("Invalid .torrent file (missing info dictionary)")

    info: dict[bytes, Any] = root[b"info"]
    name = _bstr(info.get(b"name.utf-8") or info.get(b"name"), "Torrent")
    is_private = bool(info.get(b"private") == 1)
    is_v2_only = bool(info.get(b"meta version") == 2 and b"pieces" not in info)

    trackers: list[str] = []
    seen_tr: set[str] = set()
    ann = _bstr(root.get(b"announce")).strip()
    if ann and ann not in seen_tr:
        trackers.append(ann)
        seen_tr.add(ann)
    ann_list = root.get(b"announce-list")
    if isinstance(ann_list, list):
        for tier in ann_list:
            if not isinstance(tier, list):
                continue
            for item in tier:
                u = _bstr(item).strip()
                if u and u not in seen_tr:
                    trackers.append(u)
                    seen_tr.add(u)

    files: list[dict[str, Any]] = []
    all_raw_count = 0
    if isinstance(info.get(b"files"), list):
        raw_files = info[b"files"]
        all_raw_count = len(raw_files)
        for idx0, ent in enumerate(raw_files):
            if not isinstance(ent, dict):
                continue
            length = int(ent.get(b"length") or 0)
            attr = _bstr(ent.get(b"attr"))
            path_list = ent.get(b"path.utf-8") or ent.get(b"path") or []
            parts = [_bstr(p) for p in path_list if isinstance(p, (bytes, str))]
            is_pad = ("p" in attr) or any(p.startswith("_____padding_file_") for p in parts)
            rel_path = "/".join(parts) if parts else f"file_{idx0 + 1}"
            fname = parts[-1] if parts else rel_path
            ext = os.path.splitext(fname)[1].lower()
            files.append({
                "id": str(idx0 + 1),
                "index0": idx0,
                "name": fname,
                "path": f"{name}/{rel_path}",
                "sizeBytes": length,
                "isVideo": ext in VIDEO_EXTS,
                "ext": ext,
                "isPadding": is_pad,
            })
    else:
        all_raw_count = 1
        length = int(info.get(b"length") or 0)
        ext = os.path.splitext(name)[1].lower()
        files.append({
            "id": "1",
            "index0": 0,
            "name": name,
            "path": name,
            "sizeBytes": length,
            "isVideo": ext in VIDEO_EXTS,
            "ext": ext,
            "isPadding": False,
        })

    selectable = [f for f in files if not f.get("isPadding")]
    total_bytes = sum(int(f["sizeBytes"]) for f in selectable)
    return {
        "name": name,
        "is_private": is_private,
        "is_v2_only": is_v2_only,
        "trackers": trackers,
        "files": selectable,
        "all_files_raw_count": all_raw_count,
        "total_size_bytes": total_bytes,
    }


def extract_and_mask_torrent_secrets(meta: dict[str, Any]) -> list[str]:
    """Register all tracker URLs & passkeys with GitHub Actions ::add-mask:: and return values to scrub."""
    secrets: list[str] = []
    for tr in meta.get("trackers") or []:
        if not tr:
            continue
        mask_value(tr)
        secrets.append(tr)
        try:
            parsed = urllib.parse.urlparse(tr)
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            for k, vals in qs.items():
                if k.lower() in SENSITIVE_QUERY_KEYS or len(vals[0]) >= 12:
                    for v in vals:
                        if len(v) >= 5:
                            mask_value(v)
                            secrets.append(v)
            # Also mask path-embedded 24-64 char hex/alnum passkeys (e.g. /<passkey>/announce)
            for seg in (parsed.path or "").split("/"):
                if len(seg) >= 20 and re.fullmatch(r"[A-Za-z0-9_-]+", seg) and seg.lower() not in ("announce", "scrape"):
                    mask_value(seg)
                    secrets.append(seg)
        except Exception:
            pass
    return secrets


def scrub_tracker_secrets(text: str, known_secrets: list[str] | None = None) -> str:
    """Remove private tracker passkeys and auth query parameters from any user-visible log/error string."""
    if not text:
        return ""
    out = text
    for sec in sorted(set(known_secrets or []), key=len, reverse=True):
        if len(sec) >= 5 and sec in out:
            out = out.replace(sec, "[REDACTED]")
    out = re.sub(
        r"([?&](?:uk|passkey|key|authkey|pid|token|secret|auth)=)[^&\s'\"\]\)]+",
        r"\1[REDACTED]",
        out,
        flags=re.I,
    )
    out = re.sub(r"(/[0-9a-fA-F]{24,64}/(?:announce|scrape))", "/[REDACTED]/announce", out)
    return out


def expand_index_set(expr: str) -> set[int]:
    result: set[int] = set()
    for part in expr.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            if a.strip().isdigit() and b.strip().isdigit():
                lo, hi = int(a.strip()), int(b.strip())
                result.update(range(min(lo, hi), max(lo, hi) + 1))
        elif part.isdigit():
            result.add(int(part))
    return result


def _fmt_speed(bps: float) -> str:
    if bps <= 0:
        return "0 B/s"
    if bps >= 1_048_576:
        return f"{bps / 1_048_576:.1f} MB/s"
    if bps >= 1024:
        return f"{bps / 1024:.0f} KB/s"
    return f"{int(bps)} B/s"


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _ensure_transmission_daemon() -> bool:
    if shutil.which("transmission-daemon"):
        return True
    if os.name != "posix":
        return False
    print("[torrent] installing transmission-daemon on demand...", flush=True)
    res = subprocess.run(
        ["bash", "-c", "sudo apt-get update -qq && DEBIAN_FRONTEND=noninteractive sudo apt-get install -y -qq transmission-daemon"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        check=False,
    )
    if res.returncode != 0:
        print(f"[torrent] transmission-daemon install failed (rc={res.returncode}); will use aria2c fallback.", flush=True)
        return False
    # Stop Ubuntu's auto-started system service so it never holds resources
    subprocess.run(["bash", "-c", "sudo systemctl stop transmission-daemon 2>/dev/null || true"], check=False)
    return bool(shutil.which("transmission-daemon"))


class TransmissionSession:
    """Isolated ephemeral transmission-daemon instance with JSON-RPC control and clean shutdown."""

    def __init__(
        self,
        work_dir: str,
        download_dir: str,
        is_private: bool = False,
        keep_seeding: bool = False,
        known_secrets: list[str] | None = None,
    ) -> None:
        self.work_dir = work_dir
        self.download_dir = os.path.abspath(download_dir)
        self.cfg_dir = os.path.join(work_dir, f"tx_cfg_{random.randint(1000, 9999)}")
        self.log_path = os.path.join(self.cfg_dir, "transmission.log")
        self.is_private = is_private
        self.keep_seeding = keep_seeding
        self.known_secrets = list(known_secrets or [])
        self.rpc_port = _find_free_port()
        self.peer_port = random.randint(51413, 58999)
        self.rpc_url = f"http://127.0.0.1:{self.rpc_port}/transmission/rpc"
        self.session_id = ""
        self.torrent_id: int | None = None
        self.proc: subprocess.Popen[Any] | None = None
        self._http = requests.Session()

    def start(self) -> None:
        os.makedirs(self.cfg_dir, exist_ok=True)
        os.makedirs(os.path.join(self.cfg_dir, "resume"), exist_ok=True)
        os.makedirs(os.path.join(self.cfg_dir, "torrents"), exist_ok=True)
        os.makedirs(os.path.join(self.cfg_dir, "blocklists"), exist_ok=True)
        os.makedirs(self.download_dir, exist_ok=True)

        settings = {
            "download-dir": self.download_dir,
            "incomplete-dir-enabled": False,
            "rpc-enabled": True,
            "rpc-bind-address": "127.0.0.1",
            "rpc-port": self.rpc_port,
            "rpc-authentication-required": False,
            "rpc-whitelist-enabled": False,
            "rpc-host-whitelist-enabled": False,
            "dht-enabled": not self.is_private,
            "pex-enabled": not self.is_private,
            "lpd-enabled": False,
            "utp-enabled": True,
            "encryption": 1,
            "peer-port": self.peer_port,
            "peer-port-random-on-start": False,
            "port-forwarding-enabled": False,
            "peer-limit-global": 200,
            "peer-limit-per-torrent": 120,
            "preallocation": 0,
            "rename-partial-files": True,
            "ratio-limit-enabled": not self.keep_seeding,
            "ratio-limit": 0.0,
            "idle-seeding-limit-enabled": False,
            "scrape-paused-torrents-enabled": False,
            "script-torrent-done-enabled": False,
            "start-added-torrents": True,
            "trash-original-torrent-files": False,
        }
        with open(os.path.join(self.cfg_dir, "settings.json"), "w", encoding="utf-8") as fh:
            json.dump(settings, fh, indent=2)

        cmd = [
            "transmission-daemon",
            "--foreground",
            "--no-auth",
            "--port", str(self.rpc_port),
            "--config-dir", self.cfg_dir,
            "--download-dir", self.download_dir,
            "--logfile", self.log_path,
            "--log-level=error",
        ]
        self.proc = subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

        # Wait up to 15s for RPC endpoint to come alive
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"transmission-daemon exited unexpectedly (code {self.proc.returncode})")
            try:
                self.rpc("session-get", {"fields": ["version"]})
                return
            except Exception:
                time.sleep(0.25)
        raise RuntimeError("Timed out waiting for transmission-daemon RPC to start.")

    def rpc(self, method: str, arguments: dict[str, Any] | None = None, timeout: float = 15.0) -> dict[str, Any]:
        payload: dict[str, Any] = {"method": method}
        if arguments is not None:
            payload["arguments"] = arguments
        for _ in range(3):
            headers = {"Content-Type": "application/json"}
            if self.session_id:
                headers["X-Transmission-Session-Id"] = self.session_id
            resp = self._http.post(self.rpc_url, json=payload, headers=headers, timeout=timeout)
            if resp.status_code == 409:
                self.session_id = resp.headers.get("X-Transmission-Session-Id", "")
                continue
            resp.raise_for_status()
            data = resp.json()
            if data.get("result") != "success":
                raise RuntimeError(f"Transmission RPC {method} failed: {data.get('result')}")
            return data.get("arguments") or {}
        raise RuntimeError(f"Transmission RPC {method} failed session handshake")

    def get_stats_summary(self) -> tuple[int, int, float]:
        """Return (downloaded_bytes, uploaded_bytes, upload_ratio) for the active torrent."""
        if self.torrent_id is None or self.proc is None or self.proc.poll() is not None:
            return 0, 0, 0.0
        try:
            res = self.rpc("torrent-get", {
                "ids": [self.torrent_id],
                "fields": ["downloadedEver", "uploadedEver", "uploadRatio"],
            }, timeout=6.0)
            torrents = res.get("torrents") or []
            if torrents:
                t = torrents[0]
                return (
                    int(t.get("downloadedEver") or 0),
                    int(t.get("uploadedEver") or 0),
                    float(t.get("uploadRatio") or 0.0),
                )
        except Exception:
            pass
        return 0, 0, 0.0

    def close(self, delete_data: bool = False) -> None:
        """Stop torrent cleanly (sends event=stopped to tracker!) and terminate daemon."""
        if self.proc is not None and self.proc.poll() is None:
            if self.torrent_id is not None:
                try:
                    dl_b, up_b, ratio = self.get_stats_summary()
                    if self.is_private and up_b > 0:
                        print(
                            f"[torrent] private tracker session summary: uploaded {up_b / 1_048_576:.1f} MB "
                            f"(downloaded {dl_b / 1_048_576:.1f} MB, ratio {max(0.0, ratio):.2f})",
                            flush=True,
                        )
                except Exception:
                    pass
                try:
                    self.rpc("torrent-stop", {"ids": [self.torrent_id]}, timeout=5.0)
                    time.sleep(0.8)  # Allow clean event=stopped announce to reach tracker
                    self.rpc(
                        "torrent-remove",
                        {"ids": [self.torrent_id], "delete-local-data": bool(delete_data)},
                        timeout=5.0,
                    )
                except Exception:
                    pass
            try:
                self.proc.terminate()
                self.proc.wait(timeout=6)
            except Exception:
                try:
                    self.proc.kill()
                    self.proc.wait(timeout=3)
                except Exception:
                    pass
        self.proc = None
        self.torrent_id = None
        shutil.rmtree(self.cfg_dir, ignore_errors=True)


def _summarize_tracker_state(tracker_stats: list[dict[str, Any]], known_secrets: list[str]) -> tuple[int, int, str | None, bool]:
    """Return (max_seeders, max_leechers, last_error_scrubbed, any_succeeded)."""
    max_seeds = -1
    max_leech = -1
    any_ok = False
    errors: list[str] = []
    for ts in tracker_stats or []:
        sc = int(ts.get("seederCount") if ts.get("seederCount") is not None else -1)
        lc = int(ts.get("leecherCount") if ts.get("leecherCount") is not None else -1)
        if sc > max_seeds:
            max_seeds = sc
        if lc > max_leech:
            max_leech = lc
        if ts.get("lastAnnounceSucceeded"):
            any_ok = True
        else:
            res = str(ts.get("lastAnnounceResult") or "").strip()
            if res and res.lower() not in ("success", ""):
                errors.append(scrub_tracker_secrets(res, known_secrets))
    err_msg = errors[0][:180] if (errors and not any_ok) else None
    return max_seeds, max_leech, err_msg, any_ok


def download_torrent_smart(
    target: str,
    out_dir: str,
    work_dir: str,
    selected_files: str | None = None,
    progress_cb: ProgressFn | None = None,
    keep_private_seeding: bool = True,
) -> tuple[list[str], TransmissionSession | None]:
    """
    Download a .torrent file or magnet URI via Transmission 4.x (preferred) or hardened aria2c fallback.
    Returns (selected_local_file_paths, optional_background_seeding_session).
    """
    is_local_torrent = os.path.isfile(target)
    meta: dict[str, Any] | None = None
    known_secrets: list[str] = []
    is_private = False

    if is_local_torrent:
        meta = parse_torrent_file(target)
        is_private = bool(meta["is_private"])
        known_secrets = extract_and_mask_torrent_secrets(meta)
        if meta.get("is_v2_only"):
            raise RuntimeError(
                "This .torrent uses BitTorrent v2-only format without v1 compatibility, "
                "which is not supported by Transmission/aria2. Re-export as a hybrid or v1 .torrent."
            )
        print(
            f"[torrent] parsed .torrent: files={len(meta['files'])} total={meta['total_size_bytes'] / 1_048_576:.1f} MB "
            f"private={is_private} trackers={len(meta['trackers'])}",
            flush=True,
        )

    if _ensure_transmission_daemon():
        return _download_via_transmission(
            target=target,
            out_dir=out_dir,
            work_dir=work_dir,
            meta=meta,
            is_private=is_private,
            known_secrets=known_secrets,
            selected_files=selected_files,
            progress_cb=progress_cb,
            keep_private_seeding=keep_private_seeding,
        )

    files = _download_via_aria2_fallback(
        target=target,
        out_dir=out_dir,
        meta=meta,
        is_private=is_private,
        known_secrets=known_secrets,
        selected_files=selected_files,
        progress_cb=progress_cb,
    )
    return files, None


def _download_via_transmission(
    target: str,
    out_dir: str,
    work_dir: str,
    meta: dict[str, Any] | None,
    is_private: bool,
    known_secrets: list[str],
    selected_files: str | None,
    progress_cb: ProgressFn | None,
    keep_private_seeding: bool,
) -> tuple[list[str], TransmissionSession | None]:
    session = TransmissionSession(
        work_dir=work_dir,
        download_dir=out_dir,
        is_private=is_private,
        keep_seeding=(is_private and keep_private_seeding),
        known_secrets=known_secrets,
    )
    keep_alive = False
    try:
        session.start()
        ver_info = session.rpc("session-get", {"fields": ["version"]})
        print(f"[torrent] started Transmission {ver_info.get('version', '?')} (private={is_private})", flush=True)

        add_args: dict[str, Any] = {"download-dir": os.path.abspath(out_dir), "paused": False}
        wanted_idx0: list[int] | None = None
        unwanted_idx0: list[int] | None = None

        if meta is not None and os.path.isfile(target):
            with open(target, "rb") as fh:
                add_args["metainfo"] = base64.b64encode(fh.read()).decode("ascii")
            total_raw = int(meta.get("all_files_raw_count") or len(meta["files"]))
            if selected_files and selected_files != "all" and total_raw > 1:
                wanted_1based = expand_index_set(selected_files)
                wanted_idx0 = sorted(i - 1 for i in wanted_1based if 1 <= i <= total_raw)
                unwanted_idx0 = [i for i in range(total_raw) if i not in set(wanted_idx0)]
                if wanted_idx0:
                    add_args["files-wanted"] = wanted_idx0
                if unwanted_idx0:
                    add_args["files-unwanted"] = unwanted_idx0
        else:
            add_args["filename"] = target

        added = session.rpc("torrent-add", add_args)
        t_obj = added.get("torrent-added") or added.get("torrent-duplicate")
        if not t_obj or "id" not in t_obj:
            raise RuntimeError("Transmission did not accept the torrent/magnet source.")
        tid = int(t_obj["id"])
        session.torrent_id = tid

        # Append extra healthy public trackers ONLY for non-private torrents/magnets
        if not is_private:
            try:
                session.rpc("torrent-set", {"ids": [tid], "trackerAdd": PUBLIC_TRACKERS})
            except Exception:
                pass

        applied_magnet_selection = meta is not None
        last_progress_at = time.monotonic()
        last_bytes = -1
        started_at = time.monotonic()
        stall_limit_sec = 420.0  # 7 min with zero progress
        tracker_err_limit_sec = 150.0  # 2.5 min if tracker explicitly rejected the torrent
        first_fatal_tracker_err_at: float | None = None

        fields = [
            "id", "status", "isPrivate", "percentDone", "metadataPercentComplete",
            "rateDownload", "rateUpload", "downloadedEver", "uploadedEver",
            "leftUntilDone", "sizeWhenDone", "eta", "peersConnected",
            "peersSendingToUs", "peersGettingFromUs", "error", "errorString",
            "files", "fileStats", "trackerStats",
        ]

        while True:
            if session.proc is None or session.proc.poll() is not None:
                raise RuntimeError("transmission-daemon terminated unexpectedly during download.")

            res = session.rpc("torrent-get", {"ids": [tid], "fields": fields})
            torrents = res.get("torrents") or []
            if not torrents:
                raise RuntimeError("Torrent disappeared from Transmission session.")
            t = torrents[0]

            # Update privacy flag if resolved from magnet metadata
            if t.get("isPrivate") and not is_private:
                is_private = True
                session.is_private = True

            meta_pct = float(t.get("metadataPercentComplete") or 0.0)
            if not applied_magnet_selection and meta_pct >= 1.0:
                t_files = t.get("files") or []
                if selected_files and selected_files != "all" and len(t_files) > 1:
                    wanted_1based = expand_index_set(selected_files)
                    w0 = sorted(i - 1 for i in wanted_1based if 1 <= i <= len(t_files))
                    u0 = [i for i in range(len(t_files)) if i not in set(w0)]
                    set_args: dict[str, Any] = {"ids": [tid]}
                    if w0:
                        set_args["files-wanted"] = w0
                    if u0:
                        set_args["files-unwanted"] = u0
                    session.rpc("torrent-set", set_args)
                applied_magnet_selection = True

            # Check hard Transmission errors (e.g. disk full, permission denied), ignoring transient resume-file warnings
            err_code = int(t.get("error") or 0)
            err_str = scrub_tracker_secrets(str(t.get("errorString") or "").strip(), known_secrets)
            if err_code == 3 and err_str and "resume file" not in err_str.lower():  # TR_STAT_LOCAL_ERROR
                raise RuntimeError(f"Torrent local error: {err_str}")

            max_seeds, max_leech, tracker_err, tracker_ok = _summarize_tracker_state(
                t.get("trackerStats") or [], known_secrets
            )
            dl_ever = int(t.get("downloadedEver") or 0)
            rate_dl = float(t.get("rateDownload") or 0.0)
            rate_up = float(t.get("rateUpload") or 0.0)
            left = int(t.get("leftUntilDone") or 0)
            size_when_done = int(t.get("sizeWhenDone") or 0)
            pct = float(t.get("percentDone") or 0.0) * 100.0
            peers_conn = int(t.get("peersConnected") or 0)
            peers_send = int(t.get("peersSendingToUs") or 0)
            eta_raw = int(t.get("eta") or -1)
            eta = eta_raw if eta_raw > 0 else None
            status_code = int(t.get("status") or 0)

            now = time.monotonic()
            if dl_ever > last_bytes or rate_dl > 0:
                last_bytes = dl_ever
                last_progress_at = now
                first_fatal_tracker_err_at = None

            # Completion check (all wanted files finished!)
            if meta_pct >= 1.0 and applied_magnet_selection and size_when_done > 0 and left == 0:
                if progress_cb:
                    progress_cb(100.0, _fmt_speed(rate_dl) if rate_dl > 0 else None, 0, "Torrent download complete")
                break

            # Build rich human-friendly status line
            if progress_cb:
                if meta_pct < 1.0:
                    lbl = f"Fetching magnet metadata ({peers_conn} peers)..."
                    progress_cb(0.0, f"{peers_conn} peers", None, lbl)
                elif status_code in (1, 2):  # checking local files
                    progress_cb(pct, None, None, f"Verifying torrent files ({pct:.0f}%)")
                elif rate_dl <= 0:
                    seed_txt = f"{max_seeds} seeds" if max_seeds >= 0 else "tracker pending"
                    if tracker_err and (now - started_at) > 15:
                        lbl = f"Waiting for tracker ({tracker_err[:60]})"
                    else:
                        lbl = f"Connecting to peers ({peers_conn} peers · {seed_txt})"
                    progress_cb(pct, f"0 B/s · {peers_conn} peers", None, lbl)
                else:
                    peer_info = f"{peers_send}/{peers_conn} peers" if peers_conn > 0 else "0 peers"
                    if max_seeds >= 0:
                        peer_info += f" · {max_seeds} seeds"
                    if is_private and rate_up >= 50_000:
                        peer_info += f" · ↑{_fmt_speed(rate_up)}"
                    progress_cb(pct, f"{_fmt_speed(rate_dl)} · {peer_info}", eta, f"Downloading ({pct:.0f}%)")

            # Detect fatal tracker rejection or prolonged stall
            if tracker_err and not tracker_ok and dl_ever == 0 and peers_conn == 0:
                if first_fatal_tracker_err_at is None:
                    first_fatal_tracker_err_at = now
                elif (now - first_fatal_tracker_err_at) >= tracker_err_limit_sec:
                    raise RuntimeError(f"Tracker error: {tracker_err}")

            stalled_for = now - last_progress_at
            if meta_pct < 1.0 and stalled_for >= 180.0:
                raise RuntimeError("Magnet metadata timed out after 3m (no active peers reached).")
            if stalled_for >= stall_limit_sec:
                detail = f"Tracker: {tracker_err}" if tracker_err else (
                    f"tracker reported {max_seeds} seeds, {max_leech} leechers" if max_seeds >= 0 else "no seeders reachable"
                )
                raise RuntimeError(f"Torrent stalled at {pct:.1f}% for 7m ({detail}).")

            time.sleep(2.0)

        # Collect ONLY wanted files from Transmission's exact file table (prevents boundary-piece spillover!)
        final_res = session.rpc("torrent-get", {"ids": [tid], "fields": ["files", "fileStats"]})
        final_t = (final_res.get("torrents") or [{}])[0]
        t_files = final_t.get("files") or []
        t_stats = final_t.get("fileStats") or []

        selected_paths: list[str] = []
        for idx, finfo in enumerate(t_files):
            wanted = True if idx >= len(t_stats) else bool(t_stats[idx].get("wanted", True))
            if not wanted:
                continue
            rel = str(finfo.get("name") or "")
            if not rel:
                continue
            full = os.path.abspath(os.path.join(out_dir, rel))
            if os.path.isfile(full) and os.path.getsize(full) > 0:
                selected_paths.append(full)

        if not selected_paths:
            raise RuntimeError("Torrent finished but no selected files were found on disk.")

        # On private torrents, keep Transmission running in the background while FFmpeg encodes
        # so the runner legitimately seeds back upload credit to help maintain tracker ratio!
        if is_private and keep_private_seeding:
            keep_alive = True
            print(
                "[torrent] private torrent downloaded — keeping Transmission seeding in background "
                "during encode/upload to help maintain your tracker ratio.",
                flush=True,
            )
            return selected_paths, session

        session.close(delete_data=False)
        return selected_paths, None
    except Exception:
        session.close(delete_data=False)
        raise
    finally:
        if not keep_alive:
            session.close(delete_data=False)


def resolve_magnet_via_transmission(magnet_uri: str, out_dir: str, timeout_sec: int = 180) -> dict[str, Any] | None:
    """Resolve a magnet URI's file list via Transmission 4.x (supports uTP + DHT + PEX)."""
    if not _ensure_transmission_daemon():
        return None
    session = TransmissionSession(work_dir=out_dir, download_dir=out_dir, is_private=False, keep_seeding=False)
    try:
        session.start()
        added = session.rpc("torrent-add", {"filename": magnet_uri, "download-dir": os.path.abspath(out_dir), "paused": False})
        t_obj = added.get("torrent-added") or added.get("torrent-duplicate")
        if not t_obj or "id" not in t_obj:
            return None
        tid = int(t_obj["id"])
        session.torrent_id = tid
        try:
            session.rpc("torrent-set", {"ids": [tid], "trackerAdd": PUBLIC_TRACKERS})
        except Exception:
            pass

        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            res = session.rpc("torrent-get", {
                "ids": [tid],
                "fields": ["name", "metadataPercentComplete", "files", "totalSize", "torrentFile", "isPrivate"],
            })
            torrents = res.get("torrents") or []
            if torrents and float(torrents[0].get("metadataPercentComplete") or 0.0) >= 1.0:
                t = torrents[0]
                # Stop immediately so inspect never downloads media pieces
                try:
                    session.rpc("torrent-stop", {"ids": [tid]}, timeout=5.0)
                except Exception:
                    pass
                items: list[dict[str, Any]] = []
                for idx0, f in enumerate(t.get("files") or []):
                    rel = str(f.get("name") or f"file_{idx0 + 1}")
                    fname = os.path.basename(rel) or rel
                    if fname.startswith("_____padding_file_"):
                        continue
                    ext = os.path.splitext(fname)[1].lower()
                    items.append({
                        "id": str(idx0 + 1),
                        "name": fname,
                        "path": rel,
                        "sizeBytes": int(f.get("length") or 0),
                        "isVideo": ext in VIDEO_EXTS,
                        "ext": ext,
                    })
                t_b64: str | None = None
                tfile = str(t.get("torrentFile") or "")
                if tfile and os.path.isfile(tfile) and os.path.getsize(tfile) <= 2_500_000:
                    with open(tfile, "rb") as fh:
                        t_b64 = base64.b64encode(fh.read()).decode("ascii")
                return {
                    "source_type": "magnet",
                    "title": str(t.get("name") or (items[0]["name"] if items else "Torrent")),
                    "files": items,
                    "total_size_bytes": sum(int(i["sizeBytes"]) for i in items),
                    "torrent_b64": t_b64,
                }
            time.sleep(1.5)
        return None
    finally:
        session.close(delete_data=True)


def _download_via_aria2_fallback(
    target: str,
    out_dir: str,
    meta: dict[str, Any] | None,
    is_private: bool,
    known_secrets: list[str],
    selected_files: str | None,
    progress_cb: ProgressFn | None,
) -> list[str]:
    os.makedirs(out_dir, exist_ok=True)
    cmd = [
        "aria2c",
        "--dir", out_dir,
        "--seed-time=0",
        "--bt-stop-timeout=420",
        "--bt-max-peers=120",
        "--bt-remove-unselected-file=true",
        "--bt-tracker-connect-timeout=25",
        "--bt-tracker-timeout=25",
        "--file-allocation=none",
        "--summary-interval=3",
        "--console-log-level=warn",
        "--download-result=hide",
        f"--enable-dht={'false' if is_private else 'true'}",
        f"--enable-peer-exchange={'false' if is_private else 'true'}",
        "--bt-enable-lpd=false",
    ]
    if not is_private:
        cmd.extend([
            "--dht-entry-point=dht.transmissionbt.com:6881",
            f"--bt-tracker={','.join(PUBLIC_TRACKERS)}",
        ])
    if selected_files and selected_files != "all":
        cmd.append(f"--select-file={selected_files}")
    cmd.append(target)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
    )
    err_tail: list[str] = []
    try:
        assert proc.stdout is not None
        for raw in proc.stdout:
            line = raw.strip()
            if not line:
                continue
            pct_m = re.search(r"\((\d{1,3})%\)", line)
            dl_m = re.search(r"DL:([0-9.]+[A-Za-z]+)", line)
            eta_m = re.search(r"ETA:([0-9dhms]+)", line)
            sd_m = re.search(r"SD:(\d+)", line)
            cn_m = re.search(r"CN:(\d+)", line)
            if pct_m or dl_m or cn_m:
                pct = float(pct_m.group(1)) if pct_m else 0.0
                speed = f"{dl_m.group(1)}/s" if dl_m else "0 B/s"
                extra = ""
                if cn_m:
                    extra += f" · {cn_m.group(1)} peers"
                if sd_m:
                    extra += f" · {sd_m.group(1)} seeds"
                if progress_cb:
                    progress_cb(pct, f"{speed}{extra}", None, None)
            elif not line.startswith("[#"):
                clean = scrub_tracker_secrets(line, known_secrets)
                if clean:
                    err_tail.append(clean)
                    if len(err_tail) > 10:
                        err_tail.pop(0)
        rc = proc.wait()
    except Exception:
        try:
            proc.terminate()
            proc.wait(timeout=4)
        except Exception:
            proc.kill()
        raise

    # Strictly filter to selected_files if metadata is known (prevents boundary-piece spillover!)
    allowed_rel: set[str] | None = None
    if meta and selected_files and selected_files != "all":
        wanted = expand_index_set(selected_files)
        allowed_rel = {
            os.path.normpath(f["path"])
            for f in meta["files"]
            if int(f["id"]) in wanted
        }

    found: list[str] = []
    for root, _, names in os.walk(out_dir):
        for n in sorted(names):
            if n.endswith((".aria2", ".part", ".tmp")):
                continue
            full = os.path.join(root, n)
            if not os.path.isfile(full) or os.path.getsize(full) <= 0:
                continue
            if allowed_rel is not None:
                rel = os.path.normpath(os.path.relpath(full, out_dir))
                if rel not in allowed_rel:
                    continue
            found.append(full)

    if rc != 0 and not found:
        detail = err_tail[-1] if err_tail else f"aria2c exit {rc}; possibly 0 seeders or blocked client"
        raise RuntimeError(f"Torrent download failed: {detail[:300]}")
    return found
