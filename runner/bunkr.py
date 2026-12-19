"""Zero-extra-disk streaming chunked uploader for Bunkr (dash.bunkr.cr)."""

from __future__ import annotations

import math
import mimetypes
import os
import re
import time
import urllib.parse
import uuid
from typing import Any, Callable

import requests

from crypto_util import log_info

BUNKR_API_BASE = "https://dash.bunkr.cr/api"
BUNKR_SAFE_MAX_BYTES = 1_950_000_000  # 50 MB buffer below 2000MB hard limit
RETRYABLE_HTTP_CODES = {408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530}
GATEWAY_RETRYABLE_HTTP_CODES = RETRYABLE_HTTP_CODES - {500}


def _node_host(url: str) -> str:
    return urllib.parse.urlparse(url).netloc or url

MIME_FALLBACK = {
    ".mp4": "video/mp4",
    ".m4v": "video/mp4",
    ".mkv": "video/x-matroska",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".avi": "video/x-msvideo",
    ".ts": "video/mp2t",
    ".m4a": "audio/mp4",
    ".opus": "audio/ogg",
    ".ogg": "audio/ogg",
    ".flac": "audio/flac",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".zip": "application/zip",
    ".7z": "application/x-7z-compressed",
    ".rar": "application/vnd.rar",
    ".srt": "text/plain",
    ".ass": "text/plain",
    ".vtt": "text/vtt",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}

DEFAULT_HEADERS = {
    "Accept": "application/json",
    "Origin": "https://dash.bunkr.cr",
    "Referer": "https://dash.bunkr.cr/",
    "User-Agent": (
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    ),
}


def _parse_size_mb(value: str | int | None, fallback_mb: int) -> int:
    if isinstance(value, (int, float)) and value > 0:
        return int(value)
    if isinstance(value, str):
        m = re.search(r"(\d+)", value)
        if m:
            return int(m.group(1))
    return fallback_mb


def guess_mime_type(file_path: str) -> str:
    ext = os.path.splitext(file_path)[1].lower()
    if ext in MIME_FALLBACK:
        return MIME_FALLBACK[ext]
    if re.fullmatch(r"\.(z\d{2,}|\d{3})", ext):
        return "application/octet-stream"
    guessed, _ = mimetypes.guess_type(file_path)
    return guessed or "application/octet-stream"


def _split_ext_compound(name: str) -> tuple[str, str]:
    """Split filename into (stem, ext), keeping compound archive extensions like .zip.001 intact."""
    stem, ext = os.path.splitext(name)
    if re.fullmatch(r"\.\d{3}", ext.lower()):
        inner_stem, inner_ext = os.path.splitext(stem)
        if inner_ext.lower() in (".zip", ".7z", ".rar", ".tar"):
            return inner_stem, f"{inner_ext}{ext}"
    return stem, ext


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip().strip(".")
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        cleaned = "video.mp4"
    # Keep filename under 180 chars preserving extension (including compound .zip.001)
    stem, ext = _split_ext_compound(cleaned)
    if len(cleaned) > 180:
        stem = stem[: max(10, 180 - len(ext))].rstrip(" ._")
        cleaned = f"{stem}{ext}"
    return cleaned


class BunkrClient:
    def __init__(self, token: str) -> None:
        self.token = token.strip()
        self.session = requests.Session()
        self.session.headers.update(DEFAULT_HEADERS)
        self.max_size_bytes = BUNKR_SAFE_MAX_BYTES
        self.max_chunk_bytes = 90_000_000
        self.default_chunk_bytes = 25_000_000
        self._cached_node_url: str | None = None
        self._cached_node_at: float = 0.0

    def _auth_headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        h = {"token": self.token}
        if extra:
            h.update(extra)
        return h

    def _api_request(
        self,
        method: str,
        path: str,
        *,
        attempts: int = 5,
        retry_codes: set[int] | None = None,
        timeout: int | float = 25,
        **kwargs: Any,
    ) -> requests.Response:
        """Issue a dash.bunkr.cr/api request with automatic retry on transient 5xx/52x blips."""
        codes = retry_codes if retry_codes is not None else RETRYABLE_HTTP_CODES
        url = f"{BUNKR_API_BASE}/{path.lstrip('/')}"
        headers = self._auth_headers(kwargs.pop("headers", None))
        last_resp: requests.Response | None = None
        last_exc: Exception | None = None
        total = max(1, attempts)
        for attempt in range(1, total + 1):
            try:
                resp = self.session.request(
                    method,
                    url,
                    headers=headers,
                    timeout=timeout,
                    **kwargs,
                )
                if resp.status_code == 200 or resp.status_code not in codes or attempt == total:
                    return resp
                last_resp = resp
                log_info(
                    f"[bunkr] {method} /api/{path.lstrip('/')} returned HTTP {resp.status_code} "
                    f"— retrying ({attempt}/{total})...",
                    flush=True,
                )
            except requests.RequestException as exc:
                last_exc = exc
                if attempt == total:
                    raise
                log_info(
                    f"[bunkr] {method} /api/{path.lstrip('/')} error ({exc.__class__.__name__}) "
                    f"— retrying ({attempt}/{total})...",
                    flush=True,
                )
            time.sleep(min(6.0, 1.0 * attempt))
        if last_resp is not None:
            return last_resp
        assert last_exc is not None
        raise last_exc

    def check_health(self) -> dict[str, Any]:
        """Verify Bunkr is online and read dynamic maxSize & chunkSize limits."""
        resp = self._api_request("GET", "check", attempts=6, timeout=20)
        if resp.status_code != 200:
            raise RuntimeError(f"Bunkr /api/check failed with HTTP {resp.status_code}")
        data = resp.json()
        if data.get("maintenance"):
            raise RuntimeError("Bunkr is currently in maintenance mode")
        max_mb = _parse_size_mb(data.get("maxSize"), 2000)
        # Keep a 50 MB decimal buffer below advertised maxSize
        self.max_size_bytes = max(100_000_000, (max_mb - 50) * 1_000_000)
        chunk_cfg = data.get("chunkSize") or {}
        max_chunk_mb = _parse_size_mb(chunk_cfg.get("max"), 95)
        def_chunk_mb = _parse_size_mb(chunk_cfg.get("default"), 25)
        self.max_chunk_bytes = max(10_000_000, min(max_chunk_mb - 5, 90) * 1_000_000)
        self.default_chunk_bytes = max(5_000_000, def_chunk_mb * 1_000_000)
        return data

    def probe_node(self, upload_url: str) -> tuple[bool, str]:
        """Lightweight HEAD probe to catch dead/502 storage nodes before uploading chunks."""
        try:
            resp = self.session.head(upload_url, timeout=(6, 8), allow_redirects=False)
            if resp.status_code in RETRYABLE_HTTP_CODES:
                return False, f"HTTP {resp.status_code}"
            # Healthy POST-only upload endpoints normally respond 404/405/401/200
            return True, f"HTTP {resp.status_code}"
        except requests.RequestException as exc:
            return False, exc.__class__.__name__

    def get_upload_node(
        self,
        exclude: set[str] | None = None,
        verify_health: bool = True,
        use_cache: bool = False,
    ) -> str:
        """Fetch an active, healthy storage node upload endpoint (skipping dead/excluded nodes)."""
        if (
            use_cache
            and not exclude
            and self._cached_node_url
            and (time.monotonic() - self._cached_node_at) < 300.0
        ):
            return self._cached_node_url

        last_err = ""
        fallback_url: str | None = None
        for attempt in range(1, 13):
            try:
                resp = self.session.get(
                    f"{BUNKR_API_BASE}/node",
                    headers=self._auth_headers(),
                    timeout=25,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    url = (data.get("url") or "").strip().rstrip("/")
                    if data.get("success") and url:
                        fallback_url = url
                        if exclude and url in exclude:
                            time.sleep(0.25)
                            continue
                        if verify_health:
                            ok, reason = self.probe_node(url)
                            if not ok:
                                log_info(
                                    f"[bunkr] skipping unhealthy node {_node_host(url)} ({reason})",
                                    flush=True,
                                )
                                if exclude is not None:
                                    exclude.add(url)
                                last_err = f"{_node_host(url)}: {reason}"
                                time.sleep(0.3)
                                continue
                        self._cached_node_url = url
                        self._cached_node_at = time.monotonic()
                        return url
                    last_err = f"Unexpected /api/node body: {data}"
                else:
                    last_err = f"HTTP {resp.status_code}: {resp.text[:200]}"
            except Exception as exc:
                last_err = str(exc)
            time.sleep(min(8, 2 * attempt))
        if fallback_url:
            self._cached_node_url = fallback_url
            self._cached_node_at = time.monotonic()
            return fallback_url
        raise RuntimeError(f"Failed to acquire Bunkr upload node: {last_err}")

    def create_album(
        self,
        name: str,
        description: str = "",
        public: bool = False,
    ) -> dict[str, Any]:
        clean_name = name.strip()[:120] or "Compressed Videos"
        clean_desc = description.strip()[:300]
        # Bunkr API: `download` = Public Listing on bunkr-albums.io; `public` = Enable public link (/a/<id>)
        payload: dict[str, Any] = {
            "name": clean_name,
            "description": clean_desc,
            "download": bool(public),
            "public": True,
        }
        resp = self._api_request(
            "POST",
            "albums",
            attempts=3,
            retry_codes=GATEWAY_RETRYABLE_HTTP_CODES,
            json=payload,
            timeout=25,
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Failed to create Bunkr album (HTTP {resp.status_code})")
        data = resp.json()
        if not data.get("success"):
            raise RuntimeError(data.get("description") or "Bunkr album creation rejected")
        if data.get("id"):
            try:
                self._api_request(
                    "POST",
                    "albums/edit",
                    attempts=4,
                    json={
                        "id": data["id"],
                        "name": clean_name,
                        "description": clean_desc,
                        "download": bool(public),
                        "public": True,
                        "requestLink": False,
                    },
                    timeout=25,
                )
            except Exception:
                pass
        return data

    def upload_file(
        self,
        file_path: str,
        album_id: str | None = None,
        chunk_mb: int = 50,
        display_name: str | None = None,
        progress_cb: Callable[[int, int, int, int, float], None] | None = None,
    ) -> dict[str, Any]:
        """Upload a file directly to Bunkr using streaming in-memory chunks (0 extra disk)."""
        file_size = os.path.getsize(file_path)
        if file_size <= 0:
            raise RuntimeError("Cannot upload empty 0-byte file")
        if file_size > self.max_size_bytes:
            raise RuntimeError(
                f"File size ({file_size / 1_000_000:.1f} MB) exceeds Bunkr safe limit "
                f"({self.max_size_bytes / 1_000_000:.0f} MB)"
            )

        file_name = sanitize_filename(display_name or os.path.basename(file_path))
        mime_type = guess_mime_type(file_name)
        chunk_bytes = max(10_000_000, min(int(chunk_mb) * 1_000_000, self.max_chunk_bytes))
        album_str = str(album_id).strip() if album_id not in (None, "", "0") else ""

        bad_nodes: set[str] = set()
        upload_url = self.get_upload_node(exclude=bad_nodes, verify_health=True, use_cache=True)
        log_info(
            f"[bunkr] uploading {file_size / 1_000_000:.1f} MB via {_node_host(upload_url)} "
            f"(chunk={chunk_bytes // 1_000_000} MB, mode={'single' if file_size <= chunk_bytes else 'chunked'})",
            flush=True,
        )

        if file_size <= chunk_bytes:
            url = self._upload_single(
                file_path, file_name, mime_type, file_size, album_str, upload_url, bad_nodes, progress_cb
            )
        else:
            url = self._upload_chunked(
                file_path, file_name, mime_type, file_size, chunk_bytes, album_str, upload_url, bad_nodes, progress_cb
            )

        return {"url": url, "name": file_name, "size": file_size}

    def _next_node(self, prev_url: str, bad_nodes: set[str], round_idx: int) -> tuple[str, bool]:
        """Mark prev_url unhealthy and select another node. Returns (url, pool_was_reset)."""
        self._cached_node_url = None
        self._cached_node_at = 0.0
        bad_nodes.add(prev_url)
        candidate = self.get_upload_node(exclude=bad_nodes, verify_health=True)
        if candidate not in bad_nodes:
            return candidate, False
        # Every rotated node failed; reset pool so we can retry after outage backoff
        bad_nodes.clear()
        wait_s = min(90, 15 * round_idx)
        log_info(f"[bunkr] all upload nodes unhealthy; waiting {wait_s}s before retrying pool...", flush=True)
        time.sleep(wait_s)
        return self.get_upload_node(exclude=bad_nodes, verify_health=True), True

    def _upload_single(
        self,
        file_path: str,
        file_name: str,
        mime_type: str,
        file_size: int,
        album_str: str,
        upload_url: str,
        bad_nodes: set[str],
        progress_cb: Callable[[int, int, int, int, float], None] | None,
    ) -> str:
        last_err = ""
        current_url = upload_url
        max_attempts = 6
        for attempt in range(1, max_attempts + 1):
            t0 = time.monotonic()
            extra = {"albumid": album_str} if album_str else None
            uploaded_url: str | None = None
            try:
                with open(file_path, "rb") as fh:
                    files = {"files[]": (file_name, fh, mime_type)}
                    resp = self.session.post(
                        current_url,
                        headers=self._auth_headers(extra),
                        files=files,
                        timeout=(30, 600),
                    )
                if resp.status_code == 200:
                    data = resp.json()
                    url = self._extract_url(data)
                    if url:
                        uploaded_url = url
                    else:
                        last_err = f"Missing URL in Bunkr response: {resp.text[:250]}"
                elif resp.status_code in RETRYABLE_HTTP_CODES:
                    last_err = f"HTTP {resp.status_code} on {_node_host(current_url)}: {resp.text[:180]}"
                else:
                    raise RuntimeError(f"Bunkr rejected upload (HTTP {resp.status_code}): {resp.text[:250]}")
            except RuntimeError:
                raise
            except Exception as exc:
                last_err = f"{_node_host(current_url)}: {exc}"

            if uploaded_url:
                elapsed = max(0.05, time.monotonic() - t0)
                if progress_cb:
                    progress_cb(file_size, file_size, 1, 1, (file_size / 1_000_000) / elapsed)
                return uploaded_url

            if attempt < max_attempts:
                prev = current_url
                try:
                    current_url, pool_reset = self._next_node(prev, bad_nodes, attempt)
                except Exception:
                    pool_reset = False
                if not pool_reset:
                    wait_s = 2 if current_url != prev else min(45, 4 * attempt)
                    log_info(
                        f"[bunkr] single retry {attempt}/{max_attempts - 1} -> {_node_host(current_url)} "
                        f"in {wait_s}s ({last_err})",
                        flush=True,
                    )
                    time.sleep(wait_s)
        raise RuntimeError(f"Bunkr single upload failed after {max_attempts} attempts: {last_err}")

    def _upload_chunked(
        self,
        file_path: str,
        file_name: str,
        mime_type: str,
        file_size: int,
        chunk_bytes: int,
        album_str: str,
        upload_url: str,
        bad_nodes: set[str],
        progress_cb: Callable[[int, int, int, int, float], None] | None,
    ) -> str:
        current_url = upload_url
        cur_chunk_bytes = chunk_bytes
        max_rounds = 6
        last_round_err = ""

        for round_idx in range(1, max_rounds + 1):
            if round_idx >= 5 and cur_chunk_bytes > 15_000_000:
                cur_chunk_bytes = 15_000_000
            elif round_idx >= 3 and cur_chunk_bytes > self.default_chunk_bytes:
                cur_chunk_bytes = self.default_chunk_bytes

            total_chunks = math.ceil(file_size / cur_chunk_bytes)
            dz_uuid = str(uuid.uuid4())
            uploaded_bytes = 0
            overall_start = time.monotonic()
            node_failed = False

            if round_idx > 1:
                log_info(
                    f"[bunkr] failover round {round_idx}/{max_rounds} via {_node_host(current_url)} "
                    f"(chunk={cur_chunk_bytes // 1_000_000} MB, chunks={total_chunks})",
                    flush=True,
                )

            with open(file_path, "rb") as fh:
                for idx in range(total_chunks):
                    offset = idx * cur_chunk_bytes
                    fh.seek(offset)
                    chunk_data = fh.read(cur_chunk_bytes)
                    if not chunk_data:
                        break

                    form_fields = {
                        "dzuuid": dz_uuid,
                        "dzchunkindex": str(idx),
                        "dztotalfilesize": str(file_size),
                        "dzchunksize": str(cur_chunk_bytes),
                        "dztotalchunkcount": str(total_chunks),
                        "dzchunkbyteoffset": str(offset),
                    }

                    # Fail fast on chunk 1 so a dead node swaps immediately without stalling
                    max_chunk_tries = 2 if idx == 0 else 3
                    chunk_ok = False
                    last_err = ""
                    shrink_chunk = False
                    for attempt in range(1, max_chunk_tries + 1):
                        try:
                            resp = self.session.post(
                                current_url,
                                headers=self._auth_headers(),
                                data=form_fields,
                                files={"files[]": (file_name, chunk_data, mime_type)},
                                timeout=(30, 600),
                            )
                            if 200 <= resp.status_code < 300:
                                chunk_ok = True
                                break
                            if resp.status_code == 413 and cur_chunk_bytes > 15_000_000:
                                last_err = f"HTTP 413 (chunk too large at {cur_chunk_bytes // 1_000_000} MB)"
                                shrink_chunk = True
                                break
                            if resp.status_code in RETRYABLE_HTTP_CODES:
                                last_err = f"HTTP {resp.status_code} on {_node_host(current_url)}: {resp.text[:160]}"
                            else:
                                raise RuntimeError(
                                    f"Bunkr chunk {idx + 1}/{total_chunks} rejected "
                                    f"(HTTP {resp.status_code}): {resp.text[:200]}"
                                )
                        except RuntimeError:
                            raise
                        except Exception as exc:
                            last_err = f"{_node_host(current_url)}: {exc}"

                        if attempt < max_chunk_tries:
                            wait_s = min(30, 3 * (2 ** (attempt - 1)))
                            log_info(
                                f"[bunkr] chunk {idx + 1}/{total_chunks} retry {attempt}/{max_chunk_tries - 1} "
                                f"in {wait_s}s ({last_err})",
                                flush=True,
                            )
                            time.sleep(wait_s)

                    if not chunk_ok:
                        last_round_err = f"Chunk {idx + 1}/{total_chunks} failed: {last_err}"
                        if shrink_chunk:
                            cur_chunk_bytes = max(10_000_000, cur_chunk_bytes // 2)
                        node_failed = True
                        break

                    uploaded_bytes += len(chunk_data)
                    elapsed = max(0.05, time.monotonic() - overall_start)
                    mbps = (uploaded_bytes / 1_000_000) / elapsed
                    if progress_cb:
                        progress_cb(uploaded_bytes, file_size, idx + 1, total_chunks, mbps)

            if not node_failed:
                # Finalize chunks on the same storage node
                finish_url = f"{current_url}/finishchunks"
                fin_err = ""
                fin_retryable = False
                for attempt in range(1, 5):
                    # Support both JSON null and string "null" (as seen in DebNation/bunkr-uploader)
                    null_val: Any = None if attempt in (1, 3) else "null"
                    file_entry: dict[str, Any] = {
                        "uuid": dz_uuid,
                        "original": file_name,
                        "type": mime_type,
                        "age": null_val,
                        "filelength": null_val,
                    }
                    if album_str:
                        file_entry["albumid"] = album_str
                    try:
                        resp = self.session.post(
                            finish_url,
                            headers=self._auth_headers(),
                            json={"files": [file_entry]},
                            timeout=(30, 300),
                        )
                        if 200 <= resp.status_code < 300:
                            data = resp.json()
                            url = self._extract_url(data)
                            if url:
                                return url
                            fin_err = f"finishchunks missing URL: {resp.text[:250]}"
                            fin_retryable = True
                        elif resp.status_code in RETRYABLE_HTTP_CODES:
                            fin_err = f"finishchunks HTTP {resp.status_code} on {_node_host(current_url)}: {resp.text[:200]}"
                            fin_retryable = True
                        else:
                            fin_err = f"finishchunks HTTP {resp.status_code}: {resp.text[:250]}"
                    except Exception as exc:
                        fin_err = f"finishchunks {_node_host(current_url)}: {exc}"
                        fin_retryable = True
                    wait_s = min(35, 4 * attempt)
                    log_info(f"[bunkr] finishchunks retry {attempt}/4 in {wait_s}s ({fin_err})", flush=True)
                    time.sleep(wait_s)

                last_round_err = f"Bunkr finishchunks failed: {fin_err}"
                if not fin_retryable:
                    raise RuntimeError(last_round_err)

            if round_idx < max_rounds:
                prev = current_url
                log_info(f"[bunkr] rotating off {_node_host(prev)} ({last_round_err})", flush=True)
                try:
                    current_url, pool_reset = self._next_node(prev, bad_nodes, round_idx)
                except Exception:
                    pool_reset = False
                if not pool_reset:
                    time.sleep(2 if current_url != prev else min(45, 10 * round_idx))

        raise RuntimeError(f"{last_round_err} (exhausted {max_rounds} node rounds)")

    @staticmethod
    def _extract_url(data: dict[str, Any]) -> str | None:
        files = data.get("files")
        if isinstance(files, list) and files:
            first = files[0]
            if isinstance(first, dict) and first.get("url"):
                return str(first["url"]).strip()
        if isinstance(data.get("url"), str) and data["url"].strip():
            return data["url"].strip()
        return None
