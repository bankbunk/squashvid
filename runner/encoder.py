"""FFprobe inspection, 8s mid-video sample estimator, FFmpeg compression & smart splitting."""

from __future__ import annotations

import json
import math
import os
import re
import shlex
import shutil
import subprocess
import time
from typing import Any, Callable

from bunkr import BUNKR_SAFE_MAX_BYTES, sanitize_filename
from crypto_util import is_public_repo, log_info, mask_path

X26X_PRESETS = [
    "ultrafast", "superfast", "veryfast", "faster", "fast",
    "medium", "slow", "slower", "veryslow",
]

TEXT_SUB_CODECS = {
    "subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text", "ttml", "jacosub", "microdvd",
}

EncodeProgressFn = Callable[..., None]


def _parse_fps(rate_str: str | None) -> float:
    if not rate_str or rate_str in ("0/0", "N/A"):
        return 0.0
    if "/" in rate_str:
        a, b = rate_str.split("/", 1)
        try:
            den = float(b)
            return round(float(a) / den, 3) if den > 0 else 0.0
        except ValueError:
            return 0.0
    try:
        return round(float(rate_str), 3)
    except ValueError:
        return 0.0


def _parse_time_to_sec(val: str | None) -> float | None:
    if not val or not str(val).strip():
        return None
    s = str(val).strip()
    try:
        return max(0.0, float(s))
    except ValueError:
        pass
    parts = s.split(":")
    try:
        nums = [float(p) for p in parts]
        if len(nums) == 2:
            return nums[0] * 60 + nums[1]
        if len(nums) == 3:
            return nums[0] * 3600 + nums[1] * 60 + nums[2]
    except ValueError:
        pass
    return None


def probe_media(file_path: str) -> dict[str, Any]:
    """Run ffprobe and return normalized video/audio/subtitle/duration metadata."""
    cmd = [
        "ffprobe", "-v", "quiet",
        "-print_format", "json",
        "-show_format", "-show_streams",
        file_path,
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if res.returncode != 0 or not res.stdout.strip():
        raise RuntimeError("ffprobe could not read media file (corrupt or unsupported format).")
    data = json.loads(res.stdout)
    fmt = data.get("format") or {}
    streams = data.get("streams") or []

    v_stream = next((s for s in streams if s.get("codec_type") == "video" and (s.get("disposition") or {}).get("attached_pic") != 1), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    sub_streams = [s for s in streams if s.get("codec_type") == "subtitle"]

    duration = float(fmt.get("duration") or (v_stream or {}).get("duration") or (a_stream or {}).get("duration") or 0.0)
    size_bytes = os.path.getsize(file_path)
    total_br = int(float(fmt.get("bit_rate") or 0) / 1000) if fmt.get("bit_rate") else (
        int((size_bytes * 8 / duration) / 1000) if duration > 0 else 0
    )

    info: dict[str, Any] = {
        "durationSec": round(duration, 2),
        "sizeBytes": size_bytes,
        "formatName": fmt.get("format_name", ""),
        "bitrateKbps": total_br,
        "hasVideo": v_stream is not None,
        "hasAudio": a_stream is not None,
        "subtitleCount": len(sub_streams),
        "textSubtitleIndices": [
            idx for idx, s in enumerate(sub_streams)
            if (s.get("codec_name") or "").lower() in TEXT_SUB_CODECS
        ],
    }
    if v_stream:
        fps = _parse_fps(v_stream.get("avg_frame_rate")) or _parse_fps(v_stream.get("r_frame_rate"))
        info.update({
            "codec": v_stream.get("codec_name"),
            "width": int(v_stream.get("width") or 0),
            "height": int(v_stream.get("height") or 0),
            "fps": fps,
            "pixFmt": v_stream.get("pix_fmt"),
        })
    if a_stream:
        raw_abr = a_stream.get("bit_rate")
        if not raw_abr:
            a_tags = a_stream.get("tags") or {}
            raw_abr = next(
                (v for k, v in a_tags.items() if k.upper() == "BPS" or k.upper().startswith("BPS-")),
                None,
            )
        try:
            abr = int(round(float(raw_abr) / 1000.0)) if raw_abr else 0
        except (TypeError, ValueError):
            abr = 0
        info.update({
            "audioCodec": a_stream.get("codec_name"),
            "audioChannels": int(a_stream.get("channels") or 2),
            "audioSampleRate": int(a_stream.get("sample_rate") or 48000),
            "audioBitrateKbps": abr,
        })
    return info


def effective_duration(info: dict[str, Any], config: dict[str, Any]) -> float:
    dur = float(info.get("durationSec") or 0.0)
    ts = _parse_time_to_sec(config.get("trimStart"))
    te = _parse_time_to_sec(config.get("trimEnd"))
    start = ts if ts is not None else 0.0
    end = min(te, dur) if (te is not None and dur > 0) else (te if te is not None else dur)
    return max(0.1, end - start) if end > start else max(0.0, dur)


CONTAINER_AUDIO_COMPAT: dict[str, set[str]] = {
    "mp4": {"aac", "mp3", "opus"},
    "m4a": {"aac", "alac"},
    "mkv": {
        "aac", "opus", "vorbis", "flac", "mp3", "ac3", "eac3", "dts", "alac",
        "pcm_s16le", "pcm_s24le", "pcm_s32le", "pcm_f32le", "pcm_s16be", "pcm_s24be",
        "truehd", "mlp",
    },
    "webm": {"opus", "vorbis"},
    "opus": {"opus"},
    "flac": {"flac"},
}

LOSSLESS_AUDIO_CODECS = {"flac", "alac", "wavpack", "ape", "tta", "truehd", "mlp"}


def _is_lossless_audio(src_codec: str) -> bool:
    c = (src_codec or "").lower()
    return c in LOSSLESS_AUDIO_CODECS or c.startswith("pcm_")


def _match_source_audio_bitrate_kbps(info: dict[str, Any], target_codec: str) -> int:
    """Return exact source audio bitrate when supported, or closest valid bitrate."""
    src_codec = (info.get("audioCodec") or "").lower()
    src_br = int(info.get("audioBitrateKbps") or 0)
    channels = max(1, int(info.get("audioChannels") or 2))
    lossless = _is_lossless_audio(src_codec)

    if target_codec == "flac":
        return src_br if src_br > 0 else 850
    if target_codec == "libopus":
        max_br = min(510, 256 * channels)
        if src_br > 0:
            return max(32, min(max_br, src_br))
        return min(max_br, 256 if lossless else (192 if channels <= 2 else 320))

    # AAC (native FFmpeg encoder): 320k cap for mono/stereo (universal player support), up to 640k surround
    max_br = 320 if channels <= 2 else min(640, 128 * channels)
    if src_br > 0:
        return max(64, min(max_br, src_br))
    if lossless:
        return max_br
    return min(max_br, 256 if channels <= 2 else 384)


def resolve_container(config: dict[str, Any]) -> str:
    vcodec = config.get("videoCodec", "libx265")
    acodec = config.get("audioCodec", "copy")
    cont = (config.get("container") or "mp4").lower()

    if vcodec == "none":
        if cont in ("opus", "m4a", "flac"):
            return cont
        return {"libopus": "opus", "flac": "flac"}.get(acodec, "m4a")
    if cont in ("opus", "m4a", "flac"):
        cont = "mp4"
    if cont == "webm" and vcodec not in ("libsvtav1", "copy"):
        cont = "mkv"
    if cont == "mp4" and acodec == "flac":
        cont = "mkv"
    return cont


def _resolve_audio_plan(
    info: dict[str, Any],
    config: dict[str, Any],
    container: str,
) -> tuple[str, int, str | None]:
    """Decide (encoder_name, bitrate_kbps, adjustment_note) preserving original audio by default."""
    acodec = config.get("audioCodec", "copy")
    if acodec == "none" or not info.get("hasAudio"):
        return "none", 0, None

    src_codec = (info.get("audioCodec") or "").lower()
    src_br = int(info.get("audioBitrateKbps") or 0)
    compat = CONTAINER_AUDIO_COMPAT.get(container, set())

    if acodec == "copy":
        if not src_codec or src_codec in compat:
            return "copy", (src_br if src_br > 0 else 192), None
        # Incompatible audio codec for target container -> convert at exact/closest source bitrate
        if container == "flac":
            return "flac", (src_br if src_br > 0 else 850), (
                f"Converted incompatible audio {src_codec} → flac for .{container}"
            )
        fallback_enc = "libopus" if container in ("webm", "opus") else "aac"
        matched_br = _match_source_audio_bitrate_kbps(info, fallback_enc)
        src_desc = f"{src_br}k" if src_br > 0 else "unknown bitrate"
        note = (
            f"Audio {src_codec} ({src_desc}) incompatible with .{container}; "
            f"converted to {fallback_enc.replace('lib', '').upper()} {matched_br}k"
        )
        return fallback_enc, matched_br, note

    # Explicit user audio codec: still smart-copy if enabled and already <= target bitrate
    if (
        config.get("audioCopyIfSmaller", True)
        and not config.get("audioNormalize")
        and src_codec in compat
    ):
        sr_req = config.get("audioSampleRate", "source")
        if sr_req == "source" or str(info.get("audioSampleRate", "")) == str(sr_req):
            target_br = int(config.get("audioBitrateKbps") or 192)
            if 0 < src_br <= int(target_br * 1.15):
                return "copy", src_br, None

    if acodec == "flac":
        return "flac", 850, None
    if acodec == "libopus":
        return "libopus", int(config.get("audioBitrateKbps") or 160), None
    return "aac", int(config.get("audioBitrateKbps") or 192), None


def _can_copy_audio(info: dict[str, Any], config: dict[str, Any], container: str) -> bool:
    enc, _, _ = _resolve_audio_plan(info, config, container)
    return enc == "copy"


def _build_video_filters(
    info: dict[str, Any],
    config: dict[str, Any],
    fast_scale: bool = False,
) -> tuple[list[str], bool]:
    vf: list[str] = []
    if config.get("deinterlace"):
        vf.append("bwdif=mode=send_frame:parity=auto:deint=all")

    scale_flags = "bicubic" if fast_scale else "lanczos"
    max_res = str(config.get("maxResolution") or "source")
    src_w = int(info.get("width") or 0)
    src_h = int(info.get("height") or 0)
    if max_res.isdigit():
        cap_h = int(max_res)
        if src_h > cap_h:
            vf.append(f"scale=-2:{cap_h}:flags={scale_flags}")
        elif (src_w % 2 == 1) or (src_h % 2 == 1):
            vf.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")
    elif (src_w % 2 == 1) or (src_h % 2 == 1):
        vf.append("scale=trunc(iw/2)*2:trunc(ih/2)*2")

    denoise = (config.get("denoise") or "off").lower()
    if denoise == "light":
        vf.append("hqdn3d=1.5:1.5:4:4")
    elif denoise == "medium":
        vf.append("hqdn3d=3.0:2.5:6:5")

    max_fps_raw = str(config.get("maxFps") or "source")
    fps_mode = (config.get("fpsMode") or "peak").lower()
    src_fps = float(info.get("fps") or 0.0)
    force_cfr = False
    if max_fps_raw.isdigit():
        target_fps = int(max_fps_raw)
        if fps_mode == "cfr":
            vf.append(f"fps={target_fps}")
            force_cfr = True
        elif src_fps <= 0 or src_fps > target_fps + 0.5:
            # Peak mode: only downsample higher fps; never duplicate frames on 24/25fps sources
            vf.append(f"fps={target_fps}")

    return vf, force_cfr


def _step_preset_faster(codec: str, current_preset: str, steps: int = 1) -> str:
    if codec == "libsvtav1":
        try:
            cur = int(current_preset)
        except ValueError:
            cur = 6
        return str(min(10, cur + max(1, steps)))
    if codec in ("libx265", "libx264"):
        cur_name = current_preset if current_preset in X26X_PRESETS else "medium"
        idx = X26X_PRESETS.index(cur_name)
        return X26X_PRESETS[max(0, idx - steps)]
    return current_preset


def compute_target_video_kbps(
    target_bytes: int,
    duration_sec: float,
    info: dict[str, Any],
    config: dict[str, Any],
    container: str,
) -> int:
    if duration_sec <= 0:
        return int(config.get("bitrateKbps") or 950)
    _, audio_kbps, _ = _resolve_audio_plan(info, config, container)

    usable_bits = target_bytes * 8 * 0.965  # 3.5% muxing & rate-control headroom
    total_kbps = usable_bits / duration_sec / 1000.0
    video_kbps = int(total_kbps - audio_kbps)
    return max(150, video_kbps)


def _video_codec_args(
    config: dict[str, Any],
    container: str,
    preset_override: str | None = None,
    pass_num: int | None = None,
    pass_log: str | None = None,
    bitrate_override_kbps: int | None = None,
) -> list[str]:
    codec = config.get("videoCodec", "libx265")
    if codec == "copy":
        return ["-c:v", "copy"]
    if codec == "none":
        return ["-vn"]

    bit_depth = int(config.get("bitDepth") or 10)
    preset = preset_override or str(config.get("encoderPreset") or ("6" if codec == "libsvtav1" else "medium"))
    rate_ctrl = config.get("rateControl", "crf")
    profile = (config.get("encoderProfile") or "auto").lower()
    level = (config.get("encoderLevel") or "auto").lower()

    args: list[str] = ["-c:v", codec]

    if codec == "libx265":
        pix = "yuv420p10le" if bit_depth == 10 else "yuv420p"
        args.extend(["-pix_fmt", pix, "-preset", preset])
        if container == "mp4":
            args.extend(["-tag:v", "hvc1"])
        if profile != "auto":
            args.extend(["-profile:v", profile])
        if level != "auto":
            args.extend(["-level:v", level])

        x265_params: list[str] = ["log-level=error"]
        if config.get("aqDarkBias", True):
            x265_params.extend(["aq-mode=3", "strong-intra-smoothing=0"])
        if pass_num in (1, 2) and pass_log:
            x265_params.append(f"pass={pass_num}")
            x265_params.append(f"stats={pass_log}.log")
            if pass_num == 1:
                x265_params.append("no-slow-firstpass=1")
        args.extend(["-x265-params", ":".join(x265_params)])

        if bitrate_override_kbps is not None:
            args.extend(["-b:v", f"{bitrate_override_kbps}k"])
        elif rate_ctrl == "abr":
            args.extend(["-b:v", f"{int(config.get('bitrateKbps') or 950)}k"])
        else:
            args.extend(["-crf", str(int(config.get("crf") or 28))])

    elif codec == "libsvtav1":
        pix = "yuv420p10le" if bit_depth == 10 else "yuv420p"
        p_num = preset if preset.isdigit() else "6"
        svt_params: list[str] = ["tune=0", "enable-overlays=1"]
        fg = int(config.get("av1FilmGrain") or 0)
        if 1 <= fg <= 50:
            svt_params.extend([f"film-grain={fg}", "film-grain-denoise=1"])
        args.extend(["-pix_fmt", pix, "-preset", p_num, "-svtav1-params", ":".join(svt_params)])
        if bitrate_override_kbps is not None:
            args.extend(["-b:v", f"{bitrate_override_kbps}k"])
        elif rate_ctrl == "abr":
            args.extend(["-b:v", f"{int(config.get('bitrateKbps') or 500)}k"])
        else:
            args.extend(["-crf", str(int(config.get("crf") or 46))])

    elif codec == "libx264":
        args.extend(["-pix_fmt", "yuv420p", "-preset", preset])
        if profile != "auto":
            args.extend(["-profile:v", profile])
        if level != "auto":
            args.extend(["-level:v", level])
        if pass_num in (1, 2) and pass_log:
            args.extend(["-pass", str(pass_num), "-passlogfile", pass_log])
        if bitrate_override_kbps is not None:
            args.extend(["-b:v", f"{bitrate_override_kbps}k"])
        elif rate_ctrl == "abr":
            args.extend(["-b:v", f"{int(config.get('bitrateKbps') or 1200)}k"])
        else:
            args.extend(["-crf", str(int(config.get("crf") or 24))])

    extra_raw = (config.get("extraVideoArgs") or "").strip()
    if extra_raw:
        try:
            args.extend(shlex.split(extra_raw))
        except ValueError:
            pass
    return args


def estimate_via_sample(
    input_path: str,
    info: dict[str, Any],
    config: dict[str, Any],
    work_dir: str,
    remaining_budget_sec: float,
    bunkr_max_bytes: int = BUNKR_SAFE_MAX_BYTES,
) -> dict[str, Any]:
    """Encode a fast 8-second mid-video sample to predict encode time & final size."""
    dur = effective_duration(info, config)
    codec = config.get("videoCodec", "libx265")
    container = resolve_container(config)
    preset = str(config.get("encoderPreset") or ("6" if codec == "libsvtav1" else "medium"))

    if dur < 120 or codec in ("none", "copy") or not info.get("hasVideo"):
        return {
            "estTimeSec": 0,
            "estSizeBytes": 0,
            "sampleFps": 0.0,
            "sampleSpeed": 0.0,
            "adjustedPreset": None,
            "forceTargetMaxBytes": False,
            "dropTwoPass": False,
            "fastScale": False,
            "reason": None,
        }

    sample_len = 8.0
    start_at = max(0.0, min(dur * 0.4, dur - sample_len - 1.0))
    trim_start = _parse_time_to_sec(config.get("trimStart")) or 0.0
    seek_pos = trim_start + start_at
    sample_out = os.path.join(work_dir, "_sample_probe.mkv")

    br_override = None
    if config.get("rateControl") == "target_mb":
        br_override = compute_target_video_kbps(
            int(float(config.get("targetSizeMb") or 450) * 1_000_000), dur, info, config, container
        )

    def _run_sample(test_preset: str, s_len: float, fast_sc: bool) -> tuple[float, int] | None:
        if os.path.exists(sample_out):
            try:
                os.remove(sample_out)
            except OSError:
                pass
        vf_s, cfr_s = _build_video_filters(info, config, fast_scale=fast_sc)
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-ss", f"{seek_pos:.2f}",
            "-i", input_path,
            "-t", f"{s_len:.1f}",
            "-map", "0:v:0", "-an", "-sn",
        ]
        if vf_s:
            cmd.extend(["-vf", ",".join(vf_s)])
        if cfr_s:
            cmd.extend(["-fps_mode", "cfr"])
        cmd.extend(_video_codec_args(config, "mkv", preset_override=test_preset, bitrate_override_kbps=br_override))
        cmd.append(sample_out)

        t0 = time.monotonic()
        res = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
        el = max(0.25, time.monotonic() - t0)
        if res.returncode != 0 or not os.path.isfile(sample_out):
            return None
        sz = os.path.getsize(sample_out)
        try:
            os.remove(sample_out)
        except OSError:
            pass
        return el, sz

    first = _run_sample(preset, sample_len, False)
    if first is None:
        return {
            "estTimeSec": 0, "estSizeBytes": 0, "sampleFps": 0.0, "sampleSpeed": 0.0,
            "adjustedPreset": None, "forceTargetMaxBytes": False, "dropTwoPass": False,
            "fastScale": False, "reason": None,
        }
    elapsed, sample_bytes = first

    use_two_pass = (
        codec in ("libx265", "libx264")
        and (bool(config.get("twoPass")) and config.get("rateControl") == "abr" or config.get("rateControl") == "target_mb")
    )
    speed = sample_len / elapsed
    out_fps = float(config.get("maxFps")) if str(config.get("maxFps", "")).isdigit() else float(info.get("fps") or 30.0)
    sample_fps = speed * out_fps
    pass_mult = 1.42 if use_two_pass else 1.0
    est_time_sec = int((dur / max(0.01, speed)) * pass_mult)

    _, audio_kbps, _ = _resolve_audio_plan(info, config, container)
    est_video_bytes = (sample_bytes / sample_len) * dur
    est_audio_bytes = (audio_kbps * 1000 / 8) * dur
    est_size_bytes = int((est_video_bytes + est_audio_bytes) * 1.03)

    log_info(
        f"[probe] preset={preset} sample={sample_len:.0f}s in {elapsed:.1f}s ({speed:.2f}x) -> "
        f"est_time={est_time_sec/60:.1f}m, est_size={est_size_bytes/1_000_000:.0f}MB",
        flush=True,
    )

    reasons: list[str] = []
    adjusted_preset: str | None = None
    drop_two_pass = False
    force_target_max = False
    fast_scale = False

    if config.get("autoFitTimeout", True) and est_time_sec > remaining_budget_sec:
        ratio = est_time_sec / max(60.0, remaining_budget_sec)
        if use_two_pass and (ratio <= 1.38 or ratio >= 1.65):
            drop_two_pass = True
            use_two_pass = False
            pass_mult = 1.0
            est_time_sec = int(est_time_sec / 1.42)
            reasons.append("Switched 2-pass → 1-pass to fit GitHub 6h runner limit")

        if est_time_sec > remaining_budget_sec:
            ratio = est_time_sec / max(60.0, remaining_budget_sec)
            orig_est_min = int(est_time_sec / 60)
            max_res_cfg = str(config.get("maxResolution") or "source")
            will_downscale = max_res_cfg.isdigit() and int(info.get("height") or 0) > int(max_res_cfg)
            fast_scale = will_downscale
            if codec == "libsvtav1":
                steps = 1 if ratio < 1.45 else (2 if ratio < 2.25 else 3)
            else:
                steps = 1 if ratio < 1.32 else (2 if ratio < 2.25 else 3)
            cur_p = _step_preset_faster(codec, preset, steps=steps)

            # Up to 3 quick 5s confirmation samples stepping +1 each time so SVT-AV1 tries 6 -> 7 before jumping to 8
            max_confirm = 3 if codec == "libsvtav1" else 2
            for _ in range(max_confirm):
                conf = _run_sample(cur_p, 5.0, fast_scale)
                if conf is None:
                    break
                c_elapsed, c_bytes = conf
                speed = 5.0 / c_elapsed
                sample_fps = speed * out_fps
                est_time_sec = int((dur / max(0.01, speed)) * pass_mult)
                est_size_bytes = int(((c_bytes / 5.0) * dur + est_audio_bytes) * 1.03)
                log_info(
                    f"[probe] confirm preset={cur_p} scale={'bicubic' if fast_scale else 'native'} sample=5s in {c_elapsed:.1f}s "
                    f"({speed:.2f}x) -> est_time={est_time_sec/60:.1f}m, est_size={est_size_bytes/1_000_000:.0f}MB",
                    flush=True,
                )
                if est_time_sec <= remaining_budget_sec:
                    break
                nxt = _step_preset_faster(codec, cur_p, steps=1)
                if nxt == cur_p:
                    break
                cur_p = nxt

            if cur_p != preset:
                adjusted_preset = cur_p
                scale_note = " + bicubic scale" if fast_scale else ""
                reasons.append(
                    f"Auto-stepped preset {preset} → {cur_p}{scale_note} to fit 6h limit "
                    f"(was ~{orig_est_min}m, now ~{int(est_time_sec/60)}m)"
                )
            elif fast_scale:
                reasons.append(f"Switched scale lanczos → bicubic for speed (est ~{int(est_time_sec/60)}m)")

    if (
        config.get("rateControl") == "crf"
        and est_size_bytes > bunkr_max_bytes
        and config.get("overLimitPolicy", "reencode_1900") == "reencode_1900"
    ):
        force_target_max = True
        if codec in ("libx265", "libx264") and not drop_two_pass and est_time_sec * 1.42 > remaining_budget_sec:
            drop_two_pass = True
        reasons.append(
            f"Sample predicted {est_size_bytes / 1_000_000:.0f} MB (> Bunkr limit); auto-capping to ~1880 MB"
        )

    return {
        "estTimeSec": est_time_sec,
        "estSizeBytes": est_size_bytes,
        "sampleFps": round(sample_fps, 1),
        "sampleSpeed": round(speed, 2),
        "adjustedPreset": adjusted_preset,
        "forceTargetMaxBytes": force_target_max,
        "dropTwoPass": drop_two_pass,
        "fastScale": fast_scale,
        "reason": "; ".join(reasons) if reasons else None,
    }


def _run_ffmpeg_with_progress(
    cmd: list[str],
    total_dur_sec: float,
    progress_cb: EncodeProgressFn | None = None,
    pct_offset: float = 0.0,
    pct_span: float = 100.0,
    label_prefix: str = "",
) -> None:
    full_cmd = [cmd[0], "-y", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", *cmd[1:]]
    proc = subprocess.Popen(
        full_cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
        errors="replace",
    )
    cur_fps = ""
    cur_speed = ""
    cur_out_us = 0
    cur_total_size = 0
    enc_started = time.monotonic()
    is_pass1 = label_prefix.startswith("Pass 1")
    assert proc.stdout is not None
    try:
        for raw in proc.stdout:
            line = raw.strip()
            if "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k == "fps":
                cur_fps = v.strip()
            elif k == "speed":
                cur_speed = v.strip()
            elif k == "total_size" and v.strip().isdigit():
                cur_total_size = int(v.strip())
            elif k in ("out_time_us", "out_time_ms") and v.lstrip("-").isdigit():
                val = int(v)
                if val >= 0:
                    cur_out_us = val
            elif k == "progress" and progress_cb and total_dur_sec > 0:
                done_sec = cur_out_us / 1_000_000.0
                frac = max(0.0, min(1.0, done_sec / total_dur_sec))
                pct = pct_offset + frac * pct_span
                elapsed_s = max(0.1, time.monotonic() - enc_started)
                spd_num = 0.0
                m_spd = re.search(r"([0-9.]+)x", cur_speed)
                if m_spd:
                    spd_num = float(m_spd.group(1))
                # Blend cumulative average speed with instantaneous FFmpeg speed once >=20s elapsed
                # so scene transitions don't cause wild ETA jumps while staying responsive.
                avg_spd = done_sec / elapsed_s if (elapsed_s >= 20.0 and done_sec > 2.0) else 0.0
                if avg_spd > 0.005 and spd_num > 0.005:
                    eff_spd = 0.65 * avg_spd + 0.35 * spd_num
                else:
                    eff_spd = spd_num or avg_spd
                eta_s = int(max(0.0, total_dur_sec - done_sec) / eff_spd) if eff_spd > 0.005 else None
                parts = []
                if label_prefix:
                    parts.append(label_prefix)
                if cur_speed and cur_speed != "N/A":
                    parts.append(cur_speed)
                if cur_fps and cur_fps not in ("0", "0.0", "0.00", "N/A"):
                    parts.append(f"{cur_fps} fps")
                live_stats: dict[str, Any] = {
                    "writtenBytes": 0 if is_pass1 else cur_total_size,
                    "doneSec": done_sec,
                    "totalDurSec": total_dur_sec,
                    "frac": frac,
                    "elapsedSec": int(elapsed_s),
                    "liveBitrateKbps": (
                        int((cur_total_size * 8) / (done_sec * 1000))
                        if (not is_pass1 and done_sec >= 15.0 and cur_total_size > 0)
                        else 0
                    ),
                    "isPass1": is_pass1,
                }
                try:
                    progress_cb(pct, " · ".join(parts), eta_s, live_stats)
                except TypeError:
                    progress_cb(pct, " · ".join(parts), eta_s)
    except BaseException:
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        raise

    stderr_text = proc.stderr.read() if proc.stderr else ""
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"FFmpeg failed (exit {rc}): {stderr_text.strip()[-400:]}")


KNOWN_MEDIA_EXTS = {
    ".mp4", ".m4v", ".mkv", ".webm", ".mov", ".avi", ".wmv", ".flv", ".ts", ".m2ts",
    ".mts", ".mpg", ".mpeg", ".vob", ".ogv", ".3gp", ".divx", ".rmvb", ".asf", ".f4v",
    ".m4a", ".opus", ".ogg", ".flac", ".mp3", ".wav", ".aac", ".wma", ".alac",
    ".zip", ".7z", ".rar", ".tar", ".gz",
}


def strip_known_media_ext(name: str) -> str:
    """Strip extension only when it is a known media/archive suffix so names like 'Pt. 2 v1.5' stay intact."""
    stem, ext = os.path.splitext(name.strip())
    if stem and ext.lower() in KNOWN_MEDIA_EXTS:
        return stem
    return name.strip()


def encode_video(
    input_path: str,
    out_dir: str,
    base_name: str,
    info: dict[str, Any],
    config: dict[str, Any],
    probe_est: dict[str, Any] | None = None,
    bunkr_max_bytes: int = BUNKR_SAFE_MAX_BYTES,
    progress_cb: EncodeProgressFn | None = None,
) -> tuple[str, dict[str, Any], bool]:
    """Encode input_path and return (output_path, output_info, uploaded_original)."""
    os.makedirs(out_dir, exist_ok=True)
    container = resolve_container(config)
    vcodec = config.get("videoCodec", "libx265")
    dur = effective_duration(info, config)
    safe_stem = sanitize_filename(strip_known_media_ext(base_name))
    out_path = os.path.join(out_dir, f"{safe_stem}.{container}")
    if os.path.abspath(out_path) == os.path.abspath(input_path):
        out_path = os.path.join(out_dir, f"{safe_stem}_compressed.{container}")

    est = probe_est or {}
    preset_used = est.get("adjustedPreset") or str(config.get("encoderPreset") or ("6" if vcodec == "libsvtav1" else "medium"))
    force_cap = bool(est.get("forceTargetMaxBytes"))
    drop_2p = bool(est.get("dropTwoPass"))

    br_override: int | None = None
    if force_cap:
        br_override = compute_target_video_kbps(bunkr_max_bytes - 70_000_000, dur, info, config, container)
    elif config.get("rateControl") == "target_mb" and vcodec not in ("none", "copy"):
        target_b = min(int(float(config.get("targetSizeMb") or 450) * 1_000_000), bunkr_max_bytes - 40_000_000)
        br_override = compute_target_video_kbps(target_b, dur, info, config, container)

    use_two_pass = (
        vcodec in ("libx265", "libx264")
        and info.get("hasVideo")
        and not drop_2p
        and (
            force_cap
            or config.get("rateControl") == "target_mb"
            or (config.get("rateControl") == "abr" and bool(config.get("twoPass")))
        )
    )

    trim_args: list[str] = []
    if (config.get("trimStart") or "").strip():
        trim_args.extend(["-ss", str(config["trimStart"]).strip()])
    if (config.get("trimEnd") or "").strip():
        trim_args.extend(["-to", str(config["trimEnd"]).strip()])

    vf, force_cfr = _build_video_filters(info, config, fast_scale=bool(est.get("fastScale")))

    # Audio mapping & args (copies original audio bit-exact by default; auto-converts at matched bitrate if incompatible)
    audio_args: list[str] = []
    audio_enc, audio_br, audio_note = _resolve_audio_plan(info, config, container)
    if audio_enc == "none":
        audio_args.append("-an")
    else:
        audio_args.extend(["-map", "0:a:0?"])
        if audio_enc == "copy":
            audio_args.extend(["-c:a", "copy"])
        elif audio_enc == "flac":
            audio_args.extend(["-c:a", "flac", "-compression_level", "8"])
        elif audio_enc == "libopus":
            audio_args.extend(["-c:a", "libopus", "-b:a", f"{audio_br}k", "-vbr", "on"])
            if container == "mp4":
                audio_args.extend(["-strict", "-2"])
        else:
            audio_args.extend(["-c:a", "aac", "-b:a", f"{audio_br}k"])
        if audio_note:
            log_info(f"[audio] {audio_note}", flush=True)
        if config.get("audioCodec", "copy") != "copy":
            sr = str(config.get("audioSampleRate") or "source")
            if sr in ("48000", "44100") and audio_enc != "copy":
                audio_args.extend(["-ar", sr])
            if config.get("audioNormalize") and audio_enc != "copy":
                audio_args.extend(["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"])

    # Subtitles (safely skip PGS/bitmap subtitles in MP4 to avoid mux crashes)
    sub_args: list[str] = []
    if config.get("keepSubtitles", True) and vcodec != "none" and info.get("subtitleCount", 0) > 0:
        if container == "mkv":
            sub_args.extend(["-map", "0:s?", "-c:s", "copy"])
        elif container == "mp4":
            text_idxs = info.get("textSubtitleIndices") or []
            for ti in text_idxs[:6]:
                sub_args.extend(["-map", f"0:s:{ti}?"])
            if text_idxs:
                sub_args.extend(["-c:s", "mov_text"])
        elif container == "webm":
            sub_args.append("-sn")
    else:
        sub_args.append("-sn")

    meta_args: list[str] = [
        "-map_metadata", "0" if config.get("keepMetadata", True) else "-1",
        "-map_chapters", "0" if config.get("keepChapters", True) else "-1",
    ]
    mux_args: list[str] = []
    if container in ("mp4", "m4a") and config.get("faststart", True):
        mux_args.extend(["-movflags", "+faststart"])

    if use_two_pass:
        pass_log = os.path.join(out_dir, "_ffmpeg2pass")
        cmd1 = ["ffmpeg", *trim_args, "-i", input_path, "-map", "0:v:0", "-an", "-sn"]
        if vf:
            cmd1.extend(["-vf", ",".join(vf)])
        if force_cfr:
            cmd1.extend(["-fps_mode", "cfr"])
        cmd1.extend(_video_codec_args(config, container, preset_override=preset_used, pass_num=1, pass_log=pass_log, bitrate_override_kbps=br_override))
        cmd1.extend(["-f", "null", os.devnull])
        _run_ffmpeg_with_progress(cmd1, dur, progress_cb=progress_cb, pct_offset=0.0, pct_span=32.0, label_prefix="Pass 1/2")

        cmd2 = ["ffmpeg", *trim_args, "-i", input_path, "-map", "0:v:0"]
        if vf:
            cmd2.extend(["-vf", ",".join(vf)])
        if force_cfr:
            cmd2.extend(["-fps_mode", "cfr"])
        cmd2.extend(_video_codec_args(config, container, preset_override=preset_used, pass_num=2, pass_log=pass_log, bitrate_override_kbps=br_override))
        cmd2.extend([*audio_args, *sub_args, *meta_args, *mux_args, out_path])
        _run_ffmpeg_with_progress(cmd2, dur, progress_cb=progress_cb, pct_offset=32.0, pct_span=68.0, label_prefix="Pass 2/2")

        for f in os.listdir(out_dir):
            if f.startswith("_ffmpeg2pass"):
                try:
                    os.remove(os.path.join(out_dir, f))
                except OSError:
                    pass
    else:
        cmd = ["ffmpeg", *trim_args, "-i", input_path]
        if vcodec == "none":
            cmd.append("-vn")
        elif info.get("hasVideo"):
            cmd.extend(["-map", "0:v:0"])
            if vf and vcodec != "copy":
                cmd.extend(["-vf", ",".join(vf)])
            if force_cfr and vcodec != "copy":
                cmd.extend(["-fps_mode", "cfr"])
            cmd.extend(_video_codec_args(config, container, preset_override=preset_used, bitrate_override_kbps=br_override))
        cmd.extend([*audio_args, *sub_args, *meta_args, *mux_args, out_path])
        _run_ffmpeg_with_progress(cmd, dur, progress_cb=progress_cb, pct_offset=0.0, pct_span=100.0)

    in_size = os.path.getsize(input_path)
    out_size = os.path.getsize(out_path)
    trimmed = bool((config.get("trimStart") or "").strip() or (config.get("trimEnd") or "").strip())

    # Never-inflate guard: if re-encoding didn't shrink a file that already fits Bunkr, keep original!
    if (
        config.get("neverInflate", True)
        and vcodec not in ("none", "copy")
        and not trimmed
        and in_size <= bunkr_max_bytes
        and out_size >= int(in_size * 0.96)
    ):
        log_info(f"[encode] output ({out_size}) >= 96% of source ({in_size}); keeping untouched original!", flush=True)
        os.remove(out_path)
        orig_ext = os.path.splitext(input_path)[1].lower() or f".{container}"
        kept = os.path.join(out_dir, f"{safe_stem}{orig_ext}")
        shutil.copy2(input_path, kept)
        out_info = {
            **info,
            "encoderPresetUsed": preset_used,
            "autoAdjustedReason": "Uploaded original (already optimal — re-encode did not save ≥4%)",
            "uploadedOriginal": True,
        }
        return kept, out_info, True

    out_info = probe_media(out_path)
    out_info["encoderPresetUsed"] = preset_used
    notes = [x for x in (est.get("reason"), audio_note) if x]
    if notes:
        out_info["autoAdjustedReason"] = "; ".join(notes)
    out_info["uploadedOriginal"] = False
    return out_path, out_info, False


def enforce_size_limit(
    output_path: str,
    input_path: str | None,
    info: dict[str, Any],
    config: dict[str, Any],
    out_dir: str,
    base_name: str,
    bunkr_max_bytes: int = BUNKR_SAFE_MAX_BYTES,
    already_capped: bool = False,
    progress_cb: EncodeProgressFn | None = None,
    delete_source: bool = True,
) -> list[str]:
    """Ensure every output file fits under Bunkr's safe max size limit."""
    size = os.path.getsize(output_path)
    if size <= bunkr_max_bytes:
        return [output_path]

    policy = config.get("overLimitPolicy", "reencode_1900")
    log_info(f"[size-guard] output is {size / 1_000_000:.1f} MB > {bunkr_max_bytes / 1_000_000:.0f} MB; policy={policy}", flush=True)

    if policy == "reencode_1900" and not already_capped and input_path and os.path.isfile(input_path):
        try:
            os.remove(output_path)
        except OSError:
            pass
        re_cfg = {**config, "rateControl": "target_mb", "targetSizeMb": int((bunkr_max_bytes - 90_000_000) / 1_000_000)}
        new_path, _, _ = encode_video(
            input_path, out_dir, base_name, info, re_cfg,
            probe_est=None, bunkr_max_bytes=bunkr_max_bytes, progress_cb=progress_cb
        )
        if os.path.getsize(new_path) <= bunkr_max_bytes:
            return [new_path]
        output_path = new_path
        size = os.path.getsize(output_path)
        policy = "split_video"

    stem, ext = os.path.splitext(os.path.basename(output_path))
    part_mib = max(250, min(1840, int((bunkr_max_bytes - 60_000_000) / (1024 * 1024))))

    def _make_split_zip(subdir: str) -> list[str]:
        split_dir = os.path.join(out_dir, subdir)
        os.makedirs(split_dir, exist_ok=True)
        zip_target = os.path.join(split_dir, f"{stem}.zip")
        mask_path(output_path)
        mask_path(zip_target)
        try:
            subprocess.run(
                ["zip", "-0", "-q", "-j", "-s", f"{part_mib}m", zip_target, output_path],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                check=True,
            )
        except Exception as z_exc:
            shutil.rmtree(split_dir, ignore_errors=True)
            os.makedirs(split_dir, exist_ok=True)
            z_info = z_exc.__class__.__name__ if is_public_repo() else str(z_exc)
            log_info(f"[size-guard] zip split failed ({z_info}); falling back to 7z stored split zip", flush=True)
            subprocess.run(
                ["7z", "a", "-tzip", "-mx=0", f"-v{part_mib}m", zip_target, output_path],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                check=True,
            )
        if delete_source:
            os.remove(output_path)
        return sorted(
            os.path.join(split_dir, f)
            for f in os.listdir(split_dir)
            if os.path.isfile(os.path.join(split_dir, f)) and os.path.getsize(os.path.join(split_dir, f)) > 0
        )

    if policy == "split_zip":
        return _make_split_zip("_zip_parts")

    # Lossless keyframe video split into playable parts (_part01.mp4, _part02.mp4, ...)
    out_meta = probe_media(output_path)
    dur = max(10.0, float(out_meta.get("durationSec") or info.get("durationSec") or 60.0))
    target_part = bunkr_max_bytes - 140_000_000  # ~1810 MB target per segment for VBR headroom
    num_parts = max(2, math.ceil(size / target_part))
    for attempt in range(3):
        seg_sec = max(10, int(dur / num_parts))
        part_dir = os.path.join(out_dir, f"_parts_{attempt}")
        os.makedirs(part_dir, exist_ok=True)
        pattern = os.path.join(part_dir, f"{stem}_part%02d{ext}")
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", output_path,
            "-c", "copy", "-map", "0",
            "-f", "segment",
            "-segment_time", str(seg_sec),
            "-segment_start_number", "1",
            "-reset_timestamps", "1",
            pattern,
        ]
        subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            errors="replace",
            check=True,
        )
        parts = sorted(os.path.join(part_dir, f) for f in os.listdir(part_dir) if os.path.isfile(os.path.join(part_dir, f)))
        if parts and all(os.path.getsize(p) <= bunkr_max_bytes for p in parts):
            if delete_source:
                os.remove(output_path)
            return parts
        shutil.rmtree(part_dir, ignore_errors=True)
        num_parts += 1

    # Last resort: stored zip split (guaranteed exact byte bound)
    return _make_split_zip("_zip_fallback")
