"""AES-256-GCM payload decryption, HMAC-SHA256 signing, and GitHub log masking."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
from typing import Any

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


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
    import os

    key = base64.b64decode(secret_b64.strip())
    iv = os.urandom(12)
    pt = json.dumps(obj, separators=(",", ":")).encode("utf-8")
    ct_and_tag = AESGCM(key).encrypt(iv, pt, None)
    return base64.urlsafe_b64encode(iv + ct_and_tag).decode("ascii").rstrip("=")


def hmac_sign(message: bytes, secret: str) -> str:
    """Return hex HMAC-SHA256 digest."""
    return hmac.new(secret.strip().encode("utf-8"), message, hashlib.sha256).hexdigest()


def mask_value(value: str | None) -> None:
    """Emit GitHub Actions ::add-mask:: for every non-trivial line of a sensitive value."""
    if not value:
        return
    for line in str(value).splitlines():
        cleaned = line.strip()
        if len(cleaned) >= 4:
            print(f"::add-mask::{cleaned}", flush=True)
