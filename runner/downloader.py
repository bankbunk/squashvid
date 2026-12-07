"""Multi-source downloader & remote inspector with live progress and smart size probing."""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import subprocess
import time
import urllib.parse
from typing import Any, Callable

import requests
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


def is_archive_file(path: str) -> bool:
    lower = path.lower()
    if lower.endswith((".tar.gz", ".tar.xz", ".tar.bz2")):
        return True
    return os.path.splitext(lower)[1] in ARCHIVE_EXTS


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
    if re.search(r"(^|\.)bunkr[a-z]*\.[a-z]{2,}$", host):
        return "bunkr"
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


def _is_gofile_download_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").lower()
    return (host == "gofile.io" or host.endswith(".gofile.io")) and path.startswith("/download/")


def _apply_gofile_auth(url: str, headers: dict[str, str]) -> dict[str, str]:
    """Attach configured GOFILE_TOKEN cookie & Referer for official Gofile download URLs."""
    if not _is_gofile_download_url(url):
        return headers
    token = (os.environ.get("GOFILE_TOKEN") or "").strip()
    out = dict(headers)
    if token:
        cur_cookie = out.get("Cookie", "")
        if not re.search(r"(^|;\s*)accountToken=", cur_cookie, re.I):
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
    token = (os.environ.get("GOFILE_TOKEN") or "").strip()
    if not token:
        raise RuntimeError(
            "Gofile /d/ folder API requires a Premium GOFILE_TOKEN; "
            "paste direct *.gofile.io/download/... file link(s) instead."
        )
    sess = requests.Session()
    sess.headers.update({"User-Agent": DEFAULT_UA})
    r = sess.get(
        f"https://api.gofile.io/contents/{content_id}",
        headers={"Authorization": f"Bearer {token}"},
        timeout=25,
    )
    data = r.json() if r.headers.get("Content-Type", "").lower().startswith("application/json") else {}
    status = data.get("status")
    if status == "error-notPremium" or r.status_code == 401:
        raise RuntimeError(
            "Gofile /d/ folder listing requires a Premium plan (error-notPremium). "
            "Paste direct *.gofile.io/download/... file link(s) instead."
        )
    if status != "ok":
        raise RuntimeError(f"Gofile returned status: {status or f'HTTP {r.status_code}'}")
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


def _resolve_bunkr(url: str) -> tuple[str, str]:
    """Resolve a Bunkr share page (/f/ or /v/) to a direct media URL + referer."""
    parsed = urllib.parse.urlparse(url)
    host = (parsed.hostname or "").lower()
    if any(ext in parsed.path.lower() for ext in VIDEO_EXTS) and not parsed.path.lower().startswith(("/f/", "/v/", "/d/")):
        return url, "https://get.bunkrr.su/"
    from curl_cffi import requests as cfreq

    resp = cfreq.get(url, impersonate="chrome", timeout=25)
    if resp.status_code != 200:
        return url, f"https://{host}/"
    html = resp.text
    # Try /api/vs decryption (current Bunkr slug endpoint)
    slug_m = re.search(r"/(?:f|v|d)/([A-Za-z0-9._-]+)", parsed.path)
    if slug_m:
        try:
            vs = cfreq.post(
                f"https://{host}/api/vs",
                json={"slug": slug_m.group(1)},
                headers={"Referer": url, "Origin": f"https://{host}"},
                impersonate="chrome",
                timeout=20,
            )
            if vs.status_code == 200:
                vj = vs.json()
                if vj.get("encrypted") and vj.get("url") and vj.get("timestamp"):
                    key = f"SECRET_KEY_{int(vj['timestamp']) // 3600}".encode("utf-8")
                    raw = base64.b64decode(vj["url"])
                    decoded = bytes(b ^ key[i % len(key)] for i, b in enumerate(raw)).decode("utf-8")
                    if decoded.startswith("http"):
                        return decoded, f"https://{host}/"
                elif vj.get("url", "").startswith("http"):
                    return vj["url"], f"https://{host}/"
        except Exception:
            pass
    soup = BeautifulSoup(html, "html.parser")
    for sel in ("video source[src]", "a#czmDownload[href]", "a[download][href]"):
        el = soup.select_one(sel)
        if el:
            src = el.get("src") or el.get("href")
            if src and str(src).startswith("http"):
                return str(src), f"https://{host}/"
    return url, f"https://{host}/"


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
) -> list[str]:
    _ensure_apt_tool("aria2c", "aria2")
    os.makedirs(out_dir, exist_ok=True)
    cmd = [
        "aria2c",
        "--dir", out_dir,
        f"--max-connection-per-server={max_conn}",
        f"--split={max_conn}",
        "--min-split-size=2M",
        "--continue=true",
        f"--max-tries={max_tries}",
        "--retry-wait=4",
        f"--timeout={conn_timeout}",
        "--connect-timeout=20",
        "--content-disposition-default-utf8=true",
        "--auto-file-name-renaming=true",
        "--file-allocation=none",
        "--summary-interval=2",
        "--console-log-level=warn",
        "--download-result=hide",
        "--allow-overwrite=true",
    ]
    if out_name:
        safe_out = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", out_name).strip().strip(".")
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
    for raw in proc.stdout:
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

    rc = proc.wait()
    files = _collect_files(out_dir)
    if rc == 0 and files:
        return files

    # Fallback to streaming requests (handles servers rejecting range/aria2c)
    log_info(f"[download] aria2c exited {rc}; attempting HTTP stream fallback...", flush=True)
    resp = requests.get(url, headers=headers, stream=True, allow_redirects=True, timeout=(30, 180))
    if resp.status_code >= 400:
        raise RuntimeError(f"Download failed with HTTP {resp.status_code}")
    ctype = (resp.headers.get("Content-Type") or "").lower()
    if "text/html" in ctype:
        resp.close()
        raise RuntimeError(
            "Server returned an HTML webpage instead of a media file (expired link, login wall, or try yt-dlp mode)."
        )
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
    fname = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", fname)
    dest = os.path.join(out_dir, fname)
    total = int(resp.headers.get("Content-Length") or 0)
    done = 0
    t0 = time.monotonic()
    with open(dest, "wb") as fh:
        for chunk in resp.iter_content(chunk_size=4 * 1024 * 1024):
            if not chunk:
                continue
            fh.write(chunk)
            done += len(chunk)
            if progress_cb and total > 0:
                elapsed = max(0.1, time.monotonic() - t0)
                mbps = (done / 1_000_000) / elapsed
                eta_s = int((total - done) / max(1, done / elapsed))
                progress_cb((done / total) * 100.0, f"{mbps:.1f} MB/s", eta_s, None)
    return [dest]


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


def unpack_archive_file(archive_path: str, extract_dir: str) -> list[str]:
    """Extract .zip/.7z/.rar/.tar.* and delete the archive immediately to free SSD."""
    _ensure_apt_tool("7z", "p7zip-full")
    os.makedirs(extract_dir, exist_ok=True)
    res = subprocess.run(
        ["7z", "x", "-y", f"-o{extract_dir}", archive_path],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
    )
    if res.returncode != 0:
        raise RuntimeError(f"Archive extraction failed: {res.stderr[-250:]}")
    try:
        os.remove(archive_path)
    except OSError:
        pass
    return _collect_files(extract_dir)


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
) -> list[str]:
    """Download target URL into work_dir/raw and return list of local file paths."""
    raw_dir = os.path.join(work_dir, "raw")
    os.makedirs(raw_dir, exist_ok=True)
    cookies_file = _write_cookies_file(cookies_text, work_dir)
    headers = _http_headers(config, cookies_text)

    downloaded: list[str] = []
    if source_type == "telegram":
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
                    progress_cb(overall, spd, eta, f"Downloading file {idx}/{total_n}")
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
        direct, ref = _resolve_bunkr(url)
        bk_headers = {**headers, "Referer": ref}
        downloaded = _run_aria2_http(direct, raw_dir, bk_headers, progress_cb=progress_cb)

    else:
        # Direct or archive; attach official GOFILE_TOKEN automatically for *.gofile.io/download/...
        dl_headers = _apply_gofile_auth(url, headers)
        is_gf = _is_gofile_download_url(url)
        aria_kw = {"max_conn": 4, "conn_timeout": 30, "max_tries": 3} if is_gf else {}
        # If HTML page is returned on auto-detected direct URL, retry with yt-dlp!
        try:
            downloaded = _run_aria2_http(url, raw_dir, dl_headers, cookies_file=cookies_file, progress_cb=progress_cb, **aria_kw)
        except RuntimeError as exc:
            if "HTML webpage" in str(exc) and not is_gf and config.get("sourceOverride", "auto") == "auto":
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

    # Auto-unpack archives if enabled
    if config.get("unpackArchives", True):
        expanded: list[str] = []
        for idx, fpath in enumerate(unique):
            if is_archive_file(fpath):
                ext_dir = os.path.join(work_dir, f"unpacked_{idx}")
                log_info(f"[download] unpacking archive {idx + 1}...", flush=True)
                expanded.extend(unpack_archive_file(fpath, ext_dir))
            else:
                expanded.append(fpath)
        unique = expanded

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
