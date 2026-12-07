"""AES-256-GCM payload decryption, HMAC-SHA256 signing, and GitHub log masking."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import urllib.parse
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_MASKED_VALUES: set[str] = set()
_GENERIC_SKIP = {
    "http", "https", "index", "video", "audio", "media", "files", "file", "download",
    "watch", "embed", "stream", "video_ts", "bdmv", "playlist", "clipinf", "backup",
    "announce", "scrape", "magnet", "torrent", "archive", "part", "output", "input",
    "raw", "out", "work", "tmp", "temp", "home", "runner", "ubuntu", "root", "data",
}


def is_public_repo() -> bool:
    """Return True when running in a public GitHub repository (REPO_IS_PRIVATE=false)."""
    return os.environ.get("REPO_IS_PRIVATE", "true").strip().lower() == "false"


def log_info(*args: Any, **kwargs: Any) -> None:
    """Print verbose runner diagnostics on private/local runs; keep public Actions logs minimal."""
    if not is_public_repo():
        kwargs.setdefault("flush", True)
        print(*args, **kwargs)


def _b64url_decode(data: str) -> bytes:
    pad = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode(data + pad)


def decrypt_payload(blob_b64url: str, secret_b64: str) -> dict[str, Any]:
    """Decrypt a base64url(iv[12] || ciphertext || tag[16]) payload produced by Web Crypto AES-GCM."""
    key = base64.b64decode(secret_b64.strip())
    if len(key) != 32:
        raise ValueError(f"PAYLOAD_SECRET must decode to 32 bytes, got {len(key)}")
    raw = _b64url_decode(blob_b64url.strip())
    if len(raw) < 28:
        raise ValueError("Encrypted payload is too short")
    iv = raw[:12]
    ct_and_tag = raw[12:]
    plaintext = AESGCM(key).decrypt(iv, ct_and_tag, None)
    return json.loads(plaintext.decode("utf-8"))


def encrypt_payload(obj: dict[str, Any], secret_b64: str) -> str:
    """Encrypt dict using AES-256-GCM (used in local self-tests)."""
    key = base64.b64decode(secret_b64.strip())
    iv = os.urandom(12)
    pt = json.dumps(obj, separators=(",", ":")).encode("utf-8")
    ct_and_tag = AESGCM(key).encrypt(iv, pt, None)
    return base64.urlsafe_b64encode(iv + ct_and_tag).decode("ascii").rstrip("=")


def hmac_sign(message: bytes, secret: str) -> str:
    """Return hex HMAC-SHA256 digest."""
    return hmac.new(secret.strip().encode("utf-8"), message, hashlib.sha256).hexdigest()


def mask_value(value: str | None) -> None:
    """Emit deduplicated GitHub Actions ::add-mask:: for every non-trivial line of a sensitive value."""
    if not value:
        return
    for line in str(value).splitlines():
        cleaned = line.strip()
        if len(cleaned) < 4:
            continue
        if cleaned.lower() in _GENERIC_SKIP:
            continue
        if cleaned in _MASKED_VALUES:
            continue
        _MASKED_VALUES.add(cleaned)
        print(f"::add-mask::{cleaned}", flush=True)


def mask_path(path_or_name: str | None) -> None:
    """Mask a filename, its extension-stripped stem, and non-generic parent folder names."""
    if not path_or_name:
        return
    raw = str(path_or_name).strip()
    if not raw:
        return
    norm = raw.replace("\\", "/")
    parts = [p.strip() for p in norm.split("/") if p and p != "."]
    if not parts:
        return
    base = parts[-1]
    mask_value(base)
    stem, _ext = os.path.splitext(base)
    if len(stem) >= 4:
        mask_value(stem)
    # Mask non-generic parent directory segments (e.g. disc/release folder names)
    for seg in parts[:-1]:
        low = seg.lower()
        if len(seg) < 5 or low in _GENERIC_SKIP or low.startswith(("squash_", "_zip", "_parts", "wave_", "dl_")):
            continue
        mask_value(seg)


def mask_url(url: str | None) -> None:
    """Mask a full URL plus decoded variants, host, path segments, and magnet metadata."""
    if not url:
        return
    raw = str(url).strip()
    if not raw:
        return
    mask_value(raw)
    try:
        decoded = urllib.parse.unquote(raw)
        if decoded != raw:
            mask_value(decoded)
    except Exception:
        decoded = raw
    try:
        parsed = urllib.parse.urlparse(raw)
        if parsed.hostname and len(parsed.hostname) >= 5:
            mask_value(parsed.hostname)
        if parsed.path and len(parsed.path) >= 5:
            mask_value(parsed.path)
            dec_path = urllib.parse.unquote(parsed.path)
            if dec_path != parsed.path:
                mask_value(dec_path)
            mask_path(dec_path)
        if parsed.query:
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            for k, vals in qs.items():
                kl = k.lower()
                for v in vals:
                    if not v:
                        continue
                    if kl in ("dn", "xt", "tr", "name", "title", "file", "filename", "token", "key", "passkey", "uk", "auth", "sig", "signature", "hash"):
                        mask_value(v)
                        dv = urllib.parse.unquote(v)
                        if dv != v:
                            mask_value(dv)
                        if kl == "xt" and ":" in v:
                            mask_value(v.rsplit(":", 1)[-1])
                    elif len(v) >= 12:
                        mask_value(v)
    except Exception:
        pass
