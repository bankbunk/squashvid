"""Fast 2-tier smart auto-grid video contact-sheet / collage generator using FFmpeg.

Automatically adapts layout to video orientation:
  - Landscape (aspect >= 1.2): 4x4 (16 frames, 560x315 tiles -> 2268x1288 exact 16:9)
    + clean frameless 2x2 HiDPI card thumbnail (644x364, zero mini-timestamp smudges).
  - Portrait (aspect < 0.8): 6x3 (18 frames, 340x604 tiles -> 2076x1836 ~1.13:1)
    + clean frameless 4x1 horizontal strip card thumbnail (660x288, zero pillarbox bars).
  - Square (0.8 <= aspect < 1.2): 4x4 (16 frames, 420x420 tiles -> 1708x1708)
    + clean frameless 2x2 card thumbnail (524x364).

When MEDIA_GITHUB_REPO + MEDIA_GITHUB_TOKEN are configured, uploads high-quality WebP
thumb + full contact sheet directly as GitHub Release Assets (monthly tag media-YYYY-MM)
in parallel for permanent, zero-D1-bloat storage; automatically falls back to D1-sized
inline WebP if GitHub upload is unavailable.
"""

from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import math
import os
import secrets
import shutil
import subprocess
import tempfile
import time
import urllib.parse
from typing import Any

import requests

from crypto_util import log_info, mask_value

FULL_PAD = 4
FULL_MARGIN = 8
THUMB_PAD = 4

# High-quality caps when stored as GitHub Release Assets
MAX_GH_FULL_RAW_BYTES = 2_600_000   # Up to ~2.6 MB crisp HD WebP (typically 650 KB - 1.4 MB)
MAX_GH_THUMB_RAW_BYTES = 120_000    # Crisp HiDPI card thumb (typically 25 - 60 KB)

# Compact caps for legacy Cloudflare D1 fallback (1 MB hard row cap)
MAX_D1_FULL_RAW_BYTES = 455_000
MAX_D1_THUMB_RAW_BYTES = 45_000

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

_RELEASE_UPLOAD_URL_CACHE: dict[str, str] = {}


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


def _probe_video_geometry(video_path: str) -> tuple[float, int, int]:
    """Return (duration_sec, display_width, display_height) accounting for rotation metadata."""
    try:
        res = subprocess.run(
            [
                "ffprobe", "-v", "error",
                "-analyzeduration", "50M", "-probesize", "50M",
                "-select_streams", "v:0",
                "-show_entries", "format=duration:stream=duration,width,height,sample_aspect_ratio:stream_tags=rotate:stream_side_data=rotation",
                "-of", "json",
                video_path,
            ],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if res.returncode != 0 or not res.stdout:
            return 0.0, 0, 0
        data = json.loads(res.stdout)
        dur = 0.0
        fmt_d = (data.get("format") or {}).get("duration")
        if fmt_d and str(fmt_d).upper() != "N/A":
            try:
                v = float(fmt_d)
                if math.isfinite(v) and v > dur:
                    dur = v
            except ValueError:
                pass
        streams = data.get("streams") or []
        w, h = 0, 0
        if streams:
            st = streams[0]
            sd = st.get("duration")
            if sd and str(sd).upper() != "N/A":
                try:
                    v = float(sd)
                    if math.isfinite(v) and v > dur:
                        dur = v
                except ValueError:
                    pass
            w = int(st.get("width") or 0)
            h = int(st.get("height") or 0)
            sar = str(st.get("sample_aspect_ratio") or "")
            if w > 0 and h > 0 and ":" in sar and sar not in ("0:1", "1:1", "N/A"):
                try:
                    sn, sd_n = [float(x) for x in sar.split(":", 1)]
                    if sn > 0 and sd_n > 0:
                        w = max(1, int(round(w * (sn / sd_n))))
                except Exception:
                    pass
            rot = 0
            tags = st.get("tags") or {}
            if tags.get("rotate"):
                try:
                    rot = int(float(str(tags["rotate"])))
                except ValueError:
                    pass
            if rot == 0:
                for side in st.get("side_data_list") or []:
                    if isinstance(side, dict) and side.get("rotation") is not None:
                        try:
                            rot = int(float(str(side["rotation"])))
                            break
                        except ValueError:
                            pass
            if abs(rot) % 180 == 90:
                w, h = h, w
        return dur, w, h
    except Exception:
        return 0.0, 0, 0


def _choose_layout(width: int, height: int) -> dict[str, Any]:
    """Select optimal full contact-sheet & card-thumbnail geometry based on video orientation."""
    aspect = (width / height) if (width > 0 and height > 0) else (16.0 / 9.0)
    if aspect < 0.8:
        # Portrait (e.g. 9:16): 6x3 (18 frames, ~1.13:1) looks great on both desktop & Telegram mobile,
        # and 4x1 horizontal strip card thumb eliminates pillarbox bars completely!
        return {
            "orientation": "portrait",
            "cols": 6,
            "rows": 3,
            "tile_w": 340,
            "tile_h": 604,
            "thumb_cols": 4,
            "thumb_rows": 1,
            "thumb_w": 162,
            "thumb_h": 288,
            "font_size": 15,
        }
    if aspect < 1.2:
        # Square-ish (e.g. 1:1): 4x4 (16 frames, 1:1)
        return {
            "orientation": "square",
            "cols": 4,
            "rows": 4,
            "tile_w": 420,
            "tile_h": 420,
            "thumb_cols": 2,
            "thumb_rows": 2,
            "thumb_w": 260,
            "thumb_h": 180,
            "font_size": 15,
        }
    # Landscape (e.g. 16:9, 4:3): 4x4 (16 frames, 2268x1288 exact 16:9) + crisp frameless 2x2 HiDPI thumb
    return {
        "orientation": "landscape",
        "cols": 4,
        "rows": 4,
        "tile_w": 560,
        "tile_h": 315,
        "thumb_cols": 2,
        "thumb_rows": 2,
        "thumb_w": 320,
        "thumb_h": 180,
        "font_size": 15,
    }


def _is_blank_or_black_image(img_path: str) -> bool:
    """Return True if an extracted clean frame is near-black or flat solid color."""
    if not img_path or not os.path.isfile(img_path) or os.path.getsize(img_path) < 256:
        return True
    try:
        res = subprocess.run(
            [
                "ffmpeg", "-v", "error",
                "-i", img_path,
                "-vf", "crop=iw:floor(ih*0.84):0:0,scale=32:16:flags=area",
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
        if p95 <= 18 and p99 <= 24:
            return True
        if std < 4.5 and p95 <= 28:
            return True
        if std < 2.2:
            return True
        return False
    except Exception:
        return False


def _run_extract_dual(
    video_path: str,
    seek_t: float,
    raw_png: str,
    ts_png: str,
    tile_w: int,
    tile_h: int,
    font_file: str | None,
    font_size: int,
    accurate_hybrid: bool,
) -> bool:
    """Extract BOTH clean (no-text) PNG and timestamped PNG in ONE single FFmpeg decode."""
    base_vf = (
        f"scale={tile_w}:{tile_h}:force_original_aspect_ratio=decrease,"
        f"pad={tile_w}:{tile_h}:(ow-iw)/2:(oh-ih)/2:color=#090a0d"
    )
    prefix = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-analyzeduration", "50M", "-probesize", "50M"]
    if accurate_hybrid and seek_t > 0.25:
        lead = min(2.0, seek_t)
        pre_seek = max(0.0, seek_t - lead)
        in_args = ["-ss", f"{pre_seek:.2f}", "-i", video_path, "-ss", f"{lead:.2f}"]
    else:
        in_args = (["-ss", f"{seek_t:.2f}"] if seek_t > 0.0 else []) + ["-i", video_path]

    if font_file:
        ts_str = _escape_drawtext_text(_fmt_ts(seek_t))
        ff_font = _escape_drawtext_path(font_file)
        fcomplex = (
            f"[0:v]{base_vf},split=2[clean][tsin];"
            f"[tsin]drawtext=fontfile='{ff_font}':text='{ts_str}':"
            f"x=w-tw-8:y=h-th-6:fontsize={font_size}:fontcolor=0xEEF1F6:"
            f"box=1:boxcolor=0x090A0D@0.76:boxborderw=4[tsout]"
        )
        cmd = [
            *prefix, *in_args,
            "-filter_complex", fcomplex,
            "-map", "[clean]", "-frames:v", "1", "-an", "-sn", "-dn", raw_png,
            "-map", "[tsout]", "-frames:v", "1", "-an", "-sn", "-dn", ts_png,
        ]
        try:
            res = subprocess.run(cmd, capture_output=True, timeout=30, check=False)
            if (
                res.returncode == 0
                and os.path.isfile(raw_png) and os.path.getsize(raw_png) > 256
                and os.path.isfile(ts_png) and os.path.getsize(ts_png) > 256
            ):
                return True
        except Exception:
            pass

    # Fallback without drawtext (if font/libfreetype unavailable)
    cmd_plain = [*prefix, *in_args, "-frames:v", "1", "-an", "-sn", "-dn", "-vf", base_vf, raw_png]
    try:
        res = subprocess.run(cmd_plain, capture_output=True, timeout=30, check=False)
        if res.returncode == 0 and os.path.isfile(raw_png) and os.path.getsize(raw_png) > 256:
            shutil.copy2(raw_png, ts_png)
            return True
    except Exception:
        pass
    return False


def _extract_single_frame(
    video_path: str,
    ts_sec: float,
    dur_sec: float,
    raw_png: str,
    ts_png: str,
    tile_w: int,
    tile_h: int,
    font_file: str | None,
    font_size: int,
    is_mpeg_stream: bool,
) -> tuple[bool, bool]:
    """Extract one frame (clean + timestamped) and return (extracted_ok, is_non_blank)."""
    nudge = max(1.5, min(14.0, dur_sec * 0.035))
    candidates: list[tuple[float, bool]] = [(ts_sec, is_mpeg_stream)]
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
        if _run_extract_dual(
            video_path, seek_t, raw_png, ts_png, tile_w, tile_h, font_file, font_size, accurate_hybrid=use_hybrid
        ):
            had_any = True
            if not _is_blank_or_black_image(raw_png):
                return True, True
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
            res = subprocess.run(cmd, capture_output=True, timeout=35, check=False)
            if res.returncode == 0 and os.path.isfile(out_path) and os.path.getsize(out_path) > 256:
                with open(out_path, "rb") as fh:
                    data = fh.read()
                last_bytes = data
                if len(data) <= max_raw_bytes:
                    return data, "image/webp"
        if last_bytes and len(last_bytes) <= int(max_raw_bytes * 1.15):
            return last_bytes, "image/webp"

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
        res = subprocess.run(cmd, capture_output=True, timeout=35, check=False)
        if res.returncode == 0 and os.path.isfile(out_jpg) and os.path.getsize(out_jpg) > 256:
            with open(out_jpg, "rb") as fh:
                data = fh.read()
            last_jpg = data
            if len(data) <= max_raw_bytes:
                return data, "image/jpeg"
    if last_jpg and len(last_jpg) <= int(max_raw_bytes * 1.15):
        return last_jpg, "image/jpeg"
    return None


def _gh_release_headers(token: str) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Squash-Runner",
    }


def _release_is_near_cap(repo: str, token: str, release_data: dict[str, Any]) -> bool:
    """GitHub Releases caps at 1,000 assets per release; roll over cleanly past 950."""
    assets = release_data.get("assets") or []
    if len(assets) >= 950:
        return True
    # GitHub may truncate embedded assets at 100 — check page 950 (per_page=1) only once >=100 exist
    if len(assets) >= 100 and release_data.get("id"):
        try:
            r = requests.get(
                f"https://api.github.com/repos/{repo}/releases/{release_data['id']}/assets",
                headers=_gh_release_headers(token),
                params={"per_page": 1, "page": 950},
                timeout=10,
            )
            if r.status_code == 200 and isinstance(r.json(), list) and len(r.json()) > 0:
                return True
        except Exception:
            pass
    return False


def _get_or_create_monthly_release_upload_url(
    repo: str,
    token: str,
    base_tag: str,
    min_part: int = 1,
) -> tuple[str, str] | None:
    """Return (tag, upload_url_base) for base_tag (rolling to -2, -3... if near GitHub's 1,000-asset cap)."""
    headers = _gh_release_headers(token)
    base = f"https://api.github.com/repos/{repo}/releases"

    for part in range(max(1, min_part), 10):
        tag = base_tag if part == 1 else f"{base_tag}-{part}"
        cache_key = f"{repo}::{tag}"
        if cache_key in _RELEASE_UPLOAD_URL_CACHE:
            return tag, _RELEASE_UPLOAD_URL_CACHE[cache_key]

        for attempt in range(1, 4):
            try:
                r = requests.get(f"{base}/tags/{tag}", headers=headers, timeout=15)
            except requests.RequestException:
                time.sleep(1.0 * attempt)
                continue

            if r.status_code == 200:
                rel = r.json()
                if _release_is_near_cap(repo, token, rel):
                    break  # Roll over to next part
                up = str(rel.get("upload_url") or "").split("{", 1)[0]
                if up:
                    _RELEASE_UPLOAD_URL_CACHE[cache_key] = up
                    return tag, up
                return None

            if r.status_code == 404:
                try:
                    cr = requests.post(
                        base,
                        headers=headers,
                        json={
                            "tag_name": tag,
                            "name": tag,
                            "body": "Automated preview cache",
                            "draft": False,
                            "prerelease": False,
                        },
                        timeout=20,
                    )
                except requests.RequestException:
                    time.sleep(1.0 * attempt)
                    continue

                if cr.status_code in (200, 201):
                    up = str(cr.json().get("upload_url") or "").split("{", 1)[0]
                    if up:
                        _RELEASE_UPLOAD_URL_CACHE[cache_key] = up
                        return tag, up
                # Parallel runners hitting 404 simultaneously on month rollover get 422 already_exists -> re-GET
                if cr.status_code == 422:
                    try:
                        r2 = requests.get(f"{base}/tags/{tag}", headers=headers, timeout=15)
                        if r2.status_code == 200:
                            up = str(r2.json().get("upload_url") or "").split("{", 1)[0]
                            if up:
                                _RELEASE_UPLOAD_URL_CACHE[cache_key] = up
                                return tag, up
                    except requests.RequestException:
                        pass
                if cr.status_code >= 500 or cr.status_code == 429:
                    time.sleep(1.2 * attempt)
                    continue
                return None

            if r.status_code >= 500 or r.status_code == 429:
                time.sleep(1.2 * attempt)
                continue
            return None
    return None


def _delete_release_asset_best_effort(repo: str, token: str, asset_id: str) -> None:
    if not asset_id:
        return
    try:
        requests.delete(
            f"https://api.github.com/repos/{repo}/releases/assets/{asset_id}",
            headers=_gh_release_headers(token),
            timeout=10,
        )
    except Exception:
        pass


def _upload_single_release_asset(
    upload_base: str,
    token: str,
    filename: str,
    data: bytes,
    mime: str,
) -> tuple[str | None, bool]:
    """Upload one release asset with retry + filename rotation. Returns (asset_id, release_full)."""
    headers = {**_gh_release_headers(token), "Content-Type": mime}
    stem, ext = os.path.splitext(filename)
    name = filename
    for attempt in range(1, 5):
        qs = urllib.parse.urlencode({"name": name})
        try:
            r = requests.post(f"{upload_base}?{qs}", headers=headers, data=data, timeout=35)
        except requests.RequestException:
            # Rotate name in case GitHub created a partial 'starter' asset before dropping the socket
            name = f"{stem}_{secrets.token_hex(3)}{ext}"
            time.sleep(min(4.0, 1.0 * (2 ** (attempt - 1))))
            continue

        if r.status_code in (200, 201):
            aid = r.json().get("id")
            if aid:
                return str(aid), False

        if r.status_code == 422:
            body_lc = (r.text or "").lower()
            if "limit" in body_lc or "maximum" in body_lc or "1000" in body_lc:
                return None, True
            name = f"{stem}_{secrets.token_hex(3)}{ext}"
            time.sleep(0.5)
            continue

        if r.status_code >= 500 or r.status_code == 429:
            # Rotate name so retries never collide with a half-created 'starter' asset from a 500
            name = f"{stem}_{secrets.token_hex(3)}{ext}"
            time.sleep(min(4.0, 1.0 * (2 ** (attempt - 1))))
            continue

        return None, False
    return None, False


def _upload_preview_assets_to_github(
    thumb_bytes: bytes,
    full_bytes: bytes,
    mime: str,
    job_id: str | None = None,
    file_index: int | None = None,
) -> tuple[str, str] | None:
    repo = (os.environ.get("MEDIA_GITHUB_REPO") or "").strip()
    token = (os.environ.get("MEDIA_GITHUB_TOKEN") or "").strip()
    if not repo or not token:
        return None
    mask_value(token)
    mask_value(repo)
    try:
        base_tag = f"previews-{datetime.now(timezone.utc).strftime('%Y-%m')}"
        ext = ".webp" if mime == "image/webp" else ".jpg"
        prefix = f"{job_id or secrets.token_hex(4)}"
        if file_index is not None and file_index >= 1:
            prefix = f"{prefix}_f{int(file_index)}"

        for min_part in range(1, 4):
            rel_info = _get_or_create_monthly_release_upload_url(repo, token, base_tag, min_part=min_part)
            if not rel_info:
                return None
            tag, upload_base = rel_info
            nonce = secrets.token_hex(3)
            thumb_name = f"{prefix}_{nonce}_t{ext}"
            full_name = f"{prefix}_{nonce}_f{ext}"

            # Sequential upload avoids concurrent write contention on the same Release
            t_id, t_full = _upload_single_release_asset(upload_base, token, thumb_name, thumb_bytes, mime)
            if t_full:
                _RELEASE_UPLOAD_URL_CACHE.pop(f"{repo}::{tag}", None)
                continue
            if not t_id:
                return None

            f_id, f_full = _upload_single_release_asset(upload_base, token, full_name, full_bytes, mime)
            if f_full:
                _delete_release_asset_best_effort(repo, token, t_id)
                _RELEASE_UPLOAD_URL_CACHE.pop(f"{repo}::{tag}", None)
                continue
            if not f_id:
                _delete_release_asset_best_effort(repo, token, t_id)
                return None

            return t_id, f_id
    except Exception as exc:
        log_info(f"[preview] GitHub media upload failed ({exc}); falling back to D1")
    return None


def generate_video_collage(
    video_path: str,
    duration_sec: float = 0.0,
    work_dir: str | None = None,
    tg_out_path: str | None = None,
    job_id: str | None = None,
    file_index: int | None = None,
) -> dict[str, Any] | None:
    """Create a 2-tier orientation-aware HD contact sheet + clean frameless card thumbnail."""
    if not video_path or not os.path.isfile(video_path):
        return None

    t0 = time.monotonic()
    ext = os.path.splitext(video_path)[1].lower()
    is_mpeg_stream = ext in MPEG_STREAM_EXTS

    probed_dur, vid_w, vid_h = _probe_video_geometry(video_path)
    dur = max(float(duration_sec or 0.0), probed_dur)
    if dur < 2.0:
        log_info(f"[preview] skipping ultra-short video ({dur:.2f}s)")
        return None

    layout = _choose_layout(vid_w, vid_h)
    cols = layout["cols"]
    rows = layout["rows"]
    total_frames = cols * rows
    tile_w = layout["tile_w"]
    tile_h = layout["tile_h"]
    thumb_cols = layout["thumb_cols"]
    thumb_rows = layout["thumb_rows"]
    thumb_w = layout["thumb_w"]
    thumb_h = layout["thumb_h"]
    font_size = layout["font_size"]

    start_f = 0.05 if dur >= 15.0 else 0.06
    end_f = 0.95 if dur >= 15.0 else 0.90
    timestamps = [
        dur * (start_f + (end_f - start_f) * (i / max(1, total_frames - 1)))
        for i in range(total_frames)
    ]

    font_file = _find_font_file()
    tmp_dir = tempfile.mkdtemp(prefix="_preview_", dir=work_dir if (work_dir and os.path.isdir(work_dir)) else None)
    try:
        raw_paths = [os.path.join(tmp_dir, f"r_{i:02d}.png") for i in range(1, total_frames + 1)]
        ts_paths = [os.path.join(tmp_dir, f"f_{i:02d}.png") for i in range(1, total_frames + 1)]

        def _worker(idx: int) -> tuple[bool, bool]:
            return _extract_single_frame(
                video_path,
                timestamps[idx],
                dur,
                raw_paths[idx],
                ts_paths[idx],
                tile_w,
                tile_h,
                font_file,
                font_size,
                is_mpeg_stream,
            )

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(_worker, range(total_frames)))

        real_indices = [i for i, (ok, non_blank) in enumerate(results) if ok and non_blank and os.path.isfile(raw_paths[i])]
        if len(real_indices) < 3:
            log_info(f"[preview] rejected blank/black preview ({len(real_indices)}/{total_frames} visible, dur={dur:.1f}s)")
            return None

        for i in range(total_frames):
            if i not in real_indices:
                nearest = min(real_indices, key=lambda r: abs(r - i))
                shutil.copy2(raw_paths[nearest], raw_paths[i])
                shutil.copy2(ts_paths[nearest], ts_paths[i])

        # Pick 4 evenly spaced CLEAN (no-timestamp!) visible frames for the card thumbnail
        thumb_picks = [
            real_indices[min(len(real_indices) - 1, int(round((k + 0.5) * len(real_indices) / 4.0 - 0.5)))]
            for k in range(4)
        ]
        thumb_dir = os.path.join(tmp_dir, "thumb")
        os.makedirs(thumb_dir, exist_ok=True)
        for t_idx, src_idx in enumerate(thumb_picks, start=1):
            shutil.copy2(raw_paths[src_idx], os.path.join(thumb_dir, f"t_{t_idx:02d}.png"))

        use_webp = _has_libwebp()
        has_gh_storage = bool((os.environ.get("MEDIA_GITHUB_REPO") or "").strip() and (os.environ.get("MEDIA_GITHUB_TOKEN") or "").strip())

        full_tile = f"tile={cols}x{rows}:padding={FULL_PAD}:margin={FULL_MARGIN}:color=0x090a0d"
        thumb_tile = f"tile={thumb_cols}x{thumb_rows}:padding={THUMB_PAD}:margin=0:color=0x090a0d"
        thumb_pre = (
            f"scale={thumb_w}:{thumb_h}:force_original_aspect_ratio=decrease:flags=lanczos,"
            f"pad={thumb_w}:{thumb_h}:(ow-iw)/2:(oh-ih)/2:color=#090a0d"
        )

        # High-quality JPEG of the exact full sheet for Telegram (native HD <= 2560px, up to 9 MB)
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

        full_w = cols * tile_w + (cols - 1) * FULL_PAD + 2 * FULL_MARGIN
        full_h = rows * tile_h + (rows - 1) * FULL_PAD + 2 * FULL_MARGIN

        # Primary path: High-quality WebP uploaded directly to GitHub Release Assets
        if has_gh_storage:
            gh_full = _encode_tiled_image(
                input_pattern=os.path.join(tmp_dir, "f_%02d.png"),
                tile_expr=full_tile,
                pre_vf="",
                out_base=os.path.join(tmp_dir, "gh_full"),
                use_webp=use_webp,
                max_raw_bytes=MAX_GH_FULL_RAW_BYTES,
                webp_qualities=(88, 82, 76),
                jpeg_qscales=(3, 5, 7),
            )
            gh_thumb = _encode_tiled_image(
                input_pattern=os.path.join(thumb_dir, "t_%02d.png"),
                tile_expr=thumb_tile,
                pre_vf=thumb_pre,
                out_base=os.path.join(tmp_dir, "gh_thumb"),
                use_webp=(gh_full[1] == "image/webp") if gh_full else use_webp,
                max_raw_bytes=MAX_GH_THUMB_RAW_BYTES,
                webp_qualities=(84, 76, 68),
                jpeg_qscales=(4, 6, 9),
            )
            if gh_full and gh_thumb:
                uploaded_ids = _upload_preview_assets_to_github(
                    thumb_bytes=gh_thumb[0],
                    full_bytes=gh_full[0],
                    mime=gh_full[1],
                    job_id=job_id,
                    file_index=file_index,
                )
                if uploaded_ids:
                    t_aid, f_aid = uploaded_ids
                    elapsed = time.monotonic() - t0
                    log_info(
                        f"[preview] uploaded {layout['orientation']} {cols}x{rows} ({full_w}x{full_h}) to GitHub in {elapsed:.1f}s "
                        f"({len(real_indices)}/{total_frames} visible, thumb={len(gh_thumb[0])/1024:.1f} KB, "
                        f"full={len(gh_full[0])/1024:.1f} KB, {gh_full[1]})"
                    )
                    return {
                        "mime_type": gh_full[1],
                        "thumb_asset_id": t_aid,
                        "full_asset_id": f_aid,
                        "frames": total_frames,
                        "width": full_w,
                        "height": full_h,
                        "tg_jpeg_path": tg_jpeg_path,
                    }

        # Fallback path: Compact D1-safe WebP (<= 455 KB raw)
        full_res = _encode_tiled_image(
            input_pattern=os.path.join(tmp_dir, "f_%02d.png"),
            tile_expr=full_tile,
            pre_vf="",
            out_base=os.path.join(tmp_dir, "collage_full"),
            use_webp=use_webp,
            max_raw_bytes=MAX_D1_FULL_RAW_BYTES,
            webp_qualities=(82, 74, 64, 54, 44),
            jpeg_qscales=(5, 7, 10, 14, 18),
        )
        if not full_res:
            return None
        full_bytes, full_mime = full_res

        thumb_res = _encode_tiled_image(
            input_pattern=os.path.join(thumb_dir, "t_%02d.png"),
            tile_expr=thumb_tile,
            pre_vf=thumb_pre,
            out_base=os.path.join(tmp_dir, "collage_thumb"),
            use_webp=(full_mime == "image/webp"),
            max_raw_bytes=MAX_D1_THUMB_RAW_BYTES,
            webp_qualities=(78, 68, 56, 44),
            jpeg_qscales=(6, 9, 13, 18),
        )
        if not thumb_res:
            return None
        thumb_bytes, thumb_mime = thumb_res

        elapsed = time.monotonic() - t0
        log_info(
            f"[preview] generated {layout['orientation']} {cols}x{rows} ({full_w}x{full_h}) D1 fallback in {elapsed:.1f}s "
            f"({len(real_indices)}/{total_frames} visible, thumb={len(thumb_bytes)/1024:.1f} KB, "
            f"full={len(full_bytes)/1024:.1f} KB, {full_mime})"
        )
        return {
            "mime_type": full_mime,
            "thumb_b64": base64.b64encode(thumb_bytes).decode("ascii"),
            "full_b64": base64.b64encode(full_bytes).decode("ascii"),
            "frames": total_frames,
            "width": full_w,
            "height": full_h,
            "tg_jpeg_path": tg_jpeg_path,
        }
    except Exception as exc:
        log_info(f"[preview] collage generation skipped ({exc})")
        return None
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
