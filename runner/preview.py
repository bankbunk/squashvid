"""Fast 2-tier video contact-sheet / collage generator using FFmpeg.

Generates:
  1. `full_b64`: sharp 4x3 (12-frame) HD collage (~1708x732) with optional timestamps,
     auto-tuned to fit comfortably under Cloudflare D1's 1 MB row limit (<= 460 KB raw).
  2. `thumb_b64`: crisp 2x2 (4-frame) lightweight card preview (480x270, <= 40 KB raw)
     so the Jobs list stays super light and visually legible at card thumbnail size.
"""

from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
import os
import shutil
import subprocess
import tempfile
import time
from typing import Any

FULL_COLS = 4
FULL_ROWS = 3
FULL_FRAMES = FULL_COLS * FULL_ROWS  # 12 frames
FULL_TILE_W = 420
FULL_TILE_H = 236
FULL_PAD = 4
FULL_MARGIN = 8

THUMB_INDICES = (1, 4, 7, 10)  # 4 well-spaced representative frames (~13%, 37%, 61%, 85%)
THUMB_TILE_W = 238
THUMB_TILE_H = 133
THUMB_PAD = 4

MAX_FULL_RAW_BYTES = 455_000   # ~607 KB base64 (well under 780 KB API / 1 MB D1 row cap)
MAX_THUMB_RAW_BYTES = 45_000   # ~60 KB base64 (fast card grid load)

FONT_CANDIDATES = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    "/usr/share/fonts/truetype/freefont/FreeMonoBold.ttf",
    "C:/Windows/Fonts/consolab.ttf",
    "C:/Windows/Fonts/consola.ttf",
)


def _find_font_file() -> str | None:
    for path in FONT_CANDIDATES:
        if os.path.isfile(path):
            return path
    return None


def _fmt_ts(sec: float) -> str:
    total = max(0, int(sec))
    h, rem = divmod(total, 3600)
    m, s = divmod(rem, 60)
    if h > 0:
        return f"{h:d}:{m:02d}:{s:02d}"
    return f"{m:02d}:{s:02d}"


def _escape_drawtext_path(path: str) -> str:
    p = path.replace("\\", "/")
    p = p.replace(":", "\\:")
    p = p.replace("'", "\\'")
    return p


def _escape_drawtext_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")


def _has_libwebp() -> bool:
    try:
        res = subprocess.run(
            ["ffmpeg", "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        return "libwebp" in (res.stdout or "")
    except Exception:
        return False


def _probe_duration_fallback(video_path: str) -> float:
    try:
        res = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                video_path,
            ],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        val = float((res.stdout or "").strip())
        return val if val > 0 else 0.0
    except Exception:
        return 0.0


def _extract_single_frame(
    video_path: str,
    ts_sec: float,
    out_png: str,
    font_file: str | None,
) -> bool:
    base_vf = (
        f"scale={FULL_TILE_W}:{FULL_TILE_H}:force_original_aspect_ratio=decrease,"
        f"pad={FULL_TILE_W}:{FULL_TILE_H}:(ow-iw)/2:(oh-ih)/2:color=#090a0d"
    )
    vf_with_ts = base_vf
    if font_file:
        ts_str = _escape_drawtext_text(_fmt_ts(ts_sec))
        ff_font = _escape_drawtext_path(font_file)
        vf_with_ts = (
            f"{base_vf},"
            f"drawtext=fontfile='{ff_font}':text='{ts_str}':"
            f"x=w-tw-8:y=h-th-6:fontsize=13:fontcolor=0xEEF1F6:"
            f"box=1:boxcolor=0x090A0D@0.76:boxborderw=4"
        )

    for vf_expr in ([vf_with_ts, base_vf] if font_file else [base_vf]):
        for seek_t in (ts_sec, max(0.0, ts_sec * 0.85)):
            cmd = [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-ss", f"{seek_t:.2f}",
                "-i", video_path,
                "-frames:v", "1",
                "-an", "-sn", "-dn",
                "-vf", vf_expr,
                out_png,
            ]
            try:
                res = subprocess.run(cmd, capture_output=True, timeout=25, check=False)
                if res.returncode == 0 and os.path.isfile(out_png) and os.path.getsize(out_png) > 256:
                    return True
            except Exception:
                pass
    return False


def _encode_tiled_image(
    input_pattern: str,
    tile_expr: str,
    pre_vf: str,
    out_base: str,
    use_webp: bool,
    max_raw_bytes: int,
    webp_qualities: tuple[int, ...],
    jpeg_qscales: tuple[int, ...],
) -> tuple[bytes, str] | None:
    vf = f"{pre_vf},{tile_expr}" if pre_vf else tile_expr

    if use_webp:
        out_path = f"{out_base}.webp"
        last_bytes: bytes | None = None
        for q in webp_qualities:
            cmd = [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", input_pattern,
                "-frames:v", "1",
                "-vf", vf,
                "-c:v", "libwebp",
                "-quality", str(q),
                "-compression_level", "5",
                out_path,
            ]
            res = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
            if res.returncode == 0 and os.path.isfile(out_path) and os.path.getsize(out_path) > 256:
                with open(out_path, "rb") as fh:
                    data = fh.read()
                last_bytes = data
                if len(data) <= max_raw_bytes:
                    return data, "image/webp"
        if last_bytes and len(last_bytes) <= int(max_raw_bytes * 1.15):
            return last_bytes, "image/webp"

    # Fallback to JPEG (or if WebP exceeded cap)
    out_jpg = f"{out_base}.jpg"
    last_jpg: bytes | None = None
    for qs in jpeg_qscales:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", input_pattern,
            "-frames:v", "1",
            "-vf", vf,
            "-c:v", "mjpeg",
            "-q:v", str(qs),
            out_jpg,
        ]
        res = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
        if res.returncode == 0 and os.path.isfile(out_jpg) and os.path.getsize(out_jpg) > 256:
            with open(out_jpg, "rb") as fh:
                data = fh.read()
            last_jpg = data
            if len(data) <= max_raw_bytes:
                return data, "image/jpeg"
    if last_jpg and len(last_jpg) <= int(max_raw_bytes * 1.15):
        return last_jpg, "image/jpeg"
    return None


def generate_video_collage(
    video_path: str,
    duration_sec: float = 0.0,
    work_dir: str | None = None,
) -> dict[str, Any] | None:
    """Create a 2-tier collage (lightweight 2x2 card thumb + sharp 4x3 full contact sheet)."""
    if not video_path or not os.path.isfile(video_path):
        return None

    t0 = time.monotonic()
    dur = float(duration_sec or 0.0)
    if dur <= 0.0:
        dur = _probe_duration_fallback(video_path)
    if dur <= 0.5:
        dur = 10.0

    # Sample 12 evenly spaced timestamps between 5% and 95% of duration
    start_f = 0.05 if dur >= 15.0 else 0.04
    end_f = 0.95 if dur >= 15.0 else 0.92
    timestamps = [
        dur * (start_f + (end_f - start_f) * (i / max(1, FULL_FRAMES - 1)))
        for i in range(FULL_FRAMES)
    ]

    font_file = _find_font_file()
    tmp_dir = tempfile.mkdtemp(prefix="_preview_", dir=work_dir if (work_dir and os.path.isdir(work_dir)) else None)
    try:
        frame_paths = [os.path.join(tmp_dir, f"f_{i:02d}.png") for i in range(1, FULL_FRAMES + 1)]

        def _worker(idx: int) -> bool:
            return _extract_single_frame(video_path, timestamps[idx], frame_paths[idx], font_file)

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(_worker, range(FULL_FRAMES)))

        valid_paths = [p for p, ok in zip(frame_paths, results) if ok and os.path.isfile(p)]
        if not valid_paths:
            return None

        # Backfill any missing frame with the closest valid neighbor so the grid has zero blank gaps
        for i, ok in enumerate(results):
            if not ok:
                donor = valid_paths[min(len(valid_paths) - 1, max(0, int(i * len(valid_paths) / FULL_FRAMES)))]
                shutil.copy2(donor, frame_paths[i])

        # Copy 4 representative frames for the crisp 2x2 lightweight card thumbnail
        thumb_dir = os.path.join(tmp_dir, "thumb")
        os.makedirs(thumb_dir, exist_ok=True)
        for t_idx, src_idx in enumerate(THUMB_INDICES, start=1):
            shutil.copy2(frame_paths[src_idx], os.path.join(thumb_dir, f"t_{t_idx:02d}.png"))

        use_webp = _has_libwebp()

        full_tile = f"tile={FULL_COLS}x{FULL_ROWS}:padding={FULL_PAD}:margin={FULL_MARGIN}:color=0x090a0d"
        full_res = _encode_tiled_image(
            input_pattern=os.path.join(tmp_dir, "f_%02d.png"),
            tile_expr=full_tile,
            pre_vf="",
            out_base=os.path.join(tmp_dir, "collage_full"),
            use_webp=use_webp,
            max_raw_bytes=MAX_FULL_RAW_BYTES,
            webp_qualities=(84, 76, 66, 56, 46),
            jpeg_qscales=(4, 6, 8, 11, 15),
        )
        if not full_res:
            return None
        full_bytes, full_mime = full_res

        thumb_tile = f"tile=2x2:padding={THUMB_PAD}:margin=0:color=0x090a0d"
        thumb_pre = f"scale={THUMB_TILE_W}:{THUMB_TILE_H}:flags=lanczos"
        thumb_res = _encode_tiled_image(
            input_pattern=os.path.join(thumb_dir, "t_%02d.png"),
            tile_expr=thumb_tile,
            pre_vf=thumb_pre,
            out_base=os.path.join(tmp_dir, "collage_thumb"),
            use_webp=(full_mime == "image/webp"),
            max_raw_bytes=MAX_THUMB_RAW_BYTES,
            webp_qualities=(76, 66, 56, 44),
            jpeg_qscales=(6, 9, 13, 18),
        )
        if not thumb_res:
            return None
        thumb_bytes, thumb_mime = thumb_res

        # Keep both tiers matching the same MIME type (if one fell back to JPEG, re-encode the other as JPEG)
        if full_mime != thumb_mime:
            thumb_res2 = _encode_tiled_image(
                input_pattern=os.path.join(thumb_dir, "t_%02d.png"),
                tile_expr=thumb_tile,
                pre_vf=thumb_pre,
                out_base=os.path.join(tmp_dir, "collage_thumb_match"),
                use_webp=(full_mime == "image/webp"),
                max_raw_bytes=MAX_THUMB_RAW_BYTES,
                webp_qualities=(72, 60, 48),
                jpeg_qscales=(6, 9, 13, 18),
            )
            if thumb_res2 and thumb_res2[1] == full_mime:
                thumb_bytes, thumb_mime = thumb_res2
            else:
                return None

        full_w = FULL_COLS * FULL_TILE_W + (FULL_COLS - 1) * FULL_PAD + 2 * FULL_MARGIN
        full_h = FULL_ROWS * FULL_TILE_H + (FULL_ROWS - 1) * FULL_PAD + 2 * FULL_MARGIN
        elapsed = time.monotonic() - t0
        print(
            f"[preview] generated {full_w}x{full_h} collage in {elapsed:.1f}s "
            f"(thumb={len(thumb_bytes)/1024:.1f} KB, full={len(full_bytes)/1024:.1f} KB, {full_mime})",
            flush=True,
        )
        return {
            "mime_type": full_mime,
            "thumb_b64": base64.b64encode(thumb_bytes).decode("ascii"),
            "full_b64": base64.b64encode(full_bytes).decode("ascii"),
            "width": full_w,
            "height": full_h,
        }
    except Exception as exc:
        print(f"[preview] collage generation skipped: {exc}", flush=True)
        return None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
