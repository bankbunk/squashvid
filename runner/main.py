"""Main orchestrator for Squash GitHub Actions workflows (compress & inspect)."""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.parse
from typing import Any

import requests

# Ensure sibling imports work regardless of CWD
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from bunkr import BUNKR_SAFE_MAX_BYTES, BunkrClient, _split_ext_compound, sanitize_filename
from crypto_util import is_public_repo, log_info, mask_path, mask_url, mask_value
from disk import ensure_space
from downloader import (
    DEFAULT_UA,
    _run_aria2_http,
    detect_source_type,
    download_source,
    inspect_source,
    is_archive_file,
    is_video_file,
    probe_remote_size,
    resolve_bunkr_file,
    resolve_torrent_metadata,
    set_extra_gofile_tokens,
    unpack_downloaded_files,
)
from encoder import encode_video, enforce_size_limit, estimate_via_sample, probe_media
from preview import generate_video_collage
from telegram_io import check_telegram_upload_ready, get_telegram_env, upload_telegram_output
from webhook import JobCancelledError, SkipEncodeRequestedError, WebhookClient

MAX_JOB_BUDGET_SEC = 300 * 60  # Leave ~45m cushion inside 345m timeout (60m inside GitHub 6h hard limit)


def _apply_live_custom_name(
    current_up_name: str,
    live_name: str,
    idx: int,
    total_items: int,
    p_idx: int,
    part_total: int,
) -> str:
    """Apply a mid-run user rename while preserving the real container/archive extension and part numbering."""
    clean = live_name.strip()
    if not clean:
        return current_up_name
    _, cur_ext = _split_ext_compound(current_up_name)  # e.g. '.mp4', '.mkv', '.zip', '.z01', '.zip.001'
    cur_ext_low = cur_ext.lower()
    stem = clean
    # Strip trailing extension from user input when it matches the output ext or is a known media/archive ext
    user_stem, user_ext = os.path.splitext(stem)
    user_ext_low = user_ext.lower()
    known_strip_exts = {
        ".mp4", ".mkv", ".webm", ".mov", ".avi", ".m4v", ".ts", ".m2ts", ".mpg", ".mpeg", ".vob",
        ".zip", ".7z", ".rar", ".m4a", ".opus", ".flac", ".mp3",
    }
    if user_stem and cur_ext and (user_ext_low == cur_ext_low or user_ext_low in known_strip_exts):
        stem = user_stem.rstrip(" .")
    if total_items > 1:
        stem = f"{stem}_{idx:02d}"
    is_split_zip_ext = bool(re.fullmatch(r"\.(?:z\d{2,}|(?:zip|7z|rar|tar)\.\d{3}|\d{3})", cur_ext_low)) or (
        cur_ext_low == ".zip" and part_total > 1
    )
    if part_total > 1 and not is_split_zip_ext:
        stem = f"{stem}_part{p_idx:02d}"
    return sanitize_filename(f"{stem}{cur_ext}" if cur_ext else stem)


def _lookup_custom_file_name(file_names: dict[str, str], orig_name: str) -> str | None:
    """Match a downloaded file basename against user-supplied per-file rename mapping."""
    if not file_names:
        return None
    san = sanitize_filename(orig_name)
    stem = os.path.splitext(orig_name)[0]
    san_stem = os.path.splitext(san)[0]
    candidates = [orig_name, san, orig_name.lower(), san.lower(), stem.lower(), san_stem.lower()]
    norm_map: dict[str, str] = {}
    for k, v in file_names.items():
        val = str(v or "").strip()
        if not val:
            continue
        ks = str(k or "").strip()
        if not ks:
            continue
        norm_map[ks] = val
        norm_map[ks.lower()] = val
        sks = sanitize_filename(ks)
        norm_map.setdefault(sks, val)
        norm_map.setdefault(sks.lower(), val)
        kb = os.path.basename(ks.replace("\\", "/"))
        if kb:
            norm_map.setdefault(kb, val)
            norm_map.setdefault(kb.lower(), val)
            skb = sanitize_filename(kb)
            norm_map.setdefault(skb, val)
            norm_map.setdefault(skb.lower(), val)
    for c in candidates:
        if c in norm_map:
            return norm_map[c]
    return None


def _bundle_files_zip(
    files_to_pack: list[str],
    out_dir: str,
    bundle_name: str,
    raw_root: str | None = None,
    max_part_bytes: int = BUNKR_SAFE_MAX_BYTES,
) -> list[str]:
    """Pack selected files (preserving relative folder tree) into stored .zip / split .zip parts."""
    os.makedirs(out_dir, exist_ok=True)
    safe_stem = sanitize_filename(bundle_name)
    if safe_stem.lower().endswith(".zip"):
        safe_stem = safe_stem[:-4]
    safe_stem = safe_stem[:110].strip(" ._-") or "files"
    zip_dir = os.path.join(out_dir, "_bundle_zip")
    shutil.rmtree(zip_dir, ignore_errors=True)
    os.makedirs(zip_dir, exist_ok=True)
    zip_target = os.path.join(zip_dir, f"{safe_stem}.zip")
    valid_files = [p for p in files_to_pack if os.path.isfile(p) and os.path.getsize(p) > 0]
    if not valid_files:
        return []
    total_sz = sum(os.path.getsize(p) for p in valid_files)
    part_mib = max(250, min(1840, int((max_part_bytes - 60_000_000) / (1024 * 1024))))
    needs_split = total_sz > (max_part_bytes - 40_000_000)

    rel_cwd = raw_root if (raw_root and os.path.isdir(raw_root)) else None
    rels: list[str] | None = None
    if rel_cwd:
        tmp_rels: list[str] = []
        ok_rel = True
        for p in valid_files:
            try:
                rp = os.path.relpath(p, rel_cwd)
                if rp.startswith(".."):
                    ok_rel = False
                    break
                tmp_rels.append(rp)
            except ValueError:
                ok_rel = False
                break
        if ok_rel and tmp_rels:
            rels = tmp_rels

    zip_cmd = ["zip", "-0", "-q"]
    if needs_split:
        zip_cmd.extend(["-s", f"{part_mib}m"])
    try:
        if rel_cwd and rels:
            subprocess.run(
                [*zip_cmd, zip_target, *rels],
                cwd=rel_cwd,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                check=True,
            )
        else:
            subprocess.run(
                [*zip_cmd, "-j", zip_target, *valid_files],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                check=True,
            )
    except Exception as z_exc:
        shutil.rmtree(zip_dir, ignore_errors=True)
        os.makedirs(zip_dir, exist_ok=True)
        z_info = z_exc.__class__.__name__ if is_public_repo() else str(z_exc)
        log_info(f"[zip] zip pack failed ({z_info}); falling back to 7z stored split zip")
        sz_cmd = ["7z", "a", "-tzip", "-mx=0"]
        if needs_split:
            sz_cmd.append(f"-v{part_mib}m")
        if rel_cwd and rels:
            subprocess.run(
                [*sz_cmd, zip_target, *rels],
                cwd=rel_cwd,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                check=True,
            )
        else:
            subprocess.run(
                [*sz_cmd, zip_target, *valid_files],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
                check=True,
            )

    return sorted(
        os.path.join(zip_dir, f)
        for f in os.listdir(zip_dir)
        if os.path.isfile(os.path.join(zip_dir, f)) and os.path.getsize(os.path.join(zip_dir, f)) > 0
    )


def _build_disambiguated_names(paths: list[str], raw_root: str | None) -> dict[str, str]:
    """Prefix duplicate basenames across folders (e.g. DISC1/VTS_01_1.VOB vs DISC2/VTS_01_1.VOB)."""
    by_base: dict[str, list[str]] = {}
    for p in paths:
        b = os.path.basename(p).lower()
        by_base.setdefault(b, []).append(p)
    out: dict[str, str] = {}
    for _base, group in by_base.items():
        if len(group) < 2:
            continue
        seg_lists: list[tuple[str, list[str]]] = []
        for p in group:
            try:
                rel = os.path.relpath(p, raw_root) if (raw_root and os.path.isdir(raw_root)) else p
            except ValueError:
                rel = p
            parts = [seg for seg in rel.replace("\\", "/").split("/") if seg and seg != "."]
            seg_lists.append((p, parts[:-1]))
        # Strip folder segments shared identically by every colliding file (e.g. root name & VIDEO_TS)
        common_counts: dict[str, int] = {}
        for _, dirs in seg_lists:
            for d in set(dirs):
                common_counts[d] = common_counts.get(d, 0) + 1
        shared = {d for d, cnt in common_counts.items() if cnt == len(seg_lists)}
        for idx, (p, dirs) in enumerate(seg_lists, start=1):
            uniq = [d for d in dirs if d not in shared]
            prefix = " - ".join(uniq[-2:]) if uniq else (dirs[-1] if dirs else f"part{idx}")
            out[os.path.abspath(p)] = sanitize_filename(f"{prefix} - {os.path.basename(p)}")
    return out


def _resolve_fallback_github_target(preferred_repo: str | None = None) -> tuple[str, str] | None:
    """Resolve a PRIVATE GitHub repo + token safe for temporary fallback Release storage."""
    media_repo = (os.environ.get("MEDIA_GITHUB_REPO") or "").strip()
    media_token = (os.environ.get("MEDIA_GITHUB_TOKEN") or "").strip()
    main_repo = (os.environ.get("GITHUB_REPOSITORY") or "").strip()
    main_token = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
    want = (preferred_repo or "").strip()

    if want:
        if media_repo and want.lower() == media_repo.lower() and media_token:
            return media_repo, media_token
        if main_repo and want.lower() == main_repo.lower() and main_token and not is_public_repo():
            return main_repo, main_token
        if media_token:
            return want, media_token
        if main_token and not is_public_repo():
            return want, main_token
        return None

    # Prefer dedicated private media cache repo (works even when the runner repo is public 4-core!)
    if media_repo and media_token:
        return media_repo, media_token
    if main_repo and main_token and not is_public_repo():
        return main_repo, main_token
    return None


def _gh_release_headers(token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    h = {
        "Authorization": f"Bearer {token.strip()}",
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "squash-runner/1.0",
    }
    if extra:
        h.update(extra)
    return h


def _sanitize_release_asset_name(display_name: str, prefix: str = "") -> str:
    base = os.path.basename(display_name or "video.mp4").strip()
    stem, ext = os.path.splitext(base)
    safe_stem = re.sub(r"[^A-Za-z0-9._-]+", "_", stem).strip("._-") or "video"
    safe_ext = re.sub(r"[^A-Za-z0-9.]+", "", ext)[:12] or ".mp4"
    pref = re.sub(r"[^A-Za-z0-9_-]+", "", prefix)
    head = f"{pref}_" if pref else ""
    max_stem = max(12, 110 - len(head) - len(safe_ext))
    return f"{head}{safe_stem[:max_stem]}{safe_ext}"


def _ensure_github_release(
    repo: str,
    token: str,
    tag: str,
    title: str,
    job_id: str,
) -> tuple[int, str]:
    """Get or create a GitHub Release by tag via REST API; returns (release_id, upload_url_base)."""
    base = f"https://api.github.com/repos/{repo}"
    hdrs = _gh_release_headers(token)

    def _extract(data: dict[str, Any]) -> tuple[int, str]:
        rid = int(data["id"])
        raw_up = str(data.get("upload_url") or "")
        up_base = raw_up.split("{", 1)[0] or f"https://uploads.github.com/repos/{repo}/releases/{rid}/assets"
        return rid, up_base

    last_err = ""
    for attempt in range(1, 5):
        try:
            r_get = requests.get(f"{base}/releases/tags/{urllib.parse.quote(tag, safe='')}", headers=hdrs, timeout=20)
            if r_get.status_code == 200:
                return _extract(r_get.json())
            if r_get.status_code != 404:
                last_err = f"GET tag HTTP {r_get.status_code}"
                if r_get.status_code >= 500 or r_get.status_code in (408, 429):
                    time.sleep(min(6.0, 1.2 * attempt))
                    continue

            r_post = requests.post(
                f"{base}/releases",
                headers=hdrs,
                json={
                    "tag_name": tag,
                    "name": f"Fallback: {title[:90]}",
                    "body": (
                        f"Temporary private fallback for job {job_id} while Bunkr was unavailable. "
                        "Auto-transfers to Bunkr and deletes itself once Bunkr recovers."
                    ),
                    "draft": False,
                    "prerelease": False,
                },
                timeout=25,
            )
            if r_post.status_code in (200, 201):
                return _extract(r_post.json())
            if r_post.status_code == 422:
                # Already exists race — re-fetch by tag
                r_again = requests.get(
                    f"{base}/releases/tags/{urllib.parse.quote(tag, safe='')}",
                    headers=hdrs,
                    timeout=20,
                )
                if r_again.status_code == 200:
                    return _extract(r_again.json())
            last_err = f"POST release HTTP {r_post.status_code}: {r_post.text[:180]}"
        except requests.RequestException as exc:
            last_err = str(exc)
        time.sleep(min(8.0, 1.5 * attempt))
    raise RuntimeError(f"Failed to prepare private GitHub Release ({last_err})")


def _upload_to_github_release(
    file_paths: list[str],
    job_id: str,
    title: str,
    *,
    display_names: list[str] | None = None,
    idx_prefix: str = "",
) -> tuple[str, str, int, list[dict[str, Any]]]:
    """Private-repo fallback: stream finished file(s) to a temporary private GitHub Release."""
    target = _resolve_fallback_github_target()
    if not target:
        raise RuntimeError("No private GitHub fallback repository is configured.")
    repo, gh_token = target
    mask_value(gh_token)
    mask_value(repo)

    tag = f"fallback-{job_id}"
    release_id, upload_base = _ensure_github_release(repo, gh_token, tag, title, job_id)
    uploaded: list[dict[str, Any]] = []

    for i, p in enumerate(file_paths):
        f_size = os.path.getsize(p)
        if f_size > 2_000_000_000:
            raise RuntimeError(f"Fallback file exceeds GitHub Release 2 GB asset limit ({f_size} bytes).")
        disp_name = (
            display_names[i]
            if (display_names and i < len(display_names) and display_names[i])
            else os.path.basename(p)
        )
        base_asset = _sanitize_release_asset_name(disp_name, prefix=idx_prefix or f"f{i + 1}")
        last_err = ""
        asset_data: dict[str, Any] | None = None
        for attempt in range(1, 5):
            cand_name = (
                base_asset
                if attempt == 1
                else f"{os.path.splitext(base_asset)[0]}_r{attempt}{os.path.splitext(base_asset)[1]}"
            )
            up_url = f"{upload_base}?name={urllib.parse.quote(cand_name, safe='')}"
            try:
                with open(p, "rb") as fh:
                    resp = requests.post(
                        up_url,
                        headers=_gh_release_headers(
                            gh_token,
                            {
                                "Content-Type": "application/octet-stream",
                                "Content-Length": str(f_size),
                            },
                        ),
                        data=fh,
                        timeout=(30, 900),
                    )
                if resp.status_code in (200, 201):
                    asset_data = resp.json()
                    break
                last_err = f"HTTP {resp.status_code}: {resp.text[:200]}"
                if resp.status_code in (422, 408, 429) or resp.status_code >= 500:
                    time.sleep(min(8.0, 1.5 * attempt))
                    continue
                break
            except requests.RequestException as exc:
                last_err = str(exc)
                time.sleep(min(8.0, 1.5 * attempt))
        if not asset_data or not asset_data.get("id"):
            raise RuntimeError(f"Private GitHub Release asset upload failed ({last_err})")
        dl_url = str(asset_data.get("browser_download_url") or f"https://github.com/{repo}/releases/download/{tag}/{asset_data.get('name') or base_asset}")
        uploaded.append({
            "url": dl_url,
            "name": disp_name,
            "asset_id": int(asset_data["id"]),
            "asset_name": str(asset_data.get("name") or base_asset),
            "size": f_size,
        })
    return tag, repo, release_id, uploaded


def _download_github_release_asset(
    repo: str,
    token: str,
    asset_id: int,
    dest_path: str,
    progress_cb: Any = None,
    cancel_check: Any = None,
) -> int:
    """Download a private GitHub Release asset safely via API redirect without leaking auth headers."""
    api_url = f"https://api.github.com/repos/{repo}/releases/assets/{int(asset_id)}"
    last_err = ""
    for attempt in range(1, 5):
        if cancel_check:
            cancel_check()
        try:
            r_meta = requests.get(
                api_url,
                headers=_gh_release_headers(token, {"Accept": "application/octet-stream"}),
                allow_redirects=False,
                timeout=30,
            )
            if r_meta.status_code in (301, 302, 303, 307, 308) and r_meta.headers.get("Location"):
                signed_url = r_meta.headers["Location"]
                dl_resp = requests.get(signed_url, stream=True, timeout=(30, 120))
            elif r_meta.status_code == 200:
                dl_resp = r_meta
            else:
                last_err = f"Asset API HTTP {r_meta.status_code}"
                if r_meta.status_code == 404:
                    raise RuntimeError(f"GitHub Release asset {asset_id} not found (already deleted?)")
                time.sleep(min(8.0, 1.5 * attempt))
                continue

            with dl_resp:
                if dl_resp.status_code != 200:
                    last_err = f"Asset stream HTTP {dl_resp.status_code}"
                    time.sleep(min(8.0, 1.5 * attempt))
                    continue
                total = int(dl_resp.headers.get("Content-Length") or 0)
                written = 0
                t0 = time.monotonic()
                last_cb = 0.0
                with open(dest_path, "wb") as out_f:
                    for chunk in dl_resp.iter_content(chunk_size=256 * 1024):
                        if not chunk:
                            continue
                        if cancel_check:
                            cancel_check()
                        out_f.write(chunk)
                        written += len(chunk)
                        now = time.monotonic()
                        if progress_cb and (now - last_cb >= 1.5 or (total > 0 and written >= total)):
                            last_cb = now
                            mbps = (written / max(0.2, now - t0)) / 1_000_000
                            progress_cb(written, total, mbps)
                if total > 0 and written < total:
                    last_err = f"Incomplete download ({written}/{total} bytes)"
                    time.sleep(min(8.0, 1.5 * attempt))
                    continue
                return written
        except JobCancelledError:
            raise
        except requests.RequestException as exc:
            last_err = str(exc)
            time.sleep(min(8.0, 1.5 * attempt))
    raise RuntimeError(f"Failed downloading fallback asset {asset_id}: {last_err}")


def _delete_github_release_asset(repo: str, token: str, asset_id: int) -> bool:
    url = f"https://api.github.com/repos/{repo}/releases/assets/{int(asset_id)}"
    hdrs = _gh_release_headers(token)
    for attempt in range(1, 4):
        try:
            r = requests.delete(url, headers=hdrs, timeout=20)
            if r.status_code in (204, 404, 200):
                return True
        except requests.RequestException:
            pass
        time.sleep(1.0 * attempt)
    return False


def _delete_github_release_and_tag(
    repo: str,
    token: str,
    tag: str,
    release_id: int | None = None,
) -> bool:
    """Remove the temporary fallback Release AND its Git tag ref from GitHub."""
    base = f"https://api.github.com/repos/{repo}"
    hdrs = _gh_release_headers(token)
    rid = release_id
    if not rid:
        try:
            r_get = requests.get(f"{base}/releases/tags/{urllib.parse.quote(tag, safe='')}", headers=hdrs, timeout=20)
            if r_get.status_code == 200:
                rid = int(r_get.json().get("id") or 0) or None
        except requests.RequestException:
            rid = None

    rel_ok = rid is None
    if rid:
        for attempt in range(1, 4):
            try:
                r_del = requests.delete(f"{base}/releases/{rid}", headers=hdrs, timeout=20)
                if r_del.status_code in (204, 404, 200):
                    rel_ok = True
                    break
            except requests.RequestException:
                pass
            time.sleep(1.2 * attempt)

    tag_ok = False
    for attempt in range(1, 4):
        try:
            r_ref = requests.delete(
                f"{base}/git/refs/tags/{urllib.parse.quote(tag, safe='')}",
                headers=hdrs,
                timeout=20,
            )
            if r_ref.status_code in (204, 404, 422, 200):
                tag_ok = True
                break
        except requests.RequestException:
            pass
        time.sleep(1.2 * attempt)
    return rel_ok and tag_ok


def run_inspect(job_id: str, client: WebhookClient) -> int:
    work_dir = tempfile.mkdtemp(prefix=f"squash_insp_{job_id}_")
    try:
        payload = client.fetch_job_payload(kind="inspect")
        url = (payload.get("source_url") or "").strip()
        cookies_text = payload.get("cookies")
        mask_url(url)
        mask_value(cookies_text)

        result = inspect_source(
            url=url,
            source_type=payload.get("source_type") or "auto",
            work_dir=work_dir,
            config=payload.get("config") or {},
            cookies_text=cookies_text,
        )
        mask_value(result.get("title"))
        for f in (result.get("files") or [])[:250]:
            if isinstance(f, dict):
                mask_path(f.get("path") or f.get("name") or f.get("title"))
        client.complete_inspection({"status": "ready", **result})
        print(f"[inspect] completed: {len(result.get('files') or [])} item(s)", flush=True)
        return 0
    except Exception as exc:
        err = str(exc)[:600]
        try:
            from torrent_io import scrub_tracker_secrets

            err = scrub_tracker_secrets(err)
        except Exception:
            pass
        if is_public_repo():
            print(f"[inspect] failed ({exc.__class__.__name__}); details sent to dashboard.", flush=True)
        else:
            print(f"[inspect] failed: {err}", flush=True)
        client.complete_inspection({"status": "failed", "error_message": err})
        return 1
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def run_relay_to_telegram(
    job_id: str,
    payload: dict[str, Any],
    client: WebhookClient,
    work_dir: str,
    started_at: float,
) -> int:
    """Fast no-encode relay: download already-completed Bunkr/Release file(s) and send to Telegram."""
    parent_job_id = str(payload.get("parent_job_id") or "").strip()
    title = str(payload.get("title") or "Video")
    album_name = payload.get("album_name")
    album_url = payload.get("album_url")
    has_parent_preview = bool(payload.get("has_parent_preview", False))
    raw_recs = payload.get("telegram_recipients")
    recipients = (
        [str(r).strip() for r in raw_recs if str(r).strip().isdigit()]
        if isinstance(raw_recs, list)
        else []
    )
    files = payload.get("files") if isinstance(payload.get("files"), list) else []

    get_telegram_env()
    mask_value(title)
    mask_value(album_name)
    mask_url(album_url)
    for rc in recipients:
        mask_value(rc)

    if not files:
        raise RuntimeError("No downloadable files found to send to Telegram.")
    check_telegram_upload_ready(None, recipients)

    # If any relayed file is a non-video archive (.zip/.z01), reuse the parent job's saved 12-frame preview!
    parent_sheet_jpg: str | None = None
    has_non_video = any(not is_video_file(str(f.get("file_name") or "")) for f in files if isinstance(f, dict))
    if has_parent_preview and has_non_video and parent_job_id:
        prev_data = client.fetch_job_preview(parent_job_id)
        if prev_data:
            raw_bytes, prev_mime = prev_data
            ext = ".jpg" if "jpeg" in prev_mime or "jpg" in prev_mime else ".webp"
            src_prev = os.path.join(work_dir, f"parent_prev{ext}")
            with open(src_prev, "wb") as fh:
                fh.write(raw_bytes)
            if ext == ".jpg":
                parent_sheet_jpg = src_prev
            else:
                jpg_out = os.path.join(work_dir, "parent_prev.jpg")
                res = subprocess.run(
                    ["ffmpeg", "-y", "-loglevel", "error", "-i", src_prev, "-q:v", "3", jpg_out],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.PIPE,
                    check=False,
                )
                if res.returncode == 0 and os.path.isfile(jpg_out) and os.path.getsize(jpg_out) > 2000:
                    parent_sheet_jpg = jpg_out

    disk_cleaned = False
    total_files = len(files)
    delivered_msgs: list[dict[str, Any]] = []
    delivered_recs_set: set[str] = set()
    sent_non_video_sheet = False

    def _on_cleanup(msg: str) -> None:
        client.progress("cleanup", msg, 5.0, force=True)

    for idx, f_item in enumerate(files, start=1):
        if not isinstance(f_item, dict):
            continue
        client.check_cancelled()
        f_url = str(f_item.get("url") or "").strip()
        f_name = sanitize_filename(str(f_item.get("file_name") or f"file_{idx}"))
        f_idx = int(f_item.get("file_index") if f_item.get("file_index") is not None else (idx - 1))
        f_album_url = str(f_item.get("album_url") or album_url or "").strip() or None
        f_in_bytes = f_item.get("input_size_bytes")
        f_out_bytes = f_item.get("output_size_bytes")
        f_dur = float(f_item.get("duration_sec") or 0.0)
        p_idx = int(f_item.get("part_index") or 1)
        p_tot = int(f_item.get("part_total") or 1)
        mask_url(f_url)
        mask_value(f_name)

        if not f_url.startswith(("http://", "https://")):
            raise RuntimeError(f"File #{idx} has no downloadable HTTP URL.")

        item_base = ((idx - 1) / max(1, total_files)) * 100.0
        item_span = 100.0 / max(1, total_files)
        dl_dir = os.path.join(work_dir, f"relay_{idx}")
        os.makedirs(dl_dir, exist_ok=True)

        if isinstance(f_out_bytes, (int, float)) and f_out_bytes > 0 and not disk_cleaned:
            disk_cleaned, _ = ensure_space(
                int(f_out_bytes), work_dir=work_dir, audio_only=True, already_cleaned=disk_cleaned, on_cleanup_start=_on_cleanup
            )

        client.progress(
            "downloading",
            f"Fetching from Bunkr ({idx}/{total_files})..." if total_files > 1 else "Fetching from Bunkr...",
            item_base + 2.0,
            current_file_index=idx,
            total_files_count=total_files,
            force=True,
        )

        stype = detect_source_type(f_url)
        dl_headers = {"User-Agent": DEFAULT_UA}
        is_bunkr_link = stype == "bunkr"
        if is_bunkr_link:
            signed_url, bk_ref, resolved_name = resolve_bunkr_file(f_url)
            dl_headers["Referer"] = bk_ref
            target_url = signed_url
            out_nm = f_name or resolved_name
        else:
            target_url = f_url
            out_nm = f_name
            gh_tok = (os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
            if gh_tok and "github.com/" in f_url.lower():
                dl_headers["Authorization"] = f"Bearer {gh_tok}"

        def _dl_cb(pct: float, spd: str | None, eta: int | None, _lbl: str | None, _b: float = item_base, _s: float = item_span) -> None:
            client.progress(
                "downloading",
                f"Fetching {idx}/{total_files} ({pct:.0f}%)" if total_files > 1 else f"Fetching from Bunkr ({pct:.0f}%)",
                _b + (pct / 100.0) * (_s * 0.45),
                speed_text=spd,
                eta_sec=eta,
                current_file_index=idx,
                total_files_count=total_files,
            )

        dl_files = _run_aria2_http(target_url, dl_dir, dl_headers, out_name=out_nm, progress_cb=_dl_cb)
        if not dl_files or not os.path.isfile(dl_files[0]):
            raise RuntimeError(f"Failed to download file #{idx} from source URL.")
        local_path = dl_files[0]

        width = 0
        height = 0
        sheet_path: str | None = None
        is_vid = is_video_file(local_path)
        if is_vid:
            try:
                info = probe_media(local_path)
                f_dur = float(info.get("durationSec") or f_dur or 0.0)
                width = int(info.get("width") or 0)
                height = int(info.get("height") or 0)
            except Exception:
                pass
            try:
                sheet_dest = os.path.join(dl_dir, "tg_sheet.jpg")
                collage = generate_video_collage(local_path, duration_sec=f_dur, work_dir=dl_dir, tg_out_path=sheet_dest)
                if collage and collage.get("tg_jpeg_path"):
                    sheet_path = str(collage["tg_jpeg_path"])
            except Exception as p_exc:
                log_info(f"[relay] contact sheet skipped ({p_exc})")
        elif parent_sheet_jpg and not sent_non_video_sheet and (p_idx == 1 or idx == 1):
            sheet_path = parent_sheet_jpg
            sent_non_video_sheet = True

        def _tg_cb(done_b: int, tot_b: int, mbps: float, _b: float = item_base, _s: float = item_span) -> None:
            frac = done_b / max(1, tot_b)
            eta_s = int((tot_b - done_b) / max(1.0, mbps * 1_000_000)) if mbps > 0.05 else None
            client.progress(
                "uploading",
                f"Sending to Telegram {idx}/{total_files} ({frac * 100:.0f}%)" if total_files > 1 else f"Sending to Telegram ({frac * 100:.0f}%)",
                _b + _s * (0.45 + frac * 0.55),
                speed_text=f"{mbps:.1f} MB/s" if mbps > 0 else None,
                eta_sec=eta_s,
                current_file_index=idx,
                total_files_count=total_files,
            )

        client.progress(
            "uploading",
            f"Sending file {idx}/{total_files} to Telegram..." if total_files > 1 else "Sending to Telegram...",
            item_base + item_span * 0.45,
            current_file_index=idx,
            total_files_count=total_files,
            force=True,
        )

        tg_res = upload_telegram_output(
            local_path,
            f_name,
            input_bytes=int(f_in_bytes) if isinstance(f_in_bytes, (int, float)) and p_idx == 1 else None,
            width=width,
            height=height,
            duration_sec=f_dur,
            part_index=p_idx,
            part_total=p_tot,
            wall_sec=int(time.monotonic() - started_at),
            bunkr_url=f_url if is_bunkr_link else None,
            album_name=str(album_name) if album_name else None,
            album_url=f_album_url,
            tg_meta=None,
            recipients=recipients,
            contact_sheet_path=sheet_path,
            webhook_client=client,
            progress_cb=_tg_cb,
        )
        for dcid in tg_res.get("delivered_chat_ids") or []:
            delivered_recs_set.add(str(dcid))
        p_cid = str(tg_res.get("primary_chat_id") or "").strip()
        p_mids = tg_res.get("primary_message_ids")
        if p_cid and isinstance(p_mids, list) and p_mids:
            delivered_msgs.append({
                "file_index": f_idx,
                "file_name": f_name,
                "file_url": f_url,
                "chat_id": p_cid,
                "message_ids": [int(m) for m in p_mids if int(m) > 0],
            })

        shutil.rmtree(dl_dir, ignore_errors=True)

    client.complete({
        "status": "completed",
        "stage_label": f"Sent {total_files} file{'s' if total_files != 1 else ''} to Telegram",
        "progress_pct": 100.0,
        "gh_duration_sec": int(time.monotonic() - started_at),
        "telegram_delivered": True,
        "telegram_delivered_msgs": delivered_msgs,
        "delivered_recipients": sorted(delivered_recs_set),
    })
    return 0


def run_transfer_fallback_to_bunkr(
    job_id: str,
    payload: dict[str, Any],
    client: WebhookClient,
    work_dir: str,
    started_at: float,
) -> int:
    """Zero-reencode transfer: pull fallback asset(s) from private GitHub Release, upload to Bunkr, delete Release."""
    bunkr_token = (os.environ.get("BUNKR_TOKEN") or "").strip()
    if not bunkr_token:
        raise RuntimeError("BUNKR_TOKEN secret is not configured in GitHub Actions.")
    bunkr = BunkrClient(bunkr_token)

    repo = str(payload.get("repo") or "").strip()
    release_tag = str(payload.get("release_tag") or "").strip()
    release_id_raw = payload.get("release_id")
    release_id = int(release_id_raw) if isinstance(release_id_raw, (int, float)) and int(release_id_raw) > 0 else None
    raw_assets = payload.get("assets") or []
    assets: list[dict[str, Any]] = [a for a in raw_assets if isinstance(a, dict) and int(a.get("assetId") or 0) > 0]
    if not release_tag or not assets:
        raise RuntimeError("Fallback transfer payload has no release assets to move.")

    target = _resolve_fallback_github_target(repo or None)
    if not target:
        raise RuntimeError("Private GitHub fallback token is missing in runner environment.")
    target_repo, gh_token = target
    mask_value(gh_token)
    mask_value(target_repo)
    mask_value(release_tag)

    album_id: str | None = str(payload.get("album_id") or "").strip() or None
    album_name: str | None = str(payload.get("album_name") or "").strip() or None
    album_url: str | None = str(payload.get("album_url") or "").strip() or None
    album_public: bool = bool(payload.get("album_public", False))
    chunk_mb: int = int(payload.get("bunkr_chunk_mb") or 50)
    custom_name: str = str(payload.get("custom_name") or "").strip()
    job_title: str = str(payload.get("title") or "Video").strip()
    mask_value(album_name)
    mask_value(album_url)
    mask_value(custom_name)
    mask_value(job_title)
    for a in assets:
        mask_path(a.get("displayName"))
        mask_path(a.get("assetName"))
        mask_path(a.get("originalName"))

    client.progress("preflight", "Checking Bunkr health & storage node...", 5.0, force=True)
    bunkr.check_health()
    bunkr.get_upload_node()

    # Create deferred New Album now that Bunkr is online (if user chose New Album while Bunkr was down)
    if not album_id and album_name:
        try:
            created = bunkr.create_album(album_name, public=album_public)
            if created.get("id"):
                album_id = str(created["id"])
            if created.get("identifier"):
                album_url = f"https://bunkr.cr/a/{created['identifier']}"
                mask_value(album_url)
        except Exception as alb_exc:
            log_info(f"[bunkr-transfer] deferred album creation skipped ({alb_exc})")

    total_assets = len(assets)
    transferred: list[dict[str, Any]] = []
    transfer_err: str | None = None

    for i, item in enumerate(assets, start=1):
        client.check_cancelled()
        asset_id = int(item["assetId"])
        disp_name = str(item.get("displayName") or item.get("assetName") or f"video_{i}.mp4")
        if custom_name and total_assets == 1:
            disp_name = _apply_live_custom_name(
                disp_name,
                custom_name,
                i,
                total_assets,
                int(item.get("partIndex") or 1),
                int(item.get("partTotal") or 1),
            )
        disp_name = sanitize_filename(disp_name)
        mask_path(disp_name)

        dl_dir = os.path.join(work_dir, f"tr_{i}")
        os.makedirs(dl_dir, exist_ok=True)
        local_path = os.path.join(dl_dir, _sanitize_release_asset_name(disp_name, prefix=f"t{i}"))

        base_pct = 8.0 + ((i - 1) / total_assets) * 86.0
        span_pct = 86.0 / total_assets
        lbl_suf = f" {i}/{total_assets}" if total_assets > 1 else ""

        def _dl_cb(done_b: int, tot_b: int, mbps: float) -> None:
            frac = (done_b / tot_b) if tot_b > 0 else 0.0
            eta_s = int((tot_b - done_b) / max(1.0, mbps * 1_000_000)) if (tot_b > 0 and mbps > 0.05) else None
            client.progress(
                "downloading",
                f"Pulling from private cache{lbl_suf} ({frac * 100:.0f}%)",
                base_pct + frac * (span_pct * 0.35),
                speed_text=f"{mbps:.1f} MB/s" if mbps > 0 else None,
                eta_sec=eta_s,
            )

        def _up_cb(done_b: int, tot_b: int, _c_idx: int, _c_tot: int, mbps: float) -> None:
            frac = (done_b / tot_b) if tot_b > 0 else 0.0
            eta_s = int((tot_b - done_b) / max(1.0, mbps * 1_000_000)) if (tot_b > 0 and mbps > 0.05) else None
            client.progress(
                "uploading",
                f"Uploading to Bunkr{lbl_suf} ({frac * 100:.0f}%)",
                base_pct + span_pct * (0.35 + frac * 0.65),
                speed_text=f"{mbps:.1f} MB/s" if mbps > 0 else None,
                eta_sec=eta_s,
            )

        try:
            client.progress("downloading", f"Pulling from private cache{lbl_suf}...", base_pct, force=True)
            written = _download_github_release_asset(
                target_repo,
                gh_token,
                asset_id,
                local_path,
                progress_cb=_dl_cb,
                cancel_check=client.check_cancelled,
            )
            client.progress("uploading", f"Uploading to Bunkr{lbl_suf}...", base_pct + span_pct * 0.35, force=True)
            up_res = bunkr.upload_file(
                local_path,
                album_id=album_id,
                chunk_mb=chunk_mb,
                display_name=disp_name,
                progress_cb=_up_cb,
            )
            mask_url(up_res.get("url"))
            transferred.append({
                "asset_id": asset_id,
                "fallback_url": item.get("fallbackUrl"),
                "file_name": up_res["name"],
                "original_name": item.get("originalName") or disp_name,
                "output_size_bytes": int(item.get("size") or written),
                "input_size_bytes": item.get("inputSizeBytes"),
                "duration_sec": item.get("durationSec"),
                "url": up_res["url"],
                "album_url": album_url,
                "part_index": int(item.get("partIndex") or 1),
                "part_total": int(item.get("partTotal") or 1),
                "skipped_reencode": int(item.get("skippedReencode") or 0),
            })
            # If this is a multi-asset transfer, delete each confirmed asset right away so partial runs never duplicate
            if total_assets > 1:
                _delete_github_release_asset(target_repo, gh_token, asset_id)
        except JobCancelledError:
            raise
        except Exception as exc:
            transfer_err = str(exc).strip() or exc.__class__.__name__
            break
        finally:
            shutil.rmtree(dl_dir, ignore_errors=True)

    all_done = len(transferred) == total_assets and transfer_err is None
    release_deleted = False
    if all_done:
        client.progress("uploading", "Removing temporary GitHub Release...", 97.0, force=True)
        release_deleted = _delete_github_release_and_tag(target_repo, gh_token, release_tag, release_id)
        client.complete({
            "status": "completed",
            "stage_label": f"Transferred {total_assets} file{'s' if total_assets != 1 else ''} to Bunkr",
            "progress_pct": 100.0,
            "transferred_files": transferred,
            "release_deleted": release_deleted,
            "album_id": album_id,
            "album_name": album_name,
            "album_url": album_url,
            "gh_duration_sec": int(time.monotonic() - started_at),
        })
        return 0

    client.complete({
        "status": "failed",
        "stage_label": "Bunkr transfer paused (will retry)",
        "progress_pct": round((len(transferred) / max(1, total_assets)) * 100.0, 1),
        "transferred_files": transferred,
        "release_deleted": False,
        "album_id": album_id,
        "album_name": album_name,
        "album_url": album_url,
        "gh_duration_sec": int(time.monotonic() - started_at),
        "error_message": (transfer_err or "Bunkr upload failed during fallback transfer")[:600],
    })
    return 1


def run_compress(job_id: str, client: WebhookClient) -> int:
    started_at = time.monotonic()
    cores = os.cpu_count() or 2
    work_dir = tempfile.mkdtemp(prefix=f"squash_{job_id}_")
    warnings: list[str] = []
    disk_cleaned = False
    bunkr_online = True
    bunkr_max_bytes = BUNKR_SAFE_MAX_BYTES
    bunkr_token = (os.environ.get("BUNKR_TOKEN") or "").strip()
    bunkr = BunkrClient(bunkr_token) if bunkr_token else None
    runtime_ctx: dict[str, Any] = {}
    seedbox_secrets: list[str] = []

    try:
        client.progress(
            "preflight", "Fetching job configuration...", 2.0,
            extra={"runner_cores": cores}, force=True
        )
        payload = client.fetch_job_payload(kind="job")
        if payload.get("relay_mode"):
            return run_relay_to_telegram(job_id, payload, client, work_dir, started_at)
        if payload.get("bunkr_transfer_mode"):
            return run_transfer_fallback_to_bunkr(job_id, payload, client, work_dir, started_at)
        url = (payload.get("source_url") or "").strip()
        config: dict[str, Any] = payload.get("config") or {}
        cookies_text: str | None = payload.get("cookies")
        selected_files: str | None = payload.get("selected_files")
        inspection_id: str | None = payload.get("inspection_id")
        album_id: str | None = payload.get("album_id")
        album_name: str | None = payload.get("album_name")
        album_url: str | None = payload.get("album_url")
        chunk_mb: int = int(payload.get("bunkr_chunk_mb") or 50)
        job_title: str = payload.get("title") or "Video"
        known_size: int | None = payload.get("known_size_bytes")
        raw_fn_map = payload.get("file_names") or config.get("fileNames") or {}
        file_names_map: dict[str, str] = raw_fn_map if isinstance(raw_fn_map, dict) else {}
        delivery: str = str(payload.get("delivery") or config.get("delivery") or "bunkr").strip().lower()
        if delivery not in ("bunkr", "telegram", "both"):
            delivery = "bunkr"
        tg_meta_raw = payload.get("tg_meta") or config.get("tgMeta")
        tg_meta: dict[str, Any] | None = tg_meta_raw if isinstance(tg_meta_raw, dict) else None
        raw_tg_recs = payload.get("telegram_recipients") or config.get("telegramRecipients")
        telegram_recipients: list[str] = (
            [str(r).strip() for r in raw_tg_recs if str(r).strip().isdigit()]
            if isinstance(raw_tg_recs, list)
            else []
        )
        seedbox_raw = payload.get("seedbox")
        seedbox_cfg: dict[str, Any] | None = seedbox_raw if isinstance(seedbox_raw, dict) else None
        seedbox_hash: str = str(config.get("seedboxHash") or "").strip().lower()
        use_seedbox = bool(config.get("torrentEngine") == "seedbox" and seedbox_cfg and seedbox_hash)
        seedbox_secrets: list[str] = []
        if seedbox_cfg:
            from seedbox_io import mask_seedbox_config

            seedbox_secrets = mask_seedbox_config(seedbox_cfg)
        wants_bunkr = delivery in ("bunkr", "both")
        wants_telegram = delivery in ("telegram", "both")

        # Mask sensitive inputs from logs (safe on public repos)
        mask_value(os.environ.get("GOFILE_TOKEN"))
        mask_value(os.environ.get("MEDIA_GITHUB_TOKEN"))
        mask_value(os.environ.get("MEDIA_GITHUB_REPO"))
        raw_gf_tokens = payload.get("gofile_tokens")
        extra_gf_tokens = [str(t).strip() for t in raw_gf_tokens if str(t or "").strip()] if isinstance(raw_gf_tokens, list) else []
        for _gt in extra_gf_tokens:
            mask_value(_gt)
        set_extra_gofile_tokens(extra_gf_tokens)
        raw_src_urls = payload.get("source_urls") or config.get("sourceUrls")
        source_urls = [str(u).strip() for u in raw_src_urls if str(u or "").strip()] if isinstance(raw_src_urls, list) else []
        raw_src_names = payload.get("source_file_names") or config.get("sourceFileNames")
        source_file_names = [str(n).strip() for n in raw_src_names] if isinstance(raw_src_names, list) else []
        archive_password = str(payload.get("archive_password") or "").strip() or None
        for _su in source_urls:
            mask_url(_su)
        for _sn in source_file_names:
            mask_path(_sn)
        mask_value(archive_password)
        get_telegram_env()  # masks TG_API_ID, TG_API_HASH, TG_BOT_TOKEN, TG_OWNER_ID
        mask_url(url)
        mask_value(cookies_text)
        mask_url(config.get("referer"))
        mask_value(job_title)
        mask_value(album_name)
        mask_url(album_url)
        mask_value(config.get("customName"))
        if tg_meta:
            mask_value(str(tg_meta.get("chatId") or ""))
            mask_value(str(tg_meta.get("fileId") or ""))
            mask_path(str(tg_meta.get("fileName") or ""))
        for _rc in telegram_recipients:
            mask_value(_rc)
        for _fk, _fv in file_names_map.items():
            mask_path(str(_fk))
            mask_path(str(_fv))

        cfg_override = str(config.get("sourceOverride") or "").strip()
        effective_override = cfg_override if (cfg_override and cfg_override != "auto") else (payload.get("source_type") or "auto")
        source_type = detect_source_type(url, effective_override)
        if is_public_repo():
            print(f"[job] id={job_id} started (cores={cores})", flush=True)
        else:
            print(f"[job] id={job_id} type={source_type} delivery={delivery} cores={cores}", flush=True)

        # 1. Pre-flight destination checks BEFORE spending time downloading & encoding
        fallback_target = _resolve_fallback_github_target()
        fallback_allowed = bool(config.get("fallbackToRelease", True)) and (fallback_target is not None)
        if bool(config.get("fallbackToRelease", True)) and fallback_target is None:
            log_info("[security] repo is public and MEDIA_GITHUB_REPO is not set; GitHub Release fallback disabled.")
        if wants_telegram:
            check_telegram_upload_ready(tg_meta, telegram_recipients)
        if wants_bunkr:
            if not bunkr:
                if not fallback_allowed:
                    raise RuntimeError("BUNKR_TOKEN secret is not configured in GitHub Actions.")
                bunkr_online = False
                warnings.append("BUNKR_TOKEN missing — using private GitHub Release fallback.")
            else:
                client.progress("preflight", "Checking Bunkr health & storage node...", 5.0, force=True)
                try:
                    bunkr.check_health()
                    bunkr.get_upload_node()
                    bunkr_max_bytes = bunkr.max_size_bytes
                except Exception as exc:
                    if fallback_allowed:
                        bunkr_online = False
                        warnings.append(f"Bunkr pre-flight failed ({exc}); will fall back to private GitHub Release.")
                    else:
                        raise RuntimeError(f"Bunkr pre-flight failed: {exc}") from exc
        else:
            bunkr_online = False
            bunkr_max_bytes = BUNKR_SAFE_MAX_BYTES  # Also fits Telegram's 2000 MB MTProto bot cap cleanly

        # 2. If torrent/magnet (runner mode), load cached .torrent from D1 or resolve metadata for accurate disk sizing
        cached_torrent_path: str | None = None
        t_meta: dict[str, Any] | None = None
        t_known_secrets: list[str] = []
        if source_type in ("torrent", "magnet") and not use_seedbox:
            from torrent_io import extract_and_mask_torrent_secrets, parse_torrent_file

            meta_dir = os.path.join(work_dir, "meta")
            os.makedirs(meta_dir, exist_ok=True)
            if inspection_id:
                tbytes = client.fetch_torrent_bytes(inspection_id)
                if tbytes:
                    cached_torrent_path = os.path.join(meta_dir, "cached.torrent")
                    with open(cached_torrent_path, "wb") as fh:
                        fh.write(tbytes)
            if not cached_torrent_path:
                if url.strip().lower().startswith("torrent://"):
                    raise RuntimeError("Cached .torrent file was not found in database; please re-upload the .torrent file.")
                client.progress("preflight", "Resolving torrent metadata...", 7.0, force=True)
                cached_torrent_path = resolve_torrent_metadata(
                    url,
                    meta_dir,
                    timeout_sec=180,
                    use_warp=bool(config.get("torrentWarp", True)),
                    cancel_check=client.check_cancelled,
                )
            if cached_torrent_path and os.path.isfile(cached_torrent_path):
                try:
                    t_meta = parse_torrent_file(cached_torrent_path)
                    t_known_secrets = extract_and_mask_torrent_secrets(t_meta)
                except Exception:
                    pass

        direct_relay = bool(config.get("directRelay", False))
        no_compress = (bool(config.get("torrentNoCompress", False)) and source_type in ("torrent", "magnet")) or direct_relay
        bundle_non_video = bool(config.get("torrentBundleNonVideo", False)) and source_type in ("torrent", "magnet")
        pack_all_zip = bool(config.get("torrentPackZip", False)) and no_compress
        planned_waves: list[dict[str, Any]] = []
        if source_type in ("torrent", "magnet") and cached_torrent_path and t_meta and t_meta.get("files"):
            from torrent_io import plan_torrent_waves

            planned_waves = plan_torrent_waves(
                t_meta["files"],
                selected_files,
                no_compress=no_compress,
                pack_all_zip=pack_all_zip,
            )
        use_streaming_waves = len(planned_waves) > 1

        # Precompute disambiguated display names across the full torrent so DISC1/VTS_01_1.VOB
        # and DISC2/VTS_01_1.VOB never collide on Bunkr even across separate waves!
        torrent_dup_basenames: set[str] = set()
        if t_meta and t_meta.get("files"):
            _seen_b: set[str] = set()
            for _mf in t_meta["files"]:
                _bn = str(_mf.get("name") or "").lower()
                if _bn in _seen_b:
                    torrent_dup_basenames.add(_bn)
                elif _bn:
                    _seen_b.add(_bn)

        # 3. Remote size check + CONDITIONAL disk cleanup (storage-aware for streaming waves!)
        est_input_bytes = known_size or probe_remote_size(
            url, source_type, config, cookies_text=cookies_text,
            torrent_path=cached_torrent_path, selected_files=selected_files
        )
        # In streaming/seedbox wave mode, only ONE wave sits on SSD at a time -> size upfront disk check to a single wave!
        if use_streaming_waves:
            disk_probe_bytes = max((int(w.get("bytes") or 0) for w in planned_waves), default=0) or est_input_bytes
        elif use_seedbox and not pack_all_zip and est_input_bytes and est_input_bytes > 18 * 1024 ** 3:
            disk_probe_bytes = 12 * 1024 ** 3
        else:
            disk_probe_bytes = est_input_bytes
        is_arc = (
            source_type == "archive"
            or len(source_urls) > 1
            or pack_all_zip
            or is_archive_file(url.split("?")[0])
            or any(is_archive_file(fn) for fn in source_file_names)
        )
        audio_only = (config.get("videoCodec") == "none" or no_compress) and not pack_all_zip

        def _on_cleanup(msg: str) -> None:
            client.progress("cleanup", msg, 8.0, force=True)

        disk_cleaned, _ = ensure_space(
            disk_probe_bytes,
            work_dir=work_dir,
            is_archive=is_arc,
            audio_only=audio_only,
            already_cleaned=False,
            on_cleanup_start=_on_cleanup,
        )
        if disk_cleaned:
            client.progress("cleanup", "Disk space freed", 12.0, extra={"disk_cleaned": True}, force=True)

        total_input_bytes = 0
        total_output_bytes = 0
        total_duration_sec = 0.0
        first_input_info: dict[str, Any] | None = None
        first_output_info: dict[str, Any] | None = None
        first_probe_est: dict[str, Any] | None = None
        uploaded_records: list[dict[str, Any]] = []
        telegram_delivered_msgs: list[dict[str, Any]] = []
        delivered_recipients_set: set[str] = set()
        used_destination = delivery
        telegram_delivered_count = 0
        release_tag: str | None = None
        fallback_repo: str | None = None
        fallback_release_id: int | None = None
        fallback_assets: list[dict[str, Any]] = []
        custom_name = (config.get("customName") or "").strip()
        initial_custom_name = custom_name
        live_renamed_name: str | None = None
        global_item_counter = 0
        preview_uploaded = False
        uploaded_preview_indices: set[int] = set()
        latest_sheet_path: str | None = None
        skip_encode_active = bool(config.get("skipEncodeRequested", False))
        skip_warning_added = False
        if skip_encode_active:
            client.skip_encode_requested = True
            client.skip_encode_consumed = True
            warnings.append("Compression skipped by user — uploaded original raw file.")
            skip_warning_added = True

        def _maybe_upload_preview(
            video_path: str,
            duration_sec: float,
            file_size_bytes: int = 0,
            allow_small_stub: bool = True,
            save_sheet_path: str | None = None,
            file_index: int | None = None,
            file_name: str | None = None,
            make_primary: bool = False,
        ) -> str | None:
            nonlocal preview_uploaded, latest_sheet_path
            if not is_video_file(video_path):
                return None
            already_idx = file_index is not None and file_index in uploaded_preview_indices
            need_dashboard_upload = (not preview_uploaded) or (file_index is not None and not already_idx)
            if not need_dashboard_upload and not save_sheet_path:
                return latest_sheet_path
            # In multi-file / streaming-wave jobs (e.g. DVD5 VIDEO_TS.VOB menus + main movie),
            # defer preview on tiny <15 MB or <15s stubs until a real video arrives.
            is_small_stub = (file_size_bytes > 0 and file_size_bytes < 15_000_000) or (0.0 < duration_sec < 15.0)
            if not allow_small_stub and not save_sheet_path and is_small_stub:
                return None
            try:
                collage = generate_video_collage(
                    video_path,
                    duration_sec=duration_sec,
                    work_dir=work_dir,
                    tg_out_path=save_sheet_path,
                    job_id=job_id,
                    file_index=file_index,
                )
                if collage:
                    if save_sheet_path and collage.get("tg_jpeg_path"):
                        latest_sheet_path = str(collage["tg_jpeg_path"])
                    if need_dashboard_upload and (allow_small_stub or not is_small_stub):
                        set_primary = make_primary or (not preview_uploaded)
                        ok = client.upload_preview(
                            collage,
                            file_index=file_index,
                            file_name=file_name or os.path.basename(video_path),
                            is_primary=set_primary,
                        )
                        if ok:
                            if set_primary:
                                preview_uploaded = True
                            if file_index is not None:
                                uploaded_preview_indices.add(file_index)
                            log_info(
                                f"[preview] collage uploaded to dashboard"
                                + (f" (file #{file_index})" if file_index is not None else "")
                            )
                    return collage.get("tg_jpeg_path")
            except Exception as p_exc:
                log_info(f"[preview] ignored preview error ({p_exc})")
            return None

        def _apply_skip_encode_delivery(
            delivery_override: str | None,
            recipients_override: list[str] | None = None,
        ) -> None:
            nonlocal delivery, used_destination, wants_bunkr, wants_telegram, telegram_recipients
            nonlocal bunkr_online, bunkr_max_bytes, skip_encode_active, skip_warning_added
            client.skip_encode_consumed = True
            skip_encode_active = True
            if recipients_override:
                telegram_recipients = [str(r).strip() for r in recipients_override if str(r).strip().isdigit()]
                for _rc in telegram_recipients:
                    mask_value(_rc)
            if not skip_warning_added:
                warnings.append("Compression skipped by user — uploaded original raw file.")
                skip_warning_added = True
            if delivery_override in ("bunkr", "telegram", "both") and (
                delivery_override != delivery or bool(recipients_override)
            ):
                new_bunkr = delivery_override in ("bunkr", "both")
                new_tg = delivery_override in ("telegram", "both")
                if new_tg and (not wants_telegram or bool(recipients_override)):
                    try:
                        check_telegram_upload_ready(tg_meta, telegram_recipients)
                    except Exception as tg_exc:
                        if new_bunkr:
                            warnings.append(f"Telegram delivery unavailable ({tg_exc}); sending raw to Bunkr instead.")
                            new_tg = False
                        else:
                            raise
                if new_bunkr and not wants_bunkr:
                    if bunkr:
                        try:
                            bunkr.check_health()
                            bunkr.get_upload_node()
                            bunkr_max_bytes = bunkr.max_size_bytes
                            bunkr_online = True
                        except Exception as bk_exc:
                            if fallback_allowed:
                                bunkr_online = False
                                warnings.append(f"Bunkr check failed ({bk_exc}); using private GitHub Release fallback.")
                            elif new_tg:
                                warnings.append(f"Bunkr unavailable ({bk_exc}); sending raw to Telegram instead.")
                                new_bunkr = False
                            else:
                                raise RuntimeError(f"Bunkr check failed: {bk_exc}") from bk_exc
                    elif fallback_allowed:
                        bunkr_online = False
                    elif new_tg:
                        new_bunkr = False
                    else:
                        raise RuntimeError("BUNKR_TOKEN secret is not configured in GitHub Actions.")
                wants_bunkr = new_bunkr
                wants_telegram = new_tg
                delivery = "both" if (wants_bunkr and wants_telegram) else ("telegram" if wants_telegram else "bunkr")
                used_destination = delivery

        def _build_work_queue(
            files_batch: list[str],
            bundle_dir: str,
            raw_root: str | None,
            wave_suffix: str = "",
        ) -> list[tuple[str, bool, bool]]:
            """Returns list of (path, should_encode, is_generated_temp)."""
            nonlocal disk_cleaned
            non_empty = []
            for fp in files_batch:
                if os.path.isfile(fp) and os.path.getsize(fp) > 0:
                    non_empty.append(fp)
                elif os.path.isfile(fp):
                    warnings.append(f"Skipped empty 0-byte file: {os.path.basename(fp)}")
            files_batch = non_empty
            if not files_batch:
                return []

            # Unpack archives inside Seedbox / streaming torrent waves when compressing
            if not no_compress and config.get("unpackArchives", True) and any(is_archive_file(f) for f in files_batch):
                client.progress("probing", "Extracting archive...", 31.0, force=True)
                keep_orig = bool(runtime_ctx.get("torrent_seeding_session") is not None)
                files_batch = unpack_downloaded_files(
                    files_batch,
                    bundle_dir,
                    password=archive_password,
                    delete_sources=not keep_orig,
                )
                if not files_batch:
                    return []

            # Direct Leech "Pack ALL as split .zip": preserve complete folder tree (e.g. DVD5 DISC1/DISC2)
            if pack_all_zip and len(files_batch) > 1:
                # Generate video collage BEFORE packing into .zip so the job card still shows real frames!
                if not preview_uploaded:
                    v_cands = sorted(
                        [(os.path.getsize(p), p) for p in files_batch if is_video_file(p)],
                        key=lambda t: t[0],
                        reverse=True,
                    )
                    for c_sz, c_path in v_cands[:3]:
                        if preview_uploaded:
                            break
                        try:
                            c_dur = float(probe_media(c_path).get("durationSec") or 0.0)
                        except Exception:
                            c_dur = 0.0
                        pack_sheet_dest = os.path.join(work_dir, "pack_tg_sheet.jpg") if wants_telegram else None
                        _maybe_upload_preview(c_path, c_dur, file_size_bytes=c_sz, allow_small_stub=True, save_sheet_path=pack_sheet_dest)

                pack_bytes = sum(os.path.getsize(p) for p in files_batch)
                if not disk_cleaned and (pack_bytes + 2_000_000_000) > shutil.disk_usage(work_dir).free:
                    disk_cleaned, _ = ensure_space(
                        pack_bytes, work_dir=work_dir, is_archive=True, already_cleaned=disk_cleaned, on_cleanup_start=_on_cleanup
                    )
                client.progress(
                    "splitting",
                    f"Packing {len(files_batch)} files into stored split .zip...",
                    max(15.0, min(88.0, 32.0)),
                    force=True,
                )
                pack_stem = f"{job_title}{wave_suffix}" if wave_suffix else job_title
                zipped_all = _bundle_files_zip(
                    files_batch,
                    bundle_dir,
                    pack_stem,
                    raw_root=raw_root,
                    max_part_bytes=bunkr_max_bytes,
                )
                return [(zp, False, True) for zp in zipped_all]

            vids = [f for f in files_batch if is_video_file(f)]
            others = [f for f in files_batch if not is_video_file(f)]
            if not vids and len(files_batch) == 1 and source_type not in ("torrent", "magnet"):
                vids = files_batch
                others = []

            queue: list[tuple[str, bool, bool]] = []
            for vf in vids:
                queue.append((vf, not no_compress, False))

            # For torrents/magnets, explicitly selected non-video files are ALWAYS uploaded (never silently dropped!)
            include_others = (
                source_type in ("torrent", "magnet")
                or config.get("nonVideoPolicy", "skip") == "upload_as_is"
                or no_compress
                or bundle_non_video
            )
            if others and include_others:
                if bundle_non_video and len(others) > 0:
                    # Name bundle cleanly after common subfolder (e.g. "SCR - 2022") or torrent title
                    sub_dirs = {os.path.basename(os.path.dirname(p)) for p in others}
                    b_stem = next(iter(sub_dirs)) if len(sub_dirs) == 1 and next(iter(sub_dirs)) not in ("", "raw") else f"{job_title}_files"
                    zipped = _bundle_files_zip(
                        others,
                        bundle_dir,
                        b_stem,
                        raw_root=raw_root,
                        max_part_bytes=bunkr_max_bytes,
                    )
                    for zp in zipped:
                        queue.append((zp, False, True))
                else:
                    for of in others:
                        queue.append((of, False, False))
            elif others:
                warnings.append(f"Skipped {len(others)} non-video file(s) (policy: skip).")
            return queue

        def _process_work_queue(
            work_queue: list[tuple[str, bool, bool]],
            pct_base: float,
            pct_span: float,
            total_planned_items: int,
            allow_keep_seeding: bool,
            defer_raw_delete: bool = False,
        ) -> None:
            nonlocal disk_cleaned, total_input_bytes, total_output_bytes, total_duration_sec
            nonlocal first_input_info, first_output_info, first_probe_est
            nonlocal used_destination, telegram_delivered_count, release_tag, album_id, album_name, album_url
            nonlocal fallback_repo, fallback_release_id, bunkr_online, bunkr_max_bytes
            nonlocal delivery, wants_bunkr, wants_telegram, telegram_recipients
            nonlocal custom_name, job_title, live_renamed_name
            nonlocal global_item_counter

            batch_len = max(1, len(work_queue))
            batch_in = sum(os.path.getsize(f) for f, _, _ in work_queue if os.path.isfile(f))
            total_input_bytes += batch_in
            raw_root_guess = os.path.join(work_dir, "raw")
            disambig_map = _build_disambiguated_names(
                [fp for fp, _, is_tmp in work_queue if not is_tmp],
                raw_root_guess,
            )
            last_dest_sync_at = 0.0

            def _sync_live_destination(force: bool = False) -> None:
                nonlocal last_dest_sync_at, album_id, album_name, album_url
                nonlocal delivery, used_destination, wants_bunkr, wants_telegram, telegram_recipients
                nonlocal custom_name, job_title, live_renamed_name
                if not force and last_dest_sync_at != 0.0 and (time.monotonic() - last_dest_sync_at) < 20.0:
                    return
                last_dest_sync_at = time.monotonic()
                latest_dest = client.fetch_destination()
                if latest_dest is None:
                    return
                if wants_bunkr:
                    new_aid = latest_dest.get("album_id")
                    if new_aid != album_id:
                        album_id = new_aid
                        album_name = latest_dest.get("album_name")
                        album_url = latest_dest.get("album_url")
                        mask_value(album_name)
                        mask_value(album_url)
                        log_info(f"[bunkr] destination updated before upload (album_set={bool(album_id)})")
                new_cn = (latest_dest.get("custom_name") or "").strip()
                if new_cn and new_cn != custom_name and new_cn != initial_custom_name:
                    custom_name = new_cn
                    live_renamed_name = new_cn
                    if latest_dest.get("title"):
                        job_title = str(latest_dest["title"]).strip()
                        mask_value(job_title)
                    mask_value(custom_name)
                    log_info("[job] output filename updated live before upload")
                new_dlv = latest_dest.get("delivery")
                new_recs = latest_dest.get("telegram_recipients")
                if new_dlv in ("telegram", "both") and isinstance(new_recs, list) and len(new_recs) > 0:
                    changed_tg = (not wants_telegram) or (set(new_recs) != set(telegram_recipients))
                    if changed_tg:
                        telegram_recipients = list(new_recs)
                        for _rc in telegram_recipients:
                            mask_value(_rc)
                        try:
                            check_telegram_upload_ready(tg_meta, telegram_recipients)
                            wants_telegram = True
                            delivery = "both" if wants_bunkr else "telegram"
                            used_destination = delivery
                            log_info(f"[telegram] live-synced delivery={delivery} ({len(telegram_recipients)} recipient(s))")
                        except Exception as tg_sync_exc:
                            warnings.append(f"Live Telegram delivery skipped ({tg_sync_exc}).")

            if not disk_cleaned and work_queue:
                largest_in = max(os.path.getsize(f) for f, _, _ in work_queue if os.path.isfile(f))
                need_out = min(largest_in, 2_500_000_000) + 2_000_000_000
                if need_out > shutil.disk_usage(work_dir).free:
                    disk_cleaned, _ = ensure_space(
                        largest_in, work_dir=work_dir, already_cleaned=disk_cleaned, on_cleanup_start=_on_cleanup
                    )

            # Up-front fast ffprobe pass across all local video files in this wave/batch (~0.15s/file)
            # so multi-file jobs immediately report the true combined duration AND compute fair
            # duration-weighted encode budgets instead of dividing 300m equally across mismatched clips.
            preprobed_info: dict[str, dict[str, Any]] = {}
            preprobed_durs: dict[str, float] = {}
            preprobed_counted: set[str] = set()
            batch_start_idx = global_item_counter
            if work_queue:
                for fp, _, _ in work_queue:
                    if not os.path.isfile(fp) or not is_video_file(fp):
                        continue
                    try:
                        p_inf = probe_media(fp)
                    except Exception:
                        p_inf = {}
                    preprobed_info[fp] = p_inf
                    d_sec = float(p_inf.get("durationSec") or 0.0)
                    preprobed_durs[fp] = d_sec
                    if d_sec > 0:
                        total_duration_sec += d_sec
                        preprobed_counted.add(fp)

                # Upload up-front 12-frame collages for up to 6 non-stub videos in this batch so the
                # user can inspect every video's preview immediately without waiting hours for File 2/3.
                # Also persist each video's tg_sheet.jpg in out_{f_idx}/ so Telegram delivery (initial
                # or added mid-run) pairs every video 1:1 with its own sheet with zero duplicate work.
                upfront_sheets: dict[int, str] = {}
                vid_entries: list[tuple[int, int, str, float]] = []
                for loc_i, (fp, _, _) in enumerate(work_queue, start=1):
                    if os.path.isfile(fp) and is_video_file(fp):
                        vid_entries.append((batch_start_idx + loc_i, os.path.getsize(fp), fp, preprobed_durs.get(fp, 0.0)))
                more_files_coming = defer_raw_delete or (total_planned_items > batch_start_idx + len(work_queue))
                # Pick largest video as primary card thumbnail (avoids tiny DVD menu/lead-in .VOB stubs)
                largest_idx = max(vid_entries, key=lambda t: t[1])[0] if vid_entries else None
                uploaded_upfront = 0
                for f_idx, f_sz, f_path, f_dur in vid_entries:
                    if uploaded_upfront >= 6:
                        break
                    if more_files_coming and f_sz < 15_000_000 and len(vid_entries) > 1:
                        continue
                    f_out_dir = os.path.join(work_dir, f"out_{f_idx}")
                    os.makedirs(f_out_dir, exist_ok=True)
                    f_sheet_target = os.path.join(f_out_dir, "tg_sheet.jpg")
                    saved_sh = _maybe_upload_preview(
                        f_path,
                        f_dur,
                        file_size_bytes=f_sz,
                        allow_small_stub=(not more_files_coming and len(vid_entries) == 1),
                        save_sheet_path=f_sheet_target,
                        file_index=f_idx,
                        file_name=os.path.basename(f_path),
                        make_primary=(f_idx == largest_idx and not preview_uploaded),
                    )
                    if saved_sh and os.path.isfile(saved_sh):
                        upfront_sheets[f_idx] = saved_sh
                    uploaded_upfront += 1
            else:
                upfront_sheets = {}

            pending_tg_deliveries: list[dict[str, Any]] = []
            max_upload_pct_reported = pct_base

            def _cleanup_entry_files(entry: dict[str, Any], remaining: list[dict[str, Any]]) -> None:
                up_p = str(entry.get("up_path") or "")
                src_p = str(entry.get("src_path") or "")
                out_d = str(entry.get("item_out_dir") or "")
                if up_p and up_p != src_p and os.path.isfile(up_p):
                    try:
                        os.remove(up_p)
                    except OSError:
                        pass
                if entry.get("is_gen_temp") and src_p and os.path.isfile(src_p):
                    if not any(r.get("src_path") == src_p for r in remaining):
                        try:
                            os.remove(src_p)
                        except OSError:
                            pass
                if out_d and os.path.isdir(out_d):
                    if not any(r.get("item_out_dir") == out_d for r in remaining):
                        shutil.rmtree(out_d, ignore_errors=True)

            def _flush_pending_telegram(force_sync: bool = True) -> None:
                nonlocal used_destination, telegram_delivered_count, max_upload_pct_reported
                if not pending_tg_deliveries:
                    return
                if force_sync:
                    _sync_live_destination(force=True)
                if not wants_telegram:
                    while pending_tg_deliveries:
                        done_entry = pending_tg_deliveries.pop(0)
                        _cleanup_entry_files(done_entry, pending_tg_deliveries)
                    return

                flush_total = len(pending_tg_deliveries)
                flush_start = max(max_upload_pct_reported, pct_base)
                flush_end = min(99.0, pct_base + pct_span * 0.99)
                flush_span = max(0.5, flush_end - flush_start)
                generated_sheets_by_dir: dict[str, str | None] = {}
                q_i = 0

                while pending_tg_deliveries:
                    entry = pending_tg_deliveries[0]
                    try:
                        if q_i > 0:
                            _sync_live_destination(force=True)

                        e_up_path = str(entry["up_path"])
                        e_up_name = str(entry["up_name"])
                        e_up_size = int(entry["up_size"])
                        e_orig_name = str(entry["orig_name"])
                        e_in_size = int(entry["in_size"])
                        e_dur = float(entry["item_dur"])
                        e_out_w = int(entry["item_out_w"])
                        e_out_h = int(entry["item_out_h"])
                        e_idx = int(entry["idx"])
                        e_total_items = int(entry["total_items"])
                        e_p_idx = int(entry["p_idx"])
                        e_part_total = int(entry["part_total"])
                        e_bunkr_url: str | None = entry["bunkr_file_url"]
                        e_sheet_path: str | None = entry["item_sheet_path"]
                        e_src_path = str(entry["src_path"])
                        e_is_vid = bool(entry["is_vid_item"])
                        e_out_dir = str(entry["item_out_dir"])
                        e_skipped = bool(entry["skipped_reencode"])
                        e_record_ref: dict[str, Any] | None = entry["record_ref"]
                        e_record_idx: int | None = entry["record_idx"]
                        e_dest_used = str(entry["dest_used"])

                        if live_renamed_name:
                            e_up_name = _apply_live_custom_name(
                                e_up_name, live_renamed_name, e_idx, e_total_items, e_p_idx, e_part_total
                            )
                            mask_value(e_up_name)

                        # If Send to Telegram was added mid-run after probing, generate the 12-frame contact sheet at most once per item
                        if not e_sheet_path and e_out_dir in generated_sheets_by_dir:
                            e_sheet_path = generated_sheets_by_dir[e_out_dir]
                        elif not e_sheet_path and not pack_all_zip and e_out_dir not in generated_sheets_by_dir:
                            sheet_src = (
                                e_up_path
                                if (is_video_file(e_up_path) and os.path.isfile(e_up_path))
                                else (e_src_path if (e_is_vid and os.path.isfile(e_src_path)) else None)
                            )
                            generated_sheets_by_dir[e_out_dir] = None
                            if sheet_src:
                                gen_sh = _maybe_upload_preview(
                                    sheet_src,
                                    e_dur,
                                    file_size_bytes=e_up_size if sheet_src == e_up_path else e_in_size,
                                    allow_small_stub=True,
                                    save_sheet_path=os.path.join(e_out_dir, "tg_sheet.jpg"),
                                )
                                if gen_sh and os.path.isfile(gen_sh):
                                    e_sheet_path = gen_sh
                                    generated_sheets_by_dir[e_out_dir] = gen_sh

                        part_suf = f" · part {e_p_idx}/{e_part_total}" if e_part_total > 1 else ""
                        q_base_p = flush_start + flush_span * (q_i / max(1, flush_total))
                        q_span_p = flush_span / max(1, flush_total)

                        def _tg_up_progress(
                            done_b: int,
                            tot_b: int,
                            mbps: float,
                            _bp: float = q_base_p,
                            _sp: float = q_span_p,
                            _ei: int = e_idx,
                            _et: int = e_total_items,
                            _ps: str = part_suf,
                        ) -> None:
                            nonlocal max_upload_pct_reported
                            frac = done_b / max(1, tot_b)
                            cur_p = _bp + frac * _sp
                            if cur_p > max_upload_pct_reported:
                                max_upload_pct_reported = cur_p
                            eta_s = int((tot_b - done_b) / max(1.0, mbps * 1_000_000)) if mbps > 0.05 else None
                            client.progress(
                                "uploading",
                                f"Sending to Telegram {_ei}/{_et}{_ps} ({frac * 100:.0f}%)",
                                cur_p,
                                speed_text=f"{mbps:.1f} MB/s" if mbps > 0 else None,
                                eta_sec=eta_s,
                                current_file_index=_ei,
                                total_files_count=_et,
                            )

                        if q_base_p > max_upload_pct_reported:
                            max_upload_pct_reported = q_base_p
                        client.progress(
                            "uploading",
                            f"Sending to Telegram {e_idx}/{e_total_items}{part_suf}...",
                            q_base_p,
                            current_file_index=e_idx,
                            total_files_count=e_total_items,
                            force=True,
                        )

                        send_sheet = (
                            e_sheet_path
                            if (is_video_file(e_up_path) or (e_p_idx == 1 and (not pack_all_zip or e_idx == 1)))
                            else None
                        )
                        try:
                            tg_res = upload_telegram_output(
                                e_up_path,
                                e_up_name,
                                input_bytes=e_in_size if e_p_idx == 1 else None,
                                width=e_out_w,
                                height=e_out_h,
                                duration_sec=e_dur,
                                part_index=e_p_idx,
                                part_total=e_part_total,
                                wall_sec=int(time.monotonic() - started_at),
                                bunkr_url=e_bunkr_url,
                                album_name=album_name if wants_bunkr else None,
                                album_url=album_url if wants_bunkr else None,
                                tg_meta=tg_meta,
                                recipients=telegram_recipients or None,
                                contact_sheet_path=send_sheet,
                                webhook_client=client,
                                progress_cb=_tg_up_progress,
                            )
                            failed_map = tg_res.get("failed_recipients")
                            if isinstance(failed_map, dict) and failed_map:
                                ok_cnt = len(tg_res.get("delivered_chat_ids") or [])
                                tot_cnt = int(tg_res.get("recipient_count") or (ok_cnt + len(failed_map)))
                                first_reason = next(iter(failed_map.values()), "delivery failed")
                                warnings.append(
                                    f"Delivered to {ok_cnt}/{tot_cnt} Telegram recipients ({len(failed_map)} failed: {first_reason})."
                                )
                            telegram_delivered_count += 1
                            for _dcid in tg_res.get("delivered_chat_ids") or []:
                                delivered_recipients_set.add(str(_dcid))
                            rec_idx = e_record_idx if e_record_idx is not None else len(uploaded_records)
                            _pcid = str(tg_res.get("primary_chat_id") or "").strip()
                            _pmids = tg_res.get("primary_message_ids")
                            if _pcid and isinstance(_pmids, list) and _pmids:
                                telegram_delivered_msgs.append({
                                    "file_index": rec_idx,
                                    "file_name": e_record_ref["file_name"] if e_record_ref is not None else e_up_name,
                                    "file_url": e_bunkr_url,
                                    "chat_id": _pcid,
                                    "message_ids": [int(m) for m in _pmids if int(m) > 0],
                                })
                            if e_record_ref is None:
                                mask_url(tg_res["url"])
                                mask_path(tg_res.get("name"))
                                uploaded_records.append({
                                    "file_name": tg_res["name"],
                                    "original_name": e_orig_name,
                                    "input_size_bytes": e_in_size if e_p_idx == 1 else None,
                                    "output_size_bytes": e_up_size,
                                    "duration_sec": round(e_dur, 2) if e_dur > 0 else None,
                                    "url": tg_res["url"],
                                    "album_url": None,
                                    "destination": "telegram",
                                    "part_index": e_p_idx,
                                    "part_total": e_part_total,
                                    "skipped_reencode": 1 if e_skipped else 0,
                                })
                            elif e_dest_used == "bunkr":
                                e_record_ref["destination"] = "both"
                                e_record_ref["album_url"] = album_url
                                if not fallback_assets:
                                    used_destination = "both"
                        except JobCancelledError:
                            raise
                        except Exception as exc:
                            if wants_bunkr and e_record_ref is not None:
                                if e_dest_used == "github_release":
                                    warnings.append(
                                        f"Saved to private GitHub Release, but Telegram file delivery failed: {exc}"
                                    )
                                    e_record_ref["destination"] = "github_release"
                                    used_destination = "github_release"
                                else:
                                    warnings.append(f"Uploaded to Bunkr, but Telegram file delivery failed: {exc}")
                                    e_record_ref["destination"] = "bunkr"
                                    if not fallback_assets and telegram_delivered_count == 0:
                                        used_destination = "bunkr"
                            else:
                                raise
                    finally:
                        q_i += 1
                        done_entry = pending_tg_deliveries.pop(0)
                        _cleanup_entry_files(done_entry, pending_tg_deliveries)

            try:
                for local_i, (src_path, should_encode, is_gen_temp) in enumerate(work_queue, start=1):
                    if not os.path.isfile(src_path) or os.path.getsize(src_path) <= 0:
                        warnings.append(f"Skipped empty file: {os.path.basename(src_path)}")
                        continue
                    global_item_counter += 1
                    idx = global_item_counter
                    total_items = max(total_planned_items, idx)
                    orig_name = os.path.basename(src_path)
                    mask_path(src_path)
                    in_size = os.path.getsize(src_path)
                    mapped_name = _lookup_custom_file_name(file_names_map, orig_name)
                    disambig_name = disambig_map.get(os.path.abspath(src_path))
                    if not disambig_name and not is_gen_temp and orig_name.lower() in torrent_dup_basenames:
                        # Basename collides with another wave (e.g. DISC1/VTS_01_1.VOB vs DISC2/VTS_01_1.VOB)
                        try:
                            rel_p = os.path.relpath(src_path, raw_root_guess).replace("\\", "/")
                        except ValueError:
                            rel_p = src_path.replace("\\", "/")
                        segs = [s for s in rel_p.split("/") if s and s != "."][:-1]
                        if segs and t_meta and segs[0] == str(t_meta.get("name") or ""):
                            segs = segs[1:]
                        segs_clean = [s for s in segs if s.upper() != "VIDEO_TS"] or segs
                        if segs_clean:
                            disambig_name = sanitize_filename(f"{' - '.join(segs_clean[-2:])} - {orig_name}")
                    if mapped_name:
                        mask_value(mapped_name)
                        item_base = mapped_name
                    elif disambig_name:
                        mask_value(disambig_name)
                        item_base = disambig_name
                    elif custom_name and total_items == 1:
                        item_base = custom_name
                    elif custom_name and not is_gen_temp:
                        item_base = f"{custom_name}_{idx:02d}{os.path.splitext(orig_name)[1]}"
                    else:
                        item_base = orig_name

                    item_out_dir = os.path.join(work_dir, f"out_{idx}")
                    os.makedirs(item_out_dir, exist_ok=True)
                    item_span = pct_span / batch_len
                    item_start_pct = pct_base + (local_i - 1) * item_span

                    files_to_upload: list[str] = []
                    skipped_reencode = False
                    item_dur = 0.0
                    item_out_w = 0
                    item_out_h = 0
                    effective_should_encode = should_encode and not skip_encode_active
                    is_vid_item = is_video_file(src_path)
                    info: dict[str, Any] = {}
                    item_sheet_path: str | None = None

                    if effective_should_encode or (is_vid_item and (not preview_uploaded or idx not in uploaded_preview_indices or wants_telegram)):
                        if src_path in preprobed_info:
                            info = preprobed_info[src_path]
                        else:
                            try:
                                info = probe_media(src_path)
                            except Exception:
                                info = {}
                        item_dur = float(info.get("durationSec") or 0.0)
                        if src_path not in preprobed_counted and item_dur > 0:
                            total_duration_sec += item_dur
                            preprobed_counted.add(src_path)
                        current_input_info: dict[str, Any] | None = (
                            {
                                "codec": info.get("codec"),
                                "width": info.get("width"),
                                "height": info.get("height"),
                                "fps": info.get("fps"),
                                "bitrateKbps": info.get("bitrateKbps"),
                                "pixFmt": info.get("pixFmt"),
                                "audioCodec": info.get("audioCodec"),
                                "audioChannels": info.get("audioChannels"),
                                "audioBitrateKbps": info.get("audioBitrateKbps"),
                                "audioSampleRate": info.get("audioSampleRate"),
                            }
                            if info
                            else None
                        )
                        if first_input_info is None and current_input_info:
                            first_input_info = current_input_info
                        if is_vid_item:
                            cached_sh = upfront_sheets.get(idx)
                            if cached_sh and os.path.isfile(cached_sh):
                                item_sheet_path = cached_sh
                            if not preview_uploaded or idx not in uploaded_preview_indices or (wants_telegram and not pack_all_zip and not item_sheet_path):
                                is_last_possible = (not defer_raw_delete) and (idx >= total_items)
                                need_item_sheet = wants_telegram and not pack_all_zip and not item_sheet_path
                                sheet_target = os.path.join(item_out_dir, "tg_sheet.jpg") if need_item_sheet else None
                                gen_sh = _maybe_upload_preview(
                                    src_path,
                                    item_dur,
                                    file_size_bytes=in_size,
                                    allow_small_stub=is_last_possible or (total_items == 1) or bool(sheet_target),
                                    save_sheet_path=sheet_target,
                                    file_index=idx,
                                    file_name=item_base,
                                )
                                if gen_sh and os.path.isfile(gen_sh):
                                    item_sheet_path = gen_sh
                    else:
                        current_input_info = None
                    if pack_all_zip and not item_sheet_path:
                        item_sheet_path = latest_sheet_path

                    if effective_should_encode:
                        try:
                            client.raise_if_skip_encode()
                            client.progress(
                                "probing",
                                f"Probing & estimating ({idx}/{total_items})...",
                                item_start_pct,
                                current_file_index=idx,
                                total_files_count=total_items,
                                extra={
                                    "input_size_bytes": total_input_bytes,
                                    "disk_cleaned": disk_cleaned,
                                    "duration_sec": round(total_duration_sec, 2) if total_duration_sec > 0 else None,
                                    "input_info": current_input_info or first_input_info,
                                },
                                force=True,
                            )
                            if not info:
                                info = probe_media(src_path)
                                item_dur = float(info.get("durationSec") or 0.0)
                                if src_path not in preprobed_counted and item_dur > 0:
                                    total_duration_sec += item_dur
                                    preprobed_counted.add(src_path)

                            elapsed_total = time.monotonic() - started_at
                            # Duration-weighted budget share: a 45m 4K video paired with two 5m clips gets ~82%
                            # of the remaining 300m budget instead of an unfair 1/3 equal split.
                            rem_batch_dur = 0.0
                            for rem_fp, rem_enc, _ in work_queue[local_i - 1:]:
                                if rem_enc and os.path.isfile(rem_fp):
                                    rem_batch_dur += max(60.0, float(preprobed_durs.get(rem_fp) or 1200.0))
                            rem_in_batch = len(work_queue) - (local_i - 1)
                            future_wave_items = max(0, total_items - idx + 1 - rem_in_batch)
                            this_dur_w = max(60.0, item_dur or 1200.0)
                            rem_total_dur = max(this_dur_w, rem_batch_dur) + future_wave_items * max(600.0, this_dur_w)
                            budget_share = max(0.05, min(1.0, this_dur_w / max(60.0, rem_total_dur)))
                            remaining_for_item = max(300.0, (MAX_JOB_BUDGET_SEC - elapsed_total) * budget_share)
                            probe_est = estimate_via_sample(
                                src_path, info, config, item_out_dir,
                                remaining_budget_sec=remaining_for_item,
                                bunkr_max_bytes=bunkr_max_bytes,
                            )
                            current_probe_est: dict[str, Any] | None = (
                                {
                                    "estTimeSec": probe_est["estTimeSec"],
                                    "estSizeBytes": probe_est["estSizeBytes"],
                                    "sampleFps": probe_est["sampleFps"],
                                    "sampleSpeed": probe_est["sampleSpeed"],
                                    "adjustedPreset": probe_est.get("adjustedPreset"),
                                    "reason": probe_est.get("reason"),
                                    "fileIndex": idx,
                                    "fileName": item_base,
                                    "inputBytes": in_size,
                                    "durationSec": round(item_dur, 2) if item_dur > 0 else None,
                                }
                                if probe_est.get("estTimeSec", 0) > 0
                                else None
                            )
                            if first_probe_est is None and current_probe_est is not None:
                                first_probe_est = current_probe_est
                            if probe_est.get("reason"):
                                warnings.append(probe_est["reason"])

                            _last_seed_poll = [0.0]
                            _last_seed_tag = [""]
                            _sample_est_bytes = int((current_probe_est or {}).get("estSizeBytes") or 0)
                            _sample_est_time = int((current_probe_est or {}).get("estTimeSec") or 0)

                            def _enc_progress(
                                pct: float,
                                spd: str,
                                eta: int | None,
                                live: dict[str, Any] | None = None,
                            ) -> None:
                                overall = item_start_pct + (pct / 100.0) * (item_span * 0.78)
                                eff_spd = spd or ""
                                seed_s = runtime_ctx.get("torrent_seeding_session")
                                if seed_s is not None:
                                    now_m = time.monotonic()
                                    if now_m - _last_seed_poll[0] >= 25.0:
                                        _last_seed_poll[0] = now_m
                                        try:
                                            st = seed_s.get_stats()
                                            runtime_ctx["torrent_stats"] = st
                                            up_b = int(st.get("uploadedBytes") or 0)
                                            if up_b >= 1_048_576:
                                                up_txt = f"{up_b / 1_073_741_824:.2f} GB" if up_b >= 1_073_741_824 else f"{up_b / 1_048_576:.0f} MB"
                                                _last_seed_tag[0] = f"↑{up_txt} seeded"
                                            else:
                                                _last_seed_tag[0] = ""
                                        except Exception:
                                            pass
                                    if _last_seed_tag[0]:
                                        eff_spd = f"{eff_spd} · {_last_seed_tag[0]}" if eff_spd else _last_seed_tag[0]

                                live_extra: dict[str, Any] | None = None
                                if live and not live.get("isPass1"):
                                    frac = float(live.get("frac") or 0.0)
                                    written_b = int(live.get("writtenBytes") or 0)
                                    elapsed_enc = int(live.get("elapsedSec") or 0)
                                    live_kbps = int(live.get("liveBitrateKbps") or 0)
                                    if frac >= 0.05 and written_b >= 1_000_000:
                                        raw_proj_b = int(written_b / frac)
                                        blend_w = min(1.0, max(0.0, (frac - 0.05) / 0.20))
                                        proj_b = (
                                            int(_sample_est_bytes * (1.0 - blend_w) + raw_proj_b * blend_w)
                                            if _sample_est_bytes > 0
                                            else raw_proj_b
                                        )
                                        proj_t = (
                                            int(elapsed_enc + eta)
                                            if (eta is not None and elapsed_enc >= 15)
                                            else _sample_est_time
                                        )
                                        base_pe = dict(current_probe_est or {})
                                        base_pe.update(
                                            {
                                                "estSizeBytes": proj_b,
                                                "estTimeSec": proj_t,
                                                "writtenBytes": written_b,
                                                "liveBitrateKbps": live_kbps if live_kbps > 0 else None,
                                                "isLive": True,
                                                "fileIndex": idx,
                                                "fileName": item_base,
                                                "inputBytes": in_size,
                                                "durationSec": round(item_dur, 2) if item_dur > 0 else None,
                                            }
                                        )
                                        live_extra = {"probe_est": base_pe}

                                client.progress(
                                    "encoding",
                                    f"Encoding {idx}/{total_items} ({pct:.1f}%)",
                                    overall,
                                    speed_text=eff_spd or None,
                                    eta_sec=eta,
                                    current_file_index=idx,
                                    total_files_count=total_items,
                                    extra=live_extra,
                                )

                            client.progress(
                                "encoding",
                                f"Encoding video {idx}/{total_items}...",
                                item_start_pct + 0.5,
                                current_file_index=idx,
                                total_files_count=total_items,
                                extra={
                                    "duration_sec": round(total_duration_sec, 2),
                                    "input_info": current_input_info or first_input_info,
                                    "probe_est": current_probe_est or first_probe_est,
                                },
                                force=True,
                            )

                            out_path, out_info, skipped_reencode = encode_video(
                                input_path=src_path,
                                out_dir=item_out_dir,
                                base_name=item_base,
                                info=info,
                                config=config,
                                probe_est=probe_est,
                                bunkr_max_bytes=bunkr_max_bytes,
                                progress_cb=_enc_progress,
                            )
                            item_out_w = int(out_info.get("width") or info.get("width") or 0)
                            item_out_h = int(out_info.get("height") or info.get("height") or 0)
                            if first_output_info is None:
                                first_output_info = {
                                    "codec": out_info.get("codec"),
                                    "width": out_info.get("width"),
                                    "height": out_info.get("height"),
                                    "fps": out_info.get("fps"),
                                    "bitrateKbps": out_info.get("bitrateKbps"),
                                    "pixFmt": out_info.get("pixFmt"),
                                    "audioCodec": out_info.get("audioCodec"),
                                    "audioChannels": out_info.get("audioChannels"),
                                    "audioBitrateKbps": out_info.get("audioBitrateKbps"),
                                    "encoderPresetUsed": out_info.get("encoderPresetUsed"),
                                    "autoAdjustedReason": out_info.get("autoAdjustedReason"),
                                    "uploadedOriginal": out_info.get("uploadedOriginal"),
                                }

                            if os.path.getsize(out_path) > bunkr_max_bytes:
                                client.progress(
                                    "splitting",
                                    f"Fitting file {idx}/{total_items} under Bunkr limit...",
                                    item_start_pct + item_span * 0.79,
                                    force=True,
                                )
                                files_to_upload = enforce_size_limit(
                                    out_path, src_path, info, config, item_out_dir, item_base,
                                    bunkr_max_bytes=bunkr_max_bytes,
                                    already_capped=bool(probe_est.get("forceTargetMaxBytes")),
                                    progress_cb=_enc_progress,
                                )
                            else:
                                files_to_upload = [out_path]

                            # Free raw input right away unless keeping final wave alive for private seeding
                            seed_sess = runtime_ctx.get("torrent_seeding_session")
                            keep_for_seeding = (
                                allow_keep_seeding
                                and seed_sess is not None
                                and shutil.disk_usage(work_dir).free >= 5_000_000_000
                            )
                            if not keep_for_seeding and allow_keep_seeding and seed_sess is not None:
                                try:
                                    runtime_ctx["torrent_stats"] = seed_sess.close(delete_data=False)
                                except Exception:
                                    pass
                                runtime_ctx.pop("torrent_seeding_session", None)
                            if not keep_for_seeding and not defer_raw_delete:
                                try:
                                    os.remove(src_path)
                                except OSError:
                                    pass
                        except SkipEncodeRequestedError as skip_req:
                            log_info(
                                f"[encode] skip-encode requested mid-job (delivery={skip_req.delivery_override or delivery}); "
                                "stopping FFmpeg and uploading original raw file"
                            )
                            shutil.rmtree(item_out_dir, ignore_errors=True)
                            os.makedirs(item_out_dir, exist_ok=True)
                            _apply_skip_encode_delivery(skip_req.delivery_override, skip_req.recipients_override)
                            effective_should_encode = False
                            files_to_upload = []

                    # If Send Raw switched destination to Telegram mid-job after initial probe, generate contact sheet now if missing
                    if wants_telegram and is_vid_item and not item_sheet_path and not pack_all_zip and os.path.isfile(src_path):
                        item_sheet_path = _maybe_upload_preview(
                            src_path,
                            item_dur,
                            file_size_bytes=in_size,
                            allow_small_stub=True,
                            save_sheet_path=os.path.join(item_out_dir, "tg_sheet.jpg"),
                        )

                    if not effective_should_encode:
                        # Direct Leech (No Compression), Mid-Encode Send Raw, or Non-Video passthrough upload
                        skipped_reencode = True
                        is_vid_raw = is_video_file(src_path)
                        if info:
                            item_out_w = int(info.get("width") or 0)
                            item_out_h = int(info.get("height") or 0)
                            if first_output_info is None and is_vid_raw:
                                first_output_info = {
                                    "codec": info.get("codec"),
                                    "width": info.get("width"),
                                    "height": info.get("height"),
                                    "fps": info.get("fps"),
                                    "bitrateKbps": info.get("bitrateKbps"),
                                    "pixFmt": info.get("pixFmt"),
                                    "audioCodec": info.get("audioCodec"),
                                    "audioChannels": info.get("audioChannels"),
                                    "audioBitrateKbps": info.get("audioBitrateKbps"),
                                    "uploadedOriginal": True,
                                }
                        if in_size > bunkr_max_bytes:
                            if not disk_cleaned and (in_size + 2_000_000_000) > shutil.disk_usage(work_dir).free:
                                disk_cleaned, _ = ensure_space(
                                    in_size, work_dir=work_dir, audio_only=True, already_cleaned=disk_cleaned, on_cleanup_start=_on_cleanup
                                )
                            # Prefer split .zip so extraction produces one single untouched video file
                            split_policy = (
                                "split_video"
                                if (is_vid_raw and config.get("overLimitPolicy") == "split_video")
                                else "split_zip"
                            )
                            split_lbl = (
                                f"Packing split .zip {idx}/{total_items} under upload limit..."
                                if split_policy == "split_zip"
                                else f"Splitting raw file {idx}/{total_items} under upload limit..."
                            )
                            client.progress(
                                "splitting",
                                split_lbl,
                                item_start_pct + item_span * 0.25,
                                current_file_index=idx,
                                total_files_count=total_items,
                                force=True,
                            )
                            files_to_upload = enforce_size_limit(
                                src_path,
                                None,
                                info or {},
                                {**config, "overLimitPolicy": split_policy},
                                item_out_dir,
                                item_base,
                                bunkr_max_bytes=bunkr_max_bytes,
                                already_capped=True,
                                delete_source=False,
                            )
                        else:
                            files_to_upload = [src_path]

                    # Phase 1: Upload all part(s) of this item to Bunkr (or private GitHub Release fallback) first,
                    # then send all part(s) to Telegram in Phase 2 so Bunkr albums complete without waiting on slow TG uploads.
                    part_total = len(files_to_upload)
                    if wants_bunkr and not bunkr_online and bunkr is not None:
                        # If Bunkr failed preflight earlier, re-check once right before upload — it often recovers during long encodes!
                        try:
                            bunkr.check_health()
                            bunkr.get_upload_node()
                            bunkr_max_bytes = bunkr.max_size_bytes
                            bunkr_online = True
                            log_info("[bunkr] recovered before upload — uploading directly to Bunkr!")
                        except Exception:
                            bunkr_online = False

                    bunkr_frac_span = 0.10 if (wants_bunkr and wants_telegram) else 0.19
                    for p_idx, up_path in enumerate(files_to_upload, start=1):
                        up_size = os.path.getsize(up_path)
                        total_output_bytes += up_size
                        if not effective_should_encode and part_total == 1 and (mapped_name or disambig_name or (custom_name and not is_gen_temp)):
                            _, orig_ext = _split_ext_compound(orig_name)
                            chosen = mapped_name or disambig_name or (custom_name if total_items == 1 else f"{custom_name}_{idx:02d}")
                            if orig_ext and not chosen.lower().endswith(orig_ext.lower()):
                                chosen = f"{chosen}{orig_ext}"
                            up_name = sanitize_filename(chosen)
                        else:
                            up_name = sanitize_filename(os.path.basename(up_path))
                        mask_value(up_name)

                        _sync_live_destination(force=True)
                        if live_renamed_name:
                            up_name = _apply_live_custom_name(up_name, live_renamed_name, idx, total_items, p_idx, part_total)
                            mask_value(up_name)

                        part_suf = f" · part {p_idx}/{part_total}" if part_total > 1 else ""
                        up_base_pct = item_start_pct + item_span * (0.80 + bunkr_frac_span * ((p_idx - 1) / part_total))
                        up_part_span = item_span * bunkr_frac_span / part_total

                        def _up_progress(
                            done_b: int,
                            tot_b: int,
                            c_idx: int,
                            c_tot: int,
                            mbps: float,
                            _ub: float = up_base_pct,
                            _us: float = up_part_span,
                            _ps: str = part_suf,
                        ) -> None:
                            nonlocal max_upload_pct_reported
                            frac = done_b / max(1, tot_b)
                            pct = _ub + frac * _us
                            if pct > max_upload_pct_reported:
                                max_upload_pct_reported = pct
                            eta_s = int((tot_b - done_b) / max(1.0, mbps * 1_000_000)) if mbps > 0.05 else None
                            up_pct = min(100.0, max(0.0, frac * 100.0))
                            up_lbl = (
                                f"Uploading to Bunkr {idx}/{total_items}{_ps} · chunk {c_idx}/{c_tot} ({up_pct:.0f}%)"
                                if c_tot > 1
                                else f"Uploading to Bunkr {idx}/{total_items}{_ps} ({up_pct:.0f}%)"
                            )
                            client.progress(
                                "uploading",
                                up_lbl,
                                pct,
                                speed_text=f"{mbps:.1f} MB/s",
                                eta_sec=eta_s,
                                current_file_index=idx,
                                total_files_count=total_items,
                            )

                        up_result: dict[str, Any] | None = None
                        dest_used = "bunkr" if wants_bunkr else "telegram"
                        bunkr_file_url: str | None = None
                        record_ref: dict[str, Any] | None = None
                        record_idx: int | None = None

                        if wants_bunkr:
                            if up_base_pct > max_upload_pct_reported:
                                max_upload_pct_reported = up_base_pct
                            if bunkr_online and bunkr is not None:
                                client.progress(
                                    "uploading",
                                    f"Uploading to Bunkr {idx}/{total_items}{part_suf}...",
                                    up_base_pct,
                                    current_file_index=idx,
                                    total_files_count=total_items,
                                    force=True,
                                )
                                try:
                                    up_result = bunkr.upload_file(
                                        up_path,
                                        album_id=album_id,
                                        chunk_mb=chunk_mb,
                                        display_name=up_name,
                                        progress_cb=_up_progress,
                                    )
                                    bunkr_file_url = up_result["url"]
                                except JobCancelledError:
                                    raise
                                except Exception as exc:
                                    if fallback_allowed:
                                        bunkr_online = False
                                        warnings.append(f"Bunkr upload failed ({exc}); saved to private GitHub Release for auto-transfer.")
                                        dest_used = "github_release"
                                        used_destination = "github_release"
                                        client.progress(
                                            "uploading",
                                            f"Saving to private cache {idx}/{total_items}{part_suf}...",
                                            up_base_pct,
                                            current_file_index=idx,
                                            total_files_count=total_items,
                                            force=True,
                                        )
                                        release_tag, fallback_repo, fallback_release_id, rel_items = _upload_to_github_release(
                                            [up_path],
                                            job_id,
                                            job_title,
                                            display_names=[up_name],
                                            idx_prefix=f"i{idx:02d}_p{p_idx:02d}",
                                        )
                                        up_result = rel_items[0]
                                        fallback_assets.append({
                                            "assetId": up_result["asset_id"],
                                            "assetName": up_result["asset_name"],
                                            "displayName": up_name,
                                            "originalName": orig_name,
                                            "size": up_size,
                                            "partIndex": p_idx,
                                            "partTotal": part_total,
                                            "inputSizeBytes": in_size if p_idx == 1 else None,
                                            "durationSec": round(item_dur, 2) if item_dur > 0 else None,
                                            "skippedReencode": 1 if skipped_reencode else 0,
                                            "fallbackUrl": up_result["url"],
                                        })
                                    else:
                                        raise
                            else:
                                dest_used = "github_release"
                                used_destination = "github_release"
                                client.progress(
                                    "uploading",
                                    f"Saving to private cache {idx}/{total_items}{part_suf}...",
                                    up_base_pct,
                                    current_file_index=idx,
                                    total_files_count=total_items,
                                    force=True,
                                )
                                release_tag, fallback_repo, fallback_release_id, rel_items = _upload_to_github_release(
                                    [up_path],
                                    job_id,
                                    job_title,
                                    display_names=[up_name],
                                    idx_prefix=f"i{idx:02d}_p{p_idx:02d}",
                                )
                                up_result = rel_items[0]
                                fallback_assets.append({
                                    "assetId": up_result["asset_id"],
                                    "assetName": up_result["asset_name"],
                                    "displayName": up_name,
                                    "originalName": orig_name,
                                    "size": up_size,
                                    "partIndex": p_idx,
                                    "partTotal": part_total,
                                    "inputSizeBytes": in_size if p_idx == 1 else None,
                                    "durationSec": round(item_dur, 2) if item_dur > 0 else None,
                                    "skippedReencode": 1 if skipped_reencode else 0,
                                    "fallbackUrl": up_result["url"],
                                })

                            assert up_result is not None
                            mask_url(up_result["url"])
                            mask_path(up_result.get("name"))
                            record_idx = len(uploaded_records)
                            record_ref = {
                                "file_name": up_result["name"],
                                "original_name": orig_name,
                                "input_size_bytes": in_size if p_idx == 1 else None,
                                "output_size_bytes": up_size,
                                "duration_sec": round(item_dur, 2) if item_dur > 0 else None,
                                "url": up_result["url"],
                                "album_url": album_url if dest_used == "bunkr" else None,
                                "destination": dest_used,
                                "part_index": p_idx,
                                "part_total": part_total,
                                "skipped_reencode": 1 if skipped_reencode else 0,
                            }
                            uploaded_records.append(record_ref)

                        pending_tg_deliveries.append({
                            "up_path": up_path,
                            "up_name": up_name,
                            "up_size": up_size,
                            "orig_name": orig_name,
                            "in_size": in_size,
                            "item_dur": item_dur,
                            "item_out_w": item_out_w,
                            "item_out_h": item_out_h,
                            "idx": idx,
                            "total_items": total_items,
                            "p_idx": p_idx,
                            "part_total": part_total,
                            "bunkr_file_url": bunkr_file_url,
                            "item_sheet_path": item_sheet_path,
                            "src_path": src_path,
                            "is_vid_item": is_vid_item,
                            "is_gen_temp": is_gen_temp,
                            "item_out_dir": item_out_dir,
                            "skipped_reencode": skipped_reencode,
                            "record_ref": record_ref,
                            "record_idx": record_idx,
                            "dest_used": dest_used,
                        })

                    # Re-sync after all parts of this item finished Bunkr so mid-upload "Send to Telegram" runs off local disk!
                    _sync_live_destination(force=True)
                    has_next_item = local_i < len(work_queue)
                    next_will_encode = has_next_item and bool(work_queue[local_i][1]) and not skip_encode_active
                    created_split_copies = any(p != src_path for p in files_to_upload)
                    can_defer_tg = (
                        wants_bunkr
                        and has_next_item
                        and not next_will_encode
                        and (not created_split_copies or shutil.disk_usage(work_dir).free >= 10_000_000_000)
                    )
                    if not can_defer_tg:
                        _flush_pending_telegram(force_sync=False)

                    # Ensure item_out_dir is removed if nothing was queued for this item (e.g. empty files_to_upload)
                    if not files_to_upload:
                        if is_gen_temp and os.path.isfile(src_path):
                            try:
                                os.remove(src_path)
                            except OSError:
                                pass
                        shutil.rmtree(item_out_dir, ignore_errors=True)

                _flush_pending_telegram(force_sync=True)
            finally:
                while pending_tg_deliveries:
                    done_entry = pending_tg_deliveries.pop(0)
                    _cleanup_entry_files(done_entry, pending_tg_deliveries)

        # 4. Download & process source (Seedbox pull, storage-aware streaming waves, or direct download)
        if use_seedbox and seedbox_cfg:
            from seedbox_io import pull_seedbox_files, wait_for_seedbox_files

            raw_dir = os.path.join(work_dir, "raw")
            os.makedirs(raw_dir, exist_ok=True)
            sb_label = str(seedbox_cfg.get("label") or "Seedbox")
            sel_paths_raw = config.get("seedboxSelectedPaths")
            sel_paths = [str(p) for p in sel_paths_raw] if isinstance(sel_paths_raw, list) else None

            client.progress(
                "downloading",
                f"Checking files on {sb_label}...",
                12.0,
                extra={"disk_cleaned": disk_cleaned, "input_size_bytes": est_input_bytes},
                force=True,
            )

            def _sb_wait_cb(pct: float, spd: str | None, eta: int | None, lbl: str | None) -> None:
                mapped = 12.0 + (pct / 100.0) * 9.0  # 12% -> 21%
                client.progress("downloading", lbl or f"{sb_label}: Downloading ({pct:.0f}%)", mapped, speed_text=spd, eta_sec=eta)

            assigned_files, sb_save_path, sb_stats = wait_for_seedbox_files(
                sb_cfg=seedbox_cfg,
                torrent_hash=seedbox_hash,
                selected_files=selected_files,
                selected_paths=sel_paths,
                progress_cb=_sb_wait_cb,
                cancel_check=client.check_cancelled,
            )
            runtime_ctx["torrent_stats"] = sb_stats

            # Partition assigned files into SSD-safe pull waves when a huge batch (>18 GB) runs on 1 runner
            sb_total_b = sum(int(f.get("size") or 0) for f in assigned_files)
            sb_wave_cap = 22 * 1024 ** 3 if pack_all_zip else (18 * 1024 ** 3 if no_compress else 12 * 1024 ** 3)
            sb_waves: list[list[dict[str, Any]]] = []
            if len(assigned_files) <= 1 or sb_total_b <= sb_wave_cap or pack_all_zip:
                sb_waves = [assigned_files]
            else:
                cur_w: list[dict[str, Any]] = []
                cur_wb = 0
                wave_lim = 12 * 1024 ** 3 if no_compress else 8 * 1024 ** 3
                for af in assigned_files:
                    asz = int(af.get("size") or 0)
                    if cur_w and cur_wb + asz > wave_lim:
                        sb_waves.append(cur_w)
                        cur_w = []
                        cur_wb = 0
                    cur_w.append(af)
                    cur_wb += asz
                if cur_w:
                    sb_waves.append(cur_w)

            # Populate duplicate basename set across full assigned list so multi-disc VOBs never collide across waves
            _sb_seen: set[str] = set()
            for _af in assigned_files:
                _bn = os.path.basename(str(_af.get("name") or "").replace("\\", "/")).lower()
                if _bn in _sb_seen:
                    torrent_dup_basenames.add(_bn)
                elif _bn:
                    _sb_seen.add(_bn)

            total_sb_waves = len(sb_waves)
            total_sb_planned = len(assigned_files)
            wave_pct_base = 21.0
            wave_pct_total = 77.0
            for sw_i, sw_files in enumerate(sb_waves, start=1):
                if sw_i > 1:
                    remaining_s = MAX_JOB_BUDGET_SEC - (time.monotonic() - started_at)
                    if remaining_s < 15 * 60:
                        warnings.append(
                            f"Stopped before pull wave {sw_i}/{total_sb_waves} to stay safely inside GitHub's 6h limit — "
                            "re-pick remaining files from 'From Seedbox' (completed ones are tagged Done)."
                        )
                        break

                sw_bytes = sum(int(f.get("size") or 0) for f in sw_files)
                need_sw = int(sw_bytes * (2.2 if (not no_compress or pack_all_zip) else 1.4)) + 3_000_000_000
                if not disk_cleaned and need_sw > shutil.disk_usage(work_dir).free:
                    disk_cleaned, _ = ensure_space(
                        sw_bytes, work_dir=work_dir, is_archive=pack_all_zip, audio_only=audio_only, already_cleaned=disk_cleaned, on_cleanup_start=_on_cleanup
                    )

                sw_span = wave_pct_total * (max(1, sw_bytes) / max(1, sb_total_b))
                sw_base = wave_pct_base
                wave_pct_base += sw_span
                pull_span = sw_span * (0.35 if no_compress else 0.16)
                proc_base = sw_base + pull_span
                proc_span = sw_span - pull_span

                def _sb_pull_cb(pct: float, spd: str | None, eta: int | None, lbl: str | None, _b: float = sw_base, _s: float = pull_span) -> None:
                    client.progress("downloading", lbl or f"Pulling from {sb_label} ({pct:.0f}%)", _b + (pct / 100.0) * _s, speed_text=spd, eta_sec=eta)

                local_files, used_tr = pull_seedbox_files(
                    sb_cfg=seedbox_cfg,
                    assigned_files=sw_files,
                    save_path=sb_save_path,
                    raw_dir=raw_dir,
                    progress_cb=_sb_pull_cb,
                    cancel_check=client.check_cancelled,
                )
                sb_stats["route"] = used_tr
                sb_stats["seedboxTransport"] = used_tr
                runtime_ctx["torrent_stats"] = sb_stats

                sw_bundle = os.path.join(work_dir, f"sb_bundle_{sw_i}")
                sw_suf = f"_part{sw_i:02d}" if (pack_all_zip and total_sb_waves > 1) else ""
                wq = _build_work_queue(local_files, sw_bundle, raw_root=raw_dir, wave_suffix=sw_suf)
                delta = len(local_files) - len(wq)
                if delta != 0:
                    total_sb_planned = max(global_item_counter + len(wq), total_sb_planned - delta)
                if wq:
                    _process_work_queue(
                        wq,
                        pct_base=proc_base,
                        pct_span=proc_span,
                        total_planned_items=total_sb_planned,
                        allow_keep_seeding=False,
                        defer_raw_delete=False,
                    )
                shutil.rmtree(sw_bundle, ignore_errors=True)
                for lf in local_files:
                    try:
                        if os.path.isfile(lf):
                            os.remove(lf)
                    except OSError:
                        pass

            if not uploaded_records:
                raise RuntimeError("No downloadable files were uploaded from the Seedbox selection.")
        elif use_streaming_waves:
            from torrent_io import open_torrent_wave_session

            raw_dir = os.path.join(work_dir, "raw")
            os.makedirs(raw_dir, exist_ok=True)
            is_priv = bool(t_meta.get("is_private")) if t_meta else False
            use_warp = bool(config.get("torrentWarp", True))
            total_waves = len(planned_waves)
            total_planned = sum(len(w["files"]) for w in planned_waves)
            log_info(
                f"[torrent] starting storage-aware streaming mode: {total_waves} waves, {total_planned} files "
                f"(no_compress={no_compress}, bundle_non_video={bundle_non_video}, warp={use_warp})"
            )

            def _init_cb(pct: float, spd: str | None, eta: int | None, lbl: str | None) -> None:
                client.progress("downloading", lbl or "Preparing WARP & torrent session...", 12.0, speed_text=spd, eta_sec=eta)

            wave_sess = open_torrent_wave_session(
                target=cached_torrent_path or url,
                out_dir=raw_dir,
                work_dir=work_dir,
                is_private=is_priv,
                known_secrets=t_known_secrets,
                keep_private_seeding=is_priv,
                use_warp=use_warp,
                progress_cb=_init_cb,
                cancel_check=client.check_cancelled,
            )
            runtime_ctx["torrent_seeding_session"] = wave_sess
            # Weight wave progress by actual byte size (with a small floor so tiny waves still move visibly)
            total_w_bytes = sum(max(1, int(w.get("bytes") or 0)) for w in planned_waves)
            raw_weights = [max(0.03, max(1, int(w.get("bytes") or 0)) / max(1, total_w_bytes)) for w in planned_waves]
            w_sum = sum(raw_weights) or 1.0
            wave_spans = [86.0 * (rw / w_sum) for rw in raw_weights]
            cur_w_base = 12.0

            for w_idx, wave in enumerate(planned_waves, start=1):
                if w_idx > 1:
                    remaining_s = MAX_JOB_BUDGET_SEC - (time.monotonic() - started_at)
                    if remaining_s < 18 * 60:
                        warnings.append(
                            f"Stopped before wave {w_idx}/{total_waves} to stay safely inside GitHub's 6h runner limit — "
                            f"re-upload the torrent to continue remaining files (completed ones are auto-tagged Done)."
                        )
                        break

                # Ensure SSD headroom for this wave before downloading
                w_bytes = int(wave.get("bytes") or 0)
                need_w = int(w_bytes * (2.2 if (not no_compress or pack_all_zip) else 1.4)) + 3_000_000_000
                if not disk_cleaned and need_w > shutil.disk_usage(work_dir).free:
                    disk_cleaned, _ = ensure_space(
                        w_bytes, work_dir=work_dir, is_archive=pack_all_zip, audio_only=audio_only, already_cleaned=disk_cleaned, on_cleanup_start=_on_cleanup
                    )

                wave_span = wave_spans[w_idx - 1]
                w_base = cur_w_base
                cur_w_base += wave_span
                dl_span = wave_span * (0.45 if no_compress else 0.24)
                proc_base = w_base + dl_span
                proc_span = wave_span - dl_span

                def _wave_dl_cb(pct: float, spd: str | None, eta: int | None, lbl: str | None, _wb: float = w_base, _ds: float = dl_span, _wi: int = w_idx) -> None:
                    client.progress(
                        "downloading",
                        lbl or f"Wave {_wi}/{total_waves} downloading ({pct:.0f}%)",
                        _wb + (pct / 100.0) * _ds,
                        speed_text=spd,
                        eta_sec=eta,
                        current_file_index=max(1, global_item_counter + 1),
                        total_files_count=total_planned,
                    )

                wave_paths = wave_sess.download_selection(
                    wanted_1based=wave["ids"],
                    progress_cb=_wave_dl_cb,
                    cancel_check=client.check_cancelled,
                    label_prefix=f"Wave {w_idx}/{total_waves}",
                )
                runtime_ctx["torrent_stats"] = wave_sess.get_stats()
                is_last_wave = w_idx == total_waves
                if is_last_wave and is_priv:
                    wave_sess.seeding_started_at = time.monotonic()

                w_bundle_dir = os.path.join(work_dir, f"wave_bundle_{w_idx}")
                w_suf = f"_wave{w_idx:02d}" if (pack_all_zip and total_waves > 1) else ""
                wq = _build_work_queue(wave_paths, w_bundle_dir, raw_root=raw_dir, wave_suffix=w_suf)
                # Keep total_planned accurate when bundling collapses many files into 1..N .zip parts
                delta = len(wave_paths) - len(wq)
                if delta != 0:
                    total_planned = max(global_item_counter + len(wq), total_planned - delta)
                if wq:
                    _process_work_queue(
                        wq,
                        pct_base=proc_base,
                        pct_span=proc_span,
                        total_planned_items=total_planned,
                        allow_keep_seeding=is_last_wave,
                        defer_raw_delete=(not is_last_wave),
                    )
                shutil.rmtree(w_bundle_dir, ignore_errors=True)

                # Immediately reclaim SSD from completed wave before starting the next big episode/file!
                if not is_last_wave:
                    wave_sess.release_wave_files(wave["ids"], wave_paths)

            if not uploaded_records:
                raise RuntimeError("No downloadable files were uploaded from the selected torrent waves.")
        else:
            client.progress(
                "downloading", f"Downloading source ({source_type})...", 12.0,
                extra={"disk_cleaned": disk_cleaned, "input_size_bytes": est_input_bytes},
                force=True,
            )

            def _dl_progress(pct: float, speed: str | None, eta: int | None, custom_label: str | None) -> None:
                mapped = 12.0 + (pct / 100.0) * 18.0  # 12% -> 30%
                client.progress(
                    "downloading",
                    custom_label or f"Downloading ({pct:.0f}%)",
                    mapped,
                    speed_text=speed,
                    eta_sec=eta,
                )

            local_files = download_source(
                url=url,
                source_type=source_type,
                work_dir=work_dir,
                config=config,
                cookies_text=cookies_text,
                selected_files=selected_files,
                cached_torrent_path=cached_torrent_path,
                progress_cb=_dl_progress,
                tg_meta=tg_meta,
                webhook_client=client,
                runtime_ctx=runtime_ctx,
                source_urls=source_urls if len(source_urls) > 1 else None,
                source_file_names=source_file_names if len(source_urls) > 1 else None,
                archive_password=archive_password,
            )

            single_bundle_dir = os.path.join(work_dir, "bundle_single")
            work_queue = _build_work_queue(local_files, single_bundle_dir, raw_root=os.path.join(work_dir, "raw"))
            if not work_queue:
                raise RuntimeError("No video or uploadable files were found in the downloaded source.")
            _process_work_queue(
                work_queue,
                pct_base=30.0,
                pct_span=68.0,
                total_planned_items=len(work_queue),
                allow_keep_seeding=True,
            )
            shutil.rmtree(single_bundle_dir, ignore_errors=True)

        # Finalize any active background torrent seeding BEFORE reporting completion so final seeded bytes & ratio are saved
        seed_sess_end = runtime_ctx.pop("torrent_seeding_session", None)
        if seed_sess_end is not None:
            try:
                runtime_ctx["torrent_stats"] = seed_sess_end.close(delete_data=False)
            except Exception:
                pass
        t_stats_final = runtime_ctx.get("torrent_stats")
        if isinstance(t_stats_final, dict) and t_stats_final:
            if first_output_info is None:
                first_output_info = {}
            first_output_info["torrentUploadedBytes"] = int(t_stats_final.get("uploadedBytes") or 0)
            first_output_info["torrentDownloadedBytes"] = int(t_stats_final.get("downloadedBytes") or 0)
            first_output_info["torrentRatio"] = float(t_stats_final.get("ratio") or 0.0)
            first_output_info["torrentSeedingSec"] = int(t_stats_final.get("seedingSec") or 0)
            first_output_info["torrentPrivate"] = bool(t_stats_final.get("isPrivate", False))
            if t_stats_final.get("route"):
                first_output_info["torrentRoute"] = str(t_stats_final["route"])
            if t_stats_final.get("seedboxTransport"):
                first_output_info["seedboxTransport"] = str(t_stats_final["seedboxTransport"])

        duration_wall = int(time.monotonic() - started_at)
        saved_pct = (
            ((total_input_bytes - total_output_bytes) / total_input_bytes) * 100.0
            if total_input_bytes > 0 else 0.0
        )
        if is_public_repo():
            print(
                f"[done] files={len(uploaded_records)} "
                f"in={total_input_bytes/1_000_000:.1f}MB out={total_output_bytes/1_000_000:.1f}MB "
                f"saved={saved_pct:.1f}% wall={duration_wall}s",
                flush=True,
            )
        else:
            print(
                f"[done] files={len(uploaded_records)} "
                f"in={total_input_bytes/1_000_000:.1f}MB out={total_output_bytes/1_000_000:.1f}MB "
                f"saved={saved_pct:.1f}% wall={duration_wall}s dest={used_destination}",
                flush=True,
            )

        if fallback_assets:
            used_destination = "github_release"

        client.complete({
            "status": "completed",
            "stage_label": f"Completed ({len(uploaded_records)} file{'s' if len(uploaded_records) != 1 else ''})",
            "progress_pct": 100.0,
            "disk_cleaned": disk_cleaned,
            "runner_cores": cores,
            "input_size_bytes": total_input_bytes,
            "output_size_bytes": total_output_bytes,
            "duration_sec": round(total_duration_sec, 2) if total_duration_sec > 0 else None,
            "input_info": first_input_info,
            "output_info": first_output_info,
            "probe_est": first_probe_est,
            "destination": used_destination,
            "telegram_delivered": telegram_delivered_count > 0 and telegram_delivered_count == len(uploaded_records),
            "telegram_delivered_msgs": telegram_delivered_msgs,
            "delivered_recipients": sorted(delivered_recipients_set),
            "release_tag": release_tag,
            "fallback_release": (
                {
                    "repo": fallback_repo,
                    "release_tag": release_tag,
                    "release_id": fallback_release_id,
                    "assets": fallback_assets,
                }
                if fallback_assets and release_tag
                else None
            ),
            "album_id": album_id,
            "album_name": album_name,
            "album_url": album_url,
            "album_synced": True,
            "gh_duration_sec": duration_wall,
            "warnings": warnings,
            "files": uploaded_records,
        })
        return 0

    except JobCancelledError:
        print(f"[job] id={job_id} cancelled by user; exiting cleanly without stopping sibling runners.", flush=True)
        return 0
    except Exception as exc:
        err = str(exc).strip() or exc.__class__.__name__
        try:
            from torrent_io import scrub_tracker_secrets

            err = scrub_tracker_secrets(err)
        except Exception:
            pass
        if seedbox_secrets:
            try:
                from seedbox_io import scrub_seedbox_secrets

                err = scrub_seedbox_secrets(err, seedbox_secrets)
            except Exception:
                pass
        is_priv = os.environ.get("REPO_IS_PRIVATE", "true").strip().lower() != "false"
        if is_priv:
            print(f"[error] {err}", flush=True)
            traceback.print_exc()
        else:
            print(f"[error] job failed ({exc.__class__.__name__}); details sent to dashboard.", flush=True)
        seed_sess_err = runtime_ctx.pop("torrent_seeding_session", None)
        if seed_sess_err is not None:
            try:
                runtime_ctx["torrent_stats"] = seed_sess_err.close(delete_data=False)
            except Exception:
                pass
        fail_out_info: dict[str, Any] | None = None
        t_stats_err = runtime_ctx.get("torrent_stats")
        if isinstance(t_stats_err, dict) and t_stats_err:
            fail_out_info = {
                "torrentUploadedBytes": int(t_stats_err.get("uploadedBytes") or 0),
                "torrentDownloadedBytes": int(t_stats_err.get("downloadedBytes") or 0),
                "torrentRatio": float(t_stats_err.get("ratio") or 0.0),
                "torrentSeedingSec": int(t_stats_err.get("seedingSec") or 0),
                "torrentPrivate": bool(t_stats_err.get("isPrivate", False)),
                "torrentRoute": str(t_stats_err.get("route") or ""),
            }
        client.complete({
            "status": "failed",
            "stage_label": "Failed",
            "disk_cleaned": disk_cleaned,
            "runner_cores": cores,
            "output_info": fail_out_info,
            "gh_duration_sec": int(time.monotonic() - started_at),
            "warnings": warnings,
            "error_message": err[:800],
        })
        return 1
    finally:
        seed_sess = runtime_ctx.pop("torrent_seeding_session", None)
        if seed_sess is not None:
            try:
                seed_sess.close(delete_data=False)
            except Exception:
                pass
        shutil.rmtree(work_dir, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Task Runner")
    parser.add_argument("--mode", choices=["run", "check", "compress", "inspect"], required=True)
    parser.add_argument("--job-id", required=True)
    args = parser.parse_args()

    base_url = (os.environ.get("WEBHOOK_BASE_URL") or "").strip()
    webhook_secret = (os.environ.get("WEBHOOK_SECRET") or "").strip()
    payload_secret = (os.environ.get("PAYLOAD_SECRET") or "").strip()
    if not base_url or not webhook_secret or not payload_secret:
        print("FATAL: Missing WEBHOOK_BASE_URL, WEBHOOK_SECRET, or PAYLOAD_SECRET", file=sys.stderr)
        return 2
    mask_url(base_url)

    run_id_raw = os.environ.get("GITHUB_RUN_ID", "")
    run_id = int(run_id_raw) if run_id_raw.isdigit() else None
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    server = os.environ.get("GITHUB_SERVER_URL", "https://github.com")
    run_url = f"{server}/{repo}/actions/runs/{run_id}" if (repo and run_id) else None

    client = WebhookClient(
        base_url=base_url,
        webhook_secret=webhook_secret,
        payload_secret=payload_secret,
        job_id=args.job_id,
        run_id=run_id,
        run_url=run_url,
    )

    if args.mode in ("check", "inspect"):
        return run_inspect(args.job_id, client)
    return run_compress(args.job_id, client)


if __name__ == "__main__":
    raise SystemExit(main())
