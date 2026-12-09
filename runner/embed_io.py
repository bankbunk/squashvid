"""Multi-mirror stream embed resolver (Pornkino, SpeedPorn, MixDrop, VOE, LuluStream).

Automatically probes all captcha-free streaming mirrors on a page in parallel,
compares real resolution / bitrate / format, picks the highest-quality stream
(respecting runner disk limits), and provides an ordered fallback list.
"""

from __future__ import annotations

import base64
import concurrent.futures
import html as html_lib
import json
import os
import re
import subprocess
import urllib.parse
from typing import Any

import requests

from crypto_util import log_info, mask_url, mask_value

DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
)

MAX_SAFE_STREAM_BYTES = 45 * 1024 ** 3  # 45 GB ceiling (10–20 GB files are totally fine)

EMBED_PAGE_HOST_RE = re.compile(r"(^|\.)(?:pornkino|speedporn)\.[a-z]{2,}$", re.I)
MIXDROP_HOST_RE = re.compile(r"(^|\.)(?:mixdrop|mxdrop|mdy48tn97|mdfx9dc8n|md3b0j6hj)\.[a-z]{2,}$", re.I)
VOE_HOST_RE = re.compile(r"(^|\.)voe\.[a-z]{2,}$", re.I)
LULU_HOST_RE = re.compile(r"(^|\.)(?:lulustream|luluvdo|luluvid|lplaygo|lulu)\.[a-z]{2,}$", re.I)


def is_embed_source_host(host: str) -> bool:
    h = (host or "").strip().lower()
    return bool(
        EMBED_PAGE_HOST_RE.search(h)
        or MIXDROP_HOST_RE.search(h)
        or VOE_HOST_RE.search(h)
        or LULU_HOST_RE.search(h)
    )


def classify_embed_host(url: str, hint: str = "") -> str | None:
    """Return canonical extractor name ('mixdrop', 'voe', 'lulustream') or None if unsupported/captcha."""
    h_hint = (hint or "").strip().lower()
    if "dood" in h_hint or "playmogo" in h_hint:
        return None
    try:
        host = (urllib.parse.urlparse(url).hostname or "").lower()
    except ValueError:
        return None
    if MIXDROP_HOST_RE.search(host) or "mixdrop" in h_hint:
        return "mixdrop"
    if VOE_HOST_RE.search(host) or h_hint == "voe":
        return "voe"
    if LULU_HOST_RE.search(host) or "lulu" in h_hint:
        return "lulustream"
    return None


def clean_embed_title(raw: str | None) -> str:
    """Strip boilerplate prefixes/suffixes from aggregator page headings."""
    if not raw:
        return ""
    s = html_lib.unescape(re.sub(r"<[^>]+>", " ", raw))
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^(?:Screening|Watch)\s*[:\-]?\s+", "", s, flags=re.I)
    s = re.sub(r"\s+(?:Porn\s+Movie|Full\s+Movie|Movie|Video)?\s*Online\s+Free\s*$", "", s, flags=re.I)
    s = re.sub(r"\s*[-|–]\s*(?:PornKino|SpeedPorn)\s*$", "", s, flags=re.I)
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", s).strip(" .")
    return s[:160]


def _http_get(url: str, referer: str | None = None, timeout: int = 20) -> tuple[int, str, str]:
    hdrs = {
        "User-Agent": DEFAULT_UA,
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
    }
    if referer:
        hdrs["Referer"] = referer
    try:
        from curl_cffi import requests as cfreq

        r = cfreq.get(url, headers=hdrs, impersonate="chrome", timeout=timeout, allow_redirects=True)
        return int(r.status_code), r.text, str(r.url)
    except Exception:
        r2 = requests.get(url, headers=hdrs, timeout=timeout, allow_redirects=True)
        return int(r2.status_code), r2.text, str(r2.url)


def _unpack_dean_edwards(p: str, a: int, c: int, k: list[str]) -> str:
    chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"

    def _base_n(num: int, base: int) -> str:
        if num == 0:
            return "0"
        out = ""
        while num:
            out = chars[num % base] + out
            num //= base
        return out

    table = {
        _base_n(i, a): (k[i] if i < len(k) and k[i] else _base_n(i, a))
        for i in range(c - 1, -1, -1)
    }
    return re.sub(r"\b\w+\b", lambda m: table.get(m.group(0), m.group(0)), p)


def _find_unpacked_blocks(html_text: str) -> list[str]:
    blocks: list[str] = []
    pat = re.compile(
        r"eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)"
    )
    for m in pat.finditer(html_text):
        p = m.group(1).replace("\\'", "'").replace("\\\\", "\\")
        try:
            blocks.append(_unpack_dean_edwards(p, int(m.group(2)), int(m.group(3)), m.group(4).split("|")))
        except Exception:
            continue
    return blocks


def _probe_m3u8_quality(m3u8_url: str, referer: str) -> tuple[int, int]:
    """Return (max_height, max_bitrate_kbps) from an HLS master playlist."""
    try:
        st, text, _ = _http_get(m3u8_url, referer=referer, timeout=15)
        if st != 200 or "#EXTM3U" not in text:
            return 0, 0
        best_h = 0
        best_br = 0
        for line in text.splitlines():
            if not line.startswith("#EXT-X-STREAM-INF:"):
                continue
            rm = re.search(r"RESOLUTION=(\d+)x(\d+)", line, re.I)
            bm = re.search(r"BANDWIDTH=(\d+)", line, re.I)
            h = int(rm.group(2)) if rm else 0
            br = int(int(bm.group(1)) / 1000) if bm else 0
            if (h, br) > (best_h, best_br):
                best_h, best_br = h, br
        return best_h, best_br
    except Exception:
        return 0, 0


def _probe_mp4_remote(mp4_url: str, referer: str) -> dict[str, Any]:
    """Confirm MP4 is live (HTTP 206/200) and probe real height, bitrate, duration, size."""
    info: dict[str, Any] = {"ok": False, "size_bytes": 0, "height": 0, "bitrate_kbps": 0, "duration_sec": 0.0}
    try:
        r = requests.get(
            mp4_url,
            headers={"User-Agent": DEFAULT_UA, "Referer": referer, "Range": "bytes=0-1023"},
            timeout=15,
            allow_redirects=True,
        )
        ctype = (r.headers.get("Content-Type") or "").lower()
        if r.status_code not in (200, 206) or "text/html" in ctype or len(r.content) < 32:
            return info
        cr = r.headers.get("Content-Range") or ""
        m_tot = re.search(r"/(\d+)$", cr)
        if m_tot:
            info["size_bytes"] = int(m_tot.group(1))
        else:
            cl = r.headers.get("Content-Length") or ""
            if cl.isdigit():
                info["size_bytes"] = int(cl)
        info["ok"] = True
    except Exception:
        return info

    # Fast ffprobe header read for exact resolution + bitrate (non-fatal if slow/unavailable)
    try:
        cmd = [
            "ffprobe",
            "-v", "error",
            "-probesize", "1000000",
            "-analyzeduration", "2000000",
            "-headers", f"Referer: {referer}\r\nUser-Agent: {DEFAULT_UA}\r\n",
            "-show_entries", "stream=codec_type,width,height:format=duration,size,bit_rate",
            "-of", "json",
            mp4_url,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=20, check=False)
        if res.returncode == 0 and res.stdout.strip():
            data = json.loads(res.stdout)
            v = next((s for s in (data.get("streams") or []) if s.get("codec_type") == "video"), None)
            fmt = data.get("format") or {}
            if v and v.get("height"):
                info["height"] = int(v["height"])
            if fmt.get("bit_rate") and str(fmt["bit_rate"]).isdigit():
                info["bitrate_kbps"] = int(int(fmt["bit_rate"]) / 1000)
            if fmt.get("duration"):
                info["duration_sec"] = float(fmt["duration"])
            if fmt.get("size") and str(fmt["size"]).isdigit() and not info["size_bytes"]:
                info["size_bytes"] = int(fmt["size"])
    except Exception:
        pass
    return info


def extract_mixdrop(embed_url: str, page_referer: str) -> dict[str, Any] | None:
    st, body, final_url = _http_get(embed_url, referer=page_referer, timeout=20)
    if st != 200 or not body:
        return None
    if any(k in body.lower() for k in ("cf-turnstile", "challenges.cloudflare.com", "we are sorry", "file not found")):
        return None
    mp4_url = ""
    for block in _find_unpacked_blocks(body):
        m = re.search(r'wurl\s*=\s*"([^"]+)"', block) or re.search(r'https?://[^\s"\'<>\\]+\.mp4[^\s"\'<>\\]*', block)
        if m:
            raw_u = m.group(1) if m.lastindex else m.group(0)
            if raw_u.startswith("//"):
                raw_u = "https:" + raw_u
            if raw_u.startswith("http"):
                mp4_url = raw_u
                break
    if not mp4_url:
        return None
    ref = final_url or embed_url
    pr = _probe_mp4_remote(mp4_url, ref)
    if not pr["ok"]:
        return None
    return {
        "host": "MixDrop",
        "kind": "mp4",
        "url": mp4_url,
        "referer": ref,
        "height": pr["height"],
        "bitrate_kbps": pr["bitrate_kbps"],
        "size_bytes": pr["size_bytes"],
        "duration_sec": pr["duration_sec"],
    }


def _decode_voe_json_blob(encoded: str) -> dict[str, Any] | None:
    """Decode VOE's standard ROT13 + token-strip + b64 + shift-3 + reverse + b64 JSON payload."""
    try:
        s1 = "".join(
            chr((ord(c) - 65 + 13) % 26 + 65) if "A" <= c <= "Z"
            else chr((ord(c) - 97 + 13) % 26 + 97) if "a" <= c <= "z"
            else c
            for c in encoded
        )
        for tok in ("@$", "^^", "~@", "%?", "*~", "!!", "#&"):
            s1 = s1.replace(tok, "")
        s2 = base64.b64decode(s1 + "=" * (-len(s1) % 4)).decode("latin1")
        s3 = "".join(chr(ord(c) - 3) for c in s2)[::-1]
        obj = json.loads(base64.b64decode(s3 + "=" * (-len(s3) % 4)).decode("utf-8"))
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def extract_voe(embed_url: str, page_referer: str) -> dict[str, Any] | None:
    st, body, final_url = _http_get(embed_url, referer=page_referer, timeout=20)
    if st != 200 or not body:
        return None
    # VOE almost always serves a tiny HTML stub that JS-redirects to a rotating mirror domain
    jr = re.search(r"window\.location\.href\s*=\s*['\"](https?://[^'\"]+)['\"]", body)
    if jr:
        st, body, final_url = _http_get(jr.group(1), referer=final_url or embed_url, timeout=20)
        if st != 200 or not body:
            return None
    if any(k in body.lower() for k in ("cf-turnstile", "challenges.cloudflare.com", "404 - not found")):
        return None

    ref = f"https://{urllib.parse.urlparse(final_url).hostname}/" if final_url else embed_url
    hls_url = ""
    direct_url = ""

    # 1. Decode <script type="application/json"> payload
    for jm in re.finditer(r'<script[^>]+type=["\']application/json["\'][^>]*>([\s\S]*?)</script>', body, re.I):
        try:
            arr = json.loads(jm.group(1).strip())
            if isinstance(arr, list) and arr and isinstance(arr[0], str):
                obj = _decode_voe_json_blob(arr[0])
                if obj:
                    src = str(obj.get("source") or "").strip()
                    d_u = str(obj.get("direct_access_url") or "").strip()
                    if src.startswith("http"):
                        hls_url = src
                    if d_u.startswith("http"):
                        direct_url = d_u
                    if hls_url or direct_url:
                        break
        except Exception:
            continue

    # 2. Fallback: inline 'hls': b64 or plain m3u8
    if not hls_url:
        m_h = re.search(r"['\"]hls['\"]\s*:\s*['\"]([^'\"]+)['\"]", body)
        if m_h:
            val = m_h.group(1)
            if val.startswith("http"):
                hls_url = val
            else:
                try:
                    dec = base64.b64decode(val + "=" * (-len(val) % 4)).decode("utf-8")
                    if dec.startswith("http"):
                        hls_url = dec
                except Exception:
                    pass
    if not hls_url:
        m3 = re.search(r'https?://[^\s"\'<>\\]+\.m3u8[^\s"\'<>\\]*', body)
        if m3:
            hls_url = m3.group(0)

    # Prefer VOE's fast HLS (sp=2500) over VOE's speed-capped direct_access_url (sp=380)
    if hls_url:
        h, br = _probe_m3u8_quality(hls_url, ref)
        if h > 0 or br > 0:
            return {
                "host": "VOE",
                "kind": "hls",
                "url": hls_url,
                "referer": ref,
                "height": h,
                "bitrate_kbps": br,
                "size_bytes": 0,
                "duration_sec": 0.0,
            }
    if direct_url:
        pr = _probe_mp4_remote(direct_url, ref)
        if pr["ok"]:
            return {
                "host": "VOE",
                "kind": "mp4",
                "url": direct_url,
                "referer": ref,
                "height": pr["height"],
                "bitrate_kbps": pr["bitrate_kbps"],
                "size_bytes": pr["size_bytes"],
                "duration_sec": pr["duration_sec"],
            }
    return None


def extract_lulustream(embed_url: str, page_referer: str) -> dict[str, Any] | None:
    st, body, final_url = _http_get(embed_url, referer=page_referer, timeout=20)
    if st != 200 or not body:
        return None
    if any(k in body.lower() for k in ("cf-turnstile", "challenges.cloudflare.com", "file was deleted")):
        return None
    m3u8_url = ""
    for block in _find_unpacked_blocks(body):
        m = re.search(r'https?://[^\s"\'<>\\]+\.m3u8[^\s"\'<>\\]*', block)
        if m:
            m3u8_url = m.group(0)
            break
    if not m3u8_url:
        m_plain = re.search(r'https?://[^\s"\'<>\\]+\.m3u8[^\s"\'<>\\]*', body)
        if m_plain:
            m3u8_url = m_plain.group(0)
    if not m3u8_url:
        return None
    ref = final_url or embed_url
    h, br = _probe_m3u8_quality(m3u8_url, ref)
    if h == 0 and br == 0:
        return None
    return {
        "host": "LuluStream",
        "kind": "hls",
        "url": m3u8_url,
        "referer": ref,
        "height": h,
        "bitrate_kbps": br,
        "size_bytes": 0,
        "duration_sec": 0.0,
    }


def parse_embed_page_html(page_html: str, page_url: str) -> tuple[str, list[tuple[str, str, str]]]:
    """Extract (clean_title, [(extractor_kind, label, embed_url), ...]) from an aggregator HTML page."""
    h1_m = re.search(r"<h1[^>]*>([\s\S]*?)</h1>", page_html, re.I)
    title_m = re.search(r"<title[^>]*>([\s\S]*?)</title>", page_html, re.I)
    title = clean_embed_title(h1_m.group(1) if h1_m else (title_m.group(1) if title_m else ""))

    raw_entries: list[tuple[str, str, str]] = []
    seen_urls: set[str] = set()

    def _add(u: str, label: str = "", hint: str = "") -> None:
        u = u.strip()
        if not u.startswith(("http://", "https://")) or u in seen_urls:
            return
        kind = classify_embed_host(u, hint or label)
        if not kind:
            return
        seen_urls.add(u)
        raw_entries.append((kind, label or kind.title(), u))

    # 1. WordPress HLM player `data-servers="[...]"` JSON (used by Pornkino, SpeedPorn, and sister sites)
    for m_ds in re.finditer(r'data-servers="([^"]+)"', page_html, re.I):
        try:
            arr = json.loads(html_lib.unescape(m_ds.group(1)))
            if isinstance(arr, list):
                for item in arr:
                    if isinstance(item, dict) and item.get("u"):
                        _add(str(item["u"]), str(item.get("l") or ""), str(item.get("x") or ""))
        except Exception:
            continue

    # 2. Generic fallback: <iframe src="..."> pointing to MixDrop / VOE / LuluStream
    for m_if in re.finditer(r'<iframe[^>]+src=["\'](https?://[^"\']+)["\']', page_html, re.I):
        _add(m_if.group(1))

    return title, raw_entries


def _rank_score(cand: dict[str, Any]) -> tuple[int, int, int]:
    """Higher tuple wins: (resolution_height, effective_bitrate_kbps, is_direct_mp4)."""
    h = int(cand.get("height") or 0)
    br = int(cand.get("bitrate_kbps") or 0)
    is_mp4 = 1 if cand.get("kind") == "mp4" else 0
    # Slight +150 kbps tiebreak bonus for direct 16x aria2c MP4 at the same resolution
    eff_br = br + (150 if is_mp4 else 0)
    return (h, eff_br, is_mp4)


def resolve_best_embed_candidates(
    url: str,
    prefetched_html: str | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    """Probe all captcha-free mirrors in parallel and return (clean_title, ranked_candidates)."""
    clean_url = url.strip()
    standalone_kind = classify_embed_host(clean_url)
    title = ""
    targets: list[tuple[str, str, str]] = []

    if standalone_kind:
        targets = [(standalone_kind, standalone_kind.title(), clean_url)]
    else:
        body = prefetched_html
        if body is None:
            st, body, _ = _http_get(clean_url, timeout=22)
            if st in (404, 410):
                raise RuntimeError(f"Video page not found (HTTP {st})")
            if st == 403:
                raise RuntimeError(
                    "Video page returned HTTP 403 to the runner IP (anti-bot/region block). "
                    "You can paste a direct MixDrop, VOE, or LuluStream link from the page instead."
                )
            if st != 200 or not body:
                raise RuntimeError(f"Failed to load video page (HTTP {st})")
        title, targets = parse_embed_page_html(body, clean_url)
        if not targets:
            raise RuntimeError(
                "No supported captcha-free streaming mirrors (MixDrop / VOE / LuluStream) found on this page."
            )

    # Prefer 1 mirror per unique host first (MixDrop, VOE, LuluStream) for fast parallel probing,
    # then append up to 1 extra backup mirror if slots remain.
    picked: list[tuple[str, str, str]] = []
    seen_kinds: set[str] = set()
    extras: list[tuple[str, str, str]] = []
    for t in targets:
        if t[0] not in seen_kinds:
            seen_kinds.add(t[0])
            picked.append(t)
        else:
            extras.append(t)
    for ex in extras:
        if len(picked) >= 4:
            break
        picked.append(ex)

    def _probe_one(entry: tuple[str, str, str]) -> dict[str, Any] | None:
        kind, lbl, eu = entry
        try:
            if kind == "mixdrop":
                res = extract_mixdrop(eu, clean_url)
            elif kind == "voe":
                res = extract_voe(eu, clean_url)
            elif kind == "lulustream":
                res = extract_lulustream(eu, clean_url)
            else:
                return None
            if res:
                res["label"] = lbl
                res["embed_url"] = eu
                mask_url(res.get("url"))
            return res
        except Exception:
            return None

    results: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(4, len(picked))) as pool:
        for res in pool.map(_probe_one, picked):
            if not res:
                continue
            sz = int(res.get("size_bytes") or 0)
            if sz > MAX_SAFE_STREAM_BYTES:
                continue
            results.append(res)

    if not results:
        raise RuntimeError(
            f"All {len(picked)} mirror(s) failed or were deleted ({', '.join(lbl for _, lbl, _ in picked)})."
        )

    results.sort(key=_rank_score, reverse=True)
    if title:
        mask_value(title)
    top = results[0]
    summary_parts = [
        f"{c.get('label', c['host'])}({c.get('height') or '?'}p/{c.get('bitrate_kbps') or '?'}k/{c['kind']})"
        for c in results
    ]
    log_info(
        f"[embed] selected {top.get('label', top['host'])} "
        f"({top.get('height') or '?'}p · {top.get('bitrate_kbps') or '?'}k · {top['kind']}) "
        f"from {len(results)} mirror(s): {', '.join(summary_parts)}",
        flush=True,
    )
    return title, results
