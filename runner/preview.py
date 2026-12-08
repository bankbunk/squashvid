"""Fast 2-tier video contact-sheet / collage generator using FFmpeg.

Generates:
  1. `full_b64`: sharp 4x3 (12-frame) HD collage (~1708x732) with optional timestamps,
     auto-tuned to fit comfortably under Cloudflare D1's 1 MB row limit (<= 455 KB raw).
  2. `thumb_b64`: crisp 2x2 (4-frame) lightweight card preview (480x270, <= 45 KB raw)
     so the Jobs list stays super light and visually legible at card thumbnail size.

Handles DVD `.vob` / MPEG-2 `.ts`/`.m2ts` streams via hybrid seeking + expanded probe size,
and detects & rejects black/blank frames so blank DVD lead-ins or unplayable streams never
produce a black preview card.
"""

from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
import math
import os
import shutil
import subprocess
import tempfile
import time
from typing import Any

from crypto_util import log_info

FULL_COLS = 4
FULL_ROWS = 3
FULL_FRAMES = FULL_COLS * FULL_ROWS  # 12 frames
FULL_TILE_W = 420
FULL_TILE_H = 236
FULL_PAD = 4
FULL_MARGIN = 8

THUMB_TILE_W = 238
THUMB_TILE_H = 133
THUMB_PAD = 4

MAX_FULL_RAW_BYTES = 455_000   # ~607 KB base64 (well under 780 KB API / 1 MB D1 row cap)
MAX_THUMB_RAW_BYTES = 45_000   # ~60 KB base64 (fast card grid load)

MPEG_STREAM_EXTS = {".vob", ".ts", ".m2ts", ".mts", ".mpg", ".mpeg", ".ps", ".m2v"}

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
                "-analyzeduration", "50M", "-probesize", "50M",
                "-show_entries", "format=duration:stream=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                video_path,
            ],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        best = 0.0
        for line in (res.stdout or "").splitlines():
            line = line.strip()
            if not line or line.upper() == "N/A":
                continue
            try:
                v = float(line)
                if math.isfinite(v) and v > best:
                    best = v
            except ValueError:
                pass
        return best
    except Exception:
        return 0.0


def _is_blank_or_black_image(img_path: str) -> bool:
    """Return True if an extracted frame is near-black or flat solid color.

    Crops out the bottom 18% (so our timestamp pill cannot mask a black frame)
    and inspects a tiny 32x16 grayscale sample via FFmpeg (zero extra Python deps).
    Uses p95 + stddev so dark letterboxed/pillarboxed cinema frames still pass.
    """
    if not img_path or not os.path.isfile(img_path) or os.path.getsize(img_path) < 256:
        return True
    try:
        res = subprocess.run(
            [
                "ffmpeg", "-v", "error",
                "-i", img_path,
                "-vf", "crop=iw:floor(ih*0.82):0:0,scale=32:16:flags=area",
                "-frames:v", "1",
                "-f", "rawvideo",
                "-pix_fmt", "gray",
                "pipe:1",
            ],
            capture_output=True,
            timeout=10,
            check=False,
        )
        buf = res.stdout or b""
        if len(buf) < 64:
            return True
        vals = sorted(buf)
        n = len(vals)
        mean = sum(vals) / n
        var = sum((v - mean) ** 2 for v in vals) / n
        std = math.sqrt(var)
        p95 = vals[min(n - 1, int(n * 0.95))]
        p99 = vals[min(n - 1, int(n * 0.99))]
        # Pure black / near-black (even with #090a0d padding = luma ~10)
        if p95 <= 18 and p99 <= 24:
            return True
        # Flat solid frame (e.g. solid gray/blue/black DVD stub)
        if std < 4.5 and p95 <= 28:
            return True
        if std < 2.2:
            return True
        return False
    except Exception:
        return False


def _run_extract_cmd(
    video_path: str,
    seek_t: float,
    out_png: str,
    vf_expr: str,
    accurate_hybrid: bool,
) -> bool:
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-analyzeduration", "50M", "-probesize", "50M"]
    if accurate_hybrid and seek_t > 0.25:
        # Hybrid seek: fast input seek slightly earlier + short frame-accurate decode.
        # Prevents blank/corrupt B-frame output on MPEG-2 .vob/.ts/.m2ts streams.
        lead = min(2.0, seek_t)
        pre_seek = max(0.0, seek_t - lead)
        cmd.extend(["-ss", f"{pre_seek:.2f}", "-i", video_path, "-ss", f"{lead:.2f}"])
    else:
        if seek_t > 0.0:
            cmd.extend(["-ss", f"{seek_t:.2f}"])
        cmd.extend(["-i", video_path])
    cmd.extend(["-frames:v", "1", "-an", "-sn", "-dn", "-vf", vf_expr, out_png])
    try:
        res = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
        return res.returncode == 0 and os.path.isfile(out_png) and os.path.getsize(out_png) > 256
    except Exception:
        return False


def _build_tile_vf(ts_sec: float, font_file: str | None) -> list[str]:
    base_vf = (
        f"scale={FULL_TILE_W}:{FULL_TILE_H}:force_original_aspect_ratio=decrease,"
        f"pad={FULL_TILE_W}:{FULL_TILE_H}:(ow-iw)/2:(oh-ih)/2:color=#090a0d"
    )
    if not font_file:
        return [base_vf]
    ts_str = _escape_drawtext_text(_fmt_ts(ts_sec))
    ff_font = _escape_drawtext_path(font_file)
    vf_with_ts = (
        f"{base_vf},"
        f"drawtext=fontfile='{ff_font}':text='{ts_str}':"
        f"x=w-tw-8:y=h-th-6:fontsize=13:fontcolor=0xEEF1F6:"
        f"box=1:boxcolor=0x090A0D@0.76:boxborderw=4"
    )
    return [vf_with_ts, base_vf]


def _extract_single_frame(
    video_path: str,
    ts_sec: float,
    dur_sec: float,
    out_png: str,
    font_file: str | None,
    is_mpeg_stream: bool,
) -> tuple[bool, bool]:
    """Extract one frame and return (extracted_ok, is_non_blank)."""
    nudge = max(1.5, min(14.0, dur_sec * 0.035))
    candidates: list[tuple[float, bool]] = [(ts_sec, is_mpeg_stream)]
    # If the first attempt is black/fails, try hybrid-accurate seek and nearby timestamps
    if not is_mpeg_stream:
        candidates.append((ts_sec, True))
    if dur_sec >= 8.0:
        hi = min(dur_sec * 0.96, ts_sec + nudge)
        lo = max(0.5, ts_sec - nudge)
        if abs(hi - ts_sec) >= 0.8:
            candidates.append((hi, True))
        if abs(lo - ts_sec) >= 0.8:
            candidates.append((lo, True))

    had_any = False
    for seek_t, use_hybrid in candidates:
        for vf_expr in _build_tile_vf(seek_t, font_file):
            if _run_extract_cmd(video_path, seek_t, out_png, vf_expr, accurate_hybrid=use_hybrid):
                had_any = True
                if not _is_blank_or_black_image(out_png):
                    return True, True
                break  # Extracted cleanly, just blank at this timestamp -> try next candidate
    return had_any, False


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
    tg_out_path: str | None = None,
) -> dict[str, Any] | None:
    """Create a 2-tier collage (lightweight 2x2 card thumb + sharp 4x3 full contact sheet).

    Returns None if the video is too short/unreadable or produces mostly black/blank frames.
    """
    if not video_path or not os.path.isfile(video_path):
        return None

    t0 = time.monotonic()
    ext = os.path.splitext(video_path)[1].lower()
    is_mpeg_stream = ext in MPEG_STREAM_EXTS

    dur = float(duration_sec or 0.0)
    if dur <= 1.0 or is_mpeg_stream:
        probed_dur = _probe_duration_fallback(video_path)
        if probed_dur > dur:
            dur = probed_dur

    # Skip tiny blank stubs (< 2s, such as DVD VIDEO_TS.VOB lead-ins)
    if dur < 2.0:
        log_info(f"[preview] skipping ultra-short video ({dur:.2f}s)")
        return None

    # Sample 12 evenly spaced timestamps between 5% and 95% of actual duration
    start_f = 0.05 if dur >= 15.0 else 0.06
    end_f = 0.95 if dur >= 15.0 else 0.90
    timestamps = [
        dur * (start_f + (end_f - start_f) * (i / max(1, FULL_FRAMES - 1)))
        for i in range(FULL_FRAMES)
    ]

    font_file = _find_font_file()
    tmp_dir = tempfile.mkdtemp(prefix="_preview_", dir=work_dir if (work_dir and os.path.isdir(work_dir)) else None)
    try:
        frame_paths = [os.path.join(tmp_dir, f"f_{i:02d}.png") for i in range(1, FULL_FRAMES + 1)]

        def _worker(idx: int) -> tuple[bool, bool]:
            return _extract_single_frame(
                video_path, timestamps[idx], dur, frame_paths[idx], font_file, is_mpeg_stream
            )

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(_worker, range(FULL_FRAMES)))

        real_indices = [i for i, (ok, non_blank) in enumerate(results) if ok and non_blank and os.path.isfile(frame_paths[i])]

        # Reject blank/black videos (e.g. black DVD stubs, audio-only with black screen, broken streams)
        if len(real_indices) < 3:
            log_info(
                f"[preview] rejected blank/black preview ({len(real_indices)}/{FULL_FRAMES} visible frames, dur={dur:.1f}s)"
            )
            return None

        # Replace any individual black fade frames with the nearest visible neighbor
        for i in range(FULL_FRAMES):
            if i not in real_indices:
                nearest = min(real_indices, key=lambda r: abs(r - i))
                shutil.copy2(frame_paths[nearest], frame_paths[i])

        # Pick 4 evenly spaced VISIBLE frames for the crisp 2x2 lightweight card thumbnail
        thumb_picks = [
            real_indices[min(len(real_indices) - 1, int(round((k + 0.5) * len(real_indices) / 4.0 - 0.5)))]
            for k in range(4)
        ]
        thumb_dir = os.path.join(tmp_dir, "thumb")
        os.makedirs(thumb_dir, exist_ok=True)
        for t_idx, src_idx in enumerate(thumb_picks, start=1):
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

        # Optional high-quality JPEG of the SAME 12-frame sheet for Telegram delivery (Telegram photos: JPEG <= 10 MB)
        tg_jpeg_path: str | None = None
        if tg_out_path:
            try:
                tg_res = _encode_tiled_image(
                    input_pattern=os.path.join(tmp_dir, "f_%02d.png"),
                    tile_expr=full_tile,
                    pre_vf="",
                    out_base=os.path.join(tmp_dir, "collage_tg"),
                    use_webp=False,
                    max_raw_bytes=9_000_000,
                    webp_qualities=(),
                    jpeg_qscales=(2, 3, 5, 8),
                )
                if tg_res:
                    with open(tg_out_path, "wb") as tg_fh:
                        tg_fh.write(tg_res[0])
                    tg_jpeg_path = tg_out_path
            except Exception as tg_exc:
                log_info(f"[preview] telegram sheet JPEG skipped ({tg_exc})")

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
        log_info(
            f"[preview] generated {full_w}x{full_h} collage in {elapsed:.1f}s "
            f"({len(real_indices)}/{FULL_FRAMES} visible, thumb={len(thumb_bytes)/1024:.1f} KB, "
            f"full={len(full_bytes)/1024:.1f} KB, {full_mime})"
        )
        return {
            "mime_type": full_mime,
            "thumb_b64": base64.b64encode(thumb_bytes).decode("ascii"),
            "full_b64": base64.b64encode(full_bytes).decode("ascii"),
            "width": full_w,
            "height": full_h,
            "tg_jpeg_path": tg_jpeg_path,
        }
    except Exception as exc:
        log_info(f"[preview] collage generation skipped ({exc})")
        return None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
