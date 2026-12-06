"""Isolated Free Cloudflare WARP tunnel for BitTorrent traffic only.

Primary mode ("netns"):
  - Registers an ephemeral Free Cloudflare WARP WireGuard profile via the official client API.
  - Creates an isolated Linux network namespace (`ip netns`) with a kernel WireGuard interface
    (`wg`) whose encrypted UDP socket stays in the host namespace while all traffic inside the
    namespace routes 100% through Cloudflare WARP (both TCP and UDP/uTP!).
  - Bridges only a point-to-point /30 veth link for local qBittorrent WebUI API calls.
  - Leaves the GitHub Actions runner, FFmpeg, webhooks, Bunkr, and Telegram completely untouched.

Automatic fallback mode ("socks5"):
  - Installs official `cloudflare-warp` (`warp-cli`) and runs it in `mode proxy` (local SOCKS5
    on 127.0.0.1:41119), scoped strictly to qBittorrent's proxy settings.
"""

from __future__ import annotations

import base64
import datetime
import getpass
import json
import os
import random
import re
import shutil
import socket
import subprocess
import tempfile
import time
from typing import Any

import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey

from crypto_util import mask_value

WARP_API_VERSIONS = ("v0a2158", "v0a2483", "v0a4005")
WARP_API_HEADERS = {
    "User-Agent": "okhttp/3.12.1",
    "CF-Client-Version": "a-6.11-2223",
    "Content-Type": "application/json; charset=UTF-8",
}
WARP_FALLBACK_ENDPOINT = "162.159.192.1:2408"
WARP_PROXY_PORT = 41119


def _run_cmd(cmd: list[str], timeout: float = 30.0, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        timeout=timeout,
        check=check,
    )


def _parse_cf_trace(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in (text or "").splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return out


def _resolve_warp_endpoint(peer_cfg: dict[str, Any]) -> str:
    ep = peer_cfg.get("endpoint") or {}
    ports = [int(p) for p in (ep.get("ports") or []) if isinstance(p, (int, float)) and int(p) > 0]
    port = ports[0] if ports else 2408

    raw_v4 = str(ep.get("v4") or "").strip()
    if raw_v4:
        host_part = raw_v4.rsplit(":", 1)[0] if ":" in raw_v4 else raw_v4
        port_part = raw_v4.rsplit(":", 1)[1] if ":" in raw_v4 else "0"
        eff_port = int(port_part) if (port_part.isdigit() and int(port_part) > 0) else port
        if re.fullmatch(r"\d{1,3}(?:\.\d{1,3}){3}", host_part):
            return f"{host_part}:{eff_port}"

    raw_host = str(ep.get("host") or "").strip()
    if raw_host:
        h = raw_host.rsplit(":", 1)[0] if ":" in raw_host else raw_host
        p_s = raw_host.rsplit(":", 1)[1] if ":" in raw_host else str(port)
        eff_port = int(p_s) if (p_s.isdigit() and int(p_s) > 0) else port
        try:
            resolved = socket.gethostbyname(h)
            if resolved:
                return f"{resolved}:{eff_port}"
        except Exception:
            pass

    return WARP_FALLBACK_ENDPOINT


def register_free_warp() -> dict[str, str]:
    """Register a fresh Free Cloudflare WARP WireGuard credential set in pure Python."""
    priv = X25519PrivateKey.generate()
    priv_b64 = base64.b64encode(
        priv.private_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PrivateFormat.Raw,
            encryption_algorithm=serialization.NoEncryption(),
        )
    ).decode("ascii")
    pub_b64 = base64.b64encode(
        priv.public_key().public_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PublicFormat.Raw,
        )
    ).decode("ascii")
    mask_value(priv_b64)

    tos = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000+00:00")
    payload = {
        "key": pub_b64,
        "install_id": "",
        "fcm_token": "",
        "tos": tos,
        "model": "PC",
        "serial_number": "",
        "locale": "en_US",
    }

    last_err = "unknown error"
    for ver in WARP_API_VERSIONS:
        base = f"https://api.cloudflareclient.com/{ver}/reg"
        try:
            r = requests.post(base, json=payload, headers=WARP_API_HEADERS, timeout=15.0)
            if r.status_code != 200:
                last_err = f"{ver} HTTP {r.status_code}"
                continue
            body = r.json()
            dev_id = str(body.get("id") or "")
            token = str(body.get("token") or "")
            mask_value(token)
            if dev_id and token and not body.get("warp_enabled"):
                r2 = requests.patch(
                    f"{base}/{dev_id}",
                    json={"warp_enabled": True},
                    headers={**WARP_API_HEADERS, "Authorization": f"Bearer {token}"},
                    timeout=15.0,
                )
                if r2.status_code == 200:
                    body = r2.json() or body

            cfg = body.get("config") or {}
            iface = cfg.get("interface") or {}
            addrs = iface.get("addresses") or {}
            peers = cfg.get("peers") or []
            if not peers or not peers[0].get("public_key") or not addrs.get("v4"):
                last_err = f"{ver} missing peer/address fields"
                continue

            peer0 = peers[0]
            return {
                "private_key": priv_b64,
                "peer_public_key": str(peer0["public_key"]),
                "v4": str(addrs["v4"]).split("/")[0],
                "v6": str(addrs.get("v6") or "").split("/")[0],
                "endpoint": _resolve_warp_endpoint(peer0),
            }
        except Exception as exc:
            last_err = f"{ver}: {exc}"

    raise RuntimeError(f"Cloudflare WARP registration failed ({last_err})")


def _ensure_wireguard_tools() -> bool:
    if shutil.which("wg"):
        return True
    if os.name != "posix":
        return False
    print("[warp] installing wireguard-tools on demand...", flush=True)
    res = subprocess.run(
        ["bash", "-c", "sudo -n apt-get update -qq && DEBIAN_FRONTEND=noninteractive sudo -n apt-get install -y -qq wireguard-tools"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        check=False,
    )
    return res.returncode == 0 and bool(shutil.which("wg"))


def _ensure_cloudflare_warp_cli() -> bool:
    if shutil.which("warp-cli"):
        return True
    if os.name != "posix":
        return False
    print("[warp] installing official cloudflare-warp CLI fallback...", flush=True)
    install_script = (
        "set -e; "
        "curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg "
        "| sudo -n gpg --yes --dearmor --output /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg; "
        'echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] '
        'https://pkg.cloudflareclient.com/ $(lsb_release -cs) main" '
        "| sudo -n tee /etc/apt/sources.list.d/cloudflare-client.list >/dev/null; "
        "sudo -n apt-get update -qq; "
        "DEBIAN_FRONTEND=noninteractive sudo -n apt-get install -y -qq cloudflare-warp"
    )
    res = subprocess.run(
        ["bash", "-c", install_script],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        text=True,
        errors="replace",
        timeout=120,
        check=False,
    )
    return res.returncode == 0 and bool(shutil.which("warp-cli"))


class WarpTunnel:
    """Manages an isolated Free Cloudflare WARP tunnel (WireGuard netns primary, warp-cli proxy fallback)."""

    def __init__(self) -> None:
        self.mode: str = "direct"  # "netns" | "socks5" | "direct"
        self.ns_name: str | None = None
        self.wg_if: str | None = None
        self.veth_h: str | None = None
        self.veth_n: str | None = None
        self.host_ip: str | None = None
        self.ns_ip: str | None = None
        self.proxy_host: str | None = None
        self.proxy_port: int | None = None
        self.colo: str = ""
        self.loc: str = ""
        self.ipv6_ok: bool = False
        self._warp_svc_proc: subprocess.Popen[Any] | None = None

    @property
    def active(self) -> bool:
        return self.mode in ("netns", "socks5")

    @property
    def label(self) -> str:
        if self.mode == "netns":
            loc_tag = f" {self.colo}" if self.colo else ""
            return f"WARP{loc_tag}"
        if self.mode == "socks5":
            loc_tag = f" {self.colo}" if self.colo else ""
            return f"WARP-Proxy{loc_tag}"
        return "Direct"

    def wrap_command(self, cmd: list[str], env_overrides: dict[str, str] | None = None) -> list[str]:
        """Wrap a command so it executes inside the isolated WireGuard netns as the current user."""
        if self.mode != "netns" or not self.ns_name:
            return cmd
        user = getpass.getuser()
        wrapped = ["sudo", "-n", "ip", "netns", "exec", self.ns_name, "sudo", "-n", "-u", user]
        if env_overrides:
            wrapped.append("env")
            for k, v in env_overrides.items():
                wrapped.append(f"{k}={v}")
        wrapped.extend(cmd)
        return wrapped

    def start(self) -> bool:
        """Start Free Cloudflare WARP (tries isolated WireGuard netns first, then warp-cli SOCKS5 proxy)."""
        if os.name != "posix":
            print("[warp] non-Linux host detected; skipping WARP tunnel.", flush=True)
            return False

        # 1. Primary: isolated kernel WireGuard in dedicated Linux network namespace (full TCP + UDP/uTP!)
        try:
            self._start_wireguard_netns()
            print(
                f"[warp] isolated WireGuard tunnel ready (mode=netns, warp=on, colo={self.colo or '?'}, "
                f"loc={self.loc or '?'}, ipv6={'on' if self.ipv6_ok else 'off'})",
                flush=True,
            )
            return True
        except Exception as exc:
            print(f"[warp] isolated WireGuard netns setup failed ({exc}); trying warp-cli proxy fallback...", flush=True)
            self._cleanup_netns()

        # 2. Automatic Fallback: official cloudflare-warp CLI in local SOCKS5 proxy mode
        try:
            self._start_warp_cli_proxy()
            print(
                f"[warp] warp-cli SOCKS5 proxy ready on 127.0.0.1:{self.proxy_port} "
                f"(mode=socks5, warp=on, colo={self.colo or '?'}, loc={self.loc or '?'})",
                flush=True,
            )
            return True
        except Exception as exc:
            print(f"[warp] warp-cli proxy fallback failed ({exc}); continuing with direct runner network.", flush=True)
            self._cleanup_warp_cli()
            self.mode = "direct"
            return False

    def _start_wireguard_netns(self) -> None:
        if not shutil.which("ip"):
            raise RuntimeError("iproute2 (`ip`) unavailable")

        # Fast-fail BEFORE apt install if kernel lacks wireguard support
        _run_cmd(["sudo", "-n", "modprobe", "wireguard"], timeout=8, check=False)
        probe_if = f"wgp{random.randint(1000, 9999)}"
        probe_res = _run_cmd(["sudo", "-n", "ip", "link", "add", probe_if, "type", "wireguard"], timeout=8, check=False)
        if probe_res.returncode != 0:
            err_msg = (probe_res.stderr or f"rc={probe_res.returncode}").strip()[:120]
            raise RuntimeError(f"kernel wireguard unsupported ({err_msg})")
        _run_cmd(["sudo", "-n", "ip", "link", "del", probe_if], timeout=6, check=False)

        if not _ensure_wireguard_tools():
            raise RuntimeError("wireguard-tools unavailable")

        creds = register_free_warp()
        suffix = str(random.randint(1000, 9999))
        octet = random.randint(20, 230)
        self.ns_name = f"sqwarp_{suffix}"
        self.wg_if = f"wgsq{suffix}"
        self.veth_h = f"vsqh{suffix}"
        self.veth_n = f"vsqn{suffix}"
        self.host_ip = f"10.200.{octet}.1"
        self.ns_ip = f"10.200.{octet}.2"

        # Configure namespace-local DNS (1.1.1.1 / 1.0.0.1) so ip netns exec bind-mounts /etc/resolv.conf
        ns_etc = f"/etc/netns/{self.ns_name}"
        _run_cmd(["sudo", "-n", "mkdir", "-p", ns_etc], timeout=10)
        _run_cmd(
            ["sudo", "-n", "bash", "-c", f"printf 'nameserver 1.1.1.1\\nnameserver 1.0.0.1\\n' > '{ns_etc}/resolv.conf' && chmod 644 '{ns_etc}/resolv.conf'"],
            timeout=10,
        )

        # Create netns and create wg interface in host netns FIRST so its encrypted UDP socket stays on host!
        _run_cmd(["sudo", "-n", "ip", "netns", "add", self.ns_name], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "link", "add", self.wg_if, "type", "wireguard"], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "link", "set", self.wg_if, "netns", self.ns_name], timeout=10)

        wg_conf = (
            "[Interface]\n"
            f"PrivateKey = {creds['private_key']}\n\n"
            "[Peer]\n"
            f"PublicKey = {creds['peer_public_key']}\n"
            "AllowedIPs = 0.0.0.0/0, ::/0\n"
            f"Endpoint = {creds['endpoint']}\n"
            "PersistentKeepalive = 25\n"
        )
        fd, wg_tmp = tempfile.mkstemp(prefix="sqwg_", suffix=".conf")
        try:
            os.chmod(wg_tmp, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                fh.write(wg_conf)
            _run_cmd(["sudo", "-n", "ip", "netns", "exec", self.ns_name, "wg", "setconf", self.wg_if, wg_tmp], timeout=10)
        finally:
            try:
                os.remove(wg_tmp)
            except OSError:
                pass

        # Bring up lo, wg interface, and routes inside netns
        _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "link", "set", "lo", "up"], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "addr", "add", f"{creds['v4']}/32", "dev", self.wg_if], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "link", "set", self.wg_if, "mtu", "1280", "up"], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "route", "add", "default", "dev", self.wg_if], timeout=10)

        has_v6 = bool(creds.get("v6"))
        if has_v6:
            _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "addr", "add", f"{creds['v6']}/128", "dev", self.wg_if], timeout=10, check=False)
            _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "-6", "route", "add", "default", "dev", self.wg_if], timeout=10, check=False)

        # Create host <-> netns local veth pair for qBittorrent WebUI API control only
        _run_cmd(["sudo", "-n", "ip", "link", "add", self.veth_h, "type", "veth", "peer", "name", self.veth_n], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "link", "set", self.veth_n, "netns", self.ns_name], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "addr", "add", f"{self.host_ip}/30", "dev", self.veth_h], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "link", "set", self.veth_h, "up"], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "addr", "add", f"{self.ns_ip}/30", "dev", self.veth_n], timeout=10)
        _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "link", "set", self.veth_n, "up"], timeout=10)

        # Verify real IPv4 connectivity through Cloudflare WARP inside the namespace (fast 2x5s check)
        trace_ok = False
        last_trace_err = ""
        for _ in range(2):
            res = _run_cmd(
                [
                    "sudo", "-n", "ip", "netns", "exec", self.ns_name,
                    "curl", "-4", "-fsS", "--max-time", "5", "https://www.cloudflare.com/cdn-cgi/trace",
                ],
                timeout=8,
                check=False,
            )
            if res.returncode == 0 and res.stdout:
                kv = _parse_cf_trace(res.stdout)
                if kv.get("warp") in ("on", "plus"):
                    self.colo = kv.get("colo", "")
                    self.loc = kv.get("loc", "")
                    trace_ok = True
                    break
                last_trace_err = f"warp={kv.get('warp', 'off')}"
            else:
                last_trace_err = (res.stderr or f"curl rc={res.returncode}").strip()[:140]
            time.sleep(0.8)

        if not trace_ok:
            raise RuntimeError(f"WARP WireGuard handshake/trace verification failed ({last_trace_err})")

        # Keep IPv6 default route only if WARP IPv6 responds cleanly (prevents dead-AAAA delays)
        if has_v6:
            v6_res = _run_cmd(
                [
                    "sudo", "-n", "ip", "netns", "exec", self.ns_name,
                    "curl", "-6", "-fsS", "--max-time", "5", "https://www.cloudflare.com/cdn-cgi/trace",
                ],
                timeout=8,
                check=False,
            )
            if v6_res.returncode == 0 and "warp=on" in (v6_res.stdout or "").lower():
                self.ipv6_ok = True
            else:
                _run_cmd(["sudo", "-n", "ip", "-n", self.ns_name, "-6", "route", "del", "default"], timeout=8, check=False)
                self.ipv6_ok = False

        self.mode = "netns"

    def _start_warp_cli_proxy(self) -> None:
        if not _ensure_cloudflare_warp_cli():
            raise RuntimeError("cloudflare-warp package installation failed")

        # Ensure warp-svc daemon is running
        st = _run_cmd(["sudo", "-n", "systemctl", "is-active", "warp-svc"], timeout=8, check=False)
        if st.returncode != 0:
            _run_cmd(["sudo", "-n", "systemctl", "start", "warp-svc"], timeout=15, check=False)
            time.sleep(1.5)
            st2 = _run_cmd(["sudo", "-n", "systemctl", "is-active", "warp-svc"], timeout=8, check=False)
            if st2.returncode != 0 and shutil.which("warp-svc"):
                self._warp_svc_proc = subprocess.Popen(
                    ["sudo", "-n", "warp-svc"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                time.sleep(2.5)

        port = WARP_PROXY_PORT
        _run_cmd(["warp-cli", "--accept-tos", "registration", "new"], timeout=20, check=False)
        _run_cmd(["warp-cli", "--accept-tos", "mode", "proxy"], timeout=15, check=False)
        _run_cmd(["warp-cli", "--accept-tos", "proxy", "port", str(port)], timeout=15, check=False)
        _run_cmd(["warp-cli", "--accept-tos", "connect"], timeout=20, check=False)

        connected = False
        for _ in range(10):
            s = _run_cmd(["warp-cli", "--accept-tos", "status"], timeout=10, check=False)
            if "connected" in (s.stdout or "").lower() and "disconnected" not in (s.stdout or "").lower():
                connected = True
                break
            time.sleep(1.5)
        if not connected:
            raise RuntimeError("warp-cli did not reach Connected state")

        trace = _run_cmd(
            [
                "curl", "-fsS", "--max-time", "12",
                "--socks5-hostname", f"127.0.0.1:{port}",
                "https://www.cloudflare.com/cdn-cgi/trace",
            ],
            timeout=15,
            check=False,
        )
        kv = _parse_cf_trace(trace.stdout if trace.returncode == 0 else "")
        if kv.get("warp") not in ("on", "plus"):
            raise RuntimeError(f"warp-cli proxy trace failed (rc={trace.returncode}, warp={kv.get('warp', 'off')})")

        self.colo = kv.get("colo", "")
        self.loc = kv.get("loc", "")
        self.proxy_host = "127.0.0.1"
        self.proxy_port = port
        self.mode = "socks5"

    def _cleanup_netns(self) -> None:
        if self.ns_name:
            # Terminate any lingering process inside the namespace before deleting it
            pids_res = _run_cmd(["sudo", "-n", "ip", "netns", "pids", self.ns_name], timeout=6, check=False)
            for p in (pids_res.stdout or "").split():
                if p.isdigit():
                    _run_cmd(["sudo", "-n", "kill", "-KILL", p], timeout=4, check=False)
            _run_cmd(["sudo", "-n", "ip", "netns", "del", self.ns_name], timeout=8, check=False)
            _run_cmd(["sudo", "-n", "rm", "-rf", f"/etc/netns/{self.ns_name}"], timeout=8, check=False)
        if self.veth_h:
            _run_cmd(["sudo", "-n", "ip", "link", "del", self.veth_h], timeout=6, check=False)
        if self.wg_if:
            _run_cmd(["sudo", "-n", "ip", "link", "del", self.wg_if], timeout=6, check=False)
        self.ns_name = None
        self.wg_if = None
        self.veth_h = None
        self.veth_n = None
        self.host_ip = None
        self.ns_ip = None

    def _cleanup_warp_cli(self) -> None:
        if shutil.which("warp-cli"):
            _run_cmd(["warp-cli", "--accept-tos", "disconnect"], timeout=10, check=False)
        if self._warp_svc_proc is not None and self._warp_svc_proc.poll() is None:
            _run_cmd(["sudo", "-n", "kill", "-TERM", str(self._warp_svc_proc.pid)], timeout=5, check=False)
        self._warp_svc_proc = None
        self.proxy_host = None
        self.proxy_port = None

    def close(self) -> None:
        mode = self.mode
        self.mode = "direct"
        if mode == "netns":
            self._cleanup_netns()
        elif mode == "socks5":
            self._cleanup_warp_cli()
