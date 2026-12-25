"""Multi-source downloader & remote inspector with live progress and smart size probing."""

from __future__ import annotations

import base64
import html as html_lib
import http.client
import json
import os
import random
import re
import shutil
import subprocess
import time
import urllib.parse
from typing import Any, Callable

import requests
import urllib3
from bs4 import BeautifulSoup

from crypto_util import log_info

VIDEO_EXTS = {
    ".mp4", ".mkv", ".mov", ".avi", ".wmv", ".flv", ".webm", ".m4v",
    ".ts", ".m2ts", ".mts", ".mpg", ".mpeg", ".vob", ".ogv", ".3gp",
    ".divx", ".rmvb", ".asf", ".f4v",
}

ARCHIVE_EXTS = {".zip", ".7z", ".rar", ".tar", ".gz", ".tgz", ".xz", ".bz2"}

PUBLIC_TRACKERS = ",".join([
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://open.stealth.si:80/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://open.tracker.cl:1337/announce",
    "udp://tracker.openbittorrent.com:6969/announce",
    "udp://exodus.desync.com:6969/announce",
    "udp://tracker.tiny-vps.com:6969/announce",
    "https://tracker.tamersunion.org:443/announce",
])

DEFAULT_UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
)

YTDLP_DOMAINS = (
    "youtube.com", "youtu.be", "vimeo.com", "dailymotion.com", "twitch.tv",
    "twitter.com", "x.com", "reddit.com", "v.redd.it", "tiktok.com",
    "instagram.com", "facebook.com", "fb.watch", "bilibili.com",
    "nicovideo.jp", "soundcloud.com", "bandcamp.com", "rumble.com",
    "odysee.com", "kick.com", "streamable.com", "patreon.com", "loom.com",
    "vk.com", "ok.ru",
)

ProgressFn = Callable[[float, str | None, int | None, str | None], None]


def is_video_file(path: str) -> bool:
    return os.path.splitext(path)[1].lower() in VIDEO_EXTS


ARCHIVE_CLUTTER_EXTS = {
    ".txt", ".nfo", ".url", ".htm", ".html", ".jpg", ".jpeg", ".png", ".webp",
    ".gif", ".bmp", ".sfv", ".md5", ".sha1", ".sha256", ".lnk", ".ini", ".diz",
}

SPLIT_VIDEO_EXTS = {
    "mp4", "mkv", "mov", "avi", "webm", "m4v", "ts", "m2ts", "mpg", "mpeg", "wmv", "flv",
}


def _parse_split_volume(path: str) -> dict[str, Any] | None:
    """Detect unambiguous multi-volume archive / split-video naming (mirrors shared/split-archives.ts)."""
    norm = os.path.abspath(path)
    parent = os.path.dirname(norm).lower()
    base = os.path.basename(norm)
    if not base:
        return None

    m_rp = re.match(r"^(.+)\.part(\d+)\.rar$", base, re.I)
    if m_rp:
        n = int(m_rp.group(2))
        if 1 <= n <= 999:
            stem = m_rp.group(1).strip()
            return {
                "kind": "rar_part",
                "group_key": f"rar_part::{parent}/{stem.lower()}",
                "stem": stem,
                "part_num": n,
                "is_head": n == 1,
                "inner_ext": "rar",
            }

    m_ro = re.match(r"^(.+)\.r(\d{2,3})$", base, re.I)
    if m_ro:
        idx = int(m_ro.group(2))
        if 0 <= idx <= 999:
            stem = m_ro.group(1).strip()
            return {
                "kind": "rar_old",
                "group_key": f"rar_old::{parent}/{stem.lower()}",
                "stem": stem,
                "part_num": idx + 2,
                "is_head": False,
                "inner_ext": "rar",
            }

    m_rh = re.match(r"^(.+)\.rar$", base, re.I)
    if m_rh:
        stem = m_rh.group(1).strip()
        return {
            "kind": "rar_head_candidate",
            "group_key": f"rar_old::{parent}/{stem.lower()}",
            "stem": stem,
            "part_num": 1,
            "is_head": True,
            "inner_ext": "rar",
        }

    m_zs = re.match(r"^(.+)\.z(\d{2,3})$", base, re.I)
    if m_zs:
        n = int(m_zs.group(2))
        if 1 <= n <= 999:
            stem = m_zs.group(1).strip()
            return {
                "kind": "zip_split",
                "group_key": f"zip_split::{parent}/{stem.lower()}",
                "stem": stem,
                "part_num": n,
                "is_head": False,
                "inner_ext": "zip",
            }

    m_zh = re.match(r"^(.+)\.zip$", base, re.I)
    if m_zh:
        stem = m_zh.group(1).strip()
        return {
            "kind": "zip_head_candidate",
            "group_key": f"zip_split::{parent}/{stem.lower()}",
            "stem": stem,
            "part_num": 100_000,
            "is_head": True,
            "inner_ext": "zip",
        }

    m_en = re.match(
        r"^(.+)\.(zip|7z|rar|tar|gz|xz|bz2|mp4|mkv|mov|avi|webm|m4v|ts|m2ts|mpg|mpeg|wmv|flv)\.(\d{3})$",
        base,
        re.I,
    )
    if m_en:
        n = int(m_en.group(3))
        if 1 <= n <= 999:
            stem = m_en.group(1).strip()
            ext_low = m_en.group(2).lower()
            return {
                "kind": "ext_num",
                "group_key": f"ext_num::{parent}/{stem.lower()}.{ext_low}",
                "stem": stem,
                "part_num": n,
                "is_head": n == 1,
                "inner_ext": ext_low,
            }

    m_pn = re.match(r"^(.+)\.(\d{3})$", base, re.I)
    if m_pn:
        n = int(m_pn.group(2))
        if 1 <= n <= 999:
            stem = m_pn.group(1).strip()
            return {
                "kind": "plain_num",
                "group_key": f"plain_num::{parent}/{stem.lower()}",
                "stem": stem,
                "part_num": n,
                "is_head": n == 1,
                "inner_ext": "",
            }

    return None


def is_split_archive_part(path: str) -> bool:
    tok = _parse_split_volume(path)
    return bool(tok and tok["kind"] not in ("rar_head_candidate", "zip_head_candidate"))


def is_archive_file(path: str) -> bool:
    lower = path.lower()
    if lower.endswith((".tar.gz", ".tar.xz", ".tar.bz2")):
        return True
    if os.path.splitext(lower)[1] in ARCHIVE_EXTS:
        return True
    return is_split_archive_part(path)


def detect_source_type(url: str, override: str = "auto") -> str:
    if override and override != "auto":
        return override
    low = url.strip().lower()
    if low.startswith("magnet:"):
        return "magnet"
    if low.startswith("telegram://"):
        return "telegram"
    if low.startswith("torrent://") or low.startswith("seedbox://"):
        return "torrent"
    try:
        parsed = urllib.parse.urlparse(url.strip())
    except ValueError:
        return "torrent" if ".torrent" in low else "direct"
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").lower()

    if path.endswith(".torrent"):
        return "torrent"
    if path.endswith((".m3u8", ".mpd")):
        return "hls"
    if "pixeldrain.com" in host or "pixeldrain.net" in host:
        return "pixeldrain"
    if host in ("gofile.io", "www.gofile.io") and path.startswith("/d/"):
        return "gofile"
    if (host == "gofile.io" or host.endswith(".gofile.io")) and path.startswith("/download/"):
        return "direct"
    if "drive.google.com" in host or "drive.usercontent.google.com" in host:
        return "gdrive"
    if "dropbox.com" in host or "dropboxusercontent.com" in host:
        return "dropbox"
    if "mediafire.com" in host:
        return "mediafire"
    if host == "mega.nz" or host.endswith(".mega.nz") or host == "mega.co.nz":
        return "mega"
    if re.search(r"(^|\.)bunkr[a-z0-9-]*\.[a-z]{2,}$", host):
        return "bunkr"
    from embed_io import is_embed_source_host

    if is_embed_source_host(host):
        return "embed"
    if any(path.endswith(ext) for ext in (".zip", ".7z", ".rar", ".tar.gz", ".tgz", ".tar.xz", ".tar.bz2", ".tar")):
        return "archive"
    if any(path.endswith(ext) for ext in VIDEO_EXTS):
        return "direct"
    if any(d in host for d in YTDLP_DOMAINS):
        return "ytdlp"
    return "direct"


def _ensure_apt_tool(binary: str, package: str) -> None:
    if shutil.which(binary):
        return
    if os.name != "posix":
        raise RuntimeError(f"Required tool '{binary}' is not installed")
    log_info(f"[deps] installing {package} on demand...", flush=True)
    subprocess.run(
        ["bash", "-c", f"sudo apt-get update -qq && sudo apt-get install -y -qq {package}"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        check=True,
    )


def _write_cookies_file(cookies_text: str | None, work_dir: str) -> str | None:
    if not cookies_text or not cookies_text.strip():
        return None
    text = cookies_text.strip()
    path = os.path.join(work_dir, "_cookies.txt")
    # Accept Netscape cookie format; if looks like raw header 'a=b; c=d', return None (handled as header)
    if "\t" in text or text.startswith("# Netscape") or text.startswith("# HTTP Cookie"):
        if not text.startswith("#"):
            text = "# Netscape HTTP Cookie File\n" + text
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(text + "\n")
        return path
    return None


def _raw_cookie_header(cookies_text: str | None) -> str | None:
    if not cookies_text or not cookies_text.strip():
        return None
    text = cookies_text.strip()
    if "\t" in text or text.startswith("#"):
        return None
    return text.replace("\n", "; ").strip()


def _parse_eta_text(eta: str) -> int | None:
    eta = eta.strip()
    if not eta:
        return None
    total = 0
    found = False
    for val, unit in re.findall(r"(\d+)([dhms])", eta):
        found = True
        n = int(val)
        total += n * {"d": 86400, "h": 3600, "m": 60, "s": 1}[unit]
    if found:
        return total
    if ":" in eta:
        parts = eta.split(":")
        try:
            nums = [int(p) for p in parts]
            if len(nums) == 2:
                return nums[0] * 60 + nums[1]
            if len(nums) == 3:
                return nums[0] * 3600 + nums[1] * 60 + nums[2]
        except ValueError:
            pass
    return None


def _parse_aria2_line(line: str) -> tuple[float | None, str | None, int | None]:
    # Example: [#2089b0 192MiB/1.2GiB(15%) CN:16 DL:48MiB ETA:21s]
    pct_m = re.search(r"\((\d{1,3})%\)", line)
    dl_m = re.search(r"DL:([0-9.]+[A-Za-z]+)", line)
    eta_m = re.search(r"ETA:([0-9dhms]+)", line)
    pct = float(pct_m.group(1)) if pct_m else None
    speed = f"{dl_m.group(1)}/s" if dl_m else None
    eta = _parse_eta_text(eta_m.group(1)) if eta_m else None
    return pct, speed, eta


def _collect_files(directory: str) -> list[str]:
    out: list[str] = []
    for root, _, names in os.walk(directory):
        for n in sorted(names):
            if n.endswith((".aria2", ".part", ".ytdl", ".tmp")):
                continue
            full = os.path.join(root, n)
            if os.path.isfile(full) and os.path.getsize(full) > 0:
                out.append(full)
    return out


_EXTRA_GOFILE_TOKENS: list[str] = []
_GOFILE_WINNER_CACHE: dict[str, str] = {}


def set_extra_gofile_tokens(tokens: list[str] | None) -> None:
    global _EXTRA_GOFILE_TOKENS
    seen: set[str] = set()
    clean: list[str] = []
    for raw in tokens or []:
        t = str(raw or "").strip()
        if len(t) >= 8 and t not in seen:
            seen.add(t)
            clean.append(t)
    _EXTRA_GOFILE_TOKENS = clean


def _get_gofile_token_pool() -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    env_tok = (os.environ.get("GOFILE_TOKEN") or "").strip()
    if len(env_tok) >= 8:
        seen.add(env_tok)
        out.append(env_tok)
    for t in _EXTRA_GOFILE_TOKENS:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


def _is_gofile_download_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").lower()
    return (host == "gofile.io" or host.endswith(".gofile.io")) and path.startswith("/download/")


def _pick_working_gofile_token(url: str, headers: dict[str, str], strict: bool = False) -> str | None:
    if url in _GOFILE_WINNER_CACHE:
        return _GOFILE_WINNER_CACHE[url]
    pool = _get_gofile_token_pool()
    if not pool:
        return None
    if len(pool) == 1 and not strict:
        return pool[0]
    base_cookie = re.sub(r"(^|;\s*)accountToken=[^;]*", "", headers.get("Cookie", ""), flags=re.I).strip("; ")
    rejected = 0
    for tok in pool:
        probe_h = dict(headers)
        probe_h["Cookie"] = f"{base_cookie}; accountToken={tok}" if base_cookie else f"accountToken={tok}"
        probe_h.setdefault("Referer", "https://gofile.io/")
        probe_h["Range"] = "bytes=0-0"
        try:
            r = requests.get(url, headers=probe_h, allow_redirects=True, timeout=12, stream=True)
            ct = (r.headers.get("Content-Type") or "").lower()
            st = r.status_code
            r.close()
            if st in (200, 206) and "text/html" not in ct:
                _GOFILE_WINNER_CACHE[url] = tok
                return tok
            if st in (401, 403, 404, 410) or "text/html" in ct:
                rejected += 1
        except Exception:
            continue
    if strict and rejected == len(pool):
        raise RuntimeError(
            f"Gofile rejected all {len(pool)} configured account token(s) for this link (it may belong to a different "
            "Gofile browser account or expired). Sign into a saved Gofile account in your browser or add that account's "
            "API token in Settings -> Gofile Accounts."
        )
    return pool[0]


def _apply_gofile_auth(url: str, headers: dict[str, str], strict: bool = False) -> dict[str, str]:
    """Attach winning Gofile accountToken cookie & Referer for official Gofile download URLs."""
    if not _is_gofile_download_url(url):
        return headers
    out = dict(headers)
    cur_cookie = out.get("Cookie", "")
    if not re.search(r"(^|;\s*)accountToken=", cur_cookie, re.I):
        token = _pick_working_gofile_token(url, out, strict=strict)
        if token:
            out["Cookie"] = f"{cur_cookie}; accountToken={token}" if cur_cookie else f"accountToken={token}"
    if "Referer" not in out:
        out["Referer"] = "https://gofile.io/"
    return out


def _http_headers(config: dict[str, Any], cookies_text: str | None = None, extra: dict[str, str] | None = None) -> dict[str, str]:
    ua = (config.get("userAgent") or "").strip() or DEFAULT_UA
    headers = {"User-Agent": ua}
    ref = (config.get("referer") or "").strip()
    if ref:
        headers["Referer"] = ref
    raw_cookie = _raw_cookie_header(cookies_text)
    if raw_cookie:
        headers["Cookie"] = raw_cookie
    if extra:
        headers.update(extra)
    return headers


def probe_remote_size(
    url: str,
    source_type: str,
    config: dict[str, Any],
    cookies_text: str | None = None,
    torrent_path: str | None = None,
    selected_files: str | None = None,
) -> int | None:
    """Best-effort remote byte size check before downloading (for conditional disk cleanup)."""
    if source_type == "telegram" or url.strip().lower().startswith("telegram://"):
        tg_m = config.get("tgMeta") if isinstance(config, dict) else None
        if isinstance(tg_m, dict) and tg_m.get("sizeBytes"):
            return int(tg_m["sizeBytes"])
        return None
    headers = _http_headers(config, cookies_text)
    try:
        if source_type in ("torrent", "magnet") and torrent_path and os.path.isfile(torrent_path):
            from torrent_io import expand_index_set, parse_torrent_file

            meta = parse_torrent_file(torrent_path)
            items = meta.get("files") or []
            if not items:
                return None
            if selected_files and selected_files != "all":
                wanted = expand_index_set(selected_files)
                return sum((int(it.get("sizeBytes") or 0)) for it in items if int(it["id"]) in wanted)
            return sum((int(it.get("sizeBytes") or 0)) for it in items)

        if source_type == "pixeldrain":
            m = re.search(r"pixeldrain\.(?:com|net)/u/([A-Za-z0-9_-]+)", url)
            if m:
                r = requests.get(f"https://pixeldrain.com/api/file/{m.group(1)}/info", timeout=15)
                if r.status_code == 200:
                    return int(r.json().get("size") or 0) or None
            ml = re.search(r"pixeldrain\.(?:com|net)/l/([A-Za-z0-9_-]+)", url)
            if ml:
                r = requests.get(f"https://pixeldrain.com/api/list/{ml.group(1)}", timeout=20)
                if r.status_code == 200:
                    fms = r.json().get("files") or []
                    wanted = _expand_index_set(selected_files) if selected_files and selected_files != "all" else None
                    total = sum(int(fm.get("size") or 0) for i, fm in enumerate(fms, start=1) if not wanted or i in wanted)
                    return total or None

        if source_type == "bunkr":
            parsed_b = urllib.parse.urlparse(url)
            if not re.match(r"^/a/[A-Za-z0-9_-]+", parsed_b.path or "", re.I):
                b_fid = str(config.get("bunkrFileId") or "").strip() or None
                signed_u, b_ref, _ = resolve_bunkr_file(url, bunkr_file_id=b_fid)
                r2 = requests.get(
                    signed_u,
                    headers={**headers, "Referer": b_ref, "Range": "bytes=0-0"},
                    allow_redirects=True,
                    timeout=15,
                    stream=True,
                )
                cr = r2.headers.get("Content-Range", "")
                r2.close()
                m_sz = re.search(r"/(\d+)$", cr)
                if m_sz:
                    return int(m_sz.group(1))

        if source_type == "embed":
            from embed_io import resolve_best_embed_candidates

            _, cands = resolve_best_embed_candidates(url)
            if cands and cands[0].get("size_bytes"):
                return int(cands[0]["size_bytes"])
            return None

        if source_type in ("direct", "archive", "dropbox"):
            target = _rewrite_dropbox(url) if source_type == "dropbox" else url
            probe_hdrs = _apply_gofile_auth(target, headers)
            r = requests.head(target, headers=probe_hdrs, allow_redirects=True, timeout=15)
            cl = r.headers.get("Content-Length")
            ctype = (r.headers.get("Content-Type") or "").lower()
            if cl and cl.isdigit() and "text/html" not in ctype:
                return int(cl)
            r2 = requests.get(target, headers={**probe_hdrs, "Range": "bytes=0-0"}, allow_redirects=True, timeout=15, stream=True)
            cr = r2.headers.get("Content-Range", "")
            r2.close()
            m = re.search(r"/(\d+)$", cr)
            if m:
                return int(m.group(1))
    except Exception:
        pass
    return None


def _expand_index_set(expr: str) -> set[int]:
    result: set[int] = set()
    for part in expr.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            if a.strip().isdigit() and b.strip().isdigit():
                lo, hi = int(a.strip()), int(b.strip())
                result.update(range(min(lo, hi), max(lo, hi) + 1))
        elif part.isdigit():
            result.add(int(part))
    return result


def _rewrite_dropbox(url: str) -> str:
    parsed = urllib.parse.urlparse(url)
    qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=True)
    qs["dl"] = ["1"]
    new_q = urllib.parse.urlencode(qs, doseq=True)
    return urllib.parse.urlunparse(parsed._replace(query=new_q))


def _resolve_gofile(url: str, selected_files: str | None = None) -> tuple[list[tuple[str, str]], str]:
    m = re.search(r"gofile\.io/d/([A-Za-z0-9_-]+)", url)
    if not m:
        raise RuntimeError("Invalid Gofile folder URL format (expected gofile.io/d/<code>)")
    content_id = m.group(1)
    pool = _get_gofile_token_pool()
    if not pool:
        raise RuntimeError(
            "Gofile /d/ folder API requires a Premium GOFILE_TOKEN; "
            "paste direct *.gofile.io/download/... file link(s) instead."
        )
    sess = requests.Session()
    sess.headers.update({"User-Agent": DEFAULT_UA})
    data: dict[str, Any] = {}
    status = None
    last_code = 401
    win_token = pool[0]
    for tok in pool:
        r = sess.get(
            f"https://api.gofile.io/contents/{content_id}",
            headers={"Authorization": f"Bearer {tok}"},
            timeout=25,
        )
        last_code = r.status_code
        data = r.json() if r.headers.get("Content-Type", "").lower().startswith("application/json") else {}
        status = data.get("status")
        if status == "ok":
            win_token = tok
            break
        if status == "error-notFound" or r.status_code == 404:
            raise RuntimeError("Gofile folder not found or expired")
    if status == "error-notPremium" or last_code == 401:
        raise RuntimeError(
            "Gofile /d/ folder listing requires a Premium plan (error-notPremium). "
            "Paste direct *.gofile.io/download/... file link(s) instead."
        )
    if status != "ok":
        raise RuntimeError(f"Gofile returned status: {status or f'HTTP {last_code}'}")
    token = win_token
    children = (data.get("data") or {}).get("children") or {}
    wanted = _expand_index_set(selected_files) if selected_files and selected_files != "all" else None
    wanted_ids = set(s.strip() for s in selected_files.split(",")) if selected_files and selected_files != "all" else None
    results: list[tuple[str, str]] = []
    idx = 0
    for cid, child in children.items():
        if child.get("type") != "file":
            continue
        idx += 1
        link = child.get("link")
        name = child.get("name") or f"file_{idx}"
        if not link:
            continue
        if wanted_ids is not None:
            if str(idx) not in wanted_ids and cid not in wanted_ids and (wanted is None or idx not in wanted):
                continue
        results.append((link, name))
    if not results:
        raise RuntimeError("No downloadable files found in Gofile folder")
    return results, token


def _resolve_mediafire(url: str) -> str:
    from curl_cffi import requests as cfreq

    resp = cfreq.get(url, impersonate="chrome", timeout=25)
    if resp.status_code != 200:
        raise RuntimeError(f"MediaFire returned HTTP {resp.status_code}")
    soup = BeautifulSoup(resp.text, "html.parser")
    btn = soup.select_one("a#downloadButton")
    if btn and btn.get("href"):
        href = str(btn["href"]).strip()
        if href.startswith("http"):
            return href
    # Scrambled data attribute fallback
    if btn and btn.get("data-scrambled-url"):
        return base64.b64decode(str(btn["data-scrambled-url"])).decode("utf-8")
    raise RuntimeError("Could not locate direct MediaFire download link")


_BUNKR_HOME_CACHE: tuple[str, float] | None = None
_BUNKR_FALLBACK_HOSTS = ("bunkr.cr", "bunkr.pk", "bunkr.si", "bunkr.sk")


def _bunkr_home_host() -> str:
    global _BUNKR_HOME_CACHE
    now = time.monotonic()
    if _BUNKR_HOME_CACHE and (now - _BUNKR_HOME_CACHE[1]) < 600.0:
        return _BUNKR_HOME_CACHE[0]
    host = "bunkr.cr"
    token = (os.environ.get("BUNKR_TOKEN") or "").strip()
    if token:
        try:
            r = requests.get(
                "https://dash.bunkr.cr/api/albums",
                headers={
                    "token": token,
                    "Accept": "application/json",
                    "Origin": "https://dash.bunkr.cr",
                    "Referer": "https://dash.bunkr.cr/",
                    "User-Agent": DEFAULT_UA,
                },
                timeout=10,
            )
            if r.status_code == 200:
                hd = str(r.json().get("homeDomain") or "").strip()
                if hd.startswith("http"):
                    parsed = urllib.parse.urlparse(hd)
                    if parsed.hostname:
                        host = parsed.hostname.lower()
        except Exception:
            pass
    _BUNKR_HOME_CACHE = (host, now)
    return host


def _bunkr_candidate_hosts(orig_host: str) -> list[str]:
    out: list[str] = []
    for h in (orig_host, _bunkr_home_host(), *_BUNKR_FALLBACK_HOSTS):
        clean = (h or "").strip().lower()
        if not clean or clean.startswith(("dash.", "dl.")):
            continue
        if clean not in out:
            out.append(clean)
    return out


def _bunkr_http_get(url: str, headers: dict[str, str] | None = None, timeout: int = 20) -> tuple[int, str, str]:
    hdrs = {"User-Agent": DEFAULT_UA, **(headers or {})}
    last_exc: Exception | None = None
    for attempt in range(1, 3):
        try:
            try:
                from curl_cffi import requests as cfreq

                r = cfreq.get(url, headers=hdrs, impersonate="chrome", timeout=timeout, allow_redirects=True)
                status, body, final_u = int(r.status_code), r.text, str(r.url)
            except Exception:
                r2 = requests.get(url, headers=hdrs, timeout=timeout, allow_redirects=True)
                status, body, final_u = int(r2.status_code), r2.text, str(r2.url)
            if status in (408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524) and attempt < 2:
                time.sleep(1.5 * attempt)
                continue
            return status, body, final_u
        except Exception as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(1.5 * attempt)
    if last_exc:
        raise last_exc
    return 0, "", url


def _bunkr_sanitize_out_name(name: str | None) -> str | None:
    if not name:
        return None
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", html_lib.unescape(name)).strip().strip(".")
    clean = re.sub(r"\s+", " ", clean)
    if not clean:
        return None
    if len(clean) > 180:
        stem, ext = os.path.splitext(clean)
        clean = f"{stem[: max(10, 180 - len(ext))].rstrip(' ._')}{ext}"
    return clean


def resolve_bunkr_file(url: str, bunkr_file_id: str | None = None) -> tuple[str, str, str | None]:
    """Resolve any Bunkr file page (/f/, /v/, /d/, /i/, dl.*/file/<id>) to (signed_cdn_url, referer, original_filename)."""
    parsed = urllib.parse.urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    path = parsed.path or ""
    low_path = path.lower()

    # Already a direct CDN media link (not a /f/, /v/, /d/, /i/, /file/ page)
    if (
        not bunkr_file_id
        and any(low_path.endswith(ext) for ext in (VIDEO_EXTS | ARCHIVE_EXTS))
        and not low_path.startswith(("/f/", "/v/", "/d/", "/i/", "/file/"))
        and "cdn." in host
    ):
        return url, f"https://{host}/", _bunkr_sanitize_out_name(os.path.basename(urllib.parse.unquote(path)))

    dl_host = ""
    fid = (bunkr_file_id or "").strip() if bunkr_file_id else ""
    working_url = url.strip()
    page_html = ""

    m_direct_dl = re.match(r"^/file/(\d+)", path, re.I)
    if host.startswith("dl.") and m_direct_dl:
        dl_host = host
        fid = m_direct_dl.group(1)
    elif fid and fid.isdigit():
        home_h = _bunkr_home_host()
        dl_host = f"dl.{home_h}" if not home_h.startswith("dl.") else home_h
    else:
        hosts = _bunkr_candidate_hosts(host)
        last_status: int | None = None
        for cand_host in hosts:
            cand_url = f"https://{cand_host}{path}" + (f"?{parsed.query}" if parsed.query else "")
            try:
                status, body, final_u = _bunkr_http_get(cand_url, timeout=22)
                last_status = status
                if status in (404, 410):
                    if cand_host in ("bunkr.cr", _bunkr_home_host()):
                        raise RuntimeError(f"Bunkr file not found or deleted (HTTP {status})")
                    continue
                if status != 200:
                    continue
                page_html = body
                working_url = final_u or cand_url
                m_dl = re.search(r"https?://(dl\.bunkr[a-z0-9.-]*\.[a-z]{2,})/file/(\d+)", body, re.I)
                if m_dl:
                    dl_host = m_dl.group(1)
                    fid = m_dl.group(2)
                    break
            except RuntimeError:
                raise
            except Exception:
                continue

        if not fid and page_html:
            # Fallback: direct video/download tags in HTML if Bunkr ever renders inline media
            soup = BeautifulSoup(page_html, "html.parser")
            for sel in ("video source[src]", "a#czmDownload[href]", "a[download][href]"):
                el = soup.select_one(sel)
                if el:
                    src = el.get("src") or el.get("href")
                    if src and str(src).startswith("http"):
                        return str(src), working_url, None
        if not fid:
            raise RuntimeError(
                f"Could not resolve Bunkr file download page (last HTTP {last_status or 'error'})"
            )

    # Fetch dl.* page dynamically to discover current API path & SIGN_SERVICE_URL (future-proof!)
    api_path = "/api/_001_v2"
    sign_url = "https://glb-apisign.cdn.cr/sign"
    fallback_name: str | None = None
    dl_page_url = f"https://{dl_host}/file/{fid}"
    try:
        st_dl, dl_html, _ = _bunkr_http_get(dl_page_url, headers={"Referer": working_url}, timeout=18)
        if st_dl in (404, 410):
            raise RuntimeError(f"Bunkr download file #{fid} not found (HTTP {st_dl})")
        if st_dl == 200:
            m_api = re.search(r"fetch\(\s*['\"](/api/[^'\"]+)['\"]", dl_html, re.I)
            if m_api:
                api_path = m_api.group(1)
            m_sign = re.search(r"SIGN_SERVICE_URL\s*=\s*['\"]([^'\"]+)['\"]", dl_html, re.I)
            if m_sign:
                sign_url = m_sign.group(1)
            m_h1 = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", dl_html, re.I)
            if m_h1:
                fallback_name = _bunkr_sanitize_out_name(re.sub(r"<[^>]+>", "", m_h1.group(1)).strip())
    except RuntimeError:
        raise
    except Exception:
        pass

    # Step 1: JSON metadata POST -> { mediafiles, path, original } (with transient 5xx/timeout retries)
    meta: dict[str, Any] | None = None
    last_meta_err = ""
    for attempt in range(1, 5):
        try:
            r_meta = requests.post(
                f"https://{dl_host}{api_path}",
                json={"id": str(fid)},
                headers={
                    "Origin": f"https://{dl_host}",
                    "Referer": dl_page_url,
                    "User-Agent": DEFAULT_UA,
                    "Accept": "application/json",
                },
                timeout=(15, 25),
            )
            if r_meta.status_code == 200:
                meta = r_meta.json()
                break
            last_meta_err = f"HTTP {r_meta.status_code}"
            if r_meta.status_code in (404, 410):
                break
        except Exception as exc:
            last_meta_err = str(exc)
        if attempt < 4:
            time.sleep(min(8.0, 1.5 * (2 ** (attempt - 1))))
    if not isinstance(meta, dict):
        raise RuntimeError(f"Bunkr metadata API ({api_path}) failed ({last_meta_err})")
    mediafiles = str(meta.get("mediafiles") or "").strip().rstrip("/")
    media_path = str(meta.get("path") or "").strip()
    if not mediafiles or not media_path:
        raise RuntimeError(f"Bunkr metadata response missing CDN path for file #{fid}")
    orig_name = _bunkr_sanitize_out_name(str(meta.get("original") or "").strip()) or fallback_name

    # Step 2: Sign CDN path -> { token, ex } (with transient 5xx/timeout retries)
    raw_cdn = f"{mediafiles}{media_path}"
    cdn_path = urllib.parse.unquote(urllib.parse.urlparse(raw_cdn).path)
    sig: dict[str, Any] | None = None
    last_sign_err = ""
    for attempt in range(1, 5):
        try:
            r_sign = requests.get(
                sign_url,
                params={"path": cdn_path},
                headers={
                    "Origin": f"https://{dl_host}",
                    "Referer": f"https://{dl_host}/",
                    "User-Agent": DEFAULT_UA,
                },
                timeout=(15, 20),
            )
            if r_sign.status_code == 200:
                sig = r_sign.json()
                break
            last_sign_err = f"HTTP {r_sign.status_code}"
            if r_sign.status_code in (404, 410):
                break
        except Exception as exc:
            last_sign_err = str(exc)
        if attempt < 4:
            time.sleep(min(8.0, 1.5 * (2 ** (attempt - 1))))
    if not isinstance(sig, dict):
        raise RuntimeError(f"Bunkr CDN sign API failed ({last_sign_err})")
    token = sig.get("token")
    ex = sig.get("ex")
    if not token or ex is None:
        raise RuntimeError("Bunkr CDN sign API did not return token/ex")

    qs_params: dict[str, Any] = {}
    if orig_name:
        qs_params["n"] = orig_name
    qs_params["token"] = str(token)
    qs_params["ex"] = str(ex)
    signed_url = f"{raw_cdn}?{urllib.parse.urlencode(qs_params)}"
    return signed_url, f"https://{dl_host}/", orig_name


def resolve_bunkr_album(url: str, selected_files: str | None = None) -> list[tuple[str, str | None, str | None]]:
    """Resolve a Bunkr /a/<id> album page into list of (file_page_url, bunkr_file_id, original_name)."""
    parsed = urllib.parse.urlparse(url.strip())
    m_alb = re.match(r"^/a/([A-Za-z0-9_-]+)", parsed.path or "", re.I)
    if not m_alb:
        raise RuntimeError("Invalid Bunkr album URL (expected /a/<id>)")
    ident = m_alb.group(1)
    hosts = _bunkr_candidate_hosts((parsed.hostname or "").lower())

    body = ""
    working_host = hosts[0] if hosts else "bunkr.cr"
    for cand_host in hosts:
        try:
            st, html_txt, final_u = _bunkr_http_get(f"https://{cand_host}/a/{ident}?advanced=1", timeout=25)
            if st in (404, 410):
                if cand_host in ("bunkr.cr", _bunkr_home_host()):
                    raise RuntimeError(f"Bunkr album not found (HTTP {st})")
                continue
            if st == 200 and ("albumFiles" in html_txt or "theItem" in html_txt or "/f/" in html_txt):
                body = html_txt
                working_host = (urllib.parse.urlparse(final_u).hostname or cand_host).lower()
                break
        except RuntimeError:
            raise
        except Exception:
            continue

    if not body:
        raise RuntimeError("Failed to fetch Bunkr album page across mirrors")

    items: list[tuple[str, str | None, str | None]] = []
    seen: set[str] = set()
    af_m = re.search(r"window\.albumFiles\s*=\s*\[([\s\S]*?)\]\s*;", body)
    if af_m:
        for obj_m in re.finditer(r"\{([^{}]*)\}", af_m.group(1)):
            blk = obj_m.group(1)
            sm = re.search(r'\bslug\s*:\s*"([^"]+)"', blk)
            if not sm:
                continue
            slug = sm.group(1).strip()
            if not slug or slug in seen:
                continue
            seen.add(slug)
            im = re.search(r"\bid\s*:\s*(\d+)", blk)
            om = re.search(r'\boriginal\s*:\s*"((?:\\.|[^"\\])*)"', blk)
            nm = re.search(r'\bname\s*:\s*"((?:\\.|[^"\\])*)"', blk)
            raw_nm = None
            for grp in (om, nm):
                if grp:
                    try:
                        raw_nm = json.loads(f'"{grp.group(1)}"')
                    except Exception:
                        raw_nm = grp.group(1)
                    break
            items.append((f"https://{working_host}/f/{slug}", im.group(1) if im else None, _bunkr_sanitize_out_name(raw_nm)))

    if not items:
        for blk in re.split(r'(?=<div[^>]*class="[^"]*\btheItem\b)', body)[1:]:
            hm = re.search(r'href=["\'](?:https?://[^"\']+)?/f/([A-Za-z0-9._-]+)["\']', blk, re.I)
            if not hm:
                continue
            slug = hm.group(1)
            if slug in seen:
                continue
            seen.add(slug)
            nm = re.search(r'class="[^"]*\btheName\b[^"]*"[^>]*>([\s\S]*?)</p>', blk, re.I) or re.search(
                r'\btitle="([^"]+)"', blk, re.I
            )
            raw_nm = re.sub(r"<[^>]+>", "", nm.group(1)).strip() if nm else None
            items.append((f"https://{working_host}/f/{slug}", None, _bunkr_sanitize_out_name(raw_nm)))

    if not items:
        raise RuntimeError("No downloadable files found in Bunkr album")

    if selected_files and selected_files != "all":
        wanted = _expand_index_set(selected_files)
        items = [it for idx, it in enumerate(items, start=1) if idx in wanted]
        if not items:
            raise RuntimeError("No matching files selected in Bunkr album")
    return items


def _resolve_bunkr(url: str) -> tuple[str, str]:
    direct, ref, _ = resolve_bunkr_file(url)
    return direct, ref


_RETRYABLE_HTTP_CODES = {408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524}
_REFRESH_HTTP_CODES = {401, 403, 410}


def _cleanup_aria2_partials(out_dir: str, pre_existing: set[str]) -> None:
    """Remove non-contiguous partial files and .aria2 control sidecars left by a failed aria2c run."""
    try:
        entries = list(os.listdir(out_dir))
    except OSError:
        return
    to_remove: set[str] = set()
    for name in entries:
        if name.endswith(".aria2"):
            to_remove.add(name)
            base_name = name[:-6]
            if base_name:
                to_remove.add(base_name)
        elif name not in pre_existing:
            to_remove.add(name)
    for name in to_remove:
        p = os.path.join(out_dir, name)
        try:
            if os.path.isfile(p):
                os.remove(p)
        except OSError:
            pass


def _sanitize_out_name(out_name: str | None) -> str | None:
    if not out_name:
        return None
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", out_name).strip().strip(".")
    return safe or None


def _disambiguate_out_name(out_dir: str, out_name: str | None, *, allow_aria2_resume: bool = False) -> str | None:
    """Ensure a new download never silently overwrites an already-completed file with the same name in out_dir."""
    safe = _sanitize_out_name(out_name)
    if not safe:
        return None
    target = os.path.join(out_dir, safe)
    if not os.path.exists(target):
        return safe
    if allow_aria2_resume and os.path.exists(target + ".aria2"):
        return safe
    # Preserve compound extensions like .tar.gz / .part1.rar when adding numeric suffixes
    low = safe.lower()
    stem, ext = os.path.splitext(safe)
    for compound in (".tar.gz", ".tar.xz", ".tar.bz2"):
        if low.endswith(compound):
            stem = safe[: -len(compound)]
            ext = safe[-len(compound) :]
            break
    else:
        m_part = re.search(r"(\.part\d+\.rar)$", safe, re.I)
        if m_part:
            stem = safe[: m_part.start()]
            ext = m_part.group(1)
    idx = 2
    while True:
        cand = f"{stem} ({idx}){ext}"
        cand_path = os.path.join(out_dir, cand)
        if not os.path.exists(cand_path):
            return cand
        if allow_aria2_resume and os.path.exists(cand_path + ".aria2"):
            return cand
        idx += 1


def _resolve_stream_filename(resp: requests.Response, out_name: str | None) -> str:
    fname = out_name
    if not fname:
        cd = resp.headers.get("Content-Disposition", "")
        m_utf = re.search(r"filename\*=UTF-8''([^;]+)", cd, re.I)
        m_std = re.search(r'filename="?([^";]+)"?', cd, re.I)
        if m_utf:
            fname = urllib.parse.unquote(m_utf.group(1))
        elif m_std:
            fname = m_std.group(1).strip()
        else:
            path_part = urllib.parse.unquote(urllib.parse.urlparse(resp.url).path)
            fname = os.path.basename(path_part) or "download.mp4"
    fname = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", fname).strip().strip(".")
    return fname or "download.mp4"


def _parse_content_range(header_val: str) -> tuple[int | None, int | None]:
    """Parse 'Content-Range: bytes START-END/TOTAL' -> (start, total). Also handles 'bytes */TOTAL'."""
    m = re.match(r"bytes\s+(\d+)-(\d+)/(\d+|\*)", header_val.strip(), re.I)
    if m:
        tot = int(m.group(3)) if m.group(3).isdigit() else None
        return int(m.group(1)), tot
    m_star = re.match(r"bytes\s+\*/(\d+)", header_val.strip(), re.I)
    if m_star:
        return None, int(m_star.group(1))
    return None, None


def _stream_download_resumable(
    url: str,
    out_dir: str,
    headers: dict[str, str],
    out_name: str | None = None,
    progress_cb: ProgressFn | None = None,
    refresh_url_fn: Callable[[], tuple[str, dict[str, str]]] | None = None,
    cancel_check: Callable[[], None] | None = None,
    max_consecutive_failures: int = 8,
    max_total_attempts: int = 32,
) -> list[str]:
    """Resilient HTTP downloader with byte-Range resume, stall watchdog, transient 5xx retry, and URL re-signing."""
    cur_url = url
    cur_headers = dict(headers)
    dest: str | None = None
    total = 0
    done = 0
    consecutive_failures = 0
    total_attempts = 0
    last_error = "Download failed"
    t_overall = time.monotonic()
    last_cb_t = 0.0

    def _try_refresh(reason: str) -> bool:
        nonlocal cur_url, cur_headers
        if not refresh_url_fn:
            return False
        try:
            new_url, extra_hdrs = refresh_url_fn()
            if new_url:
                cur_url = new_url
                if extra_hdrs:
                    cur_headers = {**cur_headers, **extra_hdrs}
                log_info(f"[download] refreshed signed URL ({reason})", flush=True)
                return True
        except Exception as exc:
            log_info(f"[download] URL refresh failed ({exc})", flush=True)
        return False

    while total_attempts < max_total_attempts:
        if cancel_check:
            cancel_check()
        total_attempts += 1
        req_headers = dict(cur_headers)
        if dest and os.path.isfile(dest):
            done = os.path.getsize(dest)
        else:
            done = 0
        if done > 0:
            req_headers["Range"] = f"bytes={done}-"

        bytes_this_attempt = 0
        resp: requests.Response | None = None
        try:
            resp = requests.get(
                cur_url,
                headers=req_headers,
                stream=True,
                allow_redirects=True,
                timeout=(25, 45),
            )
            status = resp.status_code

            if status == 416:
                _, cr_total = _parse_content_range(resp.headers.get("Content-Range", ""))
                resp.close()
                if dest and done > 0 and ((cr_total and done >= cr_total) or (total > 0 and done >= total)):
                    return [dest]
                # Server rejected Range offset -> reset and restart from byte 0
                if dest and os.path.isfile(dest):
                    try:
                        os.remove(dest)
                    except OSError:
                        pass
                done = 0
                total = 0
                continue

            if status in _REFRESH_HTTP_CODES:
                resp.close()
                last_error = f"Download failed with HTTP {status}"
                consecutive_failures += 1
                if _try_refresh(f"HTTP {status}") and consecutive_failures <= max_consecutive_failures:
                    time.sleep(min(8.0, 1.5 * consecutive_failures))
                    continue
                raise RuntimeError(last_error)

            if status in _RETRYABLE_HTTP_CODES:
                retry_after_raw = (resp.headers.get("Retry-After") or "").strip()
                resp.close()
                last_error = f"Download failed with HTTP {status}"
                consecutive_failures += 1
                if consecutive_failures > max_consecutive_failures:
                    raise RuntimeError(last_error)
                if consecutive_failures >= 2 and refresh_url_fn:
                    _try_refresh(f"HTTP {status} x{consecutive_failures}")
                wait_s = min(20.0, 2.0 * (1.6 ** (consecutive_failures - 1))) + random.uniform(0.2, 1.2)
                if retry_after_raw.isdigit():
                    wait_s = max(wait_s, min(30.0, float(retry_after_raw)))
                log_info(
                    f"[download] HTTP {status} (attempt {consecutive_failures}/{max_consecutive_failures}, "
                    f"saved {done / 1_048_576:.1f} MB); retrying in {wait_s:.1f}s...",
                    flush=True,
                )
                time.sleep(wait_s)
                continue

            if status >= 400:
                resp.close()
                raise RuntimeError(f"Download failed with HTTP {status}")

            ctype = (resp.headers.get("Content-Type") or "").lower()
            if "text/html" in ctype:
                resp.close()
                last_error = (
                    "Server returned an HTML webpage instead of a media file "
                    "(expired link, login wall, or try yt-dlp mode)."
                )
                consecutive_failures += 1
                if _try_refresh("HTML response") and consecutive_failures <= 3:
                    time.sleep(2.0 * consecutive_failures)
                    continue
                raise RuntimeError(last_error)

            if not dest:
                raw_name = _resolve_stream_filename(resp, out_name)
                unique_name = _disambiguate_out_name(out_dir, raw_name, allow_aria2_resume=False) or raw_name
                dest = os.path.join(out_dir, unique_name)

            if status == 206 and done > 0:
                cr_start, cr_total = _parse_content_range(resp.headers.get("Content-Range", ""))
                if cr_total and cr_total > 0:
                    total = cr_total
                elif resp.headers.get("Content-Length", "").isdigit():
                    total = done + int(resp.headers["Content-Length"])
                if cr_start is not None and cr_start != done:
                    # Unexpected range start -> restart cleanly from 0
                    done = 0
                    open_mode = "wb"
                else:
                    open_mode = "ab"
            else:
                # 200 OK (full body)
                done = 0
                cl = resp.headers.get("Content-Length", "")
                if cl.isdigit():
                    total = int(cl)
                open_mode = "wb"

            stall_t0 = time.monotonic()
            stall_bytes = 0
            with open(dest, open_mode) as fh:
                for chunk in resp.iter_content(chunk_size=256 * 1024):
                    if cancel_check:
                        cancel_check()
                    if not chunk:
                        continue
                    fh.write(chunk)
                    clen = len(chunk)
                    done += clen
                    bytes_this_attempt += clen
                    stall_bytes += clen

                    now = time.monotonic()
                    if progress_cb and total > 0 and (now - last_cb_t >= 1.2 or done >= total):
                        last_cb_t = now
                        elapsed = max(0.1, now - t_overall)
                        bps = done / elapsed
                        mbps = bps / 1_000_000.0
                        eta_s = int(max(0, total - done) / max(1.0, bps))
                        progress_cb(min(100.0, (done / total) * 100.0), f"{mbps:.1f} MB/s", eta_s, None)

                    # Stall watchdog: if throughput collapses (<16 KB/s over 40s), reconnect cleanly
                    if now - stall_t0 >= 40.0:
                        if stall_bytes < 640 * 1024:
                            raise TimeoutError(
                                f"Download stalled ({stall_bytes / 1024:.0f} KB in 40s); reconnecting"
                            )
                        stall_t0 = now
                        stall_bytes = 0

            resp.close()
            resp = None

            # Verify full byte count if Content-Length / Content-Range total is known
            if total > 0 and done < total:
                raise http.client.IncompleteRead(b"", total - done)

            if dest and os.path.isfile(dest) and os.path.getsize(dest) > 0:
                return [dest]
            raise RuntimeError("Download produced an empty file")

        except RuntimeError:
            if resp is not None:
                try:
                    resp.close()
                except Exception:
                    pass
            raise
        except (
            requests.RequestException,
            urllib3.exceptions.HTTPError,
            http.client.HTTPException,
            TimeoutError,
            OSError,
        ) as exc:
            if resp is not None:
                try:
                    resp.close()
                except Exception:
                    pass
            last_error = str(exc) or exc.__class__.__name__
            if bytes_this_attempt >= 2 * 1024 * 1024:
                # Made real forward progress before drop -> reset consecutive failure streak!
                consecutive_failures = 1
            else:
                consecutive_failures += 1
            if consecutive_failures > max_consecutive_failures:
                raise RuntimeError(
                    f"Download interrupted after {consecutive_failures - 1} retries "
                    f"({done / 1_048_576:.1f} MB saved): {last_error}"
                ) from exc
            if consecutive_failures >= 2 and refresh_url_fn:
                _try_refresh(f"{exc.__class__.__name__} x{consecutive_failures}")
            wait_s = min(18.0, 2.0 * (1.5 ** (consecutive_failures - 1))) + random.uniform(0.2, 1.0)
            log_info(
                f"[download] stream interrupted ({exc.__class__.__name__}, saved {done / 1_048_576:.1f} MB"
                f"{f' / {total / 1_048_576:.1f} MB' if total > 0 else ''}); resuming in {wait_s:.1f}s...",
                flush=True,
            )
            time.sleep(wait_s)

    raise RuntimeError(f"Download exceeded max resume attempts ({last_error})")


def _run_aria2_http(
    url: str,
    out_dir: str,
    headers: dict[str, str],
    out_name: str | None = None,
    cookies_file: str | None = None,
    progress_cb: ProgressFn | None = None,
    max_conn: int = 16,
    conn_timeout: int = 60,
    max_tries: int = 5,
    refresh_url_fn: Callable[[], tuple[str, dict[str, str]]] | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> list[str]:
    _ensure_apt_tool("aria2c", "aria2")
    os.makedirs(out_dir, exist_ok=True)
    pre_existing = set(os.listdir(out_dir))
    safe_out = _disambiguate_out_name(out_dir, out_name, allow_aria2_resume=True)
    resuming_aria2 = bool(safe_out and os.path.exists(os.path.join(out_dir, safe_out + ".aria2")))
    cmd = [
        "aria2c",
        "--dir", out_dir,
        f"--max-connection-per-server={max_conn}",
        f"--split={max_conn}",
        "--min-split-size=2M",
        "--continue=true",
        f"--max-tries={max_tries}",
        "--retry-wait=3",
        f"--timeout={conn_timeout}",
        "--connect-timeout=20",
        "--content-disposition-default-utf8=true",
        "--auto-file-name-renaming=true",
        "--file-allocation=none",
        "--summary-interval=2",
        "--console-log-level=warn",
        "--download-result=hide",
    ]
    if resuming_aria2:
        cmd.append("--allow-overwrite=true")
    if safe_out:
        cmd.extend(["--out", safe_out])
    if cookies_file:
        cmd.extend(["--load-cookies", cookies_file])
    for k, v in headers.items():
        if k.lower() == "user-agent":
            cmd.extend(["--user-agent", v])
        elif k.lower() == "referer":
            cmd.extend(["--referer", v])
        else:
            cmd.extend(["--header", f"{k}: {v}"])
    cmd.append(url)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
    )
    tail: list[str] = []
    assert proc.stdout is not None
    try:
        for raw in proc.stdout:
            if cancel_check:
                cancel_check()
            line = raw.strip()
            if not line:
                continue
            pct, speed, eta = _parse_aria2_line(line)
            if pct is not None and progress_cb:
                progress_cb(pct, speed, eta, None)
            elif not line.startswith("[#"):
                tail.append(line)
                if len(tail) > 12:
                    tail.pop(0)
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

    rc = proc.wait()
    files = _collect_files(out_dir)
    if rc == 0 and files:
        return files

    # Clean non-contiguous aria2c partial files (leaving earlier album/archive parts untouched!)
    _cleanup_aria2_partials(out_dir, pre_existing)

    # Refresh signed URL (e.g., Bunkr token) before handing off to resumable HTTP stream fallback
    fb_url = url
    fb_headers = dict(headers)
    if refresh_url_fn:
        try:
            ref_u, ref_h = refresh_url_fn()
            if ref_u:
                fb_url = ref_u
                fb_headers = {**fb_headers, **ref_h}
        except Exception as exc:
            log_info(f"[download] pre-fallback URL refresh skipped ({exc})", flush=True)

    log_info(f"[download] aria2c exited {rc}; switching to resumable HTTP stream...", flush=True)
    return _stream_download_resumable(
        fb_url,
        out_dir,
        fb_headers,
        out_name=safe_out or out_name,
        progress_cb=progress_cb,
        refresh_url_fn=refresh_url_fn,
        cancel_check=cancel_check,
    )


def _download_bunkr_file(
    file_url: str,
    raw_dir: str,
    headers: dict[str, str],
    bunkr_file_id: str | None = None,
    out_name: str | None = None,
    progress_cb: ProgressFn | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> list[str]:
    """Download a Bunkr file gently (3 conns) with automatic token re-signing and byte-Range resume."""
    direct, ref, orig_name = resolve_bunkr_file(file_url, bunkr_file_id=bunkr_file_id)
    bk_headers = {**headers, "Referer": ref}
    chosen_name = out_name or orig_name

    def _refresh_bunkr() -> tuple[str, dict[str, str]]:
        new_direct, new_ref, _ = resolve_bunkr_file(file_url, bunkr_file_id=bunkr_file_id)
        return new_direct, {"Referer": new_ref}

    return _run_aria2_http(
        direct,
        raw_dir,
        bk_headers,
        out_name=chosen_name,
        progress_cb=progress_cb,
        max_conn=3,
        conn_timeout=35,
        max_tries=3,
        refresh_url_fn=_refresh_bunkr,
        cancel_check=cancel_check,
    )


def _run_ytdlp(
    url: str,
    out_dir: str,
    config: dict[str, Any],
    cookies_file: str | None = None,
    cookies_text: str | None = None,
    selected_files: str | None = None,
    progress_cb: ProgressFn | None = None,
) -> list[str]:
    os.makedirs(out_dir, exist_ok=True)
    quality = config.get("ytdlpQuality", "best")
    audio_only = config.get("videoCodec") == "none"

    if audio_only:
        fmt = "bestaudio/best"
    elif quality == "2160":
        fmt = "bestvideo[height<=2160]+bestaudio/best[height<=2160]/best"
    elif quality == "1080":
        fmt = "bestvideo[height<=1080]+bestaudio/best[height<=1080]/best"
    elif quality == "720":
        fmt = "bestvideo[height<=720]+bestaudio/best[height<=720]/best"
    else:
        fmt = "bestvideo+bestaudio/best"

    out_tmpl = os.path.join(out_dir, "%(title).140B [%(id)s].%(ext)s")
    cmd = [
        "yt-dlp",
        "--newline",
        "--progress",
        "--no-color",
        "--restrict-filenames",
        "--retries", "6",
        "--fragment-retries", "10",
        "--concurrent-fragments", "8",
        "--no-warnings",
        "-f", fmt,
        "-o", out_tmpl,
    ]
    if not audio_only:
        cmd.extend(["--merge-output-format", "mkv"])

    if selected_files and selected_files != "all":
        cmd.extend(["--yes-playlist", "--playlist-items", selected_files])
    elif config.get("extractPlaylist"):
        cmd.append("--yes-playlist")
        pi = (config.get("playlistItems") or "").strip()
        if pi:
            cmd.extend(["--playlist-items", pi])
    else:
        cmd.append("--no-playlist")

    if config.get("embedYtdlpSubs"):
        cmd.extend(["--write-subs", "--write-auto-subs", "--sub-langs", "en.*,all,-live_chat", "--embed-subs"])
    if config.get("keepMetadata", True):
        cmd.append("--embed-metadata")
    if config.get("keepChapters", True):
        cmd.append("--embed-chapters")
    if config.get("sponsorBlock"):
        cmd.extend(["--sponsorblock-remove", "sponsor,selfpromo"])

    if cookies_file:
        cmd.extend(["--cookies", cookies_file])
    else:
        raw_c = _raw_cookie_header(cookies_text)
        if raw_c:
            cmd.extend(["--add-header", f"Cookie:{raw_c}"])

    if config.get("referer"):
        cmd.extend(["--referer", config["referer"].strip()])
    if config.get("userAgent"):
        cmd.extend(["--user-agent", config["userAgent"].strip()])

    cmd.append(url)
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
    )
    err_lines: list[str] = []
    assert proc.stdout is not None
    for raw in proc.stdout:
        line = raw.strip()
        if not line:
            continue
        m = re.search(r"\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+\S+\s+at\s+(\S+)\s+ETA\s+(\S+)", line)
        if m and progress_cb:
            progress_cb(float(m.group(1)), m.group(2), _parse_eta_text(m.group(3)), None)
        elif line.startswith("ERROR:"):
            err_lines.append(line)
    rc = proc.wait()
    files = _collect_files(out_dir)
    if rc != 0 and not files:
        msg = err_lines[-1] if err_lines else f"yt-dlp exited with code {rc}"
        raise RuntimeError(msg[:400])
    return files


def resolve_torrent_metadata(
    url: str,
    out_dir: str,
    timeout_sec: int = 180,
    use_warp: bool = True,
    cancel_check: Callable[[], None] | None = None,
) -> str:
    """Resolve a magnet URI or HTTP .torrent URL into a local .torrent file path."""
    os.makedirs(out_dir, exist_ok=True)
    low = url.strip().lower()
    if low.startswith("torrent://"):
        raise RuntimeError("Cached .torrent file was not found in database; please re-upload the .torrent file.")
    if low.startswith("magnet:"):
        from torrent_io import resolve_magnet_via_transmission

        tx_res = resolve_magnet_via_transmission(
            url, out_dir, timeout_sec=timeout_sec, use_warp=use_warp, cancel_check=cancel_check
        )
        if tx_res and tx_res.get("torrent_b64"):
            dest = os.path.join(out_dir, "magnet_resolved.torrent")
            with open(dest, "wb") as fh:
                fh.write(base64.b64decode(tx_res["torrent_b64"]))
            return dest
        if use_warp:
            raise RuntimeError("Magnet metadata resolution timed out under strict WARP kill-switch (no direct fallback).")
        # Fallback to aria2c metadata fetch
        _ensure_apt_tool("aria2c", "aria2")
        cmd = [
            "aria2c",
            "--bt-metadata-only=true",
            "--bt-save-metadata=true",
            f"--bt-stop-timeout={timeout_sec}",
            "--enable-dht=true",
            "--dht-entry-point=dht.transmissionbt.com:6881",
            "--enable-peer-exchange=true",
            f"--bt-tracker={PUBLIC_TRACKERS}",
            "--dir", out_dir,
            "--console-log-level=warn",
            url,
        ]
        subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
            timeout=timeout_sec + 30,
        )
        for name in os.listdir(out_dir):
            if name.lower().endswith(".torrent"):
                return os.path.join(out_dir, name)
        raise RuntimeError("Magnet metadata resolution timed out (no active peers/seeders reached).")
    else:
        dest = os.path.join(out_dir, "target.torrent")
        r = requests.get(url, headers={"User-Agent": DEFAULT_UA}, timeout=30)
        if r.status_code != 200:
            raise RuntimeError(f"Failed to download .torrent file (HTTP {r.status_code})")
        with open(dest, "wb") as fh:
            fh.write(r.content)
        return dest


def _parse_size_string_to_bytes(size_str: str) -> int:
    # aria2c format: "1.2GiB (1,288,490,188)"
    m = re.search(r"\(([0-9,]+)\)", size_str)
    if m:
        return int(m.group(1).replace(",", ""))
    m2 = re.match(r"([0-9.]+)\s*(KiB|MiB|GiB|TiB|KB|MB|GB|B)", size_str.strip(), re.I)
    if not m2:
        return 0
    val = float(m2.group(1))
    unit = m2.group(2).lower()
    mult = {
        "b": 1, "kb": 1000, "mb": 1000**2, "gb": 1000**3,
        "kib": 1024, "mib": 1024**2, "gib": 1024**3, "tib": 1024**4,
    }.get(unit, 1)
    return int(val * mult)


def parse_torrent_files_via_aria2(torrent_path: str) -> list[dict[str, Any]]:
    _ensure_apt_tool("aria2c", "aria2")
    res = subprocess.run(
        ["aria2c", "--show-files=true", torrent_path],
        capture_output=True,
        text=True,
        errors="replace",
        check=False,
    )
    items: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None
    for line in res.stdout.splitlines():
        if "|" in line and not line.startswith("="):
            idx_s, rest = line.split("|", 1)
            idx_s, val = idx_s.strip(), rest.strip()
            if idx_s.isdigit():
                clean_path = val.lstrip("./")
                name = os.path.basename(clean_path) or clean_path
                ext = os.path.splitext(name)[1].lower()
                if "_____padding_file_" in name:
                    current = None
                    continue
                current = {
                    "id": idx_s,
                    "name": name,
                    "path": clean_path,
                    "sizeBytes": 0,
                    "isVideo": ext in VIDEO_EXTS,
                    "ext": ext,
                }
                items.append(current)
            elif current is not None and idx_s == "":
                current["sizeBytes"] = _parse_size_string_to_bytes(val)
    return items


def _download_torrent(
    target: str,
    out_dir: str,
    selected_files: str | None = None,
    progress_cb: ProgressFn | None = None,
) -> list[str]:
    _ensure_apt_tool("aria2c", "aria2")
    os.makedirs(out_dir, exist_ok=True)
    cmd = [
        "aria2c",
        "--dir", out_dir,
        "--seed-time=0",
        "--bt-stop-timeout=1800",
        "--bt-max-peers=120",
        "--max-connection-per-server=16",
        "--file-allocation=falloc",
        "--summary-interval=3",
        "--console-log-level=warn",
        "--download-result=hide",
        "--enable-dht=true",
        "--dht-entry-point=dht.transmissionbt.com:6881",
        "--enable-peer-exchange=true",
        f"--bt-tracker={PUBLIC_TRACKERS}",
    ]
    if selected_files and selected_files != "all":
        cmd.append(f"--select-file={selected_files}")
    cmd.append(target)

    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
        errors="replace",
    )
    assert proc.stdout is not None
    for raw in proc.stdout:
        line = raw.strip()
        if not line:
            continue
        pct, speed, eta = _parse_aria2_line(line)
        if pct is not None and progress_cb:
            sd_m = re.search(r"SD:(\d+)", line)
            cn_m = re.search(r"CN:(\d+)", line)
            extra = ""
            if cn_m:
                extra = f" · {cn_m.group(1)} peers"
            elif sd_m:
                extra = f" · {sd_m.group(1)} seeds"
            progress_cb(pct, f"{speed or '0B/s'}{extra}", eta, None)
    rc = proc.wait()
    files = _collect_files(out_dir)
    if rc != 0 and not files:
        raise RuntimeError(f"Torrent download failed (aria2c exit {rc}; possibly stalled with 0 seeders).")
    return files


def _try_ensure_apt_tool(binary: str, package: str) -> bool:
    if shutil.which(binary):
        return True
    try:
        _ensure_apt_tool(binary, package)
        return bool(shutil.which(binary))
    except Exception:
        return False


def _filter_extracted_files(files: list[str]) -> list[str]:
    """Drop macOS metadata and tiny clutter (.txt/.nfo/.jpg/.url) when real video(s) were extracted."""
    cleaned = [
        f for f in files
        if "__macosx" not in f.replace("\\", "/").lower().split("/")
        and os.path.basename(f).lower() not in (".ds_store", "thumbs.db", "desktop.ini")
        and not os.path.basename(f).startswith("._")
    ]
    vids = [f for f in cleaned if is_video_file(f)]
    if vids:
        kept = [
            f for f in cleaned
            if is_video_file(f) or os.path.splitext(f)[1].lower() not in ARCHIVE_CLUTTER_EXTS
        ]
        # If the only non-clutter files left are videos (or small subtitles/etc.), prefer keeping videos clean
        return vids if len(kept) == len(vids) else kept
    return cleaned or files


def _check_archive_error(stderr_text: str, stdout_text: str = "") -> str:
    combined = f"{stderr_text}\n{stdout_text}".lower()
    if any(k in combined for k in ("incorrect password", "wrong password", "encrypted", "password is required", "bad password")):
        return "Archive is password-protected — retry with an Archive Password in Encoding Preset → Customize → Delivery."
    if any(k in combined for k in ("cannot find volume", "next volume", "missing volume", "unexpected end of archive")):
        return "Split archive is incomplete or missing a volume part — ensure all parts are included."
    tail = (stderr_text or stdout_text).strip()[-280:]
    return f"Archive extraction failed: {tail or 'unknown extractor error'}"


def _extract_rar_entry(entry_path: str, extract_dir: str, password: str | None = None) -> list[str]:
    """Extract .rar / .part1.rar / .r00 (including RAR5) using unrar -> unar -> 7z."""
    os.makedirs(extract_dir, exist_ok=True)
    pw = (password or "").strip()

    if _try_ensure_apt_tool("unrar", "unrar"):
        cmd = ["unrar", "x", "-y", "-o+", f"-p{pw}" if pw else "-p-", entry_path, extract_dir + os.sep]
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
        out_files = _collect_files(extract_dir)
        if res.returncode == 0 and out_files:
            return out_files
        err_msg = _check_archive_error(res.stderr, res.stdout)
        if "password-protected" in err_msg or "missing a volume" in err_msg:
            raise RuntimeError(err_msg)
        log_info(f"[archive] unrar returned {res.returncode}; trying fallback extractor...", flush=True)

    if _try_ensure_apt_tool("unar", "unar"):
        shutil.rmtree(extract_dir, ignore_errors=True)
        os.makedirs(extract_dir, exist_ok=True)
        cmd = ["unar", "-force-overwrite", "-no-directory", "-output-directory", extract_dir]
        if pw:
            cmd.extend(["-password", pw])
        else:
            cmd.extend(["-password", ""])
        cmd.append(entry_path)
        res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
        out_files = _collect_files(extract_dir)
        if res.returncode == 0 and out_files:
            return out_files
        err_msg = _check_archive_error(res.stderr, res.stdout)
        if "password-protected" in err_msg or "missing a volume" in err_msg:
            raise RuntimeError(err_msg)

    shutil.rmtree(extract_dir, ignore_errors=True)
    os.makedirs(extract_dir, exist_ok=True)
    _ensure_apt_tool("7z", "p7zip-full")
    cmd = ["7z", "x", "-y", f"-p{pw}", f"-o{extract_dir}", entry_path]
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace")
    out_files = _collect_files(extract_dir)
    if res.returncode == 0 and out_files:
        return out_files
    raise RuntimeError(_check_archive_error(res.stderr, res.stdout))


def _extract_7z_or_zip_entry(
    entry_path: str,
    extract_dir: str,
    password: str | None = None,
    is_split_zip: bool = False,
) -> list[str]:
    """Extract .zip/.z01/.7z/.zip.001/.7z.001/.tar.* with split-zip fallback."""
    _ensure_apt_tool("7z", "p7zip-full")
    os.makedirs(extract_dir, exist_ok=True)
    pw = (password or "").strip()

    res = subprocess.run(
        ["7z", "x", "-y", f"-p{pw}", f"-o{extract_dir}", entry_path],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
    )
    out_files = _collect_files(extract_dir)
    if res.returncode == 0 and out_files:
        return out_files
    err_msg = _check_archive_error(res.stderr, res.stdout)
    if "password-protected" in err_msg:
        raise RuntimeError(err_msg)

    # Fallback for WinZip/Info-ZIP .z01 + .zip splits that p7zip occasionally rejects
    if is_split_zip and _try_ensure_apt_tool("zip", "zip"):
        shutil.rmtree(extract_dir, ignore_errors=True)
        os.makedirs(extract_dir, exist_ok=True)
        combined_zip = os.path.join(extract_dir, "_rejoined_split.zip")
        try:
            z_res = subprocess.run(
                ["zip", "-s", "0", entry_path, "--out", combined_zip],
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                errors="replace",
            )
            if z_res.returncode == 0 and os.path.isfile(combined_zip):
                res2 = subprocess.run(
                    ["7z", "x", "-y", f"-p{pw}", f"-o{extract_dir}", combined_zip],
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    text=True,
                    errors="replace",
                )
                try:
                    os.remove(combined_zip)
                except OSError:
                    pass
                out2 = _collect_files(extract_dir)
                if res2.returncode == 0 and out2:
                    return out2
                raise RuntimeError(_check_archive_error(res2.stderr, res2.stdout))
        finally:
            if os.path.isfile(combined_zip):
                try:
                    os.remove(combined_zip)
                except OSError:
                    pass

    raise RuntimeError(err_msg)


def _concat_raw_split_video(
    sorted_parts: list[str],
    extract_dir: str,
    out_name: str,
    delete_sources: bool = True,
) -> list[str]:
    """Rejoin raw binary-split video volumes (.mp4.001 + .mp4.002) streaming part-by-part to save SSD."""
    os.makedirs(extract_dir, exist_ok=True)
    safe_out = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", out_name).strip().strip(".") or "joined_video.mp4"
    dest = os.path.join(extract_dir, safe_out)
    with open(dest, "wb") as out_fh:
        for p in sorted_parts:
            with open(p, "rb") as in_fh:
                shutil.copyfileobj(in_fh, out_fh, length=8 * 1024 * 1024)
            if delete_sources:
                try:
                    os.remove(p)
                except OSError:
                    pass
    return [dest] if os.path.isfile(dest) and os.path.getsize(dest) > 0 else []


def unpack_archive_file(archive_path: str, extract_dir: str, password: str | None = None, delete_source: bool = True) -> list[str]:
    """Extract a single standalone .zip/.7z/.rar/.tar.* archive and optionally delete it to free SSD."""
    low = archive_path.lower()
    if low.endswith(".rar"):
        files = _extract_rar_entry(archive_path, extract_dir, password=password)
    else:
        files = _extract_7z_or_zip_entry(archive_path, extract_dir, password=password, is_split_zip=False)
    if delete_source:
        try:
            os.remove(archive_path)
        except OSError:
            pass
    return _filter_extracted_files(files)


def unpack_downloaded_files(
    paths: list[str],
    work_dir: str,
    password: str | None = None,
    delete_sources: bool = True,
    depth: int = 0,
) -> list[str]:
    """Smartly group and extract multi-volume archives (.part1.rar, .r00/.rar, .z01/.zip, .7z.001, .mp4.001) + standalone archives."""
    if not paths:
        return []

    buckets: dict[str, list[tuple[str, dict[str, Any]]]] = {}
    head_cands: dict[str, list[tuple[str, dict[str, Any]]]] = {}

    for p in paths:
        tok = _parse_split_volume(p)
        if not tok:
            continue
        gk = tok["group_key"]
        if tok["kind"] in ("rar_head_candidate", "zip_head_candidate"):
            head_cands.setdefault(gk, []).append((p, tok))
        else:
            buckets.setdefault(gk, []).append((p, tok))

    for gk in list(buckets.keys()):
        if gk in head_cands:
            buckets[gk].extend(head_cands[gk])

    split_path_to_group: dict[str, str] = {}
    split_groups: dict[str, list[tuple[str, dict[str, Any]]]] = {}
    for gk, entries in buckets.items():
        if len(entries) >= 2:
            entries_sorted = sorted(entries, key=lambda e: e[1]["part_num"])
            split_groups[gk] = entries_sorted
            for ep, _ in entries_sorted:
                split_path_to_group[ep] = gk

    expanded: list[str] = []
    handled_groups: set[str] = set()
    unpack_seq = 0

    for fpath in paths:
        if not os.path.isfile(fpath):
            continue

        # 1. Multi-volume split archive or raw split video
        if fpath in split_path_to_group:
            gk = split_path_to_group[fpath]
            if gk in handled_groups:
                continue
            handled_groups.add(gk)
            entries = split_groups[gk]
            vol_paths = [e[0] for e in entries]
            non_head = next(
                (e[1] for e in entries if e[1]["kind"] not in ("rar_head_candidate", "zip_head_candidate")),
                entries[0][1],
            )
            kind = non_head["kind"]
            inner_ext = non_head.get("inner_ext") or ""
            stem = non_head.get("stem") or "extracted"
            head_entry = next((e[0] for e in entries if e[1]["is_head"]), None)
            if not head_entry:
                raise RuntimeError(
                    f"Split archive is missing its first/head volume ({kind}, {len(vol_paths)} parts found) — include all parts."
                )

            unpack_seq += 1
            ext_dir = os.path.join(work_dir, f"unpacked_d{depth}_{unpack_seq}")
            log_info(f"[archive] extracting {kind} split set ({len(vol_paths)} parts)...", flush=True)

            if kind == "ext_num" and inner_ext in SPLIT_VIDEO_EXTS:
                extracted = _concat_raw_split_video(
                    vol_paths,
                    ext_dir,
                    out_name=f"{stem}.{inner_ext}",
                    delete_sources=delete_sources,
                )
            elif kind in ("rar_part", "rar_old") or (kind == "ext_num" and inner_ext == "rar"):
                extracted = _extract_rar_entry(head_entry, ext_dir, password=password)
                if delete_sources:
                    for vp in vol_paths:
                        try:
                            os.remove(vp)
                        except OSError:
                            pass
            elif kind == "zip_split":
                extracted = _extract_7z_or_zip_entry(head_entry, ext_dir, password=password, is_split_zip=True)
                if delete_sources:
                    for vp in vol_paths:
                        try:
                            os.remove(vp)
                        except OSError:
                            pass
            else:
                extracted = _extract_7z_or_zip_entry(head_entry, ext_dir, password=password, is_split_zip=False)
                if delete_sources:
                    for vp in vol_paths:
                        try:
                            os.remove(vp)
                        except OSError:
                            pass

            filtered = _filter_extracted_files(extracted)
            # Single-level nested archive support (e.g. .zip.001 containing a .rar)
            if depth == 0 and filtered and not any(is_video_file(x) for x in filtered) and any(is_archive_file(x) for x in filtered):
                filtered = unpack_downloaded_files(filtered, work_dir, password=password, delete_sources=True, depth=1)
            expanded.extend(filtered)
            continue

        # 2. Orphan single split volume (e.g., lone .part2.rar / .z01 / .r00 / .002)
        tok_single = _parse_split_volume(fpath)
        if tok_single and tok_single["kind"] not in ("rar_head_candidate", "zip_head_candidate") and not tok_single["is_head"]:
            raise RuntimeError(
                f"Cannot extract incomplete split archive ({os.path.basename(fpath)} alone) — include all parts or the album link."
            )

        # 3. Single standalone archive (.rar, .zip, .7z, .tar.*)
        if is_archive_file(fpath):
            unpack_seq += 1
            ext_dir = os.path.join(work_dir, f"unpacked_d{depth}_{unpack_seq}")
            log_info(f"[archive] unpacking standalone archive {unpack_seq}...", flush=True)
            extracted = unpack_archive_file(fpath, ext_dir, password=password, delete_source=delete_sources)
            if depth == 0 and extracted and not any(is_video_file(x) for x in extracted) and any(is_archive_file(x) for x in extracted):
                extracted = unpack_downloaded_files(extracted, work_dir, password=password, delete_sources=True, depth=1)
            expanded.extend(extracted)
        else:
            expanded.append(fpath)

    return expanded


def _download_embed_source(
    url: str,
    raw_dir: str,
    config: dict[str, Any],
    headers: dict[str, str],
    cookies_file: str | None = None,
    cookies_text: str | None = None,
    progress_cb: ProgressFn | None = None,
) -> list[str]:
    """Resolve multi-mirror streaming page (Pornkino, SpeedPorn, MixDrop, VOE, LuluStream) and download best quality."""
    from embed_io import resolve_best_embed_candidates

    if progress_cb:
        progress_cb(1.0, None, None, "Probing mirrors for best quality...")
    clean_title, ranked = resolve_best_embed_candidates(url)
    safe_stem = _bunkr_sanitize_out_name(clean_title) or "video"
    # Strip trailing video ext if already in title
    stem_base, stem_ext = os.path.splitext(safe_stem)
    if stem_base and stem_ext.lower() in VIDEO_EXTS:
        safe_stem = stem_base

    last_err = "All streaming mirrors failed"
    for idx, cand in enumerate(ranked, start=1):
        host_lbl = str(cand.get("label") or cand.get("host") or f"Mirror {idx}")
        h_val = int(cand.get("height") or 0)
        q_tag = f" ({h_val}p)" if h_val > 0 else ""
        # Clear any partial files from a previous failed attempt
        for prev in _collect_files(raw_dir):
            try:
                os.remove(prev)
            except OSError:
                pass
        try:
            def _m_cb(pct: float, spd: str | None, eta: int | None, _lbl: str | None, _hl: str = host_lbl, _qt: str = q_tag) -> None:
                if progress_cb:
                    progress_cb(pct, spd, eta, f"Downloading via {_hl}{_qt} ({pct:.0f}%)")

            if cand.get("kind") == "mp4":
                dl_hdrs = {**headers, "Referer": str(cand.get("referer") or url)}
                files = _run_aria2_http(
                    str(cand["url"]),
                    raw_dir,
                    dl_hdrs,
                    out_name=f"{safe_stem}.mp4",
                    progress_cb=_m_cb,
                )
            else:
                hls_cfg = {**config, "referer": str(cand.get("referer") or url), "userAgent": DEFAULT_UA}
                files = _run_ytdlp(
                    str(cand["url"]),
                    raw_dir,
                    hls_cfg,
                    cookies_file=cookies_file,
                    cookies_text=cookies_text,
                    selected_files=None,
                    progress_cb=_m_cb,
                )
                # Rename generic HLS filename (e.g. master [master].mkv) to the clean video title
                if len(files) == 1 and os.path.isfile(files[0]) and safe_stem != "video":
                    ext = os.path.splitext(files[0])[1] or ".mkv"
                    target_path = os.path.join(raw_dir, f"{safe_stem}{ext}")
                    if os.path.abspath(files[0]) != os.path.abspath(target_path):
                        try:
                            os.replace(files[0], target_path)
                            files = [target_path]
                        except OSError:
                            pass
            if files and os.path.isfile(files[0]) and os.path.getsize(files[0]) > 50_000:
                return files
            last_err = f"{host_lbl} returned an empty or invalid file"
        except Exception as exc:
            last_err = f"{host_lbl}: {exc}"
            if idx < len(ranked):
                log_info(f"[embed] {host_lbl} failed ({exc}); falling back to next mirror...", flush=True)
                continue
    raise RuntimeError(f"Failed to download from all streaming mirrors: {last_err}")


def _download_single_part_url(
    part_url: str,
    raw_dir: str,
    config: dict[str, Any],
    headers: dict[str, str],
    cookies_file: str | None,
    hint_name: str | None = None,
    progress_cb: ProgressFn | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> list[str]:
    """Download one constituent URL of a multi-part split archive, preserving its exact volume filename."""
    clean_hint = os.path.basename(hint_name.replace("\\", "/")).strip() if hint_name else None
    ptype = detect_source_type(part_url)
    if ptype == "bunkr":
        return _download_bunkr_file(
            part_url,
            raw_dir,
            headers,
            out_name=clean_hint,
            progress_cb=progress_cb,
            cancel_check=cancel_check,
        )
    if ptype == "pixeldrain":
        m_file = re.search(r"pixeldrain\.(?:com|net)/u/([A-Za-z0-9_-]+)", part_url)
        if m_file:
            fid = m_file.group(1)
            out_nm = clean_hint
            if not out_nm:
                info = requests.get(f"https://pixeldrain.com/api/file/{fid}/info", timeout=15)
                out_nm = info.json().get("name") if info.status_code == 200 else None
            return _run_aria2_http(
                f"https://pixeldrain.com/api/file/{fid}?download",
                raw_dir, headers, out_name=out_nm, progress_cb=progress_cb,
                max_conn=4, conn_timeout=20, max_tries=2, cancel_check=cancel_check,
            )
    if ptype == "dropbox":
        return _run_aria2_http(_rewrite_dropbox(part_url), raw_dir, headers, out_name=clean_hint, cookies_file=cookies_file, progress_cb=progress_cb, cancel_check=cancel_check)
    if ptype == "mediafire":
        direct = _resolve_mediafire(part_url)
        return _run_aria2_http(direct, raw_dir, headers, out_name=clean_hint, progress_cb=progress_cb, cancel_check=cancel_check)
    is_gf = _is_gofile_download_url(part_url)
    dl_headers = _apply_gofile_auth(part_url, headers, strict=is_gf)
    aria_kw = {"max_conn": 4, "conn_timeout": 30, "max_tries": 3} if is_gf else {}
    return _run_aria2_http(part_url, raw_dir, dl_headers, out_name=clean_hint, cookies_file=cookies_file, progress_cb=progress_cb, cancel_check=cancel_check, **aria_kw)


def download_source(
    url: str,
    source_type: str,
    work_dir: str,
    config: dict[str, Any],
    cookies_text: str | None = None,
    selected_files: str | None = None,
    cached_torrent_path: str | None = None,
    progress_cb: ProgressFn | None = None,
    tg_meta: dict[str, Any] | None = None,
    webhook_client: Any = None,
    runtime_ctx: dict[str, Any] | None = None,
    source_urls: list[str] | None = None,
    source_file_names: list[str] | None = None,
    archive_password: str | None = None,
) -> list[str]:
    """Download target URL (or ordered multi-part archive URLs) into work_dir/raw and return local file paths."""
    raw_dir = os.path.join(work_dir, "raw")
    os.makedirs(raw_dir, exist_ok=True)
    cookies_file = _write_cookies_file(cookies_text, work_dir)
    headers = _http_headers(config, cookies_text)

    cancel_fn = (
        (lambda: webhook_client.check_cancelled())
        if (webhook_client is not None and hasattr(webhook_client, "check_cancelled"))
        else None
    )
    downloaded: list[str] = []
    if source_urls and len(source_urls) > 1:
        total_p = len(source_urls)
        names_list = source_file_names or []
        for p_idx, p_url in enumerate(source_urls, start=1):
            if cancel_fn:
                cancel_fn()
            hint_nm = (names_list[p_idx - 1] if p_idx - 1 < len(names_list) else "") or None

            def _mp_cb(pct: float, spd: str | None, eta: int | None, _: str | None, _i: int = p_idx) -> None:
                if progress_cb:
                    overall = ((_i - 1) + pct / 100.0) / total_p * 100.0
                    progress_cb(overall, spd, eta, f"Fetching part {_i}/{total_p} ({overall:.0f}%)")

            downloaded.extend(
                _download_single_part_url(
                    p_url,
                    raw_dir=raw_dir,
                    config=config,
                    headers=headers,
                    cookies_file=cookies_file,
                    hint_name=hint_nm,
                    progress_cb=_mp_cb,
                    cancel_check=cancel_fn,
                )
            )
    elif source_type == "telegram":
        from telegram_io import download_telegram_source

        downloaded = download_telegram_source(
            url=url,
            raw_dir=raw_dir,
            tg_meta=tg_meta or (config.get("tgMeta") if isinstance(config, dict) else None),
            webhook_client=webhook_client,
            progress_cb=progress_cb,
        )

    elif source_type in ("torrent", "magnet"):
        from torrent_io import download_torrent_smart

        target = cached_torrent_path if (cached_torrent_path and os.path.isfile(cached_torrent_path)) else url
        if target.strip().lower().startswith("torrent://"):
            raise RuntimeError("Cached .torrent file was not found; please re-upload the .torrent file.")
        use_warp = bool(config.get("torrentWarp", True)) if isinstance(config, dict) else True
        t_stats: dict[str, Any] = {}
        cancel_fn = (lambda: webhook_client.check_cancelled()) if (webhook_client is not None and hasattr(webhook_client, "check_cancelled")) else None
        downloaded, seed_sess = download_torrent_smart(
            target=target,
            out_dir=raw_dir,
            work_dir=work_dir,
            selected_files=selected_files,
            progress_cb=progress_cb,
            keep_private_seeding=True,
            use_warp=use_warp,
            stats_out=t_stats,
            cancel_check=cancel_fn,
        )
        if runtime_ctx is not None:
            if t_stats:
                runtime_ctx["torrent_stats"] = t_stats
            if seed_sess is not None:
                runtime_ctx["torrent_seeding_session"] = seed_sess

    elif source_type in ("ytdlp", "hls"):
        downloaded = _run_ytdlp(
            url, raw_dir, config, cookies_file=cookies_file,
            cookies_text=cookies_text, selected_files=selected_files, progress_cb=progress_cb
        )

    elif source_type == "pixeldrain":
        m_file = re.search(r"pixeldrain\.(?:com|net)/u/([A-Za-z0-9_-]+)", url)
        m_list = re.search(r"pixeldrain\.(?:com|net)/l/([A-Za-z0-9_-]+)", url)
        if m_list:
            lst = requests.get(f"https://pixeldrain.com/api/list/{m_list.group(1)}", timeout=20).json()
            files_meta = lst.get("files") or []
            wanted = _expand_index_set(selected_files) if selected_files and selected_files != "all" else None
            chosen = [fm for idx, fm in enumerate(files_meta, start=1) if not wanted or idx in wanted]
            total_n = len(chosen)
            for c_idx, fm in enumerate(chosen, start=1):
                def _pd_cb(pct: float, spd: str | None, eta: int | None, _: str | None, _i: int = c_idx) -> None:
                    if progress_cb:
                        overall = ((_i - 1) + pct / 100.0) / max(1, total_n) * 100.0
                        lbl = f"Downloading file {_i}/{total_n} ({pct:.0f}%)" if total_n > 1 else None
                        progress_cb(overall, spd, eta, lbl)
                sub = _run_aria2_http(
                    f"https://pixeldrain.com/api/file/{fm['id']}?download",
                    raw_dir, headers, out_name=fm.get("name"), progress_cb=_pd_cb,
                    max_conn=4, conn_timeout=20, max_tries=2,
                )
                downloaded.extend(sub)
        elif m_file:
            fid = m_file.group(1)
            info = requests.get(f"https://pixeldrain.com/api/file/{fid}/info", timeout=15)
            out_name = info.json().get("name") if info.status_code == 200 else None
            downloaded = _run_aria2_http(
                f"https://pixeldrain.com/api/file/{fid}?download",
                raw_dir, headers, out_name=out_name, progress_cb=progress_cb,
                max_conn=4, conn_timeout=20, max_tries=2,
            )
        else:
            downloaded = _run_aria2_http(url, raw_dir, headers, cookies_file=cookies_file, progress_cb=progress_cb)

    elif source_type == "gofile":
        items, gf_token = _resolve_gofile(url, selected_files=selected_files)
        gf_headers = {**headers, "Cookie": f"accountToken={gf_token}"}
        total_n = len(items)
        for idx, (link, name) in enumerate(items, start=1):
            def _cb(pct: float, spd: str | None, eta: int | None, _: str | None) -> None:
                if progress_cb:
                    overall = ((idx - 1) + pct / 100.0) / total_n * 100.0
                    progress_cb(overall, spd, eta, f"Downloading file {idx}/{total_n} ({overall:.0f}%)")
            downloaded.extend(_run_aria2_http(link, raw_dir, gf_headers, out_name=name, progress_cb=_cb))

    elif source_type == "gdrive":
        import gdown
        out = gdown.download(url=url, output=raw_dir + os.sep, fuzzy=True, quiet=True)
        if out and os.path.isfile(out):
            downloaded = [out]
        else:
            downloaded = _collect_files(raw_dir)
        if not downloaded:
            raise RuntimeError("Google Drive download failed (check link is public / not quota-locked).")

    elif source_type == "dropbox":
        downloaded = _run_aria2_http(_rewrite_dropbox(url), raw_dir, headers, cookies_file=cookies_file, progress_cb=progress_cb)

    elif source_type == "mediafire":
        direct = _resolve_mediafire(url)
        downloaded = _run_aria2_http(direct, raw_dir, headers, progress_cb=progress_cb)

    elif source_type == "mega":
        _ensure_apt_tool("megadl", "megatools")
        res = subprocess.run(["megadl", "--path", raw_dir, url], capture_output=True, text=True, errors="replace")
        downloaded = _collect_files(raw_dir)
        if res.returncode != 0 and not downloaded:
            raise RuntimeError(f"MEGA download failed: {res.stderr[-300:]}")

    elif source_type == "bunkr":
        parsed_bk = urllib.parse.urlparse(url.strip())
        if re.match(r"^/a/[A-Za-z0-9_-]+", parsed_bk.path or "", re.I):
            bk_items = resolve_bunkr_album(url, selected_files=selected_files)
            total_bk = len(bk_items)
            for idx_b, (f_url, f_id, f_hint_name) in enumerate(bk_items, start=1):
                if cancel_fn:
                    cancel_fn()

                def _bk_cb(pct: float, spd: str | None, eta: int | None, _: str | None, _i: int = idx_b) -> None:
                    if progress_cb:
                        overall = ((_i - 1) + pct / 100.0) / total_bk * 100.0
                        progress_cb(overall, spd, eta, f"Downloading Bunkr file {_i}/{total_bk} ({overall:.0f}%)")

                downloaded.extend(
                    _download_bunkr_file(
                        f_url,
                        raw_dir,
                        headers,
                        bunkr_file_id=f_id,
                        out_name=f_hint_name,
                        progress_cb=_bk_cb,
                        cancel_check=cancel_fn,
                    )
                )
        else:
            b_fid = str(config.get("bunkrFileId") or "").strip() or None
            downloaded = _download_bunkr_file(
                url,
                raw_dir,
                headers,
                bunkr_file_id=b_fid,
                progress_cb=progress_cb,
                cancel_check=cancel_fn,
            )

    elif source_type == "embed":
        downloaded = _download_embed_source(
            url=url,
            raw_dir=raw_dir,
            config=config,
            headers=headers,
            cookies_file=cookies_file,
            cookies_text=cookies_text,
            progress_cb=progress_cb,
        )

    else:
        # Direct or archive; attach official GOFILE_TOKEN automatically for *.gofile.io/download/...
        is_gf = _is_gofile_download_url(url)
        dl_headers = _apply_gofile_auth(url, headers, strict=is_gf)
        aria_kw = {"max_conn": 4, "conn_timeout": 30, "max_tries": 3} if is_gf else {}
        # If HTML page is returned on auto-detected direct URL, retry with yt-dlp!
        try:
            downloaded = _run_aria2_http(url, raw_dir, dl_headers, cookies_file=cookies_file, progress_cb=progress_cb, **aria_kw)
        except RuntimeError as exc:
            if "HTML webpage" in str(exc) and not is_gf and config.get("sourceOverride", "auto") == "auto":
                try:
                    downloaded = _download_embed_source(
                        url=url,
                        raw_dir=raw_dir,
                        config=config,
                        headers=headers,
                        cookies_file=cookies_file,
                        cookies_text=cookies_text,
                        progress_cb=progress_cb,
                    )
                except Exception:
                    log_info("[download] direct link served HTML; retrying with yt-dlp...", flush=True)
                    downloaded = _run_ytdlp(
                        url, raw_dir, config, cookies_file=cookies_file,
                        cookies_text=cookies_text, selected_files=selected_files, progress_cb=progress_cb
                    )
            else:
                raise

    # Deduplicate preserving order
    seen: set[str] = set()
    unique: list[str] = []
    for p in downloaded:
        ap = os.path.abspath(p)
        if ap not in seen and os.path.isfile(ap) and os.path.getsize(ap) > 0:
            seen.add(ap)
            unique.append(ap)

    # Guard against accidentally saved HTML error files from direct aria2c
    if len(unique) == 1 and os.path.getsize(unique[0]) < 512_000 and not is_video_file(unique[0]):
        with open(unique[0], "rb") as fh:
            head = fh.read(256).lower()
        if b"<!doctype html" in head or b"<html" in head:
            if config.get("sourceOverride", "auto") == "auto" and source_type == "direct":
                os.remove(unique[0])
                log_info("[download] detected HTML response; falling back to yt-dlp...", flush=True)
                return _run_ytdlp(
                    url, raw_dir, config, cookies_file=cookies_file,
                    cookies_text=cookies_text, selected_files=selected_files, progress_cb=progress_cb
                )
            raise RuntimeError("Downloaded file is an HTML page, not a video (check auth/cookies or URL).")

    # Auto-unpack multi-volume & standalone archives if enabled
    if config.get("unpackArchives", True) and any(is_archive_file(f) for f in unique):
        if webhook_client is not None and hasattr(webhook_client, "progress"):
            webhook_client.progress("probing", "Extracting archive...", 31.0, force=True)
        unique = unpack_downloaded_files(unique, work_dir, password=archive_password, delete_sources=True)

    if not unique:
        raise RuntimeError("Download completed but produced zero files.")
    return unique


def inspect_source(
    url: str,
    source_type: str,
    work_dir: str,
    config: dict[str, Any] | None = None,
    cookies_text: str | None = None,
) -> dict[str, Any]:
    """Fast metadata-only inspection (for magnet DHT lookup or yt-dlp playlists)."""
    cfg = config or {}
    cfg_ov = (cfg.get("sourceOverride") or "").strip()
    eff_ov = cfg_ov if (cfg_ov and cfg_ov != "auto") else (source_type or "auto")
    stype = detect_source_type(url, eff_ov)
    meta_dir = os.path.join(work_dir, "meta")
    os.makedirs(meta_dir, exist_ok=True)

    if stype in ("magnet", "torrent"):
        use_warp = bool(cfg.get("torrentWarp", True))
        if url.strip().lower().startswith("magnet:"):
            from torrent_io import resolve_magnet_via_transmission

            tx_res = resolve_magnet_via_transmission(url, meta_dir, timeout_sec=180, use_warp=use_warp)
            if tx_res and tx_res.get("files"):
                return tx_res

        tpath = resolve_torrent_metadata(url, meta_dir, timeout_sec=180, use_warp=use_warp)
        from torrent_io import extract_and_mask_torrent_secrets, parse_torrent_file

        meta = parse_torrent_file(tpath)
        extract_and_mask_torrent_secrets(meta)
        items = [
            {
                "id": f["id"],
                "name": f["name"],
                "path": f["path"],
                "sizeBytes": f["sizeBytes"],
                "isVideo": f["isVideo"],
                "ext": f["ext"],
            }
            for f in meta["files"]
        ]
        torrent_b64: str | None = None
        if os.path.getsize(tpath) <= 2_500_000:
            with open(tpath, "rb") as fh:
                torrent_b64 = base64.b64encode(fh.read()).decode("ascii")
        return {
            "source_type": stype,
            "title": meta["name"],
            "files": items,
            "total_size_bytes": meta["total_size_bytes"],
            "torrent_b64": torrent_b64,
        }

    # yt-dlp flat playlist / single video JSON inspection
    cookies_file = _write_cookies_file(cookies_text, work_dir)
    cmd = ["yt-dlp", "--dump-single-json", "--flat-playlist", "--no-warnings", "--no-color"]
    if cookies_file:
        cmd.extend(["--cookies", cookies_file])
    if cfg.get("referer"):
        cmd.extend(["--referer", cfg["referer"].strip()])
    cmd.append(url)
    res = subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=120)
    if res.returncode != 0 or not res.stdout.strip():
        raise RuntimeError(f"Remote inspection failed: {(res.stderr or 'no metadata')[-300:]}")
    info = json.loads(res.stdout)
    entries = info.get("entries")
    files: list[dict[str, Any]] = []
    if isinstance(entries, list) and entries:
        for idx, ent in enumerate(entries, start=1):
            if not isinstance(ent, dict):
                continue
            name = ent.get("title") or f"Video {idx}"
            size = ent.get("filesize") or ent.get("filesize_approx")
            dur = ent.get("duration")
            h = ent.get("height")
            files.append({
                "id": str(idx),
                "name": name,
                "path": name,
                "sizeBytes": int(size) if size else None,
                "durationSec": float(dur) if dur else None,
                "resolution": f"{h}p" if h else None,
                "isVideo": True,
                "ext": f".{ent.get('ext') or 'mp4'}",
                "directUrl": ent.get("webpage_url") or ent.get("url"),
            })
    else:
        size = info.get("filesize") or info.get("filesize_approx")
        h = info.get("height")
        files.append({
            "id": "1",
            "name": info.get("title") or "Video",
            "path": info.get("title") or "Video",
            "sizeBytes": int(size) if size else None,
            "durationSec": float(info["duration"]) if info.get("duration") else None,
            "resolution": f"{h}p" if h else None,
            "isVideo": True,
            "ext": f".{info.get('ext') or 'mp4'}",
        })

    total = sum(int(f["sizeBytes"]) for f in files if f.get("sizeBytes")) or None
    return {
        "source_type": "ytdlp",
        "title": info.get("title") or "Media",
        "files": files,
        "total_size_bytes": total,
        "torrent_b64": None,
    }
