"""Zero-extra-disk streaming chunked uploader for Bunkr (dash.bunkr.cr)."""

from __future__ import annotations

import math
import mimetypes
import os
import re
import time
import uuid
from typing import Any, Callable

import requests

BUNKR_API_BASE = "https://dash.bunkr.cr/api"
BUNKR_SAFE_MAX_BYTES = 1_950_000_000  # 50 MB buffer below 2000MB hard limit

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
    if re.fullmatch(r"\.z\d{2,}", ext):
        return "application/octet-stream"
    guessed, _ = mimetypes.guess_type(file_path)
    return guessed or "application/octet-stream"


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip().strip(".")
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        cleaned = "video.mp4"
    # Keep filename under 180 chars preserving extension
    stem, ext = os.path.splitext(cleaned)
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

    def _auth_headers(self, extra: dict[str, str] | None = None) -> dict[str, str]:
        h = {"token": self.token}
        if extra:
            h.update(extra)
        return h

    def check_health(self) -> dict[str, Any]:
        """Verify Bunkr is online and read dynamic maxSize & chunkSize limits."""
        resp = self.session.get(
            f"{BUNKR_API_BASE}/check",
            headers=self._auth_headers(),
            timeout=25,
        )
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

    def get_upload_node(self) -> str:
        """Fetch an active storage node upload endpoint."""
        last_err = ""
        for attempt in range(1, 5):
            try:
                resp = self.session.get(
                    f"{BUNKR_API_BASE}/node",
                    headers=self._auth_headers(),
                    timeout=25,
                )
                if resp.status_code == 200:
                    data = resp.json()
                    url = (data.get("url") or "").strip()
                    if data.get("success") and url:
                        return url.rstrip("/")
                    last_err = f"Unexpected /api/node body: {data}"
                else:
                    last_err = f"HTTP {resp.status_code}: {resp.text[:200]}"
            except Exception as exc:
                last_err = str(exc)
            time.sleep(3 * attempt)
        raise RuntimeError(f"Failed to acquire Bunkr upload node: {last_err}")

    def create_album(
        self,
        name: str,
        description: str = "",
        public: bool = False,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "name": name.strip()[:120] or "Compressed Videos",
            "description": description.strip()[:300],
            "public": bool(public),
        }
        resp = self.session.post(
            f"{BUNKR_API_BASE}/albums",
            headers=self._auth_headers(),
            json=payload,
            timeout=25,
        )
        if resp.status_code != 200:
            raise RuntimeError(f"Failed to create Bunkr album (HTTP {resp.status_code})")
        data = resp.json()
        if not data.get("success"):
            raise RuntimeError(data.get("description") or "Bunkr album creation rejected")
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

        upload_url = self.get_upload_node()
        print(
            f"[bunkr] uploading {file_size / 1_000_000:.1f} MB "
            f"(chunk={chunk_bytes // 1_000_000} MB, mode={'single' if file_size <= chunk_bytes else 'chunked'})",
            flush=True,
        )

        if file_size <= chunk_bytes:
            url = self._upload_single(file_path, file_name, mime_type, file_size, album_str, upload_url, progress_cb)
        else:
            url = self._upload_chunked(
                file_path, file_name, mime_type, file_size, chunk_bytes, album_str, upload_url, progress_cb
            )

        return {"url": url, "name": file_name, "size": file_size}

    def _upload_single(
        self,
        file_path: str,
        file_name: str,
        mime_type: str,
        file_size: int,
        album_str: str,
        upload_url: str,
        progress_cb: Callable[[int, int, int, int, float], None] | None,
    ) -> str:
        last_err = ""
        current_url = upload_url
        for attempt in range(1, 5):
            if attempt >= 3:
                try:
                    current_url = self.get_upload_node()
                except Exception:
                    pass
            t0 = time.monotonic()
            extra = {"albumid": album_str} if album_str else None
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
                        elapsed = max(0.05, time.monotonic() - t0)
                        if progress_cb:
                            progress_cb(file_size, file_size, 1, 1, (file_size / 1_000_000) / elapsed)
                        return url
                    last_err = f"Missing URL in Bunkr response: {resp.text[:250]}"
                elif resp.status_code in (429, 500, 502, 503, 504):
                    last_err = f"Rate-limit/server HTTP {resp.status_code}: {resp.text[:200]}"
                else:
                    raise RuntimeError(f"Bunkr rejected upload (HTTP {resp.status_code}): {resp.text[:250]}")
            except RuntimeError:
                raise
            except Exception as exc:
                last_err = str(exc)
            wait_s = min(60, 4 * (2 ** (attempt - 1)))
            print(f"[bunkr] single upload retry {attempt}/4 in {wait_s}s ({last_err})", flush=True)
            time.sleep(wait_s)
        raise RuntimeError(f"Bunkr single upload failed after retries: {last_err}")

    def _upload_chunked(
        self,
        file_path: str,
        file_name: str,
        mime_type: str,
        file_size: int,
        chunk_bytes: int,
        album_str: str,
        upload_url: str,
        progress_cb: Callable[[int, int, int, int, float], None] | None,
    ) -> str:
        total_chunks = math.ceil(file_size / chunk_bytes)
        dz_uuid = str(uuid.uuid4())
        uploaded_bytes = 0
        overall_start = time.monotonic()

        with open(file_path, "rb") as fh:
            for idx in range(total_chunks):
                offset = idx * chunk_bytes
                fh.seek(offset)
                chunk_data = fh.read(chunk_bytes)
                if not chunk_data:
                    break

                form_fields = {
                    "dzuuid": dz_uuid,
                    "dzchunkindex": str(idx),
                    "dztotalfilesize": str(file_size),
                    "dzchunksize": str(chunk_bytes),
                    "dztotalchunkcount": str(total_chunks),
                    "dzchunkbyteoffset": str(offset),
                }

                chunk_ok = False
                last_err = ""
                for attempt in range(1, 6):
                    try:
                        resp = self.session.post(
                            upload_url,
                            headers=self._auth_headers(),
                            data=form_fields,
                            files={"files[]": (file_name, chunk_data, mime_type)},
                            timeout=(30, 600),
                        )
                        if 200 <= resp.status_code < 300:
                            chunk_ok = True
                            break
                        if resp.status_code in (429, 500, 502, 503, 504):
                            last_err = f"HTTP {resp.status_code}: {resp.text[:180]}"
                        else:
                            raise RuntimeError(
                                f"Bunkr chunk {idx + 1}/{total_chunks} rejected "
                                f"(HTTP {resp.status_code}): {resp.text[:200]}"
                            )
                    except RuntimeError:
                        raise
                    except Exception as exc:
                        last_err = str(exc)

                    wait_s = min(60, 3 * (2 ** (attempt - 1)))
                    print(
                        f"[bunkr] chunk {idx + 1}/{total_chunks} retry {attempt}/5 in {wait_s}s ({last_err})",
                        flush=True,
                    )
                    time.sleep(wait_s)

                if not chunk_ok:
                    raise RuntimeError(f"Chunk {idx + 1}/{total_chunks} failed after 5 retries: {last_err}")

                uploaded_bytes += len(chunk_data)
                elapsed = max(0.05, time.monotonic() - overall_start)
                mbps = (uploaded_bytes / 1_000_000) / elapsed
                if progress_cb:
                    progress_cb(uploaded_bytes, file_size, idx + 1, total_chunks, mbps)

        # Finalize chunks on storage node
        finish_url = f"{upload_url}/finishchunks"
        last_err = ""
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
                    last_err = f"finishchunks missing URL: {resp.text[:250]}"
                else:
                    last_err = f"finishchunks HTTP {resp.status_code}: {resp.text[:250]}"
            except Exception as exc:
                last_err = str(exc)
            wait_s = min(45, 5 * attempt)
            print(f"[bunkr] finishchunks retry {attempt}/4 in {wait_s}s ({last_err})", flush=True)
            time.sleep(wait_s)

        raise RuntimeError(f"Bunkr finishchunks failed: {last_err}")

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
