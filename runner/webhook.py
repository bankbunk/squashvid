"""HMAC-authenticated webhook reporter & payload fetcher for Cloudflare Pages Functions."""

from __future__ import annotations

import base64
import json
import random
import time
from typing import Any

import requests

from crypto_util import decrypt_payload, encrypt_payload, hmac_sign, log_info


class JobCancelledError(Exception):
    """Raised when a running matrix job is individually cancelled from the dashboard or bot."""
    pass


class SkipEncodeRequestedError(Exception):
    """Raised when the user requests skipping compression mid-job to upload the raw file directly."""
    def __init__(
        self,
        delivery_override: str | None = None,
        recipients_override: list[str] | None = None,
    ) -> None:
        super().__init__("Skip encode requested by user")
        self.delivery_override = delivery_override
        self.recipients_override = recipients_override


class WebhookClient:
    def __init__(
        self,
        base_url: str,
        webhook_secret: str,
        payload_secret: str,
        job_id: str,
        run_id: int | None = None,
        run_url: str | None = None,
        min_interval_sec: float = 12.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.webhook_secret = webhook_secret.strip()
        self.payload_secret = payload_secret.strip()
        self.job_id = job_id
        self.run_id = run_id
        self.run_url = run_url
        self.min_interval_sec = min_interval_sec
        self._last_sent_at = 0.0
        self._last_status = ""
        self.cancelled = False
        self.skip_encode_requested = False
        self.skip_encode_consumed = False
        self.skip_encode_delivery: str | None = None
        self.skip_encode_recipients: list[str] | None = None
        self._session = requests.Session()
        self._session.headers.update({"User-Agent": "squash-runner/1.0"})

    def encrypt_secret_blob(self, obj: dict[str, Any]) -> str:
        return encrypt_payload(obj, self.payload_secret)

    def decrypt_secret_blob(self, blob: str) -> dict[str, Any]:
        return decrypt_payload(blob, self.payload_secret)

    def _signed_headers(self, method: str, path: str, body_bytes: bytes) -> dict[str, str]:
        ts = str(int(time.time()))
        signing_input = f"{ts}.{method.upper()}.{path}.".encode("utf-8") + body_bytes
        sig = hmac_sign(signing_input, self.webhook_secret)
        return {
            "Content-Type": "application/json",
            "X-Squash-Timestamp": ts,
            "X-Squash-Signature": sig,
        }

    def fetch_job_payload(self, kind: str = "job") -> dict[str, Any]:
        """Fetch one-time encrypted payload (including cookies/headers/torrent ref) from CF D1."""
        path = f"/api/webhook/payload/{kind}/{self.job_id}"
        url = f"{self.base_url}{path}"
        last_err: Exception | None = None
        for attempt in range(1, 6):
            try:
                headers = self._signed_headers("GET", path, b"")
                resp = self._session.get(url, headers=headers, timeout=30)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("cancelled"):
                        self.cancelled = True
                        raise JobCancelledError("Cancelled by user before runner started")
                    blob = data.get("payload")
                    if not blob:
                        raise RuntimeError("Missing encrypted payload in server response")
                    return decrypt_payload(blob, self.payload_secret)
                raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:300]}")
            except JobCancelledError:
                raise
            except Exception as exc:
                last_err = exc
                time.sleep(min(1.5 * attempt, 10.0) + random.uniform(0.15, 1.25))
        raise RuntimeError(f"Failed to fetch payload for {self.job_id}: {last_err}")

    def fetch_destination(self) -> dict[str, Any] | None:
        """Fetch latest Bunkr album destination from D1 right before upload (supports live reassignment)."""
        path = f"/api/webhook/destination/{self.job_id}"
        url = f"{self.base_url}{path}"
        for attempt in range(1, 3):
            try:
                headers = self._signed_headers("GET", path, b"")
                resp = self._session.get(url, headers=headers, timeout=15)
                if resp.status_code == 200:
                    data = resp.json()
                    if data.get("ok"):
                        if data.get("status") == "cancelled":
                            self.cancelled = True
                            raise JobCancelledError("Cancelled by user")
                        raw_recs = data.get("telegram_recipients")
                        tg_recs = (
                            [str(r).strip() for r in raw_recs if str(r).strip().isdigit()]
                            if isinstance(raw_recs, list)
                            else None
                        )
                        dlv = data.get("delivery")
                        return {
                            "album_id": str(data["album_id"]).strip() if data.get("album_id") not in (None, "") else None,
                            "album_name": str(data["album_name"]) if data.get("album_name") else None,
                            "album_url": str(data["album_url"]) if data.get("album_url") else None,
                            "delivery": str(dlv) if dlv in ("bunkr", "telegram", "both") else None,
                            "telegram_recipients": tg_recs,
                            "custom_name": str(data["custom_name"]).strip() if data.get("custom_name") else None,
                            "title": str(data["title"]).strip() if data.get("title") else None,
                        }
            except JobCancelledError:
                raise
            except Exception:
                time.sleep(1.5 * attempt)
        return None

    def fetch_job_preview(self, parent_job_id: str) -> tuple[bytes, str] | None:
        """Fetch saved 12-frame collage preview from D1 for relay jobs (e.g. .zip packs)."""
        path = f"/api/webhook/preview/{parent_job_id}"
        url = f"{self.base_url}{path}"
        for attempt in range(1, 3):
            try:
                headers = self._signed_headers("GET", path, b"")
                resp = self._session.get(url, headers=headers, timeout=25)
                if resp.status_code == 404:
                    return None
                if resp.status_code == 200:
                    data = resp.json()
                    full_url = data.get("full_url")
                    if full_url:
                        r_img = self._session.get(str(full_url), timeout=30)
                        if r_img.status_code == 200 and r_img.content:
                            return r_img.content, str(r_img.headers.get("Content-Type") or data.get("mime_type") or "image/webp")
                    b64 = data.get("full_b64")
                    if b64:
                        return base64.b64decode(b64), str(data.get("mime_type") or "image/webp")
            except Exception:
                time.sleep(1.5 * attempt)
        return None

    def fetch_torrent_bytes(self, inspection_id: str) -> bytes | None:
        """Download cached .torrent file bytes stored in Cloudflare D1."""
        path = f"/api/webhook/torrent/{inspection_id}"
        url = f"{self.base_url}{path}"
        for attempt in range(1, 4):
            try:
                headers = self._signed_headers("GET", path, b"")
                resp = self._session.get(url, headers=headers, timeout=45)
                if resp.status_code == 404:
                    return None
                if resp.status_code == 200 and resp.content:
                    return resp.content
            except Exception:
                time.sleep(2 * attempt)
        return None

    def progress(
        self,
        status: str,
        stage_label: str,
        progress_pct: float = 0.0,
        speed_text: str | None = None,
        eta_sec: int | None = None,
        current_file_index: int | None = None,
        total_files_count: int | None = None,
        extra: dict[str, Any] | None = None,
        force: bool = False,
    ) -> None:
        """Send throttled progress heartbeat to Cloudflare Pages D1."""
        now = time.monotonic()
        status_changed = status != self._last_status
        if not force and not status_changed and (now - self._last_sent_at) < self.min_interval_sec:
            return
        self._last_sent_at = now
        self._last_status = status

        payload: dict[str, Any] = {
            "job_id": self.job_id,
            "status": status,
            "stage_label": stage_label,
            "progress_pct": round(max(0.0, min(100.0, float(progress_pct))), 1),
            "speed_text": speed_text,
            "eta_sec": int(eta_sec) if eta_sec is not None and eta_sec >= 0 else None,
            "gh_run_id": self.run_id,
            "gh_run_url": self.run_url,
        }
        if current_file_index is not None:
            payload["current_file_index"] = int(current_file_index)
        if total_files_count is not None:
            payload["total_files_count"] = int(total_files_count)
        if extra:
            payload.update(extra)

        path = "/api/webhook/progress"
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        try:
            headers = self._signed_headers("POST", path, body)
            resp = self._session.post(f"{self.base_url}{path}", data=body, headers=headers, timeout=15)
            if resp.status_code == 200:
                try:
                    j = resp.json()
                    if isinstance(j, dict):
                        if j.get("cancelled"):
                            self.cancelled = True
                        if j.get("skip_encode") and not self.skip_encode_consumed:
                            self.skip_encode_requested = True
                            dlv = j.get("skip_encode_delivery")
                            if dlv in ("bunkr", "telegram", "both"):
                                self.skip_encode_delivery = str(dlv)
                            recs = j.get("skip_encode_recipients")
                            if isinstance(recs, list):
                                clean_recs = [str(r).strip() for r in recs if str(r).strip().isdigit()]
                                if clean_recs:
                                    self.skip_encode_recipients = clean_recs
                except Exception:
                    pass
        except Exception:
            pass  # Heartbeats are best-effort and must never abort an encode
        if self.cancelled:
            raise JobCancelledError("Cancelled by user")
        if status in ("probing", "encoding") and self.skip_encode_requested and not self.skip_encode_consumed:
            raise SkipEncodeRequestedError(self.skip_encode_delivery, self.skip_encode_recipients)

    def raise_if_skip_encode(self) -> None:
        """Raise SkipEncodeRequestedError immediately if user already clicked Send Raw during download/queue."""
        if self.skip_encode_requested and not self.skip_encode_consumed:
            raise SkipEncodeRequestedError(self.skip_encode_delivery, self.skip_encode_recipients)

    def upload_preview(
        self,
        preview: dict[str, Any],
        file_index: int | None = None,
        file_name: str | None = None,
        is_primary: bool = False,
    ) -> bool:
        """Upload 2-tier frame collage metadata (GitHub Release Asset IDs or D1 inline fallback)."""
        has_gh = bool(preview and preview.get("thumb_asset_id") and preview.get("full_asset_id"))
        has_b64 = bool(preview and preview.get("thumb_b64") and preview.get("full_b64"))
        if not (has_gh or has_b64):
            return False
        payload: dict[str, Any] = {
            "job_id": self.job_id,
            "mime_type": preview.get("mime_type") or "image/webp",
            "width": preview.get("width"),
            "height": preview.get("height"),
            "frames": preview.get("frames"),
        }
        if has_gh:
            payload["thumb_asset_id"] = str(preview["thumb_asset_id"])
            payload["full_asset_id"] = str(preview["full_asset_id"])
        else:
            payload["thumb_b64"] = preview["thumb_b64"]
            payload["full_b64"] = preview["full_b64"]
        if file_index is not None and file_index >= 1:
            payload["file_index"] = int(file_index)
        if file_name:
            payload["file_name"] = str(file_name)[:200]
        if is_primary:
            payload["is_primary"] = True
        path = "/api/webhook/preview"
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        for attempt in range(1, 3):
            try:
                headers = self._signed_headers("POST", path, body)
                resp = self._session.post(f"{self.base_url}{path}", data=body, headers=headers, timeout=25)
                if 200 <= resp.status_code < 300:
                    return True
                log_info(f"[preview] webhook upload HTTP {resp.status_code}: {resp.text[:160]}")
            except Exception as exc:
                log_info(f"[preview] webhook upload attempt {attempt} failed ({exc})")
            time.sleep(2 * attempt)
        return False

    def check_cancelled(self) -> None:
        """Raise JobCancelledError if cancelled; polls lightweight destination endpoint at most once per 20s."""
        if self.cancelled:
            raise JobCancelledError("Cancelled by user")
        now = time.monotonic()
        if (now - self._last_sent_at) >= 20.0:
            self._last_sent_at = now
            self.fetch_destination()
            if self.cancelled:
                raise JobCancelledError("Cancelled by user")

    def complete(self, data: dict[str, Any]) -> None:
        """Send final job completion/failure payload with extended retries (~4 min total)."""
        payload = {
            "job_id": self.job_id,
            "gh_run_id": self.run_id,
            "gh_run_url": self.run_url,
            **data,
        }
        path = "/api/webhook/job"
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        delays = [3, 6, 12, 20, 30, 45, 60, 60]
        last_err = ""
        for idx, delay in enumerate(delays, start=1):
            try:
                headers = self._signed_headers("POST", path, body)
                resp = self._session.post(f"{self.base_url}{path}", data=body, headers=headers, timeout=30)
                if 200 <= resp.status_code < 300:
                    return
                last_err = f"HTTP {resp.status_code}: {resp.text[:300]}"
            except Exception as exc:
                last_err = str(exc)
            log_info(f"[webhook] complete retry {idx}/{len(delays)} failed: {last_err}")
            time.sleep(delay)
        log_info(f"[webhook] WARNING: unable to report final state: {last_err}")

    def tg_lease(self, action: str = "acquire", ttl_sec: int = 240, **extra: Any) -> dict[str, Any] | None:
        """Coordinate atomic 3-slot Telegram MTProto semaphore, session pool & cooldown across runners."""
        path = "/api/webhook/tg-lease"
        req_body: dict[str, Any] = {"action": action, "job_id": self.job_id, "ttl_sec": int(ttl_sec)}
        for k, v in extra.items():
            if v is not None:
                req_body[k] = v
        body = json.dumps(req_body, separators=(",", ":")).encode("utf-8")
        try:
            headers = self._signed_headers("POST", path, body)
            resp = self._session.post(f"{self.base_url}{path}", data=body, headers=headers, timeout=15)
            if 200 <= resp.status_code < 300:
                data = resp.json()
                if isinstance(data, dict) and data.get("cancelled"):
                    self.cancelled = True
                return data
        except Exception:
            pass
        return None

    def complete_inspection(self, data: dict[str, Any]) -> None:
        """Send final inspect.yml result payload with retries."""
        payload = {
            "inspection_id": self.job_id,
            "gh_run_id": self.run_id,
            **data,
        }
        path = "/api/webhook/inspect"
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        for idx, delay in enumerate([2, 4, 8, 12], start=1):
            try:
                headers = self._signed_headers("POST", path, body)
                resp = self._session.post(f"{self.base_url}{path}", data=body, headers=headers, timeout=45)
                if 200 <= resp.status_code < 300:
                    return
                log_info(f"[webhook] inspect retry {idx} HTTP {resp.status_code}")
            except Exception as exc:
                log_info(f"[webhook] inspect retry {idx} err: {exc}")
            time.sleep(delay)
