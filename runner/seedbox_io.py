"""Seedbox (Giga-Rapid) read-only qBittorrent monitor + unmetered HTTPS/FTPS file puller."""

from __future__ import annotations

import base64
import ftplib
import os
import posixpath
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.parse
from typing import Any, Callable

import requests

from crypto_util import log_info, mask_path, mask_url, mask_value
from downloader import _ensure_apt_tool, _run_aria2_http
from torrent_io import expand_index_set

ProgressFn = Callable[[float, str | None, int | None, str | None], None]


def _fmt_speed(bps: float) -> str:
    if bps <= 0:
        return "0 B/s"
    if bps >= 1_048_576:
        return f"{bps / 1_048_576:.1f} MB/s"
    if bps >= 1024:
        return f"{bps / 1024:.0f} KB/s"
    return f"{int(bps)} B/s"


def _norm_rel(p: str) -> str:
    s = str(p or "").replace("\\", "/").strip("/")
    while "//" in s:
        s = s.replace("//", "/")
    return s.lower()


def mask_seedbox_config(sb: dict[str, Any]) -> list[str]:
    """Register every seedbox credential/host/URL with ::add-mask:: immediately."""
    secrets: list[str] = []
    for k in ("qbt_url", "http_url"):
        v = str(sb.get(k) or "").strip()
        if v:
            mask_url(v)
            secrets.append(v)
            host = urllib.parse.urlparse(v).hostname
            if host:
                secrets.append(host)
    for k in ("qbt_user", "qbt_pass", "http_user", "http_pass", "ftp_host", "ftp_user", "ftp_pass"):
        v = str(sb.get(k) or "").strip()
        if v:
            mask_value(v)
            secrets.append(v)
    if sb.get("http_user") and sb.get("http_pass"):
        b64 = base64.b64encode(f"{sb['http_user']}:{sb['http_pass']}".encode("utf-8")).decode("ascii")
        mask_value(b64)
        secrets.append(b64)
    return secrets


def scrub_seedbox_secrets(text: str, secrets: list[str]) -> str:
    out = str(text or "")
    for sec in sorted(set(secrets), key=len, reverse=True):
        if len(sec) >= 4 and sec in out:
            out = out.replace(sec, "[REDACTED]")
    return out


class _PermanentSeedboxError(RuntimeError):
    """Non-retryable Seedbox condition (torrent deleted, qBt error state, or invalid credentials)."""
    pass


_RETRYABLE_HTTP = {408, 429, 500, 502, 503, 504}


class RemoteQbtClient:
    """Strictly read-only qBittorrent v5 WebUI monitor for waiting on staged files."""

    def __init__(self, base_url: str, username: str, password: str, secrets: list[str]) -> None:
        self.base_url = base_url.rstrip("/")
        self.username = username
        self.password = password
        self.secrets = secrets
        self.sess = requests.Session()
        self.sess.headers.update({"Origin": self.base_url, "Referer": f"{self.base_url}/"})
        self._logged_in = False

    def login(self, force: bool = False) -> None:
        if self._logged_in and not force:
            return
        last_err: Exception | None = None
        for attempt in range(1, 5):
            try:
                r = self.sess.post(
                    f"{self.base_url}/api/v2/auth/login",
                    data={"username": self.username, "password": self.password},
                    timeout=20.0,
                )
                ok = r.status_code == 204 or (r.status_code == 200 and r.text.strip().lower().startswith("ok"))
                if ok:
                    self._logged_in = True
                    return
                if r.status_code == 403:
                    raise _PermanentSeedboxError("Seedbox login rejected (HTTP 403)")
                if r.status_code in _RETRYABLE_HTTP and attempt < 4:
                    time.sleep(min(6.0, 1.2 * attempt))
                    continue
                raise ConnectionError(f"Seedbox login HTTP {r.status_code}")
            except _PermanentSeedboxError:
                raise
            except Exception as exc:
                last_err = exc
                if attempt < 4:
                    time.sleep(min(6.0, 1.2 * attempt))
                    continue
                raise ConnectionError(f"Seedbox login failed: {exc}") from exc
        raise ConnectionError(f"Seedbox login failed: {last_err}")

    def get_json(self, path: str, params: dict[str, Any] | None = None, timeout: float = 15.0) -> Any:
        last_err: Exception | None = None
        for attempt in range(1, 5):
            try:
                self.login(False)
                r = self.sess.get(f"{self.base_url}{path}", params=params, timeout=timeout)
                if r.status_code in (401, 403):
                    self.login(True)
                    r = self.sess.get(f"{self.base_url}{path}", params=params, timeout=timeout)
                if r.status_code == 200:
                    return r.json()
                if r.status_code in _RETRYABLE_HTTP and attempt < 4:
                    time.sleep(min(6.0, 1.2 * attempt))
                    continue
                raise ConnectionError(f"Seedbox API {path} HTTP {r.status_code}")
            except _PermanentSeedboxError:
                raise
            except Exception as exc:
                last_err = exc
                if attempt < 4:
                    time.sleep(min(6.0, 1.2 * attempt))
                    continue
                raise ConnectionError(f"Seedbox API {path} error: {exc}") from exc
        raise ConnectionError(f"Seedbox API {path} failed: {last_err}")

    def set_upload_limit(self, torrent_hash: str, limit_bytes: int, timeout: float = 10.0) -> bool:
        """Strictly scoped helper for safe adaptive public-swarm upload capping."""
        try:
            self.login(False)
            data = {"hashes": torrent_hash, "limit": str(max(0, int(limit_bytes)))}
            r = self.sess.post(f"{self.base_url}/api/v2/torrents/setUploadLimit", data=data, timeout=timeout)
            if r.status_code == 403:
                self.login(True)
                r = self.sess.post(f"{self.base_url}/api/v2/torrents/setUploadLimit", data=data, timeout=timeout)
            return r.status_code == 200
        except Exception:
            return False


class _PublicAdaptiveUploadGuard:
    """Safe adaptive tit-for-tat upload controller for Squash-owned PUBLIC torrents only.

    - Starts at 50 KB/s (near-zero waste on healthy public swarms).
    - Only raises (50 -> 200 -> 500 KB/s max) when a rare/leecher-heavy swarm (<=2 seeds, >=3 peers)
      is genuinely choking downloads while saturating the current upload cap.
    - Evaluates download speedup after 45s; if DL didn't materially improve, immediately rolls back
      to 50 KB/s and stops boosting.
    - Hard unbreakable upload ceiling per torrent: min(500 MB, max(150 MB, 15% of selected size)).
    """

    BASE_LIMIT = 51_200     # 50 KB/s
    STEP1_LIMIT = 204_800   # 200 KB/s
    STEP2_LIMIT = 512_000   # 500 KB/s (absolute ceiling)

    def __init__(self, enabled: bool, initial_limit: int = BASE_LIMIT) -> None:
        self.enabled = enabled
        self.cur_limit = initial_limit if initial_limit > 0 else self.BASE_LIMIT
        self.tier = 0  # 0=50KB/s, 1=200KB/s, 2=500KB/s
        self.dl_samples: list[float] = []
        self.up_samples: list[float] = []
        self.last_change_at = time.monotonic()
        self.boosted_at: float | None = None
        self.pre_boost_dl = 0.0
        self.locked = False

    def step(
        self,
        now: float,
        rate_dl: float,
        rate_up: float,
        seeds_conn: int,
        peers_conn: int,
        uploaded_bytes: int,
        selected_bytes: int,
    ) -> int | None:
        if not self.enabled or self.locked:
            return None

        # Unbreakable hard byte ceiling so a public torrent can NEVER drain monthly quota
        hard_budget = min(500 * 1024 * 1024, max(150 * 1024 * 1024, int(max(0, selected_bytes) * 0.15)))
        if uploaded_bytes >= hard_budget:
            self.locked = True
            if self.cur_limit > self.BASE_LIMIT:
                self.cur_limit = self.BASE_LIMIT
                self.tier = 0
                return self.BASE_LIMIT
            return None

        self.dl_samples.append(rate_dl)
        self.up_samples.append(rate_up)
        if len(self.dl_samples) > 10:
            self.dl_samples.pop(0)
            self.up_samples.pop(0)
        if len(self.dl_samples) < 6:
            return None

        avg_dl = sum(self.dl_samples) / len(self.dl_samples)
        avg_up = sum(self.up_samples) / len(self.up_samples)

        # Verify whether a recent boost actually accelerated download; roll back if not!
        if self.boosted_at is not None and (now - self.boosted_at) >= 45.0:
            improved = (avg_dl >= self.pre_boost_dl * 1.35) and ((avg_dl - self.pre_boost_dl) >= 250_000.0)
            self.boosted_at = None
            if not improved:
                self.locked = True
                if self.cur_limit > self.BASE_LIMIT:
                    self.cur_limit = self.BASE_LIMIT
                    self.tier = 0
                    return self.BASE_LIMIT
                return None

        if (now - self.last_change_at) < 45.0:
            return None

        # Only consider boosting on rare / leecher-heavy swarms that are actually saturating our upload cap
        rare_swarm = seeds_conn <= 2 and peers_conn >= 3
        saturating_up = avg_up >= (self.cur_limit * 0.70)
        if not (rare_swarm and saturating_up):
            return None

        if self.tier == 0 and avg_dl < 600_000.0:
            self.pre_boost_dl = avg_dl
            self.tier = 1
            self.cur_limit = self.STEP1_LIMIT
            self.last_change_at = now
            self.boosted_at = now
            self.dl_samples.clear()
            self.up_samples.clear()
            return self.STEP1_LIMIT

        if self.tier == 1 and avg_dl < 1_200_000.0 and uploaded_bytes < int(hard_budget * 0.65):
            self.pre_boost_dl = avg_dl
            self.tier = 2
            self.cur_limit = self.STEP2_LIMIT
            self.last_change_at = now
            self.boosted_at = now
            self.dl_samples.clear()
            self.up_samples.clear()
            return self.STEP2_LIMIT

        return None


def _match_assigned_files(
    q_files: list[dict[str, Any]],
    selected_files: str | None,
    selected_paths: list[str] | None,
) -> list[dict[str, Any]]:
    norm_paths = {_norm_rel(p) for p in (selected_paths or []) if str(p or "").strip()}
    bare_paths = {p for p in norm_paths if "/" not in p}
    wanted_ids = expand_index_set(selected_files) if (selected_files and selected_files != "all") else None

    non_padding: list[tuple[int, dict[str, Any], str, str, str]] = []
    for i, f in enumerate(q_files):
        raw_name = str(f.get("name") or "")
        base = posixpath.basename(raw_name.replace("\\", "/"))
        if base.startswith("_____padding_file_"):
            continue
        idx0 = int(f.get("index", i))
        full_n = _norm_rel(raw_name)
        stripped_n = full_n.split("/", 1)[1] if "/" in full_n else full_n
        base_n = _norm_rel(base)
        non_padding.append((idx0, f, full_n, stripped_n, base_n))

    # Pass 1: path-first matching (immune to BEP-47 padding-file index shifts & duplicate basenames)
    if norm_paths:
        by_path = [
            f for (_idx0, f, full_n, stripped_n, base_n) in non_padding
            if (full_n in norm_paths or stripped_n in norm_paths or (bare_paths and base_n in bare_paths))
        ]
        if by_path:
            return by_path

    # Pass 2: fallback to 1-based torrent file indices
    if wanted_ids is not None:
        return [f for (idx0, f, _fn, _sn, _bn) in non_padding if (idx0 + 1) in wanted_ids]

    # Pass 3: no explicit filter -> all active (priority > 0) non-padding files, or all non-padding
    active = [f for (_idx0, f, _fn, _sn, _bn) in non_padding if int(f.get("priority", 1)) > 0]
    return active if active else [f for (_idx0, f, _fn, _sn, _bn) in non_padding]


def wait_for_seedbox_files(
    sb_cfg: dict[str, Any],
    torrent_hash: str,
    selected_files: str | None = None,
    selected_paths: list[str] | None = None,
    progress_cb: ProgressFn | None = None,
    cancel_check: Callable[[], None] | None = None,
    stall_limit_sec: float = 1500.0,
) -> tuple[list[dict[str, Any]], str, dict[str, Any]]:
    """Poll remote Giga-Rapid qBittorrent (read-only) until assigned files reach 100%."""
    secrets = mask_seedbox_config(sb_cfg)
    label = str(sb_cfg.get("label") or "Seedbox")
    qbt = RemoteQbtClient(sb_cfg["qbt_url"], sb_cfg["qbt_user"], sb_cfg["qbt_pass"], secrets)
    t_hash = torrent_hash.strip().lower()

    started_at = time.monotonic()
    last_progress_at = started_at
    last_done_bytes = -1
    consec_net_err = 0
    auto_up_enabled = bool(sb_cfg.get("public_auto_upload")) and str(sb_cfg.get("tracker_tier") or "") == "public"
    up_guard = _PublicAdaptiveUploadGuard(
        enabled=auto_up_enabled,
        initial_limit=int(sb_cfg.get("initial_up_limit_bytes") or _PublicAdaptiveUploadGuard.BASE_LIMIT),
    )

    while True:
        if cancel_check:
            cancel_check()
        try:
            arr = qbt.get_json("/api/v2/torrents/info", params={"hashes": t_hash}, timeout=15.0)
            if not arr:
                raise _PermanentSeedboxError("Torrent was removed from Seedbox before transfer completed.")
            t = arr[0]
            state = str(t.get("state") or "")
            if state in ("error", "missingFiles"):
                raise _PermanentSeedboxError(f"Seedbox torrent error (state={state}).")

            q_files: list[dict[str, Any]] = []
            if state != "metaDL":
                q_files = qbt.get_json("/api/v2/torrents/files", params={"hash": t_hash}, timeout=15.0) or []
            consec_net_err = 0
        except _PermanentSeedboxError:
            raise
        except Exception as exc:
            consec_net_err += 1
            if consec_net_err >= 12:
                raise RuntimeError(
                    f"Lost connection to Seedbox API after retries: {scrub_seedbox_secrets(str(exc), secrets)[:180]}"
                ) from exc
            time.sleep(min(15.0, 2.5 * consec_net_err))
            continue

        assigned = _match_assigned_files(q_files, selected_files, selected_paths) if q_files else []
        rate_dl = float(t.get("dlspeed") or 0.0)
        rate_up = float(t.get("upspeed") or 0.0)
        seeds_conn = int(t.get("num_seeds") or 0)
        peers_conn = seeds_conn + int(t.get("num_leechs") or 0)
        eta_raw = int(t.get("eta") or -1)
        eta = eta_raw if (0 < eta_raw < 8_640_000) else None

        if assigned:
            total_b = sum(int(f.get("size") or 0) for f in assigned)
            done_b = sum(int(f.get("size") or 0) * float(f.get("progress") or 0.0) for f in assigned)
            pct = (done_b / max(1, total_b)) * 100.0 if total_b > 0 else float(t.get("progress") or 0.0) * 100.0
            all_done = all(float(f.get("progress") or 0.0) >= 0.9999 for f in assigned)
            prog_key = int(done_b)
        else:
            pct = float(t.get("progress") or 0.0) * 100.0
            all_done = False
            prog_key = int(t.get("downloaded") or 0)

        now = time.monotonic()
        if prog_key > last_done_bytes or rate_dl > 0:
            last_done_bytes = prog_key
            last_progress_at = now

        if all_done and assigned:
            is_priv = str(sb_cfg.get("tracker_tier") or "") in ("private", "registered")
            if not is_priv:
                try:
                    props = qbt.get_json("/api/v2/torrents/properties", params={"hash": t_hash}, timeout=10.0)
                    is_priv = bool((props or {}).get("is_private"))
                except Exception:
                    is_priv = bool(t.get("is_private"))

            save_path = str(t.get("save_path") or "")
            up_b = int(t.get("uploaded") or 0)
            dl_b = int(t.get("downloaded") or 0)
            ratio = float(t.get("ratio") or 0.0)
            stats = {
                "uploadedBytes": up_b,
                "downloadedBytes": dl_b,
                "ratio": round(max(0.0, ratio), 3),
                "isPrivate": is_priv,
                "route": label,
                "seedingSec": 0,
            }
            if progress_cb:
                progress_cb(100.0, None, 0, f"{label}: Files ready on Seedbox")
            return assigned, save_path, stats

        # Safe adaptive public upload tuning (strictly public + Squash-owned + hard byte budget)
        if up_guard.enabled and state in ("downloading", "forcedDL", "stalledDL"):
            tags_raw = str(t.get("tags") or "")
            if "squash-auto" in [x.strip() for x in tags_raw.split(",")]:
                sel_bytes_est = sum(int(f.get("size") or 0) for f in assigned) if assigned else int(t.get("size") or 0)
                next_lim = up_guard.step(
                    now=now,
                    rate_dl=rate_dl,
                    rate_up=rate_up,
                    seeds_conn=seeds_conn,
                    peers_conn=peers_conn,
                    uploaded_bytes=int(t.get("uploaded") or 0),
                    selected_bytes=sel_bytes_est,
                )
                if next_lim is not None:
                    qbt.set_upload_limit(t_hash, next_lim)

        if progress_cb:
            if state == "metaDL":
                progress_cb(0.0, f"{peers_conn} peers · {label}", None, f"{label}: Fetching magnet metadata...")
            elif state in ("checkingDL", "checkingUP", "checkingResumeData"):
                progress_cb(pct, label, None, f"{label}: Verifying files ({pct:.0f}%)")
            elif rate_dl <= 0:
                progress_cb(pct, f"0 B/s · {peers_conn} peers · {label}", None, f"{label}: Connecting to peers ({pct:.0f}%)")
            else:
                spd_txt = f"{_fmt_speed(rate_dl)} · {seeds_conn}/{peers_conn} peers · {label}"
                if rate_up >= 50_000:
                    spd_txt += f" · ↑{_fmt_speed(rate_up)}"
                progress_cb(pct, spd_txt, eta, f"{label}: Downloading ({pct:.0f}%)")

        if (now - last_progress_at) >= stall_limit_sec:
            raise RuntimeError(
                f"Torrent is still downloading on {label} (stalled {int(stall_limit_sec // 60)}m at {pct:.1f}%); "
                f"kept active on Seedbox — pick it from 'From Seedbox' or Retry once it finishes."
            )

        time.sleep(3.0)


def resolve_storage_rel_path(save_path: str, file_rel: str, root_strip: str = "") -> str:
    """Map qBittorrent save_path + file relpath -> path relative to storage root (e.g. downloads/qbittorrent/...)."""
    sp = save_path.replace("\\", "/").strip("/")
    rs = root_strip.replace("\\", "/").strip("/")
    sub = ""
    if rs and (sp == rs or sp.startswith(rs + "/")):
        sub = sp[len(rs) :].strip("/")
    elif "/storage/" in f"/{sp}/":
        sub = f"/{sp}/".split("/storage/", 1)[1].strip("/")
    elif "/downloads/" in f"/{sp}/":
        sub = "downloads/" + f"/{sp}/".split("/downloads/", 1)[1].strip("/")
    elif sp.endswith("/downloads"):
        sub = "downloads"
    else:
        sub = sp

    f_rel = file_rel.replace("\\", "/").strip("/")
    return f"{sub}/{f_rel}".strip("/") if sub else f_rel


def _probe_http_prefix(
    http_url: str,
    auth_header: str,
    storage_rel: str,
    expected_size: int,
) -> tuple[str, str] | None:
    """Auto-detect whether Simple Browser serves at `/<storage_rel>` or `/storage/<storage_rel>`."""
    base = http_url.rstrip("/")
    encoded_rel = urllib.parse.quote(storage_rel, safe="/")
    candidates = [("", f"{base}/{encoded_rel}"), ("/storage", f"{base}/storage/{encoded_rel}")]
    headers = {"Authorization": auth_header}
    for prefix, url in candidates:
        try:
            r = requests.head(url, headers=headers, allow_redirects=True, timeout=15.0)
            if r.status_code == 200:
                cl = int(r.headers.get("Content-Length") or 0)
                if expected_size <= 0 or cl == expected_size or cl > 0:
                    return prefix, url
        except Exception:
            continue
    return None


def _pull_file_https(
    http_url: str,
    http_user: str,
    http_pass: str,
    storage_rel: str,
    dest_path: str,
    expected_size: int,
    cached_prefix: list[str | None],
    progress_cb: ProgressFn | None = None,
) -> None:
    b64 = base64.b64encode(f"{http_user}:{http_pass}".encode("utf-8")).decode("ascii")
    auth_header = f"Basic {b64}"
    base = http_url.rstrip("/")
    encoded_rel = urllib.parse.quote(storage_rel, safe="/")

    target_url: str | None = None
    if cached_prefix[0] is not None:
        target_url = f"{base}{cached_prefix[0]}/{encoded_rel}"
    else:
        for attempt in range(4):
            found = _probe_http_prefix(base, auth_header, storage_rel, expected_size)
            if found:
                cached_prefix[0], target_url = found
                break
            time.sleep(2.0 * (attempt + 1))

    if not target_url:
        raise RuntimeError("File not found on Seedbox HTTPS browser")

    # Wait briefly if qBittorrent is finalizing flush/.!qB rename
    headers = {"Authorization": auth_header}
    if expected_size > 0:
        for _ in range(5):
            try:
                hr = requests.head(target_url, headers=headers, allow_redirects=True, timeout=12.0)
                cl = int(hr.headers.get("Content-Length") or 0)
                if hr.status_code == 200 and cl >= expected_size:
                    break
            except Exception:
                pass
            time.sleep(2.0)

    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    files = _run_aria2_http(
        url=target_url,
        out_dir=os.path.dirname(dest_path),
        headers=headers,
        out_name=os.path.basename(dest_path),
        progress_cb=progress_cb,
        max_conn=16,
        conn_timeout=45,
        max_tries=4,
    )
    if not files or not os.path.isfile(dest_path) or os.path.getsize(dest_path) <= 0:
        # Handle sanitized out_name difference if any
        if files and os.path.isfile(files[0]) and files[0] != dest_path:
            os.replace(files[0], dest_path)
    if not os.path.isfile(dest_path) or os.path.getsize(dest_path) <= 0:
        raise RuntimeError("Seedbox HTTPS pull produced an empty file")


def _ftp_connect(host: str, port: int, user: str, passwd: str) -> ftplib.FTP_TLS:
    ftps = ftplib.FTP_TLS()
    ftps.connect(host, int(port), timeout=25)
    ftps.login(user, passwd)
    ftps.prot_p()
    ftps.voidcmd("TYPE I")
    return ftps


def _ftp_resolve_remote_path(
    host: str,
    port: int,
    user: str,
    passwd: str,
    storage_rel: str,
    expected_size: int,
    cached_prefix: list[str | None],
) -> tuple[str, int]:
    """Locate exact FTPS path & confirm SIZE matches (waits briefly for qBittorrent flush)."""
    prefixes = [cached_prefix[0]] if cached_prefix[0] is not None else ["/", "/storage/"]
    last_err = ""
    for attempt in range(5):
        ftps: ftplib.FTP_TLS | None = None
        try:
            ftps = _ftp_connect(host, port, user, passwd)
            for pref in prefixes:
                assert pref is not None
                cand = f"{pref.rstrip('/')}/{storage_rel.lstrip('/')}"
                try:
                    sz = ftps.size(cand)
                    if sz is not None and sz > 0:
                        if expected_size <= 0 or sz >= expected_size or attempt >= 3:
                            cached_prefix[0] = pref
                            return cand, int(sz)
                except Exception as exc:
                    last_err = str(exc)
        except Exception as exc:
            last_err = str(exc)
        finally:
            if ftps is not None:
                try:
                    ftps.quit()
                except Exception:
                    pass
        time.sleep(2.0 * (attempt + 1))
    raise RuntimeError(f"File not ready on Seedbox FTPS ({last_err[:120]})")


def _lftp_quote(val: str) -> str:
    escaped = str(val).replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def _pull_file_ftps_lftp(
    host: str,
    port: int,
    user: str,
    passwd: str,
    remote_path: str,
    dest_path: str,
    expected_size: int,
    progress_cb: ProgressFn | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> bool:
    """Fast multi-connection parallel FTPS pull via lftp (credentials isolated in 0600 temp file)."""
    if os.name != "posix":
        return False
    try:
        _ensure_apt_tool("lftp", "lftp")
    except Exception:
        return False

    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    # 5 data streams (+1 control = 6 <= Giga-Rapid vsftpd's 8-conn limit) for files >= 25 MB
    n_conn = 5 if expected_size >= 25_000_000 else 1
    fd, script_path = tempfile.mkstemp(prefix="sqftp_", suffix=".lftp")
    try:
        os.chmod(script_path, 0o600)
        lines = [
            "set cmd:fail-exit true",
            "set ftp:ssl-force true",
            "set ftp:ssl-protect-data true",
            "set ftp:ssl-allow true",
            "set ssl:verify-certificate false",
            "set ftp:passive-mode true",
            "set ftp:use-epsv true",
            "set net:timeout 30",
            "set net:max-retries 4",
            "set net:reconnect-interval-base 4",
            f"open -u {_lftp_quote(f'{user},{passwd}')} -p {int(port)} {_lftp_quote(host)}",
            (
                f"pget -n {n_conn} -c {_lftp_quote(remote_path)} -o {_lftp_quote(dest_path)}"
                if n_conn > 1
                else f"get -c {_lftp_quote(remote_path)} -o {_lftp_quote(dest_path)}"
            ),
            "bye",
        ]
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines) + "\n")

        proc = subprocess.Popen(
            ["lftp", "-f", script_path],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            errors="replace",
        )
        t0 = time.monotonic()
        stop_watch = threading.Event()

        def _monitor() -> None:
            while not stop_watch.wait(1.5):
                if not os.path.isfile(dest_path):
                    continue
                try:
                    cur = os.path.getsize(dest_path)
                except OSError:
                    continue
                if expected_size > 0 and progress_cb:
                    el = max(0.1, time.monotonic() - t0)
                    bps = cur / el
                    pct = min(99.5, (cur / expected_size) * 100.0)
                    eta = int((expected_size - cur) / max(1.0, bps))
                    progress_cb(pct, f"{_fmt_speed(bps)} · FTPS", eta, None)

        mon = threading.Thread(target=_monitor, daemon=True)
        mon.start()
        try:
            while proc.poll() is None:
                if cancel_check:
                    try:
                        cancel_check()
                    except Exception:
                        proc.terminate()
                        raise
                time.sleep(0.5)
            rc = proc.wait()
        finally:
            stop_watch.set()
            mon.join(timeout=2.0)

        if rc == 0 and os.path.isfile(dest_path) and os.path.getsize(dest_path) > 0:
            if expected_size <= 0 or os.path.getsize(dest_path) >= expected_size:
                if progress_cb:
                    el = max(0.1, time.monotonic() - t0)
                    sz = os.path.getsize(dest_path)
                    progress_cb(100.0, f"{_fmt_speed(sz / el)} · FTPS", 0, None)
                return True
        return False
    finally:
        try:
            os.remove(script_path)
        except OSError:
            pass


def _pull_file_ftps_python(
    host: str,
    port: int,
    user: str,
    passwd: str,
    remote_path: str,
    dest_path: str,
    expected_size: int,
    progress_cb: ProgressFn | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> None:
    """Resumable Explicit FTPS (AUTH TLS + PROT P + REST) fallback in pure Python."""
    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
    t0 = time.monotonic()
    last_err = ""

    for attempt in range(1, 5):
        ftps: ftplib.FTP_TLS | None = None
        try:
            existing = os.path.getsize(dest_path) if os.path.isfile(dest_path) else 0
            if expected_size > 0 and existing >= expected_size:
                return
            ftps = _ftp_connect(host, port, user, passwd)
            done = existing
            last_rep = 0.0
            mode = "ab" if existing > 0 else "wb"
            with open(dest_path, mode) as fh:
                def _write(chunk: bytes) -> None:
                    nonlocal done, last_rep
                    if cancel_check:
                        cancel_check()
                    fh.write(chunk)
                    done += len(chunk)
                    now = time.monotonic()
                    if progress_cb and expected_size > 0 and (now - last_rep >= 1.2 or done >= expected_size):
                        last_rep = now
                        el = max(0.1, now - t0)
                        bps = (done - existing) / el if done > existing else 0.0
                        pct = min(99.5, (done / expected_size) * 100.0)
                        eta = int((expected_size - done) / max(1.0, bps)) if bps > 0 else None
                        progress_cb(pct, f"{_fmt_speed(bps)} · FTPS", eta, None)

                ftps.retrbinary(
                    f"RETR {remote_path}",
                    _write,
                    blocksize=1024 * 1024,
                    rest=existing if existing > 0 else None,
                )
            if os.path.isfile(dest_path) and os.path.getsize(dest_path) > 0:
                if expected_size <= 0 or os.path.getsize(dest_path) >= expected_size:
                    return
                last_err = f"incomplete transfer ({os.path.getsize(dest_path)}/{expected_size} bytes)"
        except Exception as exc:
            if exc.__class__.__name__ == "JobCancelledError":
                raise
            last_err = str(exc)
        finally:
            if ftps is not None:
                try:
                    ftps.quit()
                except Exception:
                    pass
        if attempt < 4:
            time.sleep(3 * attempt)

    raise RuntimeError(f"Seedbox FTPS pull failed: {last_err[:200]}")


def pull_seedbox_files(
    sb_cfg: dict[str, Any],
    assigned_files: list[dict[str, Any]],
    save_path: str,
    raw_dir: str,
    progress_cb: ProgressFn | None = None,
    cancel_check: Callable[[], None] | None = None,
) -> tuple[list[str], str]:
    """Pull completed torrent file(s) from Giga-Rapid via unmetered HTTPS (Simple Browser) or FTPS (vsftpd)."""
    secrets = mask_seedbox_config(sb_cfg)
    label = str(sb_cfg.get("label") or "Seedbox")
    root_strip = str(sb_cfg.get("root_strip") or "")
    has_http = bool(sb_cfg.get("http_url") and sb_cfg.get("http_user") and sb_cfg.get("http_pass"))
    has_ftp = bool(sb_cfg.get("ftp_host") and sb_cfg.get("ftp_user") and sb_cfg.get("ftp_pass"))
    if not has_http and not has_ftp:
        raise RuntimeError("No Seedbox pull transport (HTTPS or FTPS) is configured.")

    os.makedirs(raw_dir, exist_ok=True)
    cached_http_prefix: list[str | None] = [None]
    cached_ftp_prefix: list[str | None] = [None]
    total_bytes = sum(max(1, int(f.get("size") or 0)) for f in assigned_files)
    done_before = 0
    local_paths: list[str] = []
    used_transport = ""

    for idx, f in enumerate(assigned_files, start=1):
        if cancel_check:
            cancel_check()
        rel = str(f.get("name") or f"file_{idx}").replace("\\", "/").strip("/")
        mask_path(rel)
        exp_size = int(f.get("size") or 0)
        storage_rel = resolve_storage_rel_path(save_path, rel, root_strip)
        # Preserve exact relative subfolder tree inside raw_dir (critical for DVD VIDEO_TS & Split .zip!)
        safe_rel_parts = [p for p in rel.split("/") if p and p not in (".", "..")]
        dest_path = os.path.abspath(os.path.join(raw_dir, *safe_rel_parts))
        os.makedirs(os.path.dirname(dest_path), exist_ok=True)

        def _item_cb(
            pct: float,
            spd: str | None,
            eta: int | None,
            _lbl: str | None,
            _done_b: int = done_before,
            _sz: int = max(1, exp_size),
            _i: int = idx,
        ) -> None:
            if progress_cb:
                overall = ((_done_b + (_sz * (pct / 100.0))) / max(1, total_bytes)) * 100.0
                count_s = f" {_i}/{len(assigned_files)}" if len(assigned_files) > 1 else ""
                progress_cb(overall, spd, eta, f"Pulling from {label}{count_s} ({pct:.0f}%)")

        pulled = False
        http_err = ""
        if has_http:
            try:
                _pull_file_https(
                    http_url=sb_cfg["http_url"],
                    http_user=sb_cfg["http_user"],
                    http_pass=sb_cfg["http_pass"],
                    storage_rel=storage_rel,
                    dest_path=dest_path,
                    expected_size=exp_size,
                    cached_prefix=cached_http_prefix,
                    progress_cb=_item_cb,
                )
                pulled = True
                used_transport = f"{label} HTTPS"
            except Exception as exc:
                if exc.__class__.__name__ == "JobCancelledError":
                    raise
                http_err = scrub_seedbox_secrets(str(exc), secrets)
                log_info(f"[seedbox] HTTPS pull failed ({http_err}); trying FTPS fallback...")

        if not pulled and has_ftp:
            try:
                remote_ftp, real_sz = _ftp_resolve_remote_path(
                    host=sb_cfg["ftp_host"],
                    port=int(sb_cfg.get("ftp_port") or 21),
                    user=sb_cfg["ftp_user"],
                    passwd=sb_cfg["ftp_pass"],
                    storage_rel=storage_rel,
                    expected_size=exp_size,
                    cached_prefix=cached_ftp_prefix,
                )
                ok_lftp = _pull_file_ftps_lftp(
                    host=sb_cfg["ftp_host"],
                    port=int(sb_cfg.get("ftp_port") or 21),
                    user=sb_cfg["ftp_user"],
                    passwd=sb_cfg["ftp_pass"],
                    remote_path=remote_ftp,
                    dest_path=dest_path,
                    expected_size=real_sz or exp_size,
                    progress_cb=_item_cb,
                    cancel_check=cancel_check,
                )
                if not ok_lftp:
                    _pull_file_ftps_python(
                        host=sb_cfg["ftp_host"],
                        port=int(sb_cfg.get("ftp_port") or 21),
                        user=sb_cfg["ftp_user"],
                        passwd=sb_cfg["ftp_pass"],
                        remote_path=remote_ftp,
                        dest_path=dest_path,
                        expected_size=real_sz or exp_size,
                        progress_cb=_item_cb,
                        cancel_check=cancel_check,
                    )
                pulled = True
                used_transport = f"{label} FTPS"
            except Exception as exc:
                if exc.__class__.__name__ == "JobCancelledError":
                    raise
                ftp_err = scrub_seedbox_secrets(str(exc), secrets)
                if http_err:
                    raise RuntimeError(f"Seedbox pull failed (HTTPS: {http_err[:120]}; FTPS: {ftp_err[:120]})") from exc
                raise RuntimeError(f"Seedbox FTPS pull failed: {ftp_err[:220]}") from exc

        if not pulled:
            raise RuntimeError(f"Seedbox pull failed: {http_err[:220]}")

        done_before += max(1, exp_size)
        local_paths.append(dest_path)

    return local_paths, used_transport or label
