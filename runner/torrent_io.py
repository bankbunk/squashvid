"""BitTorrent & magnet engine backed by genuine qBittorrent-nox (libtorrent 2.0), with Transmission & aria2 fallbacks."""

from __future__ import annotations

import base64
import json
import os
import random
import re
import shutil
import socket
import subprocess
import time
import urllib.parse
from typing import Any, Callable

import requests

from crypto_util import log_info, mask_path, mask_url, mask_value

VIDEO_EXTS = {
    ".mp4", ".mkv", ".mov", ".avi", ".wmv", ".flv", ".webm", ".m4v",
    ".ts", ".m2ts", ".mts", ".mpg", ".mpeg", ".vob", ".ogv", ".3gp",
    ".divx", ".rmvb", ".asf", ".f4v",
}

PUBLIC_TRACKERS = [
    # HTTP/HTTPS trackers work seamlessly over both WireGuard netns AND TCP-only WARP-Proxy SOCKS5
    "https://tracker.tamersunion.org:443/announce",
    "https://tracker.gbitt.info:443/announce",
    "http://tracker.opentrackr.org:1337/announce",
    "https://tracker.opentrackr.org:443/announce",
    "http://open.acgnxtracker.com:80/announce",
    # UDP trackers (active on Direct & WireGuard netns)
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://open.stealth.si:80/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://open.tracker.cl:1337/announce",
    "udp://tracker.openbittorrent.com:6969/announce",
    "udp://exodus.desync.com:6969/announce",
    "udp://tracker.tiny-vps.com:6969/announce",
    "udp://tracker.dler.org:6969/announce",
    "udp://explodie.org:6969/announce",
]

SENSITIVE_QUERY_KEYS = {
    "uk", "passkey", "key", "authkey", "pid", "token", "secret", "auth", "uid", "h",
}

ProgressFn = Callable[[float, str | None, int | None, str | None], None]


def _bdecode_at(buf: bytes, pos: int) -> tuple[Any, int]:
    if pos >= len(buf):
        raise ValueError("Unexpected end of bencode data")
    ch = buf[pos : pos + 1]
    if ch == b"i":
        end = buf.index(b"e", pos + 1)
        return int(buf[pos + 1 : end]), end + 1
    if ch == b"l":
        out: list[Any] = []
        i = pos + 1
        while i < len(buf) and buf[i : i + 1] != b"e":
            val, i = _bdecode_at(buf, i)
            out.append(val)
        return out, i + 1
    if ch == b"d":
        out_d: dict[bytes, Any] = {}
        i = pos + 1
        while i < len(buf) and buf[i : i + 1] != b"e":
            k, i = _bdecode_at(buf, i)
            v, i = _bdecode_at(buf, i)
            out_d[k] = v
        return out_d, i + 1
    if b"0" <= ch <= b"9":
        colon = buf.index(b":", pos)
        length = int(buf[pos:colon])
        start = colon + 1
        end = start + length
        if end > len(buf):
            raise ValueError("Bencode byte string out of bounds")
        return buf[start:end], end
    raise ValueError(f"Unexpected bencode token {ch!r} at offset {pos}")


def _bstr(val: Any, default: str = "") -> str:
    if isinstance(val, bytes):
        return val.decode("utf-8", errors="replace")
    if isinstance(val, str):
        return val
    return default


def _walk_v2_file_tree(tree: dict[bytes, Any], prefix: list[str], out: list[tuple[list[str], int]]) -> None:
    for k_raw, v in tree.items():
        if not isinstance(v, dict):
            continue
        k = _bstr(k_raw)
        leaf = v.get(b"")
        if isinstance(leaf, dict):
            out.append((prefix + [k], int(leaf.get(b"length") or 0)))
        else:
            _walk_v2_file_tree(v, prefix + [k], out)


_REGISTERED_TRACKER_HOSTS = (
    "plab.site",
    "pornolab",
    "rutracker",
    "t-ru.org",
    "nnmclub",
    "kinozal",
    "tapochek",
    "rutor",
    "iptorrents",
    "torrentleech",
    "filelist",
    "empornium",
    "happyfappy",
    "exotica",
    "avistaz",
    "cinemaz",
    "privatehd",
    "myanonamouse",
    "redacted",
    "orpheus",
    "gazelle",
)

_PASSKEY_QUERY_RE = re.compile(r"(?:[?&])(uk|passkey|authkey|pid|torrent_pass|apikey|secret|token)=([A-Za-z0-9_-]{6,})", re.I)
_PASSKEY_PATH_RE = re.compile(r"/(?:[0-9a-f]{16,64}|[A-Za-z0-9]{24,64})/(?:announce|ann)\b", re.I)


def _extract_magnet_trackers(uri: str) -> list[str]:
    if not uri or not uri.lower().startswith("magnet:"):
        return []
    out: list[str] = []
    for m in re.finditer(r"(?:[?&])tr=([^&]+)", uri, re.I):
        try:
            u = urllib.parse.unquote(m.group(1)).strip()
            if u:
                out.append(u)
        except Exception:
            pass
    return out


def _is_ratio_tracked_trackers(trackers: list[str], comment: str = "") -> bool:
    for tr in trackers:
        low = str(tr or "").strip().lower()
        if not low:
            continue
        if _PASSKEY_QUERY_RE.search(low) or _PASSKEY_PATH_RE.search(low):
            return True
        try:
            host = (urllib.parse.urlparse(low).hostname or "").lower()
        except Exception:
            host = low
        if any(h in host for h in _REGISTERED_TRACKER_HOSTS):
            return True
    if comment:
        clow = comment.lower()
        if "pornolab.net" in clow or "rutracker.org" in clow:
            return True
    return False


def parse_torrent_file(torrent_path: str) -> dict[str, Any]:
    """Parse a .torrent file purely in Python (tracks private/registered trackers, v2, and exact file indices)."""
    with open(torrent_path, "rb") as fh:
        raw = fh.read()
    root, _ = _bdecode_at(raw, 0)
    if not isinstance(root, dict) or not isinstance(root.get(b"info"), dict):
        raise ValueError("Invalid .torrent file (missing info dictionary)")

    info: dict[bytes, Any] = root[b"info"]
    name = _bstr(info.get(b"name.utf-8") or info.get(b"name"), "Torrent")
    comment = _bstr(root.get(b"comment"))
    strict_private = bool(info.get(b"private") == 1)
    is_v2_only = bool(info.get(b"meta version") == 2 and b"pieces" not in info)

    trackers: list[str] = []
    seen_tr: set[str] = set()
    ann = _bstr(root.get(b"announce")).strip()
    if ann and ann not in seen_tr:
        trackers.append(ann)
        seen_tr.add(ann)
    ann_list = root.get(b"announce-list")
    if isinstance(ann_list, list):
        for tier in ann_list:
            if not isinstance(tier, list):
                continue
            for item in tier:
                u = _bstr(item).strip()
                if u and u not in seen_tr:
                    trackers.append(u)
                    seen_tr.add(u)

    # Treat registered passkey trackers (e.g. Pornolab plab.site/ann?uk=...) identically to private torrents:
    # disables DHT/PeX/LSD and prevents injecting public trackers!
    is_private = strict_private or _is_ratio_tracked_trackers(trackers, comment)

    files: list[dict[str, Any]] = []
    all_raw_count = 0
    if isinstance(info.get(b"files"), list):
        raw_files = info[b"files"]
        all_raw_count = len(raw_files)
        for idx0, ent in enumerate(raw_files):
            if not isinstance(ent, dict):
                continue
            length = int(ent.get(b"length") or 0)
            attr = _bstr(ent.get(b"attr"))
            path_list = ent.get(b"path.utf-8") or ent.get(b"path") or []
            parts = [_bstr(p) for p in path_list if isinstance(p, (bytes, str))]
            is_pad = ("p" in attr) or any(p.startswith("_____padding_file_") for p in parts)
            rel_path = "/".join(parts) if parts else f"file_{idx0 + 1}"
            fname = parts[-1] if parts else rel_path
            ext = os.path.splitext(fname)[1].lower()
            files.append({
                "id": str(idx0 + 1),
                "index0": idx0,
                "name": fname,
                "path": f"{name}/{rel_path}",
                "sizeBytes": length,
                "isVideo": ext in VIDEO_EXTS,
                "ext": ext,
                "isPadding": is_pad,
            })
    elif b"length" not in info and isinstance(info.get(b"file tree"), dict):
        v2_entries: list[tuple[list[str], int]] = []
        _walk_v2_file_tree(info[b"file tree"], [], v2_entries)
        all_raw_count = len(v2_entries)
        for idx0, (parts, length) in enumerate(v2_entries):
            rel_path = "/".join(parts) if parts else f"file_{idx0 + 1}"
            fname = parts[-1] if parts else rel_path
            ext = os.path.splitext(fname)[1].lower()
            files.append({
                "id": str(idx0 + 1),
                "index0": idx0,
                "name": fname,
                "path": f"{name}/{rel_path}" if len(parts) > 1 else rel_path,
                "sizeBytes": length,
                "isVideo": ext in VIDEO_EXTS,
                "ext": ext,
                "isPadding": False,
            })
    else:
        all_raw_count = 1
        length = int(info.get(b"length") or 0)
        ext = os.path.splitext(name)[1].lower()
        files.append({
            "id": "1",
            "index0": 0,
            "name": name,
            "path": name,
            "sizeBytes": length,
            "isVideo": ext in VIDEO_EXTS,
            "ext": ext,
            "isPadding": False,
        })

    selectable = [f for f in files if not f.get("isPadding")]
    total_bytes = sum(int(f["sizeBytes"]) for f in selectable)
    return {
        "name": name,
        "is_private": is_private,
        "is_v2_only": is_v2_only,
        "trackers": trackers,
        "files": selectable,
        "all_files_raw_count": all_raw_count,
        "total_size_bytes": total_bytes,
    }


def extract_and_mask_torrent_secrets(meta: dict[str, Any]) -> list[str]:
    """Register tracker URLs, passkeys, torrent title, infohash, and file names with ::add-mask::."""
    secrets: list[str] = []
    mask_value(meta.get("name"))
    mask_value(meta.get("info_hash"))
    for f in (meta.get("files") or [])[:250]:
        if isinstance(f, dict):
            mask_path(f.get("path") or f.get("name"))
    for tr in meta.get("trackers") or []:
        if not tr:
            continue
        mask_url(tr)
        secrets.append(tr)
        try:
            parsed = urllib.parse.urlparse(tr)
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            for k, vals in qs.items():
                if k.lower() in SENSITIVE_QUERY_KEYS or len(vals[0]) >= 12:
                    for v in vals:
                        if len(v) >= 5:
                            mask_value(v)
                            secrets.append(v)
            for seg in (parsed.path or "").split("/"):
                if len(seg) >= 20 and re.fullmatch(r"[A-Za-z0-9_-]+", seg) and seg.lower() not in ("announce", "scrape"):
                    mask_value(seg)
                    secrets.append(seg)
        except Exception:
            pass
    return secrets


def scrub_tracker_secrets(text: str, known_secrets: list[str] | None = None) -> str:
    """Remove private tracker passkeys and auth query parameters from any user-visible log/error string."""
    if not text:
        return ""
    out = text
    for sec in sorted(set(known_secrets or []), key=len, reverse=True):
        if len(sec) >= 5 and sec in out:
            out = out.replace(sec, "[REDACTED]")
    out = re.sub(
        r"([?&](?:uk|passkey|key|authkey|pid|token|secret|auth)=)[^&\s'\"\]\)]+",
        r"\1[REDACTED]",
        out,
        flags=re.I,
    )
    out = re.sub(r"(/[0-9a-fA-F]{24,64}/(?:announce|scrape))", "/[REDACTED]/announce", out)
    return out


def expand_index_set(expr: str) -> set[int]:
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


def _fmt_speed(bps: float) -> str:
    if bps <= 0:
        return "0 B/s"
    if bps >= 1_048_576:
        return f"{bps / 1_048_576:.1f} MB/s"
    if bps >= 1024:
        return f"{bps / 1024:.0f} KB/s"
    return f"{int(bps)} B/s"


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _ensure_qbittorrent_nox() -> bool:
    if shutil.which("qbittorrent-nox"):
        return True
    if os.name != "posix":
        return False
    log_info("[torrent] installing qbittorrent-nox (libtorrent 2.0) on demand...", flush=True)
    res = subprocess.run(
        ["bash", "-c", "sudo apt-get update -qq && DEBIAN_FRONTEND=noninteractive sudo apt-get install -y -qq qbittorrent-nox"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        check=False,
    )
    if res.returncode != 0:
        log_info(f"[torrent] qbittorrent-nox install failed (rc={res.returncode}); trying fallback.", flush=True)
        return False
    return bool(shutil.which("qbittorrent-nox"))


def _ensure_transmission_daemon() -> bool:
    if shutil.which("transmission-daemon"):
        return True
    if os.name != "posix":
        return False
    log_info("[torrent] installing transmission-daemon on demand...", flush=True)
    res = subprocess.run(
        ["bash", "-c", "sudo apt-get update -qq && DEBIAN_FRONTEND=noninteractive sudo apt-get install -y -qq transmission-daemon"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        check=False,
    )
    if res.returncode != 0:
        return False
    subprocess.run(["bash", "-c", "sudo systemctl stop transmission-daemon 2>/dev/null || true"], check=False)
    return bool(shutil.which("transmission-daemon"))


class QBittorrentSession:
    """Isolated ephemeral qbittorrent-nox instance (libtorrent 2.0) with full WebUI API control."""

    def __init__(
        self,
        work_dir: str,
        download_dir: str,
        is_private: bool = False,
        keep_seeding: bool = False,
        known_secrets: list[str] | None = None,
        warp_tunnel: Any = None,
    ) -> None:
        self.work_dir = work_dir
        self.download_dir = os.path.abspath(download_dir)
        self.profile_dir = os.path.abspath(os.path.join(work_dir, f"qbt_prof_{random.randint(1000, 9999)}"))
        self.is_private = is_private
        self.keep_seeding = keep_seeding
        self.known_secrets = list(known_secrets or [])
        self.warp_tunnel = warp_tunnel
        self._owns_netns = bool(warp_tunnel and getattr(warp_tunnel, "mode", "direct") == "netns" and getattr(warp_tunnel, "ns_ip", None))
        self.web_host = str(warp_tunnel.ns_ip) if self._owns_netns else "127.0.0.1"
        self.web_port = random.randint(18000, 28000) if self._owns_netns else _find_free_port()
        self.base_url = f"http://{self.web_host}:{self.web_port}"
        self.torrent_hash: str | None = None
        self.proc: subprocess.Popen[Any] | None = None
        self._log_fh: Any = None
        self.seeding_started_at: float | None = None
        self._last_stats: dict[str, Any] = {
            "uploadedBytes": 0,
            "downloadedBytes": 0,
            "ratio": 0.0,
            "upspeed": 0.0,
            "isPrivate": is_private,
            "route": warp_tunnel.label if (warp_tunnel and getattr(warp_tunnel, "active", False)) else "Direct",
            "seedingSec": 0,
        }
        self._http = requests.Session()
        self._http.headers.update({"Origin": self.base_url, "Referer": f"{self.base_url}/"})

    def start(self) -> None:
        cfg_sub = os.path.join(self.profile_dir, "qBittorrent", "config")
        os.makedirs(cfg_sub, exist_ok=True)
        os.makedirs(self.download_dir, exist_ok=True)

        dht_flag = "false" if self.is_private else "true"
        pex_flag = "false" if self.is_private else "true"
        ratio_enabled = "false" if self.keep_seeding else "true"
        peer_port = random.randint(49152, 64999)
        is_socks5 = bool(self.warp_tunnel and getattr(self.warp_tunnel, "mode", "direct") == "socks5")
        bt_proto = "TCP" if is_socks5 else "Both"
        conf_lines = [
            "[LegalNotice]",
            "Accepted=true",
            "",
            "[BitTorrent]",
            f"Session\\BTProtocol={bt_proto}",
            "Session\\uTPMixedMode=0",
            f"Session\\DHTEnabled={dht_flag}",
            f"Session\\PeXEnabled={pex_flag}",
            "Session\\LSDEnabled=false",
            f"Session\\DefaultSavePath={self.download_dir}",
            "Session\\DisableAutoTMMByDefault=true",
            "Session\\Encryption=0",
            "Session\\MaxActiveDownloads=4",
            "Session\\MaxActiveTorrents=4",
            "Session\\QueueingSystemEnabled=false",
            "Session\\IgnoreSlowTorrentsForQueueing=true",
            "Session\\GlobalDLSpeedLimit=0",
            "Session\\GlobalUPSpeedLimit=0",
            "Session\\MaxUploads=-1",
            "Session\\MaxUploadsPerTorrent=-1",
            "Session\\MaxConnections=300",
            "Session\\MaxConnectionsPerTorrent=150",
            "Session\\MaxHalfOpenConnections=100",
            "Session\\ConnectionSpeed=60",
            "Session\\AnnounceToAllTrackers=true",
            "Session\\AnnounceToAllTiers=true",
            "Session\\ReannounceWhenAddressChanged=true",
            "Session\\SuggestMode=true",
            "Session\\ChokingAlgorithm=1",
            "Session\\SeedChokingAlgorithm=1",
            "Session\\SendBufferWatermark=5242880",
            "Session\\SendBufferLowWatermark=1048576",
            "Session\\SendBufferWatermarkFactor=150",
            f"Session\\Port={peer_port}",
            "Session\\Preallocation=false",
            "Session\\ShareLimitAction=Stop",
            "Session\\GlobalMaxRatio=0",
            f"Session\\MaxRatioEnabled={ratio_enabled}",
            "Session\\GlobalMaxSeedingMinutes=0",
            f"Session\\MaxSeedingTimeEnabled={ratio_enabled}",
            "",
            "[Preferences]",
            f"Connection\\PortRangeMin={peer_port}",
            "Connection\\UPnP=false",
            "General\\UseRandomPort=false",
            f"WebUI\\Address={self.web_host}",
            f"WebUI\\Port={self.web_port}",
            "WebUI\\LocalHostAuth=false",
            "WebUI\\AuthSubnetWhitelistEnabled=true",
            "WebUI\\AuthSubnetWhitelist=10.200.0.0/16",
            "WebUI\\CSRFProtection=false",
            "WebUI\\ClickjackingProtection=false",
            "WebUI\\HostHeaderValidation=false",
            "",
        ]
        conf_text = "\n".join(conf_lines)
        for target_conf in (
            os.path.join(cfg_sub, "qBittorrent.conf"),
            os.path.join(self.profile_dir, "qBittorrent", "qBittorrent.conf"),
        ):
            with open(target_conf, "w", encoding="utf-8") as fh:
                fh.write(conf_text)

        env_overrides = {
            "HOME": self.profile_dir,
            "XDG_CONFIG_HOME": self.profile_dir,
            "XDG_DATA_HOME": self.profile_dir,
        }
        env = {**os.environ, **env_overrides}
        base_cmd = [
            "qbittorrent-nox",
            "--confirm-legal-notice",
            f"--profile={self.profile_dir}",
            f"--webui-port={self.web_port}",
        ]
        cmd = self.warp_tunnel.wrap_command(base_cmd, env_overrides=env_overrides) if self._owns_netns else base_cmd
        log_path = os.path.join(self.profile_dir, "qbt_stderr.log")
        self._log_fh = open(log_path, "w", encoding="utf-8", errors="replace")
        self.proc = subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=self._log_fh,
            env=env,
        )

        deadline = time.monotonic() + 20.0
        while time.monotonic() < deadline:
            if self.proc.poll() is not None:
                err_tail = ""
                try:
                    self._log_fh.flush()
                    with open(log_path, "r", encoding="utf-8", errors="replace") as ef:
                        err_tail = scrub_tracker_secrets(ef.read()[-240:].strip(), self.known_secrets)
                except Exception:
                    pass
                extra = f": {err_tail}" if err_tail else ""
                raise RuntimeError(f"qbittorrent-nox exited unexpectedly (code {self.proc.returncode}{extra})")
            try:
                r = self._http.get(f"{self.base_url}/api/v2/app/version", timeout=3.0)
                if r.status_code == 200 and r.text.strip():
                    if is_socks5:
                        self._configure_socks5_proxy()
                    route_lbl = self.warp_tunnel.label if (self.warp_tunnel and self.warp_tunnel.active) else "Direct"
                    log_info(
                        f"[torrent] started qBittorrent {r.text.strip()} (private={self.is_private}, route={route_lbl})",
                        flush=True,
                    )
                    return
            except Exception:
                pass
            time.sleep(0.3)
        raise RuntimeError("Timed out waiting for qbittorrent-nox WebUI API to start.")

    def _configure_socks5_proxy(self) -> None:
        """Apply local WARP SOCKS5 proxy strictly via qBittorrent WebUI API before adding any torrent."""
        if not self.warp_tunnel or not self.warp_tunnel.proxy_host or not self.warp_tunnel.proxy_port:
            return
        use_str_type = True
        try:
            pr = self._http.get(f"{self.base_url}/api/v2/app/preferences", timeout=5.0)
            if pr.status_code == 200:
                cur_t = pr.json().get("proxy_type")
                use_str_type = isinstance(cur_t, str)
        except Exception:
            pass
        prefs = {
            "proxy_type": "SOCKS5" if use_str_type else 2,
            "proxy_ip": str(self.warp_tunnel.proxy_host),
            "proxy_port": int(self.warp_tunnel.proxy_port),
            "proxy_auth_enabled": False,
            "proxy_bittorrent": True,
            "proxy_peer_connections": True,
            "proxy_hostname_lookup": True,
            "proxy_misc": True,
            "proxy_rss": True,
            "bittorrent_protocol": 1,  # TCP-only for TCP-only warp-cli SOCKS5 proxy
        }
        r = self._http.post(
            f"{self.base_url}/api/v2/app/setPreferences",
            data={"json": json.dumps(prefs)},
            timeout=5.0,
        )
        if r.status_code != 200:
            raise RuntimeError(f"Failed to configure qBittorrent WARP SOCKS5 proxy (HTTP {r.status_code})")

    def _stop_or_pause(self, hashes: str) -> None:
        for ep in ("stop", "pause"):
            try:
                r = self._http.post(f"{self.base_url}/api/v2/torrents/{ep}", data={"hashes": hashes}, timeout=5.0)
                if r.status_code == 200:
                    return
            except Exception:
                pass

    def _start_or_resume(self, hashes: str) -> None:
        for ep in ("start", "resume"):
            try:
                r = self._http.post(f"{self.base_url}/api/v2/torrents/{ep}", data={"hashes": hashes}, timeout=5.0)
                if r.status_code == 200:
                    return
            except Exception:
                pass

    def reannounce(self) -> None:
        if not self.torrent_hash or self.proc is None or self.proc.poll() is not None:
            return
        try:
            self._http.post(
                f"{self.base_url}/api/v2/torrents/reannounce",
                data={"hashes": self.torrent_hash},
                timeout=5.0,
            )
        except Exception:
            pass

    def get_stats(self) -> dict[str, Any]:
        """Return live (or last cached) torrent upload/download/ratio/route stats."""
        if self.seeding_started_at is not None:
            self._last_stats["seedingSec"] = int(max(0.0, time.monotonic() - self.seeding_started_at))
        if self.proc is not None and self.proc.poll() is None and self.torrent_hash:
            try:
                r = self._http.get(
                    f"{self.base_url}/api/v2/torrents/info",
                    params={"hashes": self.torrent_hash},
                    timeout=4.0,
                )
                if r.status_code == 200 and r.json():
                    t = r.json()[0]
                    up_b = int(t.get("uploaded") or 0)
                    dl_b = int(t.get("downloaded") or 0)
                    ratio = float(t.get("ratio") or 0.0)
                    if ratio <= 0.0 and dl_b > 0 and up_b > 0:
                        ratio = up_b / dl_b
                    self._last_stats.update({
                        "uploadedBytes": up_b,
                        "downloadedBytes": dl_b,
                        "ratio": round(max(0.0, ratio), 3),
                        "upspeed": float(t.get("upspeed") or 0.0),
                        "isPrivate": self.is_private,
                        "route": self.warp_tunnel.label if (self.warp_tunnel and self.warp_tunnel.active) else "Direct",
                    })
            except Exception:
                pass
        return dict(self._last_stats)

    def add_torrent(self, target: str, paused: bool = False) -> str:
        """Add a .torrent file or magnet URI to the running qBittorrent instance and return its hash."""
        add_data: dict[str, str] = {
            "savepath": self.download_dir,
            "autoTMM": "false",
            "contentLayout": "Original",
        }
        if paused:
            add_data["paused"] = "true"
            add_data["stopped"] = "true"

        if os.path.isfile(target):
            with open(target, "rb") as fh:
                resp = self._http.post(
                    f"{self.base_url}/api/v2/torrents/add",
                    data=add_data,
                    files={"torrents": ("target.torrent", fh.read(), "application/x-bittorrent")},
                    timeout=30.0,
                )
        else:
            add_data["urls"] = target
            resp = self._http.post(
                f"{self.base_url}/api/v2/torrents/add",
                data=add_data,
                timeout=30.0,
            )
        if resp.status_code != 200 or "fails" in resp.text.lower():
            raise RuntimeError(f"qBittorrent rejected torrent (HTTP {resp.status_code}: {resp.text[:160]})")

        t_hash: str | None = None
        for _ in range(30):
            info_r = self._http.get(f"{self.base_url}/api/v2/torrents/info", timeout=10.0)
            if info_r.status_code == 200 and info_r.json():
                t_hash = str(info_r.json()[0]["hash"])
                break
            time.sleep(0.5)
        if not t_hash:
            raise RuntimeError("qBittorrent added torrent but hash did not appear.")
        self.torrent_hash = t_hash

        if not self.is_private:
            try:
                self._http.post(
                    f"{self.base_url}/api/v2/torrents/addTrackers",
                    data={"hash": t_hash, "urls": "\n".join(PUBLIC_TRACKERS)},
                    timeout=10.0,
                )
            except Exception:
                pass
        return t_hash

    def download_selection(
        self,
        wanted_1based: set[int] | None = None,
        progress_cb: ProgressFn | None = None,
        cancel_check: Callable[[], None] | None = None,
        label_prefix: str = "",
    ) -> list[str]:
        """Download selected 1-based file indices (or all if None) with strict WARP mid-download watchdog."""
        if not self.torrent_hash:
            raise RuntimeError("No active torrent hash in qBittorrent session.")
        t_hash = self.torrent_hash
        needs_file_filter = bool(wanted_1based)
        applied_selection = False
        started_at = time.monotonic()
        last_progress_at = started_at
        last_bytes = -1
        last_warp_check_at = started_at
        consec_warp_fail = 0
        first_fatal_tracker_err_at: float | None = None
        reannounce_marks = [45.0, 120.0]
        reannounce_idx = 0
        stall_limit_sec = 420.0
        tracker_err_limit_sec = 150.0
        prefix_s = f"{label_prefix} " if label_prefix else ""

        while True:
            if cancel_check:
                cancel_check()
            if self.proc is None or self.proc.poll() is not None:
                raise RuntimeError("qbittorrent-nox terminated unexpectedly during download.")

            route_suffix = f" · {self.warp_tunnel.label}" if (self.warp_tunnel and self.warp_tunnel.active) else ""

            ir = self._http.get(f"{self.base_url}/api/v2/torrents/info", params={"hashes": t_hash}, timeout=10.0)
            ir.raise_for_status()
            arr = ir.json()
            if not arr:
                raise RuntimeError("Torrent disappeared from qBittorrent.")
            t = arr[0]

            state = str(t.get("state") or "")
            if state in ("error", "missingFiles"):
                raise RuntimeError(f"qBittorrent local error (state={state}).")

            # Apply selective file priority once metadata is ready
            if not applied_selection and state != "metaDL":
                fr = self._http.get(f"{self.base_url}/api/v2/torrents/files", params={"hash": t_hash}, timeout=10.0)
                if fr.status_code == 200 and fr.json():
                    q_files = fr.json()
                    if needs_file_filter and len(q_files) > 1:
                        assert wanted_1based is not None
                        unwanted = [str(f["index"]) for f in q_files if (int(f["index"]) + 1) not in wanted_1based]
                        wanted_ids = [str(f["index"]) for f in q_files if (int(f["index"]) + 1) in wanted_1based]
                        if unwanted:
                            self._http.post(
                                f"{self.base_url}/api/v2/torrents/filePrio",
                                data={"hash": t_hash, "id": "|".join(unwanted), "priority": "0"},
                                timeout=10.0,
                            )
                        if wanted_ids:
                            self._http.post(
                                f"{self.base_url}/api/v2/torrents/filePrio",
                                data={"hash": t_hash, "id": "|".join(wanted_ids), "priority": "1"},
                                timeout=10.0,
                            )
                    self._start_or_resume(t_hash)
                    applied_selection = True
                    time.sleep(0.8)
                    continue

            # Query tracker details
            tr_list: list[dict[str, Any]] = []
            try:
                tr_r = self._http.get(f"{self.base_url}/api/v2/torrents/trackers", params={"hash": t_hash}, timeout=6.0)
                if tr_r.status_code == 200:
                    tr_list = tr_r.json() or []
            except Exception:
                pass
            max_seeds, max_leech, tracker_err, tracker_ok = _summarize_qbt_trackers(tr_list, self.known_secrets)

            # Query file-level progress for accurate multi-wave completion & progress
            q_files_cur: list[dict[str, Any]] = []
            try:
                fr_cur = self._http.get(f"{self.base_url}/api/v2/torrents/files", params={"hash": t_hash}, timeout=6.0)
                if fr_cur.status_code == 200:
                    q_files_cur = fr_cur.json() or []
            except Exception:
                pass

            dl_ever = int(t.get("downloaded") or 0)
            rate_dl = float(t.get("dlspeed") or 0.0)
            rate_up = float(t.get("upspeed") or 0.0)
            amount_left = int(t.get("amount_left") or 0)
            size_sel = int(t.get("size") or 0)
            peers_conn = int(t.get("num_seeds") or 0) + int(t.get("num_leechs") or 0)
            seeds_conn = int(t.get("num_seeds") or 0)
            eta_raw = int(t.get("eta") or -1)
            eta = eta_raw if (0 < eta_raw < 8_640_000) else None

            if wanted_1based and q_files_cur:
                w_entries = [f for f in q_files_cur if (int(f.get("index", -1)) + 1) in wanted_1based]
                w_total = sum(int(f.get("size") or 0) for f in w_entries)
                w_done = sum(int(f.get("size") or 0) * float(f.get("progress") or 0.0) for f in w_entries)
                pct = (w_done / max(1, w_total)) * 100.0 if w_total > 0 else float(t.get("progress") or 0.0) * 100.0
                wave_files_done = bool(w_entries) and all(float(f.get("progress") or 0.0) >= 0.9999 for f in w_entries)
                wave_bytes_key = int(w_done)
            else:
                pct = float(t.get("progress") or 0.0) * 100.0
                wave_files_done = False
                wave_bytes_key = dl_ever

            now = time.monotonic()
            if wave_bytes_key > last_bytes or rate_dl > 0:
                last_bytes = wave_bytes_key
                last_progress_at = now
                first_fatal_tracker_err_at = None

            # Strict mid-download WARP health watchdog: pause -> rotate keys -> resume without losing progress!
            if self.warp_tunnel is not None and self.warp_tunnel.active:
                need_probe = (now - last_warp_check_at >= 35.0) or (rate_dl <= 0 and (now - last_progress_at) >= 25.0 and (now - last_warp_check_at) >= 12.0)
                if need_probe:
                    last_warp_check_at = now
                    if self.warp_tunnel.check_health():
                        consec_warp_fail = 0
                    else:
                        consec_warp_fail += 1
                        log_info(f"[warp] mid-download health check failed ({consec_warp_fail}/2)", flush=True)
                        if consec_warp_fail >= 2:
                            self._stop_or_pause(t_hash)
                            self.warp_tunnel.rotate_and_reconnect(
                                progress_cb=progress_cb,
                                cancel_check=cancel_check,
                            )
                            consec_warp_fail = 0
                            last_warp_check_at = time.monotonic()
                            last_progress_at = last_warp_check_at
                            self._start_or_resume(t_hash)
                            self.reannounce()
                            time.sleep(1.0)
                            continue

            # Tracker-safe early reannounce on small/slow swarms (libtorrent enforces min_interval automatically)
            elapsed = now - started_at
            if reannounce_idx < len(reannounce_marks) and elapsed >= reannounce_marks[reannounce_idx]:
                reannounce_idx += 1
                if applied_selection and state != "metaDL" and peers_conn <= 1 and rate_dl < 150_000 and max_seeds > peers_conn:
                    self.reannounce()

            # Completion check!
            is_complete = (
                applied_selection
                and state != "metaDL"
                and (
                    wave_files_done
                    or (
                        size_sel > 0
                        and (amount_left == 0 or pct >= 99.99 or state in ("uploading", "stalledUP", "pausedUP", "stoppedUP", "queuedUP", "forcedUP"))
                    )
                )
            )
            if is_complete:
                if progress_cb:
                    progress_cb(100.0, _fmt_speed(rate_dl) if rate_dl > 0 else None, 0, f"{prefix_s}Torrent download complete")
                break

            if progress_cb:
                if state == "metaDL":
                    progress_cb(0.0, f"{peers_conn} peers{route_suffix}", None, f"Fetching magnet metadata ({peers_conn} peers)...")
                elif state in ("checkingDL", "checkingUP", "checkingResumeData"):
                    progress_cb(pct, None, None, f"{prefix_s}Verifying torrent files ({pct:.0f}%)")
                elif rate_dl <= 0:
                    seed_txt = f"{max_seeds} seeds" if max_seeds >= 0 else "tracker pending"
                    if tracker_err and (now - started_at) > 15:
                        lbl = f"{prefix_s}Waiting for tracker ({tracker_err[:60]})"
                    else:
                        lbl = f"{prefix_s}Connecting to peers ({peers_conn} peers · {seed_txt}{route_suffix})"
                    progress_cb(pct, f"0 B/s · {peers_conn} peers{route_suffix}", None, lbl)
                else:
                    peer_info = f"{seeds_conn}/{peers_conn} peers"
                    if max_seeds >= 0:
                        peer_info += f" · {max_seeds} seeds"
                    if self.is_private and rate_up >= 50_000:
                        peer_info += f" · ↑{_fmt_speed(rate_up)}"
                    progress_cb(pct, f"{_fmt_speed(rate_dl)} · {peer_info}{route_suffix}", eta, f"{prefix_s}Downloading ({pct:.0f}%)")

            if tracker_err and not tracker_ok and dl_ever == 0 and peers_conn == 0:
                if first_fatal_tracker_err_at is None:
                    first_fatal_tracker_err_at = now
                elif (now - first_fatal_tracker_err_at) >= tracker_err_limit_sec:
                    raise RuntimeError(f"Tracker error: {tracker_err}")

            stalled_for = now - last_progress_at
            if state == "metaDL" and stalled_for >= 180.0:
                raise RuntimeError("Magnet metadata timed out after 3m (no active peers reached).")
            if stalled_for >= stall_limit_sec:
                detail = f"Tracker: {tracker_err}" if tracker_err else (
                    f"tracker reported {max_seeds} seeds, {max_leech} leechers" if max_seeds >= 0 else "no seeders reachable"
                )
                raise RuntimeError(f"Torrent stalled at {pct:.1f}% for 7m ({detail}{route_suffix}).")

            time.sleep(2.0)

        # Collect ONLY wanted files from this selection/wave so boundary-piece stubs are never processed
        fr_final = self._http.get(f"{self.base_url}/api/v2/torrents/files", params={"hash": t_hash}, timeout=10.0)
        q_files = fr_final.json() if fr_final.status_code == 200 else []
        selected_paths: list[str] = []
        for f in q_files:
            idx1 = int(f.get("index", -1)) + 1
            if wanted_1based is not None:
                if idx1 not in wanted_1based:
                    continue
            elif int(f.get("priority") or 0) <= 0:
                continue
            rel = str(f.get("name") or "")
            if not rel:
                continue
            full = os.path.abspath(os.path.join(self.download_dir, rel))
            if os.path.isfile(full) and os.path.getsize(full) > 0:
                selected_paths.append(full)

        if not selected_paths and not wanted_1based:
            ir_end = self._http.get(f"{self.base_url}/api/v2/torrents/info", params={"hashes": t_hash}, timeout=10.0)
            if ir_end.status_code == 200 and ir_end.json():
                cp = str(ir_end.json()[0].get("content_path") or "")
                if cp and os.path.isfile(cp) and os.path.getsize(cp) > 0:
                    selected_paths.append(os.path.abspath(cp))

        if not selected_paths:
            raise RuntimeError("Torrent wave finished but no selected files were found on disk.")
        return selected_paths

    def release_wave_files(self, wanted_1based: set[int], file_paths: list[str]) -> None:
        """Pause briefly, deprioritize completed wave files, and delete raw data to reclaim SSD before next wave."""
        if self.torrent_hash and self.proc is not None and self.proc.poll() is None:
            self._stop_or_pause(self.torrent_hash)
            time.sleep(0.5)
            ids0 = [str(i - 1) for i in sorted(wanted_1based) if i >= 1]
            if ids0:
                try:
                    self._http.post(
                        f"{self.base_url}/api/v2/torrents/filePrio",
                        data={"hash": self.torrent_hash, "id": "|".join(ids0), "priority": "0"},
                        timeout=10.0,
                    )
                except Exception:
                    pass
        for p in file_paths:
            try:
                if os.path.isfile(p):
                    os.remove(p)
            except OSError:
                pass

    def close(self, delete_data: bool = False) -> dict[str, Any]:
        """Stop torrent cleanly (sends event=stopped to tracker!) and shut down qbittorrent-nox."""
        final_stats = self.get_stats()
        if self.proc is not None and self.proc.poll() is None:
            if self.torrent_hash:
                up_b = int(final_stats.get("uploadedBytes") or 0)
                dl_b = int(final_stats.get("downloadedBytes") or 0)
                ratio = float(final_stats.get("ratio") or 0.0)
                seed_s = int(final_stats.get("seedingSec") or 0)
                route = str(final_stats.get("route") or "Direct")
                if dl_b > 0 or up_b > 0 or self.is_private:
                    log_info(
                        f"[torrent] session summary (private={self.is_private}, route={route}): "
                        f"seeded {up_b / 1_048_576:.1f} MB / downloaded {dl_b / 1_048_576:.1f} MB "
                        f"(ratio {max(0.0, ratio):.2f}, background_seed={seed_s}s)",
                        flush=True,
                    )
                self._stop_or_pause(self.torrent_hash)
                time.sleep(0.8)  # Allow clean event=stopped announce to reach tracker
                try:
                    self._http.post(
                        f"{self.base_url}/api/v2/torrents/delete",
                        data={"hashes": self.torrent_hash, "deleteFiles": "true" if delete_data else "false"},
                        timeout=5.0,
                    )
                except Exception:
                    pass
            try:
                self._http.post(f"{self.base_url}/api/v2/app/shutdown", timeout=4.0)
                self.proc.wait(timeout=6)
            except Exception:
                try:
                    if self._owns_netns:
                        subprocess.run(["sudo", "-n", "kill", "-TERM", str(self.proc.pid)], check=False, timeout=4)
                    else:
                        self.proc.terminate()
                    self.proc.wait(timeout=4)
                except Exception:
                    try:
                        if self._owns_netns:
                            subprocess.run(["sudo", "-n", "kill", "-KILL", str(self.proc.pid)], check=False, timeout=4)
                        else:
                            self.proc.kill()
                        self.proc.wait(timeout=3)
                    except Exception:
                        pass
        self.proc = None
        self.torrent_hash = None
        if self._log_fh is not None:
            try:
                self._log_fh.close()
            except Exception:
                pass
            self._log_fh = None
        if self.warp_tunnel is not None:
            try:
                self.warp_tunnel.close()
            except Exception:
                pass
            self.warp_tunnel = None
        shutil.rmtree(self.profile_dir, ignore_errors=True)
        return final_stats


def _summarize_qbt_trackers(trackers: list[dict[str, Any]], known_secrets: list[str]) -> tuple[int, int, str | None, bool]:
    max_seeds = -1
    max_leech = -1
    any_ok = False
    errors: list[str] = []
    for tr in trackers or []:
        url = str(tr.get("url") or "")
        if url.startswith("**"):  # **[DHT]**, **[PeX]**, **[LSD]**
            continue
        status = int(tr.get("status") or 0)
        sc = int(tr.get("num_seeds") if tr.get("num_seeds") is not None else -1)
        lc = int(tr.get("num_leeches") if tr.get("num_leeches") is not None else -1)
        if sc > max_seeds:
            max_seeds = sc
        if lc > max_leech:
            max_leech = lc
        if status == 2:  # Working
            any_ok = True
        elif status == 4:  # Not working
            msg = scrub_tracker_secrets(str(tr.get("msg") or "").strip(), known_secrets)
            if msg:
                errors.append(msg)
    return max_seeds, max_leech, (errors[0][:180] if (errors and not any_ok) else None), any_ok


def _download_via_qbittorrent(
    target: str,
    out_dir: str,
    work_dir: str,
    meta: dict[str, Any] | None,
    is_private: bool,
    known_secrets: list[str],
    selected_files: str | None,
    progress_cb: ProgressFn | None,
    keep_private_seeding: bool,
    warp_tunnel: Any = None,
    stats_out: dict[str, Any] | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> tuple[list[str], QBittorrentSession | None]:
    session = QBittorrentSession(
        work_dir=work_dir,
        download_dir=out_dir,
        is_private=is_private,
        keep_seeding=(is_private and keep_private_seeding),
        known_secrets=known_secrets,
        warp_tunnel=warp_tunnel,
    )
    keep_alive = False
    try:
        session.start()
        session.add_torrent(target, paused=bool(selected_files and selected_files != "all" and meta is not None and int(meta.get("all_files_raw_count") or 1) > 1))
        wanted_1based = expand_index_set(selected_files) if (selected_files and selected_files != "all") else None
        selected_paths = session.download_selection(
            wanted_1based=wanted_1based,
            progress_cb=progress_cb,
            cancel_check=cancel_check,
        )

        snap = session.get_stats()
        if stats_out is not None:
            stats_out.update(snap)

        if is_private and keep_private_seeding:
            session.seeding_started_at = time.monotonic()
            keep_alive = True
            log_info(
                "[torrent] private torrent downloaded — keeping qBittorrent seeding in background "
                "during encode/upload to help maintain your tracker ratio.",
                flush=True,
            )
            return selected_paths, session

        final_s = session.close(delete_data=False)
        if stats_out is not None:
            stats_out.update(final_s)
        return selected_paths, None
    except Exception:
        session.close(delete_data=False)
        raise
    finally:
        if not keep_alive:
            session.close(delete_data=False)


def plan_torrent_waves(
    meta_files: list[dict[str, Any]],
    selected_files: str | None = None,
    no_compress: bool = False,
    pack_all_zip: bool = False,
    small_threshold_bytes: int = 200_000_000,
    small_wave_max_bytes: int = 3_000_000_000,
    small_wave_max_files: int = 120,
) -> list[dict[str, Any]]:
    """Partition selected torrent files into storage-safe waves without unnecessary stop-and-go.

    - If the entire selection comfortably fits on the runner SSD in one pass
      (<= 18 GB Direct Leech, <= 12 GB Compress, or <= 22 GB when packing all files as one .zip),
      returns 1 single wave so qBittorrent keeps warm peers at full speed with zero restarts.
    - Only when total size exceeds single-pass SSD comfort does it split into bounded waves
      (~10 GB Direct Leech / ~8 GB Compress per wave, or 1 file per wave for single files >= target).
    """
    wanted = expand_index_set(selected_files) if (selected_files and selected_files != "all") else None
    chosen = [f for f in meta_files if wanted is None or int(f["id"]) in wanted]
    if not chosen:
        return []

    total_chosen_bytes = sum(int(f.get("sizeBytes") or 0) for f in chosen)
    single_pass_limit = (
        22 * 1024 ** 3
        if pack_all_zip
        else (18 * 1024 ** 3 if no_compress else 12 * 1024 ** 3)
    )
    if len(chosen) == 1 or total_chosen_bytes <= single_pass_limit:
        return [{
            "ids": {int(x["id"]) for x in chosen},
            "files": chosen,
            "bytes": total_chosen_bytes,
        }]

    small = [f for f in chosen if int(f.get("sizeBytes") or 0) < small_threshold_bytes]
    big = [f for f in chosen if int(f.get("sizeBytes") or 0) >= small_threshold_bytes]

    waves: list[dict[str, Any]] = []
    # Small files first so quick galleries/extras finish & upload quickly
    if small:
        cur: list[dict[str, Any]] = []
        cur_bytes = 0
        for sf in small:
            sz = int(sf.get("sizeBytes") or 0)
            if cur and (cur_bytes + sz > small_wave_max_bytes or len(cur) >= small_wave_max_files):
                waves.append({
                    "ids": {int(x["id"]) for x in cur},
                    "files": cur,
                    "bytes": cur_bytes,
                })
                cur = []
                cur_bytes = 0
            cur.append(sf)
            cur_bytes += sz
        if cur:
            waves.append({
                "ids": {int(x["id"]) for x in cur},
                "files": cur,
                "bytes": cur_bytes,
            })

    # Group medium/large files into storage-safe waves (~10 GB raw / ~8 GB compress) instead of 1 per tiny file
    wave_target_bytes = (12 * 1024 ** 3) if pack_all_zip else ((10 * 1024 ** 3) if no_compress else (8 * 1024 ** 3))
    wave_max_big = 8 if no_compress else 4
    if big:
        cur_b: list[dict[str, Any]] = []
        cur_b_bytes = 0
        for bf in big:
            sz = int(bf.get("sizeBytes") or 0)
            if cur_b and (cur_b_bytes + sz > wave_target_bytes or len(cur_b) >= wave_max_big):
                waves.append({
                    "ids": {int(x["id"]) for x in cur_b},
                    "files": cur_b,
                    "bytes": cur_b_bytes,
                })
                cur_b = []
                cur_b_bytes = 0
            cur_b.append(bf)
            cur_b_bytes += sz
        if cur_b:
            waves.append({
                "ids": {int(x["id"]) for x in cur_b},
                "files": cur_b,
                "bytes": cur_b_bytes,
            })
    return waves


def open_torrent_wave_session(
    target: str,
    out_dir: str,
    work_dir: str,
    is_private: bool,
    known_secrets: list[str],
    keep_private_seeding: bool = True,
    use_warp: bool = True,
    progress_cb: ProgressFn | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> QBittorrentSession:
    """Start a single warm qBittorrent + strict-WARP session ready for multi-wave streaming downloads."""
    if not _ensure_qbittorrent_nox():
        raise RuntimeError("qbittorrent-nox is required for streaming wave mode.")
    warp_tunnel = None
    if use_warp:
        from warp_net import WarpTunnel

        tunnel = WarpTunnel()
        try:
            tunnel.start_strict(progress_cb=progress_cb, cancel_check=cancel_check)
        except Exception:
            tunnel.close()
            raise
        warp_tunnel = tunnel

    session = QBittorrentSession(
        work_dir=work_dir,
        download_dir=out_dir,
        is_private=is_private,
        keep_seeding=(is_private and keep_private_seeding),
        known_secrets=known_secrets,
        warp_tunnel=warp_tunnel,
    )
    try:
        session.start()
        session.add_torrent(target, paused=True)
        return session
    except Exception:
        session.close(delete_data=False)
        raise


def download_torrent_smart(
    target: str,
    out_dir: str,
    work_dir: str,
    selected_files: str | None = None,
    progress_cb: ProgressFn | None = None,
    keep_private_seeding: bool = True,
    use_warp: bool = True,
    stats_out: dict[str, Any] | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> tuple[list[str], Any]:
    """Download a .torrent file or magnet URI via qBittorrent-nox with strict WARP kill-switch."""
    is_local_torrent = os.path.isfile(target)
    meta: dict[str, Any] | None = None
    known_secrets: list[str] = []
    is_private = False

    if is_local_torrent:
        meta = parse_torrent_file(target)
        is_private = bool(meta["is_private"])
        known_secrets = extract_and_mask_torrent_secrets(meta)
        log_info(
            f"[torrent] parsed .torrent: files={len(meta['files'])} total={meta['total_size_bytes'] / 1_048_576:.1f} MB "
            f"private={is_private} v2_only={meta.get('is_v2_only', False)} trackers={len(meta['trackers'])} warp={use_warp}",
            flush=True,
        )
    elif str(target or "").strip().lower().startswith("magnet:"):
        mag_trs = _extract_magnet_trackers(target)
        is_private = _is_ratio_tracked_trackers(mag_trs)

    if _ensure_qbittorrent_nox():
        warp_tunnel = None
        if use_warp:
            from warp_net import WarpTunnel

            tunnel = WarpTunnel()
            try:
                tunnel.start_strict(progress_cb=progress_cb, cancel_check=cancel_check)
            except Exception:
                tunnel.close()
                raise
            warp_tunnel = tunnel
        return _download_via_qbittorrent(
            target=target,
            out_dir=out_dir,
            work_dir=work_dir,
            meta=meta,
            is_private=is_private,
            known_secrets=known_secrets,
            selected_files=selected_files,
            progress_cb=progress_cb,
            keep_private_seeding=keep_private_seeding,
            warp_tunnel=warp_tunnel,
            stats_out=stats_out,
            cancel_check=cancel_check,
        )

    if use_warp:
        raise RuntimeError(
            "Strict WARP kill-switch blocked un-proxied aria2c fallback (qbittorrent-nox unavailable)."
        )

    files = _download_via_aria2_fallback(
        target=target,
        out_dir=out_dir,
        meta=meta,
        is_private=is_private,
        known_secrets=known_secrets,
        selected_files=selected_files,
        progress_cb=progress_cb,
    )
    return files, None


def resolve_magnet_via_transmission(
    magnet_uri: str,
    out_dir: str,
    timeout_sec: int = 180,
    use_warp: bool = True,
    cancel_check: Callable[[], None] | None = None,
) -> dict[str, Any] | None:
    """Resolve a magnet URI's file list cleanly via qbittorrent-nox (supports uTP + DHT + PEX + BT v2 + strict WARP)."""
    if not _ensure_qbittorrent_nox():
        if use_warp:
            raise RuntimeError("Strict WARP kill-switch blocked un-proxied magnet fallback.")
        return None
    warp_tunnel = None
    if use_warp:
        from warp_net import WarpTunnel

        tunnel = WarpTunnel()
        try:
            tunnel.start_strict(cancel_check=cancel_check, max_wait_sec=300.0)
        except Exception:
            tunnel.close()
            raise
        warp_tunnel = tunnel
    mag_is_priv = _is_ratio_tracked_trackers(_extract_magnet_trackers(magnet_uri))
    session = QBittorrentSession(
        work_dir=out_dir,
        download_dir=out_dir,
        is_private=mag_is_priv,
        keep_seeding=False,
        warp_tunnel=warp_tunnel,
    )
    try:
        session.start()
        r = session._http.post(
            f"{session.base_url}/api/v2/torrents/add",
            data={"urls": magnet_uri, "savepath": os.path.abspath(out_dir)},
            timeout=20.0,
        )
        if r.status_code != 200:
            return None
        t_hash: str | None = None
        for _ in range(20):
            ir = session._http.get(f"{session.base_url}/api/v2/torrents/info", timeout=10.0)
            if ir.status_code == 200 and ir.json():
                t_hash = str(ir.json()[0]["hash"])
                break
            time.sleep(0.5)
        if not t_hash:
            return None
        session.torrent_hash = t_hash
        try:
            session._http.post(
                f"{session.base_url}/api/v2/torrents/addTrackers",
                data={"hash": t_hash, "urls": "\n".join(PUBLIC_TRACKERS)},
                timeout=10.0,
            )
        except Exception:
            pass

        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            ir = session._http.get(f"{session.base_url}/api/v2/torrents/info", params={"hashes": t_hash}, timeout=10.0)
            arr = ir.json() if ir.status_code == 200 else []
            if arr and str(arr[0].get("state") or "") != "metaDL" and int(arr[0].get("size") or 0) > 0:
                t = arr[0]
                session._stop_or_pause(t_hash)
                fr = session._http.get(f"{session.base_url}/api/v2/torrents/files", params={"hash": t_hash}, timeout=10.0)
                q_files = fr.json() if fr.status_code == 200 else []
                items: list[dict[str, Any]] = []
                for f in q_files:
                    rel = str(f.get("name") or f"file_{int(f.get('index', 0)) + 1}")
                    fname = os.path.basename(rel) or rel
                    if fname.startswith("_____padding_file_"):
                        continue
                    ext = os.path.splitext(fname)[1].lower()
                    items.append({
                        "id": str(int(f.get("index", 0)) + 1),
                        "name": fname,
                        "path": rel,
                        "sizeBytes": int(f.get("size") or 0),
                        "isVideo": ext in VIDEO_EXTS,
                        "ext": ext,
                    })
                t_b64: str | None = None
                try:
                    exp = session._http.get(f"{session.base_url}/api/v2/torrents/export", params={"hash": t_hash}, timeout=15.0)
                    if exp.status_code == 200 and exp.content and len(exp.content) <= 2_500_000:
                        t_b64 = base64.b64encode(exp.content).decode("ascii")
                except Exception:
                    pass
                return {
                    "source_type": "magnet",
                    "title": str(t.get("name") or (items[0]["name"] if items else "Torrent")),
                    "files": items,
                    "total_size_bytes": sum(int(i["sizeBytes"]) for i in items),
                    "torrent_b64": t_b64,
                }
            time.sleep(1.5)
        return None
    finally:
        session.close(delete_data=True)


def _download_via_aria2_fallback(
    target: str,
    out_dir: str,
    meta: dict[str, Any] | None,
    is_private: bool,
    known_secrets: list[str],
    selected_files: str | None,
    progress_cb: ProgressFn | None,
) -> list[str]:
    os.makedirs(out_dir, exist_ok=True)
    cmd = [
        "aria2c",
        "--dir", out_dir,
        "--seed-time=0",
        "--bt-stop-timeout=420",
        "--bt-max-peers=120",
        "--bt-remove-unselected-file=true",
        "--bt-tracker-connect-timeout=25",
        "--bt-tracker-timeout=25",
        "--file-allocation=none",
        "--summary-interval=3",
        "--console-log-level=warn",
        "--download-result=hide",
        f"--enable-dht={'false' if is_private else 'true'}",
        f"--enable-peer-exchange={'false' if is_private else 'true'}",
        "--bt-enable-lpd=false",
    ]
    if not is_private:
        cmd.extend([
            "--dht-entry-point=dht.transmissionbt.com:6881",
            f"--bt-tracker={','.join(PUBLIC_TRACKERS)}",
        ])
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
    err_tail: list[str] = []
    try:
        assert proc.stdout is not None
        for raw in proc.stdout:
            line = raw.strip()
            if not line:
                continue
            pct_m = re.search(r"\((\d{1,3})%\)", line)
            dl_m = re.search(r"DL:([0-9.]+[A-Za-z]+)", line)
            sd_m = re.search(r"SD:(\d+)", line)
            cn_m = re.search(r"CN:(\d+)", line)
            if pct_m or dl_m or cn_m:
                pct = float(pct_m.group(1)) if pct_m else 0.0
                speed = f"{dl_m.group(1)}/s" if dl_m else "0 B/s"
                extra = ""
                if cn_m:
                    extra += f" · {cn_m.group(1)} peers"
                if sd_m:
                    extra += f" · {sd_m.group(1)} seeds"
                if progress_cb:
                    progress_cb(pct, f"{speed}{extra}", None, None)
            elif not line.startswith("[#"):
                clean = scrub_tracker_secrets(line, known_secrets)
                if clean:
                    err_tail.append(clean)
                    if len(err_tail) > 10:
                        err_tail.pop(0)
        rc = proc.wait()
    except Exception:
        try:
            proc.terminate()
            proc.wait(timeout=4)
        except Exception:
            proc.kill()
        raise

    allowed_rel: set[str] | None = None
    if meta and selected_files and selected_files != "all":
        wanted = expand_index_set(selected_files)
        allowed_rel = {
            os.path.normpath(f["path"])
            for f in meta["files"]
            if int(f["id"]) in wanted
        }

    found: list[str] = []
    for root, _, names in os.walk(out_dir):
        for n in sorted(names):
            if n.endswith((".aria2", ".part", ".tmp")):
                continue
            full = os.path.join(root, n)
            if not os.path.isfile(full) or os.path.getsize(full) <= 0:
                continue
            if allowed_rel is not None:
                rel = os.path.normpath(os.path.relpath(full, out_dir))
                if rel not in allowed_rel:
                    continue
            found.append(full)

    if rc != 0 and not found:
        detail = err_tail[-1] if err_tail else f"aria2c exit {rc}; possibly 0 seeders or blocked client"
        raise RuntimeError(f"Torrent download failed: {detail[:300]}")
    return found
