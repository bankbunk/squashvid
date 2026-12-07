"""Conditional GitHub Actions runner disk-space checker and fast targeted cleanup."""

from __future__ import annotations

import os
import shutil
import subprocess
import time
from typing import Callable

from crypto_util import log_info

GIB = 1024**3

# Heavy pre-installed toolchains safe to purge on GitHub ubuntu-latest runners
CLEANUP_TARGETS = [
    "/usr/share/dotnet",
    "/usr/local/lib/android",
    "/opt/ghc",
    "/usr/local/.ghcup",
    "/usr/share/swift",
    "/usr/local/share/boost",
    "/opt/hostedtoolcache/CodeQL",
    "/opt/hostedtoolcache/go",
    "/opt/hostedtoolcache/node",
    "/opt/hostedtoolcache/Ruby",
    "/usr/local/share/powershell",
    "/usr/local/share/chromium",
    "/usr/local/lib/node_modules",
    "/opt/microsoft",
    "/opt/az",
    "/usr/lib/jvm",
    "/usr/share/miniconda",
    "/usr/local/julia*",
    "/usr/share/rust",
    "/var/lib/apt/lists/*",
    "/var/cache/apt/archives/*",
]


def get_free_bytes(path: str = ".") -> int:
    return shutil.disk_usage(path).free


def fmt_gb(num_bytes: int | float) -> str:
    return f"{num_bytes / GIB:.2f} GB"


def estimate_required_bytes(
    input_bytes: int | None,
    is_archive: bool = False,
    audio_only: bool = False,
) -> int | None:
    """Calculate safe required SSD bytes including source, output, and OS headroom."""
    if not input_bytes or input_bytes <= 0:
        return None
    margin = int(2.5 * GIB)
    if is_archive:
        # Archive + extracted contents + compressed output (archive deleted after extract)
        return int(input_bytes * 2.4) + margin
    if audio_only:
        return input_bytes + min(int(input_bytes * 0.25), int(0.8 * GIB)) + int(1.5 * GIB)
    # Video: source + compressed output (typically smaller; cap estimate at 2.5 GiB unless tiny)
    est_out = min(input_bytes, int(2.5 * GIB))
    return input_bytes + est_out + margin


def free_runner_disk(log_cb: Callable[[str], None] | None = None) -> tuple[int, int]:
    """Delete unnecessary pre-installed packages on ubuntu-latest to unlock ~40-50+ GB extra."""
    before = get_free_bytes(".")
    t0 = time.monotonic()

    if log_cb:
        log_cb(f"Freeing runner disk space (currently {fmt_gb(before)} free)...")

    if os.name != "posix":
        return before, before

    # Run swapoff + docker prune + rm -rf cleanly; ignore missing paths
    shell_cmd = (
        "sudo swapoff -a 2>/dev/null || true; "
        "sudo rm -f /mnt/swapfile /swapfile 2>/dev/null || true; "
        "sudo rm -rf " + " ".join(CLEANUP_TARGETS) + " 2>/dev/null || true; "
        "if command -v docker >/dev/null 2>&1; then sudo docker system prune -af --volumes >/dev/null 2>&1 || true; fi"
    )
    subprocess.run(["bash", "-c", shell_cmd], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)

    after = get_free_bytes(".")
    elapsed = time.monotonic() - t0
    reclaimed = max(0, after - before)
    log_info(
        f"[disk] cleanup finished in {elapsed:.1f}s: "
        f"{fmt_gb(before)} -> {fmt_gb(after)} (+{fmt_gb(reclaimed)})"
    )
    return before, after


def ensure_space(
    input_bytes: int | None,
    work_dir: str = ".",
    is_archive: bool = False,
    audio_only: bool = False,
    clean_if_unknown_under_gb: float = 18.0,
    already_cleaned: bool = False,
    on_cleanup_start: Callable[[str], None] | None = None,
) -> tuple[bool, int]:
    """Only free runner disk if required space exceeds currently available space."""
    free_now = get_free_bytes(work_dir)
    required = estimate_required_bytes(input_bytes, is_archive=is_archive, audio_only=audio_only)

    log_info(
        f"[disk] free={fmt_gb(free_now)} "
        f"input={fmt_gb(input_bytes) if input_bytes else 'unknown'} "
        f"required={fmt_gb(required) if required else 'unknown'}"
    )

    should_clean = False
    if required is not None:
        should_clean = required > free_now
    else:
        # Unknown remote size (e.g. HLS or server omitted Content-Length): clean only if tight
        should_clean = free_now < int(clean_if_unknown_under_gb * GIB)

    cleaned = already_cleaned
    if should_clean and not already_cleaned:
        _, free_now = free_runner_disk(log_cb=on_cleanup_start)
        cleaned = True

    if input_bytes is not None and input_bytes > 0:
        min_viable = input_bytes + int(1.0 * GIB)
        if min_viable > free_now:
            raise RuntimeError(
                f"Target size ({fmt_gb(input_bytes)}) exceeds maximum available runner disk "
                f"({fmt_gb(free_now)} free after cleanup). Split or choose fewer files."
            )

    return cleaned, free_now
