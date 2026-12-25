// functions/_lib/env.ts
function json(data, status = 200, extraHeaders) {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
}
function errorJson(message, status = 400) {
  return json({ ok: false, error: message }, status);
}
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function randomId(prefix) {
  const bytes = new Uint8Array(7);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${Date.now().toString(36)}_${hex.slice(0, 8)}`;
}
function safeJsonParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}
function isAllowedHttpUrl(input) {
  try {
    const u = new URL(input);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h === "0.0.0.0" || h.endsWith(".local") || h.endsWith(".internal") || h === "[::1]" || h.startsWith("127.") || h.startsWith("10.") || h.startsWith("192.168.") || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || h.startsWith("169.254.")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

// functions/_lib/crypto.ts
var te = new TextEncoder();
var td = new TextDecoder();
function toHex(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
function fromBase64(b64) {
  const bin = atob(b64.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function toBase64(bytes) {
  let bin = "";
  const chunk = 32768;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
function toBase64Url(bytes) {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromBase64Url(str) {
  const s = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = "=".repeat((4 - s.length % 4) % 4);
  return fromBase64(s + pad);
}
function timingSafeEqualStr(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", te.encode(text));
  return toHex(digest);
}
async function hmacSha256Hex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    te.encode(secret.trim()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const data = typeof message === "string" ? te.encode(message) : message;
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return toHex(sig);
}
async function hashPassword(password, iterations = 1e5) {
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const salt = toHex(saltBytes);
  const baseKey = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: te.encode(salt), iterations },
    baseKey,
    256
  );
  return `pbkdf2_sha256:${iterations}:${salt}:${toHex(derived)}`;
}
async function verifyPassword(password, storedHash) {
  const parts = storedHash.trim().split(":");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") {
    return false;
  }
  const iterations = Number(parts[1]);
  const salt = parts[2];
  const expectedHex = parts[3];
  if (!Number.isInteger(iterations) || iterations < 1e4 || iterations > 6e5) return false;
  const baseKey = await crypto.subtle.importKey("raw", te.encode(password), "PBKDF2", false, ["deriveBits"]);
  const derived = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: te.encode(salt), iterations },
    baseKey,
    256
  );
  return timingSafeEqualStr(toHex(derived), expectedHex.toLowerCase());
}
async function encryptPayloadAesGcm(obj, secretB64) {
  const keyBytes = fromBase64(secretB64);
  if (keyBytes.length !== 32) {
    throw new Error("PAYLOAD_SECRET must be 32 bytes base64");
  }
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = te.encode(JSON.stringify(obj));
  const ctBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, pt);
  const ct = new Uint8Array(ctBuf);
  const combined = new Uint8Array(12 + ct.length);
  combined.set(iv, 0);
  combined.set(ct, 12);
  return toBase64Url(combined);
}
async function decryptPayloadAesGcm(token, secretB64) {
  const keyBytes = fromBase64(secretB64);
  if (keyBytes.length !== 32) {
    throw new Error("PAYLOAD_SECRET must be 32 bytes base64");
  }
  const combined = fromBase64Url(token);
  if (combined.length < 28) {
    throw new Error("Encrypted payload truncated");
  }
  const iv = combined.slice(0, 12);
  const ct = combined.slice(12);
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "AES-GCM" }, false, ["decrypt"]);
  const ptBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(td.decode(new Uint8Array(ptBuf)));
}
var SESSION_COOKIE_NAME = "squash_session";
var COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60;
var TOKEN_TTL_SEC = 10 * 365 * 24 * 60 * 60;
async function createSessionToken(sessionVersion, secret, role = "shared") {
  const now = Math.floor(Date.now() / 1e3);
  const payload = { v: sessionVersion, r: role, iat: now, exp: now + TOKEN_TTL_SEC };
  const body = toBase64Url(te.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(secret, body);
  return `${body}.${sig}`;
}
async function verifySessionToken(token, expectedVersion, secret) {
  if (!token || !token.includes(".")) return { valid: false, needsRefresh: false, role: "shared" };
  const [body, sig] = token.split(".", 2);
  if (!body || !sig) return { valid: false, needsRefresh: false, role: "shared" };
  const expectedSig = await hmacSha256Hex(secret, body);
  if (!timingSafeEqualStr(sig, expectedSig)) return { valid: false, needsRefresh: false, role: "shared" };
  try {
    const parsed = JSON.parse(td.decode(fromBase64Url(body)));
    const now = Math.floor(Date.now() / 1e3);
    const role = parsed.r === "owner" ? "owner" : "shared";
    const targetVer = typeof expectedVersion === "number" ? expectedVersion : expectedVersion[role];
    if (parsed.v !== targetVer) return { valid: false, needsRefresh: false, role: "shared" };
    if (typeof parsed.exp !== "number" || parsed.exp < now) return { valid: false, needsRefresh: false, role: "shared" };
    const needsRefresh = now - (parsed.iat || 0) >= 86400;
    return { valid: true, needsRefresh, role };
  } catch {
    return { valid: false, needsRefresh: false, role: "shared" };
  }
}
function buildSessionCookieHeader(token, requestUrl) {
  const isHttps = requestUrl.startsWith("https://");
  const parts = [
    `${SESSION_COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${COOKIE_MAX_AGE_SEC}`,
    `Expires=${new Date(Date.now() + COOKIE_MAX_AGE_SEC * 1e3).toUTCString()}`
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}
function buildClearCookieHeader(requestUrl) {
  const isHttps = requestUrl.startsWith("https://");
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT"
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}
function getCookie(request, name) {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim();
    if (k === name) return part.slice(eq + 1).trim();
  }
  return null;
}
async function verifyWebhookRequest(request, secret) {
  const ts = request.headers.get("X-Squash-Timestamp") || "";
  const sig = request.headers.get("X-Squash-Signature") || "";
  if (!ts || !sig || !/^\d+$/.test(ts)) {
    return { valid: false, bodyBytes: new Uint8Array() };
  }
  const nowSec = Math.floor(Date.now() / 1e3);
  if (Math.abs(nowSec - Number(ts)) > 600) {
    return { valid: false, bodyBytes: new Uint8Array() };
  }
  const url = new URL(request.url);
  const bodyBuf = await request.arrayBuffer();
  const bodyBytes = new Uint8Array(bodyBuf);
  const prefix = te.encode(`${ts}.${request.method.toUpperCase()}.${url.pathname}.`);
  const combined = new Uint8Array(prefix.length + bodyBytes.length);
  combined.set(prefix, 0);
  combined.set(bodyBytes, prefix.length);
  const expected = await hmacSha256Hex(secret, combined);
  return { valid: timingSafeEqualStr(sig.toLowerCase(), expected.toLowerCase()), bodyBytes };
}

// functions/_lib/bunkr.ts
var BUNKR_API = "https://dash.bunkr.cr/api";
var BUNKR_RETRY_STATUSES = /* @__PURE__ */ new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);
var BUNKR_GATEWAY_RETRY_STATUSES = /* @__PURE__ */ new Set([408, 429, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530]);
function bunkrHeaders(token, extra) {
  return {
    token: token.trim(),
    Accept: "application/json",
    Origin: "https://dash.bunkr.cr",
    Referer: "https://dash.bunkr.cr/",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36",
    ...extra
  };
}
function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function bunkrApiFetch(path, init, opts = {}) {
  const attempts = Math.max(1, opts.attempts ?? 4);
  const timeoutMs = opts.timeoutMs ?? 7e3;
  const retryStatuses = opts.retryStatuses ?? BUNKR_RETRY_STATUSES;
  const url = `${BUNKR_API}${path.startsWith("/") ? path : `/${path}`}`;
  let lastRes = null;
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok || !retryStatuses.has(res.status) || i === attempts - 1) {
        return res;
      }
      lastRes = res;
      res.body?.cancel().catch(() => {
      });
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (i === attempts - 1) break;
    }
    const backoff = Math.min(1600, 280 * Math.pow(2, i)) + Math.floor(Math.random() * 140);
    await sleepMs(backoff);
  }
  if (lastRes) return lastRes;
  throw lastErr instanceof Error ? lastErr : new Error("Bunkr API unreachable");
}
async function bunkrCheck(env) {
  try {
    const [checkRes, nodeRes] = await Promise.all([
      bunkrApiFetch("/check", { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 4, timeoutMs: 6500 }),
      bunkrApiFetch("/node", { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 4, timeoutMs: 6500 })
    ]);
    if (!checkRes.ok) {
      return { ok: false, maintenance: false, maxSize: "2000MB", maxSizeMb: 2e3, defaultChunkMb: 25, maxChunkMb: 95, error: `HTTP ${checkRes.status}` };
    }
    const c = await checkRes.json();
    const parseNum = (s, fb) => {
      const m = s?.match(/\d+/);
      return m ? Number(m[0]) : fb;
    };
    let nodeUrl;
    if (nodeRes.ok) {
      const nj = await nodeRes.json();
      if (nj.success && nj.url) nodeUrl = nj.url;
    }
    return {
      ok: !c.maintenance && Boolean(nodeUrl),
      maintenance: Boolean(c.maintenance),
      maxSize: c.maxSize || "2000MB",
      maxSizeMb: parseNum(c.maxSize, 2e3),
      defaultChunkMb: parseNum(c.chunkSize?.default, 25),
      maxChunkMb: parseNum(c.chunkSize?.max, 95),
      nodeUrl,
      error: c.maintenance ? "Bunkr maintenance mode active" : !nodeUrl ? "No active storage node returned" : void 0
    };
  } catch (err) {
    return {
      ok: false,
      maintenance: false,
      maxSize: "2000MB",
      maxSizeMb: 2e3,
      defaultChunkMb: 25,
      maxChunkMb: 95,
      error: err instanceof Error ? err.message : "Bunkr unreachable"
    };
  }
}
async function bunkrListAlbums(env) {
  const res = await bunkrApiFetch("/albums", { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 4, timeoutMs: 7e3 });
  if (!res.ok) throw new Error(`Bunkr albums HTTP ${res.status}`);
  const data = await res.json();
  const domain = (data.homeDomain || "https://bunkr.cr").replace(/\/$/, "");
  return (data.albums || []).map((a) => ({
    ...a,
    url: `${domain}/a/${a.identifier}`
  }));
}
async function bunkrCreateAlbum(env, name, description = "", publicListing = false) {
  const cleanName = name.trim().slice(0, 120);
  const cleanDesc = description.trim().slice(0, 300);
  const res = await bunkrApiFetch(
    "/albums",
    {
      method: "POST",
      headers: bunkrHeaders(env.BUNKR_TOKEN, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        name: cleanName,
        description: cleanDesc,
        // Bunkr API quirk: `download` controls "Enable Public Listing on bunkr-albums.io"
        // and `public` controls "Enable public link" (/a/<identifier> accessibility).
        download: Boolean(publicListing),
        public: true
      })
    },
    { attempts: 3, timeoutMs: 8e3, retryStatuses: BUNKR_GATEWAY_RETRY_STATUSES }
  );
  if (!res.ok) throw new Error(`Create album failed (HTTP ${res.status})`);
  const data = await res.json();
  if (!data.success || !data.id) {
    throw new Error(data.description || "Bunkr rejected album creation");
  }
  await bunkrApiFetch(
    "/albums/edit",
    {
      method: "POST",
      headers: bunkrHeaders(env.BUNKR_TOKEN, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        id: data.id,
        name: cleanName,
        description: cleanDesc,
        download: Boolean(publicListing),
        public: true,
        requestLink: false
      })
    },
    { attempts: 3, timeoutMs: 7e3 }
  ).catch(() => {
  });
  const albums = await bunkrListAlbums(env);
  const created = albums.find((a) => a.id === data.id);
  if (created) return created;
  return {
    id: data.id,
    name: cleanName,
    identifier: "",
    download: Boolean(publicListing),
    public: true,
    description: cleanDesc,
    uploads: 0,
    size: 0,
    url: "https://dash.bunkr.cr/dashboard"
  };
}
async function bunkrListUploads(env, page = 0) {
  const res = await bunkrApiFetch(
    `/uploads/${Math.max(0, page)}`,
    { headers: bunkrHeaders(env.BUNKR_TOKEN) },
    { attempts: 4, timeoutMs: 7500 }
  );
  if (!res.ok) throw new Error(`Bunkr uploads HTTP ${res.status}`);
  const data = await res.json();
  const base = (data.basedomain || "https://bunkr.cr").replace(/\/$/, "");
  const files = (data.files || []).map((f) => {
    const fileUrl = f.finalurl?.startsWith("http") ? f.finalurl : f.slug ? `https://bunkr.cr/f/${f.slug}` : f.basedomain?.startsWith("http") ? `${f.basedomain.replace(/\/$/, "")}/${f.name}` : f.cdnEndpoint ? `${f.cdnEndpoint.replace(/\/$/, "")}/${f.name}` : `${base}/f/${f.name}`;
    return {
      id: f.id,
      name: f.name,
      original: f.original || f.name,
      type: f.type,
      size: Number(f.size || 0),
      timestamp: f.timestamp,
      albumid: f.albumid,
      url: fileUrl,
      thumb: f.thumb
    };
  });
  return { files, count: Number(data.count || files.length), basedomain: base };
}
async function bunkrDeleteFile(env, fileId) {
  const res = await bunkrApiFetch(
    "/uploads/delete",
    {
      method: "POST",
      headers: bunkrHeaders(env.BUNKR_TOKEN, { "Content-Type": "application/json" }),
      body: JSON.stringify({ id: fileId })
    },
    { attempts: 3, timeoutMs: 7e3 }
  );
  if (res.ok) {
    const j = await res.json().catch(() => ({}));
    if (j.success !== false) return;
    throw new Error(j.description || "Delete failed");
  }
  throw new Error(`Bunkr delete returned HTTP ${res.status}`);
}
var BUNKR_HOST_RE = /(^|\.)bunkr[a-z0-9-]*\.[a-z]{2,}$/i;
var BUNKR_FALLBACK_HOSTS = ["bunkr.cr", "bunkr.pk", "bunkr.si", "bunkr.sk"];
var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
var cachedHomeDomain = "https://bunkr.cr";
var cachedHomeDomainAt = 0;
async function fetchTimed(url, init = {}, timeoutMs = 6500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}
function decodeHtmlEntities(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
function decodeJsString(s) {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\"/g, '"').replace(/\\\\/g, "\\");
  }
}
function parseHumanBytes(text) {
  if (!text) return null;
  const m = text.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB|TiB|GiB|MiB|KiB|B)\b/i);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = m[2].toLowerCase();
  const mult = {
    b: 1,
    kb: 1024,
    kib: 1024,
    mb: 1024 ** 2,
    mib: 1024 ** 2,
    gb: 1024 ** 3,
    gib: 1024 ** 3,
    tb: 1024 ** 4,
    tib: 1024 ** 4
  };
  return Math.round(val * (mult[unit] || 1));
}
async function getBunkrHomeDomain(env) {
  if (Date.now() - cachedHomeDomainAt < 6e5) return cachedHomeDomain;
  if (env?.BUNKR_TOKEN) {
    try {
      const r = await bunkrApiFetch("/albums", { headers: bunkrHeaders(env.BUNKR_TOKEN) }, { attempts: 2, timeoutMs: 4e3 });
      if (r.ok) {
        const j = await r.json();
        if (j.homeDomain && /^https?:\/\//i.test(j.homeDomain)) {
          cachedHomeDomain = j.homeDomain.replace(/\/$/, "");
          cachedHomeDomainAt = Date.now();
          return cachedHomeDomain;
        }
      }
    } catch {
    }
  }
  return cachedHomeDomain;
}
async function buildCandidateHosts(origHost, env) {
  const home = await getBunkrHomeDomain(env);
  let homeHost = "bunkr.cr";
  try {
    homeHost = new URL(home).hostname.toLowerCase();
  } catch {
  }
  const out = [];
  const push = (h) => {
    const clean = h.trim().toLowerCase();
    if (!clean || clean.startsWith("dash.") || clean.startsWith("dl.")) return;
    if (!out.includes(clean)) out.push(clean);
  };
  push(origHost);
  push(homeHost);
  for (const h of BUNKR_FALLBACK_HOSTS) push(h);
  return out;
}
async function resolveBunkrFileMeta(rawUrl, env) {
  let u;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { ok: false, error: "Invalid URL" };
  }
  const origHost = u.hostname.toLowerCase();
  const path = u.pathname;
  let dlHost = "";
  let fileId = "";
  let workingUrl = rawUrl.trim();
  let lastStatus;
  const mDirectDl = path.match(/^\/file\/(\d+)/i);
  if (origHost.startsWith("dl.") && mDirectDl) {
    dlHost = origHost;
    fileId = mDirectDl[1];
  } else {
    const hosts = await buildCandidateHosts(origHost, env);
    let saw404 = false;
    for (const host of hosts) {
      const tryUrl = `https://${host}${path}${u.search}`;
      try {
        const r = await fetchTimed(tryUrl, { headers: { "User-Agent": BROWSER_UA } }, 5500);
        lastStatus = r.status;
        if (r.status === 404 || r.status === 410) {
          saw404 = true;
          if (host === hosts[1] || hosts.length === 1 || host === "bunkr.cr") {
            return { ok: false, notFound: true, httpStatus: r.status, error: `Bunkr file not found (HTTP ${r.status})` };
          }
          continue;
        }
        if (!r.ok) continue;
        const html = await r.text();
        const mDl = html.match(/https?:\/\/(dl\.bunkr[a-z0-9.-]*\.[a-z]{2,})\/file\/(\d+)/i);
        if (mDl) {
          dlHost = mDl[1];
          fileId = mDl[2];
          workingUrl = r.url || tryUrl;
          break;
        }
      } catch {
        continue;
      }
    }
    if (!fileId) {
      return {
        ok: false,
        notFound: saw404,
        httpStatus: lastStatus,
        error: saw404 ? "Bunkr file not found (404)" : `Could not resolve Bunkr download link (HTTP ${lastStatus ?? "timeout"})`
      };
    }
  }
  let apiPath = "/api/_001_v2";
  let signUrl = "https://glb-apisign.cdn.cr/sign";
  let fallbackName = "";
  let fallbackSize = null;
  try {
    const rDl = await fetchTimed(
      `https://${dlHost}/file/${fileId}`,
      { headers: { "User-Agent": BROWSER_UA, Referer: workingUrl } },
      5e3
    );
    if (rDl.ok) {
      const dlHtml = await rDl.text();
      const mApi = dlHtml.match(/fetch\(\s*['"](\/api\/[^'"]+)['"]/i);
      if (mApi) apiPath = mApi[1];
      const mSign = dlHtml.match(/SIGN_SERVICE_URL\s*=\s*['"]([^'"]+)['"]/i);
      if (mSign) signUrl = mSign[1];
      const mH1 = dlHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (mH1) fallbackName = decodeHtmlEntities(mH1[1].replace(/<[^>]+>/g, "").trim());
      const mSz = dlHtml.match(/<p[^>]*class="[^"]*text-xs[^"]*"[^>]*>([^<]+)<\/p>/i);
      if (mSz) fallbackSize = parseHumanBytes(mSz[1]);
    }
  } catch {
  }
  let filename = fallbackName;
  let sizeBytes = fallbackSize;
  let cdnHost;
  let cdnStatus;
  let cdnReachable;
  try {
    const rMeta = await fetchTimed(
      `https://${dlHost}${apiPath}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: `https://${dlHost}`,
          Referer: `https://${dlHost}/file/${fileId}`,
          "User-Agent": BROWSER_UA
        },
        body: JSON.stringify({ id: fileId })
      },
      5500
    );
    if (rMeta.ok) {
      const meta = await rMeta.json();
      if (meta.original) filename = meta.original.trim();
      if (meta.mediafiles && meta.path) {
        try {
          const rawCdn = `${meta.mediafiles}${meta.path}`;
          const parsedCdn = new URL(rawCdn);
          cdnHost = parsedCdn.hostname.toLowerCase();
          const cdnPath = decodeURIComponent(parsedCdn.pathname);
          const rSign = await fetchTimed(
            `${signUrl}?path=${encodeURIComponent(cdnPath)}`,
            { headers: { Origin: `https://${dlHost}`, Referer: `https://${dlHost}/`, "User-Agent": BROWSER_UA } },
            4e3
          );
          if (rSign.ok) {
            const sig = await rSign.json();
            if (sig.token && sig.ex !== void 0) {
              const signed = new URL(rawCdn);
              if (filename) signed.searchParams.set("n", filename);
              signed.searchParams.set("token", String(sig.token));
              signed.searchParams.set("ex", String(sig.ex));
              try {
                const rProbe = await fetchTimed(
                  signed.toString(),
                  {
                    method: "GET",
                    headers: { Range: "bytes=0-0", Referer: `https://${dlHost}/`, "User-Agent": BROWSER_UA }
                  },
                  4500
                );
                cdnStatus = rProbe.status;
                const ct = (rProbe.headers.get("Content-Type") || "").toLowerCase();
                cdnReachable = (rProbe.status === 200 || rProbe.status === 206) && !ct.includes("text/html");
                const cr = rProbe.headers.get("Content-Range") || "";
                const mTot = cr.match(/\/(\d+)$/);
                if (mTot) sizeBytes = Number(mTot[1]);
                else {
                  const cl = rProbe.headers.get("Content-Length");
                  if (cl && /^\d+$/.test(cl) && Number(cl) > 1) sizeBytes = Number(cl);
                }
                try {
                  await rProbe.body?.cancel();
                } catch {
                }
              } catch {
                cdnReachable = false;
              }
            }
          }
        } catch {
        }
      }
    }
  } catch {
  }
  return {
    ok: true,
    httpStatus: 200,
    id: fileId,
    filename: filename || `bunkr_${fileId}.mp4`,
    sizeBytes,
    canonicalUrl: workingUrl,
    dlHost,
    cdnHost,
    cdnStatus,
    cdnReachable
  };
}
async function resolveBunkrAlbumMeta(rawUrl, env) {
  let u;
  try {
    u = new URL(rawUrl.trim());
  } catch {
    return { ok: false, files: [], error: "Invalid URL" };
  }
  const mAlb = u.pathname.match(/^\/a\/([A-Za-z0-9_-]+)/i);
  if (!mAlb) return { ok: false, files: [], error: "Not a Bunkr album URL" };
  const albumIdent = mAlb[1];
  const hosts = await buildCandidateHosts(u.hostname.toLowerCase(), env);
  let html = "";
  let workingHost = hosts[0] || "bunkr.cr";
  let lastStatus;
  let saw404 = false;
  for (const host of hosts) {
    try {
      const r = await fetchTimed(
        `https://${host}/a/${albumIdent}?advanced=1`,
        { headers: { "User-Agent": BROWSER_UA } },
        6500
      );
      lastStatus = r.status;
      if (r.status === 404 || r.status === 410) {
        saw404 = true;
        if (host === "bunkr.cr" || host === hosts[1]) {
          return { ok: false, notFound: true, httpStatus: r.status, files: [], error: `Bunkr album not found (HTTP ${r.status})` };
        }
        continue;
      }
      if (!r.ok) continue;
      const body = await r.text();
      if (body.includes("albumFiles") || body.includes("theItem") || body.includes("/f/")) {
        html = body;
        try {
          workingHost = new URL(r.url).hostname.toLowerCase();
        } catch {
          workingHost = host;
        }
        break;
      }
    } catch {
      continue;
    }
  }
  if (!html) {
    return {
      ok: false,
      notFound: saw404,
      httpStatus: lastStatus,
      files: [],
      error: saw404 ? "Bunkr album not found (404)" : `Could not fetch Bunkr album (HTTP ${lastStatus ?? "timeout"})`
    };
  }
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const albumTitle = h1Match ? decodeHtmlEntities(h1Match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()) : `Bunkr Album ${albumIdent}`;
  const items = [];
  const seenSlugs = /* @__PURE__ */ new Set();
  const afMatch = html.match(/window\.albumFiles\s*=\s*\[([\s\S]*?)\]\s*;/);
  if (afMatch) {
    const objRegex = /\{([^{}]*)\}/g;
    let om;
    while ((om = objRegex.exec(afMatch[1])) !== null) {
      const blk = om[1];
      const slugM = blk.match(/\bslug\s*:\s*"([^"]+)"/);
      if (!slugM) continue;
      const slug = slugM[1].trim();
      if (!slug || seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);
      const idM = blk.match(/\bid\s*:\s*(\d+)/);
      const origM = blk.match(/\boriginal\s*:\s*"((?:\\.|[^"\\])*)"/);
      const nameM = blk.match(/\bname\s*:\s*"((?:\\.|[^"\\])*)"/);
      const sizeM = blk.match(/\bsize\s*:\s*(\d+)/);
      const rawName = origM ? decodeJsString(origM[1]) : nameM ? decodeJsString(nameM[1]) : slug;
      items.push({
        bunkrId: idM ? idM[1] : void 0,
        name: decodeHtmlEntities(rawName).trim() || slug,
        slug,
        sizeBytes: sizeM ? Number(sizeM[1]) : null,
        directUrl: `https://${workingHost}/f/${slug}`
      });
    }
  }
  if (items.length === 0) {
    const blocks = html.split(/(?=<div[^>]*class="[^"]*\btheItem\b)/);
    for (let i = 1; i < blocks.length; i++) {
      const blk = blocks[i];
      const hrefM = blk.match(/href=["'](?:https?:\/\/[^"']+)?\/f\/([A-Za-z0-9._-]+)["']/i);
      if (!hrefM) continue;
      const slug = hrefM[1];
      if (seenSlugs.has(slug)) continue;
      seenSlugs.add(slug);
      const nameM = blk.match(/class="[^"]*\btheName\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i) || blk.match(/\btitle="([^"]+)"/i);
      const sizeM = blk.match(/class="[^"]*\btheSize\b[^"]*"[^>]*>([^<]+)<\/p>/i);
      const name = nameM ? decodeHtmlEntities(nameM[1].replace(/<[^>]+>/g, "").trim()) : slug;
      items.push({
        name: name || slug,
        slug,
        sizeBytes: sizeM ? parseHumanBytes(sizeM[1]) : null,
        directUrl: `https://${workingHost}/f/${slug}`
      });
    }
  }
  return {
    ok: items.length > 0,
    httpStatus: 200,
    title: albumTitle,
    canonicalHost: workingHost,
    files: items,
    error: items.length === 0 ? "Bunkr album appears empty or private" : void 0
  };
}

// shared/split-archives.ts
var SPLIT_VIDEO_EXTS = /* @__PURE__ */ new Set([
  "mp4",
  "mkv",
  "mov",
  "avi",
  "webm",
  "m4v",
  "ts",
  "m2ts",
  "mpg",
  "mpeg",
  "wmv",
  "flv"
]);
function splitDirAndBase(rawPath) {
  const norm = (rawPath || "").trim().replace(/\\/g, "/");
  const idx = norm.lastIndexOf("/");
  if (idx === -1) return { dir: "", base: norm };
  return { dir: norm.slice(0, idx + 1), base: norm.slice(idx + 1) };
}
function makeGroupKey(dir, stem) {
  return `${dir.toLowerCase()}${stem.trim().toLowerCase()}`;
}
function parseSplitArchiveToken(rawName) {
  const { dir, base } = splitDirAndBase(rawName);
  if (!base) return null;
  const mRarPart = base.match(/^(.+)\.part(\d+)\.rar$/i);
  if (mRarPart) {
    const n = parseInt(mRarPart[2], 10);
    if (n >= 1 && n <= 999) {
      const stem = mRarPart[1].trim();
      return {
        kind: "rar_part",
        groupKey: `rar_part::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: n,
        partLabel: `part ${n}`,
        isHead: n === 1,
        formatLabel: "Split RAR"
      };
    }
  }
  const mRarOld = base.match(/^(.+)\.r(\d{2,3})$/i);
  if (mRarOld) {
    const idx = parseInt(mRarOld[2], 10);
    if (idx >= 0 && idx <= 999) {
      const stem = mRarOld[1].trim();
      return {
        kind: "rar_old",
        groupKey: `rar_old::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: idx + 2,
        // .rar head is 1, .r00 is 2, .r01 is 3
        partLabel: `.r${mRarOld[2]}`,
        isHead: false,
        formatLabel: "Split RAR"
      };
    }
  }
  const mRarHead = base.match(/^(.+)\.rar$/i);
  if (mRarHead) {
    const stem = mRarHead[1].trim();
    return {
      kind: "rar_head_candidate",
      groupKey: `rar_old::${makeGroupKey(dir, stem)}`,
      displayName: stem,
      partNum: 1,
      partLabel: ".rar",
      isHead: true,
      formatLabel: "Split RAR"
    };
  }
  const mZipSplit = base.match(/^(.+)\.z(\d{2,3})$/i);
  if (mZipSplit) {
    const n = parseInt(mZipSplit[2], 10);
    if (n >= 1 && n <= 999) {
      const stem = mZipSplit[1].trim();
      return {
        kind: "zip_split",
        groupKey: `zip_split::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: n,
        partLabel: `.z${mZipSplit[2]}`,
        isHead: false,
        formatLabel: "Split ZIP"
      };
    }
  }
  const mZipHead = base.match(/^(.+)\.zip$/i);
  if (mZipHead) {
    const stem = mZipHead[1].trim();
    return {
      kind: "zip_head_candidate",
      groupKey: `zip_split::${makeGroupKey(dir, stem)}`,
      displayName: stem,
      partNum: 1e5,
      // sorts after .z01, .z02, ...
      partLabel: ".zip",
      isHead: true,
      formatLabel: "Split ZIP"
    };
  }
  const mExtNum = base.match(
    /^(.+)\.(zip|7z|rar|tar|gz|xz|bz2|mp4|mkv|mov|avi|webm|m4v|ts|m2ts|mpg|mpeg|wmv|flv)\.(\d{3})$/i
  );
  if (mExtNum) {
    const n = parseInt(mExtNum[3], 10);
    if (n >= 1 && n <= 999) {
      const stem = mExtNum[1].trim();
      const extLow = mExtNum[2].toLowerCase();
      const isVid = SPLIT_VIDEO_EXTS.has(extLow);
      return {
        kind: "ext_num",
        groupKey: `ext_num::${makeGroupKey(dir, `${stem}.${extLow}`)}`,
        displayName: stem,
        partNum: n,
        partLabel: `.${mExtNum[3]}`,
        isHead: n === 1,
        formatLabel: isVid ? "Split Video" : `Split ${extLow.toUpperCase()}`,
        innerExt: extLow
      };
    }
  }
  const mPlainNum = base.match(/^(.+)\.(\d{3})$/i);
  if (mPlainNum) {
    const n = parseInt(mPlainNum[2], 10);
    if (n >= 1 && n <= 999) {
      const stem = mPlainNum[1].trim();
      return {
        kind: "plain_num",
        groupKey: `plain_num::${makeGroupKey(dir, stem)}`,
        displayName: stem,
        partNum: n,
        partLabel: `.${mPlainNum[2]}`,
        isHead: n === 1,
        formatLabel: "Split Archive"
      };
    }
  }
  return null;
}
function isSplitArchivePartName(rawName) {
  const tok = parseSplitArchiveToken(rawName);
  return Boolean(tok && tok.kind !== "rar_head_candidate" && tok.kind !== "zip_head_candidate");
}

// shared/presets.ts
function formatBunkrAlbumUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (/(^|\.)bunkr[a-z0-9-]*\.[a-z]{2,}$/i.test(u.hostname) && /^\/a\/[A-Za-z0-9_-]+\/?$/i.test(u.pathname)) {
      if (!u.searchParams.has("advanced")) {
        u.searchParams.set("advanced", "1");
      }
      return u.toString();
    }
  } catch {
  }
  return trimmed;
}
var BASE_ENCODER_CONFIG = {
  videoCodec: "libsvtav1",
  bitDepth: 10,
  rateControl: "crf",
  crf: 46,
  bitrateKbps: 500,
  twoPass: false,
  targetSizeMb: 450,
  encoderPreset: "6",
  aqDarkBias: false,
  av1FilmGrain: 0,
  encoderProfile: "auto",
  encoderLevel: "auto",
  container: "mp4",
  faststart: true,
  extraVideoArgs: "",
  maxResolution: "1080",
  maxFps: "30",
  fpsMode: "peak",
  denoise: "off",
  deinterlace: false,
  trimStart: "",
  trimEnd: "",
  audioCodec: "copy",
  audioBitrateKbps: 192,
  audioCopyIfSmaller: true,
  audioSampleRate: "source",
  audioNormalize: false,
  keepSubtitles: true,
  embedYtdlpSubs: false,
  keepChapters: true,
  keepMetadata: true,
  sponsorBlock: false,
  unpackArchives: true,
  nonVideoPolicy: "skip",
  overLimitPolicy: "reencode_1900",
  neverInflate: true,
  autoFitTimeout: true,
  fallbackToRelease: true,
  extractPlaylist: false,
  playlistItems: "",
  ytdlpQuality: "best",
  customName: "",
  referer: "",
  userAgent: "",
  sourceOverride: "auto",
  torrentWarp: true,
  delivery: "bunkr"
};
var BUILTIN_PRESETS = [
  {
    id: "asmr-av1-essential",
    name: "AV1 Essential",
    description: "SVT-AV1-Essential 10-bit CRF 46 \xB7 P6 (tune=0) + untouched audio copy. ~22% smaller, cleaner shadows & ~1.9\xD7 faster than HEVC.",
    badge: "Recommended",
    estLabel: "~250\u2013380 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libsvtav1",
      bitDepth: 10,
      rateControl: "crf",
      crf: 46,
      encoderPreset: "6",
      aqDarkBias: false,
      av1FilmGrain: 0,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      container: "mp4"
    }
  },
  {
    id: "asmr-ultra-av1",
    name: "AV1 Tiny",
    description: "SVT-AV1-Essential 10-bit CRF 50 \xB7 P5 + untouched audio copy. Maximum squeeze for smallest file sizes.",
    badge: "Smallest",
    estLabel: "~190\u2013300 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libsvtav1",
      bitDepth: 10,
      rateControl: "crf",
      crf: 50,
      encoderPreset: "5",
      aqDarkBias: false,
      av1FilmGrain: 0,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 160,
      container: "mp4"
    }
  },
  {
    id: "asmr-smart-crf",
    name: "HEVC 10-bit",
    description: "10-bit HEVC (libx265) CRF 28 with dark-scene bias (aq-mode=3) + untouched audio. Best for older Apple devices (iPhone 14 & below).",
    badge: "Apple / HEVC",
    estLabel: "~350\u2013550 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "crf",
      crf: 28,
      encoderPreset: "medium",
      aqDarkBias: true,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      container: "mp4"
    }
  },
  {
    id: "mobile-720p",
    name: "Mobile 720p",
    description: "Compact 720p 30 fps HEVC 10-bit with original audio copy \u2014 great for phone storage & fast downloads.",
    badge: "Tiny",
    estLabel: "~200\u2013310 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "crf",
      crf: 29,
      encoderPreset: "medium",
      aqDarkBias: true,
      maxResolution: "720",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 160,
      container: "mp4"
    }
  },
  {
    id: "audio-only",
    name: "Audio Only",
    description: "Strips video completely and extracts clean audio. Converts in seconds with minimal Actions minutes.",
    badge: "Instant",
    estLabel: "~65\u201385 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "none",
      container: "m4a",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      audioCopyIfSmaller: true,
      keepSubtitles: false
    }
  }
];
var MAX_PARALLEL_RUNNERS = 20;
var DEFAULT_COMPOSER_STATE = {
  presetId: "asmr-av1-essential",
  config: { ...BUILTIN_PRESETS[0].config },
  albumMode: "none",
  albumId: "",
  newAlbumName: "",
  newAlbumPublic: false,
  maxParallel: MAX_PARALLEL_RUNNERS,
  activeSettingsTab: "video",
  settingsExpanded: false
};
var DEFAULT_APP_SETTINGS = {
  defaultPresetId: "asmr-av1-essential",
  defaultAlbumId: "",
  defaultAlbumName: "",
  autoFitTimeout: true,
  neverInflate: true,
  fallbackToRelease: true,
  autoPurgeLogs: false,
  monthlyMinuteBudget: 2e3,
  bunkrChunkMb: 50,
  browserNotifications: true,
  discordWebhookUrl: "",
  telegramBotToken: "",
  telegramChatId: "",
  seedboxEnabled: true,
  seedboxQuotaGb: 500,
  seedboxCycleResetDay: 7,
  seedboxDefaultPublicCleanup: "delete_after",
  seedboxDefaultPrivateCleanup: "keep_seeding",
  seedboxPrivateMaxRatio: 1,
  seedboxPublicUploadLimitKbps: -1,
  seedboxPublicSequential: true
};
var VIDEO_EXTENSIONS = /* @__PURE__ */ new Set([
  ".mp4",
  ".mkv",
  ".mov",
  ".avi",
  ".wmv",
  ".flv",
  ".webm",
  ".m4v",
  ".ts",
  ".m2ts",
  ".mts",
  ".mpg",
  ".mpeg",
  ".vob",
  ".ogv",
  ".3gp",
  ".divx",
  ".rmvb",
  ".asf",
  ".f4v"
]);
var ARCHIVE_EXTENSIONS = /* @__PURE__ */ new Set([
  ".zip",
  ".7z",
  ".rar",
  ".tar",
  ".gz",
  ".tgz",
  ".xz",
  ".bz2"
]);
function estimateVideoKbps(config) {
  if (config.videoCodec === "none") return 0;
  if (config.videoCodec === "copy") return 4e3;
  if (config.rateControl === "abr") return Math.max(100, config.bitrateKbps);
  const resFactor = config.maxResolution === "2160" ? 2.4 : config.maxResolution === "1440" ? 1.5 : config.maxResolution === "720" ? 0.58 : config.maxResolution === "480" ? 0.34 : 1;
  const fpsFactor = config.maxFps === "60" || config.maxFps === "source" ? 1.25 : config.maxFps === "24" ? 0.88 : 1;
  let base = 750;
  if (config.videoCodec === "libx265") {
    base = 720 * Math.pow(2, (28 - config.crf) / 6);
  } else if (config.videoCodec === "libsvtav1") {
    base = 460 * Math.pow(2, (46 - config.crf) / 9.5);
  } else if (config.videoCodec === "libx264") {
    base = 1050 * Math.pow(2, (24 - config.crf) / 6);
  }
  return Math.max(120, Math.round(base * resFactor * fpsFactor));
}
function estimateOutputSizeBytes(config, durationSec) {
  if (!durationSec || durationSec <= 0) return 0;
  if (config.videoCodec !== "none" && config.rateControl === "target_mb") {
    return Math.round(config.targetSizeMb * 1e6);
  }
  const vKbps = estimateVideoKbps(config);
  const aKbps = config.audioCodec === "none" ? 0 : config.audioCodec === "flac" ? 850 : config.audioBitrateKbps;
  return Math.round((vKbps + aKbps) * 1e3 / 8 * durationSec * 1.02);
}
function estimateEncodeMinutes(config, durationSec, cores = 2) {
  if (!durationSec || durationSec <= 0) return 0;
  if (config.videoCodec === "none" || config.videoCodec === "copy") {
    return Math.max(1, Math.ceil(durationSec / 600));
  }
  let speed = 0.45;
  if (config.videoCodec === "libx264") {
    const p = config.encoderPreset;
    speed = p === "ultrafast" ? 3.2 : p === "superfast" ? 2.4 : p === "veryfast" ? 1.8 : p === "faster" ? 1.35 : p === "fast" ? 1 : p === "medium" ? 0.72 : p === "slow" ? 0.35 : 0.16;
  } else if (config.videoCodec === "libx265") {
    const p = config.encoderPreset;
    speed = p === "ultrafast" ? 2.1 : p === "superfast" ? 1.5 : p === "veryfast" ? 0.95 : p === "faster" ? 0.62 : p === "fast" ? 0.36 : p === "medium" ? 0.25 : p === "slow" ? 0.13 : p === "slower" ? 0.065 : 0.035;
  } else if (config.videoCodec === "libsvtav1") {
    const n = Number(config.encoderPreset) || 6;
    speed = n >= 10 ? 1.2 : n >= 8 ? 0.8 : n >= 7 ? 0.62 : n >= 6 ? 0.5 : n >= 5 ? 0.43 : n >= 4 ? 0.36 : n >= 3 ? 0.22 : 0.13;
    if ((config.av1FilmGrain || 0) > 0) speed *= 0.65;
  }
  const resFactor = config.maxResolution === "2160" ? 0.28 : config.maxResolution === "1440" ? 0.55 : config.maxResolution === "720" ? 1.9 : config.maxResolution === "480" ? 3.2 : 1;
  const passFactor = config.twoPass || config.rateControl === "target_mb" ? 0.68 : 1;
  const coreFactor = Math.max(1, cores) / 2;
  const effSpeed = Math.max(0.04, speed * resFactor * passFactor * coreFactor);
  return Math.max(1, Math.ceil(durationSec / effSpeed / 60));
}
var AUTO_STREAMING_MAX_VIDEO_BYTES = 3.5 * 1024 ** 3;
var AUTO_STREAMING_MAX_OTHER_BYTES = 6 * 1024 ** 3;
var AUTO_STREAMING_MAX_RAW_BYTES = 24 * 1024 ** 3;

// functions/_lib/github.ts
function ghHeaders(env) {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN.trim()}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "squash-cf-pages/1.0",
    "Content-Type": "application/json"
  };
}
function repoBase(env) {
  return `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
}
function isRunnerWorkflowName(name) {
  const s = String(name || "").trim().toLowerCase();
  return s === "runner" || s.includes("runner") || s.includes("compress");
}
async function dispatchCompressWorkflow(env, jobIds, maxParallel) {
  const clamped = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(maxParallel || MAX_PARALLEL_RUNNERS)));
  const matrix = { include: jobIds.map((job_id) => ({ job_id })) };
  const res = await fetch(`${repoBase(env)}/actions/workflows/runner.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || "main",
      return_run_details: true,
      inputs: {
        jobs_json: JSON.stringify(matrix),
        max_parallel: String(clamped)
      }
    })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub dispatch failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  if (res.status === 200) {
    try {
      const data = await res.json();
      const runId = typeof data.workflow_run_id === "number" && data.workflow_run_id > 0 ? data.workflow_run_id : null;
      const htmlUrl = typeof data.html_url === "string" && data.html_url.startsWith("http") ? data.html_url : null;
      return { runId, htmlUrl };
    } catch {
      return { runId: null, htmlUrl: null };
    }
  }
  return { runId: null, htmlUrl: null };
}
async function dispatchInspectWorkflow(env, inspectionId) {
  const res = await fetch(`${repoBase(env)}/actions/workflows/probe.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || "main",
      inputs: { inspection_id: inspectionId }
    })
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`GitHub inspect dispatch failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
}
async function getWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, { headers: ghHeaders(env) });
  if (!res.ok) return null;
  return await res.json();
}
async function listWorkflowRunJobs(env, runId) {
  const all = [];
  for (let page = 1; page <= 3; page++) {
    const res = await fetch(`${repoBase(env)}/actions/runs/${runId}/jobs?per_page=100&page=${page}`, {
      headers: ghHeaders(env)
    });
    if (!res.ok) break;
    const data = await res.json();
    const batch = data.jobs || [];
    all.push(...batch);
    if (batch.length < 100 || typeof data.total_count === "number" && all.length >= data.total_count) break;
  }
  return all;
}
async function cancelWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}/cancel`, {
    method: "POST",
    headers: ghHeaders(env)
  });
  if (res.status === 202 || res.ok) return true;
  const forced = await fetch(`${repoBase(env)}/actions/runs/${runId}/force-cancel`, {
    method: "POST",
    headers: ghHeaders(env)
  }).catch(() => null);
  return Boolean(forced && (forced.status === 202 || forced.ok));
}
async function findWorkflowRunForOrphanJob(env, jobId, createdAtIso, claimedRunIds) {
  const runs = await listRecentRuns(env, 15).catch(() => []);
  const runnerRuns = runs.filter((r) => isRunnerWorkflowName(r.name));
  const exactNew = `Runner (${jobId})`;
  const exactOld = `Compress (${jobId})`;
  const jobMs = Date.parse(createdAtIso) || 0;
  for (const run of runnerRuns.slice(0, 8)) {
    const ghJobs = await listWorkflowRunJobs(env, run.id).catch(() => []);
    if (ghJobs.some((j) => j.name === exactNew || j.name === exactOld || j.name.includes(jobId))) {
      return run;
    }
    if (ghJobs.length === 0 && !claimedRunIds.has(run.id) && jobMs > 0 && (run.status !== "completed" || run.conclusion === "startup_failure")) {
      const runMs = Date.parse(run.created_at) || 0;
      const delta = runMs - jobMs;
      if (delta >= -5e3 && delta <= 45e3) {
        return run;
      }
    }
  }
  return null;
}
async function deleteWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, {
    method: "DELETE",
    headers: ghHeaders(env)
  });
  return { ok: res.status === 204 || res.status === 404 || res.ok, status: res.status };
}
function ghHeadersForToken(token) {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "squash-cf-pages/1.0",
    "Content-Type": "application/json"
  };
}
function resolveReleaseRepoAuth(env, targetRepo) {
  const mainRepo = `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
  const mainToken = (env.GITHUB_TOKEN || "").trim();
  const mediaRepo = (env.MEDIA_GITHUB_REPO || "").trim();
  const mediaToken = (env.MEDIA_GITHUB_TOKEN || "").trim();
  const desired = (targetRepo || "").trim();
  const out = [];
  const push = (repo, token) => {
    if (!repo || !token) return;
    if (!out.some((x) => x.repo.toLowerCase() === repo.toLowerCase())) {
      out.push({ repo, token });
    }
  };
  if (desired) {
    if (mediaRepo && desired.toLowerCase() === mediaRepo.toLowerCase() && mediaToken) {
      push(mediaRepo, mediaToken);
    } else if (desired.toLowerCase() === mainRepo.toLowerCase() && mainToken) {
      push(mainRepo, mainToken);
    } else {
      if (mediaToken) push(desired, mediaToken);
      if (mainToken) push(desired, mainToken);
    }
    return out;
  }
  if (mediaRepo && mediaToken) push(mediaRepo, mediaToken);
  if (mainRepo && mainToken) push(mainRepo, mainToken);
  return out;
}
async function deleteReleaseByTag(env, tag, targetRepo) {
  const cleanTag = String(tag || "").trim();
  if (!cleanTag) return false;
  const targets = resolveReleaseRepoAuth(env, targetRepo);
  let deletedAny = false;
  for (const { repo, token } of targets) {
    const headers = ghHeadersForToken(token);
    const base = `https://api.github.com/repos/${repo}`;
    const getRes = await fetch(`${base}/releases/tags/${encodeURIComponent(cleanTag)}`, {
      headers
    }).catch(() => null);
    if (getRes?.ok) {
      const rel = await getRes.json().catch(() => null);
      if (rel?.id) {
        const delRel = await fetch(`${base}/releases/${rel.id}`, {
          method: "DELETE",
          headers
        }).catch(() => null);
        if (delRel && (delRel.status === 204 || delRel.status === 404 || delRel.ok)) {
          deletedAny = true;
        }
      }
    }
    const delRef = await fetch(`${base}/git/refs/tags/${encodeURIComponent(cleanTag)}`, {
      method: "DELETE",
      headers
    }).catch(() => null);
    if (delRef && (delRef.status === 204 || delRef.ok)) {
      deletedAny = true;
    }
    if (deletedAny) return true;
  }
  return deletedAny;
}
async function getRepoInfo(env) {
  const mediaRepo = (env.MEDIA_GITHUB_REPO || "").trim();
  const hasMediaFallback = Boolean(mediaRepo && (env.MEDIA_GITHUB_TOKEN || "").trim());
  try {
    const res = await fetch(repoBase(env), { headers: ghHeaders(env) });
    if (!res.ok) {
      return {
        fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
        isPrivate: true,
        defaultBranch: env.GITHUB_BRANCH || "main",
        runnerSpec: "2 vCPU \xB7 8 GB RAM",
        privateFallbackAvailable: hasMediaFallback,
        fallbackRepo: hasMediaFallback ? mediaRepo : null,
        ok: false,
        error: `HTTP ${res.status}`
      };
    }
    const r = await res.json();
    const isPrivate = Boolean(r.private);
    const privateFallbackAvailable = hasMediaFallback || isPrivate;
    return {
      fullName: r.full_name,
      isPrivate,
      defaultBranch: r.default_branch,
      runnerSpec: isPrivate ? "2 vCPU \xB7 8 GB RAM (Private)" : "4 vCPU \xB7 16 GB RAM (Public)",
      privateFallbackAvailable,
      fallbackRepo: hasMediaFallback ? mediaRepo : isPrivate ? r.full_name : null,
      ok: true
    };
  } catch (err) {
    return {
      fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
      isPrivate: true,
      defaultBranch: env.GITHUB_BRANCH || "main",
      runnerSpec: "2 vCPU \xB7 8 GB RAM",
      privateFallbackAvailable: hasMediaFallback,
      fallbackRepo: hasMediaFallback ? mediaRepo : null,
      ok: false,
      error: err instanceof Error ? err.message : "GitHub unreachable"
    };
  }
}
async function listRecentRuns(env, perPage = 10, status) {
  const capped = Math.max(1, Math.min(100, Math.round(perPage || 10)));
  const qs = new URLSearchParams({ per_page: String(capped) });
  if (status) qs.set("status", status);
  const res = await fetch(`${repoBase(env)}/actions/runs?${qs.toString()}`, { headers: ghHeaders(env) });
  if (!res.ok) return [];
  const data = await res.json();
  return data.workflow_runs || [];
}

// functions/_lib/activity.ts
var ACTIVITY_LOG_RETENTION_DAYS = 14;
var ACTIVITY_LOG_MAX_ROWS = 5e3;
var PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1e3;
var tableReady = false;
var lastPruneMs = 0;
function cutoffIso() {
  return new Date(Date.now() - ACTIVITY_LOG_RETENTION_DAYS * 864e5).toISOString();
}
async function ensureActivityLogTable(env) {
  if (tableReady) return;
  await env.DB.batch([
    env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS activity_logs (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        level TEXT NOT NULL DEFAULT 'info',
        category TEXT NOT NULL DEFAULT 'system',
        action TEXT NOT NULL,
        message TEXT NOT NULL,
        entity_id TEXT,
        details_json TEXT,
        visibility TEXT NOT NULL DEFAULT 'shared'
      )`
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_activity_logs_cat_created ON activity_logs(category, created_at DESC)")
  ]);
  await env.DB.prepare("ALTER TABLE activity_logs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared'").run().catch(() => {
  });
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_activity_logs_vis_created ON activity_logs(visibility, created_at DESC)").run().catch(() => {
  });
  tableReady = true;
}
var SECRET_KEY_RE = /(pass|token|secret|cookie|auth|key|sid)/i;
function sanitizeDetails(details) {
  if (!details || typeof details !== "object") return null;
  const clean = {};
  for (const [k, v] of Object.entries(details)) {
    if (v === void 0 || SECRET_KEY_RE.test(k)) continue;
    if (typeof v === "string") {
      clean[k] = v.slice(0, 240);
    } else if (typeof v === "number" || typeof v === "boolean" || v === null) {
      clean[k] = v;
    } else if (Array.isArray(v)) {
      clean[k] = v.slice(0, 12).map((x) => typeof x === "string" ? x.slice(0, 120) : x);
    }
  }
  const keys = Object.keys(clean);
  if (!keys.length) return null;
  const serialized = JSON.stringify(clean);
  return serialized.length > 1200 ? serialized.slice(0, 1200) : serialized;
}
async function pruneActivityLogs(env, force = false) {
  const now = Date.now();
  if (!force && now - lastPruneMs < PRUNE_INTERVAL_MS) return 0;
  lastPruneMs = now;
  try {
    await ensureActivityLogTable(env);
    const cutoff = cutoffIso();
    const delOld = await env.DB.prepare("DELETE FROM activity_logs WHERE created_at < ?").bind(cutoff).run();
    const countRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM activity_logs").first();
    const total = Number(countRow?.n || 0);
    let trimmed = 0;
    if (total > ACTIVITY_LOG_MAX_ROWS) {
      const overflow = total - ACTIVITY_LOG_MAX_ROWS;
      const delExtra = await env.DB.prepare(
        `DELETE FROM activity_logs WHERE id IN (
          SELECT id FROM activity_logs ORDER BY created_at ASC LIMIT ?
        )`
      ).bind(overflow).run();
      trimmed = Number(delExtra.meta?.changes || 0);
    }
    return Number(delOld.meta?.changes || 0) + trimmed;
  } catch {
    return 0;
  }
}
async function logActivity(env, entry) {
  try {
    await ensureActivityLogTable(env);
    const id = randomId("log");
    const ts = nowIso();
    const level = entry.level === "ok" || entry.level === "warn" || entry.level === "err" ? entry.level : "info";
    const category = entry.category || "system";
    const action = String(entry.action || "event").trim().slice(0, 64);
    const message = String(entry.message || "").replace(/\s+/g, " ").trim().slice(0, 420);
    const entityId = entry.entityId ? String(entry.entityId).trim().slice(0, 96) : null;
    const detailsJson = sanitizeDetails(entry.details);
    const visibility = entry.visibility === "private" ? "private" : "shared";
    await env.DB.prepare(
      `INSERT INTO activity_logs (id, created_at, level, category, action, message, entity_id, details_json, visibility)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, ts, level, category, action, message, entityId, detailsJson, visibility).run();
    if (Date.now() - lastPruneMs >= PRUNE_INTERVAL_MS) {
      await pruneActivityLogs(env, false);
    }
  } catch {
  }
}
async function listActivityLogs(env, opts = {}) {
  await ensureActivityLogTable(env);
  await pruneActivityLogs(env, false);
  const clauses = ["created_at >= ?"];
  const binds = [cutoffIso()];
  if (!opts.allowPrivate) {
    clauses.push("COALESCE(visibility, 'shared') = 'shared'");
  }
  const cat = String(opts.category || "").trim().toLowerCase();
  if (cat && cat !== "all") {
    clauses.push("category = ?");
    binds.push(cat);
  }
  const lvl = String(opts.level || "").trim().toLowerCase();
  if (lvl === "issues") {
    clauses.push("level IN ('warn', 'err')");
  } else if (lvl && lvl !== "all") {
    clauses.push("level = ?");
    binds.push(lvl);
  }
  const q = String(opts.q || "").trim();
  if (q) {
    const like = `%${q.slice(0, 80)}%`;
    clauses.push("(message LIKE ? OR action LIKE ? OR COALESCE(entity_id, '') LIKE ? OR COALESCE(details_json, '') LIKE ?)");
    binds.push(like, like, like, like);
  }
  const limit = Math.max(10, Math.min(300, Math.round(Number(opts.limit || 120))));
  const whereSql = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const [rowsRes, countRow] = await Promise.all([
    env.DB.prepare(
      `SELECT id, created_at, level, category, action, message, entity_id, details_json, visibility
       FROM activity_logs ${whereSql}
       ORDER BY created_at DESC LIMIT ?`
    ).bind(...binds, limit).all(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM activity_logs ${whereSql}`).bind(...binds).first()
  ]);
  const logs = (rowsRes.results || []).map((r) => ({
    id: String(r.id),
    created_at: String(r.created_at),
    level: r.level || "info",
    category: r.category || "system",
    action: String(r.action || "event"),
    message: String(r.message || ""),
    entity_id: r.entity_id ? String(r.entity_id) : null,
    details: r.details_json ? safeJsonParse(String(r.details_json), null) : null,
    visibility: r.visibility === "private" ? "private" : "shared"
  }));
  return {
    logs,
    retentionDays: ACTIVITY_LOG_RETENTION_DAYS,
    totalCount: Number(countRow?.n || logs.length)
  };
}
async function clearActivityLogs(env, allowPrivate = true) {
  await ensureActivityLogTable(env);
  const res = allowPrivate ? await env.DB.prepare("DELETE FROM activity_logs").run() : await env.DB.prepare("DELETE FROM activity_logs WHERE COALESCE(visibility, 'shared') = 'shared'").run();
  return Number(res.meta?.changes || 0);
}

// functions/_lib/db.ts
var DEFAULT_OWNER_SETTINGS = {
  defaultPresetId: "asmr-av1-essential",
  defaultAlbumId: "",
  defaultAlbumName: "",
  defaultDispatchVisibility: "private"
};
var visibilitySchemaReady = false;
async function ensureVisibilitySchema(env) {
  if (visibilitySchemaReady) return;
  const statements = [
    "ALTER TABLE jobs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared'",
    "CREATE INDEX IF NOT EXISTS idx_jobs_visibility_created ON jobs(visibility, created_at DESC)",
    "ALTER TABLE activity_logs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared'",
    "CREATE INDEX IF NOT EXISTS idx_activity_logs_vis_created ON activity_logs(visibility, created_at DESC)"
  ];
  for (const sql of statements) {
    await env.DB.prepare(sql).run().catch(() => {
    });
  }
  visibilitySchemaReady = true;
}
async function getSessionVersion(env) {
  const row = await env.DB.prepare("SELECT session_version FROM auth_meta WHERE id = 1").first();
  return row?.session_version ?? 1;
}
async function bumpSessionVersion(env) {
  await env.DB.prepare(
    "UPDATE auth_meta SET session_version = session_version + 1, updated_at = datetime('now') WHERE id = 1"
  ).run();
  return getSessionVersion(env);
}
async function getRoleSessionVersions(env) {
  const [sharedRow, ownerRow] = await Promise.all([
    env.DB.prepare("SELECT session_version FROM auth_meta WHERE id = 1").first(),
    env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_session_version'").first()
  ]);
  const ownerNum = ownerRow ? Number(safeJsonParse(ownerRow.value_json, 1)) : 1;
  return {
    shared: sharedRow?.session_version ?? 1,
    owner: Number.isInteger(ownerNum) && ownerNum >= 1 ? ownerNum : 1
  };
}
async function getRoleSessionVersion(env, role) {
  if (role === "shared") return getSessionVersion(env);
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_session_version'").first();
  const num = row ? Number(safeJsonParse(row.value_json, 1)) : 1;
  return Number.isInteger(num) && num >= 1 ? num : 1;
}
async function bumpRoleSessionVersion(env, role) {
  if (role === "shared") return bumpSessionVersion(env);
  const cur = await getRoleSessionVersion(env, "owner");
  const next = cur + 1;
  await saveSettingKey(env, "owner_session_version", next);
  return next;
}
async function getOwnerPasswordHash(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_password_hash'").first().catch(() => null);
  const stored = row ? String(safeJsonParse(row.value_json, "") || "").trim() : "";
  if (stored.startsWith("pbkdf2_sha256:")) return stored;
  return (env.OWNER_PASSWORD_HASH || "").trim();
}
async function getOwnerSettings(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_settings'").first();
  if (!row) return { ...DEFAULT_OWNER_SETTINGS };
  const parsed = safeJsonParse(row.value_json, {});
  return {
    ...DEFAULT_OWNER_SETTINGS,
    ...parsed,
    defaultDispatchVisibility: parsed.defaultDispatchVisibility === "shared" ? "shared" : "private"
  };
}
async function getPrivateBunkrAlbumIds(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'private_bunkr_albums'").first().catch(() => null);
  if (!row) return /* @__PURE__ */ new Set();
  const arr = safeJsonParse(row.value_json, []);
  const out = /* @__PURE__ */ new Set();
  if (Array.isArray(arr)) {
    for (const item of arr) {
      const clean = String(item || "").trim();
      if (clean) out.add(clean);
    }
  }
  return out;
}
async function setPrivateBunkrAlbumIds(env, ids) {
  const clean = Array.from(new Set(Array.from(ids, (x) => String(x || "").trim()).filter(Boolean)));
  await saveSettingKey(env, "private_bunkr_albums", clean);
  return clean;
}
async function addPrivateBunkrAlbumId(env, albumId) {
  const cleanId = String(albumId || "").trim();
  const cur = await getPrivateBunkrAlbumIds(env);
  if (cleanId) cur.add(cleanId);
  return setPrivateBunkrAlbumIds(env, cur);
}
async function setBunkrAlbumPrivacy(env, albumId, isPrivate) {
  const cleanId = String(albumId || "").trim();
  const cur = await getPrivateBunkrAlbumIds(env);
  if (cleanId) {
    if (isPrivate) cur.add(cleanId);
    else cur.delete(cleanId);
  }
  return setPrivateBunkrAlbumIds(env, cur);
}
async function getAppSettings(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'app_settings'").first();
  if (!row) return { ...DEFAULT_APP_SETTINGS };
  return { ...DEFAULT_APP_SETTINGS, ...safeJsonParse(row.value_json, {}) };
}
function composerStateKeyForRole(role) {
  return role === "owner" ? "composer_state_owner" : "composer_state";
}
async function getComposerState(env, role = "shared") {
  const primaryKey = composerStateKeyForRole(role);
  let row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(primaryKey).first();
  if (!row && role === "owner") {
    row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'composer_state'").first();
  }
  if (!row) return { ...DEFAULT_COMPOSER_STATE, config: { ...DEFAULT_COMPOSER_STATE.config } };
  const parsed = safeJsonParse(row.value_json, {});
  return {
    ...DEFAULT_COMPOSER_STATE,
    ...parsed,
    config: { ...BASE_ENCODER_CONFIG, ...parsed.config || {} }
  };
}
async function saveSettingKey(env, key, value) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).bind(key, JSON.stringify(value)).run();
}
function hydrateJobRow(row, files, hasPreview = false, previewItems, previewMeta) {
  const visibility = row.visibility === "private" ? "private" : "shared";
  return {
    id: String(row.id),
    batch_id: row.batch_id ?? null,
    visibility,
    title: String(row.title || "Video"),
    source_url: String(row.source_url || ""),
    source_type: String(row.source_type || "direct"),
    status: String(row.status || "queued"),
    stage_label: String(row.stage_label || "Queued"),
    progress_pct: Number(row.progress_pct || 0),
    speed_text: row.speed_text ?? null,
    eta_sec: row.eta_sec !== null && row.eta_sec !== void 0 ? Number(row.eta_sec) : null,
    current_file_index: Number(row.current_file_index || 0),
    total_files_count: Number(row.total_files_count || 1),
    preset_id: String(row.preset_id || "asmr-av1-essential"),
    preset_name: String(row.preset_name || "AV1 Essential"),
    config: { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) },
    album_id: row.album_id ?? null,
    album_name: row.album_name ?? null,
    album_url: row.album_url ?? null,
    selected_files: row.selected_files ?? null,
    inspection_id: row.inspection_id ?? null,
    disk_cleaned: Boolean(row.disk_cleaned),
    runner_cores: row.runner_cores !== null && row.runner_cores !== void 0 ? Number(row.runner_cores) : null,
    input_size_bytes: row.input_size_bytes !== null && row.input_size_bytes !== void 0 ? Number(row.input_size_bytes) : null,
    output_size_bytes: row.output_size_bytes !== null && row.output_size_bytes !== void 0 ? Number(row.output_size_bytes) : null,
    duration_sec: row.duration_sec !== null && row.duration_sec !== void 0 ? Number(row.duration_sec) : null,
    input_info: safeJsonParse(row.input_info_json, null),
    output_info: safeJsonParse(row.output_info_json, null),
    probe_est: safeJsonParse(row.probe_est_json, null),
    destination: row.destination === "github_release" || row.destination === "telegram" || row.destination === "both" ? row.destination : "bunkr",
    release_tag: row.release_tag ?? null,
    gh_run_id: row.gh_run_id !== null && row.gh_run_id !== void 0 ? Number(row.gh_run_id) : null,
    gh_run_url: row.gh_run_url ?? null,
    gh_duration_sec: row.gh_duration_sec !== null && row.gh_duration_sec !== void 0 ? Number(row.gh_duration_sec) : null,
    log_purged: Boolean(row.log_purged),
    error_message: row.error_message ?? null,
    warnings: safeJsonParse(row.warnings_json, []),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    completed_at: row.completed_at ?? null,
    has_preview: hasPreview || Boolean(previewItems && previewItems.length > 0),
    ...previewMeta?.thumbUrl ? { preview_thumb_url: previewMeta.thumbUrl } : {},
    ...previewMeta?.fullUrl ? { preview_full_url: previewMeta.fullUrl } : {},
    ...previewMeta?.frames ? { preview_frames: previewMeta.frames } : {},
    ...previewItems && previewItems.length > 0 ? { preview_items: previewItems } : {},
    files
  };
}
async function getDashboardStats(env, budget = 2e3, scope = "all") {
  await ensureVisibilitySchema(env);
  const monthPrefix = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
  const visClause = scope === "private" ? "WHERE visibility = 'private'" : scope === "shared" ? "WHERE COALESCE(visibility, 'shared') = 'shared'" : "";
  const minVisAnd = scope === "private" ? "AND visibility = 'private'" : scope === "shared" ? "AND COALESCE(visibility, 'shared') = 'shared'" : "";
  const agg = await env.DB.prepare(
    `SELECT
      COUNT(*) AS total_jobs,
      SUM(CASE WHEN status NOT IN ('completed','failed','cancelled') THEN 1 ELSE 0 END) AS active_jobs,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_jobs,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_jobs,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(input_size_bytes, 0) ELSE 0 END) AS total_in,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(output_size_bytes, 0) ELSE 0 END) AS total_out
     FROM jobs ${visClause}`
  ).first();
  const minAgg = await env.DB.prepare(
    `SELECT COALESCE(SUM(CAST((COALESCE(gh_duration_sec, 0) + 59) / 60 AS INTEGER)), 0) AS mins
     FROM jobs
     WHERE created_at LIKE ? ${minVisAnd} AND gh_duration_sec IS NOT NULL AND gh_duration_sec > 0`
  ).bind(`${monthPrefix}%`).first();
  const totalIn = Number(agg?.total_in || 0);
  const totalOut = Number(agg?.total_out || 0);
  const saved = Math.max(0, totalIn - totalOut);
  const savedPct = totalIn > 0 ? Math.round(saved / totalIn * 1e3) / 10 : 0;
  return {
    totalJobs: Number(agg?.total_jobs || 0),
    activeJobs: Number(agg?.active_jobs || 0),
    completedJobs: Number(agg?.completed_jobs || 0),
    failedJobs: Number(agg?.failed_jobs || 0),
    totalInputBytes: totalIn,
    totalOutputBytes: totalOut,
    totalSavedBytes: saved,
    savedPct,
    monthMinutesUsed: Number(minAgg?.mins || 0),
    monthMinuteBudget: budget
  };
}
async function sendCompletionNotifications(settings, summary, fallbackCreds) {
  const fmtSize2 = (b) => {
    if (!b || b <= 0) return "?";
    if (b >= 1e9) return `${(b / 1e9).toFixed(2)} GB`;
    return `${(b / 1e6).toFixed(1)} MB`;
  };
  const fmtWall = (sec) => {
    if (!sec || sec <= 0) return "";
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    if (m >= 60) return ` \xB7 ${Math.floor(m / 60)}h ${m % 60}m`;
    if (m > 0) return ` \xB7 ${m}m ${s}s`;
    return ` \xB7 ${s}s`;
  };
  const escHtml2 = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const isOk = summary.status === "completed";
  const pct = summary.inputBytes && summary.outputBytes && summary.inputBytes > 0 ? ` (-${((summary.inputBytes - summary.outputBytes) / summary.inputBytes * 100).toFixed(1)}%)` : "";
  const seedLineMd = typeof summary.torrentUploadedBytes === "number" ? `
\u{1F331} Seeded: ${summary.torrentUploadedBytes > 0 ? `${fmtSize2(summary.torrentUploadedBytes)} (${(summary.torrentRatio || 0).toFixed(2)}\xD7)` : "0 B"}${summary.torrentRoute ? ` \xB7 ${summary.torrentRoute}` : ""}` : "";
  const line = isOk ? `\u2705 **Compressed:** ${summary.title}
${fmtSize2(summary.inputBytes)} \u2192 ${fmtSize2(summary.outputBytes)}${pct} \xB7 ${summary.fileCount || 1} file(s)${fmtWall(summary.durationWallSec)}${seedLineMd}
${summary.albumUrl || summary.firstUrl || ""}` : `\u274C **Failed:** ${summary.title}
${summary.error || "Unknown error"}`;
  const tasks = [];
  if (settings.discordWebhookUrl?.startsWith("https://")) {
    tasks.push(
      fetch(settings.discordWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: line.slice(0, 1900) })
      }).catch(() => {
      })
    );
  }
  const botToken = (settings.telegramBotToken || fallbackCreds?.botToken || "").trim();
  const explicitTargets = Array.isArray(summary.targetChatIds) ? Array.from(new Set(summary.targetChatIds.map((c) => String(c || "").trim()).filter((c) => /^\d{5,16}$/.test(c)))) : [];
  const defaultChat = (summary.targetChatId || settings.telegramChatId || fallbackCreds?.chatId || "").trim();
  const chatTargets = explicitTargets.length > 0 ? explicitTargets : defaultChat ? [defaultChat] : [];
  const skipTg = isOk && Boolean(summary.telegramDelivered);
  if (botToken && chatTargets.length > 0 && !skipTg) {
    const fileUrl = summary.firstUrl && /^https?:\/\//i.test(summary.firstUrl) ? summary.firstUrl : null;
    const albumUrl = summary.albumUrl && /^https?:\/\//i.test(summary.albumUrl) ? summary.albumUrl : null;
    const seedLineHtml = typeof summary.torrentUploadedBytes === "number" ? `\u{1F331} Seeded: <code>${summary.torrentUploadedBytes > 0 ? `${fmtSize2(summary.torrentUploadedBytes)} (${(summary.torrentRatio || 0).toFixed(2)}\xD7)` : "0 B"}</code>${summary.torrentRoute ? ` \xB7 ${escHtml2(summary.torrentRoute)}` : ""}` : "";
    const html = isOk ? [
      `\u2705 <b>Compressed:</b> ${escHtml2(summary.title)}`,
      `\u{1F4E6} <code>${fmtSize2(summary.inputBytes)} \u2192 ${fmtSize2(summary.outputBytes)}${pct}</code> \xB7 ${summary.fileCount || 1} file(s)${fmtWall(summary.durationWallSec)}`,
      seedLineHtml,
      summary.albumName ? `\u{1F4C1} Album: <b>${escHtml2(summary.albumName)}</b>` : "",
      fileUrl ? `\u{1F517} ${escHtml2(fileUrl)}` : "",
      albumUrl && albumUrl !== fileUrl ? `\u{1F4C2} ${escHtml2(albumUrl)}` : ""
    ].filter(Boolean).join("\n") : [
      `\u274C <b>Failed:</b> ${escHtml2(summary.title)}`,
      `<code>${escHtml2((summary.error || "Unknown error").slice(0, 450))}</code>`
    ].join("\n");
    const buttons = [];
    if (isOk) {
      const row = [];
      if (fileUrl) row.push({ text: "\u{1F517} Direct Link", url: fileUrl });
      if (albumUrl) row.push({ text: "\u{1F4C2} Open Album", url: albumUrl });
      if (row.length) buttons.push(row);
    } else if (/^[A-Za-z0-9_-]{4,48}$/.test(summary.jobId)) {
      buttons.push([
        { text: "\u{1F501} Retry Job", callback_data: `retry:${summary.jobId}` },
        { text: "\u{1F4CA} Status", callback_data: "p:stat" }
      ]);
    }
    for (const cid of chatTargets) {
      tasks.push(
        fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cid,
            text: html.slice(0, 4e3),
            parse_mode: "HTML",
            disable_web_page_preview: true,
            ...buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}
          })
        }).catch(() => {
        })
      );
    }
  }
  if (tasks.length) await Promise.allSettled(tasks);
}

// shared/bencode.ts
var decoder = new TextDecoder("utf-8");
function bytesToString(bytes) {
  return decoder.decode(bytes);
}
function parseAt(buf, pos) {
  if (pos >= buf.length) throw new Error("Unexpected end of bencode data");
  const ch = buf[pos];
  if (ch === 105) {
    const end = buf.indexOf(101, pos + 1);
    if (end === -1) throw new Error("Unterminated bencode integer");
    const numStr = bytesToString(buf.subarray(pos + 1, end));
    const num = Number(numStr);
    if (!Number.isFinite(num)) throw new Error(`Invalid integer: ${numStr}`);
    return [num, end + 1];
  }
  if (ch === 108) {
    const list = [];
    let i = pos + 1;
    while (i < buf.length && buf[i] !== 101) {
      const [val, next] = parseAt(buf, i);
      list.push(val);
      i = next;
    }
    if (i >= buf.length) throw new Error("Unterminated bencode list");
    return [list, i + 1];
  }
  if (ch === 100) {
    const dict = {};
    let i = pos + 1;
    while (i < buf.length && buf[i] !== 101) {
      const [keyRaw, afterKey] = parseAt(buf, i);
      if (!(keyRaw instanceof Uint8Array)) throw new Error("Dict key must be bytes");
      const key = bytesToString(keyRaw);
      const [val, afterVal] = parseAt(buf, afterKey);
      dict[key] = val;
      i = afterVal;
    }
    if (i >= buf.length) throw new Error("Unterminated bencode dict");
    return [dict, i + 1];
  }
  if (ch >= 48 && ch <= 57) {
    const colon = buf.indexOf(58, pos);
    if (colon === -1) throw new Error("Malformed bencode string length");
    const len = Number(bytesToString(buf.subarray(pos, colon)));
    if (!Number.isInteger(len) || len < 0) throw new Error("Invalid bencode string length");
    const start = colon + 1;
    const end = start + len;
    if (end > buf.length) throw new Error("Bencode string out of bounds");
    return [buf.subarray(start, end), end];
  }
  throw new Error(`Unexpected bencode byte 0x${ch.toString(16)} at offset ${pos}`);
}
var KNOWN_PUBLIC_TRACKER_SUFFIXES = [
  "opentrackr.org",
  "openbittorrent.com",
  "publicbt.com",
  "torrent.eu.org",
  "exodus.desync.com",
  "open.stealth.si",
  "open.demonii.com",
  "explodie.org",
  "tiny-vps.com",
  "moeking.me",
  "dler.org",
  "cyberia.is",
  "leechers-paradise.org",
  "coppersurfer.tk",
  "rarbg.to",
  "rarbg.me",
  "nyaa.si",
  "tracker.wf",
  "arenabg.com",
  "internetwarriors.net",
  "xxx-tracker.com",
  "retracker.local",
  "retracker.hq.ertelecom.ru",
  "bt.t-ru.org",
  "tracker.gbitt.info",
  "open.acgnxtracker.com",
  "tracker.bittor.pw",
  "tracker.filemail.com",
  "tracker.bt4g.com",
  "tracker.qu.ax"
];
var KNOWN_REGISTERED_TRACKER_SUFFIXES = [
  "plab.site",
  "pornolab.net",
  "pornolab.cc",
  "pornolab.biz",
  "kinozal.tv",
  "nnmclub.to",
  "nnm-club.me",
  "tapochek.net",
  "hdclub.org",
  "bluebird-hd.org",
  "uniongang.tv",
  "baibako.tv",
  "lostfilm.tv",
  "newstudio.tv",
  "anidub.com"
];
var PASSKEY_QUERY_KEYS = /* @__PURE__ */ new Set([
  "uk",
  "pk",
  "passkey",
  "authkey",
  "pid",
  "uid",
  "key",
  "token",
  "secret",
  "pass",
  "auth",
  "h"
]);
function hostMatchesList(host, list) {
  const h = host.toLowerCase().replace(/\.+$/, "");
  return list.some((s) => h === s || h.endsWith(`.${s}`));
}
function cleanTrackerDisplayHost(host) {
  return host.toLowerCase().replace(/^(?:bt\d*|tracker\d*|ann\d*|announce\d*|t\d*)\./, "").replace(/^www\./, "");
}
function trackerHasPersonalPasskey(rawUrl) {
  const u = String(rawUrl || "").trim();
  if (!u || u.startsWith("**")) return { matched: false, host: null };
  let parsed;
  try {
    parsed = new URL(u);
  } catch {
    return { matched: false, host: null };
  }
  const host = (parsed.hostname || "").toLowerCase();
  if (!host) return { matched: false, host: null };
  if (hostMatchesList(host, KNOWN_PUBLIC_TRACKER_SUFFIXES)) {
    return { matched: false, host };
  }
  if (hostMatchesList(host, KNOWN_REGISTERED_TRACKER_SUFFIXES)) {
    return { matched: true, host };
  }
  for (const [k, v] of parsed.searchParams.entries()) {
    const kl = k.toLowerCase();
    const val = v.trim();
    if (PASSKEY_QUERY_KEYS.has(kl) && val.length >= 6 && /^[A-Za-z0-9._-]+$/.test(val)) {
      return { matched: true, host };
    }
  }
  const segs = parsed.pathname.split("/").filter(Boolean);
  for (const seg of segs) {
    const low = seg.toLowerCase();
    if (low === "announce" || low === "scrape" || low === "ann" || low.endsWith(".php")) continue;
    if (/^[a-f0-9]{20,64}$/i.test(seg) || /^[A-Za-z0-9_-]{24,64}$/.test(seg) && /[0-9]/.test(seg) && /[a-zA-Z]/.test(seg)) {
      return { matched: true, host };
    }
  }
  return { matched: false, host };
}
function classifyTorrentTrackers(isPrivateFlag, trackerUrls, hints) {
  let firstNonPublicHost = null;
  let registeredHost = null;
  for (const raw of trackerUrls) {
    const res = trackerHasPersonalPasskey(raw);
    if (res.host && !firstNonPublicHost && !hostMatchesList(res.host, KNOWN_PUBLIC_TRACKER_SUFFIXES)) {
      firstNonPublicHost = res.host;
    }
    if (res.matched && res.host && !registeredHost) {
      registeredHost = res.host;
    }
  }
  if (isPrivateFlag) {
    return {
      tier: "private",
      isRatioTracked: true,
      trackerLabel: firstNonPublicHost ? cleanTrackerDisplayHost(firstNonPublicHost) : null
    };
  }
  if (registeredHost) {
    return {
      tier: "registered",
      isRatioTracked: true,
      trackerLabel: cleanTrackerDisplayHost(registeredHost)
    };
  }
  const hintBlob = `${hints?.publisher || ""} ${hints?.comment || ""}`.toLowerCase();
  for (const suffix of KNOWN_REGISTERED_TRACKER_SUFFIXES) {
    if (hintBlob.includes(suffix)) {
      return {
        tier: "registered",
        isRatioTracked: true,
        trackerLabel: cleanTrackerDisplayHost(suffix)
      };
    }
  }
  return {
    tier: "public",
    isRatioTracked: false,
    trackerLabel: null
  };
}
function extractMagnetTrackers(magnetUri) {
  const out = [];
  const raw = String(magnetUri || "").trim();
  if (!raw.toLowerCase().startsWith("magnet:")) return out;
  const qIdx = raw.indexOf("?");
  if (qIdx < 0) return out;
  try {
    const sp = new URLSearchParams(raw.slice(qIdx + 1));
    for (const tr of sp.getAll("tr")) {
      const clean = tr.trim();
      if (clean) out.push(clean);
    }
  } catch {
  }
  return out;
}
function bytesToHex(buf) {
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function computeTorrentInfoHash(parsed) {
  const algo = parsed.isV2Only ? "SHA-256" : "SHA-1";
  const copy = new Uint8Array(parsed.infoBytes.byteLength);
  copy.set(parsed.infoBytes);
  const digest = await crypto.subtle.digest(algo, copy.buffer);
  return bytesToHex(digest);
}
function getExt(name) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}
function walkV2FileTree(tree, prefix, out) {
  for (const [k, v] of Object.entries(tree)) {
    if (!v || typeof v !== "object" || Array.isArray(v) || v instanceof Uint8Array) continue;
    const leaf = v[""];
    if (leaf && typeof leaf === "object" && !Array.isArray(leaf) && !(leaf instanceof Uint8Array)) {
      const len = typeof leaf.length === "number" ? leaf.length : 0;
      out.push({ parts: [...prefix, k], length: len });
    } else {
      walkV2FileTree(v, [...prefix, k], out);
    }
  }
}
function parseTorrentBytes(bytes) {
  if (bytes.length === 0 || bytes[0] !== 100) {
    throw new Error("Torrent root is not a dictionary");
  }
  const root = {};
  let infoStart = -1;
  let infoEnd = -1;
  let pos = 1;
  while (pos < bytes.length && bytes[pos] !== 101) {
    const [keyRaw, afterKey] = parseAt(bytes, pos);
    if (!(keyRaw instanceof Uint8Array)) throw new Error("Dict key must be bytes");
    const key = bytesToString(keyRaw);
    const valStart = afterKey;
    const [val, afterVal] = parseAt(bytes, afterKey);
    if (key === "info") {
      infoStart = valStart;
      infoEnd = afterVal;
    }
    root[key] = val;
    pos = afterVal;
  }
  const info = root.info;
  if (!info || typeof info !== "object" || Array.isArray(info) || info instanceof Uint8Array || infoStart < 0 || infoEnd <= infoStart) {
    throw new Error("Missing torrent info dictionary");
  }
  const infoBytes = bytes.subarray(infoStart, infoEnd);
  const nameRaw = info["name.utf-8"] ?? info.name;
  const rootName = nameRaw instanceof Uint8Array ? bytesToString(nameRaw) : "Torrent";
  const isPrivate = info.private === 1;
  const isV2Only = info["meta version"] === 2 && !(info.pieces instanceof Uint8Array);
  const trackers = /* @__PURE__ */ new Set();
  if (root.announce instanceof Uint8Array) {
    const a = bytesToString(root.announce).trim();
    if (a) trackers.add(a);
  }
  if (Array.isArray(root["announce-list"])) {
    for (const tier of root["announce-list"]) {
      if (!Array.isArray(tier)) continue;
      for (const item of tier) {
        if (item instanceof Uint8Array) {
          const u = bytesToString(item).trim();
          if (u) trackers.add(u);
        }
      }
    }
  }
  const files = [];
  let totalSizeBytes = 0;
  if (Array.isArray(info.files)) {
    info.files.forEach((entry, idx) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || entry instanceof Uint8Array) return;
      const len = typeof entry.length === "number" ? entry.length : 0;
      const attr = entry.attr instanceof Uint8Array ? bytesToString(entry.attr) : "";
      const pathArr = Array.isArray(entry["path.utf-8"]) ? entry["path.utf-8"] : Array.isArray(entry.path) ? entry.path : [];
      const parts = pathArr.filter((p) => p instanceof Uint8Array).map(bytesToString);
      if (attr.includes("p") || parts.some((p) => p.startsWith("_____padding_file_"))) return;
      const relPath = parts.join("/") || `file_${idx + 1}`;
      const name = parts[parts.length - 1] || relPath;
      const ext = getExt(name);
      totalSizeBytes += len;
      files.push({
        id: String(idx + 1),
        name,
        path: `${rootName}/${relPath}`,
        relPath,
        sizeBytes: len,
        isVideo: VIDEO_EXTENSIONS.has(ext),
        ext
      });
    });
  } else if (typeof info.length !== "number" && info["file tree"] && typeof info["file tree"] === "object" && !Array.isArray(info["file tree"]) && !(info["file tree"] instanceof Uint8Array)) {
    const v2Entries = [];
    walkV2FileTree(info["file tree"], [], v2Entries);
    v2Entries.forEach((ent, idx) => {
      const relPath = ent.parts.join("/") || `file_${idx + 1}`;
      const name = ent.parts[ent.parts.length - 1] || relPath;
      const ext = getExt(name);
      totalSizeBytes += ent.length;
      files.push({
        id: String(idx + 1),
        name,
        path: ent.parts.length > 1 ? `${rootName}/${relPath}` : relPath,
        relPath,
        sizeBytes: ent.length,
        isVideo: VIDEO_EXTENSIONS.has(ext),
        ext
      });
    });
  } else {
    const len = typeof info.length === "number" ? info.length : 0;
    const ext = getExt(rootName);
    totalSizeBytes = len;
    files.push({
      id: "1",
      name: rootName,
      path: rootName,
      relPath: rootName,
      sizeBytes: len,
      isVideo: VIDEO_EXTENSIONS.has(ext),
      ext
    });
  }
  const publisher = root.publisher instanceof Uint8Array ? bytesToString(root.publisher).trim() : "";
  const comment = root.comment instanceof Uint8Array ? bytesToString(root.comment).trim() : "";
  const cls = classifyTorrentTrackers(isPrivate, Array.from(trackers), { publisher, comment });
  return {
    name: rootName,
    totalSizeBytes,
    files,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    isRatioTracked: cls.isRatioTracked,
    trackerCount: trackers.size,
    isV2Only,
    infoBytes
  };
}

// functions/_lib/seedbox.ts
var GIB = 1024 ** 3;
var SAFETY_BUFFER_BYTES = 6 * GIB;
var SQUASH_AUTO_TAG = "squash-auto";
var SQUASH_INSPECT_TAG = "squash-inspect";
var SQUASH_CATEGORY = "squash";
var PUBLIC_TRACKERS_SEEDBOX = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://open.stealth.si:80/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://open.tracker.cl:1337/announce",
  "udp://exodus.desync.com:6969/announce",
  "udp://explodie.org:6969/announce",
  "https://tracker.tamersunion.org:443/announce",
  "http://tracker.openbittorrent.com:80/announce"
];
var DL_STATES = /* @__PURE__ */ new Set([
  "downloading",
  "forcedDL",
  "stalledDL",
  "metaDL",
  "queuedDL",
  "checkingDL",
  "allocating"
]);
var PAUSED_STATES = /* @__PURE__ */ new Set([
  "pausedDL",
  "stoppedDL",
  "pausedUP",
  "stoppedUP"
]);
function getSeedboxConfig(env) {
  const qbtUrl = (env.SEEDBOX_QBT_URL || "").trim().replace(/\/+$/, "");
  const qbtUser = (env.SEEDBOX_QBT_USER || "").trim();
  const qbtPass = (env.SEEDBOX_QBT_PASS || "").trim();
  if (!qbtUrl || !qbtUser || !qbtPass) return null;
  const httpUrl = (env.SEEDBOX_HTTP_URL || "").trim().replace(/\/+$/, "") || void 0;
  const httpUser = (env.SEEDBOX_HTTP_USER || "").trim() || void 0;
  const httpPass = (env.SEEDBOX_HTTP_PASS || "").trim() || void 0;
  const hasHttp = Boolean(httpUrl && httpUser && httpPass);
  const ftpHost = (env.SEEDBOX_FTP_HOST || "").trim() || void 0;
  const ftpPortRaw = Number((env.SEEDBOX_FTP_PORT || "").trim() || "21");
  const ftpPort = Number.isInteger(ftpPortRaw) && ftpPortRaw > 0 && ftpPortRaw <= 65535 ? ftpPortRaw : 21;
  const ftpUser = (env.SEEDBOX_FTP_USER || "").trim() || void 0;
  const ftpPass = (env.SEEDBOX_FTP_PASS || "").trim() || void 0;
  const hasFtp = Boolean(ftpHost && ftpUser && ftpPass);
  if (!hasHttp && !hasFtp) return null;
  const totalGb = Math.max(10, Number(env.SEEDBOX_TOTAL_DISK_GB || 125) || 125);
  return {
    qbtUrl,
    qbtUser,
    qbtPass,
    httpUrl: hasHttp ? httpUrl : void 0,
    httpUser: hasHttp ? httpUser : void 0,
    httpPass: hasHttp ? httpPass : void 0,
    ftpHost: hasFtp ? ftpHost : void 0,
    ftpPort: hasFtp ? ftpPort : void 0,
    ftpUser: hasFtp ? ftpUser : void 0,
    ftpPass: hasFtp ? ftpPass : void 0,
    rootStrip: (env.SEEDBOX_ROOT_STRIP || "").trim().replace(/\/+$/, ""),
    totalDiskBytes: Math.round(totalGb * GIB),
    label: (env.SEEDBOX_LABEL || "Giga-Rapid").trim() || "Giga-Rapid",
    transport: hasHttp && hasFtp ? "https+ftps" : hasHttp ? "https" : "ftps"
  };
}
function buildRunnerSeedboxPayload(env) {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return null;
  return {
    label: cfg.label,
    qbt_url: cfg.qbtUrl,
    qbt_user: cfg.qbtUser,
    qbt_pass: cfg.qbtPass,
    ...cfg.httpUrl ? { http_url: cfg.httpUrl, http_user: cfg.httpUser, http_pass: cfg.httpPass } : {},
    ...cfg.ftpHost ? { ftp_host: cfg.ftpHost, ftp_port: cfg.ftpPort, ftp_user: cfg.ftpUser, ftp_pass: cfg.ftpPass } : {},
    root_strip: cfg.rootStrip
  };
}
var cachedSid = null;
var loginInFlight = /* @__PURE__ */ new Map();
var SID_TTL_MS = 10 * 6e4;
function sleepMs2(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
function isRetryableStatus(status) {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}
function isRetryableError(err) {
  if (!(err instanceof Error)) return true;
  if (err.name === "AbortError" || err.name === "TimeoutError") return true;
  const msg = err.message.toLowerCase();
  if (msg.includes("auth rejected")) return false;
  return err.name === "TypeError" || msg.includes("fetch failed") || msg.includes("network") || msg.includes("econnreset") || msg.includes("etimedout") || msg.includes("socket") || msg.includes("timed out");
}
async function fetchTimed2(url, init, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}
function extractSidCookie(res) {
  const h = res.headers;
  const list = typeof h.getSetCookie === "function" ? h.getSetCookie() : [];
  const rawList = list.length ? list : [res.headers.get("set-cookie") || ""].filter(Boolean);
  for (const raw of rawList) {
    const m = raw.match(/\b((?:QBT_)?SID[^=;\s]*=[^;\s]+)/i);
    if (m) return m[1];
  }
  return null;
}
async function loginQbt(cfg, timeoutMs, force = false) {
  const cacheKey = `${cfg.qbtUrl}|${cfg.qbtUser}`;
  if (!force && cachedSid && cachedSid.key === cacheKey && Date.now() - cachedSid.at < SID_TTL_MS) {
    return cachedSid.cookie;
  }
  if (!force) {
    const pending = loginInFlight.get(cacheKey);
    if (pending) return pending;
  }
  const doLogin = async () => {
    const body = new URLSearchParams({ username: cfg.qbtUser, password: cfg.qbtPass }).toString();
    const attemptTimeout = Math.max(timeoutMs, 6e3);
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetchTimed2(
          `${cfg.qbtUrl}/api/v2/auth/login`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              Origin: cfg.qbtUrl,
              Referer: `${cfg.qbtUrl}/`
            },
            body
          },
          attemptTimeout
        );
        const txt = (await res.text().catch(() => "")).trim();
        const okStatus = res.status === 204 || res.status === 200 && txt.toLowerCase().startsWith("ok");
        if (okStatus) {
          const cookie = extractSidCookie(res) || "";
          if (cookie) {
            cachedSid = { key: cacheKey, cookie, at: Date.now() };
          }
          return cookie;
        }
        cachedSid = null;
        if (res.status === 403 && !isRetryableStatus(res.status)) {
          throw new Error("Seedbox auth rejected (check credentials)");
        }
        lastErr = new Error(`Seedbox login HTTP ${res.status}`);
        if (!isRetryableStatus(res.status) || attempt >= 3) throw lastErr;
      } catch (err) {
        cachedSid = null;
        lastErr = err instanceof Error && err.name === "AbortError" ? new Error("Seedbox login timed out") : err instanceof Error ? err : new Error("Seedbox login failed");
        if (!isRetryableError(err) || attempt >= 3) throw lastErr;
      }
      await sleepMs2(attempt === 1 ? 350 : 900);
    }
    throw lastErr || new Error("Seedbox login failed");
  };
  const promise = doLogin().finally(() => {
    if (loginInFlight.get(cacheKey) === promise) {
      loginInFlight.delete(cacheKey);
    }
  });
  loginInFlight.set(cacheKey, promise);
  return promise;
}
async function qbtFetch(cfg, path, init = {}, timeoutMs = 8e3, opts = {}) {
  const method = String(init.method || "GET").toUpperCase();
  const maxAttempts = Math.max(1, 1 + (opts.retries ?? (method === "GET" ? 2 : 1)));
  let cookie = await loginQbt(cfg, Math.min(timeoutMs, 6500), false);
  let lastErr = null;
  const runOnce = async (sid) => {
    const headers = new Headers(init.headers || {});
    headers.set("Origin", cfg.qbtUrl);
    headers.set("Referer", `${cfg.qbtUrl}/`);
    if (sid) headers.set("Cookie", sid);
    const body = opts.buildBody ? opts.buildBody() : init.body;
    return fetchTimed2(`${cfg.qbtUrl}${path}`, { ...init, body, headers }, timeoutMs);
  };
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      let res = await runOnce(cookie);
      if (res.status === 403 || res.status === 401) {
        cachedSid = null;
        cookie = await loginQbt(cfg, Math.min(timeoutMs, 6500), true);
        res = await runOnce(cookie);
      }
      if (isRetryableStatus(res.status) && attempt < maxAttempts) {
        await sleepMs2(attempt === 1 ? 400 : 1e3);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (!isRetryableError(err) || attempt >= maxAttempts) throw err;
      await sleepMs2(attempt === 1 ? 400 : 1e3);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Seedbox request failed");
}
async function qbtJson(cfg, path, init = {}, timeoutMs = 8e3) {
  const res = await qbtFetch(cfg, path, init, timeoutMs);
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Seedbox API ${path} HTTP ${res.status}${t ? `: ${t.slice(0, 120)}` : ""}`);
  }
  return await res.json();
}
function parseTags(raw) {
  if (typeof raw !== "string" || !raw.trim()) return [];
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}
function getExt2(name) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}
function normalizeRelPath(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+/g, "/").trim().toLowerCase();
}
function extractMagnetInfoHashHex(uri) {
  const m = String(uri || "").match(/xt=urn:btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i);
  if (!m) return null;
  const raw = m[1];
  if (/^[a-fA-F0-9]{40}$/.test(raw)) return raw.toLowerCase();
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of raw.toUpperCase()) {
    const idx = alpha.indexOf(ch);
    if (idx < 0) return null;
    value = value << 5 | idx;
    bits += 5;
    if (bits >= 8) {
      out.push(value >>> bits - 8 & 255);
      bits -= 8;
    }
  }
  if (out.length !== 20) return null;
  return out.map((b) => b.toString(16).padStart(2, "0")).join("");
}
function currentCycleKey(resetDay) {
  const day = Math.max(1, Math.min(28, Math.round(resetDay || 7)));
  const now = /* @__PURE__ */ new Date();
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth() + 1;
  if (now.getUTCDate() < day) {
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
  }
  return `${y}-${String(m).padStart(2, "0")}-d${day}`;
}
async function computeCycleUploadBytes(env, alltimeUl, resetDay) {
  const key = currentCycleKey(resetDay);
  try {
    const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'seedbox_cycle_tracker'").first();
    const prev = row ? safeJsonParse(row.value_json, {}) : null;
    if (!prev || prev.cycleKey !== key || typeof prev.baselineAlltimeUl !== "number" || prev.baselineAlltimeUl > alltimeUl) {
      const nextBase = !prev && alltimeUl < 25 * GIB ? 0 : alltimeUl;
      await saveSettingKey(env, "seedbox_cycle_tracker", { cycleKey: key, baselineAlltimeUl: nextBase }).catch(() => {
      });
      return Math.max(0, alltimeUl - nextBase);
    }
    return Math.max(0, alltimeUl - prev.baselineAlltimeUl);
  } catch {
    return alltimeUl;
  }
}
function mapRawTorrent(hashKey, t) {
  const hash = (t.hash || hashKey || "").trim().toLowerCase();
  const tags = parseTags(t.tags);
  const cls = classifyTorrentTrackers(Boolean(t.is_private), t.tracker ? [String(t.tracker)] : []);
  return {
    hash,
    name: String(t.name || hash || "Torrent"),
    sizeBytes: Number(t.size || 0),
    totalSizeBytes: Number(t.total_size || t.size || 0),
    progress: Number(t.progress || 0),
    state: String(t.state || "unknown"),
    dlspeed: Number(t.dlspeed || 0),
    upspeed: Number(t.upspeed || 0),
    eta: Number(t.eta ?? -1),
    ratio: Number(t.ratio || 0),
    uploadedBytes: Number(t.uploaded || 0),
    amountLeftBytes: Number(t.amount_left || 0),
    numSeeds: Number(t.num_seeds || 0),
    numLeechs: Number(t.num_leechs || 0),
    addedOn: Number(t.added_on || 0),
    completionOn: Number(t.completion_on || 0),
    category: String(t.category || ""),
    tags,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    isSquashOwned: tags.includes(SQUASH_AUTO_TAG),
    savePath: String(t.save_path || "")
  };
}
async function getSeedboxHealth(env, opts = {}) {
  const cfg = getSeedboxConfig(env);
  if (!cfg) {
    return { configured: false, status: "unconfigured", ok: false };
  }
  const settings = opts.settings ?? await getAppSettings(env).catch(() => null);
  if (opts.includeDisabledCheck !== false && settings && settings.seedboxEnabled === false) {
    return {
      configured: true,
      status: "offline",
      ok: false,
      label: cfg.label,
      transport: cfg.transport,
      error: "Disabled in Settings"
    };
  }
  const timeoutMs = opts.timeoutMs ?? 6e3;
  try {
    await loginQbt(cfg, Math.min(timeoutMs, 6500), false);
    const [md, verRes, prefs] = await Promise.all([
      qbtJson(cfg, "/api/v2/sync/maindata?rid=0", {}, timeoutMs),
      opts.skipVersion ? Promise.resolve("") : qbtFetch(cfg, "/api/v2/app/version", {}, Math.min(timeoutMs, 5e3), { retries: 0 }).then((r) => r.ok ? r.text() : "").catch(() => ""),
      opts.skipVersion ? Promise.resolve(null) : qbtJson(
        cfg,
        "/api/v2/app/preferences",
        {},
        Math.min(timeoutMs, 5e3)
      ).catch(() => null)
    ]);
    const ss = md.server_state || {};
    const freeDiskBytes = Math.max(0, Number(ss.free_space_on_disk || 0));
    const alltimeUpBytes = Math.max(0, Number(ss.alltime_ul || 0));
    const rawTorrents = Object.entries(md.torrents || {}).map(([k, v]) => mapRawTorrent(k, v)).filter((t) => !t.tags.includes(SQUASH_INSPECT_TAG));
    let pendingDownloadBytes = 0;
    let activeDownloads = 0;
    let activeSeeds = 0;
    for (const t of rawTorrents) {
      if (DL_STATES.has(t.state)) {
        pendingDownloadBytes += Math.max(0, t.amountLeftBytes);
        if (t.state === "downloading" || t.state === "forcedDL" || t.dlspeed > 0) activeDownloads += 1;
      } else if (t.progress >= 0.9999 && !PAUSED_STATES.has(t.state)) {
        activeSeeds += 1;
      }
    }
    const effectiveFreeBytes = Math.max(0, freeDiskBytes - pendingDownloadBytes - SAFETY_BUFFER_BYTES);
    const quotaGb = settings?.seedboxQuotaGb || 500;
    const resetDay = settings?.seedboxCycleResetDay || 7;
    const cycleUpBytes = await computeCycleUploadBytes(env, alltimeUpBytes, resetDay);
    return {
      configured: true,
      status: "ready",
      ok: true,
      label: cfg.label,
      qbtVersion: verRes.trim() || void 0,
      transport: cfg.transport,
      freeDiskBytes,
      effectiveFreeBytes,
      totalDiskBytes: cfg.totalDiskBytes,
      pendingDownloadBytes,
      activeDownloads,
      activeSeeds,
      torrentCount: rawTorrents.length,
      dlSpeedBytes: Number(ss.dl_info_speed || 0),
      upSpeedBytes: Number(ss.up_info_speed || 0),
      alltimeUpBytes,
      cycleUpBytes,
      cycleQuotaBytes: Math.round(quotaGb * GIB),
      connectionStatus: String(ss.connection_status || "unknown"),
      ...typeof prefs?.dht === "boolean" ? { dhtEnabled: prefs.dht } : {},
      ...typeof prefs?.pex === "boolean" ? { pexEnabled: prefs.pex } : {},
      ...typeof prefs?.lsd === "boolean" ? { lsdEnabled: prefs.lsd } : {}
    };
  } catch (err) {
    const msg = err instanceof Error && err.name === "AbortError" ? "Seedbox timed out" : err instanceof Error ? err.message : "Seedbox unreachable";
    return {
      configured: true,
      status: "offline",
      ok: false,
      label: cfg.label,
      transport: cfg.transport,
      error: msg.slice(0, 180)
    };
  }
}
async function listSeedboxTorrents(env, timeoutMs = 8e3) {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return [];
  const list = await qbtJson(cfg, "/api/v2/torrents/info", {}, timeoutMs);
  return (list || []).map((t) => mapRawTorrent(String(t.hash || ""), t)).filter((t) => t.hash && !t.tags.includes(SQUASH_INSPECT_TAG)).sort((a, b) => {
    const aDl = DL_STATES.has(a.state) ? 1 : 0;
    const bDl = DL_STATES.has(b.state) ? 1 : 0;
    if (aDl !== bDl) return bDl - aDl;
    return b.addedOn - a.addedOn;
  });
}
async function getSeedboxTorrentsByHashes(env, hashes, timeoutMs = 3500) {
  const byHash = /* @__PURE__ */ new Map();
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { label: "Seedbox", byHash };
  const clean = Array.from(
    new Set(hashes.map((h) => String(h || "").trim().toLowerCase()).filter((h) => /^[a-f0-9]{32,64}$/.test(h)))
  ).slice(0, 40);
  if (!clean.length) return { label: cfg.label, byHash };
  try {
    const list = await qbtJson(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean.join("|"))}`,
      {},
      timeoutMs
    );
    for (const raw of list || []) {
      const mapped = mapRawTorrent(String(raw.hash || ""), raw);
      if (mapped.hash) byHash.set(mapped.hash, mapped);
    }
  } catch {
  }
  return { label: cfg.label, byHash };
}
async function findSeedboxTorrentByHash(env, infoHash, timeoutMs = 2200) {
  const clean = String(infoHash || "").trim().toLowerCase();
  if (!clean || !/^[a-f0-9]{32,64}$/.test(clean)) return null;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return null;
  try {
    const list = await qbtJson(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`,
      {},
      timeoutMs
    );
    const first = Array.isArray(list) ? list[0] : null;
    if (!first) return null;
    const mapped = mapRawTorrent(clean, first);
    if (mapped.tags.includes(SQUASH_INSPECT_TAG)) return null;
    return {
      hash: mapped.hash,
      name: mapped.name,
      progress: mapped.progress,
      state: mapped.state,
      sizeBytes: mapped.sizeBytes,
      isPrivate: mapped.isPrivate,
      trackerTier: mapped.trackerTier,
      trackerLabel: mapped.trackerLabel,
      isSquashOwned: mapped.isSquashOwned
    };
  } catch {
    return null;
  }
}
function mapQbtFilesToInspected(rootName, qFiles, includeProgress = true) {
  const out = [];
  const multi = qFiles.length > 1;
  for (let i = 0; i < qFiles.length; i++) {
    const f = qFiles[i];
    const idx = typeof f.index === "number" ? f.index : i;
    const rawPath = String(f.name || `file_${idx + 1}`).replace(/\\/g, "/");
    const parts = rawPath.split("/").filter(Boolean);
    const fname = parts[parts.length - 1] || rawPath;
    if (fname.startsWith("_____padding_file_")) continue;
    let relPath = rawPath;
    if (multi && rootName && rawPath.startsWith(`${rootName}/`)) {
      relPath = rawPath.slice(rootName.length + 1);
    }
    const ext = getExt2(fname);
    out.push({
      id: String(idx + 1),
      name: fname,
      path: rawPath,
      relPath,
      sizeBytes: Number(f.size || 0),
      isVideo: VIDEO_EXTENSIONS.has(ext),
      ext,
      ...includeProgress && typeof f.progress === "number" ? { progress: f.progress } : {},
      ...includeProgress && typeof f.priority === "number" ? { seedboxPriority: f.priority } : {}
    });
  }
  return out;
}
async function detectQbtTorrentClassification(cfg, hash, infoRaw, timeoutMs = 5e3) {
  let isPrivateFlag = infoRaw.is_private === true;
  let comment = "";
  const trackerUrls = [];
  if (infoRaw.tracker) trackerUrls.push(String(infoRaw.tracker));
  const [props, trs] = await Promise.all([
    qbtJson(
      cfg,
      `/api/v2/torrents/properties?hash=${encodeURIComponent(hash)}`,
      {},
      timeoutMs
    ).catch(() => null),
    qbtJson(
      cfg,
      `/api/v2/torrents/trackers?hash=${encodeURIComponent(hash)}`,
      {},
      timeoutMs
    ).catch(() => [])
  ]);
  if (typeof props?.is_private === "boolean") isPrivateFlag = props.is_private;
  if (props?.comment) comment = String(props.comment);
  for (const tr of trs || []) {
    const u = String(tr.url || "").trim();
    const m = String(tr.msg || "").toLowerCase();
    if (u.startsWith("**")) {
      if (m.includes("private")) isPrivateFlag = true;
    } else if (u) {
      trackerUrls.push(u);
    }
  }
  return classifyTorrentTrackers(isPrivateFlag, trackerUrls, { comment });
}
async function getSeedboxTorrentFiles(env, hash) {
  const clean = String(hash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return null;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return null;
  const [infoArr, qFiles] = await Promise.all([
    qbtJson(cfg, `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`, {}, 8e3),
    qbtJson(cfg, `/api/v2/torrents/files?hash=${encodeURIComponent(clean)}`, {}, 8e3)
  ]);
  const raw = Array.isArray(infoArr) ? infoArr[0] : null;
  if (!raw) return null;
  const cls = await detectQbtTorrentClassification(cfg, clean, raw, 5e3);
  const torrent = {
    ...mapRawTorrent(clean, raw),
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel
  };
  const files = mapQbtFilesToInspected(torrent.name, qFiles || []);
  return { torrent, files };
}
async function annotateFilesWithSeedboxProgress(env, hash, files, timeoutMs = 2e3) {
  if (!files.length) return files;
  const clean = String(hash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return files;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return files;
  try {
    const qFiles = await qbtJson(
      cfg,
      `/api/v2/torrents/files?hash=${encodeURIComponent(clean)}`,
      {},
      timeoutMs
    );
    if (!Array.isArray(qFiles) || !qFiles.length) return files;
    const byFull = /* @__PURE__ */ new Map();
    const byStripped = /* @__PURE__ */ new Map();
    const byIdx1 = /* @__PURE__ */ new Map();
    for (let i = 0; i < qFiles.length; i++) {
      const qf = qFiles[i];
      const idx0 = typeof qf.index === "number" ? qf.index : i;
      const fullNorm = normalizeRelPath(String(qf.name || ""));
      const slash = fullNorm.indexOf("/");
      const strippedNorm = slash > 0 ? fullNorm.slice(slash + 1) : fullNorm;
      if (fullNorm) byFull.set(fullNorm, qf);
      if (strippedNorm && !byStripped.has(strippedNorm)) byStripped.set(strippedNorm, qf);
      byIdx1.set(String(idx0 + 1), qf);
    }
    return files.map((f) => {
      const pNorm = normalizeRelPath(f.path || f.name);
      const rNorm = normalizeRelPath(f.relPath || "");
      const pSlash = pNorm.indexOf("/");
      const pStripped = pSlash > 0 ? pNorm.slice(pSlash + 1) : pNorm;
      const match = byFull.get(pNorm) || (rNorm ? byFull.get(rNorm) || byStripped.get(rNorm) : void 0) || byStripped.get(pStripped) || byIdx1.get(f.id);
      if (!match) return f;
      return {
        ...f,
        progress: typeof match.progress === "number" ? match.progress : f.progress,
        seedboxPriority: typeof match.priority === "number" ? match.priority : f.seedboxPriority
      };
    });
  } catch {
    return files;
  }
}
async function deleteSeedboxTorrent(env, hash, deleteFiles = true) {
  const clean = String(hash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return { ok: false, error: "Invalid torrent hash" };
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { ok: false, error: "Seedbox is not configured" };
  const body = new URLSearchParams({
    hashes: clean,
    deleteFiles: deleteFiles ? "true" : "false"
  }).toString();
  const res = await qbtFetch(
    cfg,
    "/api/v2/torrents/delete",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body
    },
    1e4
  );
  if (!res.ok) return { ok: false, error: `Delete failed (HTTP ${res.status})` };
  return { ok: true };
}
async function startOrResumeQbt(cfg, hash) {
  const body = new URLSearchParams({ hashes: hash }).toString();
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  const r1 = await qbtFetch(cfg, "/api/v2/torrents/start", { method: "POST", headers, body }, 6e3);
  if (r1.ok) return;
  await qbtFetch(cfg, "/api/v2/torrents/resume", { method: "POST", headers, body }, 6e3);
}
async function setQbtFilePrio(cfg, hash, indices0, priority) {
  if (!indices0.length) return;
  for (let i = 0; i < indices0.length; i += 100) {
    const slice = indices0.slice(i, i + 100).join("|");
    const body = new URLSearchParams({ hash, id: slice, priority: String(priority) }).toString();
    await qbtFetch(
      cfg,
      "/api/v2/torrents/filePrio",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body
      },
      8e3
    );
  }
}
async function exportAndBuildMagnetResult(cfg, hash, infoRaw, qFiles, isExisting) {
  const title = String(infoRaw.name || "Torrent");
  const files = mapQbtFilesToInspected(title, qFiles, isExisting);
  const totalSizeBytes = files.reduce((a, f) => a + (f.sizeBytes || 0), 0);
  const cls = await detectQbtTorrentClassification(cfg, hash, infoRaw, 4e3);
  let torrentB64 = null;
  try {
    const exp = await qbtFetch(cfg, `/api/v2/torrents/export?hash=${encodeURIComponent(hash)}`, {}, 8e3);
    if (exp.ok) {
      const buf = new Uint8Array(await exp.arrayBuffer());
      if (buf.byteLength > 0 && buf.byteLength <= 25e5) {
        torrentB64 = toBase64(buf);
      }
    }
  } catch {
  }
  if (!isExisting) {
    await qbtFetch(
      cfg,
      "/api/v2/torrents/delete",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ hashes: hash, deleteFiles: "true" }).toString()
      },
      6e3
    ).catch(() => {
    });
  }
  return {
    status: "ready",
    infoHash: hash,
    title,
    files,
    totalSizeBytes,
    torrentB64,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    alreadyOnSeedbox: isExisting
  };
}
async function inspectMagnetViaSeedbox(env, magnetUri, timeoutMs = 15e3) {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { status: "unavailable" };
  const settings = await getAppSettings(env).catch(() => null);
  if (settings && settings.seedboxEnabled === false) return { status: "unavailable" };
  const hash = extractMagnetInfoHashHex(magnetUri);
  if (!hash) return { status: "unavailable" };
  try {
    const existingArr = await qbtJson(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(hash)}`,
      {},
      4e3
    );
    const existing = Array.isArray(existingArr) ? existingArr[0] : null;
    if (existing) {
      const isTemp = parseTags(existing.tags).includes(SQUASH_INSPECT_TAG);
      if (!String(existing.state || "").toLowerCase().includes("metadl")) {
        const qFiles = await qbtJson(
          cfg,
          `/api/v2/torrents/files?hash=${encodeURIComponent(hash)}`,
          {},
          5e3
        );
        if (qFiles?.length) {
          return await exportAndBuildMagnetResult(cfg, hash, existing, qFiles, !isTemp);
        }
      }
      if (!isTemp) {
        return { status: "pending", infoHash: hash };
      }
    } else {
      let probeUrl = magnetUri.trim();
      const magTrs = extractMagnetTrackers(probeUrl);
      const magCls = classifyTorrentTrackers(false, magTrs);
      if (magCls.tier === "public" && !magCls.isRatioTracked && magTrs.length < 2) {
        const existingSet = new Set(magTrs.map((t) => t.toLowerCase()));
        const extra = PUBLIC_TRACKERS_SEEDBOX.filter((t) => !existingSet.has(t.toLowerCase())).map((t) => `&tr=${encodeURIComponent(t)}`).join("");
        probeUrl = `${probeUrl}${extra}`;
      }
      const fd = new FormData();
      fd.append("urls", probeUrl);
      fd.append("stopCondition", "MetadataReceived");
      fd.append("tags", SQUASH_INSPECT_TAG);
      fd.append("category", SQUASH_INSPECT_TAG);
      fd.append("autoTMM", "false");
      fd.append("contentLayout", "Original");
      const addRes = await qbtFetch(cfg, "/api/v2/torrents/add", { method: "POST", body: fd }, 8e3);
      if (!addRes.ok) return { status: "unavailable" };
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1100));
      const arr = await qbtJson(
        cfg,
        `/api/v2/torrents/info?hashes=${encodeURIComponent(hash)}`,
        {},
        4e3
      ).catch(() => []);
      const cur = arr?.[0];
      if (!cur) continue;
      if (!String(cur.state || "").toLowerCase().includes("metadl") && Number(cur.size || 0) > 0) {
        const qFiles = await qbtJson(
          cfg,
          `/api/v2/torrents/files?hash=${encodeURIComponent(hash)}`,
          {},
          5e3
        ).catch(() => []);
        if (qFiles?.length) {
          const isTemp = parseTags(cur.tags).includes(SQUASH_INSPECT_TAG);
          return await exportAndBuildMagnetResult(cfg, hash, cur, qFiles, !isTemp);
        }
      }
    }
    return { status: "pending", infoHash: hash };
  } catch {
    return { status: "unavailable" };
  }
}
async function pollSeedboxMagnetInspection(env, magnetUri, cleanupIfPending = false) {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { status: "unavailable" };
  const hash = extractMagnetInfoHashHex(magnetUri);
  if (!hash) return { status: "unavailable" };
  try {
    const arr = await qbtJson(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(hash)}`,
      {},
      4500
    );
    const cur = arr?.[0];
    if (!cur) return { status: "unavailable" };
    const isTemp = parseTags(cur.tags).includes(SQUASH_INSPECT_TAG);
    if (!String(cur.state || "").toLowerCase().includes("metadl") && Number(cur.size || 0) > 0) {
      const qFiles = await qbtJson(
        cfg,
        `/api/v2/torrents/files?hash=${encodeURIComponent(hash)}`,
        {},
        5e3
      );
      if (qFiles?.length) {
        return await exportAndBuildMagnetResult(cfg, hash, cur, qFiles, !isTemp);
      }
    }
    if (cleanupIfPending && isTemp) {
      await deleteSeedboxTorrent(env, hash, true).catch(() => {
      });
      return { status: "unavailable" };
    }
    return { status: "pending", infoHash: hash };
  } catch {
    return { status: "unavailable" };
  }
}
function evaluateSeedboxFilesReadiness(qFiles, wantedIds1Based, wantedRelPaths, existingPartialDefault = true) {
  if (!qFiles.length) return { ready: false, progress: 0, totalBytes: 0, matchedCount: 0 };
  const normPaths = wantedRelPaths && wantedRelPaths.size > 0 ? wantedRelPaths : null;
  const barePaths = normPaths ? new Set(Array.from(normPaths).filter((p) => !p.includes("/"))) : null;
  const entries = qFiles.map((f, i) => {
    const idx0 = typeof f.index === "number" ? f.index : i;
    const fullNorm = normalizeRelPath(f.name);
    const slash = fullNorm.indexOf("/");
    const strippedNorm = slash > 0 ? fullNorm.slice(slash + 1) : fullNorm;
    const baseNorm = fullNorm.split("/").pop() || fullNorm;
    return { f, idx0, fullNorm, strippedNorm, baseNorm };
  });
  let matchedIdxSet = null;
  if (normPaths) {
    const byPath = /* @__PURE__ */ new Set();
    for (const e of entries) {
      if (normPaths.has(e.fullNorm) || normPaths.has(e.strippedNorm) || barePaths && barePaths.size > 0 && barePaths.has(e.baseNorm)) {
        byPath.add(e.idx0);
      }
    }
    if (byPath.size > 0) matchedIdxSet = byPath;
  }
  let matchedCount = 0;
  let totalBytes = 0;
  let doneBytes = 0;
  let allComplete = true;
  for (const e of entries) {
    let isWanted = false;
    if (!wantedIds1Based && !normPaths) {
      isWanted = existingPartialDefault ? e.f.progress >= 0.9999 || e.f.priority > 0 : true;
    } else if (matchedIdxSet) {
      isWanted = matchedIdxSet.has(e.idx0);
    } else if (wantedIds1Based) {
      isWanted = wantedIds1Based.has(e.idx0 + 1);
    }
    if (!isWanted) continue;
    matchedCount += 1;
    const sz = Math.max(1, e.f.size || 0);
    const pr = Math.max(0, Math.min(1, e.f.progress || 0));
    totalBytes += sz;
    doneBytes += sz * pr;
    if (pr < 0.9999) allComplete = false;
  }
  if (matchedCount === 0) return { ready: false, progress: 0, totalBytes: 0, matchedCount: 0 };
  return {
    ready: allComplete,
    progress: totalBytes > 0 ? Math.max(0, Math.min(1, doneBytes / totalBytes)) : allComplete ? 1 : 0,
    totalBytes,
    matchedCount
  };
}
async function getSeedboxTorrentRawFiles(env, hash, timeoutMs = 6e3) {
  const clean = String(hash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return [];
  const cfg = getSeedboxConfig(env);
  if (!cfg) return [];
  try {
    const qFiles = await qbtJson(
      cfg,
      `/api/v2/torrents/files?hash=${encodeURIComponent(clean)}`,
      {},
      timeoutMs
    );
    return (qFiles || []).map((f, i) => ({
      index: typeof f.index === "number" ? f.index : i,
      name: String(f.name || ""),
      size: Number(f.size || 0),
      progress: Math.max(0, Math.min(1, Number(f.progress || 0))),
      priority: Number(f.priority ?? 1)
    }));
  } catch {
    return [];
  }
}
async function setSeedboxTorrentUploadLimit(env, hash, limitBytes) {
  const clean = String(hash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return false;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return false;
  try {
    const res = await qbtFetch(
      cfg,
      "/api/v2/torrents/setUploadLimit",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ hashes: clean, limit: String(Math.max(0, Math.round(limitBytes))) }).toString()
      },
      6e3
    );
    return res.ok;
  } catch {
    return false;
  }
}
async function setSeedboxPrivacy(env, opts) {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { ok: false, error: "Seedbox is not configured" };
  try {
    const payload = JSON.stringify({
      dht: Boolean(opts.dht),
      pex: Boolean(opts.pex),
      lsd: Boolean(opts.lsd)
    });
    const res = await qbtFetch(
      cfg,
      "/api/v2/app/setPreferences",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ json: payload }).toString()
      },
      8e3
    );
    if (!res.ok) {
      const t = await res.text().catch(() => "");
      return { ok: false, error: `qBittorrent rejected preference update (HTTP ${res.status}${t ? `: ${t.slice(0, 100)}` : ""})` };
    }
    const verify = await qbtJson(
      cfg,
      "/api/v2/app/preferences",
      {},
      6e3
    ).catch(() => null);
    return {
      ok: true,
      dht: typeof verify?.dht === "boolean" ? verify.dht : Boolean(opts.dht),
      pex: typeof verify?.pex === "boolean" ? verify.pex : Boolean(opts.pex),
      lsd: typeof verify?.lsd === "boolean" ? verify.lsd : Boolean(opts.lsd)
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not update Seedbox preferences" };
  }
}
function resolvePublicUploadPolicy(settings) {
  const raw = typeof settings.seedboxPublicUploadLimitKbps === "number" ? settings.seedboxPublicUploadLimitKbps : -1;
  if (raw < 0) return { upLimitBytes: 51200, autoUpload: true };
  if (raw === 0) return { upLimitBytes: 0, autoUpload: false };
  return { upLimitBytes: Math.max(5120, Math.round(raw * 1024)), autoUpload: false };
}
function resolvePrivateRatioString(ratioOverride, settings) {
  if (typeof ratioOverride === "number" && Number.isFinite(ratioOverride)) {
    if (ratioOverride < 0) return "-1";
    if (ratioOverride > 0) return String(Math.min(50, Math.round(ratioOverride * 100) / 100));
  }
  return settings.seedboxPrivateMaxRatio > 0 ? String(settings.seedboxPrivateMaxRatio) : "-2";
}
async function applySeedboxTorrentPolicy(cfg, hash, infoRaw, wantedCount, cls, ratioOverride, settings) {
  const isPublic = cls.tier === "public";
  const pubPol = resolvePublicUploadPolicy(settings);
  const ratioLimit = isPublic ? "0" : resolvePrivateRatioString(ratioOverride, settings);
  const seedingTimeLimit = isPublic ? "0" : "-2";
  const shareLimitAction = isPublic ? "Stop" : "Default";
  const upLimit = isPublic ? pubPol.upLimitBytes : 0;
  const wantSeq = isPublic && settings.seedboxPublicSequential !== false && wantedCount > 1;
  const curSeq = Boolean(infoRaw.seq_dl);
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  const tasks = [
    qbtFetch(
      cfg,
      "/api/v2/torrents/setShareLimits",
      {
        method: "POST",
        headers,
        body: new URLSearchParams({
          hashes: hash,
          ratioLimit,
          seedingTimeLimit,
          inactiveSeedingTimeLimit: "-2",
          shareLimitAction
        }).toString()
      },
      6e3
    ).catch(() => {
    }),
    qbtFetch(
      cfg,
      "/api/v2/torrents/setUploadLimit",
      {
        method: "POST",
        headers,
        body: new URLSearchParams({ hashes: hash, limit: String(upLimit) }).toString()
      },
      6e3
    ).catch(() => {
    })
  ];
  if (wantSeq !== curSeq) {
    tasks.push(
      qbtFetch(
        cfg,
        "/api/v2/torrents/toggleSequentialDownload",
        { method: "POST", headers, body: new URLSearchParams({ hashes: hash }).toString() },
        6e3
      ).catch(() => {
      })
    );
  }
  if (isPublic && !cls.isRatioTracked) {
    tasks.push(
      qbtFetch(
        cfg,
        "/api/v2/torrents/addTrackers",
        {
          method: "POST",
          headers,
          body: new URLSearchParams({ hash, urls: PUBLIC_TRACKERS_SEEDBOX.join("\n") }).toString()
        },
        6e3
      ).catch(() => {
      })
    );
  }
  await Promise.all(tasks);
  return {
    publicAutoUpload: isPublic && pubPol.autoUpload,
    initialUpLimitBytes: upLimit
  };
}
async function stageTorrentOnSeedbox(env, params) {
  const cfg = getSeedboxConfig(env);
  if (!cfg) throw new Error("Seedbox is not configured");
  let knownHash = (params.infoHash || "").trim().toLowerCase() || null;
  if (!knownHash && params.sourceUrl.toLowerCase().startsWith("seedbox://")) {
    const m = params.sourceUrl.match(/^seedbox:\/\/([a-f0-9]{32,64})/i);
    if (m) knownHash = m[1].toLowerCase();
  }
  if (!knownHash && params.sourceUrl.toLowerCase().startsWith("magnet:")) {
    knownHash = extractMagnetInfoHashHex(params.sourceUrl);
  }
  let existing = null;
  if (knownHash) {
    const arr = await qbtJson(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(knownHash)}`,
      {},
      6e3
    ).catch(() => []);
    if (arr?.[0]) {
      const tags = parseTags(arr[0].tags);
      if (tags.includes(SQUASH_INSPECT_TAG)) {
        await deleteSeedboxTorrent(env, knownHash, true).catch(() => {
        });
      } else {
        existing = arr[0];
      }
    }
  }
  const resolveWantedIndices = (qFiles2, existingTorrent = false) => {
    const wanted = [];
    const unwanted = [];
    let needsDownload = false;
    const normPaths = params.wantedRelPaths && params.wantedRelPaths.size > 0 ? params.wantedRelPaths : null;
    const barePaths = normPaths ? new Set(Array.from(normPaths).filter((p) => !p.includes("/"))) : null;
    const idSet = params.wantedIds1Based;
    const entries = qFiles2.map((f, i) => {
      const idx0 = typeof f.index === "number" ? f.index : i;
      const rawName = String(f.name || "");
      const fullNorm = normalizeRelPath(rawName);
      const slash = fullNorm.indexOf("/");
      const strippedNorm = slash > 0 ? fullNorm.slice(slash + 1) : fullNorm;
      const baseNorm = fullNorm.split("/").pop() || fullNorm;
      return { f, idx0, fullNorm, strippedNorm, baseNorm };
    });
    let matchedIdxSet = null;
    if (normPaths) {
      const byPath = /* @__PURE__ */ new Set();
      for (const e of entries) {
        if (normPaths.has(e.fullNorm) || normPaths.has(e.strippedNorm) || barePaths && barePaths.size > 0 && barePaths.has(e.baseNorm)) {
          byPath.add(e.idx0);
        }
      }
      if (byPath.size > 0) matchedIdxSet = byPath;
    }
    for (const e of entries) {
      let isWanted = false;
      if (!idSet && !normPaths) {
        isWanted = existingTorrent ? Number(e.f.progress || 0) >= 0.9999 || Number(e.f.priority ?? 1) > 0 : true;
      } else if (matchedIdxSet) {
        isWanted = matchedIdxSet.has(e.idx0);
      } else if (idSet) {
        isWanted = idSet.has(e.idx0 + 1);
      }
      if (isWanted) {
        wanted.push(e.idx0);
        if (Number(e.f.progress || 0) < 0.9999) needsDownload = true;
      } else {
        unwanted.push(e.idx0);
      }
    }
    return { wanted, unwanted, needsDownload };
  };
  if (existing && knownHash) {
    const tags = parseTags(existing.tags);
    const seedboxOwned = tags.includes(SQUASH_AUTO_TAG);
    const cls2 = await detectQbtTorrentClassification(cfg, knownHash, existing, 5e3);
    const qFiles2 = await qbtJson(
      cfg,
      `/api/v2/torrents/files?hash=${encodeURIComponent(knownHash)}`,
      {},
      8e3
    ).catch(() => []);
    let existingReadyNow = Number(existing.progress || 0) >= 0.9999 && !DL_STATES.has(String(existing.state || ""));
    let existingProg = Math.max(0, Math.min(1, Number(existing.progress || 0)));
    const fileSnapshot = qFiles2.map((f, i) => ({
      index: typeof f.index === "number" ? f.index : i,
      name: String(f.name || ""),
      size: Number(f.size || 0),
      progress: Math.max(0, Math.min(1, Number(f.progress || 0))),
      priority: Number(f.priority ?? 1)
    }));
    if (qFiles2.length > 0) {
      const { wanted, needsDownload } = resolveWantedIndices(qFiles2, true);
      existingReadyNow = !needsDownload && wanted.length > 0;
      const evalRes = evaluateSeedboxFilesReadiness(
        fileSnapshot,
        params.wantedIds1Based,
        params.wantedRelPaths || null,
        true
      );
      if (evalRes.matchedCount > 0) {
        existingProg = evalRes.progress;
        existingReadyNow = evalRes.ready;
      }
      const qByIdx = /* @__PURE__ */ new Map();
      for (let i = 0; i < qFiles2.length; i++) {
        const idx0 = typeof qFiles2[i].index === "number" ? qFiles2[i].index : i;
        qByIdx.set(idx0, qFiles2[i]);
      }
      const toUpgrade = [];
      let newUpgradeBytes = 0;
      for (const idx0 of wanted) {
        const entry = qByIdx.get(idx0);
        if (!entry) continue;
        const prog = Math.max(0, Math.min(1, Number(entry.progress || 0)));
        if (prog < 0.9999 && Number(entry.priority ?? 1) === 0) {
          toUpgrade.push(idx0);
          newUpgradeBytes += Math.round(Number(entry.size || 0) * (1 - prog));
        }
      }
      if (newUpgradeBytes > 0) {
        const health2 = await getSeedboxHealth(env, { timeoutMs: 1e4, settings: params.settings, skipVersion: true });
        if (!health2.ok) {
          throw new Error(health2.error || "Seedbox is offline");
        }
        if (typeof health2.effectiveFreeBytes === "number" && newUpgradeBytes > health2.effectiveFreeBytes) {
          const freeGb = (health2.effectiveFreeBytes / GIB).toFixed(1);
          const needGb = (newUpgradeBytes / GIB).toFixed(1);
          throw new Error(
            `Not enough Seedbox free space (${freeGb} GiB safe free < ${needGb} GiB new download). Select already-downloaded files or switch Download to Runner.`
          );
        }
      }
      if (toUpgrade.length > 0) {
        await setQbtFilePrio(cfg, knownHash, toUpgrade, 1);
      }
      if (needsDownload && (PAUSED_STATES.has(String(existing.state || "")) || toUpgrade.length > 0)) {
        await startOrResumeQbt(cfg, knownHash);
      }
    }
    const pubPol2 = resolvePublicUploadPolicy(params.settings);
    return {
      hash: knownHash,
      savePath: String(existing.save_path || ""),
      seedboxOwned,
      alreadyPresent: true,
      isPrivate: cls2.isRatioTracked,
      trackerTier: cls2.tier,
      trackerLabel: cls2.trackerLabel,
      publicAutoUpload: seedboxOwned && cls2.tier === "public" && pubPol2.autoUpload,
      initialUpLimitBytes: seedboxOwned && cls2.tier === "public" ? pubPol2.upLimitBytes : 0,
      readyNow: existingReadyNow,
      initialProgress: existingProg,
      ...fileSnapshot.length > 0 ? { fileSnapshot } : {}
    };
  }
  if (params.sourceUrl.toLowerCase().startsWith("seedbox://")) {
    throw new Error("Selected torrent is no longer present on Seedbox.");
  }
  const health = await getSeedboxHealth(env, { timeoutMs: 1e4, settings: params.settings, skipVersion: true });
  if (!health.ok) {
    throw new Error(health.error || "Seedbox is currently offline");
  }
  if (params.selectedBytes && params.selectedBytes > 0 && typeof health.effectiveFreeBytes === "number" && params.selectedBytes > health.effectiveFreeBytes) {
    const freeGb = (health.effectiveFreeBytes / GIB).toFixed(1);
    const needGb = (params.selectedBytes / GIB).toFixed(1);
    throw new Error(`Not enough Seedbox free space (${freeGb} GiB safe free < ${needGb} GiB selected)`);
  }
  const magCls = params.sourceUrl.toLowerCase().startsWith("magnet:") ? classifyTorrentTrackers(Boolean(params.isPrivateHint), extractMagnetTrackers(params.sourceUrl)) : null;
  const initialTier = params.trackerTierHint || (params.isPrivateHint ? "private" : magCls ? magCls.tier : "public");
  const initialIsPublic = initialTier === "public";
  const pubPol = resolvePublicUploadPolicy(params.settings);
  const ratioLim = initialIsPublic ? "0" : resolvePrivateRatioString(params.ratioLimit, params.settings);
  const initWantMulti = Boolean(
    params.isMultiFileHint || params.wantedIds1Based && params.wantedIds1Based.size > 1 || params.wantedRelPaths && params.wantedRelPaths.size > 1
  );
  const hasTorrentBytes = Boolean(params.torrentB64);
  const rawTorrentBytes = hasTorrentBytes && params.torrentB64 ? fromBase64(params.torrentB64) : null;
  const buildAddForm = () => {
    const fd = new FormData();
    fd.append("tags", SQUASH_AUTO_TAG);
    fd.append("category", SQUASH_CATEGORY);
    fd.append("autoTMM", "false");
    fd.append("contentLayout", "Original");
    fd.append("ratioLimit", ratioLim);
    fd.append("seedingTimeLimit", initialIsPublic ? "0" : "-2");
    fd.append("shareLimitAction", initialIsPublic ? "Stop" : "Default");
    if (initialIsPublic && pubPol.upLimitBytes > 0) {
      fd.append("upLimit", String(pubPol.upLimitBytes));
    }
    if (initialIsPublic && params.settings.seedboxPublicSequential !== false && initWantMulti) {
      fd.append("sequentialDownload", "true");
    }
    if (rawTorrentBytes) {
      const ab = new ArrayBuffer(rawTorrentBytes.byteLength);
      new Uint8Array(ab).set(rawTorrentBytes);
      fd.append("stopped", "true");
      fd.append("paused", "true");
      fd.append("torrents", new Blob([ab], { type: "application/x-bittorrent" }), "target.torrent");
    } else {
      if (params.wantedIds1Based || params.wantedRelPaths && params.wantedRelPaths.size > 0) {
        fd.append("stopCondition", "MetadataReceived");
      }
      let addUrl = params.sourceUrl.trim();
      if (initialIsPublic && !params.isPrivateHint && addUrl.toLowerCase().startsWith("magnet:")) {
        const curTrs = extractMagnetTrackers(addUrl);
        if (curTrs.length < 2) {
          const curSet = new Set(curTrs.map((t) => t.toLowerCase()));
          const extra = PUBLIC_TRACKERS_SEEDBOX.filter((t) => !curSet.has(t.toLowerCase())).map((t) => `&tr=${encodeURIComponent(t)}`).join("");
          addUrl = `${addUrl}${extra}`;
        }
      }
      fd.append("urls", addUrl);
    }
    return fd;
  };
  let addSucceeded = false;
  let lastAddErr = null;
  for (let addTry = 1; addTry <= 2; addTry++) {
    try {
      const addRes = await qbtFetch(
        cfg,
        "/api/v2/torrents/add",
        { method: "POST" },
        18e3,
        { retries: 0, buildBody: buildAddForm }
      );
      const addTxt = (await addRes.text().catch(() => "")).trim();
      if (addRes.ok && !addTxt.toLowerCase().includes("fails")) {
        addSucceeded = true;
        break;
      }
      lastAddErr = new Error(
        `Seedbox rejected torrent (HTTP ${addRes.status}${addTxt ? `: ${addTxt.slice(0, 120)}` : ""})`
      );
      if (!isRetryableStatus(addRes.status)) break;
    } catch (err) {
      lastAddErr = err instanceof Error ? err : new Error("Seedbox add request failed");
      if (!isRetryableError(err)) break;
    }
    if (knownHash) {
      const already = await qbtJson(
        cfg,
        `/api/v2/torrents/info?hashes=${encodeURIComponent(knownHash)}`,
        {},
        5e3
      ).catch(() => []);
      if (already?.[0]) {
        addSucceeded = true;
        break;
      }
    }
    await sleepMs2(600);
  }
  if (!addSucceeded) {
    throw lastAddErr || new Error("Seedbox rejected torrent");
  }
  let addedInfo = null;
  let qFiles = [];
  const waitDeadline = Date.now() + (hasTorrentBytes ? 15e3 : 18e3);
  while (Date.now() < waitDeadline) {
    await new Promise((r) => setTimeout(r, 600));
    const qs = knownHash ? `/api/v2/torrents/info?hashes=${encodeURIComponent(knownHash)}` : `/api/v2/torrents/info?tag=${encodeURIComponent(SQUASH_AUTO_TAG)}&sort=added_on&reverse=true`;
    const arr = await qbtJson(cfg, qs, {}, 6e3).catch(() => []);
    if (arr?.[0]) {
      addedInfo = arr[0];
      knownHash = String(addedInfo.hash || knownHash || "").toLowerCase();
      if (knownHash && addedInfo.state !== "metaDL") {
        qFiles = await qbtJson(
          cfg,
          `/api/v2/torrents/files?hash=${encodeURIComponent(knownHash)}`,
          {},
          6e3
        ).catch(() => []);
        if (qFiles.length > 0) break;
      }
    }
  }
  if (!knownHash || !addedInfo) {
    throw new Error("Torrent was added to Seedbox but hash did not appear in time.");
  }
  let wantedCount = qFiles.length;
  if (qFiles.length > 1 && (params.wantedIds1Based || params.wantedRelPaths && params.wantedRelPaths.size > 0)) {
    const { wanted, unwanted } = resolveWantedIndices(qFiles);
    wantedCount = wanted.length || qFiles.length;
    if (unwanted.length > 0 && wanted.length > 0) {
      await setQbtFilePrio(cfg, knownHash, unwanted, 0);
      await setQbtFilePrio(cfg, knownHash, wanted, 1);
    }
  }
  const fallbackCls = {
    tier: initialTier,
    isRatioTracked: initialTier !== "public",
    trackerLabel: magCls?.trackerLabel ?? null
  };
  const cls = await detectQbtTorrentClassification(cfg, knownHash, addedInfo, 4e3).catch(() => fallbackCls);
  const applied = await applySeedboxTorrentPolicy(
    cfg,
    knownHash,
    addedInfo,
    wantedCount,
    cls,
    params.ratioLimit,
    params.settings
  );
  await startOrResumeQbt(cfg, knownHash);
  const addedProg = Math.max(0, Math.min(1, Number(addedInfo.progress || 0)));
  const addedSnapshot = qFiles.map((f, i) => ({
    index: typeof f.index === "number" ? f.index : i,
    name: String(f.name || ""),
    size: Number(f.size || 0),
    progress: Math.max(0, Math.min(1, Number(f.progress || 0))),
    priority: Number(f.priority ?? 1)
  }));
  return {
    hash: knownHash,
    savePath: String(addedInfo.save_path || ""),
    seedboxOwned: true,
    alreadyPresent: false,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    publicAutoUpload: applied.publicAutoUpload,
    initialUpLimitBytes: applied.initialUpLimitBytes,
    readyNow: addedProg >= 0.9999 && !DL_STATES.has(String(addedInfo.state || "")),
    initialProgress: addedProg,
    ...addedSnapshot.length > 0 ? { fileSnapshot: addedSnapshot } : {}
  };
}
async function maybeAutoCleanupSeedboxHash(env, hash) {
  const clean = String(hash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return false;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return false;
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, batch_id, status, config_json, created_at
       FROM jobs
       WHERE source_type IN ('torrent','magnet') AND INSTR(LOWER(config_json), ?) > 0
       ORDER BY created_at DESC LIMIT 80`
    ).bind(clean).all();
    const matching = (results || []).map((r) => ({ ...r, cfg: safeJsonParse(r.config_json, {}) })).filter((r) => String(r.cfg.seedboxHash || "").toLowerCase() === clean);
    if (!matching.length) return false;
    if (matching.some((r) => !["completed", "failed", "cancelled"].includes(r.status))) {
      return false;
    }
    const latest = matching[0];
    const scope = latest.batch_id ? matching.filter((r) => r.batch_id === latest.batch_id) : [latest];
    if (scope.some((r) => r.status === "failed")) {
      return false;
    }
    const wantsDelete = scope.some((r) => r.status === "completed") && scope.every((r) => r.cfg.seedboxOwned === true && r.cfg.seedboxCleanup === "delete_after");
    if (!wantsDelete) return false;
    const infoArr = await qbtJson(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`,
      {},
      5e3
    ).catch(() => []);
    const live = infoArr?.[0];
    if (!live || !parseTags(live.tags).includes(SQUASH_AUTO_TAG)) {
      return false;
    }
    const del = await deleteSeedboxTorrent(env, clean, true);
    return del.ok;
  } catch {
    return false;
  }
}
async function maybeCleanupCancelledSeedboxHash(env, hash, cancelledJobId) {
  const clean = String(hash || "").trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return false;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return false;
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, status, config_json
       FROM jobs
       WHERE id != ? AND source_type IN ('torrent','magnet') AND INSTR(LOWER(config_json), ?) > 0
       ORDER BY created_at DESC LIMIT 80`
    ).bind(cancelledJobId, clean).all();
    const others = (results || []).map((r) => ({ ...r, cfg: safeJsonParse(r.config_json, {}) })).filter((r) => String(r.cfg.seedboxHash || "").toLowerCase() === clean);
    if (others.some((r) => !["completed", "failed", "cancelled"].includes(r.status))) {
      return false;
    }
    if (others.some((r) => r.cfg.seedboxCleanup === "keep_seeding" || r.cfg.seedboxOwned === false)) {
      return false;
    }
    const infoArr = await qbtJson(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`,
      {},
      6e3
    ).catch(() => []);
    const live = infoArr?.[0];
    if (!live || !parseTags(live.tags).includes(SQUASH_AUTO_TAG)) {
      return false;
    }
    const del = await deleteSeedboxTorrent(env, clean, true);
    return del.ok;
  } catch {
    return false;
  }
}

// functions/_lib/jobs.ts
async function saveDispatchedRunInfo(env, jobIds, dispatched) {
  if (!dispatched?.runId || !jobIds.length) return;
  for (let i = 0; i < jobIds.length; i += 40) {
    const slice = jobIds.slice(i, i + 40);
    const ph = slice.map(() => "?").join(",");
    await env.DB.prepare(
      `UPDATE jobs SET gh_run_id = COALESCE(gh_run_id, ?), gh_run_url = COALESCE(gh_run_url, ?) WHERE id IN (${ph})`
    ).bind(dispatched.runId, dispatched.htmlUrl ?? null, ...slice).run().catch(() => {
    });
  }
}
async function cancelJobCleanly(env, jobId, source = "web", allowPrivate = true) {
  const row = await env.DB.prepare(
    "SELECT id, title, batch_id, gh_run_id, gh_run_url, status, config_json, created_at, visibility FROM jobs WHERE id = ?"
  ).bind(jobId).first();
  if (!row || !allowPrivate && row.visibility === "private") {
    return {
      found: false,
      ghCancelled: false,
      cooperativeOnly: false,
      otherActiveSiblings: 0,
      seedboxCleaned: false,
      runId: null
    };
  }
  if (["completed", "failed", "cancelled"].includes(row.status)) {
    return {
      found: true,
      alreadyDone: true,
      status: row.status,
      title: row.title,
      ghCancelled: false,
      cooperativeOnly: false,
      otherActiveSiblings: 0,
      seedboxCleaned: false,
      runId: row.gh_run_id
    };
  }
  const parsedCfg = safeJsonParse(row.config_json, {});
  const drObj = parsedCfg.deferredRetry;
  const isDeferredSeedbox = (parsedCfg.seedboxDeferred === true || drObj?.active === true) && !row.gh_run_id;
  let runId = row.gh_run_id;
  let runUrl = row.gh_run_url;
  if (!runId && !isDeferredSeedbox && row.batch_id) {
    const sib = await env.DB.prepare(
      "SELECT gh_run_id, gh_run_url FROM jobs WHERE batch_id = ? AND gh_run_id IS NOT NULL LIMIT 1"
    ).bind(row.batch_id).first();
    if (sib?.gh_run_id) {
      runId = sib.gh_run_id;
      runUrl = runUrl || sib.gh_run_url;
    }
  }
  if (!runId && !isDeferredSeedbox) {
    const claimedRes = await env.DB.prepare(
      "SELECT DISTINCT gh_run_id FROM jobs WHERE gh_run_id IS NOT NULL ORDER BY created_at DESC LIMIT 40"
    ).all();
    const claimed = new Set((claimedRes.results || []).map((r) => Number(r.gh_run_id)));
    const found = await findWorkflowRunForOrphanJob(env, row.id, row.created_at, claimed).catch(() => null);
    if (found?.id) {
      runId = found.id;
      runUrl = runUrl || found.html_url || null;
    }
  }
  let otherActiveSiblings = 0;
  if (runId && row.batch_id) {
    const sibRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM jobs
       WHERE (gh_run_id = ? OR batch_id = ?) AND id != ? AND status NOT IN ('completed','failed','cancelled')`
    ).bind(runId, row.batch_id, row.id).first();
    otherActiveSiblings = Number(sibRow?.n || 0);
  } else if (runId) {
    const sibRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM jobs
       WHERE gh_run_id = ? AND id != ? AND status NOT IN ('completed','failed','cancelled')`
    ).bind(runId, row.id).first();
    otherActiveSiblings = Number(sibRow?.n || 0);
  } else if (row.batch_id) {
    const sibRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM jobs
       WHERE batch_id = ? AND id != ? AND status NOT IN ('completed','failed','cancelled')`
    ).bind(row.batch_id, row.id).first();
    otherActiveSiblings = Number(sibRow?.n || 0);
  }
  let ghCancelled = false;
  if (runId && otherActiveSiblings === 0) {
    ghCancelled = await cancelWorkflowRun(env, runId).catch(() => false);
  }
  const ts = nowIso();
  await env.DB.prepare(
    `UPDATE jobs
     SET status = 'cancelled', stage_label = 'Cancelled', speed_text = NULL, eta_sec = NULL,
         error_message = 'Cancelled by user',
         gh_run_id = COALESCE(gh_run_id, ?),
         gh_run_url = COALESCE(gh_run_url, ?),
         updated_at = ?, completed_at = ?
     WHERE id = ?`
  ).bind(runId, runUrl, ts, ts, row.id).run();
  await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(row.id).run();
  let seedboxCleaned = false;
  const cfg = safeJsonParse(row.config_json, {});
  const sbHash = typeof cfg.seedboxHash === "string" ? cfg.seedboxHash.trim().toLowerCase() : "";
  if (sbHash && cfg.torrentEngine === "seedbox" && cfg.seedboxOwned === true && cfg.seedboxCleanup === "delete_after") {
    seedboxCleaned = await maybeCleanupCancelledSeedboxHash(env, sbHash, row.id);
  }
  await logActivity(env, {
    level: "info",
    category: source === "telegram" ? "telegram" : "job",
    action: "job.cancel",
    message: `Cancelled "${row.title.slice(0, 80)}"${ghCancelled ? " (stopped GitHub run)" : otherActiveSiblings > 0 ? ` (${otherActiveSiblings} sibling job(s) kept running)` : ""}${seedboxCleaned ? " \xB7 removed Seedbox download" : ""}`,
    entityId: row.id,
    visibility: row.visibility === "private" ? "private" : "shared",
    details: {
      source,
      runId,
      ghCancelled,
      otherActiveSiblings,
      seedboxCleaned
    }
  });
  return {
    found: true,
    title: row.title,
    ghCancelled,
    cooperativeOnly: otherActiveSiblings > 0,
    otherActiveSiblings,
    seedboxCleaned,
    runId
  };
}

// functions/_lib/embed.ts
var BROWSER_UA2 = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
var PAGE_HEADERS = {
  "User-Agent": BROWSER_UA2,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9"
};
var EMBED_PAGE_HOST_RE = /(^|\.)(?:pornkino|speedporn)\.[a-z]{2,}$/i;
var MIXDROP_HOST_RE = /(^|\.)(?:mixdrop|mxdrop|mdy48tn97|mdfx9dc8n|md3b0j6hj)\.[a-z]{2,}$/i;
var VOE_HOST_RE = /(^|\.)voe\.[a-z]{2,}$/i;
var LULU_HOST_RE = /(^|\.)(?:lulustream|luluvdo|luluvid|lplaygo|lulu)\.[a-z]{2,}$/i;
function isEmbedSourceHost(host) {
  const h = (host || "").trim().toLowerCase();
  return EMBED_PAGE_HOST_RE.test(h) || MIXDROP_HOST_RE.test(h) || VOE_HOST_RE.test(h) || LULU_HOST_RE.test(h);
}
function classifyEmbedHost(url, hint = "") {
  const lowHint = hint.toLowerCase();
  if (lowHint.includes("dood") || lowHint.includes("playmogo")) return null;
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (MIXDROP_HOST_RE.test(host) || lowHint.includes("mixdrop")) return "mixdrop";
  if (VOE_HOST_RE.test(host) || lowHint === "voe") return "voe";
  if (LULU_HOST_RE.test(host) || lowHint.includes("lulu")) return "lulustream";
  return null;
}
function decodeHtml(s) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
function cleanEmbedTitle(raw) {
  if (!raw) return "";
  let s = decodeHtml(raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  s = s.replace(/^(?:Screening|Watch)\s*[:\-]?\s+/i, "");
  s = s.replace(/\s+(?:Porn\s+Movie|Full\s+Movie|Movie|Video)?\s*Online\s+Free\s*$/i, "");
  s = s.replace(/\s*[-|–]\s*(?:PornKino|SpeedPorn)\s*$/i, "");
  return s.trim().slice(0, 160);
}
async function fetchTimed3(url, init = {}, timeoutMs = 6e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}
function unpackDeanEdwards(p, a, c, k) {
  const chars = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const baseN = (num, base) => {
    if (num === 0) return "0";
    let n = num;
    let out = "";
    while (n > 0) {
      out = chars[n % base] + out;
      n = Math.floor(n / base);
    }
    return out;
  };
  const dict = /* @__PURE__ */ new Map();
  for (let i = c - 1; i >= 0; i--) {
    const key = baseN(i, a);
    dict.set(key, k[i] || key);
  }
  return p.replace(/\b\w+\b/g, (tok) => dict.get(tok) ?? tok);
}
async function quickProbeMixDropSize(embedUrl, pageReferer) {
  try {
    const r = await fetchTimed3(embedUrl, { headers: { "User-Agent": BROWSER_UA2, Referer: pageReferer } }, 5e3);
    if (!r.ok) return null;
    const html = await r.text();
    const pat = /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/g;
    let m;
    let mp4Url = "";
    while ((m = pat.exec(html)) !== null) {
      const p = m[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\");
      const unpacked = unpackDeanEdwards(p, Number(m[2]), Number(m[3]), m[4].split("|"));
      const wm = unpacked.match(/wurl\s*=\s*"([^"]+)"/) || unpacked.match(/https?:\/\/[^\s"'<>\\]+\.mp4[^\s"'<>\\]*/);
      if (wm) {
        let u = wm[1] || wm[0];
        if (u.startsWith("//")) u = "https:" + u;
        if (u.startsWith("http")) {
          mp4Url = u;
          break;
        }
      }
    }
    if (!mp4Url) return null;
    const pr = await fetchTimed3(
      mp4Url,
      {
        method: "GET",
        headers: { "User-Agent": BROWSER_UA2, Referer: r.url || embedUrl, Range: "bytes=0-0" }
      },
      4500
    );
    const cr = pr.headers.get("Content-Range") || "";
    const mt = cr.match(/\/(\d+)$/);
    try {
      await pr.body?.cancel();
    } catch {
    }
    if (mt) return Number(mt[1]);
    const cl = pr.headers.get("Content-Length");
    if (cl && /^\d+$/.test(cl) && Number(cl) > 1e3) return Number(cl);
  } catch {
  }
  return null;
}
function extractEmbedMirrorsFromHtml(pageHtml) {
  const h1 = pageHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ttl = pageHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = cleanEmbedTitle(h1 ? h1[1] : ttl ? ttl[1] : "");
  const mirrors = [];
  const seen = /* @__PURE__ */ new Set();
  const add = (url, label = "", hint = "") => {
    const clean = url.trim();
    if (!/^https?:\/\//i.test(clean) || seen.has(clean)) return;
    const kind = classifyEmbedHost(clean, hint || label);
    if (!kind) return;
    seen.add(clean);
    mirrors.push({ kind, label: label || kind, url: clean });
  };
  const dsRe = /data-servers="([^"]+)"/gi;
  let m;
  while ((m = dsRe.exec(pageHtml)) !== null) {
    try {
      const arr = JSON.parse(decodeHtml(m[1]));
      if (Array.isArray(arr)) {
        for (const it of arr) {
          if (it && typeof it === "object" && typeof it.u === "string") {
            add(it.u, String(it.l || ""), String(it.x || ""));
          }
        }
      }
    } catch {
    }
  }
  const ifRe = /<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi;
  while ((m = ifRe.exec(pageHtml)) !== null) {
    add(m[1]);
  }
  return { title, mirrors };
}
async function callEdgeWorkerProbe(env, url, mode = "embed", headers) {
  const base = (env?.EDGE_WORKER_URL || "").trim().replace(/\/$/, "");
  const secret = (env?.WEBHOOK_SECRET || "").trim();
  if (!base || !secret) return null;
  try {
    const path = "/probe";
    const bodyStr = JSON.stringify({ url, mode, ...headers ? { headers } : {} });
    const ts = String(Math.floor(Date.now() / 1e3));
    const sig = await hmacSha256Hex(secret, `${ts}.POST.${path}.${bodyStr}`);
    const r = await fetchTimed3(
      `${base}${path}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Squash-Timestamp": ts,
          "X-Squash-Signature": sig
        },
        body: bodyStr
      },
      7500
    );
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}
async function resolveEmbedPreflight(rawUrl, env, prefetchedHtml) {
  const trimmed = rawUrl.trim();
  const standalone = classifyEmbedHost(trimmed);
  if (standalone) {
    const sizeBytes2 = standalone === "mixdrop" ? await quickProbeMixDropSize(trimmed, trimmed) : null;
    return {
      ok: true,
      httpStatus: 200,
      mirrors: [
        {
          kind: standalone,
          label: standalone === "mixdrop" ? "MixDrop" : standalone === "voe" ? "VOE" : "LuluStream",
          url: trimmed
        }
      ],
      sizeBytes: sizeBytes2
    };
  }
  let title = "";
  let mirrors = [];
  let lastStatus;
  let notFound = false;
  if (prefetchedHtml) {
    const extracted = extractEmbedMirrorsFromHtml(prefetchedHtml);
    title = extracted.title;
    mirrors = extracted.mirrors;
  } else {
    let host = "";
    try {
      host = new URL(trimmed).hostname.toLowerCase();
    } catch {
    }
    const preferEdgeWorker = Boolean(env?.EDGE_WORKER_URL && EMBED_PAGE_HOST_RE.test(host));
    let resolvedViaEdge = false;
    if (preferEdgeWorker) {
      const cfRes = await callEdgeWorkerProbe(env, trimmed, "embed");
      if (cfRes) {
        lastStatus = cfRes.status ?? lastStatus;
        if (cfRes.status === 404 || cfRes.status === 410) {
          notFound = true;
          resolvedViaEdge = true;
        } else if (cfRes.ok && Array.isArray(cfRes.mirrors)) {
          title = (cfRes.title || "").trim();
          mirrors = cfRes.mirrors;
          resolvedViaEdge = true;
        }
      }
    }
    if (!resolvedViaEdge && !notFound) {
      let directOk = false;
      try {
        const r = await fetchTimed3(trimmed, { headers: PAGE_HEADERS }, 5500);
        lastStatus = r.status;
        if (r.status === 404 || r.status === 410) {
          notFound = true;
        } else if (r.ok) {
          const extracted = extractEmbedMirrorsFromHtml(await r.text());
          title = extracted.title;
          mirrors = extracted.mirrors;
          directOk = true;
        }
      } catch {
      }
      if (!directOk && !notFound && !preferEdgeWorker && env?.EDGE_WORKER_URL) {
        const cfRes = await callEdgeWorkerProbe(env, trimmed, "embed");
        if (cfRes) {
          lastStatus = cfRes.status ?? lastStatus;
          if (cfRes.status === 404 || cfRes.status === 410) {
            notFound = true;
          } else if (cfRes.ok && Array.isArray(cfRes.mirrors)) {
            title = (cfRes.title || "").trim();
            mirrors = cfRes.mirrors;
          }
        }
      }
    }
  }
  if (notFound) {
    return { ok: false, notFound: true, httpStatus: lastStatus || 404, mirrors: [], error: `Page not found (HTTP ${lastStatus || 404})` };
  }
  if (mirrors.length === 0) {
    return {
      ok: false,
      httpStatus: lastStatus,
      title: title || void 0,
      mirrors: [],
      error: lastStatus && lastStatus !== 200 ? `Edge probe got HTTP ${lastStatus} \u2014 ready to dispatch (runner will try extracting best mirror directly).` : "No supported captcha-free mirrors (MixDrop / VOE / LuluStream) found on page."
    };
  }
  const firstMixDrop = mirrors.find((x) => x.kind === "mixdrop");
  const sizeBytes = firstMixDrop ? await quickProbeMixDropSize(firstMixDrop.url, trimmed) : null;
  return {
    ok: true,
    httpStatus: 200,
    title: title || void 0,
    mirrors,
    sizeBytes
  };
}

// functions/_lib/preflight.ts
var GIB2 = 1024 ** 3;
var DEFAULT_FREE_BYTES = 14 * GIB2;
var MAX_RUNNER_INPUT_BYTES = 58 * GIB2;
var DEFAULT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";
var YTDLP_HOSTS = [
  "youtube.com",
  "youtu.be",
  "vimeo.com",
  "dailymotion.com",
  "twitch.tv",
  "twitter.com",
  "x.com",
  "reddit.com",
  "v.redd.it",
  "tiktok.com",
  "instagram.com",
  "facebook.com",
  "fb.watch",
  "bilibili.com",
  "nicovideo.jp",
  "soundcloud.com",
  "bandcamp.com",
  "rumble.com",
  "odysee.com",
  "kick.com",
  "streamable.com",
  "patreon.com",
  "loom.com",
  "vk.com",
  "ok.ru"
];
function getExt3(pathStr) {
  const clean = pathStr.split("?")[0].split("#")[0];
  const base = clean.split("/").pop() || "";
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}
function classifySourceUrl(rawUrl, override = "auto") {
  if (override && override !== "auto") return override;
  const trimmed = rawUrl.trim();
  const low = trimmed.toLowerCase();
  if (low.startsWith("magnet:")) return "magnet";
  if (low.startsWith("telegram://")) return "telegram";
  if (low.startsWith("torrent://") || low.startsWith("seedbox://")) return "torrent";
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return "direct";
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname.toLowerCase();
  if (path.endsWith(".torrent")) return "torrent";
  if (path.endsWith(".m3u8") || path.endsWith(".mpd")) return "hls";
  if (host.includes("pixeldrain.com") || host.includes("pixeldrain.net")) return "pixeldrain";
  if ((host === "gofile.io" || host === "www.gofile.io") && path.startsWith("/d/")) return "gofile";
  if ((host === "gofile.io" || host.endsWith(".gofile.io")) && path.startsWith("/download/")) return "direct";
  if (host.includes("drive.google.com") || host.includes("drive.usercontent.google.com")) return "gdrive";
  if (host.includes("dropbox.com") || host.includes("dropboxusercontent.com")) return "dropbox";
  if (host.includes("mediafire.com")) return "mediafire";
  if (host === "mega.nz" || host.endsWith(".mega.nz") || host === "mega.co.nz") return "mega";
  if (BUNKR_HOST_RE.test(host)) return "bunkr";
  if (isEmbedSourceHost(host)) return "embed";
  if (path.endsWith(".tar.gz") || path.endsWith(".tar.xz") || path.endsWith(".tar.bz2") || ARCHIVE_EXTENSIONS.has(getExt3(path))) {
    return "archive";
  }
  if (VIDEO_EXTENSIONS.has(getExt3(path))) return "direct";
  if (YTDLP_HOSTS.some((d) => host.includes(d))) return "ytdlp";
  return "direct";
}
function extractMagnetName(uri) {
  const m = uri.match(/[?&]dn=([^&]+)/i);
  if (!m) return void 0;
  try {
    return decodeURIComponent(m[1].replace(/\+/g, " "));
  } catch {
    return m[1];
  }
}
function filenameFromUrl(url) {
  if (url.toLowerCase().startsWith("magnet:")) {
    return extractMagnetName(url) || "Magnet Torrent";
  }
  if (url.toLowerCase().startsWith("telegram://")) {
    try {
      const u = new URL(url);
      const nm = u.searchParams.get("name");
      if (nm) return decodeURIComponent(nm).slice(0, 140);
      const seg = u.pathname.split("/").filter(Boolean).pop();
      return seg ? `telegram_${seg}.mp4` : "Telegram Video";
    } catch {
      return "Telegram Video";
    }
  }
  if (url.toLowerCase().startsWith("torrent://") || url.toLowerCase().startsWith("seedbox://")) {
    const rest = url.slice(url.indexOf("://") + 3);
    const seg = rest.split("/").filter(Boolean).pop() || rest;
    try {
      return decodeURIComponent(seg).slice(0, 140) || "Torrent";
    } catch {
      return seg.slice(0, 140) || "Torrent";
    }
  }
  try {
    const u = new URL(url);
    const seg = u.pathname.split("/").filter(Boolean).pop();
    if (seg) return decodeURIComponent(seg).slice(0, 140);
    return u.hostname;
  } catch {
    return "Video";
  }
}
function parseContentDisposition(cd) {
  if (!cd) return void 0;
  const utf = cd.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf) {
    try {
      return decodeURIComponent(utf[1].trim());
    } catch {
      return utf[1].trim();
    }
  }
  const std = cd.match(/filename="?([^";]+)"?/i);
  return std ? std[1].trim() : void 0;
}
async function fetchWithTimeout(url, init, timeoutMs = 6500) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(timer);
  }
}
function diskFlags(sizeBytes, isArchive = false) {
  if (!sizeBytes || sizeBytes <= 0) {
    return { needsDiskCleanup: void 0, exceedsRunnerDisk: false };
  }
  const req = isArchive ? sizeBytes * 2.4 + 2.5 * GIB2 : sizeBytes + Math.min(sizeBytes, 2.5 * GIB2) + 2.5 * GIB2;
  return {
    needsDiskCleanup: req > DEFAULT_FREE_BYTES,
    exceedsRunnerDisk: sizeBytes > MAX_RUNNER_INPUT_BYTES
  };
}
async function findDuplicate(env, normalizedUrl, allowPrivate = true) {
  const hash = await sha256Hex(normalizedUrl);
  const visAnd = allowPrivate ? "" : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const row = await env.DB.prepare(
    `SELECT j.id, j.title, j.completed_at, j.preset_name, j.album_url,
            (SELECT f.url FROM job_files f WHERE f.job_id = j.id ORDER BY f.part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.source_url_hash = ? AND j.status = 'completed' ${visAnd}
     ORDER BY j.completed_at DESC LIMIT 1`
  ).bind(hash).first();
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    completedAt: row.completed_at,
    presetName: row.preset_name,
    firstUrl: row.first_url || void 0,
    albumUrl: row.album_url
  };
}
function parseHlsManifest(text) {
  const variants = [];
  const lines = text.split(/\r?\n/);
  let durSum = 0;
  let hasInf = false;
  for (const line of lines) {
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      const bw = line.match(/BANDWIDTH=(\d+)/i);
      const res = line.match(/RESOLUTION=(\d+x\d+)/i);
      variants.push({
        resolution: res ? res[1] : "adaptive",
        bandwidthKbps: bw ? Math.round(Number(bw[1]) / 1e3) : 0
      });
    } else if (line.startsWith("#EXTINF:")) {
      const m = line.match(/#EXTINF:([0-9.]+)/);
      if (m) {
        durSum += Number(m[1]);
        hasInf = true;
      }
    }
  }
  variants.sort((a, b) => b.bandwidthKbps - a.bandwidthKbps);
  return { variants, durationSec: hasInf && durSum > 0 ? Math.round(durSum) : null };
}
async function runPreflightForUrl(env, rawUrl, opts = {}) {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { url: rawUrl, normalizedUrl: "", sourceType: "direct", status: "error", message: "Empty URL" };
  }
  const sourceType = classifySourceUrl(trimmed, opts.sourceOverride || "auto");
  const duplicateJob = await findDuplicate(env, trimmed, opts.allowPrivate !== false);
  if (sourceType === "magnet") {
    const valid = /^magnet:\?.*xt=urn:btih:[a-zA-Z0-9]{32,40}/i.test(trimmed) || /^magnet:\?.*xt=urn:btmh:/i.test(trimmed);
    const dn = extractMagnetName(trimmed) || "Magnet Torrent";
    if (!valid) {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "magnet",
        status: "error",
        message: "Invalid magnet URI (missing btih info-hash)",
        duplicateJob
      };
    }
    const magCls = classifyTorrentTrackers(false, extractMagnetTrackers(trimmed));
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType: "magnet",
      status: "unverified",
      filename: dn,
      isPrivate: magCls.isRatioTracked,
      trackerTier: magCls.tier,
      trackerLabel: magCls.trackerLabel,
      needsRemoteInspect: true,
      message: "Valid magnet \u2014 use Remote Inspect to pick files (0 idle min) or dispatch full torrent.",
      duplicateJob
    };
  }
  if (!isAllowedHttpUrl(trimmed)) {
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType,
      status: "error",
      message: "Invalid or blocked URL (only public http/https or magnet allowed)"
    };
  }
  const reqHeaders = {
    "User-Agent": opts.userAgent?.trim() || DEFAULT_UA
  };
  if (opts.referer?.trim()) reqHeaders.Referer = opts.referer.trim();
  if (opts.cookie?.trim() && !opts.cookie.includes("	")) {
    reqHeaders.Cookie = opts.cookie.trim().replace(/\r?\n/g, "; ");
  }
  const gofileTokenPool = Array.from(
    new Set(
      [(env.GOFILE_TOKEN || "").trim(), ...(opts.gofileTokens || []).map((t) => String(t || "").trim())].filter(
        (t) => t.length >= 8
      )
    )
  );
  const gofileToken = gofileTokenPool[0] || "";
  let isGofileDirect = false;
  try {
    const pu = new URL(trimmed);
    const ph = pu.hostname.toLowerCase();
    isGofileDirect = (ph === "gofile.io" || ph.endsWith(".gofile.io")) && pu.pathname.toLowerCase().startsWith("/download/");
    if (isGofileDirect) {
      if (gofileToken) {
        const curCookie = reqHeaders.Cookie || "";
        if (!/(^|;\s*)accountToken=/i.test(curCookie)) {
          reqHeaders.Cookie = curCookie ? `${curCookie}; accountToken=${gofileToken}` : `accountToken=${gofileToken}`;
        }
      }
      if (!reqHeaders.Referer) reqHeaders.Referer = "https://gofile.io/";
    }
  } catch {
  }
  try {
    if (sourceType === "torrent") {
      const res = await fetchWithTimeout(trimmed, { headers: reqHeaders }, 7e3);
      if (!res.ok) {
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType: "torrent",
          status: res.status === 404 || res.status === 410 ? "error" : "unverified",
          httpStatus: res.status,
          message: `Could not fetch .torrent (HTTP ${res.status})`,
          duplicateJob
        };
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength > 2e6) {
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType: "torrent",
          status: "unverified",
          message: ".torrent file too large for instant preview; runner will handle it.",
          duplicateJob
        };
      }
      const parsed = parseTorrentBytes(buf);
      const infoHash = await computeTorrentInfoHash(parsed).catch(() => null);
      const inspId = randomId("insp");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
         VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`
      ).bind(inspId, trimmed, parsed.name, JSON.stringify(parsed.files), toBase64(buf), parsed.totalSizeBytes, ts, ts).run();
      const df2 = diskFlags(parsed.totalSizeBytes, false);
      const videoCount = parsed.files.filter((f) => f.isVideo).length;
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "torrent",
        status: df2.exceedsRunnerDisk ? "error" : "ready",
        httpStatus: 200,
        filename: parsed.name,
        sizeBytes: parsed.totalSizeBytes,
        files: parsed.files,
        infoHash,
        isPrivate: parsed.isRatioTracked,
        trackerTier: parsed.trackerTier,
        trackerLabel: parsed.trackerLabel,
        inspectionId: inspId,
        ...df2,
        message: df2.exceedsRunnerDisk ? `Torrent total exceeds ~58 GB runner max \u2014 select fewer files below!` : `Parsed ${parsed.files.length} file(s) (${videoCount} video) instantly \xB7 0 Actions min used.`,
        duplicateJob
      };
    }
    if (sourceType === "pixeldrain") {
      const mFile = trimmed.match(/pixeldrain\.(?:com|net)\/u\/([A-Za-z0-9_-]+)/);
      const mList = trimmed.match(/pixeldrain\.(?:com|net)\/l\/([A-Za-z0-9_-]+)/);
      if (mFile) {
        const r = await fetchWithTimeout(`https://pixeldrain.com/api/file/${mFile[1]}/info`, { headers: { Accept: "application/json" } });
        if (r.status === 404) {
          return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: 404, message: "Pixeldrain file not found (404)", duplicateJob };
        }
        if (r.ok) {
          const info = await r.json();
          const size = Number(info.size || 0) || null;
          const isArc2 = ARCHIVE_EXTENSIONS.has(getExt3(info.name || ""));
          const df2 = diskFlags(size, isArc2);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: df2.exceedsRunnerDisk ? "error" : "ready",
            httpStatus: 200,
            filename: info.name,
            contentType: info.mime_type,
            sizeBytes: size,
            acceptRanges: true,
            ...df2,
            message: df2.exceedsRunnerDisk ? "Exceeds ~58 GB runner disk cap" : "Verified via Pixeldrain API",
            duplicateJob
          };
        }
      } else if (mList) {
        const r = await fetchWithTimeout(`https://pixeldrain.com/api/list/${mList[1]}`, { headers: { Accept: "application/json" } });
        if (r.ok) {
          const data = await r.json();
          const files = (data.files || []).map((f, i) => {
            const ext = getExt3(f.name);
            return {
              id: String(i + 1),
              name: f.name,
              path: f.name,
              sizeBytes: f.size,
              isVideo: VIDEO_EXTENSIONS.has(ext),
              ext,
              directUrl: `https://pixeldrain.com/u/${f.id}`
            };
          });
          const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
          const df2 = diskFlags(total, false);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "ready",
            httpStatus: 200,
            filename: data.title || "Pixeldrain Album",
            sizeBytes: total,
            files,
            ...df2,
            message: `Album with ${files.length} file(s) verified instantly`,
            duplicateJob
          };
        }
      }
    }
    if (sourceType === "gofile") {
      const m = trimmed.match(/gofile\.io\/d\/([A-Za-z0-9_-]+)/);
      if (m) {
        if (gofileTokenPool.length === 0) {
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "error",
            httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: "Gofile /d/ folder API requires a Premium token. Paste direct *.gofile.io/download/... link(s) instead.",
            duplicateJob
          };
        }
        let lastStatus = 401;
        let lastApiStatus = "error-notPremium";
        for (const tok of gofileTokenPool) {
          const cRes = await fetchWithTimeout(`https://api.gofile.io/contents/${m[1]}`, {
            headers: { Authorization: `Bearer ${tok}`, "User-Agent": DEFAULT_UA }
          });
          lastStatus = cRes.status;
          const cj = await cRes.json().catch(() => ({}));
          lastApiStatus = cj.status || `HTTP ${cRes.status}`;
          if (cj.status === "error-notFound" || cRes.status === 404) {
            return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: 404, message: "Gofile folder not found or expired", duplicateJob };
          }
          if (cRes.ok && cj.status === "ok" && cj.data) {
            const entries = Object.values(cj.data.children || {}).filter((c) => c.type === "file");
            const files = entries.map((c, i) => {
              const name = c.name || `file_${i + 1}`;
              const ext = getExt3(name);
              return { id: String(i + 1), name, path: name, sizeBytes: Number(c.size || 0), isVideo: VIDEO_EXTENSIONS.has(ext), ext };
            });
            const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
            const df2 = diskFlags(total, false);
            return {
              url: rawUrl,
              normalizedUrl: trimmed,
              sourceType,
              status: files.length ? "ready" : "error",
              httpStatus: 200,
              filename: cj.data.name || `Gofile ${m[1]}`,
              sizeBytes: total,
              files,
              ...df2,
              message: files.length ? `Gofile verified: ${files.length} file(s)` : "Gofile folder is empty",
              duplicateJob
            };
          }
        }
        if (lastApiStatus === "error-notPremium" || lastStatus === 401) {
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "error",
            httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: "Gofile /d/ folder listing requires a Premium plan (error-notPremium). Paste direct *.gofile.io/download/... file link(s) \u2014 saved Gofile tokens apply automatically.",
            duplicateJob
          };
        }
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType,
          status: "unverified",
          httpStatus: lastStatus,
          filename: filenameFromUrl(trimmed),
          message: `Gofile API returned ${lastApiStatus}.`,
          duplicateJob
        };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: "error",
        filename: filenameFromUrl(trimmed),
        message: "Invalid Gofile folder URL (expected gofile.io/d/<code>).",
        duplicateJob
      };
    }
    if (isGofileDirect) {
      const manualCookie = opts.cookie?.trim() && !opts.cookie.includes("	") ? opts.cookie.trim() : "";
      const hasManualAcct = /(^|;\s*)accountToken=/i.test(manualCookie);
      const candidates = hasManualAcct ? [""] : gofileTokenPool.length > 0 ? gofileTokenPool : [""];
      let lastHttp = 0;
      for (const tok of candidates) {
        const hdrs = {
          ...reqHeaders,
          Referer: reqHeaders.Referer || "https://gofile.io/",
          Range: "bytes=0-0"
        };
        if (tok) {
          const baseC = manualCookie.replace(/(^|;\s*)accountToken=[^;]*/gi, "").replace(/^;\s*|;\s*$/g, "");
          hdrs.Cookie = baseC ? `${baseC}; accountToken=${tok}` : `accountToken=${tok}`;
        }
        const r = await fetchWithTimeout(trimmed, { method: "GET", headers: hdrs }, 6500).catch(() => null);
        if (!r) continue;
        lastHttp = r.status;
        const ct = (r.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
        const cr = r.headers.get("Content-Range") || "";
        const cl = r.headers.get("Content-Length");
        const disp = r.headers.get("Content-Disposition");
        const finalU = r.url || trimmed;
        try {
          await r.body?.cancel();
        } catch {
        }
        if ((r.status === 200 || r.status === 206) && !ct.includes("text/html")) {
          const cm = cr.match(/\/(\d+)$/);
          const sizeBytes2 = cm ? Number(cm[1]) : cl && /^\d+$/.test(cl) ? Number(cl) : null;
          const fname2 = parseContentDisposition(disp) || filenameFromUrl(finalU) || filenameFromUrl(trimmed);
          const isArc2 = ARCHIVE_EXTENSIONS.has(getExt3(fname2));
          const df2 = diskFlags(sizeBytes2, isArc2);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: isArc2 ? "archive" : "direct",
            status: df2.exceedsRunnerDisk ? "error" : "ready",
            httpStatus: r.status,
            filename: fname2,
            contentType: ct,
            sizeBytes: sizeBytes2,
            acceptRanges: r.status === 206 || (r.headers.get("Accept-Ranges") || "").toLowerCase().includes("bytes"),
            ...df2,
            message: df2.exceedsRunnerDisk ? "File exceeds ~58 GB runner disk cap" : `Gofile direct stream verified (${r.status})`,
            duplicateJob
          };
        }
        if (r.status === 404 || r.status === 410) {
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: "direct",
            status: "error",
            httpStatus: r.status,
            filename: filenameFromUrl(trimmed),
            message: `Gofile file not found or expired (HTTP ${r.status})`,
            duplicateJob
          };
        }
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "direct",
        status: "error",
        httpStatus: lastHttp || 403,
        filename: filenameFromUrl(trimmed),
        message: gofileTokenPool.length > 0 ? `Gofile rejected all ${gofileTokenPool.length} saved token(s) \u2014 add the Gofile account token from the browser that opened this link in Settings \u2192 Gofile.` : "Gofile direct link requires an account token \u2014 add your Gofile API token in Settings \u2192 Gofile.",
        duplicateJob
      };
    }
    if (sourceType === "hls" && trimmed.toLowerCase().split("?")[0].endsWith(".m3u8")) {
      const r = await fetchWithTimeout(trimmed, { headers: reqHeaders });
      if (r.status === 404 || r.status === 410) {
        return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: r.status, message: `Stream not found (HTTP ${r.status})`, duplicateJob };
      }
      if (r.ok) {
        const text = await r.text();
        if (text.includes("#EXTM3U")) {
          const parsed = parseHlsManifest(text);
          const top = parsed.variants[0];
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: "hls",
            status: "ready",
            httpStatus: 200,
            filename: filenameFromUrl(trimmed),
            durationSec: parsed.durationSec,
            hlsVariants: parsed.variants.slice(0, 6),
            message: top ? `HLS master playlist \xB7 up to ${top.resolution} (${top.bandwidthKbps} kbps)` : parsed.durationSec ? `HLS stream verified \xB7 ~${Math.round(parsed.durationSec / 60)} min` : "Valid HLS manifest verified",
            duplicateJob
          };
        }
      }
    }
    if (sourceType === "mega") {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: "unverified",
        filename: "MEGA Link",
        message: "MEGA uses end-to-end encryption \u2014 runner will fetch with megadl.",
        duplicateJob
      };
    }
    if (sourceType === "ytdlp") {
      if (/(youtube\.com|youtu\.be)/i.test(trimmed)) {
        const oe = await fetchWithTimeout(`https://www.youtube.com/oembed?url=${encodeURIComponent(trimmed)}&format=json`, {}, 4e3).catch(() => null);
        if (oe && oe.ok) {
          const oj = await oe.json();
          const isPl = /[?&]list=/i.test(trimmed);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: "ytdlp",
            status: "ready",
            httpStatus: 200,
            filename: oj.title || "YouTube Video",
            needsRemoteInspect: isPl,
            message: isPl ? "YouTube playlist detected \u2014 use Remote Inspect to pick videos." : `Verified \xB7 ${oj.author_name || "YouTube"} (yt-dlp)`,
            duplicateJob
          };
        }
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "ytdlp",
        status: "unverified",
        filename: filenameFromUrl(trimmed),
        needsRemoteInspect: true,
        message: "Media page (yt-dlp) \u2014 ready to dispatch, or run Remote Inspect for playlist/format list.",
        duplicateJob
      };
    }
    if (sourceType === "bunkr") {
      const parsedB = new URL(trimmed);
      if (/^\/a\/[A-Za-z0-9_-]+/i.test(parsedB.pathname)) {
        const alb = await resolveBunkrAlbumMeta(trimmed, env);
        if (alb.ok && alb.files.length > 0) {
          const files = alb.files.map((f, i) => {
            const ext = getExt3(f.name);
            return {
              id: String(i + 1),
              name: f.name,
              path: f.name,
              sizeBytes: f.sizeBytes,
              isVideo: VIDEO_EXTENSIONS.has(ext),
              ext,
              directUrl: f.directUrl
            };
          });
          const total = files.reduce((a, b) => a + (b.sizeBytes || 0), 0);
          const df2 = diskFlags(total || null, false);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "ready",
            httpStatus: 200,
            filename: alb.title || filenameFromUrl(trimmed),
            sizeBytes: total || null,
            files,
            ...df2,
            message: `Bunkr album verified \xB7 ${files.length} file${files.length === 1 ? "" : "s"}`,
            duplicateJob
          };
        }
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType,
          status: alb.notFound ? "error" : "unverified",
          httpStatus: alb.httpStatus,
          filename: alb.title || filenameFromUrl(trimmed),
          message: alb.error || "Could not inspect Bunkr album; runner will retry directly.",
          duplicateJob
        };
      }
      const bf = await resolveBunkrFileMeta(trimmed, env);
      if (bf.ok) {
        const fname2 = bf.filename || filenameFromUrl(trimmed);
        const isArc2 = ARCHIVE_EXTENSIONS.has(getExt3(fname2)) || isSplitArchivePartName(fname2);
        const df2 = diskFlags(bf.sizeBytes, isArc2);
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType,
          status: df2.exceedsRunnerDisk ? "error" : "ready",
          httpStatus: 200,
          filename: fname2,
          sizeBytes: bf.sizeBytes ?? null,
          acceptRanges: true,
          ...df2,
          message: df2.exceedsRunnerDisk ? "File exceeds ~58 GB runner disk cap" : bf.sizeBytes ? `Verified via Bunkr API \xB7 16x resume supported${df2.needsDiskCleanup ? " \xB7 auto disk cleanup will run" : ""}` : "Verified via Bunkr API",
          duplicateJob
        };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: bf.notFound ? "error" : "unverified",
        httpStatus: bf.httpStatus,
        filename: filenameFromUrl(trimmed),
        message: bf.error || "Bunkr edge check failed \u2014 runner will retry with mirror fallback.",
        duplicateJob
      };
    }
    if (sourceType === "embed") {
      const em = await resolveEmbedPreflight(trimmed, env);
      if (em.ok && em.mirrors.length > 0) {
        const uniqueLabels = Array.from(new Set(em.mirrors.map((m) => m.label.replace(/\s+\d+$/, ""))));
        const baseName = em.title || filenameFromUrl(trimmed);
        const fname2 = /\.(mp4|mkv|webm|mov)$/i.test(baseName) ? baseName : `${baseName}.mp4`;
        const df2 = diskFlags(em.sizeBytes, false);
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType: "embed",
          status: df2.exceedsRunnerDisk ? "error" : "ready",
          httpStatus: 200,
          filename: fname2,
          sizeBytes: em.sizeBytes ?? null,
          acceptRanges: em.mirrors.some((m) => m.kind === "mixdrop"),
          ...df2,
          message: df2.exceedsRunnerDisk ? "File exceeds ~58 GB runner disk cap" : `Verified \xB7 ${uniqueLabels.join(", ")} (runner auto-picks best quality)`,
          duplicateJob
        };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "embed",
        status: em.notFound ? "error" : "unverified",
        httpStatus: em.httpStatus,
        filename: em.title || filenameFromUrl(trimmed),
        message: em.error || "Could not probe mirrors from edge \u2014 runner will retry directly.",
        duplicateJob
      };
    }
    if (sourceType === "gdrive" || sourceType === "mediafire") {
      const r = await fetchWithTimeout(trimmed, { method: "GET", headers: { ...reqHeaders, Range: "bytes=0-2048" } }, 5e3).catch(() => null);
      if (r && (r.status === 404 || r.status === 410)) {
        return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: r.status, message: `Link appears deleted (HTTP ${r.status})`, duplicateJob };
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType,
        status: r && r.ok ? "ready" : "unverified",
        httpStatus: r?.status,
        filename: filenameFromUrl(trimmed),
        message: r && r.ok ? `Reachable (${sourceType}) \u2014 runner will extract direct stream.` : `Host edge probe returned ${r?.status ?? "timeout"}; runner will retry directly.`,
        duplicateJob
      };
    }
    let probeUrl = trimmed;
    if (sourceType === "dropbox") {
      const du = new URL(trimmed);
      du.searchParams.set("dl", "1");
      probeUrl = du.toString();
    }
    let resp = await fetchWithTimeout(probeUrl, { method: "HEAD", headers: reqHeaders });
    let sizeBytes = null;
    let acceptRanges = (resp.headers.get("Accept-Ranges") || "").toLowerCase().includes("bytes");
    if (resp.status === 405 || resp.status === 403 || !resp.headers.get("Content-Length")) {
      const rGet = await fetchWithTimeout(probeUrl, {
        method: "GET",
        headers: { ...reqHeaders, Range: "bytes=0-0" }
      }).catch(() => null);
      if (rGet) {
        if (rGet.status === 206 || rGet.status === 200) {
          resp = rGet;
          const cr = rGet.headers.get("Content-Range") || "";
          const m = cr.match(/\/(\d+)$/);
          if (m) {
            sizeBytes = Number(m[1]);
            acceptRanges = true;
          }
        }
        try {
          await rGet.body?.cancel();
        } catch {
        }
      }
    }
    if (sizeBytes === null) {
      const cl = resp.headers.get("Content-Length");
      if (cl && /^\d+$/.test(cl)) sizeBytes = Number(cl);
    }
    const ctype = (resp.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    const fname = parseContentDisposition(resp.headers.get("Content-Disposition")) || filenameFromUrl(resp.url || trimmed);
    const isArc = sourceType === "archive" || ARCHIVE_EXTENSIONS.has(getExt3(fname)) || isSplitArchivePartName(fname);
    const finalType = isArc ? "archive" : sourceType;
    if (resp.status === 404 || resp.status === 410) {
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: finalType,
        status: "error",
        httpStatus: resp.status,
        filename: fname,
        message: `File not found / expired (HTTP ${resp.status})`,
        duplicateJob
      };
    }
    if (resp.status === 401 || resp.status === 403) {
      if (resp.status === 403 && env.EDGE_WORKER_URL) {
        const cfHead = await callEdgeWorkerProbe(env, trimmed, "head");
        if (cfHead?.ok && cfHead.contentType && !cfHead.contentType.includes("text/html")) {
          const cfName = parseContentDisposition(cfHead.contentDisposition || null) || filenameFromUrl(cfHead.finalUrl || trimmed);
          const cfArc = sourceType === "archive" || ARCHIVE_EXTENSIONS.has(getExt3(cfName)) || isSplitArchivePartName(cfName);
          const cfType = cfArc ? "archive" : sourceType;
          const df2 = diskFlags(cfHead.sizeBytes, cfArc);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: cfType,
            status: df2.exceedsRunnerDisk ? "error" : "ready",
            httpStatus: cfHead.status || 200,
            filename: cfName,
            contentType: cfHead.contentType,
            sizeBytes: cfHead.sizeBytes ?? null,
            acceptRanges: Boolean(cfHead.acceptRanges),
            ...df2,
            message: df2.exceedsRunnerDisk ? "File exceeds ~58 GB runner disk cap" : cfHead.sizeBytes ? `Verified via CF Edge \xB7 ${cfHead.acceptRanges ? "16x resume supported" : "single-stream"}` : "Verified via CF Edge",
            duplicateJob
          };
        }
        const cfEm = await resolveEmbedPreflight(trimmed, env);
        if (cfEm.ok && cfEm.mirrors.length > 0) {
          const uniqueLabels = Array.from(new Set(cfEm.mirrors.map((m) => m.label.replace(/\s+\d+$/, ""))));
          const baseName = cfEm.title || fname;
          const outName = /\.(mp4|mkv|webm|mov)$/i.test(baseName) ? baseName : `${baseName}.mp4`;
          const df2 = diskFlags(cfEm.sizeBytes, false);
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType: "embed",
            status: df2.exceedsRunnerDisk ? "error" : "ready",
            httpStatus: 200,
            filename: outName,
            sizeBytes: cfEm.sizeBytes ?? null,
            acceptRanges: cfEm.mirrors.some((m) => m.kind === "mixdrop"),
            ...df2,
            message: `Verified \xB7 ${uniqueLabels.join(", ")} (runner auto-picks best quality)`,
            duplicateJob
          };
        }
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: finalType,
        status: "unverified",
        httpStatus: resp.status,
        filename: fname,
        message: `HTTP ${resp.status} from CF edge \u2014 may need Referer/Cookies, or runner IP may still succeed.`,
        duplicateJob
      };
    }
    if (ctype.includes("text/html")) {
      try {
        const htmlRes = await fetchWithTimeout(trimmed, { headers: reqHeaders }, 5500);
        if (htmlRes.ok) {
          const htmlBody = await htmlRes.text();
          if (htmlBody.includes("data-servers=") || /mixdrop|voe\.sx|lulustream/i.test(htmlBody)) {
            const parsedEm = extractEmbedMirrorsFromHtml(htmlBody);
            if (parsedEm.mirrors.length > 0) {
              const em = await resolveEmbedPreflight(trimmed, env, htmlBody);
              if (em.ok && em.mirrors.length > 0) {
                const uniqueLabels = Array.from(new Set(em.mirrors.map((m) => m.label.replace(/\s+\d+$/, ""))));
                const baseName = em.title || fname;
                const outName = /\.(mp4|mkv|webm|mov)$/i.test(baseName) ? baseName : `${baseName}.mp4`;
                const df2 = diskFlags(em.sizeBytes, false);
                return {
                  url: rawUrl,
                  normalizedUrl: trimmed,
                  sourceType: "embed",
                  status: df2.exceedsRunnerDisk ? "error" : "ready",
                  httpStatus: 200,
                  filename: outName,
                  sizeBytes: em.sizeBytes ?? null,
                  acceptRanges: em.mirrors.some((m) => m.kind === "mixdrop"),
                  ...df2,
                  message: `Verified \xB7 ${uniqueLabels.join(", ")} (runner auto-picks best quality)`,
                  duplicateJob
                };
              }
            }
          }
        }
      } catch {
      }
      return {
        url: rawUrl,
        normalizedUrl: trimmed,
        sourceType: "ytdlp",
        status: "unverified",
        httpStatus: resp.status,
        filename: fname,
        contentType: ctype,
        needsRemoteInspect: true,
        message: "Returned HTML webpage (not direct media) \u2014 runner will try yt-dlp, or check link/cookies.",
        duplicateJob
      };
    }
    const df = diskFlags(sizeBytes, isArc);
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType: finalType,
      status: df.exceedsRunnerDisk ? "error" : resp.ok || resp.status === 206 ? "ready" : "unverified",
      httpStatus: resp.status,
      filename: fname,
      contentType: ctype || void 0,
      sizeBytes,
      acceptRanges,
      ...df,
      message: df.exceedsRunnerDisk ? "File exceeds ~58 GB maximum cleaned GitHub runner SSD!" : sizeBytes ? `Verified \xB7 ${acceptRanges ? "16x resume supported" : "single-stream"}${df.needsDiskCleanup ? " \xB7 auto disk cleanup will run" : ""}` : "Reachable (server omitted file size)",
      duplicateJob
    };
  } catch (err) {
    const msg = err instanceof Error && err.name === "AbortError" ? "Edge probe timed out (6.5s) \u2014 server slow or blocking CF; runner can still try." : `Edge probe failed \u2014 runner can still try directly.`;
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType,
      status: "unverified",
      filename: filenameFromUrl(trimmed),
      message: msg,
      duplicateJob
    };
  }
}

// functions/_lib/telegram.ts
var TG_API_BASE = "https://api.telegram.org";
var BOT_STATE_KEY = "telegram_bot_state";
var ALLOWED_USERS_KEY = "telegram_allowed_users";
var AUTH_CONFIG_KEY = "telegram_auth_config";
var AUTH_ATTEMPTS_KEY = "telegram_auth_attempts";
var ALBUM_CACHE_TTL_MS = 5 * 6e4;
var MAX_INBOX_ITEMS = 50;
var MAX_TG_FILE_BYTES = 43e8;
var MAX_ALLOWED_USERS = 100;
var AUDIO_EXTS = /* @__PURE__ */ new Set([".mp3", ".m4a", ".aac", ".flac", ".wav", ".opus", ".ogg", ".wma"]);
var BOT_COMMANDS = [
  { command: "start", description: "Open Inbox & control panel" },
  { command: "menu", description: "Refresh live control panel" },
  { command: "go", description: "Start compressing queued items" },
  { command: "album", description: "Pick or create Bunkr album (/album Name)" },
  { command: "preset", description: "Switch encoder preset" },
  { command: "tune", description: "Tune CRF, speed, res, audio, grain, runners" },
  { command: "status", description: "Live active jobs, progress, cancel & move" },
  { command: "recent", description: "Recent completed jobs & Bunkr links" },
  { command: "stats", description: "Compression savings & runner stats" },
  { command: "rename", description: "Rename queued item (/rename 1 New Name)" },
  { command: "remove", description: "Remove queued item (/remove 1)" },
  { command: "clear", description: "Clear queued inbox" },
  { command: "autostart", description: "Toggle instant auto-start for single sends" },
  { command: "sync", description: "Sync preset & album from Squash web app" },
  { command: "cleanruns", description: "Delete finished GitHub Actions runs (owner)" },
  { command: "users", description: "Manage allowed Telegram accounts (owner)" },
  { command: "help", description: "Show usage guide & shortcuts" }
];
var tableEnsured = false;
async function ensureTelegramInboxTable(env) {
  if (tableEnsured) return;
  await env.DB.batch([
    env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS telegram_inbox (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'media',
        chat_id TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        media_group_id TEXT,
        file_id TEXT,
        file_unique_id TEXT,
        source_url TEXT NOT NULL,
        source_type TEXT NOT NULL DEFAULT 'telegram',
        title TEXT NOT NULL,
        custom_name TEXT,
        mime_type TEXT,
        size_bytes INTEGER,
        duration_sec REAL,
        width INTEGER,
        height INTEGER,
        inspection_id TEXT,
        is_duplicate INTEGER NOT NULL DEFAULT 0,
        duplicate_url TEXT,
        status TEXT NOT NULL DEFAULT 'queued',
        job_id TEXT,
        created_at TEXT NOT NULL
      )`
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_tg_inbox_status ON telegram_inbox(status, created_at ASC)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_tg_inbox_msg ON telegram_inbox(chat_id, message_id)")
  ]);
  tableEnsured = true;
}
function constantTimeEq(a, b) {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
function escHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function trunc(s, max) {
  const clean = String(s || "").trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, Math.max(1, max - 1)) + "\u2026";
}
function fmtSize(bytes) {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "?";
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
  return `${bytes} B`;
}
function fmtDur(sec) {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return "";
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s % 3600 / 60);
  const r = s % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m${String(r).padStart(2, "0")}s`;
  return `${r}s`;
}
function fmtBar(pct, width = 10) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const filled = Math.round(clamped / 100 * width);
  return "\u2588".repeat(filled) + "\u2591".repeat(Math.max(0, width - filled));
}
function getFileExt(name) {
  const base = name.split("?")[0].split("/").pop() || "";
  const idx = base.lastIndexOf(".");
  return idx >= 0 ? base.slice(idx).toLowerCase() : "";
}
function extFromMime(mime) {
  const m = (mime || "").toLowerCase();
  if (m.includes("matroska") || m.includes("mkv")) return ".mkv";
  if (m.includes("webm")) return ".webm";
  if (m.includes("quicktime")) return ".mov";
  if (m.includes("x-msvideo") || m.includes("avi")) return ".avi";
  if (m.includes("mpeg")) return ".mp4";
  if (m.includes("mp2t")) return ".ts";
  if (m.includes("flac")) return ".flac";
  if (m.includes("opus")) return ".opus";
  if (m.includes("ogg")) return ".ogg";
  if (m.includes("mp4") || m.includes("m4a")) return m.startsWith("audio/") ? ".m4a" : ".mp4";
  if (m.includes("zip")) return ".zip";
  if (m.includes("7z")) return ".7z";
  if (m.includes("rar")) return ".rar";
  return ".mp4";
}
var credsCache = null;
var allowedUsersCache = null;
async function resolveTelegramCreds(env, existingSettings) {
  if (!existingSettings && credsCache && Date.now() - credsCache.at < 6e4) {
    return { botToken: credsCache.botToken, ownerId: credsCache.ownerId, webhookSecret: credsCache.webhookSecret };
  }
  if (!existingSettings && env.TG_BOT_TOKEN && env.TG_OWNER_ID && env.TG_WEBHOOK_SECRET) {
    const out = {
      botToken: env.TG_BOT_TOKEN.trim(),
      ownerId: env.TG_OWNER_ID.trim(),
      webhookSecret: env.TG_WEBHOOK_SECRET.trim()
    };
    credsCache = { ...out, at: Date.now() };
    return out;
  }
  const settings = existingSettings || await getAppSettings(env);
  const botToken = (settings.telegramBotToken || env.TG_BOT_TOKEN || "").trim();
  const ownerId = (settings.telegramChatId || env.TG_OWNER_ID || "").trim();
  const webhookSecret = (env.TG_WEBHOOK_SECRET || "").trim();
  credsCache = { botToken, ownerId, webhookSecret, at: Date.now() };
  return { botToken, ownerId, webhookSecret };
}
async function setMessageReaction(botToken, chatId, messageId, emoji) {
  await tgApi(botToken, "setMessageReaction", {
    chat_id: chatId,
    message_id: messageId,
    reaction: [{ type: "emoji", emoji }],
    is_big: false
  }).catch(() => {
  });
}
function runBackground(hooks, task) {
  const safe = task().catch(() => {
  });
  if (hooks.waitUntil) {
    hooks.waitUntil(safe);
    return Promise.resolve();
  }
  return safe;
}
async function tgApi(botToken, method, body) {
  try {
    const res = await fetch(`${TG_API_BASE}/bot${botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    });
    const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    return data;
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : "Telegram request failed" };
  }
}
function hydrateInboxRow(r) {
  return {
    id: String(r.id),
    kind: r.kind === "url" ? "url" : "media",
    chat_id: String(r.chat_id),
    message_id: Number(r.message_id || 0),
    media_group_id: r.media_group_id ?? null,
    file_id: r.file_id ?? null,
    file_unique_id: r.file_unique_id ?? null,
    source_url: String(r.source_url),
    source_type: String(r.source_type || "telegram"),
    title: String(r.title || "Video"),
    custom_name: r.custom_name ?? null,
    mime_type: r.mime_type ?? null,
    size_bytes: r.size_bytes !== null && r.size_bytes !== void 0 ? Number(r.size_bytes) : null,
    duration_sec: r.duration_sec !== null && r.duration_sec !== void 0 ? Number(r.duration_sec) : null,
    width: r.width !== null && r.width !== void 0 ? Number(r.width) : null,
    height: r.height !== null && r.height !== void 0 ? Number(r.height) : null,
    inspection_id: r.inspection_id ?? null,
    is_duplicate: Boolean(r.is_duplicate),
    duplicate_url: r.duplicate_url ?? null,
    status: r.status === "dispatched" || r.status === "removed" ? r.status : "queued",
    job_id: r.job_id ?? null,
    created_at: String(r.created_at)
  };
}
function normalizeTelegramUserId(raw) {
  const clean = String(raw || "").trim();
  if (!/^\d{5,16}$/.test(clean)) return null;
  return clean;
}
async function listTelegramAllowedUsers(env, skipCache = false) {
  if (!skipCache && allowedUsersCache && Date.now() - allowedUsersCache.at < 15e3) {
    return allowedUsersCache.list.map((u) => ({ ...u }));
  }
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(ALLOWED_USERS_KEY).first();
  if (!row) {
    allowedUsersCache = { list: [], at: Date.now() };
    return [];
  }
  const raw = safeJsonParse(row.value_json, []);
  if (!Array.isArray(raw)) {
    allowedUsersCache = { list: [], at: Date.now() };
    return [];
  }
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const u = item;
    const id = normalizeTelegramUserId(String(u.id || ""));
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: typeof u.label === "string" && u.label.trim() ? u.label.trim().slice(0, 60) : void 0,
      username: typeof u.username === "string" && u.username.trim() ? u.username.trim().slice(0, 60) : void 0,
      firstName: typeof u.firstName === "string" && u.firstName.trim() ? u.firstName.trim().slice(0, 80) : void 0,
      addedVia: u.addedVia === "password" ? "password" : "admin",
      addedAt: typeof u.addedAt === "string" && u.addedAt ? u.addedAt : nowIso(),
      lastSeenAt: typeof u.lastSeenAt === "string" && u.lastSeenAt ? u.lastSeenAt : void 0
    });
  }
  allowedUsersCache = { list: out.map((u) => ({ ...u })), at: Date.now() };
  return out;
}
async function addTelegramAllowedUser(env, rawId, opts) {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env);
  if (!id) {
    return { ok: false, error: "Enter a valid numeric Telegram User ID (5\u201316 digits).", users: current };
  }
  const { botToken, ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    return { ok: false, error: "That ID is already the permanent bot owner.", users: current };
  }
  const label = opts?.label?.trim() ? opts.label.trim().slice(0, 60) : void 0;
  let username = opts?.username?.replace(/^@+/, "").trim().slice(0, 60) || void 0;
  let firstName = opts?.firstName?.trim().slice(0, 80) || void 0;
  if (botToken && (!username || !firstName)) {
    const chatRes = await tgApi(botToken, "getChat", { chat_id: id }).catch(
      () => ({ ok: false, result: void 0 })
    );
    if (chatRes.ok && chatRes.result) {
      if (!username && chatRes.result.username) username = String(chatRes.result.username).trim().slice(0, 60);
      if (!firstName && chatRes.result.first_name) firstName = String(chatRes.result.first_name).trim().slice(0, 80);
    }
  }
  const now = nowIso();
  const existingIdx = current.findIndex((u) => u.id === id);
  let saved;
  if (existingIdx >= 0) {
    const prev = current[existingIdx];
    saved = {
      ...prev,
      ...label !== void 0 ? { label } : {},
      ...username ? { username } : {},
      ...firstName ? { firstName } : {},
      lastSeenAt: opts?.addedVia === "password" ? now : prev.lastSeenAt
    };
    current[existingIdx] = saved;
  } else {
    if (current.length >= MAX_ALLOWED_USERS) {
      return { ok: false, error: `Maximum of ${MAX_ALLOWED_USERS} allowed users reached.`, users: current };
    }
    saved = {
      id,
      label,
      username,
      firstName,
      addedVia: opts?.addedVia === "password" ? "password" : "admin",
      addedAt: now,
      lastSeenAt: opts?.addedVia === "password" ? now : void 0
    };
    current.push(saved);
  }
  await saveSettingKey(env, ALLOWED_USERS_KEY, current);
  allowedUsersCache = { list: current.map((u) => ({ ...u })), at: Date.now() };
  return { ok: true, user: saved, users: current };
}
async function removeTelegramAllowedUser(env, rawId) {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env);
  if (!id) return { ok: false, removed: false, error: "Invalid user ID.", users: current };
  const { ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    return { ok: false, removed: false, error: "Cannot remove the primary owner account.", users: current };
  }
  const next = current.filter((u) => u.id !== id);
  const removed = next.length !== current.length;
  if (removed) {
    await saveSettingKey(env, ALLOWED_USERS_KEY, next);
    allowedUsersCache = { list: next.map((u) => ({ ...u })), at: Date.now() };
  }
  return { ok: true, removed, users: next };
}
async function getTelegramAuthConfig(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(AUTH_CONFIG_KEY).first();
  if (!row) return { allowPasswordLogin: true };
  const parsed = safeJsonParse(row.value_json, {});
  return {
    allowPasswordLogin: parsed.allowPasswordLogin !== false,
    ownerLabel: typeof parsed.ownerLabel === "string" && parsed.ownerLabel.trim() ? parsed.ownerLabel.trim().slice(0, 60) : void 0,
    ownerUsername: typeof parsed.ownerUsername === "string" && parsed.ownerUsername.trim() ? parsed.ownerUsername.trim().slice(0, 60) : void 0,
    ownerFirstName: typeof parsed.ownerFirstName === "string" && parsed.ownerFirstName.trim() ? parsed.ownerFirstName.trim().slice(0, 80) : void 0
  };
}
async function setTelegramAuthConfig(env, allowPasswordLogin) {
  const prev = await getTelegramAuthConfig(env);
  const next = { ...prev, allowPasswordLogin: Boolean(allowPasswordLogin) };
  await saveSettingKey(env, AUTH_CONFIG_KEY, next);
  return next;
}
async function renameTelegramUser(env, rawId, rawLabel) {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env, true);
  if (!id) return { ok: false, error: "Invalid Telegram user ID.", users: current };
  const cleanLabel = String(rawLabel || "").trim().slice(0, 60);
  const { ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    const prev = await getTelegramAuthConfig(env);
    const next = {
      ...prev,
      ownerLabel: cleanLabel || void 0
    };
    await saveSettingKey(env, AUTH_CONFIG_KEY, next);
    return { ok: true, isOwner: true, ownerLabel: cleanLabel || null, users: current };
  }
  const idx = current.findIndex((u) => u.id === id);
  if (idx < 0) {
    return { ok: false, error: "Telegram user not found in allowed list.", users: current };
  }
  const updated = {
    ...current[idx],
    label: cleanLabel || void 0
  };
  current[idx] = updated;
  await saveSettingKey(env, ALLOWED_USERS_KEY, current);
  allowedUsersCache = { list: current.map((u) => ({ ...u })), at: Date.now() };
  return { ok: true, isOwner: false, user: updated, users: current };
}
async function listTelegramRecipients(env) {
  const [{ botToken, ownerId }, allowed, authCfg] = await Promise.all([
    resolveTelegramCreds(env),
    listTelegramAllowedUsers(env),
    getTelegramAuthConfig(env)
  ]);
  const recipients = [];
  const cleanOwner = normalizeTelegramUserId(ownerId || "");
  if (cleanOwner) {
    recipients.push({
      id: cleanOwner,
      label: authCfg.ownerLabel,
      username: authCfg.ownerUsername,
      firstName: authCfg.ownerFirstName,
      isOwner: true
    });
  }
  for (const u of allowed) {
    if (cleanOwner && u.id === cleanOwner) continue;
    recipients.push({
      id: u.id,
      label: u.label,
      username: u.username,
      firstName: u.firstName,
      isOwner: false
    });
  }
  return {
    configured: Boolean(botToken && recipients.length > 0),
    ownerId: cleanOwner || null,
    recipients
  };
}
async function validateTelegramRecipients(env, rawIds) {
  const { configured, recipients } = await listTelegramRecipients(env);
  const allowedSet = new Set(recipients.map((r) => r.id));
  const arr = Array.isArray(rawIds) ? rawIds : typeof rawIds === "string" && rawIds.trim() ? [rawIds] : [];
  const valid = [];
  const invalid = [];
  const seen = /* @__PURE__ */ new Set();
  for (const item of arr) {
    const clean = normalizeTelegramUserId(String(item || ""));
    if (!clean) {
      if (String(item || "").trim()) invalid.push(String(item));
      continue;
    }
    if (seen.has(clean)) continue;
    seen.add(clean);
    if (allowedSet.has(clean)) valid.push(clean);
    else invalid.push(clean);
  }
  return { valid, invalid, configured };
}
async function touchAllowedUserProfile(env, user, allowed) {
  const uid = String(user.id);
  const idx = allowed.findIndex((u) => u.id === uid);
  if (idx < 0) return;
  const cur = allowed[idx];
  const nextUname = user.username?.trim().slice(0, 60) || cur.username;
  const nextFirst = user.first_name?.trim().slice(0, 80) || cur.firstName;
  const lastMs = cur.lastSeenAt ? Date.parse(cur.lastSeenAt) : 0;
  const changed = nextUname !== cur.username || nextFirst !== cur.firstName;
  if (!changed && Number.isFinite(lastMs) && Date.now() - lastMs < 36e5) return;
  allowed[idx] = { ...cur, username: nextUname, firstName: nextFirst, lastSeenAt: nowIso() };
  await saveSettingKey(env, ALLOWED_USERS_KEY, allowed).catch(() => {
  });
}
function formatAllowedUserDisplay(u) {
  const name = u.label || u.firstName || (u.username ? `@${u.username}` : `ID ${u.id}`);
  const extra = u.username && !name.includes(`@${u.username}`) ? ` (@${u.username})` : "";
  return `${name}${extra}`;
}
async function listTelegramInbox(env, chatIdOrOpts) {
  await ensureTelegramInboxTable(env);
  const chatId = typeof chatIdOrOpts === "string" ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === "object" ? chatIdOrOpts?.excludeChatId : void 0;
  const stmt = chatId ? env.DB.prepare(
    "SELECT * FROM telegram_inbox WHERE status = 'queued' AND chat_id = ? ORDER BY created_at ASC LIMIT ?"
  ).bind(String(chatId), MAX_INBOX_ITEMS) : excludeChatId ? env.DB.prepare(
    "SELECT * FROM telegram_inbox WHERE status = 'queued' AND chat_id != ? ORDER BY created_at ASC LIMIT ?"
  ).bind(String(excludeChatId), MAX_INBOX_ITEMS) : env.DB.prepare(
    "SELECT * FROM telegram_inbox WHERE status = 'queued' ORDER BY created_at ASC LIMIT ?"
  ).bind(MAX_INBOX_ITEMS);
  const { results } = await stmt.all();
  const rows = (results || []).map(hydrateInboxRow);
  if (!chatId && rows.length > 0) {
    const [{ ownerId }, allowed] = await Promise.all([resolveTelegramCreds(env), listTelegramAllowedUsers(env)]);
    const labelMap = /* @__PURE__ */ new Map();
    for (const u of allowed) labelMap.set(u.id, formatAllowedUserDisplay(u));
    for (const r of rows) {
      if (ownerId && r.chat_id === ownerId) {
        r.sender_label = null;
      } else {
        r.sender_label = labelMap.get(r.chat_id) || `ID ${r.chat_id}`;
      }
    }
  }
  return rows;
}
async function renameTelegramInboxItem(env, id, customName, chatIdOrOpts) {
  await ensureTelegramInboxTable(env);
  const clean = customName.trim().slice(0, 160) || null;
  const chatId = typeof chatIdOrOpts === "string" ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === "object" ? chatIdOrOpts?.excludeChatId : void 0;
  const res = chatId ? await env.DB.prepare(
    "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND chat_id = ? AND status = 'queued'"
  ).bind(clean, id, String(chatId)).run() : excludeChatId ? await env.DB.prepare(
    "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND chat_id != ? AND status = 'queued'"
  ).bind(clean, id, String(excludeChatId)).run() : await env.DB.prepare(
    "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND status = 'queued'"
  ).bind(clean, id).run();
  return Boolean(res.meta?.changes);
}
async function removeTelegramInboxItem(env, id, chatIdOrOpts) {
  await ensureTelegramInboxTable(env);
  const chatId = typeof chatIdOrOpts === "string" ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === "object" ? chatIdOrOpts?.excludeChatId : void 0;
  const res = chatId ? await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND chat_id = ? AND status = 'queued'"
  ).bind(id, String(chatId)).run() : excludeChatId ? await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND chat_id != ? AND status = 'queued'"
  ).bind(id, String(excludeChatId)).run() : await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND status = 'queued'"
  ).bind(id).run();
  return Boolean(res.meta?.changes);
}
async function clearTelegramInbox(env, chatIdOrOpts) {
  await ensureTelegramInboxTable(env);
  const chatId = typeof chatIdOrOpts === "string" ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === "object" ? chatIdOrOpts?.excludeChatId : void 0;
  const res = chatId ? await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id = ?").bind(String(chatId)).run() : excludeChatId ? await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id != ?").bind(String(excludeChatId)).run() : await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued'").run();
  return Number(res.meta?.changes || 0);
}
function botStateStorageKey(chatId, isOwner = true) {
  if (isOwner || !chatId) return BOT_STATE_KEY;
  return `${BOT_STATE_KEY}:${chatId}`;
}
async function getBotState(env, chatId, isOwner = true) {
  const storageKey = botStateStorageKey(chatId, isOwner);
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(storageKey).first();
  if (row) {
    const p = safeJsonParse(row.value_json, {});
    return {
      stateKey: storageKey,
      presetId: p.presetId || "asmr-av1-essential",
      crfOverride: typeof p.crfOverride === "number" && Number.isFinite(p.crfOverride) ? p.crfOverride : null,
      speedOverride: typeof p.speedOverride === "string" && p.speedOverride ? p.speedOverride : null,
      audioMode: p.audioMode === "copy" || p.audioMode === "aac_192" || p.audioMode === "opus_128" ? p.audioMode : null,
      maxResOverride: p.maxResOverride === "source" || p.maxResOverride === "1080" || p.maxResOverride === "720" ? p.maxResOverride : null,
      filmGrainOverride: typeof p.filmGrainOverride === "number" && Number.isFinite(p.filmGrainOverride) ? p.filmGrainOverride : null,
      albumMode: p.albumMode === "existing" || p.albumMode === "create_new" || p.albumMode === "auto_per_batch" ? p.albumMode : "none",
      albumId: String(p.albumId || ""),
      albumName: String(p.albumName || ""),
      albumUrl: String(p.albumUrl || ""),
      newAlbumName: String(p.newAlbumName || ""),
      newAlbumPublic: Boolean(p.newAlbumPublic),
      delivery: p.delivery === "telegram" || p.delivery === "both" ? p.delivery : "bunkr",
      visibility: isOwner ? p.visibility === "shared" ? "shared" : "private" : "shared",
      maxParallel: MAX_PARALLEL_RUNNERS,
      autoStart: Boolean(p.autoStart),
      awaitingInput: p.awaitingInput || null,
      panelMessageId: typeof p.panelMessageId === "number" ? p.panelMessageId : null,
      lastPanelAt: Number(p.lastPanelAt || 0),
      lastMessageId: typeof p.lastMessageId === "number" ? p.lastMessageId : null,
      albumCache: Array.isArray(p.albumCache) ? p.albumCache : [],
      albumCacheAt: Number(p.albumCacheAt || 0)
    };
  }
  if (!isOwner) {
    const initUser = {
      stateKey: storageKey,
      presetId: "asmr-av1-essential",
      crfOverride: null,
      speedOverride: null,
      audioMode: null,
      maxResOverride: null,
      filmGrainOverride: null,
      albumMode: "none",
      albumId: "",
      albumName: "",
      albumUrl: "",
      newAlbumName: "",
      newAlbumPublic: false,
      delivery: "both",
      visibility: "shared",
      maxParallel: MAX_PARALLEL_RUNNERS,
      autoStart: false,
      awaitingInput: null,
      panelMessageId: null,
      lastPanelAt: 0,
      lastMessageId: null,
      albumCache: [],
      albumCacheAt: 0
    };
    await saveSettingKey(env, storageKey, initUser);
    return initUser;
  }
  const comp = await getComposerState(env, "owner");
  let albumName = "";
  let albumUrl = "";
  let albumCache = [];
  let albumCacheAt = 0;
  if (comp.albumMode === "existing" && comp.albumId) {
    const list = await bunkrListAlbums(env).catch(() => []);
    if (list.length) {
      albumCache = list.map((a) => ({
        id: String(a.id),
        name: a.name,
        url: a.url,
        uploads: a.uploads,
        public: a.public
      }));
      albumCacheAt = Date.now();
      const found = albumCache.find((a) => a.id === String(comp.albumId));
      if (found) {
        albumName = found.name;
        albumUrl = found.url;
      }
    }
  }
  const init = {
    stateKey: storageKey,
    presetId: comp.presetId || "asmr-av1-essential",
    crfOverride: null,
    speedOverride: null,
    audioMode: null,
    maxResOverride: null,
    filmGrainOverride: null,
    albumMode: comp.albumMode || "none",
    albumId: String(comp.albumId || ""),
    albumName,
    albumUrl,
    newAlbumName: comp.newAlbumName || "",
    newAlbumPublic: Boolean(comp.newAlbumPublic),
    delivery: comp.config.delivery || "bunkr",
    visibility: "private",
    maxParallel: MAX_PARALLEL_RUNNERS,
    autoStart: false,
    awaitingInput: null,
    panelMessageId: null,
    lastPanelAt: 0,
    lastMessageId: null,
    albumCache,
    albumCacheAt
  };
  await saveSettingKey(env, storageKey, init);
  return init;
}
async function saveBotState(env, state) {
  await saveSettingKey(env, state.stateKey || BOT_STATE_KEY, state);
}
async function getAlbumsCached(env, state, force = false, isOwner = true) {
  const privateIds = isOwner ? /* @__PURE__ */ new Set() : await getPrivateBunkrAlbumIds(env);
  if (!force && state.albumCache.length > 0 && Date.now() - state.albumCacheAt < ALBUM_CACHE_TTL_MS) {
    return isOwner ? state.albumCache : state.albumCache.filter((a) => !privateIds.has(a.id));
  }
  const raw = await bunkrListAlbums(env);
  const mapped = raw.filter((a) => isOwner || !privateIds.has(String(a.id))).map((a) => ({
    id: String(a.id),
    name: a.name,
    url: a.url,
    uploads: a.uploads,
    public: a.public
  }));
  state.albumCache = mapped;
  state.albumCacheAt = Date.now();
  if (state.albumMode === "existing" && state.albumId) {
    const match = mapped.find((a) => a.id === state.albumId);
    if (match) {
      state.albumName = match.name;
      state.albumUrl = match.url;
    } else if (!isOwner && privateIds.has(state.albumId)) {
      state.albumMode = "none";
      state.albumId = "";
      state.albumName = "";
      state.albumUrl = "";
    }
  }
  await saveBotState(env, state);
  return mapped;
}
function resolveEffectiveConfig(state, allPresets) {
  const preset = allPresets.find((p) => p.id === state.presetId) || BUILTIN_PRESETS[0];
  const cfg = { ...BASE_ENCODER_CONFIG, ...preset.config };
  let tuned = false;
  if (state.crfOverride !== null && cfg.videoCodec !== "none" && cfg.videoCodec !== "copy") {
    const maxCrf = cfg.videoCodec === "libsvtav1" ? 60 : 42;
    cfg.rateControl = "crf";
    cfg.crf = Math.max(14, Math.min(maxCrf, Math.round(state.crfOverride)));
    tuned = true;
  }
  if (state.speedOverride && cfg.videoCodec !== "none" && cfg.videoCodec !== "copy") {
    cfg.encoderPreset = state.speedOverride;
    tuned = true;
  }
  if (state.maxResOverride && cfg.videoCodec !== "none" && cfg.videoCodec !== "copy") {
    cfg.maxResolution = state.maxResOverride;
    tuned = true;
  }
  if (state.audioMode === "copy") {
    cfg.audioCodec = "copy";
    tuned = true;
  } else if (state.audioMode === "aac_192") {
    cfg.audioCodec = "aac";
    cfg.audioBitrateKbps = 192;
    tuned = true;
  } else if (state.audioMode === "opus_128") {
    cfg.audioCodec = "libopus";
    cfg.audioBitrateKbps = 128;
    tuned = true;
  }
  if (state.filmGrainOverride !== null && cfg.videoCodec === "libsvtav1") {
    cfg.av1FilmGrain = Math.max(0, Math.min(50, Math.round(state.filmGrainOverride)));
    tuned = true;
  }
  cfg.delivery = state.delivery || "bunkr";
  return { preset, config: cfg, tuned };
}
function summarizeShortConfig(cfg) {
  if (cfg.videoCodec === "none") return `Audio only \xB7 ${cfg.audioCodec} \xB7 .${cfg.container}`;
  if (cfg.videoCodec === "copy") return `Stream copy \xB7 a:${cfg.audioCodec} \xB7 .${cfg.container}`;
  const codec = cfg.videoCodec === "libsvtav1" ? "AV1" : cfg.videoCodec === "libx265" ? "HEVC" : "H.264";
  const spd = cfg.videoCodec === "libsvtav1" ? `P${cfg.encoderPreset}` : cfg.encoderPreset;
  const rate = cfg.rateControl === "crf" ? `CRF ${cfg.crf}` : cfg.rateControl === "target_mb" ? `\u2264${cfg.targetSizeMb}MB` : `${cfg.bitrateKbps}k`;
  const res = cfg.maxResolution === "source" ? "orig" : `\u2264${cfg.maxResolution}p`;
  const aud = cfg.audioCodec === "copy" ? "a:copy" : `${cfg.audioCodec.replace("lib", "").toUpperCase()} ${cfg.audioBitrateKbps}k`;
  const fg = cfg.videoCodec === "libsvtav1" && (cfg.av1FilmGrain || 0) > 0 ? ` \xB7 fg${cfg.av1FilmGrain}` : "";
  return `${codec} ${cfg.bitDepth}b \xB7 ${rate} \xB7 ${spd}${fg} \xB7 ${res} \xB7 ${aud}`;
}
function albumSummaryText(state) {
  if (state.delivery === "telegram") return "\u23ED Skipped (Telegram-only)";
  if (state.albumMode === "existing" && state.albumId) {
    return `\u{1F4C1} <b>${escHtml(state.albumName || `Album #${state.albumId}`)}</b>`;
  }
  if (state.albumMode === "create_new") {
    const vis = state.newAlbumPublic ? "Public" : "Private";
    return state.newAlbumName.trim() ? `\u{1F195} Create: <b>${escHtml(state.newAlbumName.trim())}</b> (${vis})` : `\u{1F195} Create new <i>(tap Album to name)</i>`;
  }
  if (state.albumMode === "auto_per_batch") {
    return `\u2728 Auto per batch (${state.newAlbumPublic ? "Public" : "Private"})`;
  }
  return "\u{1F6AB} No album (root)";
}
function deliveryBadge(d) {
  if (d === "telegram") return "\u{1F4E8} Telegram (\u22642 GB)";
  if (d === "both") return "\u2601\uFE0F+\u{1F4E8} Bunkr & Telegram";
  return "\u2601\uFE0F Bunkr";
}
async function dispatchTelegramInbox(env, opts) {
  await Promise.all([ensureTelegramInboxTable(env), ensureVisibilitySchema(env)]);
  const allQueued = await listTelegramInbox(env, { chatId: opts.chatId, excludeChatId: opts.excludeChatId });
  const wanted = opts.itemIds?.length ? new Set(opts.itemIds) : null;
  const items = wanted ? allQueued.filter((it) => wanted.has(it.id)) : allQueued;
  if (!items.length) {
    throw new Error("No queued Telegram inbox items to start.");
  }
  const jobVisibility = opts.visibility === "private" ? "private" : "shared";
  const delivery = opts.config.delivery || "bunkr";
  const needsBunkr = delivery === "bunkr" || delivery === "both";
  let albumId = null;
  let albumName = null;
  let albumUrl = null;
  let createdAlbum = null;
  if (needsBunkr) {
    const mode = opts.albumMode || "none";
    if (mode === "existing" && opts.albumId) {
      const requestedAlbumId = String(opts.albumId);
      if (opts.isOwner === false) {
        const privSet = await getPrivateBunkrAlbumIds(env);
        if (privSet.has(requestedAlbumId)) {
          throw new Error("Selected Bunkr album is not available.");
        }
      }
      albumId = requestedAlbumId;
      albumName = opts.albumName || null;
      albumUrl = opts.albumUrl || null;
      if (!albumName || !albumUrl) {
        const list = await bunkrListAlbums(env).catch(() => []);
        const found = list.find((a) => String(a.id) === albumId);
        if (found) {
          albumName = albumName || found.name;
          albumUrl = albumUrl || found.url;
        }
      }
    } else if (mode === "create_new" || mode === "auto_per_batch") {
      const firstLabel = items[0].custom_name || items[0].title;
      const autoTitle = mode === "create_new" && opts.newAlbumName?.trim() ? opts.newAlbumName.trim() : `TG \xB7 ${firstLabel}`.slice(0, 80);
      const created = await bunkrCreateAlbum(
        env,
        autoTitle,
        "Created by Squash Video Compressor",
        Boolean(opts.newAlbumPublic)
      );
      createdAlbum = created;
      albumId = String(created.id);
      albumName = created.name;
      albumUrl = created.url;
      if (jobVisibility === "private") {
        await addPrivateBunkrAlbumId(env, albumId).catch(() => {
        });
        createdAlbum = { ...created, isPrivate: true };
      }
    }
  }
  const appSettings = await getAppSettings(env);
  const hasTorItems = items.some((it) => it.source_type === "torrent" || it.source_type === "magnet");
  const runnerSeedbox = hasTorItems && appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
  const sbHealth = runnerSeedbox ? await getSeedboxHealth(env, { timeoutMs: 8e3, settings: appSettings, skipVersion: true }) : null;
  let sbFreeLeft = sbHealth?.ok && typeof sbHealth.effectiveFreeBytes === "number" ? sbHealth.effectiveFreeBytes : 0;
  const batchId = items.length > 1 ? randomId("batch") : null;
  const maxParallel = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(opts.maxParallel || MAX_PARALLEL_RUNNERS)));
  const ts = nowIso();
  const createdJobIds = [];
  const immediateJobIds = [];
  const deferredJobIds = [];
  const titles = [];
  for (const item of items) {
    const cleanCustom = (item.custom_name || "").trim().slice(0, 180);
    const tgMeta = item.kind === "media" ? {
      chatId: item.chat_id,
      messageId: item.message_id,
      fileId: item.file_id || void 0,
      fileUniqueId: item.file_unique_id || void 0,
      fileName: item.title,
      mimeType: item.mime_type || void 0,
      sizeBytes: item.size_bytes ?? null,
      durationSec: item.duration_sec ?? null,
      replyToMessageId: item.message_id
    } : {
      chatId: item.chat_id,
      messageId: item.message_id,
      replyToMessageId: opts.replyToMessageId || item.message_id
    };
    let stagedSb = null;
    const isSbUri = item.source_url.toLowerCase().startsWith("seedbox://");
    const isTorItem = item.source_type === "torrent" || item.source_type === "magnet" || isSbUri;
    if (isTorItem && runnerSeedbox) {
      if (!sbHealth?.ok) {
        const errMsg = sbHealth?.error || "Seedbox is temporarily unreachable";
        await logActivity(env, {
          level: "err",
          category: "seedbox",
          action: "seedbox.stage_failed",
          message: `Telegram torrent dispatch blocked: ${errMsg}`,
          details: { title: item.title, sourceType: item.source_type }
        });
        throw new Error(`Seedbox unavailable (${errMsg}). Job was NOT started on GitHub Runner \u2014 please retry shortly.`);
      }
      const needBytes = !isSbUri && item.size_bytes && item.size_bytes > 0 ? item.size_bytes : 0;
      if (needBytes === 0 || needBytes <= sbFreeLeft) {
        try {
          let tb64 = null;
          let isPrivHint = false;
          let tierHint;
          let isMultiHint = false;
          if (item.inspection_id) {
            const iRow = await env.DB.prepare("SELECT torrent_b64 FROM inspections WHERE id = ?").bind(item.inspection_id).first();
            tb64 = iRow?.torrent_b64 ?? null;
            if (tb64) {
              try {
                const rawB = Uint8Array.from(atob(tb64), (c) => c.charCodeAt(0));
                const parsedT = parseTorrentBytes(rawB);
                isPrivHint = parsedT.isRatioTracked;
                tierHint = parsedT.trackerTier;
                isMultiHint = parsedT.files.length > 1;
              } catch {
              }
            }
          }
          const defClean = isPrivHint ? appSettings.seedboxDefaultPrivateCleanup : appSettings.seedboxDefaultPublicCleanup;
          stagedSb = await stageTorrentOnSeedbox(env, {
            sourceUrl: item.source_url,
            torrentB64: tb64,
            wantedIds1Based: null,
            selectedBytes: needBytes || null,
            isPrivateHint: isPrivHint,
            trackerTierHint: tierHint,
            isMultiFileHint: isMultiHint,
            cleanup: defClean,
            settings: appSettings
          });
          if (!stagedSb.alreadyPresent && needBytes > 0) {
            sbFreeLeft = Math.max(0, sbFreeLeft - needBytes);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Seedbox staging failed";
          await logActivity(env, {
            level: "err",
            category: "seedbox",
            action: "seedbox.stage_failed",
            message: `Telegram torrent staging failed for "${item.title.slice(0, 70)}": ${msg}`,
            details: { sourceType: item.source_type }
          });
          throw new Error(`Seedbox staging failed (${msg}). Job was NOT started on GitHub Runner \u2014 please retry shortly.`);
        }
      } else if (isSbUri) {
        throw new Error("Not enough Seedbox free space for this torrent.");
      }
    }
    if (isSbUri && !stagedSb) {
      throw new Error("Seedbox is offline or torrent is no longer present on Seedbox.");
    }
    const isDeferredSb = Boolean(stagedSb && !stagedSb.readyNow);
    const sbPctInit = stagedSb ? Math.max(0, Math.min(1, stagedSb.initialProgress)) : 0;
    const sbLabelName = runnerSeedbox?.label || "Seedbox";
    const initStatus = isDeferredSb ? "downloading" : "queued";
    const initProgress = stagedSb ? isDeferredSb ? Number((12 + sbPctInit * 9).toFixed(1)) : 21 : 0;
    const initStage = stagedSb ? isDeferredSb ? `${sbLabelName}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : "Connecting to peers..."}` : `${sbLabelName}: Ready (100%) \xB7 waiting for GitHub runner...` : "Waiting for GitHub runner...";
    const explicitRecipients = delivery === "telegram" || delivery === "both" ? Array.isArray(opts.config.telegramRecipients) && opts.config.telegramRecipients.length > 0 ? opts.config.telegramRecipients : [String(item.chat_id)] : void 0;
    const itemConfig = {
      ...BASE_ENCODER_CONFIG,
      ...opts.config,
      delivery,
      ...explicitRecipients ? { telegramRecipients: explicitRecipients } : { telegramRecipients: void 0 },
      ...cleanCustom ? { customName: cleanCustom } : {},
      ...tgMeta ? { tgMeta } : {},
      ...stagedSb ? {
        torrentEngine: "seedbox",
        torrentInfoHash: stagedSb.hash,
        seedboxHash: stagedSb.hash,
        seedboxOwned: stagedSb.seedboxOwned,
        seedboxCleanup: stagedSb.seedboxOwned ? stagedSb.isPrivate ? appSettings.seedboxDefaultPrivateCleanup : appSettings.seedboxDefaultPublicCleanup : "keep_seeding",
        seedboxSavePath: stagedSb.savePath,
        ...isDeferredSb ? {
          seedboxDeferred: true,
          seedboxDeferredMaxParallel: maxParallel,
          seedboxPublicAutoUpload: stagedSb.publicAutoUpload,
          seedboxInitialUpLimitBytes: stagedSb.initialUpLimitBytes
        } : { seedboxDeferred: false }
      } : {}
    };
    const title = (cleanCustom || item.title || filenameFromUrl(item.source_url)).trim().slice(0, 160);
    const jobId = randomId("j");
    const hashInput = item.file_unique_id ? `tg:uniq:${item.file_unique_id}` : item.source_url;
    const urlHash = await sha256Hex(hashInput);
    await env.DB.prepare(
      `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
       progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
       selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
    ).bind(
      jobId,
      batchId,
      title,
      item.source_url,
      urlHash,
      item.source_type,
      initStatus,
      initStage,
      initProgress,
      opts.presetId || "custom",
      opts.presetName || "Custom",
      JSON.stringify(itemConfig),
      albumId,
      albumName,
      albumUrl,
      item.inspection_id || null,
      item.size_bytes ?? null,
      delivery,
      jobVisibility,
      ts,
      ts
    ).run();
    const enc = await encryptPayloadAesGcm(
      {
        job_id: jobId,
        title,
        source_url: item.source_url,
        source_type: item.source_type,
        config: itemConfig,
        file_names: null,
        cookies: opts.cookies?.trim() || null,
        selected_files: null,
        inspection_id: item.inspection_id || null,
        known_size_bytes: item.size_bytes ?? null,
        album_id: albumId,
        album_name: albumName,
        album_url: albumUrl,
        delivery,
        tg_meta: tgMeta || null,
        ...explicitRecipients ? { telegram_recipients: explicitRecipients } : {},
        bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
        ...stagedSb && runnerSeedbox ? {
          seedbox: {
            ...runnerSeedbox,
            tracker_tier: stagedSb.trackerTier,
            public_auto_upload: stagedSb.publicAutoUpload,
            initial_up_limit_bytes: stagedSb.initialUpLimitBytes
          }
        } : {}
      },
      env.PAYLOAD_SECRET
    );
    await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(jobId, "job", enc, ts).run();
    await env.DB.prepare("UPDATE telegram_inbox SET status = 'dispatched', job_id = ? WHERE id = ?").bind(jobId, item.id).run();
    createdJobIds.push(jobId);
    if (isDeferredSb) {
      deferredJobIds.push(jobId);
    } else {
      immediateJobIds.push(jobId);
    }
    titles.push(title);
  }
  if (immediateJobIds.length > 0) {
    try {
      const dispatched = await dispatchCompressWorkflow(env, immediateJobIds, Math.min(maxParallel, immediateJobIds.length));
      await saveDispatchedRunInfo(env, immediateJobIds, dispatched);
      await logActivity(env, {
        level: "ok",
        category: "telegram",
        action: "telegram.dispatch",
        message: `Dispatched ${immediateJobIds.length} Telegram inbox job${immediateJobIds.length === 1 ? "" : "s"} (cap ${Math.min(maxParallel, immediateJobIds.length)}\xD7)${deferredJobIds.length > 0 ? ` \xB7 ${deferredJobIds.length} waiting on Seedbox` : ""}`,
        entityId: batchId || immediateJobIds[0] || null,
        visibility: jobVisibility,
        details: { count: immediateJobIds.length, deferred: deferredJobIds.length, maxParallel: Math.min(maxParallel, immediateJobIds.length), runId: dispatched.runId }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "GitHub workflow dispatch failed";
      for (const jid of immediateJobIds) {
        await env.DB.prepare(
          "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?"
        ).bind(msg, nowIso(), nowIso(), jid).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jid).run();
      }
      await logActivity(env, {
        level: "err",
        category: "github",
        action: "telegram.dispatch_failed",
        message: `Telegram dispatch failed (${immediateJobIds.length} job(s)): ${msg}`,
        entityId: batchId || immediateJobIds[0] || null,
        visibility: jobVisibility
      });
      throw new Error(msg);
    }
  } else if (deferredJobIds.length > 0) {
    await logActivity(env, {
      level: "info",
      category: "seedbox",
      action: "seedbox.deferred",
      message: `Staged ${deferredJobIds.length} Telegram torrent${deferredJobIds.length === 1 ? "" : "s"} on Seedbox \u2014 GitHub runner will auto-start at 100%`,
      entityId: batchId || deferredJobIds[0] || null,
      visibility: jobVisibility,
      details: { deferred: deferredJobIds.length }
    });
  }
  if (createdAlbum && opts.rememberCreatedAlbumInBot && opts.albumMode === "create_new") {
    const st = await getBotState(env, opts.chatId, opts.isOwner !== false);
    st.albumMode = "existing";
    st.albumId = String(createdAlbum.id);
    st.albumName = createdAlbum.name;
    st.albumUrl = createdAlbum.url;
    st.newAlbumName = "";
    const entry = {
      id: String(createdAlbum.id),
      name: createdAlbum.name,
      url: createdAlbum.url,
      uploads: 0,
      public: Boolean(opts.newAlbumPublic)
    };
    st.albumCache = [entry, ...st.albumCache.filter((a) => a.id !== entry.id)];
    st.albumCacheAt = Date.now();
    await saveBotState(env, st);
  }
  return {
    jobIds: createdJobIds,
    batchId,
    album: albumId ? { id: albumId, name: albumName || `Album #${albumId}`, url: albumUrl || "" } : null,
    createdAlbum,
    titles
  };
}
async function removeDuplicateInboxItems(env, chatId) {
  await ensureTelegramInboxTable(env);
  const res = await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id = ? AND is_duplicate = 1"
  ).bind(String(chatId)).run();
  return Number(res.meta?.changes || 0);
}
async function countActiveJobs(env, allowPrivate = true) {
  const visAnd = allowPrivate ? "" : "AND COALESCE(visibility, 'shared') = 'shared'";
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM jobs WHERE status NOT IN ('completed','failed','cancelled') ${visAnd}`
  ).first();
  return Number(row?.n || 0);
}
function buildMainPanel(items, state, allPresets, notice, activeJobCount = 0) {
  const { preset, config, tuned } = resolveEffectiveConfig(state, allPresets);
  const dupCount = items.filter((it) => it.is_duplicate).length;
  const lines = [];
  lines.push(`\u{1F3AC} <b>Squash Inbox</b>${items.length ? ` \xB7 <b>${items.length}</b> queued` : " \xB7 <i>empty</i>"}`);
  if (notice) lines.push(`<i>${escHtml(notice)}</i>`);
  lines.push("");
  if (items.length === 0) {
    lines.push("Forward/send any <b>video</b> (up to 2 GB free / 4 GB Premium), <b>.torrent</b>, or paste <b>URLs</b> (Gofile, Pixeldrain, yt-dlp, direct).");
    lines.push("<i>Tip: Multi-select &amp; forward as many videos as you want \u2014 Squash silently reacts \u{1F44D} (\u{1F501} on duplicates) and posts one Start panel at the bottom once your batch lands.</i>");
  } else {
    let totalBytes = 0;
    let totalEstOut = 0;
    let totalEstMin = 0;
    let haveEstCount = 0;
    const maxVisible = items.length > 10 ? 8 : 10;
    const shown = items.slice(0, maxVisible);
    shown.forEach((it, idx) => {
      const icon = it.is_duplicate ? "\u{1F501}" : it.kind === "media" ? "\u{1F4F9}" : it.source_type === "torrent" || it.source_type === "magnet" ? "\u{1F9F2}" : "\u{1F517}";
      const label = it.custom_name ? `<b>${escHtml(trunc(it.custom_name, 30))}</b> \u270F\uFE0F` : escHtml(trunc(it.title, 34));
      const metaParts = [];
      if (it.size_bytes) {
        metaParts.push(fmtSize(it.size_bytes));
        totalBytes += it.size_bytes;
      }
      if (it.duration_sec) {
        metaParts.push(fmtDur(it.duration_sec));
        totalEstOut += estimateOutputSizeBytes(config, it.duration_sec);
        totalEstMin += estimateEncodeMinutes(config, it.duration_sec, 4);
        haveEstCount++;
      }
      if (it.is_duplicate) metaParts.push("dup");
      const meta = metaParts.length ? ` <code>[${metaParts.join(" \xB7 ")}]</code>` : "";
      lines.push(`${idx + 1}. ${icon} ${label}${meta}`);
    });
    if (items.length > shown.length) {
      for (const it of items.slice(shown.length)) {
        if (it.size_bytes) totalBytes += it.size_bytes;
        if (it.duration_sec) {
          totalEstOut += estimateOutputSizeBytes(config, it.duration_sec);
          totalEstMin += estimateEncodeMinutes(config, it.duration_sec, 4);
          haveEstCount++;
        }
      }
      lines.push(`<i>\u2026and ${items.length - shown.length} more queued (tap \u270F\uFE0F Items to browse/rename)</i>`);
    }
    const totParts = [];
    if (totalBytes > 0) totParts.push(`In: <b>${fmtSize(totalBytes)}</b>`);
    if (haveEstCount > 0 && totalEstOut > 0) {
      totParts.push(`Est out: <b>~${fmtSize(totalEstOut)}</b>`);
      const effPar = Math.min(MAX_PARALLEL_RUNNERS, items.length);
      const wallEst = Math.max(1, Math.ceil(totalEstMin / Math.max(1, effPar)));
      totParts.push(`~${wallEst}m wall`);
    }
    if (dupCount > 0) totParts.push(`\u26A0\uFE0F <b>${dupCount} dup${dupCount === 1 ? "" : "s"}</b>`);
    if (totParts.length) lines.push(`
\u{1F4E6} ${totParts.join(" \xB7 ")}`);
  }
  lines.push("");
  lines.push(`\u{1F39B} <b>${escHtml(preset.name)}</b>${tuned ? " <i>(tuned)</i>" : ""}`);
  lines.push(`<code>${escHtml(summarizeShortConfig(config))}</code>`);
  lines.push(`\u{1F5C2} Album: ${albumSummaryText(state)}`);
  const overflowCount = Math.max(0, items.length - MAX_PARALLEL_RUNNERS);
  const isOwnerState = !state.stateKey || state.stateKey === BOT_STATE_KEY;
  const effVis = isOwnerState ? state.visibility === "shared" ? "shared" : "private" : "shared";
  lines.push(
    `\u{1F4E4} Dest: <b>${deliveryBadge(state.delivery)}</b> \xB7 \u26A1 <b>Max (${MAX_PARALLEL_RUNNERS}) runners</b>${overflowCount > 0 ? ` <i>(+${overflowCount} auto-queued)</i>` : ""}${state.autoStart ? " \xB7 \u{1F680} <b>Auto-start ON</b>" : ""}`
  );
  if (isOwnerState) {
    lines.push(
      `\u{1F441} History: <b>${effVis === "private" ? "\u{1F512} Private (Owner only)" : "\u{1F465} Shared"}</b>`
    );
  }
  const kb = [];
  if (items.length > 0) {
    const startLabel = items.length === 1 ? "\u25B6\uFE0F Start Compression (1 item)" : `\u25B6\uFE0F Start Batch (${items.length} items)`;
    kb.push([{ text: startLabel, callback_data: "p:go" }]);
    if (dupCount > 0) {
      kb.push([
        {
          text: `\u{1F9F9} Remove ${dupCount} Duplicate${dupCount === 1 ? "" : "s"}`,
          callback_data: "p:rmdups"
        }
      ]);
    }
  }
  kb.push([
    { text: "\u{1F4C1} Album", callback_data: "p:alb:0" },
    { text: "\u{1F39B} Preset", callback_data: "p:pre:0" },
    { text: "\u2699\uFE0F Tune", callback_data: "p:tune" }
  ]);
  const row3 = [
    { text: `\u{1F4E4} ${state.delivery === "both" ? "Both" : state.delivery === "telegram" ? "Telegram" : "Bunkr"}`, callback_data: "p:dest" }
  ];
  if (isOwnerState) {
    row3.push({ text: effVis === "private" ? "\u{1F512} Private" : "\u{1F465} Shared", callback_data: "p:vis" });
  }
  if (items.length > 0) {
    row3.push({ text: `\u270F\uFE0F Items (${items.length})`, callback_data: "p:items:0" });
    row3.push({ text: "\u{1F5D1} Clear", callback_data: items.length > 1 ? "p:clr" : "p:clr:ok" });
  } else {
    row3.push({ text: "\u{1F504} Sync Web", callback_data: "p:sync" });
  }
  kb.push(row3);
  kb.push([
    { text: activeJobCount > 0 ? `\u{1F4CA} Live Jobs (${activeJobCount})` : "\u{1F4CA} Live Jobs", callback_data: "p:stat" },
    { text: "\u{1F4DC} Recent", callback_data: "p:recent" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildAlbumMenu(state, albums, page, errMsg) {
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = albums.slice(p * perPage, (p + 1) * perPage);
  const lines = [
    "\u{1F4C1} <b>Bunkr Album Settings</b>",
    `Current: ${albumSummaryText(state)}`,
    `New album visibility: <b>${state.newAlbumPublic ? "\u{1F310} Public" : "\u{1F512} Private"}</b>`
  ];
  if (state.delivery === "telegram") {
    lines.push("<i>Note: Delivery is currently Telegram-only. Switch Dest to Bunkr or Both to upload here.</i>");
  }
  if (errMsg) lines.push(`\u26A0\uFE0F <i>${escHtml(errMsg)}</i>`);
  if (albums.length > 0) {
    lines.push(`
Pick an existing album (${albums.length} total \xB7 page ${p + 1}/${totalPages}):`);
  } else {
    lines.push("\n<i>No existing Bunkr albums found yet.</i>");
  }
  const kb = [
    [
      { text: `${state.albumMode === "none" ? "\u2713 " : ""}\u{1F6AB} No Album`, callback_data: "p:aset:none" },
      { text: `${state.albumMode === "auto_per_batch" ? "\u2713 " : ""}\u2728 Auto / Batch`, callback_data: "p:aset:auto" }
    ],
    [
      { text: `${state.albumMode === "create_new" ? "\u2713 " : ""}\u2795 New Album`, callback_data: "p:aset:new" },
      { text: state.newAlbumPublic ? "\u{1F310} New: Public" : "\u{1F512} New: Private", callback_data: "p:aset:pub" }
    ]
  ];
  for (const a of slice) {
    const active = state.albumMode === "existing" && state.albumId === a.id;
    const count = typeof a.uploads === "number" ? ` (${a.uploads})` : "";
    const vis = a.public === false ? " \u{1F512}" : "";
    kb.push([
      {
        text: `${active ? "\u2713 " : "\u{1F4C1} "}${trunc(a.name, 34)}${count}${vis}`,
        callback_data: `p:aset:id:${a.id}`
      }
    ]);
  }
  if (totalPages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:alb:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:alb:${p}` });
    if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:alb:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    { text: "\u{1F504} Refresh List", callback_data: "p:albref" },
    { text: "\u2B05 Back to Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildPresetMenu(state, allPresets, page) {
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(allPresets.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = allPresets.slice(p * perPage, (p + 1) * perPage);
  const current = allPresets.find((x) => x.id === state.presetId) || BUILTIN_PRESETS[0];
  const lines = [
    "\u{1F39B} <b>Encoder Preset</b>",
    `Active: <b>${escHtml(current.name)}</b>`,
    `<i>${escHtml(current.description)}</i>`,
    "\nSelecting a preset resets manual /tune overrides."
  ];
  const kb = [];
  for (let i = 0; i < slice.length; i++) {
    const pr = slice[i];
    const absIdx = p * perPage + i;
    const isSel = pr.id === state.presetId;
    const cb = pr.id.length <= 48 ? `p:pset:${pr.id}` : `p:pseti:${absIdx}`;
    kb.push([
      {
        text: `${isSel ? "\u2713 " : ""}${trunc(pr.name, 26)} \xB7 ${pr.estLabel || pr.badge}`,
        callback_data: cb
      }
    ]);
  }
  if (totalPages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:pre:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:pre:${p}` });
    if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:pre:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    { text: "\u2699\uFE0F Tune Settings", callback_data: "p:tune" },
    { text: "\u2B05 Back to Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildTuneMenu(state, allPresets) {
  const { preset, config, tuned } = resolveEffectiveConfig(state, allPresets);
  const isAv1 = config.videoCodec === "libsvtav1";
  const hasVideoEnc = config.videoCodec !== "none" && config.videoCodec !== "copy";
  const lines = [
    "\u2699\uFE0F <b>Quick Encoder Tuning</b>",
    `Base preset: <b>${escHtml(preset.name)}</b>${tuned ? " <i>(overrides active)</i>" : ""}`,
    `<code>${escHtml(summarizeShortConfig(config))}</code>`,
    "",
    `\u26A1 Parallel runners: <b>Max 100% (${MAX_PARALLEL_RUNNERS})</b> <i>(overflow auto-queued)</i>`,
    `\u{1F680} Auto-start single sends: <b>${state.autoStart ? "ON" : "OFF"}</b>`,
    "<i>Lower CRF = sharper & bigger. Higher CRF = smaller.</i>"
  ];
  const kb = [];
  if (hasVideoEnc) {
    kb.push([
      { text: "\u22124", callback_data: "p:tc:-4" },
      { text: "\u22122", callback_data: "p:tc:-2" },
      { text: `CRF ${config.crf} \u270F\uFE0F`, callback_data: "p:tcin" },
      { text: "+2", callback_data: "p:tc:2" },
      { text: "+4", callback_data: "p:tc:4" }
    ]);
    const speeds = isAv1 ? ["4", "5", "6", "8"] : ["slow", "medium", "fast", "veryfast"];
    kb.push(
      speeds.map((sp) => ({
        text: `${String(config.encoderPreset) === sp ? "\u2713 " : ""}${isAv1 ? `P${sp}` : sp}`,
        callback_data: `p:tsp:${sp}`
      }))
    );
    kb.push(
      ["source", "1080", "720"].map((r) => ({
        text: `${config.maxResolution === r ? "\u2713 " : ""}${r === "source" ? "Orig res" : `\u2264${r}p`}`,
        callback_data: `p:tres:${r}`
      }))
    );
  }
  kb.push([
    { text: `${config.audioCodec === "copy" ? "\u2713 " : ""}\u{1F50A} Copy`, callback_data: "p:ta:copy" },
    { text: `${config.audioCodec === "aac" && config.audioBitrateKbps === 192 ? "\u2713 " : ""}AAC 192k`, callback_data: "p:ta:aac_192" },
    { text: `${config.audioCodec === "libopus" && config.audioBitrateKbps === 128 ? "\u2713 " : ""}Opus 128k`, callback_data: "p:ta:opus_128" }
  ]);
  if (isAv1) {
    const fgNow = Number(config.av1FilmGrain || 0);
    kb.push(
      [0, 4, 6, 8, 12].map((fg) => ({
        text: `${fgNow === fg ? "\u2713 " : ""}${fg === 0 ? "Grain Off" : `fg${fg}`}`,
        callback_data: `p:tfg:${fg}`
      }))
    );
  }
  kb.push([
    { text: `\u{1F680} Auto-start: ${state.autoStart ? "ON" : "OFF"}`, callback_data: "p:tauto" },
    ...tuned ? [{ text: "\u21A9 Reset overrides", callback_data: "p:trst" }] : []
  ]);
  kb.push([{ text: "\u2B05 Back to Inbox", callback_data: "p:main" }]);
  return { text: lines.join("\n"), keyboard: kb };
}
function buildDeliveryMenu(state) {
  const lines = [
    "\u{1F4E4} <b>Output Delivery Destination</b>",
    `Current: <b>${deliveryBadge(state.delivery)}</b>`,
    "",
    "\u2022 <b>\u2601\uFE0F Bunkr only</b> \u2014 Uploads to your selected Bunkr album and replies here with the link.",
    "\u2022 <b>\u{1F4E8} Telegram only</b> \u2014 Uploads the compressed video straight into this chat (up to 2 GB, with inline preview & thumbnail).",
    "\u2022 <b>\u2601\uFE0F+\u{1F4E8} Both</b> \u2014 Uploads to Bunkr AND sends the compressed video back here."
  ];
  return {
    text: lines.join("\n"),
    keyboard: [
      [{ text: `${state.delivery === "bunkr" ? "\u2713 " : ""}\u2601\uFE0F Bunkr only`, callback_data: "p:dset:bunkr" }],
      [{ text: `${state.delivery === "telegram" ? "\u2713 " : ""}\u{1F4E8} Telegram only (\u22642 GB)`, callback_data: "p:dset:telegram" }],
      [{ text: `${state.delivery === "both" ? "\u2713 " : ""}\u2601\uFE0F+\u{1F4E8} Both Bunkr & Telegram`, callback_data: "p:dset:both" }],
      [{ text: "\u2B05 Back to Inbox", callback_data: "p:main" }]
    ]
  };
}
function buildItemsMenu(items, page) {
  const perPage = 4;
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = items.slice(p * perPage, (p + 1) * perPage);
  const lines = [`\u270F\uFE0F <b>Manage Queued Items</b> (${items.length} total \xB7 page ${p + 1}/${totalPages})`, ""];
  if (!slice.length) {
    lines.push("<i>Inbox is empty.</i>");
  } else {
    slice.forEach((it, idx) => {
      const n = p * perPage + idx + 1;
      lines.push(
        `<b>${n}.</b> ${escHtml(trunc(it.title, 44))}${it.size_bytes ? ` <code>[${fmtSize(it.size_bytes)}]</code>` : ""}` + (it.custom_name ? `
   \u21B3 Rename: <b>${escHtml(trunc(it.custom_name, 42))}</b>` : "") + (it.is_duplicate ? `
   \u21B3 \u26A0\uFE0F Already compressed before` : "")
      );
    });
  }
  lines.push("\n<i>Tip: You can also reply directly to any video message to rename it.</i>");
  const kb = [];
  slice.forEach((it, idx) => {
    const n = p * perPage + idx + 1;
    kb.push([
      { text: `\u270F\uFE0F Rename #${n}`, callback_data: `p:ren:${it.id}` },
      { text: `\u26A1 Run #${n}`, callback_data: `p:run1:${it.id}` },
      { text: `\u274C #${n}`, callback_data: `p:rm:${it.id}` }
    ]);
  });
  if (totalPages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:items:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:items:${p}` });
    if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:items:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    ...items.length > 0 ? [{ text: "\u{1F5D1} Clear All", callback_data: "p:clr" }] : [],
    { text: "\u2B05 Back to Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
async function buildStatusView(env, allowPrivate = true) {
  const visAnd = allowPrivate ? "" : "AND COALESCE(visibility, 'shared') = 'shared'";
  const visAndJ = allowPrivate ? "" : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const visAndJ2 = allowPrivate ? "" : "AND COALESCE(j2.visibility, 'shared') = 'shared'";
  const { results: allActive } = await env.DB.prepare(
    `SELECT id, title, status, stage_label, progress_pct, speed_text, eta_sec, album_name, input_size_bytes
     FROM jobs
     WHERE status NOT IN ('completed','failed','cancelled') ${visAnd}
     ORDER BY progress_pct DESC, created_at ASC LIMIT 60`
  ).all();
  const cutoff48h = new Date(Date.now() - 48 * 36e5).toISOString();
  const { results: recentFailed } = await env.DB.prepare(
    `SELECT j.id, j.title, j.error_message, j.completed_at
     FROM jobs j
     WHERE j.status = 'failed'
       AND j.created_at >= ?
       ${visAndJ}
       AND NOT EXISTS (
         SELECT 1 FROM jobs j2
         WHERE j2.source_url_hash = j.source_url_hash
           ${visAndJ2}
           AND j2.status NOT IN ('failed','cancelled')
       )
     ORDER BY j.updated_at DESC LIMIT 20`
  ).bind(cutoff48h).all();
  const active = allActive || [];
  const hhmmss = (/* @__PURE__ */ new Date()).toISOString().slice(11, 19);
  const lines = [`\u{1F4CA} <b>Live Squash Status</b> \xB7 <code>${hhmmss} UTC</code>`, ""];
  const kb = [];
  if (!active.length) {
    lines.push("\u2705 <i>No active jobs running right now.</i>");
  } else {
    let nUp = 0;
    let nEnc = 0;
    let nDl = 0;
    let nWait = 0;
    for (const j of active) {
      const st = String(j.status || "");
      const lbl = String(j.stage_label || "").toLowerCase();
      if (st === "uploading") nUp++;
      else if (st === "encoding" || st === "splitting" || st === "probing") nEnc++;
      else if (st === "downloading" && !lbl.includes("waiting")) nDl++;
      else nWait++;
    }
    const pills = [
      nUp ? `\u2601\uFE0F ${nUp} uploading` : "",
      nEnc ? `\u{1F3AC} ${nEnc} encoding` : "",
      nDl ? `\u2B07\uFE0F ${nDl} downloading` : "",
      nWait ? `\u23F3 ${nWait} waiting` : ""
    ].filter(Boolean);
    lines.push(`<b>\u26A1 ${active.length} Active</b>${pills.length ? ` \xB7 ${pills.join(" \xB7 ")}` : ""}`);
    const stageRank = (j) => {
      const st = String(j.status || "");
      const lbl = String(j.stage_label || "").toLowerCase();
      if (st === "uploading") return 5;
      if (st === "encoding" || st === "splitting") return 4;
      if (st === "probing") return 3;
      if (st === "downloading" && !lbl.includes("waiting")) return 2;
      return 1;
    };
    const sorted = [...active].sort((a, b) => stageRank(b) - stageRank(a) || Number(b.progress_pct || 0) - Number(a.progress_pct || 0));
    const shown = sorted.slice(0, 8);
    for (const j of shown) {
      const st = String(j.status || "");
      const lbl = String(j.stage_label || "");
      const isQuantStage = st === "downloading" || st === "encoding" || st === "uploading";
      const mStagePct = isQuantStage ? lbl.match(/\((\d+(?:\.\d+)?)%\)/) || lbl.match(/(?:Downloading|Stalled at|at)\s+(\d+(?:\.\d+)?)%/i) : null;
      const stagePct = mStagePct ? Math.max(0, Math.min(100, Number(mStagePct[1]))) : null;
      const shortStage = lbl.toLowerCase().includes("waiting") ? "waiting slot" : st === "downloading" && /^[^:]+:\s*(Downloading|Fetching|Checking|Stalled|Waiting|Connecting)/i.test(lbl) && !/Pulling from/i.test(lbl) ? "seedbox" : st;
      const spd = j.speed_text ? ` \xB7 ${j.speed_text}` : "";
      const eta = j.eta_sec ? ` \xB7 ETA ${fmtDur(Number(j.eta_sec))}` : "";
      const alb = j.album_name ? ` \xB7 \u{1F4C1} ${escHtml(trunc(String(j.album_name), 18))}` : "";
      const barPart = stagePct !== null ? `<code>[${fmtBar(stagePct)}] ${stagePct.toFixed(0)}%</code> ` : "<code>[\xB7\xB7\xB7\xB7\xB7\xB7\xB7\xB7\xB7\xB7]</code> ";
      lines.push(
        `\u2022 <b>${escHtml(trunc(String(j.title), 34))}</b>
  ${barPart}${escHtml(shortStage)}${escHtml(spd)}${escHtml(eta)}${alb}`
      );
      const jid = String(j.id);
      if (kb.length < 3) {
        kb.push([
          { text: `\u{1F4C1} Move: ${trunc(String(j.title), 14)}`, callback_data: `p:move:${jid}:0` },
          { text: "\u{1F6D1} Cancel", callback_data: `p:cancel:${jid}` }
        ]);
      }
    }
    if (sorted.length > shown.length) {
      lines.push(`<i>\u2026and ${sorted.length - shown.length} more active/waiting</i>`);
    }
    if (active.length > 1) {
      kb.push([
        { text: `\u{1F4C1} Move All (${active.length}) Album`, callback_data: "p:moveall:0" },
        { text: `\u{1F6D1} Cancel All (${active.length})`, callback_data: "p:canall" }
      ]);
    }
  }
  if (recentFailed?.length) {
    lines.push(`
<b>Failed (${recentFailed.length}):</b>`);
    const shownFailed = recentFailed.slice(0, 4);
    for (const f of shownFailed) {
      lines.push(
        `\u2022 \u274C <b>${escHtml(trunc(String(f.title), 34))}</b> \u2014 <i>${escHtml(trunc(String(f.error_message || "error"), 65))}</i>`
      );
      if (recentFailed.length <= 3) {
        kb.push([{ text: `\u{1F501} Retry: ${trunc(String(f.title), 26)}`, callback_data: `retry:${String(f.id)}` }]);
      }
    }
    if (recentFailed.length > shownFailed.length) {
      lines.push(`<i>\u2026and ${recentFailed.length - shownFailed.length} more failed job(s)</i>`);
    }
    if (recentFailed.length > 1) {
      kb.push([{ text: `\u{1F501} Retry All Failed (${recentFailed.length})`, callback_data: "p:retryfail" }]);
    }
  }
  kb.push([
    { text: "\u{1F504} Refresh", callback_data: "p:stat" },
    ...allowPrivate ? [{ text: "\u{1F9F9} Clean GH Runs", callback_data: "p:clean" }] : [],
    { text: "\u2B05 Inbox", callback_data: "p:main" }
  ]);
  return { text: lines.join("\n"), keyboard: kb };
}
async function buildRecentView(env, allowPrivate = true) {
  const visAnd = allowPrivate ? "" : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const { results } = await env.DB.prepare(
    `SELECT j.id, j.title, j.input_size_bytes, j.output_size_bytes, j.album_name, j.album_url, j.destination,
            (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.status = 'completed' ${visAnd}
     ORDER BY j.completed_at DESC LIMIT 8`
  ).all();
  const settings = await getAppSettings(env);
  const stats = await getDashboardStats(env, settings.monthlyMinuteBudget, allowPrivate ? "all" : "shared");
  const lines = [
    `\u{1F4DC} <b>Recent Completed</b> \xB7 Total saved: <b>${fmtSize(stats.totalSavedBytes)}</b> (${stats.savedPct}%)`,
    ""
  ];
  if (!results?.length) {
    lines.push("<i>No completed jobs yet.</i>");
  } else {
    results.forEach((r, i) => {
      const inp = Number(r.input_size_bytes || 0);
      const out = Number(r.output_size_bytes || 0);
      const pct = inp > 0 && out > 0 ? ` (\u2212${((inp - out) / inp * 100).toFixed(0)}%)` : "";
      const url = formatBunkrAlbumUrl(String(r.first_url || r.album_url || ""));
      const hasHttp = /^https?:\/\//i.test(url);
      const titleHtml = hasHttp ? `<a href="${escHtml(url)}">${escHtml(trunc(String(r.title), 36))}</a>` : escHtml(trunc(String(r.title), 36));
      const destTag = r.destination === "telegram" ? " \u{1F4E8}" : r.destination === "both" ? " \u2601\uFE0F\u{1F4E8}" : "";
      lines.push(`${i + 1}. ${titleHtml}${destTag}
   <code>${fmtSize(inp)} \u2192 ${fmtSize(out)}${pct}</code>`);
    });
  }
  return {
    text: lines.join("\n"),
    keyboard: [
      [
        { text: "\u{1F4CA} Live Jobs", callback_data: "p:stat" },
        { text: "\u2B05 Inbox", callback_data: "p:main" }
      ]
    ]
  };
}
async function buildSeedboxView(env, page = 0) {
  const settings = await getAppSettings(env).catch(() => null);
  const health = await getSeedboxHealth(env, { timeoutMs: 3e3, settings: settings || void 0 });
  if (!health.ok) {
    return {
      ok: false,
      text: "Seedbox is currently unavailable.",
      keyboard: [[{ text: "\u2B05 Inbox", callback_data: "p:main" }]]
    };
  }
  const torrents = await listSeedboxTorrents(env, 5e3).catch(() => []);
  const label = health.label || "Seedbox";
  const freeTxt = fmtSize(health.freeDiskBytes ?? 0);
  const totTxt = fmtSize(health.totalDiskBytes ?? 0);
  const safeTxt = fmtSize(health.effectiveFreeBytes ?? health.freeDiskBytes ?? 0);
  const upTxt = fmtSize(health.cycleUpBytes ?? 0);
  const quotaTxt = fmtSize(health.cycleQuotaBytes ?? 0);
  const quotaPct = health.cycleQuotaBytes && health.cycleQuotaBytes > 0 ? Math.round((health.cycleUpBytes || 0) / health.cycleQuotaBytes * 100) : 0;
  const perPage = 5;
  const totalPages = Math.max(1, Math.ceil(torrents.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = torrents.slice(p * perPage, (p + 1) * perPage);
  const lines = [
    `\u26A1 <b>${escHtml(label)} Seedbox</b>`,
    `\u{1F4BE} Free: <b>${freeTxt}</b> / ${totTxt} <i>(safe ${safeTxt})</i>`,
    `\u{1F4E4} Est. cycle: <b>${upTxt}</b> / ${quotaTxt} (${quotaPct}%) \xB7 ${torrents.length} torrent${torrents.length === 1 ? "" : "s"}`,
    ""
  ];
  const kb = [];
  if (!slice.length) {
    lines.push("<i>No torrents currently in qBittorrent.</i>");
  } else {
    slice.forEach((t, idx) => {
      const n = p * perPage + idx + 1;
      const pct = Math.round((t.progress || 0) * 100);
      const badge = pct >= 100 ? "\u2705" : "\u23F3";
      const priv = t.isPrivate ? " \u{1F512}" : "";
      lines.push(
        `${n}. ${badge} <b>${escHtml(trunc(t.name, 42))}</b>${priv}
   <code>${fmtSize(t.sizeBytes)} \xB7 ${pct}% \xB7 ${t.ratio.toFixed(2)}\xD7</code>`
      );
      const h16 = t.hash.slice(0, 16);
      kb.push([
        { text: `\u2795 #${n} Queue`, callback_data: `p:sbq:${h16}` },
        { text: `\u{1F680} #${n} Compress`, callback_data: `p:sbrun:${h16}` }
      ]);
    });
  }
  if (totalPages > 1) {
    const nav = [];
    if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:sb:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:sb:${p}` });
    if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:sb:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    { text: "\u{1F504} Refresh", callback_data: `p:sb:${p}` },
    { text: "\u2B05 Inbox", callback_data: "p:main" }
  ]);
  return { ok: true, text: lines.join("\n"), keyboard: kb };
}
function panelTrackKey(chatId) {
  return `telegram_panel:${chatId}`;
}
async function clearTrackedPanel(env, chatId) {
  const key = panelTrackKey(chatId);
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(key).first();
  const prev = row ? safeJsonParse(row.value_json, {}).panelMessageId ?? null : null;
  await env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(key).run();
  return typeof prev === "number" && prev > 0 ? prev : null;
}
async function claimLatestPanel(env, chatId, newPanelId, fallbackPrevId) {
  const key = panelTrackKey(chatId);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, '{"panelMessageId":0}', datetime('now'))`
  ).bind(key).run();
  const toDelete = /* @__PURE__ */ new Set();
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(key).first();
    const curId = Number(safeJsonParse(row?.value_json, {}).panelMessageId || 0);
    if (curId >= newPanelId) {
      return { kept: false, toDelete: [newPanelId] };
    }
    const upd = await env.DB.prepare(
      `UPDATE settings SET value_json = ?, updated_at = ?
       WHERE key = ? AND CAST(COALESCE(json_extract(value_json, '$.panelMessageId'), 0) AS INTEGER) = ?`
    ).bind(JSON.stringify({ panelMessageId: newPanelId }), nowIso(), key, curId).run();
    if (Number(upd.meta?.changes || 0) > 0) {
      if (curId > 0 && curId !== newPanelId) toDelete.add(curId);
      if (fallbackPrevId && fallbackPrevId > 0 && fallbackPrevId !== newPanelId) toDelete.add(fallbackPrevId);
      return { kept: true, toDelete: Array.from(toDelete) };
    }
  }
  return { kept: false, toDelete: [newPanelId] };
}
async function waitForBurstQuiet(env, chatId, myMessageId, opts) {
  const initialMs = opts.isBurstHint ? 1700 : 900;
  const requiredQuietMs = opts.isBurstHint ? 2100 : 900;
  await new Promise((r) => setTimeout(r, initialMs));
  for (let pass = 0; pass < 4; pass++) {
    const row = await env.DB.prepare(
      "SELECT MAX(message_id) AS max_mid, MAX(created_at) AS max_ts, COUNT(*) AS cnt FROM telegram_inbox WHERE chat_id = ? AND status = 'queued'"
    ).bind(chatId).first();
    const maxMid = Number(row?.max_mid || 0);
    if (opts.checkMaxAgainstSelf !== false && maxMid > myMessageId) {
      return true;
    }
    const cnt = Number(row?.cnt || 0);
    const quietNeed = cnt >= 2 || opts.isBurstHint ? Math.max(requiredQuietMs, 2e3) : requiredQuietMs;
    const latestMs = row?.max_ts ? Date.parse(row.max_ts) : 0;
    const elapsed = latestMs ? Date.now() - latestMs : quietNeed;
    if (elapsed >= quietNeed) {
      return false;
    }
    const waitMore = Math.max(250, Math.min(1800, quietNeed - elapsed + 150));
    await new Promise((r) => setTimeout(r, waitMore));
  }
  const last = await env.DB.prepare(
    "SELECT MAX(message_id) AS max_mid FROM telegram_inbox WHERE chat_id = ? AND status = 'queued'"
  ).bind(chatId).first();
  return opts.checkMaxAgainstSelf !== false && Number(last?.max_mid || 0) > myMessageId;
}
async function showOrEditPanel(env, botToken, chatId, state, view, opts) {
  const payloadBase = {
    chat_id: chatId,
    text: view.text.slice(0, 4050),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: view.keyboard }
  };
  const targetEditId = opts?.editMessageId ?? (!opts?.forceNew ? state.panelMessageId : null);
  if (targetEditId) {
    const edited = await tgApi(botToken, "editMessageText", {
      ...payloadBase,
      message_id: targetEditId
    });
    if (edited.ok || edited.description && edited.description.toLowerCase().includes("not modified")) {
      state.panelMessageId = targetEditId;
      state.lastPanelAt = Date.now();
      await saveBotState(env, state);
      await saveSettingKey(env, panelTrackKey(chatId), { panelMessageId: targetEditId }).catch(() => {
      });
      return;
    }
  }
  const fallbackPrevId = state.panelMessageId;
  const sent = await tgApi(botToken, "sendMessage", {
    ...payloadBase,
    ...opts?.silent ? { disable_notification: true } : {}
  });
  if (sent.ok && sent.result?.message_id) {
    const newId = sent.result.message_id;
    const claim = await claimLatestPanel(env, chatId, newId, fallbackPrevId);
    if (claim.kept) {
      state.panelMessageId = newId;
      state.lastPanelAt = Date.now();
      await saveBotState(env, state);
    }
    for (const delId of claim.toDelete) {
      await tgApi(botToken, "deleteMessage", { chat_id: chatId, message_id: delId }).catch(() => {
      });
    }
  }
}
function extractMediaFromMessage(msg) {
  if (msg.video) {
    const fn = msg.video.file_name || `tg_video_${msg.message_id}${extFromMime(msg.video.mime_type)}`;
    return { media: msg.video, mediaKind: "video", isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.animation) {
    const fn = msg.animation.file_name || `tg_anim_${msg.message_id}${extFromMime(msg.animation.mime_type)}`;
    return { media: msg.animation, mediaKind: "animation", isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.audio) {
    const fn = msg.audio.file_name || `tg_audio_${msg.message_id}${extFromMime(msg.audio.mime_type)}`;
    return { media: msg.audio, mediaKind: "audio", isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.document) {
    const rawName = msg.document.file_name || `tg_file_${msg.message_id}${extFromMime(msg.document.mime_type)}`;
    const ext = getFileExt(rawName);
    const mime = (msg.document.mime_type || "").toLowerCase();
    if (ext === ".torrent" || mime === "application/x-bittorrent") {
      return { media: msg.document, mediaKind: "document", isTorrent: true, isSupported: true, fileName: rawName };
    }
    const isVid = mime.startsWith("video/") || VIDEO_EXTENSIONS.has(ext);
    const isArc = ARCHIVE_EXTENSIONS.has(ext) || rawName.toLowerCase().endsWith(".tar.gz");
    const isAud = mime.startsWith("audio/") || AUDIO_EXTS.has(ext);
    return {
      media: msg.document,
      mediaKind: "document",
      isTorrent: false,
      isSupported: isVid || isArc || isAud,
      fileName: rawName
    };
  }
  return null;
}
function extractUrlsWithNames(text) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const pipeIdx = line.indexOf("|");
    if (pipeIdx > 8) {
      const left = line.slice(0, pipeIdx).trim();
      const right = line.slice(pipeIdx + 1).trim();
      if ((left.startsWith("magnet:?") || isAllowedHttpUrl(left)) && !seen.has(left)) {
        seen.add(left);
        out.push({ url: left, customName: right ? right.slice(0, 140) : null });
        continue;
      }
    }
    const matches = line.match(/(?:https?:\/\/[^\s<>"{}|\\^`[\]]+|magnet:\?[^\s]+)/gi);
    if (matches) {
      for (const m of matches) {
        const cleaned = m.replace(/[),.;]+$/, "");
        if ((cleaned.startsWith("magnet:?") || isAllowedHttpUrl(cleaned)) && !seen.has(cleaned)) {
          seen.add(cleaned);
          out.push({ url: cleaned, customName: null });
        }
      }
    }
  }
  return out.slice(0, 25);
}
async function checkDuplicate(env, hashInput, allowPrivate = true) {
  const hash = await sha256Hex(hashInput);
  const visAnd = allowPrivate ? "" : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const existing = await env.DB.prepare(
    `SELECT j.album_url,
            (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.source_url_hash = ? AND j.status = 'completed' ${visAnd}
     ORDER BY j.completed_at DESC LIMIT 1`
  ).bind(hash).first();
  if (existing) {
    return { isDup: true, url: formatBunkrAlbumUrl(existing.first_url || existing.album_url) || null };
  }
  return { isDup: false, url: null };
}
async function buildUsersView(env, realOwnerId) {
  const [users, authCfg] = await Promise.all([listTelegramAllowedUsers(env), getTelegramAuthConfig(env)]);
  const lines = [
    "\u{1F465} <b>Allowed Telegram Accounts</b>",
    `Password unlock in bot DM: <b>${authCfg.allowPasswordLogin ? "\u{1F513} ON" : "\u{1F512} OFF"}</b>`,
    "",
    `\u2022 <b>Owner:</b> <code>${escHtml(realOwnerId)}</code> <i>(permanent)</i>`
  ];
  const kb = [];
  if (!users.length) {
    lines.push("<i>No extra accounts added yet. Send the Squash password from another account, or add a User ID in Settings.</i>");
  } else {
    for (const u of users) {
      const via = u.addedVia === "password" ? "password" : "admin";
      lines.push(`\u2022 <b>${escHtml(formatAllowedUserDisplay(u))}</b> \xB7 <code>${escHtml(u.id)}</code> <i>(${via})</i>`);
      if (kb.length < 12) {
        kb.push([{ text: `\u{1F6AB} Revoke ${trunc(formatAllowedUserDisplay(u), 24)}`, callback_data: `u:rev:${u.id}` }]);
      }
    }
  }
  kb.push([
    {
      text: authCfg.allowPasswordLogin ? "\u{1F512} Disable Password Login" : "\u{1F513} Enable Password Login",
      callback_data: "u:pw"
    }
  ]);
  kb.push([{ text: "\u2B05 Back to Inbox", callback_data: "p:main" }]);
  return { text: lines.join("\n"), keyboard: kb };
}
async function getAuthAttempts(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(AUTH_ATTEMPTS_KEY).first();
  if (!row) return {};
  return safeJsonParse(row.value_json, {});
}
async function saveAuthAttempts(env, map) {
  const now = Date.now();
  const pruned = {};
  for (const [k, v] of Object.entries(map)) {
    if (v && (v.lockedUntil > now || v.count > 0)) {
      pruned[k] = v;
    }
  }
  const keys = Object.keys(pruned);
  if (keys.length > 200) {
    for (const k of keys.slice(0, keys.length - 200)) delete pruned[k];
  }
  await saveSettingKey(env, AUTH_ATTEMPTS_KEY, pruned);
}
async function handleUnauthorizedDm(env, botToken, realOwnerId, msg, hooks) {
  if (!msg.from || msg.from.is_bot) return;
  const uid = String(msg.from.id);
  const text = (msg.text || "").trim();
  const authCfg = await getTelegramAuthConfig(env);
  if (!authCfg.allowPasswordLogin) {
    if (text.startsWith("/start")) {
      await tgApi(botToken, "sendMessage", {
        chat_id: uid,
        text: `\u{1F512} <b>Private Squash Bot</b>
Password unlock is disabled. Share your Telegram User ID with the owner to request access:
<code>${escHtml(uid)}</code>`,
        parse_mode: "HTML"
      });
    }
    return;
  }
  const attempts = await getAuthAttempts(env);
  const rec = attempts[uid] || { count: 0, lockedUntil: 0 };
  const now = Date.now();
  if (rec.lockedUntil > now) {
    return;
  }
  if (!text || text.startsWith("/")) {
    await tgApi(botToken, "sendMessage", {
      chat_id: uid,
      text: [
        "\u{1F512} <b>Private Squash Bot</b>",
        "",
        "Send the <b>Squash password</b> to unlock permanent access for this account.",
        "",
        `<i>Or send this User ID to the owner so they can add you in Settings:</i>
<code>${escHtml(uid)}</code>`
      ].join("\n"),
      parse_mode: "HTML"
    });
    return;
  }
  await tgApi(botToken, "deleteMessage", { chat_id: uid, message_id: msg.message_id }).catch(() => {
  });
  const ok = env.APP_PASSWORD_HASH ? await verifyPassword(text, env.APP_PASSWORD_HASH) : false;
  if (!ok) {
    await new Promise((r) => setTimeout(r, 450));
    const nextCount = rec.count + 1;
    let lockedUntil = 0;
    let reply = "";
    if (nextCount >= 10) {
      lockedUntil = now + 24 * 60 * 6e4;
      reply = "\u{1F6AB} Too many wrong passwords. Locked for 24 hours.";
    } else if (nextCount >= 5) {
      lockedUntil = now + 30 * 6e4;
      reply = "\u{1F6AB} Too many wrong passwords. Locked for 30 minutes.";
    } else {
      const left = 5 - nextCount;
      reply = `\u274C Incorrect password. <b>${left}</b> attempt${left === 1 ? "" : "s"} left before cooldown.`;
    }
    attempts[uid] = { count: nextCount, lockedUntil };
    await saveAuthAttempts(env, attempts);
    await tgApi(botToken, "sendMessage", { chat_id: uid, text: reply, parse_mode: "HTML" });
    return;
  }
  if (attempts[uid]) {
    delete attempts[uid];
    await saveAuthAttempts(env, attempts);
  }
  await addTelegramAllowedUser(env, uid, {
    username: msg.from.username,
    firstName: msg.from.first_name,
    addedVia: "password"
  });
  const whoParts = [
    msg.from.first_name ? escHtml(msg.from.first_name) : "Telegram user",
    msg.from.username ? `(@${escHtml(msg.from.username)})` : ""
  ].filter(Boolean);
  await tgApi(botToken, "sendMessage", {
    chat_id: realOwnerId,
    text: `\u{1F513} <b>New Telegram account unlocked Squash</b>
\u2022 ${whoParts.join(" ")}
\u2022 ID: <code>${escHtml(uid)}</code>
\u2022 Method: password`,
    parse_mode: "HTML",
    reply_markup: {
      inline_keyboard: [
        [
          { text: "\u{1F6AB} Revoke Access", callback_data: `u:rev:${uid}` },
          { text: "\u{1F465} View Users", callback_data: "u:list" }
        ]
      ]
    }
  }).catch(() => {
  });
  const state = await getBotState(env, uid, false);
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  const items = await listTelegramInbox(env, uid);
  const view = buildMainPanel(items, state, allPresets, "\u2705 Unlocked! You now have permanent access to Squash Bot.");
  await showOrEditPanel(env, botToken, uid, state, view, { forceNew: true });
}
async function handleTelegramWebhook(env, request, hooks) {
  const { botToken, ownerId, webhookSecret } = await resolveTelegramCreds(env);
  if (!botToken || !ownerId || !webhookSecret) {
    return new Response(JSON.stringify({ ok: false, error: "Telegram bot not configured" }), {
      status: 503,
      headers: { "Content-Type": "application/json" }
    });
  }
  const gotSecret = (request.headers.get("X-Telegram-Bot-Api-Secret-Token") || "").trim();
  if (!constantTimeEq(gotSecret, webhookSecret)) {
    return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" }
    });
  }
  let update;
  try {
    update = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  await Promise.all([ensureTelegramInboxTable(env), ensureVisibilitySchema(env)]);
  let activeChatId = ownerId;
  try {
    if (update.callback_query) {
      const cq = update.callback_query;
      if (cq.message?.chat?.type !== "private" || !cq.from || cq.from.is_bot) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const senderId = String(cq.from.id);
      if (String(cq.message.chat.id) !== senderId) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const isOwner = senderId === ownerId;
      let isAllowed = isOwner;
      if (!isOwner) {
        const allowed = await listTelegramAllowedUsers(env);
        isAllowed = allowed.some((u) => u.id === senderId);
        if (isAllowed) await touchAllowedUserProfile(env, cq.from, allowed);
      }
      if (!isAllowed) {
        const authCfg = await getTelegramAuthConfig(env);
        if (authCfg.allowPasswordLogin) {
          await tgApi(botToken, "answerCallbackQuery", {
            callback_query_id: cq.id,
            text: "\u{1F512} Send /start and enter the Squash password first.",
            show_alert: true
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      activeChatId = senderId;
      await handleCallback(env, botToken, senderId, cq, hooks, isOwner, ownerId);
    } else if (update.message) {
      const msg = update.message;
      if (msg.chat?.type !== "private" || !msg.from || msg.from.is_bot) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const senderId = String(msg.from.id);
      if (String(msg.chat.id) !== senderId) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const isOwner = senderId === ownerId;
      let isAllowed = isOwner;
      if (!isOwner) {
        const allowed = await listTelegramAllowedUsers(env);
        isAllowed = allowed.some((u) => u.id === senderId);
        if (isAllowed) await touchAllowedUserProfile(env, msg.from, allowed);
      }
      if (!isAllowed) {
        await handleUnauthorizedDm(env, botToken, ownerId, msg, hooks);
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      activeChatId = senderId;
      await handleMessage(env, botToken, senderId, msg, hooks, isOwner, ownerId);
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Unexpected error";
    await tgApi(botToken, "sendMessage", {
      chat_id: activeChatId,
      text: `\u26A0\uFE0F <b>Squash Bot Error:</b> <code>${escHtml(errMsg.slice(0, 350))}</code>`,
      parse_mode: "HTML"
    }).catch(() => {
    });
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
}
async function handleMessage(env, botToken, ownerId, msg, hooks, isOwner = true, realOwnerId = ownerId) {
  const text = (msg.text || "").trim();
  const mediaInfo = extractMediaFromMessage(msg);
  if (mediaInfo) {
    if (!mediaInfo.isSupported) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          reply_to_message_id: msg.message_id,
          text: `\u2139\uFE0F Skipped unsupported file <code>${escHtml(trunc(mediaInfo.fileName, 60))}</code>. Send a video, audio, archive (.zip/.7z/.rar), or .torrent file.`,
          parse_mode: "HTML"
        });
      });
      return;
    }
    const sz = typeof mediaInfo.media.file_size === "number" ? mediaInfo.media.file_size : null;
    if (sz && sz > MAX_TG_FILE_BYTES) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          reply_to_message_id: msg.message_id,
          text: `\u26A0\uFE0F File exceeds Telegram's 4 GB limit (${fmtSize(sz)}). Upload to Gofile and paste the link here instead.`
        });
      });
      return;
    }
    if (mediaInfo.isTorrent) {
      const currentInbox = await listTelegramInbox(env, ownerId);
      if (currentInbox.length >= MAX_INBOX_ITEMS) {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          text: `\u26A0\uFE0F Inbox full (${MAX_INBOX_ITEMS} items max). Start or clear the current batch first.`
        });
        return;
      }
      if (sz && sz > 18e6) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u26A0\uFE0F .torrent file too large (>18 MB)." });
        return;
      }
      const gf = await tgApi(botToken, "getFile", { file_id: mediaInfo.media.file_id });
      if (!gf.ok || !gf.result?.file_path) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u26A0\uFE0F Could not fetch .torrent file from Telegram." });
        return;
      }
      const dl = await fetch(`${TG_API_BASE}/file/bot${botToken}/${gf.result.file_path}`);
      const bytes = new Uint8Array(await dl.arrayBuffer());
      const parsed = parseTorrentBytes(bytes);
      const inspId = randomId("insp");
      const torrentUri = `torrent://${inspId}/${encodeURIComponent(parsed.name || mediaInfo.fileName)}`;
      const ts = nowIso();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
           VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`
        ).bind(
          inspId,
          torrentUri,
          parsed.name || mediaInfo.fileName,
          JSON.stringify(parsed.files),
          toBase64(bytes),
          parsed.totalSizeBytes,
          ts,
          ts
        ),
        env.DB.prepare(
          `INSERT INTO telegram_inbox (id, kind, chat_id, message_id, file_unique_id, source_url, source_type, title, size_bytes, inspection_id, status, created_at)
           VALUES (?, 'url', ?, ?, ?, ?, 'torrent', ?, ?, ?, 'queued', ?)`
        ).bind(
          randomId("tgi"),
          ownerId,
          msg.message_id,
          mediaInfo.media.file_unique_id,
          torrentUri,
          parsed.name || mediaInfo.fileName,
          parsed.totalSizeBytes,
          inspId,
          ts
        )
      ]);
      await runBackground(hooks, async () => {
        await setMessageReaction(botToken, ownerId, msg.message_id, "\u{1F44D}");
        if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: true })) return;
        const [freshState, customPresets2, updated, activeCnt] = await Promise.all([
          getBotState(env, ownerId, isOwner),
          hooks.listCustomPresets(env),
          listTelegramInbox(env, ownerId),
          countActiveJobs(env, isOwner)
        ]);
        const allPresets2 = [...BUILTIN_PRESETS, ...customPresets2];
        const view = buildMainPanel(
          updated,
          freshState,
          allPresets2,
          `\u{1F9F2} Added torrent (${parsed.files.length} files, ${fmtSize(parsed.totalSizeBytes)})`,
          activeCnt
        );
        await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
      });
      return;
    }
    const uniqHash = await sha256Hex(`tg:uniq:${mediaInfo.media.file_unique_id}`);
    const dupVisAnd = isOwner ? "" : "AND COALESCE(j.visibility, 'shared') = 'shared'";
    const batchRes = await env.DB.batch([
      env.DB.prepare(
        "SELECT id, message_id, file_unique_id, title, created_at FROM telegram_inbox WHERE chat_id = ? AND status = 'queued' ORDER BY created_at DESC LIMIT ?"
      ).bind(ownerId, MAX_INBOX_ITEMS),
      env.DB.prepare(
        `SELECT j.album_url,
                (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
         FROM jobs j
         WHERE j.source_url_hash = ? AND j.status = 'completed' ${dupVisAnd}
         ORDER BY j.completed_at DESC LIMIT 1`
      ).bind(uniqHash)
    ]);
    const queuedRows = batchRes[0]?.results || [];
    const dupRow = batchRes[1]?.results?.[0] || null;
    if (queuedRows.length >= MAX_INBOX_ITEMS) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          text: `\u26A0\uFE0F Inbox full (${MAX_INBOX_ITEMS} items max). Start or clear the current batch first.`
        });
      });
      return;
    }
    const isForwarded = Boolean(msg.forward_origin || msg.forward_date || msg.forward_from || msg.forward_from_chat);
    const hadRecentItem = queuedRows.length > 0 && Date.now() - Date.parse(queuedRows[0].created_at) < 12e3;
    const isBurstHint = isForwarded || Boolean(msg.media_group_id) || hadRecentItem;
    const alreadyQueued = queuedRows.find(
      (it) => it.message_id === msg.message_id || it.file_unique_id && it.file_unique_id === mediaInfo.media.file_unique_id
    );
    if (alreadyQueued) {
      await runBackground(hooks, async () => {
        await setMessageReaction(botToken, ownerId, msg.message_id, "\u{1F44C}");
        if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: true })) return;
        const [freshState, customPresets2, updated, activeCnt] = await Promise.all([
          getBotState(env, ownerId, isOwner),
          hooks.listCustomPresets(env),
          listTelegramInbox(env, ownerId),
          countActiveJobs(env, isOwner)
        ]);
        const allPresets2 = [...BUILTIN_PRESETS, ...customPresets2];
        const view = buildMainPanel(
          updated,
          freshState,
          allPresets2,
          `\u{1F44C} Already in inbox: ${trunc(alreadyQueued.title, 32)}`,
          activeCnt
        );
        await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
      });
      return;
    }
    const isDup = Boolean(dupRow);
    const dupUrl = dupRow ? formatBunkrAlbumUrl(dupRow.first_url || dupRow.album_url) || null : null;
    const rawCaption = (msg.caption || "").trim();
    const autoCustomName = !isForwarded && rawCaption.length > 0 && rawCaption.length <= 100 && !rawCaption.includes("\n") && !/https?:\/\//i.test(rawCaption) && !rawCaption.startsWith("/") ? rawCaption : null;
    const srcUrl = `telegram://${ownerId}/${msg.message_id}?name=${encodeURIComponent(mediaInfo.fileName)}`;
    const itemId = randomId("tgi");
    await env.DB.prepare(
      `INSERT INTO telegram_inbox
       (id, kind, chat_id, message_id, media_group_id, file_id, file_unique_id, source_url, source_type,
        title, custom_name, mime_type, size_bytes, duration_sec, width, height, is_duplicate, duplicate_url, status, created_at)
       VALUES (?, 'media', ?, ?, ?, ?, ?, ?, 'telegram', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`
    ).bind(
      itemId,
      ownerId,
      msg.message_id,
      msg.media_group_id || null,
      mediaInfo.media.file_id,
      mediaInfo.media.file_unique_id,
      srcUrl,
      mediaInfo.fileName.slice(0, 180),
      autoCustomName,
      mediaInfo.media.mime_type || null,
      sz,
      typeof mediaInfo.media.duration === "number" ? mediaInfo.media.duration : null,
      typeof mediaInfo.media.width === "number" ? mediaInfo.media.width : null,
      typeof mediaInfo.media.height === "number" ? mediaInfo.media.height : null,
      isDup ? 1 : 0,
      dupUrl,
      nowIso()
    ).run();
    await runBackground(hooks, async () => {
      await setMessageReaction(botToken, ownerId, msg.message_id, isDup ? "\u{1F501}" : "\u{1F44D}");
      if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint })) {
        return;
      }
      const [freshState, customPresets2, updated, activeCnt] = await Promise.all([
        getBotState(env, ownerId, isOwner),
        hooks.listCustomPresets(env),
        listTelegramInbox(env, ownerId),
        countActiveJobs(env)
      ]);
      const allPresets2 = [...BUILTIN_PRESETS, ...customPresets2];
      freshState.lastMessageId = Math.max(freshState.lastMessageId || 0, msg.message_id);
      if (freshState.autoStart && updated.length > 0 && !(freshState.albumMode === "create_new" && !freshState.newAlbumName.trim())) {
        await triggerBotBatchStart(env, botToken, ownerId, freshState, allPresets2, { forceNew: true });
        return;
      }
      const recentBurstCount = updated.filter((it) => Date.now() - Date.parse(it.created_at) <= 15e3).length;
      const dupInInbox = updated.filter((it) => it.is_duplicate).length;
      const note = recentBurstCount > 1 ? `\u2705 Caught ${recentBurstCount} files${dupInInbox ? ` (${dupInInbox} dup \u2014 tap Remove below)` : ""}` : isDup ? `\u{1F501} Duplicate: "${trunc(mediaInfo.fileName, 26)}" was compressed before.` : autoCustomName ? `\u270F\uFE0F Added & renamed \u2192 ${trunc(autoCustomName, 30)}` : `\u2795 Queued ${trunc(mediaInfo.fileName, 34)}`;
      const view = buildMainPanel(updated, freshState, allPresets2, note, activeCnt);
      await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
    });
    return;
  }
  if (!text) return;
  const state = await getBotState(env, ownerId, isOwner);
  state.lastMessageId = msg.message_id;
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  if (text.startsWith("/")) {
    const [rawCmd, ...restParts] = text.split(/\s+/);
    const cmd = rawCmd.toLowerCase().split("@")[0];
    const arg = restParts.join(" ").trim();
    state.awaitingInput = null;
    if (cmd === "/start" || cmd === "/menu" || cmd === "/panel" || cmd === "/inbox") {
      const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
      const view = buildMainPanel(items, state, allPresets, void 0, activeCnt);
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/help") {
      const sbHealth = await getSeedboxHealth(env, { timeoutMs: 2e3 }).catch(() => null);
      const help = [
        "\u{1F916} <b>Squash Telegram Bot Guide</b>",
        "",
        "<b>Send or forward:</b>",
        "\u2022 Videos up to <b>2 GB</b> (free) or <b>4 GB</b> (Premium) via MTProto",
        "\u2022 Archives (<code>.zip</code>, <code>.7z</code>, <code>.rar</code>), audio, or <code>.torrent</code> files",
        "\u2022 Links (Gofile, Pixeldrain, Direct, yt-dlp, HLS, magnet) \u2014 one per line",
        "\u2022 Inline rename for links: <code>https://... | My Title</code>",
        "\u2022 Direct upload caption = auto output name",
        "\u2022 <b>Reply</b> to any queued video/link with text to rename it!",
        "",
        "<b>Commands:</b>",
        "<code>/menu</code> \u2014 Open live control panel",
        "<code>/go</code> \u2014 Start compressing all queued items",
        ...sbHealth?.ok ? [`<code>/seedbox</code> \u2014 Browse &amp; compress ${escHtml(sbHealth.label || "Seedbox")} torrents`] : [],
        "<code>/album [name]</code> \u2014 Pick Bunkr album or set new album name",
        "<code>/preset</code> \u2014 Pick encoder preset",
        "<code>/tune</code> \u2014 Tune CRF, speed, res, audio, film grain, runners",
        "<code>/status</code> \u2014 Live progress bars, cancel, retry & move album",
        "<code>/recent</code> \u2014 Recent completed jobs & Bunkr links",
        "<code>/stats</code> \u2014 All-time savings & runner usage",
        "<code>/rename 1 New Name</code> \u2014 Rename queued item #1",
        "<code>/remove 1</code> \u2014 Remove queued item #1",
        "<code>/clear</code> \u2014 Empty inbox",
        "<code>/autostart</code> \u2014 Toggle instant start for single sends",
        "<code>/sync</code> \u2014 Pull latest preset & album from web app",
        "<code>/cleanruns</code> \u2014 Delete finished GitHub Actions runs now"
      ].join("\n");
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: help,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "\u{1F3AC} Open Inbox Panel", callback_data: "p:main" }]] }
      });
      return;
    }
    if (cmd === "/seedbox" || cmd === "/sb") {
      const sbView = await buildSeedboxView(env, 0);
      if (!sbView.ok) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: sbView.text });
        return;
      }
      await showOrEditPanel(env, botToken, ownerId, state, sbView, { forceNew: true });
      return;
    }
    if (cmd === "/album") {
      if (arg) {
        if (arg.toLowerCase() === "none" || arg === "-") {
          state.albumMode = "none";
          state.albumId = "";
          state.albumName = "";
          state.albumUrl = "";
        } else {
          state.albumMode = "create_new";
          state.newAlbumName = arg.slice(0, 80);
        }
        await saveBotState(env, state);
        const items = await listTelegramInbox(env, ownerId);
        const view = buildMainPanel(items, state, allPresets, arg.toLowerCase() === "none" ? "\u{1F6AB} Cleared album" : `\u{1F195} New album: ${state.newAlbumName}`);
        await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
        return;
      }
      let albums = [];
      let errMsg;
      try {
        albums = await getAlbumsCached(env, state, false, isOwner);
      } catch (e) {
        errMsg = e instanceof Error ? e.message : "Failed to load Bunkr albums";
      }
      await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0, errMsg), { forceNew: true });
      return;
    }
    if (cmd === "/preset") {
      await showOrEditPanel(env, botToken, ownerId, state, buildPresetMenu(state, allPresets, 0), { forceNew: true });
      return;
    }
    if (cmd === "/tune") {
      await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { forceNew: true });
      return;
    }
    if (cmd === "/status") {
      await hooks.reconcileActiveJobs(env, { force: true }).catch(() => {
      });
      await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { forceNew: true });
      return;
    }
    if (cmd === "/recent") {
      await showOrEditPanel(env, botToken, ownerId, state, await buildRecentView(env, isOwner), { forceNew: true });
      return;
    }
    if (cmd === "/stats") {
      const settings = await getAppSettings(env);
      const stats = await getDashboardStats(env, settings.monthlyMinuteBudget, isOwner ? "all" : "shared");
      const txt = [
        "\u{1F4C8} <b>Squash Compression Stats</b>",
        "",
        `\u2022 Jobs: <b>${stats.completedJobs}</b> done \xB7 <b>${stats.activeJobs}</b> active \xB7 <b>${stats.failedJobs}</b> failed (${stats.totalJobs} total)`,
        `\u2022 Total input: <b>${fmtSize(stats.totalInputBytes)}</b>`,
        `\u2022 Total output: <b>${fmtSize(stats.totalOutputBytes)}</b>`,
        `\u2022 Space saved: <b>${fmtSize(stats.totalSavedBytes)}</b> (<b>${stats.savedPct}%</b>)`,
        `\u2022 Runner minutes (this month): <b>${stats.monthMinutesUsed} min</b> (unlimited on public repo)`
      ].join("\n");
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: txt,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "\u{1F4CA} Live Jobs", callback_data: "p:stat" }, { text: "\u{1F3AC} Inbox", callback_data: "p:main" }]] }
      });
      return;
    }
    if (cmd === "/go") {
      await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { forceNew: true });
      return;
    }
    if (cmd === "/clear") {
      const n = await clearTelegramInbox(env, ownerId);
      const view = buildMainPanel([], state, allPresets, n > 0 ? `\u{1F5D1} Cleared ${n} item(s)` : "Inbox was already empty");
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/autostart") {
      state.autoStart = !state.autoStart;
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      const view = buildMainPanel(items, state, allPresets, `\u{1F680} Auto-start is now ${state.autoStart ? "ON" : "OFF"}`);
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/sync") {
      await syncStateFromWebComposer(env, state, isOwner);
      const items = await listTelegramInbox(env, ownerId);
      const view = buildMainPanel(items, state, allPresets, "\u{1F504} Synced preset, album & runners from Squash web app");
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }
    if (cmd === "/cleanruns") {
      if (!isOwner) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u{1F512} Owner-only command." });
        return;
      }
      const res = await hooks.purgeCompletedRuns(env);
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: res.deleted > 0 ? `\u{1F9F9} Deleted <b>${res.deleted}</b> finished GitHub Actions run(s)${res.remaining ? ` (${res.remaining} more remaining)` : ""}.` : "\u{1F9F9} No finished GitHub Actions runs to delete.",
        parse_mode: "HTML"
      });
      return;
    }
    if (cmd === "/users") {
      if (!isOwner) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "\u{1F512} Owner-only command." });
        return;
      }
      await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { forceNew: true });
      return;
    }
    if (cmd === "/rename") {
      const m = arg.match(/^(\d+)\s+(.+)$/);
      const items = await listTelegramInbox(env, ownerId);
      if (!m) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "Usage: <code>/rename 1 New Output Name</code>", parse_mode: "HTML" });
        return;
      }
      const idx = Number(m[1]) - 1;
      const newName = m[2].trim();
      if (idx < 0 || idx >= items.length) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: `No queued item #${m[1]} (have ${items.length}).` });
        return;
      }
      await renameTelegramInboxItem(env, items[idx].id, newName, ownerId);
      const updated = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(updated, state, allPresets, `\u270F\uFE0F Renamed #${m[1]} \u2192 ${trunc(newName, 30)}`), { forceNew: true });
      return;
    }
    if (cmd === "/remove") {
      const idx = Number(arg) - 1;
      const items = await listTelegramInbox(env, ownerId);
      if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
        await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: `Usage: <code>/remove 1</code> (1\u2013${items.length})`, parse_mode: "HTML" });
        return;
      }
      const removedTitle = items[idx].title;
      await removeTelegramInboxItem(env, items[idx].id, ownerId);
      const updated = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(updated, state, allPresets, `\u274C Removed ${trunc(removedTitle, 32)}`), { forceNew: true });
      return;
    }
    if (cmd === "/cancel" && arg) {
      const res = await cancelJobFromBot(env, arg.trim(), isOwner);
      await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: res });
      return;
    }
    await tgApi(botToken, "sendMessage", { chat_id: ownerId, text: "Unknown command. Send /help or /menu." });
    return;
  }
  if (state.awaitingInput) {
    const prompt = state.awaitingInput;
    state.awaitingInput = null;
    if (prompt.type === "new_album") {
      state.albumMode = "create_new";
      state.newAlbumName = text.slice(0, 80);
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, `\u{1F195} New album set: ${state.newAlbumName}`),
        { forceNew: true }
      );
      return;
    }
    if (prompt.type === "rename") {
      const clear = text === "-" || text.toLowerCase() === "reset";
      await renameTelegramInboxItem(env, prompt.itemId, clear ? "" : text, ownerId);
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, clear ? "\u21A9 Reset filename" : `\u270F\uFE0F Renamed \u2192 ${trunc(text, 32)}`),
        { forceNew: true }
      );
      return;
    }
    if (prompt.type === "crf") {
      const n = Number(text);
      const { config } = resolveEffectiveConfig(state, allPresets);
      const maxCrf = config.videoCodec === "libsvtav1" ? 60 : 42;
      if (!Number.isFinite(n) || n < 14 || n > maxCrf) {
        state.awaitingInput = prompt;
        await saveBotState(env, state);
        await tgApi(botToken, "sendMessage", {
          chat_id: ownerId,
          text: `Enter a number between <b>14</b> and <b>${maxCrf}</b> (or tap Cancel).`,
          parse_mode: "HTML",
          reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
        });
        return;
      }
      state.crfOverride = Math.round(n);
      await saveBotState(env, state);
      await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { forceNew: true });
      return;
    }
  }
  if (msg.reply_to_message?.message_id) {
    const target = await env.DB.prepare(
      "SELECT id, title FROM telegram_inbox WHERE chat_id = ? AND message_id = ? AND status = 'queued' LIMIT 1"
    ).bind(ownerId, msg.reply_to_message.message_id).first();
    if (target) {
      const clear = text === "-" || text.toLowerCase() === "reset";
      await renameTelegramInboxItem(env, target.id, clear ? "" : text, ownerId);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, clear ? `\u21A9 Reset name for ${trunc(target.title, 24)}` : `\u270F\uFE0F Renamed \u2192 ${trunc(text, 32)}`),
        { forceNew: true }
      );
      return;
    }
  }
  const urls = extractUrlsWithNames(text);
  if (urls.length > 0) {
    const currentInbox = await listTelegramInbox(env, ownerId);
    const existingSet = new Set(currentInbox.map((it) => it.source_url));
    const room = Math.max(0, MAX_INBOX_ITEMS - currentInbox.length);
    const addedIds = [];
    let skippedDup = 0;
    for (const entry of urls.slice(0, room)) {
      if (existingSet.has(entry.url)) {
        skippedDup++;
        continue;
      }
      const stype = classifySourceUrl(entry.url, "auto");
      const title = filenameFromUrl(entry.url);
      const dup = await checkDuplicate(env, entry.url, isOwner);
      const id = randomId("tgi");
      await env.DB.prepare(
        `INSERT INTO telegram_inbox
         (id, kind, chat_id, message_id, source_url, source_type, title, custom_name, is_duplicate, duplicate_url, status, created_at)
         VALUES (?, 'url', ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`
      ).bind(id, ownerId, msg.message_id, entry.url, stype, title, entry.customName, dup.isDup ? 1 : 0, dup.url, nowIso()).run();
      existingSet.add(entry.url);
      addedIds.push(id);
    }
    await runBackground(hooks, async () => {
      await setMessageReaction(botToken, ownerId, msg.message_id, addedIds.length > 0 ? "\u{1F44D}" : "\u{1F44C}");
      if (addedIds.length > 0 && await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: false })) {
        return;
      }
      const [freshState, updated, activeCnt] = await Promise.all([
        getBotState(env, ownerId, isOwner),
        listTelegramInbox(env, ownerId),
        countActiveJobs(env, isOwner)
      ]);
      freshState.lastMessageId = Math.max(freshState.lastMessageId || 0, msg.message_id);
      if (freshState.autoStart && updated.length > 0 && !(freshState.albumMode === "create_new" && !freshState.newAlbumName.trim())) {
        await triggerBotBatchStart(env, botToken, ownerId, freshState, allPresets, { forceNew: true });
        return;
      }
      const note = addedIds.length > 0 ? `\u{1F517} Added ${addedIds.length} link${addedIds.length === 1 ? "" : "s"}${skippedDup ? ` (${skippedDup} already queued)` : ""}` : "\u{1F44C} Link(s) already in inbox";
      await showOrEditPanel(env, botToken, ownerId, freshState, buildMainPanel(updated, freshState, allPresets, note, activeCnt), {
        forceNew: true,
        silent: true
      });
    });
    return;
  }
  await saveBotState(env, state);
  await tgApi(botToken, "sendMessage", {
    chat_id: ownerId,
    text: "Send or forward a <b>video</b>, paste <b>URL(s)</b>, reply to a queued video to rename it, or tap /menu.",
    parse_mode: "HTML"
  });
}
async function syncStateFromWebComposer(env, state, isOwner = true) {
  const comp = await getComposerState(env, isOwner ? "owner" : "shared");
  state.presetId = comp.presetId || "asmr-av1-essential";
  state.crfOverride = null;
  state.speedOverride = null;
  state.audioMode = null;
  state.maxResOverride = null;
  state.filmGrainOverride = null;
  state.albumMode = comp.albumMode || "none";
  state.albumId = String(comp.albumId || "");
  state.newAlbumName = comp.newAlbumName || "";
  state.newAlbumPublic = Boolean(comp.newAlbumPublic);
  state.maxParallel = MAX_PARALLEL_RUNNERS;
  if (comp.config.delivery) state.delivery = comp.config.delivery;
  if (state.albumMode === "existing" && state.albumId) {
    const albums = await getAlbumsCached(env, state, true, isOwner).catch(() => state.albumCache);
    const found = albums.find((a) => a.id === state.albumId);
    state.albumName = found?.name || "";
    state.albumUrl = found?.url || "";
  } else {
    state.albumName = "";
    state.albumUrl = "";
  }
  await saveBotState(env, state);
}
async function cancelJobFromBot(env, jobId, allowPrivate = true) {
  const res = await cancelJobCleanly(env, jobId, "telegram", allowPrivate);
  if (!res.found) return "Job not found.";
  if (res.alreadyDone) return `Job already ${res.status}.`;
  const parts = [];
  if (res.ghCancelled) parts.push("GitHub runner stopped");
  else if (res.otherActiveSiblings > 0) parts.push("sibling jobs kept running");
  if (res.seedboxCleaned) parts.push("Seedbox download removed");
  const note = parts.length ? ` (${parts.join(" \xB7 ")})` : "";
  return `\u{1F6D1} Cancelled "${trunc(res.title || jobId, 36)}"${note}.`;
}
async function triggerBotBatchStart(env, botToken, ownerId, state, allPresets, opts) {
  const needsBunkr = state.delivery === "bunkr" || state.delivery === "both";
  if (needsBunkr && state.albumMode === "create_new" && !state.newAlbumName.trim()) {
    state.awaitingInput = { type: "new_album" };
    await saveBotState(env, state);
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: "\u{1F195} Type a <b>name for the new Bunkr album</b> first (then tap Start):",
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  const isOwner = !state.stateKey || state.stateKey === BOT_STATE_KEY;
  const effVis = isOwner ? state.visibility === "shared" ? "shared" : "private" : "shared";
  const { preset, config } = resolveEffectiveConfig(state, allPresets);
  const launched = await dispatchTelegramInbox(env, {
    itemIds: opts?.itemIds,
    presetId: preset.id,
    presetName: preset.name,
    config,
    albumMode: state.albumMode,
    albumId: state.albumId || null,
    albumName: state.albumName || null,
    albumUrl: state.albumUrl || null,
    newAlbumName: state.newAlbumName || null,
    newAlbumPublic: state.newAlbumPublic,
    maxParallel: MAX_PARALLEL_RUNNERS,
    rememberCreatedAlbumInBot: true,
    replyToMessageId: state.lastMessageId,
    chatId: ownerId,
    isOwner,
    visibility: effVis
  });
  const freshState = await getBotState(env, ownerId, isOwner);
  const remaining = await listTelegramInbox(env, ownerId);
  const summary = [
    `\u{1F680} <b>Started ${launched.jobIds.length} job${launched.jobIds.length === 1 ? "" : "s"}!</b>`,
    `\u{1F39B} <b>${escHtml(preset.name)}</b> \xB7 <code>${escHtml(summarizeShortConfig(config))}</code>`,
    launched.album ? `\u{1F4C1} Album: <b>${escHtml(launched.album.name)}</b>${launched.createdAlbum ? " <i>(created & saved)</i>" : ""}` : needsBunkr ? "\u{1F4C1} Album: <i>No album (root)</i>" : "\u{1F4E4} Dest: <b>Telegram DM only</b>",
    `\u{1F4E4} Delivery: <b>${deliveryBadge(state.delivery)}</b> \xB7 \u26A1 <b>${Math.min(MAX_PARALLEL_RUNNERS, launched.jobIds.length)}</b> parallel (max ${MAX_PARALLEL_RUNNERS})${launched.jobIds.length > MAX_PARALLEL_RUNNERS ? ` \xB7 <b>${launched.jobIds.length - MAX_PARALLEL_RUNNERS}</b> queued` : ""}`,
    launched.jobIds.length > 1 ? "<i>Note: Telegram files download up to 3 at a time via parallel MTProto, then encode up to 20 in parallel.</i>" : ""
  ].filter(Boolean).join("\n");
  const kb = [
    [
      { text: "\u{1F4CA} Live Status", callback_data: "p:stat" },
      ...launched.album?.url ? [{ text: "\u{1F4C2} Open Album", url: formatBunkrAlbumUrl(launched.album.url) }] : []
    ],
    [{ text: remaining.length ? `\u{1F3AC} Inbox (${remaining.length} left)` : "\u{1F3AC} New Inbox Panel", callback_data: "p:main" }]
  ];
  const prevTracked = await clearTrackedPanel(env, ownerId);
  const oldPanelToRemove = !opts?.editMessageId ? prevTracked || freshState.panelMessageId : null;
  freshState.panelMessageId = null;
  await saveBotState(env, freshState);
  if (opts?.editMessageId) {
    await tgApi(botToken, "editMessageText", {
      chat_id: ownerId,
      message_id: opts.editMessageId,
      text: summary,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: kb }
    });
  } else {
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: summary,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: kb }
    });
    if (oldPanelToRemove) {
      await tgApi(botToken, "deleteMessage", { chat_id: ownerId, message_id: oldPanelToRemove }).catch(() => {
      });
    }
  }
}
async function handleCallback(env, botToken, ownerId, cq, hooks, isOwner = true, realOwnerId = ownerId) {
  const data = String(cq.data || "");
  const msgId = cq.message?.message_id;
  const answer = (text, alert = false) => tgApi(botToken, "answerCallbackQuery", {
    callback_query_id: cq.id,
    ...text ? { text: text.slice(0, 190) } : {},
    ...alert ? { show_alert: true } : {}
  });
  const state = await getBotState(env, ownerId, isOwner);
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  if (data === "p:xc") {
    state.awaitingInput = null;
    await saveBotState(env, state);
    await answer("Cancelled");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:main") {
    state.awaitingInput = null;
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, void 0, activeCnt), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "p:vis") {
    if (!isOwner) {
      await answer("Shared history mode", false);
      return;
    }
    state.visibility = state.visibility === "shared" ? "private" : "shared";
    await saveBotState(env, state);
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
    await answer(state.visibility === "private" ? "\u{1F512} Private (Owner only)" : "\u{1F465} Shared history");
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, void 0, activeCnt), { editMessageId: msgId });
    return;
  }
  if (data === "p:rmdups") {
    const removed = await removeDuplicateInboxItems(env, ownerId);
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
    await answer(removed > 0 ? `Removed ${removed} duplicate${removed === 1 ? "" : "s"}` : "No duplicates in inbox");
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      buildMainPanel(items, state, allPresets, removed > 0 ? `\u{1F9F9} Removed ${removed} duplicate${removed === 1 ? "" : "s"}` : void 0, activeCnt),
      { editMessageId: msgId }
    );
    return;
  }
  if (data === "p:go") {
    const items = await listTelegramInbox(env, ownerId);
    if (!items.length) {
      await answer("Inbox is empty \u2014 forward a video or link first", true);
      return;
    }
    await answer(`Starting ${items.length} job(s)\u2026`);
    await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:alb:")) {
    const page = Number(data.slice(6)) || 0;
    let albums = [];
    let errMsg;
    try {
      albums = await getAlbumsCached(env, state, false, isOwner);
    } catch (e) {
      errMsg = e instanceof Error ? e.message : "Failed to fetch albums";
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, page, errMsg), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "p:albref") {
    let albums = [];
    let errMsg;
    try {
      albums = await getAlbumsCached(env, state, true, isOwner);
      await answer(`Loaded ${albums.length} album(s)`);
    } catch (e) {
      errMsg = e instanceof Error ? e.message : "Refresh failed";
      await answer("Could not refresh Bunkr albums", true);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0, errMsg), { editMessageId: msgId });
    return;
  }
  if (data === "p:aset:none") {
    state.albumMode = "none";
    state.albumId = "";
    state.albumName = "";
    state.albumUrl = "";
    await saveBotState(env, state);
    await answer("Album: None (root)");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:aset:auto") {
    state.albumMode = "auto_per_batch";
    await saveBotState(env, state);
    await answer("Album: Auto per batch");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:aset:pub") {
    state.newAlbumPublic = !state.newAlbumPublic;
    await saveBotState(env, state);
    const albums = state.albumCache;
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0), { editMessageId: msgId });
    await answer(`New albums: ${state.newAlbumPublic ? "Public" : "Private"}`);
    return;
  }
  if (data === "p:aset:new") {
    state.awaitingInput = { type: "new_album" };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: `\u{1F195} Reply with the <b>new Bunkr album name</b> (${state.newAlbumPublic ? "\u{1F310} Public" : "\u{1F512} Private"}):`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  if (data.startsWith("p:aset:id:")) {
    const aid = data.slice(10);
    const found = state.albumCache.find((a) => a.id === aid);
    state.albumMode = "existing";
    state.albumId = aid;
    state.albumName = found?.name || `Album #${aid}`;
    state.albumUrl = found?.url || "";
    await saveBotState(env, state);
    await answer(`Selected: ${trunc(state.albumName, 40)}`);
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:pre:")) {
    const page = Number(data.slice(6)) || 0;
    await showOrEditPanel(env, botToken, ownerId, state, buildPresetMenu(state, allPresets, page), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:pset:") || data.startsWith("p:pseti:")) {
    const chosen = data.startsWith("p:pseti:") ? allPresets[Number(data.slice(8))] : allPresets.find((p) => p.id === data.slice(7));
    if (chosen) {
      state.presetId = chosen.id;
      state.crfOverride = null;
      state.speedOverride = null;
      state.audioMode = null;
      state.maxResOverride = null;
      state.filmGrainOverride = null;
      await saveBotState(env, state);
      await answer(`Preset: ${chosen.name}`);
    } else {
      await answer("Preset not found");
    }
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data === "p:tune") {
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:tc:")) {
    const delta = Number(data.slice(5)) || 0;
    const { config } = resolveEffectiveConfig(state, allPresets);
    const maxCrf = config.videoCodec === "libsvtav1" ? 60 : 42;
    state.crfOverride = Math.max(14, Math.min(maxCrf, config.crf + delta));
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`CRF \u2192 ${state.crfOverride}`);
    return;
  }
  if (data === "p:tcin") {
    const { config } = resolveEffectiveConfig(state, allPresets);
    const maxCrf = config.videoCodec === "libsvtav1" ? 60 : 42;
    state.awaitingInput = { type: "crf" };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: `\u{1F39A} Send a CRF value (<b>14\u2013${maxCrf}</b>, current: <b>${config.crf}</b>):`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  if (data.startsWith("p:tsp:")) {
    state.speedOverride = data.slice(6);
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Speed \u2192 ${state.speedOverride}`);
    return;
  }
  if (data.startsWith("p:tres:")) {
    const r = data.slice(7);
    if (r === "source" || r === "1080" || r === "720") {
      state.maxResOverride = r;
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Max res \u2192 ${r === "source" ? "Original" : `${r}p`}`);
    return;
  }
  if (data.startsWith("p:ta:")) {
    const a = data.slice(5);
    if (a === "copy" || a === "aac_192" || a === "opus_128") {
      state.audioMode = a;
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Audio \u2192 ${a}`);
    return;
  }
  if (data.startsWith("p:tfg:")) {
    const fg = Number(data.slice(6));
    if (Number.isFinite(fg) && fg >= 0 && fg <= 50) {
      state.filmGrainOverride = Math.round(fg);
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(fg === 0 ? "Film grain off" : `Film grain \u2192 ${fg}`);
    return;
  }
  if (data.startsWith("p:tpar:")) {
    state.maxParallel = MAX_PARALLEL_RUNNERS;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Always uses max (${MAX_PARALLEL_RUNNERS}) runners \xB7 overflow auto-queued`);
    return;
  }
  if (data === "p:tauto") {
    state.autoStart = !state.autoStart;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Auto-start ${state.autoStart ? "ON" : "OFF"}`);
    return;
  }
  if (data === "p:trst") {
    state.crfOverride = null;
    state.speedOverride = null;
    state.audioMode = null;
    state.maxResOverride = null;
    state.filmGrainOverride = null;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer("Reset overrides");
    return;
  }
  if (data === "p:dest") {
    await showOrEditPanel(env, botToken, ownerId, state, buildDeliveryMenu(state), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:dset:")) {
    const d = data.slice(7);
    if (d === "bunkr" || d === "telegram" || d === "both") {
      state.delivery = d;
      await saveBotState(env, state);
      await answer(`Delivery: ${deliveryBadge(d)}`);
    }
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:items:")) {
    const page = Number(data.slice(8)) || 0;
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildItemsMenu(items, page), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data.startsWith("p:ren:")) {
    const id = data.slice(6);
    const items = await listTelegramInbox(env, ownerId);
    const found = items.find((i) => i.id === id);
    if (!found) {
      await answer("Item no longer in inbox");
      return;
    }
    state.awaitingInput = { type: "rename", itemId: id, itemTitle: found.title };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, "sendMessage", {
      chat_id: ownerId,
      text: `\u270F\uFE0F Send the new output name for:
<code>${escHtml(found.title)}</code>
<i>(Send <code>-</code> to reset to original)</i>`,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [[{ text: "\u2716 Cancel", callback_data: "p:xc" }]] }
    });
    return;
  }
  if (data.startsWith("p:rm:")) {
    const id = data.slice(5);
    await removeTelegramInboxItem(env, id, ownerId);
    const items = await listTelegramInbox(env, ownerId);
    await answer("Removed");
    if (items.length === 0) {
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel([], state, allPresets), { editMessageId: msgId });
    } else {
      await showOrEditPanel(env, botToken, ownerId, state, buildItemsMenu(items, 0), { editMessageId: msgId });
    }
    return;
  }
  if (data.startsWith("p:run1:")) {
    const id = data.slice(7);
    await answer("Starting item\u2026");
    await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { itemIds: [id], editMessageId: msgId });
    return;
  }
  if (data === "p:clr") {
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      {
        text: `\u{1F5D1} Clear all <b>${items.length}</b> queued items from Inbox?`,
        keyboard: [
          [
            { text: "\u2705 Yes, Clear All", callback_data: "p:clr:ok" },
            { text: "\u2716 Keep", callback_data: "p:main" }
          ]
        ]
      },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data === "p:clr:ok") {
    const n = await clearTelegramInbox(env, ownerId);
    await answer(`Cleared ${n} item(s)`);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel([], state, allPresets, `\u{1F5D1} Cleared ${n} item(s)`), {
      editMessageId: msgId
    });
    return;
  }
  if (data === "p:sync") {
    await syncStateFromWebComposer(env, state, isOwner);
    await answer("Synced from Squash web app");
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, "\u{1F504} Synced defaults from web app"), {
      editMessageId: msgId
    });
    return;
  }
  if (data.startsWith("p:sb:")) {
    const page = Number(data.slice(5)) || 0;
    const sbView = await buildSeedboxView(env, page);
    await showOrEditPanel(env, botToken, ownerId, state, sbView, { editMessageId: msgId });
    await answer(sbView.ok ? "Refreshed" : "Seedbox offline");
    return;
  }
  if (data.startsWith("p:sbq:") || data.startsWith("p:sbrun:")) {
    const isRunNow = data.startsWith("p:sbrun:");
    const prefix = data.slice(isRunNow ? 8 : 6).toLowerCase();
    const torrents = await listSeedboxTorrents(env, 5e3).catch(() => []);
    const found = torrents.find((t) => t.hash.toLowerCase().startsWith(prefix));
    if (!found) {
      await answer("Torrent no longer found on Seedbox", true);
      return;
    }
    const sbUrl = `seedbox://${found.hash}/${encodeURIComponent(found.name.slice(0, 120))}`;
    await ensureTelegramInboxTable(env);
    const id = randomId("tgi");
    await env.DB.prepare(
      `INSERT INTO telegram_inbox
       (id, kind, chat_id, message_id, source_url, source_type, title, size_bytes, is_duplicate, status, created_at)
       VALUES (?, 'url', ?, ?, ?, 'torrent', ?, ?, 0, 'queued', ?)`
    ).bind(id, ownerId, msgId || 0, sbUrl, found.name.slice(0, 160), found.sizeBytes || null, nowIso()).run();
    if (isRunNow) {
      await answer(`Starting ${trunc(found.name, 28)}\u2026`);
      await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { itemIds: [id], editMessageId: msgId });
    } else {
      await answer(`Queued ${trunc(found.name, 28)}`);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, `\u26A1 Queued from Seedbox: ${trunc(found.name, 28)}`),
        { editMessageId: msgId }
      );
    }
    return;
  }
  if (data === "p:stat") {
    await hooks.reconcileActiveJobs(env, { force: true }).catch(() => {
    });
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    await answer("Refreshed");
    return;
  }
  if (data === "p:retryfail") {
    const res = await hooks.retryFailedBatch(env, { allowPrivate: isOwner });
    if (res.ok) {
      await answer(`\u{1F501} Retrying ${res.jobIds.length} failed job(s) in 1 batch`);
      await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    } else {
      await answer(res.error || "No failed jobs to retry", true);
    }
    return;
  }
  if (data === "p:recent") {
    await showOrEditPanel(env, botToken, ownerId, state, await buildRecentView(env, isOwner), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "p:clean") {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    const res = await hooks.purgeCompletedRuns(env);
    await answer(res.deleted > 0 ? `Deleted ${res.deleted} finished run(s)` : "No finished runs to delete", true);
    return;
  }
  if (data === "u:list") {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    await answer();
    return;
  }
  if (data === "u:pw") {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    const cur = await getTelegramAuthConfig(env);
    const next = await setTelegramAuthConfig(env, !cur.allowPasswordLogin);
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    await answer(`Password login ${next.allowPasswordLogin ? "enabled" : "disabled"}`);
    return;
  }
  if (data.startsWith("u:rev:")) {
    if (!isOwner) {
      await answer("\u{1F512} Owner only", true);
      return;
    }
    const targetId = data.slice(6);
    const res = await removeTelegramAllowedUser(env, targetId);
    await answer(res.removed ? `Revoked ID ${targetId}` : res.error || "Already removed", !res.ok);
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:cancel:")) {
    const jid = data.slice(9);
    const msg = await cancelJobFromBot(env, jid, isOwner);
    await answer(msg);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("retry:")) {
    const jid = data.slice(6);
    const res = await hooks.retryJobById(env, jid, { allowPrivate: isOwner });
    if (res.ok) {
      await answer(`\u{1F501} Retrying ${trunc(res.title || jid, 30)}`);
      await tgApi(botToken, "sendMessage", {
        chat_id: ownerId,
        text: `\u{1F501} <b>Retrying:</b> ${escHtml(res.title || jid)} (<code>${escHtml(res.newJobId || "")}</code>)`,
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "\u{1F4CA} Live Status", callback_data: "p:stat" }]] }
      });
    } else {
      await answer(res.error || "Retry failed", true);
    }
    return;
  }
  if (data === "p:canall") {
    const activeCnt = await countActiveJobs(env, isOwner);
    if (activeCnt === 0) {
      await answer("No active jobs to cancel");
      return;
    }
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      {
        text: `\u{1F6D1} Cancel all <b>${activeCnt}</b> active running/queued jobs?`,
        keyboard: [
          [
            { text: `\u2705 Yes, Cancel ${activeCnt}`, callback_data: "p:canall:ok" },
            { text: "\u2716 Keep Running", callback_data: "p:stat" }
          ]
        ]
      },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data === "p:canall:ok") {
    const visAnd = isOwner ? "" : "AND COALESCE(visibility, 'shared') = 'shared'";
    const { results: activeRows } = await env.DB.prepare(
      `SELECT id, gh_run_id, config_json FROM jobs WHERE status NOT IN ('completed','failed','cancelled') ${visAnd} LIMIT 100`
    ).all();
    const rows = activeRows || [];
    const runIdSet = new Set(
      rows.map((r) => r.gh_run_id).filter((x) => typeof x === "number" && x > 0)
    );
    if (isOwner) {
      const recent = await listRecentRuns(env, 15).catch(() => []);
      for (const rr of recent) {
        if (isRunnerWorkflowName(rr.name) && ["queued", "in_progress", "waiting", "pending", "requested"].includes(rr.status)) {
          runIdSet.add(rr.id);
        }
      }
    }
    await Promise.all(Array.from(runIdSet).map((rid) => cancelWorkflowRun(env, rid).catch(() => false)));
    const ts = nowIso();
    for (const r of rows) {
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE jobs SET status = 'cancelled', stage_label = 'Cancelled', speed_text = NULL, eta_sec = NULL, error_message = 'Cancelled by user', updated_at = ?, completed_at = ? WHERE id = ?"
        ).bind(ts, ts, r.id),
        env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(r.id)
      ]);
    }
    await logActivity(env, {
      level: "info",
      category: "telegram",
      action: "job.cancel_all",
      message: `Cancelled all ${rows.length} active job${rows.length === 1 ? "" : "s"} via Telegram (${runIdSet.size} GitHub run(s) stopped)`,
      visibility: isOwner ? "private" : "shared",
      details: { jobs: rows.length, runs: runIdSet.size }
    });
    await answer(`Cancelled ${rows.length} job(s)`);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:moveall:")) {
    const page = Number(data.slice(10)) || 0;
    const [albums, activeCnt] = await Promise.all([
      getAlbumsCached(env, state, false, isOwner).catch(() => state.albumCache),
      countActiveJobs(env, isOwner)
    ]);
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
    const p = Math.max(0, Math.min(totalPages - 1, page));
    const slice = albums.slice(p * perPage, (p + 1) * perPage);
    const kb = [
      [{ text: "\u{1F6AB} No Album (root)", callback_data: "p:maset:none" }],
      ...slice.map((a) => [{ text: `\u{1F4C1} ${trunc(a.name, 36)}`, callback_data: `p:maset:${a.id}` }])
    ];
    if (totalPages > 1) {
      const nav = [];
      if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:moveall:${p - 1}` });
      if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:moveall:${p + 1}` });
      if (nav.length) kb.push(nav);
    }
    kb.push([{ text: "\u2B05 Back to Status", callback_data: "p:stat" }]);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      { text: `\u{1F4C1} <b>Move all ${activeCnt} active jobs</b> to Bunkr album:`, keyboard: kb },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data.startsWith("p:maset:")) {
    const target = data.slice(8);
    if (!isOwner && target !== "none") {
      const privSet = await getPrivateBunkrAlbumIds(env);
      if (privSet.has(target)) {
        await answer("Album not available", true);
        return;
      }
    }
    const album = target === "none" ? { id: null, name: null, url: null } : (() => {
      const f = state.albumCache.find((a) => a.id === target);
      return { id: target, name: f?.name || `Album #${target}`, url: f?.url || null };
    })();
    const visAnd = isOwner ? "" : "AND COALESCE(visibility, 'shared') = 'shared'";
    const { results: activeRows } = await env.DB.prepare(
      `SELECT id FROM jobs WHERE status NOT IN ('completed','failed','cancelled') ${visAnd} LIMIT 100`
    ).all();
    let moved = 0;
    for (const r of activeRows || []) {
      const res = await hooks.reassignJobAlbum(env, r.id, album, { allowPrivate: isOwner });
      if (res.ok) moved++;
    }
    await answer(`Moved ${moved} active job(s) \u2192 ${album.name || "No Album"}`);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }
  if (data.startsWith("p:move:")) {
    const parts = data.split(":");
    const jid = parts[2];
    const page = Number(parts[3]) || 0;
    const albums = await getAlbumsCached(env, state, false, isOwner).catch(() => state.albumCache);
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
    const p = Math.max(0, Math.min(totalPages - 1, page));
    const slice = albums.slice(p * perPage, (p + 1) * perPage);
    const kb = [
      [{ text: "\u{1F6AB} No Album (root)", callback_data: `p:mset:${jid}:none` }],
      ...slice.map((a) => [{ text: `\u{1F4C1} ${trunc(a.name, 36)}`, callback_data: `p:mset:${jid}:${a.id}` }])
    ];
    if (totalPages > 1) {
      const nav = [];
      if (p > 0) nav.push({ text: "\u25C0 Prev", callback_data: `p:move:${jid}:${p - 1}` });
      if (p < totalPages - 1) nav.push({ text: "Next \u25B6", callback_data: `p:move:${jid}:${p + 1}` });
      if (nav.length) kb.push(nav);
    }
    kb.push([{ text: "\u2B05 Back to Status", callback_data: "p:stat" }]);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      { text: `\u{1F4C1} <b>Move active job</b> <code>${escHtml(jid)}</code> to Bunkr album:`, keyboard: kb },
      { editMessageId: msgId }
    );
    await answer();
    return;
  }
  if (data.startsWith("p:mset:")) {
    const parts = data.split(":");
    const jid = parts[2];
    const target = parts[3];
    if (!isOwner && target !== "none") {
      const privSet = await getPrivateBunkrAlbumIds(env);
      if (privSet.has(target)) {
        await answer("Album not available", true);
        return;
      }
    }
    const album = target === "none" ? { id: null, name: null, url: null } : (() => {
      const f = state.albumCache.find((a) => a.id === target);
      return { id: target, name: f?.name || `Album #${target}`, url: f?.url || null };
    })();
    const res = await hooks.reassignJobAlbum(env, jid, album, { allowPrivate: isOwner });
    await answer(res.ok ? `Moved to ${album.name || "No Album"}` : res.error || "Could not move", !res.ok);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }
  await answer();
}
function expectedWebhookUrl(env, requestUrl) {
  const base = (env.APP_BASE_URL || (requestUrl ? new URL(requestUrl).origin : "https://squashvid.vercel.app")).trim().replace(/\/+$/, "");
  return `${base}/api/telegram/webhook`;
}
async function getTelegramBotStatus(env, requestUrl) {
  await ensureTelegramInboxTable(env);
  const [{ botToken, ownerId, webhookSecret }, allowedUsers, authCfg] = await Promise.all([
    resolveTelegramCreds(env),
    listTelegramAllowedUsers(env),
    getTelegramAuthConfig(env)
  ]);
  const expected = expectedWebhookUrl(env, requestUrl);
  const cntRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM telegram_inbox WHERE status = 'queued'").first();
  const inboxCount = Number(cntRow?.n || 0);
  if (!botToken) {
    return {
      configured: false,
      hasWebhookSecret: Boolean(webhookSecret),
      webhookActive: false,
      webhookUrl: "",
      expectedWebhookUrl: expected,
      pendingUpdates: 0,
      lastError: null,
      botUsername: null,
      botName: null,
      ownerIdLocked: Boolean(ownerId),
      ownerId: ownerId || null,
      ownerLabel: authCfg.ownerLabel || null,
      ownerUsername: authCfg.ownerUsername || null,
      ownerFirstName: authCfg.ownerFirstName || null,
      allowPasswordLogin: authCfg.allowPasswordLogin,
      allowedUsers,
      inboxCount
    };
  }
  const cleanOwner = normalizeTelegramUserId(ownerId || "");
  const [me, wh, ownerChat] = await Promise.all([
    tgApi(botToken, "getMe"),
    tgApi(botToken, "getWebhookInfo"),
    cleanOwner ? tgApi(botToken, "getChat", { chat_id: cleanOwner }).catch(() => ({
      ok: false,
      result: void 0
    })) : Promise.resolve({ ok: false, result: void 0 })
  ]);
  let ownerUsername = authCfg.ownerUsername || null;
  let ownerFirstName = authCfg.ownerFirstName || null;
  if (ownerChat.ok && ownerChat.result) {
    const nextU = ownerChat.result.username?.trim().slice(0, 60) || null;
    const nextF = ownerChat.result.first_name?.trim().slice(0, 80) || null;
    if (nextU !== (authCfg.ownerUsername || null) || nextF !== (authCfg.ownerFirstName || null)) {
      ownerUsername = nextU;
      ownerFirstName = nextF;
      await saveSettingKey(env, AUTH_CONFIG_KEY, {
        ...authCfg,
        ownerUsername: nextU || void 0,
        ownerFirstName: nextF || void 0
      }).catch(() => {
      });
    }
  }
  const whUrl = wh.ok ? String(wh.result?.url || "") : "";
  return {
    configured: Boolean(botToken && ownerId),
    hasWebhookSecret: Boolean(webhookSecret),
    webhookActive: Boolean(whUrl && whUrl === expected),
    webhookUrl: whUrl,
    expectedWebhookUrl: expected,
    pendingUpdates: Number(wh.result?.pending_update_count || 0),
    lastError: wh.result?.last_error_message || (!me.ok ? me.description || "Bot API error" : null),
    botUsername: me.result?.username || null,
    botName: me.result?.first_name || null,
    ownerIdLocked: Boolean(ownerId && /^\d+$/.test(ownerId)),
    ownerId: ownerId || null,
    ownerLabel: authCfg.ownerLabel || null,
    ownerUsername,
    ownerFirstName,
    allowPasswordLogin: authCfg.allowPasswordLogin,
    allowedUsers,
    inboxCount
  };
}
async function registerTelegramWebhook(env, requestUrl) {
  const { botToken, ownerId, webhookSecret } = await resolveTelegramCreds(env);
  if (!botToken) return { ok: false, error: "Telegram Bot Token is not configured." };
  if (!ownerId || !/^\d+$/.test(ownerId)) {
    return { ok: false, error: "Telegram Chat / Owner ID must be a numeric user ID." };
  }
  if (!webhookSecret) {
    return { ok: false, error: "TG_WEBHOOK_SECRET environment variable is missing on the server." };
  }
  const hookUrl = expectedWebhookUrl(env, requestUrl);
  const setRes = await tgApi(botToken, "setWebhook", {
    url: hookUrl,
    secret_token: webhookSecret,
    allowed_updates: ["message", "callback_query"],
    max_connections: 20,
    drop_pending_updates: false
  });
  if (!setRes.ok) {
    return { ok: false, error: setRes.description || "setWebhook failed" };
  }
  const commands = getSeedboxConfig(env) ? [
    ...BOT_COMMANDS.slice(0, 3),
    { command: "seedbox", description: "Browse & compress Seedbox torrents" },
    ...BOT_COMMANDS.slice(3)
  ] : BOT_COMMANDS;
  await tgApi(botToken, "setMyCommands", { commands });
  return { ok: true, webhookUrl: hookUrl };
}
async function deleteTelegramWebhook(env) {
  const { botToken } = await resolveTelegramCreds(env);
  if (!botToken) return { ok: false, error: "Telegram Bot Token is not configured." };
  const res = await tgApi(botToken, "deleteWebhook", { drop_pending_updates: false });
  return res.ok ? { ok: true } : { ok: false, error: res.description || "deleteWebhook failed" };
}
async function sendTelegramTestPing(env) {
  const { botToken, ownerId } = await resolveTelegramCreds(env);
  if (!botToken || !ownerId) return { ok: false, error: "Configure Telegram Bot Token & numeric Chat ID first." };
  const res = await tgApi(botToken, "sendMessage", {
    chat_id: ownerId,
    text: "\u2705 <b>Squash Bot connected!</b>\nForward any large video (up to 2 GB free / 4 GB Premium) or paste links right here.\nTap /menu anytime to pick Bunkr albums, presets & tune settings.",
    parse_mode: "HTML",
    reply_markup: { inline_keyboard: [[{ text: "\u{1F3AC} Open Inbox Panel", callback_data: "p:main" }]] }
  });
  return res.ok ? { ok: true } : { ok: false, error: res.description || "Failed to send test message" };
}
async function copyTelegramMessagesToRecipients(env, groups, recipientIds) {
  const { botToken } = await resolveTelegramCreds(env);
  if (!botToken) {
    return {
      ok: false,
      deliveredChatIds: [],
      failedRecipients: Object.fromEntries(recipientIds.map((r) => [r, "Bot token not configured"])),
      sourceMissing: false
    };
  }
  const delivered = [];
  const failed = {};
  let sourceMissing = false;
  const isSourceMissingErr = (desc) => {
    const low = desc.toLowerCase();
    return low.includes("message to copy not found") || low.includes("message_id_invalid") || low.includes("message_ids_empty") || low.includes("messages not found");
  };
  for (const rawRec of recipientIds) {
    const recId = String(rawRec || "").trim();
    if (!/^\d{5,16}$/.test(recId)) continue;
    let recFailedReason = "";
    for (const grp of groups) {
      const mids = Array.from(new Set(grp.messageIds.map((m) => Number(m)).filter((m) => Number.isInteger(m) && m > 0))).sort(
        (a, b) => a - b
      );
      if (!mids.length || !grp.fromChatId) continue;
      if (mids.length > 1) {
        const res = await tgApi(botToken, "copyMessages", {
          chat_id: recId,
          from_chat_id: grp.fromChatId,
          message_ids: mids
        });
        if (!res.ok) {
          const desc = res.description || "copyMessages failed";
          if (isSourceMissingErr(desc)) {
            sourceMissing = true;
            recFailedReason = desc;
            break;
          }
          let seqOk = true;
          for (const mid of mids) {
            const sr = await tgApi(botToken, "copyMessage", {
              chat_id: recId,
              from_chat_id: grp.fromChatId,
              message_id: mid
            });
            if (!sr.ok) {
              const sDesc = sr.description || desc;
              if (isSourceMissingErr(sDesc)) sourceMissing = true;
              recFailedReason = sDesc;
              seqOk = false;
              break;
            }
          }
          if (!seqOk) break;
        }
      } else {
        const buttons = [];
        if (grp.bunkrUrl && /^https?:\/\//i.test(grp.bunkrUrl)) buttons.push({ text: "\u{1F517} Open on Bunkr", url: grp.bunkrUrl });
        if (grp.albumUrl && /^https?:\/\//i.test(grp.albumUrl)) buttons.push({ text: "\u{1F4C2} Bunkr Album", url: formatBunkrAlbumUrl(grp.albumUrl) });
        const payload = {
          chat_id: recId,
          from_chat_id: grp.fromChatId,
          message_id: mids[0]
        };
        if (buttons.length > 0) {
          payload.reply_markup = { inline_keyboard: [buttons] };
        }
        const res = await tgApi(botToken, "copyMessage", payload);
        if (!res.ok) {
          const desc = res.description || "copyMessage failed";
          if (isSourceMissingErr(desc)) sourceMissing = true;
          recFailedReason = desc;
          break;
        }
      }
    }
    if (recFailedReason) {
      failed[recId] = recFailedReason;
      if (sourceMissing) break;
    } else {
      delivered.push(recId);
    }
  }
  return {
    ok: delivered.length > 0 && !sourceMissing,
    deliveredChatIds: delivered,
    failedRecipients: failed,
    sourceMissing
  };
}
async function reassignSingleJobAlbum(env, jobId, album, opts) {
  const row = await env.DB.prepare("SELECT id, status, visibility FROM jobs WHERE id = ?").bind(jobId).first();
  if (!row || opts?.allowPrivate === false && row.visibility === "private") {
    return { ok: false, error: "Job not found" };
  }
  if (["completed", "failed", "cancelled"].includes(row.status)) {
    return { ok: false, error: `Job already ${row.status}` };
  }
  await env.DB.prepare("UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, updated_at = ? WHERE id = ?").bind(album.id, album.name, album.url, nowIso(), jobId).run();
  const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = 'job'").bind(jobId).first();
  if (pRow?.payload_enc) {
    try {
      const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
      dec.album_id = album.id;
      dec.album_name = album.name;
      dec.album_url = album.url;
      const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
      await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ? AND kind = 'job'").bind(reEnc, jobId).run();
    } catch {
    }
  }
  return { ok: true, status: row.status };
}

// functions/_lib/seedbox-watcher.ts
var POLL_MIN_INTERVAL_MS = 8e3;
var lastPollRunMs = 0;
function expandSelectionToNums(expr) {
  if (!expr || expr === "all") return null;
  const out = /* @__PURE__ */ new Set();
  for (const part of String(expr).split(",")) {
    const t = part.trim();
    if (!t) continue;
    if (t.includes("-")) {
      const [a, b] = t.split("-", 2).map((s) => Number(s.trim()));
      if (Number.isInteger(a) && Number.isInteger(b) && a > 0 && b >= a && b - a <= 5e3) {
        for (let i = a; i <= b; i++) out.add(i);
      }
    } else if (/^\d+$/.test(t)) {
      const n = Number(t);
      if (n > 0) out.add(n);
    }
  }
  return out.size > 0 ? out : null;
}
function fmtSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec < 1024) return null;
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bytesPerSec / 1024)} KB/s`;
}
var PUB_STEPS = [51200, 204800, 512e3];
var MB = 1024 * 1024;
async function runPublicUploadGuardTick(env, hash, tor, selectedBytes, initialLimit) {
  const key = `sb_up_guard:${hash}`;
  const now = Date.now();
  const maxUploadCeiling = Math.min(500 * MB, Math.max(150 * MB, Math.round(Math.max(1, selectedBytes) * 0.15)));
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = ?").bind(key).first().catch(() => null);
  const st = row ? {
    stepIdx: 0,
    chokedSinceMs: 0,
    probeStartedMs: 0,
    probeBaselineDl: 0,
    cooldownUntilMs: 0,
    ceilingHit: false,
    ...safeJsonParse(row.value_json, {})
  } : {
    stepIdx: 0,
    chokedSinceMs: 0,
    probeStartedMs: 0,
    probeBaselineDl: 0,
    cooldownUntilMs: 0,
    ceilingHit: false
  };
  const curCap = PUB_STEPS[Math.max(0, Math.min(PUB_STEPS.length - 1, st.stepIdx))] || initialLimit || 51200;
  if (tor.uploadedBytes >= maxUploadCeiling) {
    if (!st.ceilingHit || st.stepIdx > 0) {
      await setSeedboxTorrentUploadLimit(env, hash, PUB_STEPS[0]);
      st.stepIdx = 0;
      st.probeStartedMs = 0;
      st.ceilingHit = true;
      await saveSettingKey(env, key, st).catch(() => {
      });
    }
    return;
  }
  if (st.probeStartedMs > 0) {
    if (now - st.probeStartedMs >= 45e3) {
      const improved = tor.dlspeed >= Math.max(st.probeBaselineDl * 1.4, st.probeBaselineDl + 250 * 1024);
      st.probeStartedMs = 0;
      if (!improved && st.stepIdx > 0) {
        st.stepIdx -= 1;
        st.cooldownUntilMs = now + 5 * 6e4;
        await setSeedboxTorrentUploadLimit(env, hash, PUB_STEPS[st.stepIdx]);
      }
      await saveSettingKey(env, key, st).catch(() => {
      });
    }
    return;
  }
  if (now < st.cooldownUntilMs) return;
  const isRareChoked = tor.numSeeds <= 2 && tor.numLeechs >= 3 && tor.dlspeed < 500 * 1024 && tor.upspeed >= curCap * 0.7;
  if (isRareChoked && st.stepIdx < PUB_STEPS.length - 1) {
    if (!st.chokedSinceMs) {
      st.chokedSinceMs = now;
      await saveSettingKey(env, key, st).catch(() => {
      });
      return;
    }
    if (now - st.chokedSinceMs >= 5e4) {
      st.stepIdx += 1;
      st.chokedSinceMs = 0;
      st.probeStartedMs = now;
      st.probeBaselineDl = tor.dlspeed;
      await setSeedboxTorrentUploadLimit(env, hash, PUB_STEPS[st.stepIdx]);
      await saveSettingKey(env, key, st).catch(() => {
      });
    }
  } else if (st.chokedSinceMs) {
    st.chokedSinceMs = 0;
    await saveSettingKey(env, key, st).catch(() => {
    });
  }
}
async function checkDeferredSeedboxJobs(env, opts = {}) {
  const nowMs = Date.now();
  if (!opts.force && nowMs - lastPollRunMs < POLL_MIN_INTERVAL_MS) {
    return { checked: 0, readyClaimed: 0, dispatched: 0, failed: 0, skippedThrottle: true };
  }
  lastPollRunMs = nowMs;
  const appSettings = await getAppSettings(env).catch(() => null);
  if (appSettings && appSettings.seedboxEnabled === false) {
    return { checked: 0, readyClaimed: 0, dispatched: 0, failed: 0 };
  }
  const { results } = await env.DB.prepare(
    `SELECT id, batch_id, title, selected_files, config_json, input_size_bytes,
            stage_label, progress_pct, speed_text, created_at, updated_at, visibility
     FROM jobs
     WHERE status = 'downloading'
       AND gh_run_id IS NULL
       AND INSTR(config_json, '"seedboxDeferred":true') > 0
     ORDER BY created_at ASC
     LIMIT 60`
  ).all();
  const rows = results || [];
  if (!rows.length) {
    return { checked: 0, readyClaimed: 0, dispatched: 0, failed: 0 };
  }
  const parsed = rows.map((r) => ({
    row: r,
    cfg: safeJsonParse(r.config_json, {}),
    hash: ""
  }));
  for (const item of parsed) {
    item.hash = String(item.cfg.seedboxHash || "").trim().toLowerCase();
  }
  const uniqueHashes = Array.from(new Set(parsed.map((p) => p.hash).filter((h) => /^[a-f0-9]{32,64}$/.test(h))));
  if (!uniqueHashes.length) {
    return { checked: rows.length, readyClaimed: 0, dispatched: 0, failed: 0 };
  }
  const { label: sbLabel, byHash } = await getSeedboxTorrentsByHashes(env, uniqueHashes, 5e3);
  const anyFound = byHash.size > 0;
  const filesByHash = /* @__PURE__ */ new Map();
  const guardDoneHashes = /* @__PURE__ */ new Set();
  const readyItems = [];
  let failedCount = 0;
  for (const item of parsed) {
    const { row, cfg, hash } = item;
    const tor = byHash.get(hash);
    if (!tor) {
      const ageMs = nowMs - (Date.parse(row.created_at) || nowMs);
      if (anyFound && ageMs > 9e4) {
        const ts = nowIso();
        await env.DB.prepare(
          `UPDATE jobs SET status = 'failed', stage_label = 'Failed', speed_text = NULL, eta_sec = NULL,
           error_message = 'Torrent was removed from Seedbox before download finished.',
           updated_at = ?, completed_at = ?
           WHERE id = ? AND status = 'downloading' AND gh_run_id IS NULL`
        ).bind(ts, ts, row.id).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(row.id).run();
        await logActivity(env, {
          level: "err",
          category: "seedbox",
          action: "seedbox.missing",
          message: `Torrent removed from ${sbLabel} before "${row.title.slice(0, 70)}" completed`,
          entityId: row.id,
          visibility: row.visibility === "private" ? "private" : "shared",
          details: { hash }
        });
        failedCount += 1;
      }
      continue;
    }
    const st = String(tor.state || "");
    if (st === "error" || st === "missingFiles") {
      const ts = nowIso();
      await env.DB.prepare(
        `UPDATE jobs SET status = 'failed', stage_label = 'Failed', speed_text = NULL, eta_sec = NULL,
         error_message = ?, updated_at = ?, completed_at = ?
         WHERE id = ? AND status = 'downloading' AND gh_run_id IS NULL`
      ).bind(`${sbLabel} reported torrent error (${st}).`, ts, ts, row.id).run();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(row.id).run();
      await logActivity(env, {
        level: "err",
        category: "seedbox",
        action: "seedbox.torrent_error",
        message: `${sbLabel} torrent error (${st}) for "${row.title.slice(0, 70)}"`,
        entityId: row.id,
        visibility: row.visibility === "private" ? "private" : "shared",
        details: { hash, state: st }
      });
      failedCount += 1;
      continue;
    }
    const isMetaOrChecking = st === "metaDL" || st === "checkingDL" || st === "allocating";
    const hasFileFilter = Boolean(
      row.selected_files && row.selected_files !== "all" || Array.isArray(cfg.seedboxSelectedPaths) && cfg.seedboxSelectedPaths.length > 0
    );
    let isReady = false;
    let pct = Math.max(0, Math.min(100, tor.progress * 100));
    if (!isMetaOrChecking && tor.progress >= 0.9999) {
      isReady = true;
      pct = 100;
    } else if (!isMetaOrChecking && hasFileFilter) {
      let qFiles = filesByHash.get(hash);
      if (!qFiles) {
        qFiles = await getSeedboxTorrentRawFiles(env, hash, 6e3);
        filesByHash.set(hash, qFiles);
      }
      if (qFiles.length > 0) {
        const selIds = expandSelectionToNums(row.selected_files);
        const selPaths = Array.isArray(cfg.seedboxSelectedPaths) && cfg.seedboxSelectedPaths.length > 0 ? new Set(cfg.seedboxSelectedPaths.map(normalizeRelPath).filter(Boolean)) : null;
        const ev = evaluateSeedboxFilesReadiness(qFiles, selIds, selPaths, true);
        if (ev.matchedCount > 0) {
          isReady = ev.ready;
          pct = Math.max(0, Math.min(100, ev.progress * 100));
        }
      }
    }
    if (isReady) {
      if (tor.progress >= 0.9999 && cfg.seedboxPublicAutoUpload) {
        await env.DB.prepare("DELETE FROM settings WHERE key = ?").bind(`sb_up_guard:${hash}`).run().catch(() => {
        });
      }
      readyItems.push({ row, cfg, hash });
      continue;
    }
    if (cfg.seedboxPublicAutoUpload && !guardDoneHashes.has(hash)) {
      guardDoneHashes.add(hash);
      await runPublicUploadGuardTick(
        env,
        hash,
        tor,
        Number(row.input_size_bytes || tor.sizeBytes || 0),
        Number(cfg.seedboxInitialUpLimitBytes || 51200)
      ).catch(() => {
      });
    }
    const mappedPct = Number((12 + pct / 100 * 9).toFixed(1));
    const spd = fmtSpeed(tor.dlspeed);
    const eta = tor.dlspeed > 0 && tor.eta > 0 && tor.eta < 86400 * 7 ? tor.eta : null;
    const nextLabel = isMetaOrChecking ? `${sbLabel}: ${st === "metaDL" ? "Fetching metadata" : "Checking files"} (${pct.toFixed(1)}%)` : tor.dlspeed > 0 ? `${sbLabel}: Downloading ${pct.toFixed(1)}% (${tor.numSeeds}s/${tor.numLeechs}p)` : `${sbLabel}: ${pct > 0 ? `Stalled at ${pct.toFixed(1)}%` : "Waiting for peers"} (${tor.numSeeds} seeds, ${tor.numLeechs} peers)`;
    const lastUpdMs = Date.parse(row.updated_at) || 0;
    const changed = row.stage_label !== nextLabel || Math.abs(Number(row.progress_pct || 0) - mappedPct) >= 0.1 || (row.speed_text || null) !== spd || nowMs - lastUpdMs >= 45e3;
    if (changed) {
      await env.DB.prepare(
        `UPDATE jobs SET progress_pct = ?, stage_label = ?, speed_text = ?, eta_sec = ?, updated_at = ?
         WHERE id = ? AND status = 'downloading' AND gh_run_id IS NULL`
      ).bind(mappedPct, nextLabel, spd, eta, nowIso(), row.id).run().catch(() => {
      });
    }
  }
  if (!readyItems.length) {
    return { checked: rows.length, readyClaimed: 0, dispatched: 0, failed: failedCount };
  }
  const claimed = [];
  for (const item of readyItems) {
    const nextCfg = { ...item.cfg, seedboxDeferred: false };
    const ts = nowIso();
    const res = await env.DB.prepare(
      `UPDATE jobs
       SET status = 'queued',
           stage_label = ?,
           progress_pct = 21.0,
           speed_text = NULL,
           eta_sec = NULL,
           config_json = ?,
           updated_at = ?
       WHERE id = ?
         AND status = 'downloading'
         AND gh_run_id IS NULL
         AND INSTR(config_json, '"seedboxDeferred":true') > 0`
    ).bind(`${sbLabel}: Ready (100%) \xB7 starting GitHub runner...`, JSON.stringify(nextCfg), ts, item.row.id).run();
    const changes = Number(res.meta?.changes || 0);
    if (changes === 1) {
      claimed.push({ row: item.row, prevCfg: item.cfg, nextCfg });
    }
  }
  if (!claimed.length) {
    return { checked: rows.length, readyClaimed: 0, dispatched: 0, failed: failedCount };
  }
  const groups = /* @__PURE__ */ new Map();
  for (const c of claimed) {
    const gKey = c.row.batch_id || c.row.id;
    const list = groups.get(gKey) || [];
    list.push(c);
    groups.set(gKey, list);
  }
  let dispatchedCount = 0;
  for (const [, grp] of groups.entries()) {
    const ids = grp.map((g) => g.row.id);
    const maxPar = Math.max(
      1,
      Math.min(
        MAX_PARALLEL_RUNNERS,
        Number(grp[0].prevCfg.seedboxDeferredMaxParallel || MAX_PARALLEL_RUNNERS),
        ids.length
      )
    );
    const grpVisibility = grp.some((g) => g.row.visibility === "private") ? "private" : "shared";
    try {
      const dispatched = await dispatchCompressWorkflow(env, ids, maxPar);
      await saveDispatchedRunInfo(env, ids, dispatched);
      dispatchedCount += ids.length;
      await logActivity(env, {
        level: "ok",
        category: "seedbox",
        action: "seedbox.ready_dispatch",
        message: `${sbLabel} reached 100% \u2014 auto-started ${ids.length} GitHub runner${ids.length === 1 ? "" : "s"} (${opts.source || "watcher"})`,
        entityId: grp[0].row.batch_id || ids[0],
        visibility: grpVisibility,
        details: { count: ids.length, runId: dispatched.runId, source: opts.source || "watcher" }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "GitHub dispatch failed";
      const ts = nowIso();
      for (const g of grp) {
        await env.DB.prepare(
          `UPDATE jobs
           SET status = 'downloading',
               stage_label = ?,
               progress_pct = 21.0,
               config_json = ?,
               updated_at = ?
           WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`
        ).bind(`${sbLabel}: Ready (100%) \xB7 GitHub busy, auto-retrying...`, JSON.stringify(g.prevCfg), ts, g.row.id).run().catch(() => {
        });
      }
      await logActivity(env, {
        level: "warn",
        category: "github",
        action: "seedbox.dispatch_retry_later",
        message: `${sbLabel} ready (100%) but GitHub dispatch failed (${msg.slice(0, 140)}) \u2014 will auto-retry on next tick`,
        entityId: grp[0].row.batch_id || ids[0],
        visibility: grpVisibility
      });
    }
  }
  return {
    checked: rows.length,
    readyClaimed: claimed.length,
    dispatched: dispatchedCount,
    failed: failedCount
  };
}

// functions/_lib/retry-watcher.ts
var MAX_DEFERRED_RETRIES = 15;
var POLL_COOLDOWN_MS = 2e4;
var lastPollCheckMs = 0;
var ELIGIBLE_SOURCE_TYPES = /* @__PURE__ */ new Set([
  "bunkr",
  "direct",
  "archive",
  "gofile",
  "pixeldrain",
  "mediafire",
  "dropbox",
  "embed",
  "ytdlp",
  "hls",
  "auto"
]);
var PERMANENT_ERROR_RE = /\b(404|410|not found|deleted|invalid password|wrong password|encrypted archive|html webpage|ffmpeg|encoder|corrupt|unsupported|quota|bunkr upload failed|telegram|cancelled|invalid url|zero files|no downloadable files)\b/i;
var TRANSIENT_ERROR_RE = /(read timed out|connect\s*timeout|connection timed out|timeouterror|timed out|download stalled|download interrupted after|http\s*(408|425|429|500|502|503|504|520|521|522|523|524)\b|incompleteread|chunkedencodingerror|connectionerror|connection broken|connection reset|remote end closed|bunkr metadata api|bunkr cdn sign api|could not resolve bunkr file download page)/i;
function getRetryIntervalMs(attemptNumber) {
  if (attemptNumber <= 6) return 5 * 6e4;
  if (attemptNumber <= 12) return 10 * 6e4;
  return 15 * 6e4;
}
function formatWaitMin(ms) {
  const m = Math.max(1, Math.round(ms / 6e4));
  return `${m}m`;
}
function extractCdnHost(errorMsg) {
  const m = errorMsg.match(/host=['"]([a-z0-9.-]+\.[a-z]{2,})['"]/i);
  return m ? m[1].toLowerCase() : null;
}
function isTransientSourceFailure(sourceType, errorMsg, outputSizeBytes) {
  const st = (sourceType || "auto").toLowerCase();
  if (!ELIGIBLE_SOURCE_TYPES.has(st)) return false;
  if (typeof outputSizeBytes === "number" && outputSizeBytes > 0) return false;
  const err = (errorMsg || "").trim();
  if (!err) return false;
  if (PERMANENT_ERROR_RE.test(err)) return false;
  return TRANSIENT_ERROR_RE.test(err);
}
function buildDeferredStageLabel(state) {
  const hostNote = state.cdnHost ? ` (${state.cdnHost})` : "";
  const waitMs = Math.max(6e4, Date.parse(state.nextCheckAt) - Date.now());
  return `Source offline${hostNote} \xB7 auto-retry ${state.attempt}/${state.maxAttempts} \xB7 next in ${formatWaitMin(waitMs)}`;
}
async function probeDirectHttpReachable(rawUrl, referer) {
  let host = "";
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return { status: "not_found" };
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 4500);
  try {
    const hdrs = {
      Range: "bytes=0-0",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
    };
    if (referer) hdrs.Referer = referer;
    const r = await fetch(rawUrl, { method: "GET", headers: hdrs, redirect: "follow", signal: ac.signal });
    try {
      await r.body?.cancel();
    } catch {
    }
    if (r.status === 404 || r.status === 410) return { status: "not_found", httpStatus: r.status, host };
    if (r.status === 408 || r.status === 429 || r.status >= 500) {
      return { status: "transient", httpStatus: r.status, host };
    }
    return { status: "ok", httpStatus: r.status, host };
  } catch {
    return { status: "transient", host };
  } finally {
    clearTimeout(timer);
  }
}
async function checkDeferredRetryJobs(env, opts = {}) {
  const nowMs = Date.now();
  if (!opts.force && nowMs - lastPollCheckMs < POLL_COOLDOWN_MS) {
    return { checked: 0, stillOffline: 0, dispatched: 0, failed: 0 };
  }
  lastPollCheckMs = nowMs;
  const { results } = await env.DB.prepare(
    `SELECT id, batch_id, title, source_url, source_type, config_json, updated_at, visibility
     FROM jobs
     WHERE status = 'queued'
       AND gh_run_id IS NULL
       AND INSTR(config_json, '"deferredRetry":{"active":true') > 0
     ORDER BY updated_at ASC
     LIMIT 20`
  ).all();
  const rows = results || [];
  if (!rows.length) {
    return { checked: 0, stillOffline: 0, dispatched: 0, failed: 0 };
  }
  let checked = 0;
  let stillOffline = 0;
  let dispatched = 0;
  let failed = 0;
  const maxProbesThisTick = 6;
  for (const row of rows) {
    if (checked >= maxProbesThisTick) break;
    const cfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
    const dr = cfg.deferredRetry;
    if (!dr || !dr.active) continue;
    const dueMs = Date.parse(dr.nextCheckAt || "");
    if (Number.isFinite(dueMs) && nowMs < dueMs) continue;
    checked++;
    const ts = nowIso();
    const st = (row.source_type || "auto").toLowerCase();
    const isBunkrFile = st === "bunkr" && !/\/a\/[A-Za-z0-9_-]+/i.test(row.source_url || "");
    let probeOutcome = "ready";
    let detectedHost = dr.cdnHost || null;
    let probeErr = dr.lastError || "Source temporarily unreachable";
    if (isBunkrFile) {
      const bf = await resolveBunkrFileMeta(row.source_url, env).catch(() => null);
      if (bf?.notFound) {
        probeOutcome = "not_found";
        probeErr = bf.error || "Bunkr file not found or deleted (HTTP 404)";
      } else if (!bf || !bf.ok || bf.cdnReachable === false) {
        probeOutcome = "offline";
        if (bf?.cdnHost) detectedHost = bf.cdnHost;
        probeErr = bf?.cdnStatus ? `Bunkr CDN ${detectedHost || ""} returned HTTP ${bf.cdnStatus}`.trim() : `Bunkr CDN ${detectedHost || ""} timed out`.trim();
      } else {
        probeOutcome = "ready";
        if (bf.cdnHost) detectedHost = bf.cdnHost;
      }
    } else if ((st === "direct" || st === "archive") && /^https?:\/\//i.test(row.source_url || "") && (!Array.isArray(cfg.sourceUrls) || cfg.sourceUrls.length <= 1)) {
      const pr = await probeDirectHttpReachable(row.source_url, cfg.referer || void 0);
      if (pr.host) detectedHost = pr.host;
      if (pr.status === "not_found") {
        probeOutcome = "not_found";
        probeErr = `Source file not found (HTTP ${pr.httpStatus || 404})`;
      } else if (pr.status === "transient") {
        probeOutcome = "offline";
        probeErr = pr.httpStatus ? `Source ${detectedHost || ""} returned HTTP ${pr.httpStatus}`.trim() : `Source ${detectedHost || ""} timed out`.trim();
      } else {
        probeOutcome = "ready";
      }
    }
    if (probeOutcome === "not_found") {
      const cleanCfg = { ...cfg };
      delete cleanCfg.deferredRetry;
      await env.DB.prepare(
        `UPDATE jobs
         SET status = 'failed', stage_label = 'Failed', error_message = ?, config_json = ?, updated_at = ?, completed_at = ?
         WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`
      ).bind(probeErr, JSON.stringify(cleanCfg), ts, ts, row.id).run();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(row.id).run();
      failed++;
      continue;
    }
    if (probeOutcome === "offline") {
      const nextAttempt = dr.attempt + 1;
      if (nextAttempt > dr.maxAttempts) {
        const cleanCfg = { ...cfg };
        delete cleanCfg.deferredRetry;
        const finalErr = `Source stayed unreachable after ${dr.maxAttempts} auto-checks (~2h): ${probeErr}`;
        await env.DB.prepare(
          `UPDATE jobs
           SET status = 'failed', stage_label = 'Failed', error_message = ?, config_json = ?, updated_at = ?, completed_at = ?
           WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`
        ).bind(finalErr, JSON.stringify(cleanCfg), ts, ts, row.id).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(row.id).run();
        await logActivity(env, {
          level: "err",
          category: "job",
          action: "job.deferred_retry_exhausted",
          message: `"${row.title.slice(0, 70)}" stayed unreachable after ${dr.maxAttempts} checks`,
          entityId: row.id,
          visibility: row.visibility === "private" ? "private" : "shared"
        }).catch(() => {
        });
        failed++;
      } else {
        const intervalMs = getRetryIntervalMs(nextAttempt);
        const nextDr = {
          ...dr,
          active: true,
          attempt: nextAttempt,
          nextCheckAt: new Date(nowMs + intervalMs).toISOString(),
          lastError: probeErr.slice(0, 300),
          cdnHost: detectedHost
        };
        const nextCfg2 = { ...cfg, deferredRetry: nextDr };
        await env.DB.prepare(
          `UPDATE jobs
           SET stage_label = ?, config_json = ?, updated_at = ?
           WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL
             AND INSTR(config_json, '"deferredRetry":{"active":true') > 0`
        ).bind(buildDeferredStageLabel(nextDr), JSON.stringify(nextCfg2), ts, row.id).run();
        stillOffline++;
      }
      continue;
    }
    const claimedDr = {
      ...dr,
      active: false,
      cdnHost: detectedHost
    };
    const nextCfg = { ...cfg, deferredRetry: claimedDr };
    const claimRes = await env.DB.prepare(
      `UPDATE jobs
       SET stage_label = ?, config_json = ?, updated_at = ?
       WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL
         AND INSTR(config_json, '"deferredRetry":{"active":true') > 0`
    ).bind("Source back online \xB7 starting GitHub runner...", JSON.stringify(nextCfg), ts, row.id).run();
    const changes = Number(claimRes.meta?.changes || 0);
    if (changes !== 1) continue;
    try {
      const disp = await dispatchCompressWorkflow(env, [row.id], 1);
      await saveDispatchedRunInfo(env, [row.id], disp);
      dispatched++;
      await logActivity(env, {
        level: "ok",
        category: "job",
        action: "job.deferred_retry_dispatched",
        message: `"${row.title.slice(0, 70)}" came back online \u2014 auto-started runner (check ${dr.attempt}/${dr.maxAttempts})`,
        entityId: row.id,
        visibility: row.visibility === "private" ? "private" : "shared",
        details: { runId: disp.runId, attempt: dr.attempt, cdnHost: detectedHost }
      }).catch(() => {
      });
    } catch {
      const rollbackDr = {
        ...dr,
        active: true,
        nextCheckAt: new Date(nowMs + 2 * 6e4).toISOString()
      };
      const rbCfg = { ...cfg, deferredRetry: rollbackDr };
      await env.DB.prepare(
        `UPDATE jobs SET stage_label = ?, config_json = ?, updated_at = ?
         WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`
      ).bind("Source online \xB7 GitHub busy, retrying shortly...", JSON.stringify(rbCfg), nowIso(), row.id).run().catch(() => {
      });
    }
  }
  return { checked, stillOffline, dispatched, failed };
}
async function triggerDeferredRetryNow(env, jobId, allowPrivate = true) {
  const row = await env.DB.prepare(
    `SELECT id, title, status, gh_run_id, config_json, visibility FROM jobs WHERE id = ?`
  ).bind(jobId).first();
  if (!row || !allowPrivate && row.visibility === "private") return { ok: false, error: "Job not found" };
  const cfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
  if (row.status !== "queued" || row.gh_run_id || !cfg.deferredRetry?.active) {
    return { ok: false, error: "Job is not waiting for auto-retry" };
  }
  const ts = nowIso();
  const nextDr = { ...cfg.deferredRetry, active: false };
  const nextCfg = { ...cfg, deferredRetry: nextDr };
  const claim = await env.DB.prepare(
    `UPDATE jobs
     SET stage_label = 'Retrying now \xB7 starting GitHub runner...', config_json = ?, updated_at = ?
     WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL
       AND INSTR(config_json, '"deferredRetry":{"active":true') > 0`
  ).bind(JSON.stringify(nextCfg), ts, jobId).run();
  if (Number(claim.meta?.changes || 0) !== 1) {
    return { ok: false, error: "Job was already dispatched" };
  }
  try {
    const disp = await dispatchCompressWorkflow(env, [jobId], 1);
    await saveDispatchedRunInfo(env, [jobId], disp);
    return { ok: true, runId: disp.runId };
  } catch (err) {
    await env.DB.prepare(
      `UPDATE jobs SET stage_label = ?, config_json = ?, updated_at = ? WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`
    ).bind(buildDeferredStageLabel(cfg.deferredRetry), row.config_json, nowIso(), jobId).run().catch(() => {
    });
    return { ok: false, error: err instanceof Error ? err.message : "GitHub dispatch failed" };
  }
}

// functions/_lib/bunkr-transfer.ts
var MAX_BUNKR_TRANSFER_ATTEMPTS = 48;
var POLL_COOLDOWN_MS2 = 25e3;
var lastTransferPollMs = 0;
function parseBunkrTransferParentId(id) {
  const m = String(id || "").match(/^btr_([A-Za-z0-9_-]+)__[A-Za-z0-9_-]+$/);
  return m ? m[1] : null;
}
function getTransferCheckIntervalMs(attempt) {
  if (attempt <= 10) return 3 * 6e4;
  if (attempt <= 24) return 10 * 6e4;
  return 30 * 6e4;
}
function normalizeFallbackReleasePayload(raw) {
  if (!raw || typeof raw !== "object") return null;
  const o = raw;
  const repo = String(o.repo || "").trim();
  const releaseTag = String(o.release_tag || o.releaseTag || "").trim();
  const ridNum = Number(o.release_id ?? o.releaseId ?? 0);
  const releaseId = Number.isFinite(ridNum) && ridNum > 0 ? ridNum : null;
  const rawAssets = Array.isArray(o.assets) ? o.assets : [];
  const assets = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== "object") continue;
    const a = item;
    const assetId = Number(a.assetId ?? a.asset_id ?? 0);
    if (!Number.isFinite(assetId) || assetId <= 0) continue;
    const displayName = String(a.displayName ?? a.display_name ?? a.assetName ?? "video.mp4").trim();
    const assetName = String(a.assetName ?? a.asset_name ?? displayName).trim();
    assets.push({
      assetId,
      assetName,
      displayName,
      originalName: a.originalName ? String(a.originalName) : null,
      size: Math.max(0, Number(a.size || 0)),
      partIndex: Math.max(1, Number(a.partIndex ?? a.part_index ?? 1)),
      partTotal: Math.max(1, Number(a.partTotal ?? a.part_total ?? 1)),
      inputSizeBytes: typeof a.inputSizeBytes === "number" ? a.inputSizeBytes : null,
      durationSec: typeof a.durationSec === "number" ? a.durationSec : null,
      skippedReencode: Number(a.skippedReencode ?? a.skipped_reencode ?? 0),
      fallbackUrl: a.fallbackUrl ? String(a.fallbackUrl) : null,
      transferred: Boolean(a.transferred)
    });
  }
  if (!repo || !releaseTag || assets.length === 0) return null;
  return { repo, releaseTag, releaseId, assets };
}
function createInitialBunkrTransferState(info, nowMs = Date.now()) {
  const ts = new Date(nowMs).toISOString();
  const nextAt = new Date(nowMs + 2 * 6e4).toISOString();
  return {
    status: "waiting",
    repo: info.repo,
    releaseTag: info.releaseTag,
    releaseId: info.releaseId,
    assets: info.assets,
    transferId: null,
    attempts: 0,
    maxAttempts: MAX_BUNKR_TRANSFER_ATTEMPTS,
    nextCheckAt: nextAt,
    stageLabel: "Saved to private GitHub Release \xB7 waiting for Bunkr",
    progressPct: 0,
    speedText: null,
    etaSec: null,
    ghRunId: null,
    ghRunUrl: null,
    error: null,
    startedAt: ts,
    updatedAt: ts,
    completedAt: null
  };
}
async function dispatchBunkrTransferForJob(env, row, cfg, bt, opts = {}) {
  const pendingAssets = (bt.assets || []).filter((a) => !a.transferred && a.assetId > 0);
  const ts = nowIso();
  if (pendingAssets.length === 0) {
    if (bt.releaseTag) {
      await deleteReleaseByTag(env, bt.releaseTag, bt.repo).catch(() => {
      });
    }
    const doneCfg = {
      ...cfg,
      bunkrTransfer: {
        ...bt,
        status: "completed",
        stageLabel: "Transferred to Bunkr",
        progressPct: 100,
        nextCheckAt: null,
        error: null,
        updatedAt: ts,
        completedAt: ts
      }
    };
    const hasTg = Array.isArray(cfg.telegramSentRecipients) && cfg.telegramSentRecipients.length > 0;
    await env.DB.prepare(
      `UPDATE jobs SET destination = ?, release_tag = NULL, config_json = ?, updated_at = ? WHERE id = ?`
    ).bind(hasTg ? "both" : "bunkr", JSON.stringify(doneCfg), ts, row.id).run();
    return { ok: true };
  }
  const transferId = `btr_${row.id}__${randomId("").slice(0, 8)}`;
  const chunkMb = opts.bunkrChunkMb || (await getAppSettings(env)).bunkrChunkMb || 50;
  const nextBt = {
    ...bt,
    status: "queued",
    transferId,
    nextCheckAt: null,
    stageLabel: opts.manual ? "Starting Bunkr transfer..." : "Bunkr online \u2014 starting transfer...",
    progressPct: 0,
    speedText: null,
    etaSec: null,
    ghRunId: null,
    ghRunUrl: null,
    error: null,
    updatedAt: ts
  };
  const nextCfg = { ...cfg, bunkrTransfer: nextBt };
  const claim = await env.DB.prepare(
    `UPDATE jobs
     SET config_json = ?, updated_at = ?
     WHERE id = ?
       AND status = 'completed'
       AND release_tag IS NOT NULL
       AND INSTR(config_json, '"bunkrTransfer"') > 0
       AND (INSTR(config_json, '"status":"waiting"') > 0 OR INSTR(config_json, '"status":"failed"') > 0)`
  ).bind(JSON.stringify(nextCfg), ts, row.id).run();
  if (Number(claim.meta?.changes || 0) === 0) {
    return { ok: false, error: "Transfer already queued or running" };
  }
  const transferPayload = {
    bunkr_transfer_mode: true,
    parent_job_id: row.id,
    title: row.title,
    repo: bt.repo,
    release_tag: bt.releaseTag,
    release_id: bt.releaseId || null,
    assets: pendingAssets,
    album_id: row.album_id,
    album_name: row.album_name,
    album_url: row.album_url,
    custom_name: cfg.customName || "",
    bunkr_chunk_mb: chunkMb
  };
  const encPayload = await encryptPayloadAesGcm(transferPayload, env.PAYLOAD_SECRET);
  await env.DB.prepare(
    `INSERT OR REPLACE INTO job_payloads (id, kind, payload_enc, fetch_count, created_at)
     VALUES (?, 'job', ?, 0, ?)`
  ).bind(transferId, encPayload, ts).run();
  try {
    const dispatched = await dispatchCompressWorkflow(env, [transferId], 1);
    if (dispatched.runId || dispatched.htmlUrl) {
      nextBt.ghRunId = dispatched.runId;
      nextBt.ghRunUrl = dispatched.htmlUrl;
      await env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify({ ...cfg, bunkrTransfer: nextBt }), nowIso(), row.id).run().catch(() => {
      });
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "GitHub Actions dispatch failed";
    const rollbackBt = {
      ...bt,
      status: "waiting",
      transferId: null,
      nextCheckAt: new Date(Date.now() + 2 * 6e4).toISOString(),
      stageLabel: "Transfer dispatch failed \u2014 retrying soon",
      error: errMsg.slice(0, 300),
      updatedAt: nowIso()
    };
    await env.DB.batch([
      env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(
        JSON.stringify({ ...cfg, bunkrTransfer: rollbackBt }),
        nowIso(),
        row.id
      ),
      env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(transferId)
    ]);
    return { ok: false, error: errMsg };
  }
  await logActivity(env, {
    level: "info",
    category: "job",
    action: "bunkr.transfer_started",
    message: `Started private Release \u2192 Bunkr transfer for "${row.title.slice(0, 75)}" (${pendingAssets.length} file${pendingAssets.length === 1 ? "" : "s"})`,
    entityId: row.id,
    visibility: row.visibility === "private" ? "private" : "shared"
  }).catch(() => {
  });
  return { ok: true, transferId };
}
async function reconcileStaleBunkrTransfers(env, nowMs = Date.now()) {
  const { results } = await env.DB.prepare(
    `SELECT id, title, config_json
     FROM jobs
     WHERE status = 'completed'
       AND release_tag IS NOT NULL
       AND INSTR(config_json, '"bunkrTransfer"') > 0
       AND (INSTR(config_json, '"status":"queued"') > 0 OR INSTR(config_json, '"status":"running"') > 0)
     ORDER BY updated_at ASC
     LIMIT 20`
  ).all();
  if (!results?.length) return 0;
  let resetCount = 0;
  for (const row of results) {
    const cfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
    const bt = cfg.bunkrTransfer;
    if (!bt || bt.status !== "queued" && bt.status !== "running") continue;
    const updMs = Date.parse(bt.updatedAt || bt.startedAt || "");
    const ageMs = Number.isFinite(updMs) ? nowMs - updMs : 0;
    if (ageMs < 9e4) continue;
    let isDead = false;
    let reason = "Transfer runner stopped unexpectedly \u2014 re-queued";
    if (bt.ghRunId) {
      const run = await getWorkflowRun(env, bt.ghRunId).catch(() => null);
      if (run && run.status === "completed") {
        isDead = true;
        reason = `Transfer runner ended (${run.conclusion || "stopped"}) \u2014 re-queued`;
      }
    } else if (ageMs > 6 * 6e4) {
      isDead = true;
    }
    if (isDead) {
      const ts = nowIso();
      const nextAttempt = bt.attempts + 1;
      const exhausted = nextAttempt > bt.maxAttempts;
      cfg.bunkrTransfer = {
        ...bt,
        status: exhausted ? "failed" : "waiting",
        transferId: null,
        attempts: nextAttempt,
        nextCheckAt: exhausted ? null : new Date(nowMs + 2 * 6e4).toISOString(),
        stageLabel: exhausted ? "Auto-transfer paused (click Transfer to Bunkr)" : reason,
        speedText: null,
        etaSec: null,
        error: reason,
        updatedAt: ts
      };
      await env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(cfg), ts, row.id).run();
      if (bt.transferId) {
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(bt.transferId).run().catch(() => {
        });
      }
      resetCount++;
    }
  }
  return resetCount;
}
async function checkPendingBunkrTransfers(env, opts = {}) {
  const nowMs = Date.now();
  if (!opts.force && nowMs - lastTransferPollMs < POLL_COOLDOWN_MS2) {
    return { reconciled: 0, waiting: 0, bunkrOnline: null, dispatched: 0, stillDown: 0 };
  }
  lastTransferPollMs = nowMs;
  const reconciled = await reconcileStaleBunkrTransfers(env, nowMs).catch(() => 0);
  const { results } = await env.DB.prepare(
    `SELECT id, title, album_id, album_name, album_url, release_tag, config_json, updated_at, visibility
     FROM jobs
     WHERE status = 'completed'
       AND release_tag IS NOT NULL
       AND INSTR(config_json, '"bunkrTransfer"') > 0
       AND INSTR(config_json, '"status":"waiting"') > 0
     ORDER BY updated_at ASC
     LIMIT 12`
  ).all();
  const rows = results || [];
  if (!rows.length) {
    return { reconciled, waiting: 0, bunkrOnline: null, dispatched: 0, stillDown: 0 };
  }
  const due = [];
  for (const row of rows) {
    const cfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
    const bt = cfg.bunkrTransfer;
    if (!bt || bt.status !== "waiting") continue;
    const dueMs = Date.parse(bt.nextCheckAt || "");
    if (Number.isFinite(dueMs) && nowMs < dueMs) continue;
    due.push({ row, cfg, bt });
  }
  if (!due.length) {
    return { reconciled, waiting: rows.length, bunkrOnline: null, dispatched: 0, stillDown: 0 };
  }
  const health = await bunkrCheck(env);
  if (!health.ok) {
    const ts = nowIso();
    const errText = health.error || "Bunkr still unavailable";
    for (const { row, cfg, bt } of due) {
      const nextAttempt = bt.attempts + 1;
      const exhausted = nextAttempt > bt.maxAttempts;
      const intervalMs = getTransferCheckIntervalMs(nextAttempt);
      const nextBt = {
        ...bt,
        status: exhausted ? "failed" : "waiting",
        attempts: nextAttempt,
        nextCheckAt: exhausted ? null : new Date(nowMs + intervalMs).toISOString(),
        stageLabel: exhausted ? `Auto-checks paused after ${bt.maxAttempts} tries \u2014 file safe in private Release` : `Saved to private Release \xB7 Bunkr offline (${errText})`,
        error: errText,
        updatedAt: ts
      };
      await env.DB.prepare(
        `UPDATE jobs SET config_json = ?, updated_at = ?
         WHERE id = ? AND INSTR(config_json, '"status":"waiting"') > 0`
      ).bind(JSON.stringify({ ...cfg, bunkrTransfer: nextBt }), ts, row.id).run().catch(() => {
      });
    }
    return { reconciled, waiting: rows.length, bunkrOnline: false, dispatched: 0, stillDown: due.length };
  }
  const settings = await getAppSettings(env);
  let dispatched = 0;
  for (const { row, cfg, bt } of due.slice(0, 3)) {
    const res = await dispatchBunkrTransferForJob(env, row, cfg, bt, {
      manual: false,
      bunkrChunkMb: settings.bunkrChunkMb
    });
    if (res.ok) dispatched++;
  }
  return { reconciled, waiting: rows.length, bunkrOnline: true, dispatched, stillDown: 0 };
}
async function triggerBunkrTransferNow(env, jobId, allowPrivate = true) {
  const row = await env.DB.prepare(
    `SELECT id, title, album_id, album_name, album_url, release_tag, config_json, updated_at, visibility
     FROM jobs WHERE id = ?`
  ).bind(jobId).first();
  if (!row || !allowPrivate && row.visibility === "private" || !row.release_tag) {
    return { ok: false, error: "No pending GitHub Release fallback found on this job." };
  }
  const cfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
  const bt = cfg.bunkrTransfer;
  if (!bt || !bt.assets?.length) {
    return { ok: false, error: "This fallback release predates auto-transfer metadata \u2014 download it directly." };
  }
  if (bt.status === "queued" || bt.status === "running") {
    return { ok: false, error: "Transfer to Bunkr is already in progress." };
  }
  if (bt.status === "completed") {
    return { ok: false, error: "Already transferred to Bunkr." };
  }
  const health = await bunkrCheck(env);
  if (!health.ok) {
    return {
      ok: false,
      error: `Bunkr is still unavailable (${health.error || "offline"}) \u2014 file remains safe in private Release.`
    };
  }
  return dispatchBunkrTransferForJob(env, row, cfg, bt, { manual: true });
}

// functions/api/[[route]].ts
function parseRelayParentId(id) {
  const m = String(id || "").match(/^rel_([A-Za-z0-9_-]+)__[A-Za-z0-9_-]+$/);
  return m ? m[1] : null;
}
function mergeUniqueRecipientIds(...lists) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const id = String(raw || "").trim();
      if (/^\d{5,16}$/.test(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}
function normalizeDeliveredMsgRefs(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item;
    const chatId = String(obj.chatId ?? obj.chat_id ?? "").trim();
    const rawMids = obj.messageIds ?? obj.message_ids;
    const mids = Array.isArray(rawMids) ? Array.from(new Set(rawMids.map((m) => Number(m)).filter((m) => Number.isInteger(m) && m > 0))).sort((a, b) => a - b) : [];
    if (!/^\d{5,16}$/.test(chatId) || mids.length === 0) continue;
    out.push({
      fileIndex: Number(obj.fileIndex ?? obj.file_index ?? out.length),
      fileName: String(obj.fileName ?? obj.file_name ?? `file_${out.length + 1}`),
      chatId,
      messageIds: mids,
      fileUrl: obj.fileUrl ? String(obj.fileUrl) : obj.file_url ? String(obj.file_url) : null
    });
  }
  return out;
}
function mergeDeliveredMsgRefs(existing, incoming) {
  const map = /* @__PURE__ */ new Map();
  const keyOf = (m) => `${m.fileIndex}:${m.fileUrl || m.fileName}`;
  for (const m of existing || []) map.set(keyOf(m), m);
  for (const m of incoming) map.set(keyOf(m), m);
  return Array.from(map.values()).sort((a, b) => a.fileIndex - b.fileIndex);
}
function expandSelectedIndexSet(expr) {
  if (!expr || expr === "all") return null;
  const out = /* @__PURE__ */ new Set();
  for (const part of String(expr).split(",")) {
    const t = part.trim();
    if (!t) continue;
    if (t.includes("-")) {
      const [a, b] = t.split("-", 2).map((s) => Number(s.trim()));
      if (Number.isInteger(a) && Number.isInteger(b) && a > 0 && b >= a && b - a <= 5e3) {
        for (let i = a; i <= b; i++) out.add(String(i));
      }
    } else if (/^\d+$/.test(t)) {
      out.add(t);
    }
  }
  return out;
}
function extractMagnetInfoHash(url) {
  const m = String(url || "").match(/xt=urn:btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i);
  return m ? m[1].toLowerCase() : null;
}
function extractBunkrFileSlug(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const m = u.pathname.match(/\/(?:f|v|i|d|file)\/([A-Za-z0-9_-]{4,64})/i);
    if (m) return m[1].toLowerCase();
  } catch {
  }
  return null;
}
function redactSettingsForShared(s) {
  return {
    ...s,
    discordWebhookUrl: "",
    telegramBotToken: "",
    telegramChatId: ""
  };
}
async function annotateTorrentFilesWithHistory(env, infoHash, files, allowPrivate = true) {
  if (!files.length) return { files, alreadyDoneCount: 0 };
  const normHash = (infoHash || "").trim().toLowerCase();
  const visAnd = allowPrivate ? "" : "AND COALESCE(visibility, 'shared') = 'shared'";
  const { results: jobRows } = await env.DB.prepare(
    `SELECT id, title, source_url, status, selected_files, input_size_bytes, album_url, config_json, completed_at
     FROM jobs
     WHERE source_type IN ('torrent', 'magnet') AND status != 'cancelled' ${visAnd}
     ORDER BY created_at DESC LIMIT 300`
  ).all();
  if (!jobRows?.length) return { files, alreadyDoneCount: 0 };
  const completedIds = jobRows.filter((r) => r.status === "completed").map((r) => String(r.id));
  const filesByJob = /* @__PURE__ */ new Map();
  for (let i = 0; i < completedIds.length; i += 40) {
    const slice = completedIds.slice(i, i + 40);
    const ph = slice.map(() => "?").join(",");
    const { results: fRows } = await env.DB.prepare(
      `SELECT job_id, original_name, file_name, url, album_url FROM job_files WHERE job_id IN (${ph})`
    ).bind(...slice).all();
    for (const fr of fRows || []) {
      const list = filesByJob.get(fr.job_id) || [];
      list.push(fr);
      filesByJob.set(fr.job_id, list);
    }
  }
  const rankOf = (s) => s === "completed" ? 3 : s === "active" ? 2 : 1;
  const parsedJobs = jobRows.map((r) => {
    const cfg = safeJsonParse(r.config_json, {});
    const jHash = (cfg.torrentInfoHash || extractMagnetInfoHash(String(r.source_url || "")) || "").toLowerCase();
    const rawStatus = String(r.status || "queued");
    const normStatus = rawStatus === "completed" ? "completed" : rawStatus === "failed" ? "failed" : "active";
    const selSet = expandSelectedIndexSet(r.selected_files);
    const selNames = new Set((cfg.torrentSelectedNames || []).map((n) => String(n).toLowerCase()));
    const outFiles = filesByJob.get(String(r.id)) || [];
    const outByOrig = /* @__PURE__ */ new Map();
    for (const ofr of outFiles) {
      if (ofr.original_name) outByOrig.set(ofr.original_name.toLowerCase(), { url: ofr.url, album_url: ofr.album_url });
      if (ofr.file_name) outByOrig.set(ofr.file_name.toLowerCase(), { url: ofr.url, album_url: ofr.album_url });
    }
    return {
      id: String(r.id),
      titleLower: String(r.title || "").toLowerCase(),
      inputBytes: typeof r.input_size_bytes === "number" ? r.input_size_bytes : null,
      albumUrl: r.album_url ?? null,
      completedAt: r.completed_at ?? null,
      status: normStatus,
      hash: jHash,
      selSet,
      selNames,
      outFiles,
      outByOrig
    };
  });
  let alreadyDoneCount = 0;
  const annotated = files.map((f) => {
    const nameLower = f.name.toLowerCase();
    const stemLower = nameLower.replace(/\.[^.]+$/, "");
    let best = null;
    for (const j of parsedJobs) {
      let matched = false;
      let fileUrl = null;
      let albUrl = j.albumUrl;
      const byOrig = j.outByOrig.get(nameLower);
      if (byOrig) {
        fileUrl = byOrig.url;
        if (byOrig.album_url) albUrl = byOrig.album_url;
      }
      if (normHash && j.hash && j.hash === normHash) {
        if (byOrig || j.selNames.has(nameLower) || j.selSet === null || j.selSet.has(f.id)) {
          matched = true;
        }
      } else {
        if (byOrig) {
          matched = true;
        } else if ((j.titleLower === nameLower || stemLower.length >= 10 && j.titleLower === stemLower) && (!j.inputBytes || !f.sizeBytes || Math.abs(j.inputBytes - f.sizeBytes) <= Math.max(2e6, f.sizeBytes * 0.02))) {
          matched = true;
        }
      }
      if (matched) {
        const cand = {
          status: j.status,
          jobId: j.id,
          url: fileUrl || (j.outFiles.length === 1 ? j.outFiles[0].url : null),
          albumUrl: albUrl,
          completedAt: j.completedAt
        };
        if (!best || rankOf(cand.status) > rankOf(best.status)) {
          best = cand;
          if (best.status === "completed" && best.url) break;
        }
      }
    }
    if (best?.status === "completed") alreadyDoneCount++;
    return best ? { ...f, history: best } : f;
  });
  return { files: annotated, alreadyDoneCount };
}
function withCookie(resp, cookieHeader) {
  if (!cookieHeader) return resp;
  const headers = new Headers(resp.headers);
  headers.append("Set-Cookie", cookieHeader);
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });
}
async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    throw new Error("Invalid JSON request body");
  }
}
async function listCustomPresets(env) {
  const { results } = await env.DB.prepare("SELECT * FROM presets ORDER BY updated_at DESC").all();
  return (results || []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description || ""),
    badge: String(r.badge || "Custom"),
    estLabel: "Custom",
    builtIn: false,
    config: { ...BASE_ENCODER_CONFIG, ...safeJsonParse(r.config_json, {}) }
  }));
}
function maskGofileToken(tok) {
  const s = tok.trim();
  if (s.length <= 8) return "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022";
  return `${s.slice(0, 4)}\u2022\u2022\u2022\u2022${s.slice(-4)}`;
}
function isGofileUrl(raw) {
  try {
    const h = new URL(String(raw || "").trim()).hostname.toLowerCase();
    return h === "gofile.io" || h.endsWith(".gofile.io");
  } catch {
    return false;
  }
}
async function listStoredGofileTokens(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'gofile_tokens'").first().catch(() => null);
  const parsed = row ? safeJsonParse(row.value_json, []) : [];
  return Array.isArray(parsed) ? parsed : [];
}
async function listGofileTokenPool(env) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const envTok = (env.GOFILE_TOKEN || "").trim();
  if (envTok) {
    seen.add(envTok);
    out.push(envTok);
  }
  const stored = await listStoredGofileTokens(env);
  for (const item of stored) {
    if (!item?.tokenEnc) continue;
    try {
      const dec = await decryptPayloadAesGcm(item.tokenEnc, env.PAYLOAD_SECRET);
      const t = String(dec?.token || "").trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    } catch {
    }
  }
  return out;
}
async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const limit = Math.max(1, Math.min(concurrency, items.length || 1));
  const runners = Array.from({ length: limit }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}
var lastReconcileMemMs = 0;
var RECONCILE_MEM_COOLDOWN_MS = 12e3;
async function reconcileActiveJobs(env, opts) {
  const nowMs = Date.now();
  if (!opts?.force && nowMs - lastReconcileMemMs < RECONCILE_MEM_COOLDOWN_MS) {
    return;
  }
  lastReconcileMemMs = nowMs;
  const staleCutoff = new Date(nowMs - 45e3).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, batch_id, status, gh_run_id, created_at, updated_at, visibility
     FROM jobs
     WHERE status NOT IN ('completed','failed','cancelled')
       AND updated_at < ?
       AND NOT (gh_run_id IS NULL AND INSTR(config_json, '"seedboxDeferred":true') > 0)
       AND NOT (gh_run_id IS NULL AND INSTR(config_json, '"deferredRetry":{"active":true') > 0)
     ORDER BY created_at DESC LIMIT 250`
  ).bind(staleCutoff).all();
  if (!results?.length) return;
  const checkedRuns = /* @__PURE__ */ new Map();
  const checkedRunJobs = /* @__PURE__ */ new Map();
  const batchRunCache = /* @__PURE__ */ new Map();
  let recentRunsCache = void 0;
  let anyActiveGhRun = null;
  const getRunJobsCached = async (rid) => {
    let list = checkedRunJobs.get(rid);
    if (list === void 0) {
      list = await listWorkflowRunJobs(env, rid).catch(() => []);
      checkedRunJobs.set(rid, list);
    }
    return list;
  };
  const matchMatrixJob = (ghJobs, jobId) => {
    const exactNew = `Runner (${jobId})`;
    const exactOld = `Compress (${jobId})`;
    return ghJobs.find((j) => j.name === exactNew || j.name === exactOld) || ghJobs.find((j) => j.name.includes(jobId)) || null;
  };
  const settleDeadJob = async (jobId, conclusion, durSec, directUrl, isMatrixJob, jobVisibility = "shared") => {
    const finalStatus = conclusion === "cancelled" ? "cancelled" : "failed";
    const msg = conclusion === "cancelled" ? "Job cancelled on GitHub Actions." : conclusion === "startup_failure" ? "GitHub Actions failed to start this workflow (GitHub service disruption). Click Retry once GitHub Actions recovers." : conclusion === "timed_out" ? "Exceeded GitHub Actions 6-hour maximum job timeout." : conclusion === "success" ? "GitHub Actions runner exited cleanly, but its completion webhook could not reach the dashboard (check Bunkr/Telegram for output)." : isMatrixJob ? `GitHub Actions runner failed (${conclusion || "failure"}) without delivering its error report (open the Run link to inspect logs).` : `GitHub Actions job ended (${conclusion || "unknown"}) without reporting completion.`;
    const ts = nowIso();
    await env.DB.prepare(
      `UPDATE jobs SET status = ?, stage_label = ?, speed_text = NULL, eta_sec = NULL,
       error_message = COALESCE(error_message, ?),
       gh_duration_sec = COALESCE(gh_duration_sec, ?),
       gh_run_url = COALESCE(?, gh_run_url),
       updated_at = ?, completed_at = ?
       WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
    ).bind(
      finalStatus,
      finalStatus === "cancelled" ? "Cancelled" : "Failed",
      msg,
      durSec,
      directUrl,
      ts,
      ts,
      jobId
    ).run();
    await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jobId).run();
    await logActivity(env, {
      level: finalStatus === "cancelled" ? "info" : "err",
      category: "github",
      action: conclusion === "startup_failure" ? "github.startup_failure" : "job.reconciled",
      message: `${msg}`,
      entityId: jobId,
      visibility: jobVisibility,
      details: { conclusion, isMatrixJob }
    });
  };
  for (const job of results) {
    let runId = job.gh_run_id;
    if (!runId && job.batch_id) {
      let sib = batchRunCache.get(job.batch_id);
      if (sib === void 0) {
        const row = await env.DB.prepare(
          "SELECT gh_run_id, gh_run_url FROM jobs WHERE batch_id = ? AND gh_run_id IS NOT NULL LIMIT 1"
        ).bind(job.batch_id).first();
        sib = row?.gh_run_id ? { gh_run_id: row.gh_run_id, gh_run_url: row.gh_run_url ?? null } : null;
        batchRunCache.set(job.batch_id, sib);
      }
      if (sib) {
        runId = sib.gh_run_id;
        await env.DB.prepare(
          `UPDATE jobs SET gh_run_id = ?, gh_run_url = COALESCE(gh_run_url, ?),
           stage_label = CASE WHEN status = 'queued' THEN 'Waiting for open runner slot...' ELSE stage_label END
           WHERE id = ? AND gh_run_id IS NULL`
        ).bind(sib.gh_run_id, sib.gh_run_url, job.id).run();
      }
    }
    const ageMs = nowMs - new Date(job.created_at).getTime();
    if (!runId && ageMs > 45e3) {
      if (recentRunsCache === void 0) {
        recentRunsCache = await listRecentRuns(env, 15).catch(() => null);
      }
      if (recentRunsCache) {
        for (const cand of recentRunsCache.slice(0, 8)) {
          const candJobs = await getRunJobsCached(cand.id);
          const matched = matchMatrixJob(candJobs, job.id);
          if (matched) {
            runId = cand.id;
            await env.DB.prepare(
              "UPDATE jobs SET gh_run_id = ?, gh_run_url = COALESCE(gh_run_url, ?) WHERE id = ? AND gh_run_id IS NULL"
            ).bind(cand.id, matched.html_url || cand.html_url, job.id).run();
            break;
          }
        }
        if (!runId) {
          const claimedRes = await env.DB.prepare(
            "SELECT DISTINCT gh_run_id FROM jobs WHERE gh_run_id IS NOT NULL ORDER BY created_at DESC LIMIT 40"
          ).all();
          const claimed = new Set((claimedRes.results || []).map((r) => Number(r.gh_run_id)));
          const orphan = await findWorkflowRunForOrphanJob(env, job.id, job.created_at, claimed).catch(() => null);
          if (orphan?.id) {
            runId = orphan.id;
            await env.DB.prepare(
              "UPDATE jobs SET gh_run_id = ?, gh_run_url = COALESCE(gh_run_url, ?) WHERE id = ? AND gh_run_id IS NULL"
            ).bind(orphan.id, orphan.html_url || null, job.id).run();
          }
        }
      }
    }
    if (runId) {
      let run = checkedRuns.get(runId);
      if (run === void 0) {
        run = await getWorkflowRun(env, runId);
        checkedRuns.set(runId, run);
      }
      const ghJobs = await getRunJobsCached(runId);
      const ghJob = matchMatrixJob(ghJobs, job.id);
      if (ghJob && ghJob.status === "completed") {
        const compMs = ghJob.completed_at ? Date.parse(ghJob.completed_at) : 0;
        if (!compMs || nowMs - compMs >= 3e4) {
          const startMs = ghJob.started_at ? Date.parse(ghJob.started_at) : 0;
          const durSec = startMs && compMs && compMs > startMs ? Math.max(1, Math.round((compMs - startMs) / 1e3)) : null;
          const jVis = job.visibility === "private" ? "private" : "shared";
          await settleDeadJob(job.id, ghJob.conclusion, durSec, ghJob.html_url || run?.html_url || null, true, jVis);
          continue;
        }
      }
      if (run && run.status === "completed") {
        const durSec = Math.max(
          1,
          Math.round((new Date(run.updated_at).getTime() - new Date(run.created_at).getTime()) / 1e3)
        );
        const jVis = job.visibility === "private" ? "private" : "shared";
        await settleDeadJob(job.id, run.conclusion, durSec, ghJob?.html_url || run.html_url || null, false, jVis);
      }
    } else if (ageMs > 15 * 6e4) {
      if (anyActiveGhRun === null) {
        if (recentRunsCache === void 0) {
          recentRunsCache = await listRecentRuns(env, 15).catch(() => null);
        }
        anyActiveGhRun = recentRunsCache === null ? true : recentRunsCache.some((r) => ["queued", "in_progress", "waiting", "pending", "requested"].includes(r.status));
      }
      if (!anyActiveGhRun) {
        await env.DB.prepare(
          `UPDATE jobs SET status = 'failed', stage_label = 'Failed',
           error_message = 'Runner did not start or check in within 15 minutes (no active GitHub Actions run found).',
           updated_at = ?, completed_at = ?
           WHERE id = ? AND status = 'queued'`
        ).bind(nowIso(), nowIso(), job.id).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(job.id).run();
      }
    }
  }
  await reconcileStaleRelays(env, nowMs).catch(() => {
  });
  await reconcileStaleBunkrTransfers(env, nowMs).catch(() => {
  });
}
async function reconcileStaleRelays(env, nowMs = Date.now()) {
  const { results: relayRows } = await env.DB.prepare(
    `SELECT id, title, config_json
     FROM jobs
     WHERE status = 'completed'
       AND INSTR(config_json, '"telegramRelay"') > 0
       AND (INSTR(config_json, '"status":"queued"') > 0 OR INSTR(config_json, '"status":"running"') > 0)
     ORDER BY updated_at DESC LIMIT 30`
  ).all();
  if (!relayRows?.length) return 0;
  let settled = 0;
  for (const row of relayRows) {
    const cfg = safeJsonParse(row.config_json, {});
    const rel = cfg.telegramRelay;
    if (!rel || rel.status !== "queued" && rel.status !== "running") continue;
    const updMs = Date.parse(rel.updatedAt || rel.startedAt || "");
    if (Number.isFinite(updMs) && nowMs - updMs < 6e4) continue;
    let deadMsg = null;
    if (rel.ghRunId) {
      const run = await getWorkflowRun(env, rel.ghRunId).catch(() => null);
      if (run && run.status === "completed") {
        const compMs = Date.parse(run.updated_at || "");
        if (!Number.isFinite(compMs) || nowMs - compMs >= 3e4) {
          deadMsg = run.conclusion === "cancelled" ? "Telegram send cancelled on GitHub Actions." : `Telegram send runner ended (${run.conclusion || "failure"}) without reporting completion.`;
        }
      }
    } else if (Number.isFinite(updMs) && nowMs - updMs > 20 * 6e4) {
      deadMsg = "Telegram send runner did not check in within 20 minutes.";
    }
    if (deadMsg) {
      const ts = nowIso();
      cfg.telegramRelay = {
        ...rel,
        status: deadMsg.includes("cancelled") ? "cancelled" : "failed",
        stageLabel: deadMsg.includes("cancelled") ? "Cancelled" : "Telegram send failed",
        speedText: null,
        etaSec: null,
        error: deadMsg,
        updatedAt: ts,
        completedAt: ts
      };
      await env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(cfg), ts, row.id).run();
      if (rel.relayId) {
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(rel.relayId).run().catch(() => {
        });
      }
      settled++;
    }
  }
  return settled;
}
async function retryJobsBatch(env, opts = {}) {
  const cap = Math.max(1, Math.min(50, Number(opts.limit || 40)));
  const allowPrivate = opts.allowPrivate !== false;
  const visAnd = allowPrivate ? "" : "AND COALESCE(visibility, 'shared') = 'shared'";
  let rows = [];
  if (opts.jobIds && opts.jobIds.length > 0) {
    const cleanIds = Array.from(
      new Set(opts.jobIds.map((id) => String(id || "").trim()).filter((id) => /^[A-Za-z0-9_-]{4,64}$/.test(id)))
    ).slice(0, cap);
    if (!cleanIds.length) return { ok: false, jobIds: [], batchId: null, skipped: 0, error: "No valid job IDs provided" };
    const ph = cleanIds.map(() => "?").join(",");
    const res = await env.DB.prepare(`SELECT * FROM jobs WHERE id IN (${ph}) ${visAnd} ORDER BY created_at ASC`).bind(...cleanIds).all();
    rows = res.results || [];
  } else {
    const cutoff = new Date(Date.now() - 48 * 36e5).toISOString();
    const res = await env.DB.prepare(
      `SELECT * FROM jobs WHERE status = 'failed' AND created_at >= ? ${visAnd} ORDER BY created_at ASC LIMIT ?`
    ).bind(cutoff, cap).all();
    rows = res.results || [];
  }
  if (!rows.length) {
    return { ok: false, jobIds: [], batchId: null, skipped: 0, error: "No failed jobs found to retry" };
  }
  let skipped = 0;
  let toRetry = rows;
  if (opts.dedupeActiveOrCompleted) {
    const hashes = Array.from(new Set(rows.map((r) => String(r.source_url_hash || "")).filter(Boolean)));
    const alreadyGood = /* @__PURE__ */ new Set();
    for (let i = 0; i < hashes.length; i += 40) {
      const slice = hashes.slice(i, i + 40);
      const ph = slice.map(() => "?").join(",");
      const existing = await env.DB.prepare(
        `SELECT DISTINCT source_url_hash FROM jobs
         WHERE source_url_hash IN (${ph}) ${visAnd} AND status NOT IN ('failed','cancelled')`
      ).bind(...slice).all();
      for (const e of existing.results || []) alreadyGood.add(e.source_url_hash);
    }
    const seenHashes = /* @__PURE__ */ new Set();
    const filtered = [];
    for (const r of rows) {
      const h = String(r.source_url_hash || "");
      if (h && (alreadyGood.has(h) || seenHashes.has(h))) {
        skipped++;
        continue;
      }
      if (h) seenHashes.add(h);
      filtered.push(r);
    }
    toRetry = filtered;
  }
  if (!toRetry.length) {
    return {
      ok: false,
      jobIds: [],
      batchId: null,
      skipped,
      error: "All failed items are already queued, running, or completed."
    };
  }
  const appSettings = await getAppSettings(env);
  const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
  const hasAnyGofile = toRetry.some((r) => {
    if (isGofileUrl(String(r.source_url || ""))) return true;
    const c = safeJsonParse(r.config_json, {});
    return Array.isArray(c.sourceUrls) && c.sourceUrls.some((u) => isGofileUrl(String(u || "")));
  });
  const batchGofileTokens = hasAnyGofile ? await listGofileTokenPool(env) : [];
  const batchId = toRetry.length > 1 ? randomId("batch") : null;
  const ts = nowIso();
  const newIds = [];
  const immediateIds = [];
  const deferredIds = [];
  for (const orig of toRetry) {
    const nextCfg = {
      ...BASE_ENCODER_CONFIG,
      ...safeJsonParse(orig.config_json, {})
    };
    delete nextCfg.skipEncodeRequested;
    delete nextCfg.skipEncodeDelivery;
    delete nextCfg.skipEncodeRecipients;
    delete nextCfg.seedboxDeferred;
    let includeSeedbox = false;
    let stagedRetry = null;
    if (nextCfg.torrentEngine === "seedbox" && runnerSeedbox) {
      try {
        let tb64 = null;
        if (orig.inspection_id) {
          const iRow = await env.DB.prepare("SELECT torrent_b64 FROM inspections WHERE id = ?").bind(orig.inspection_id).first();
          tb64 = iRow?.torrent_b64 ?? null;
        }
        const selSetStr = expandSelectedIndexSet(orig.selected_files);
        const wantedIds = selSetStr ? new Set(Array.from(selSetStr, (s) => Number(s)).filter((n) => n > 0)) : null;
        const wantedPaths = Array.isArray(nextCfg.seedboxSelectedPaths) && nextCfg.seedboxSelectedPaths.length > 0 ? new Set(nextCfg.seedboxSelectedPaths.map(normalizeRelPath)) : null;
        const staged = await stageTorrentOnSeedbox(env, {
          sourceUrl: String(orig.source_url),
          infoHash: nextCfg.seedboxHash || nextCfg.torrentInfoHash || null,
          torrentB64: tb64,
          wantedIds1Based: wantedIds,
          wantedRelPaths: wantedPaths,
          selectedBytes: typeof orig.input_size_bytes === "number" ? orig.input_size_bytes : null,
          cleanup: nextCfg.seedboxCleanup || appSettings.seedboxDefaultPrivateCleanup,
          settings: appSettings
        });
        stagedRetry = staged;
        nextCfg.seedboxHash = staged.hash;
        nextCfg.seedboxOwned = staged.seedboxOwned;
        nextCfg.seedboxSavePath = staged.savePath;
        includeSeedbox = true;
      } catch (sbErr) {
        const msg = sbErr instanceof Error ? sbErr.message : "Seedbox staging failed";
        await logActivity(env, {
          level: "err",
          category: "seedbox",
          action: "seedbox.stage_failed",
          message: `Batch retry blocked (Seedbox failed for "${String(orig.title).slice(0, 70)}"): ${msg}`,
          entityId: String(orig.id)
        });
        return {
          ok: false,
          jobIds: [],
          batchId: null,
          skipped,
          error: `Seedbox staging failed (${msg}). Batch retry aborted instead of falling back to GitHub Runner.`
        };
      }
    } else if (nextCfg.torrentEngine === "seedbox" && !runnerSeedbox && !String(orig.source_url || "").toLowerCase().startsWith("seedbox://")) {
      nextCfg.torrentEngine = "runner";
    }
    const isDeferredSb = Boolean(stagedRetry && !stagedRetry.readyNow);
    const sbPctInit = stagedRetry ? Math.max(0, Math.min(1, stagedRetry.initialProgress)) : 0;
    const sbLbl = runnerSeedbox?.label || "Seedbox";
    if (isDeferredSb && stagedRetry) {
      nextCfg.seedboxDeferred = true;
      nextCfg.seedboxDeferredMaxParallel = MAX_PARALLEL_RUNNERS;
      nextCfg.seedboxPublicAutoUpload = stagedRetry.publicAutoUpload;
      nextCfg.seedboxInitialUpLimitBytes = stagedRetry.initialUpLimitBytes;
    } else {
      nextCfg.seedboxDeferred = false;
    }
    const initStatus = isDeferredSb ? "downloading" : "queued";
    const initPct = stagedRetry ? isDeferredSb ? Number((12 + sbPctInit * 9).toFixed(1)) : 21 : 0;
    const initStage = stagedRetry ? isDeferredSb ? `${sbLbl}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : "Connecting to peers..."}` : `${sbLbl}: Ready (100%) \xB7 waiting for GitHub runner...` : "Waiting for GitHub runner...";
    const delivery = nextCfg.delivery === "telegram" || nextCfg.delivery === "both" ? nextCfg.delivery : orig.destination === "telegram" || orig.destination === "both" ? orig.destination : "bunkr";
    const rawBatchRecs = Array.isArray(nextCfg.telegramRecipients) && nextCfg.telegramRecipients.length > 0 ? nextCfg.telegramRecipients : nextCfg.tgMeta?.chatId ? [String(nextCfg.tgMeta.chatId)] : [];
    let batchTgRecipients;
    if (delivery === "telegram" || delivery === "both") {
      const checked = await validateTelegramRecipients(env, rawBatchRecs);
      if (!checked.valid.length) continue;
      batchTgRecipients = checked.valid;
      nextCfg.telegramRecipients = checked.valid;
    } else {
      delete nextCfg.telegramRecipients;
    }
    const origVisibility = orig.visibility === "private" ? "private" : "shared";
    const newId = randomId("j");
    await env.DB.prepare(
      `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
       progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
       selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      newId,
      batchId,
      String(orig.title),
      String(orig.source_url),
      String(orig.source_url_hash),
      String(orig.source_type),
      initStatus,
      initStage,
      initPct,
      String(orig.preset_id),
      String(orig.preset_name),
      JSON.stringify(nextCfg),
      orig.album_id ?? null,
      orig.album_name ?? null,
      orig.album_url ?? null,
      orig.selected_files ?? null,
      orig.inspection_id ?? null,
      orig.input_size_bytes ?? null,
      delivery,
      origVisibility,
      ts,
      ts
    ).run();
    const batchSrcUrls = Array.isArray(nextCfg.sourceUrls) ? nextCfg.sourceUrls.filter((u) => /^https?:\/\//i.test(String(u || ""))) : [];
    const batchSrcNames = Array.isArray(nextCfg.sourceFileNames) ? nextCfg.sourceFileNames.map((n) => String(n || "")) : [];
    const batchNeedsGofile = batchGofileTokens.length > 0 && (isGofileUrl(String(orig.source_url || "")) || batchSrcUrls.some((u) => isGofileUrl(u)));
    const enc = await encryptPayloadAesGcm(
      {
        job_id: newId,
        title: String(orig.title),
        source_url: String(orig.source_url),
        ...batchSrcUrls.length > 1 ? { source_urls: batchSrcUrls, source_file_names: batchSrcNames } : {},
        source_type: String(orig.source_type),
        config: nextCfg,
        file_names: nextCfg.fileNames || null,
        cookies: null,
        selected_files: orig.selected_files ?? null,
        inspection_id: orig.inspection_id ?? null,
        known_size_bytes: orig.input_size_bytes ?? null,
        album_id: orig.album_id ?? null,
        album_name: orig.album_name ?? null,
        album_url: orig.album_url ?? null,
        delivery,
        tg_meta: nextCfg.tgMeta || null,
        ...batchTgRecipients ? { telegram_recipients: batchTgRecipients } : {},
        bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
        ...includeSeedbox && runnerSeedbox ? { seedbox: runnerSeedbox } : {},
        ...batchNeedsGofile ? { gofile_tokens: batchGofileTokens } : {}
      },
      env.PAYLOAD_SECRET
    );
    await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(newId, "job", enc, ts).run();
    newIds.push(newId);
    if (isDeferredSb) deferredIds.push(newId);
    else immediateIds.push(newId);
  }
  const retryBatchVis = toRetry.some((r) => r.visibility === "private") ? "private" : "shared";
  if (immediateIds.length > 0) {
    try {
      const dispatched = await dispatchCompressWorkflow(env, immediateIds, Math.min(MAX_PARALLEL_RUNNERS, immediateIds.length));
      await saveDispatchedRunInfo(env, immediateIds, dispatched);
      await logActivity(env, {
        level: "ok",
        category: "job",
        action: "job.retry_batch",
        message: `Retried ${immediateIds.length} job${immediateIds.length === 1 ? "" : "s"} in 1 batch${deferredIds.length > 0 ? ` \xB7 ${deferredIds.length} waiting on Seedbox` : ""}`,
        entityId: batchId || immediateIds[0] || null,
        visibility: retryBatchVis,
        details: { count: immediateIds.length, deferred: deferredIds.length, skipped, runId: dispatched.runId }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "GitHub workflow dispatch failed";
      for (const jid of immediateIds) {
        await env.DB.prepare(
          "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?"
        ).bind(msg, nowIso(), nowIso(), jid).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jid).run();
      }
      return { ok: false, jobIds: [], batchId: null, skipped, error: msg };
    }
  } else if (deferredIds.length > 0) {
    await logActivity(env, {
      level: "info",
      category: "seedbox",
      action: "seedbox.deferred",
      message: `Retried ${deferredIds.length} job${deferredIds.length === 1 ? "" : "s"} on Seedbox \u2014 GitHub runner will auto-start at 100%`,
      entityId: batchId || deferredIds[0] || null,
      visibility: retryBatchVis,
      details: { deferred: deferredIds.length }
    });
  }
  const replaceableOldIds = toRetry.filter((r) => (r.status === "failed" || r.status === "cancelled") && !r.release_tag).map((r) => String(r.id));
  if (replaceableOldIds.length > 0) {
    await ensurePreviewTable(env).catch(() => {
    });
  }
  for (const oldId of replaceableOldIds) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(oldId),
      env.DB.prepare("DELETE FROM job_previews WHERE job_id = ?").bind(oldId),
      env.DB.prepare("DELETE FROM job_item_previews WHERE job_id = ?").bind(oldId),
      env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(oldId),
      env.DB.prepare("DELETE FROM jobs WHERE id = ?").bind(oldId)
    ]);
  }
  return { ok: true, jobIds: newIds, batchId, skipped };
}
var RUN_RETENTION_HOURS = 48;
var RUN_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1e3;
var RUN_SWEEP_MEM_COOLDOWN_MS = 10 * 60 * 1e3;
var lastRunSweepMemMs = 0;
var PREVIEW_RETENTION_DAYS = 30;
var PREVIEW_PURGE_INTERVAL_MS = 6 * 60 * 60 * 1e3;
var previewTableReady = false;
var lastPreviewPurgeMs = 0;
function previewCutoffIso() {
  return new Date(Date.now() - PREVIEW_RETENTION_DAYS * 864e5).toISOString();
}
async function signMediaAssetUrl(env, assetId) {
  const cleanId = String(assetId || "").trim();
  const secret = String(env.WEBHOOK_SECRET || "").trim();
  const edgeBase = String(env.EDGE_WORKER_URL || "").trim().replace(/\/+$/, "");
  if (!cleanId || !/^\d{1,20}$/.test(cleanId) || !secret || !edgeBase) return null;
  const BUCKET_SEC = 7 * 86400;
  const nowSec = Math.floor(Date.now() / 1e3);
  const exp = Math.floor(nowSec / BUCKET_SEC) * BUCKET_SEC + BUCKET_SEC * 2;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`media:gh:${cleanId}:${exp}`)));
  const sig = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${edgeBase}/media/gh/${cleanId}?exp=${exp}&sig=${sig}`;
}
async function deleteGithubMediaAssets(env, assetIds) {
  const repo = String(env.MEDIA_GITHUB_REPO || "").trim();
  const token = String(env.MEDIA_GITHUB_TOKEN || "").trim();
  if (!repo || !token || !assetIds.length) return;
  const unique = Array.from(new Set(assetIds.map((x) => String(x || "").trim()).filter((x) => /^\d{1,20}$/.test(x))));
  for (const aid of unique) {
    await fetch(`https://api.github.com/repos/${repo}/releases/assets/${aid}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "Squash-API",
        "X-GitHub-Api-Version": "2022-11-28"
      }
    }).catch(() => {
    });
  }
}
function inferPreviewFrames(frames, width, height) {
  if (typeof frames === "number" && Number.isFinite(frames) && frames > 0) return Math.round(frames);
  if (width && height && height > 0) {
    const ar = width / height;
    if (ar > 2) return 12;
    if (ar < 1.25 && width > 1800) return 18;
    return 16;
  }
  return 12;
}
async function ensurePreviewTable(env) {
  if (previewTableReady) return;
  await env.DB.batch([
    env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS job_previews (
        job_id TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        thumb_b64 TEXT NOT NULL,
        full_b64 TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        thumb_asset_id TEXT,
        full_asset_id TEXT,
        frames INTEGER,
        created_at TEXT NOT NULL
      )`
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_job_previews_created ON job_previews(created_at)"),
    env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS job_item_previews (
        job_id TEXT NOT NULL,
        file_index INTEGER NOT NULL,
        file_name TEXT,
        mime_type TEXT NOT NULL,
        thumb_b64 TEXT NOT NULL,
        full_b64 TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        thumb_asset_id TEXT,
        full_asset_id TEXT,
        frames INTEGER,
        created_at TEXT NOT NULL,
        PRIMARY KEY (job_id, file_index)
      )`
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_job_item_previews_created ON job_item_previews(created_at)")
  ]);
  const alters = [
    "ALTER TABLE job_previews ADD COLUMN thumb_asset_id TEXT",
    "ALTER TABLE job_previews ADD COLUMN full_asset_id TEXT",
    "ALTER TABLE job_previews ADD COLUMN frames INTEGER",
    "ALTER TABLE job_item_previews ADD COLUMN thumb_asset_id TEXT",
    "ALTER TABLE job_item_previews ADD COLUMN full_asset_id TEXT",
    "ALTER TABLE job_item_previews ADD COLUMN frames INTEGER"
  ];
  for (const sql of alters) {
    await env.DB.prepare(sql).run().catch(() => {
    });
  }
  previewTableReady = true;
}
async function maybePurgeOldPreviews(env, force = false) {
  const now = Date.now();
  if (!force && now - lastPreviewPurgeMs < PREVIEW_PURGE_INTERVAL_MS) return;
  lastPreviewPurgeMs = now;
  await ensurePreviewTable(env);
  const cut = previewCutoffIso();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM job_previews WHERE (full_asset_id IS NULL OR full_asset_id = '') AND created_at < ?").bind(cut),
    env.DB.prepare("DELETE FROM job_item_previews WHERE (full_asset_id IS NULL OR full_asset_id = '') AND created_at < ?").bind(cut)
  ]);
}
async function purgeCompletedWorkflowRuns(env, opts) {
  const runs = await listRecentRuns(env, 100, "completed");
  const maxAgeMs = Math.max(0, opts.maxAgeHours) * 36e5;
  const cutoffMs = Date.now() - maxAgeMs;
  const eligible = runs.filter((r) => {
    if (r.status !== "completed") return false;
    const finishedMs = Date.parse(r.updated_at || r.created_at);
    return Number.isFinite(finishedMs) && finishedMs <= cutoffMs;
  }).sort((a, b) => Date.parse(a.updated_at || a.created_at) - Date.parse(b.updated_at || b.created_at));
  const kept = Math.max(0, runs.length - eligible.length);
  const batch = eligible.slice(0, Math.max(1, opts.limit));
  const remaining = Math.max(0, eligible.length - batch.length);
  const deletedRunIds = [];
  let failed = 0;
  let firstErrorStatus = null;
  for (let i = 0; i < batch.length; i += 5) {
    const chunk = batch.slice(i, i + 5);
    const results = await Promise.all(
      chunk.map(async (r) => ({ id: r.id, res: await deleteWorkflowRun(env, r.id).catch(() => ({ ok: false, status: 0 })) }))
    );
    for (const item of results) {
      if (item.res.ok) {
        deletedRunIds.push(item.id);
      } else {
        failed += 1;
        if (firstErrorStatus === null && item.res.status) firstErrorStatus = item.res.status;
      }
    }
  }
  if (deletedRunIds.length > 0) {
    const stmts = deletedRunIds.map(
      (rid) => env.DB.prepare("UPDATE jobs SET log_purged = 1, gh_run_url = NULL WHERE gh_run_id = ?").bind(rid)
    );
    await env.DB.batch(stmts);
  }
  if (opts.maxAgeHours === 0 && remaining === 0 && failed === 0 && runs.length < 100) {
    await env.DB.prepare(
      `UPDATE jobs
       SET log_purged = 1, gh_run_url = NULL
       WHERE status IN ('completed','failed','cancelled')
         AND gh_run_id IS NOT NULL
         AND (gh_run_url IS NOT NULL OR COALESCE(log_purged, 0) = 0)
         AND gh_run_id NOT IN (
           SELECT gh_run_id FROM jobs
           WHERE gh_run_id IS NOT NULL AND status NOT IN ('completed','failed','cancelled')
         )`
    ).run();
  }
  return { deleted: deletedRunIds.length, failed, kept, remaining, firstErrorStatus };
}
async function maybeAutoPurgeOldRuns(env) {
  const now = Date.now();
  if (now - lastRunSweepMemMs < RUN_SWEEP_MEM_COOLDOWN_MS) return;
  lastRunSweepMemMs = now;
  const settings = await getAppSettings(env);
  if (!settings.autoPurgeLogs) return;
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'last_run_purge_at'").first();
  const lastIso = row ? safeJsonParse(row.value_json, "") : "";
  const lastMs = lastIso ? Date.parse(lastIso) : 0;
  if (Number.isFinite(lastMs) && lastMs > 0 && now - lastMs < RUN_SWEEP_INTERVAL_MS) return;
  const res = await purgeCompletedWorkflowRuns(env, { maxAgeHours: RUN_RETENTION_HOURS, limit: 25 });
  if (res.remaining === 0 || res.deleted === 0) {
    await saveSettingKey(env, "last_run_purge_at", nowIso());
  } else {
    lastRunSweepMemMs = 0;
  }
}
async function handleWebhook(ctx, path) {
  const { request, env } = ctx;
  const { valid, bodyBytes } = await verifyWebhookRequest(request, env.WEBHOOK_SECRET);
  if (!valid) return errorJson("Invalid webhook signature", 401);
  await ensureVisibilitySchema(env);
  const td2 = new TextDecoder();
  const mPayload = path.match(/^\/api\/webhook\/payload\/(job|inspect)\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mPayload) {
    const [, kind, id] = mPayload;
    const relayParent = kind === "job" ? parseRelayParentId(id) : null;
    const btrParent = kind === "job" && !relayParent ? parseBunkrTransferParentId(id) : null;
    if (relayParent) {
      const pJob = await env.DB.prepare("SELECT config_json FROM jobs WHERE id = ?").bind(relayParent).first();
      const pCfg = safeJsonParse(pJob?.config_json, {});
      if (pCfg.telegramRelay?.relayId === id && pCfg.telegramRelay.status === "cancelled") {
        return json({ ok: true, cancelled: true });
      }
    }
    const row = await env.DB.prepare("SELECT payload_enc, fetch_count FROM job_payloads WHERE id = ? AND kind = ?").bind(id, kind).first();
    if (!row) {
      if (kind === "job" && !relayParent && !btrParent) {
        const jRow = await env.DB.prepare("SELECT status FROM jobs WHERE id = ?").bind(id).first();
        if (jRow?.status === "cancelled") {
          return json({ ok: true, cancelled: true });
        }
      }
      return errorJson("Payload not found or already consumed", 404);
    }
    if (row.fetch_count >= 5) return errorJson("Payload fetch limit exceeded", 410);
    await env.DB.prepare("UPDATE job_payloads SET fetch_count = fetch_count + 1 WHERE id = ?").bind(id).run();
    return json({ ok: true, payload: row.payload_enc });
  }
  const mDest = path.match(/^\/api\/webhook\/destination\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mDest) {
    const destId = mDest[1];
    const relayParent = parseRelayParentId(destId);
    if (relayParent) {
      const pJob = await env.DB.prepare("SELECT config_json FROM jobs WHERE id = ?").bind(relayParent).first();
      if (!pJob) return errorJson("Job not found", 404);
      const pCfg = safeJsonParse(pJob.config_json, {});
      const isCancelled = pCfg.telegramRelay?.relayId === destId && pCfg.telegramRelay.status === "cancelled";
      return json({
        ok: true,
        album_id: null,
        album_name: null,
        album_url: null,
        status: isCancelled ? "cancelled" : "uploading"
      });
    }
    const row = await env.DB.prepare(
      "SELECT title, album_id, album_name, album_url, status, destination, config_json FROM jobs WHERE id = ?"
    ).bind(destId).first();
    if (!row) return errorJson("Job not found", 404);
    const cfg = safeJsonParse(row.config_json, {});
    const effDelivery = row.destination === "telegram" || row.destination === "both" ? row.destination : cfg.delivery === "telegram" || cfg.delivery === "both" ? cfg.delivery : "bunkr";
    const tgRecs = mergeUniqueRecipientIds(cfg.telegramRecipients);
    const customName = typeof cfg.customName === "string" && cfg.customName.trim() ? cfg.customName.trim() : null;
    return json({
      ok: true,
      album_id: row.album_id ?? null,
      album_name: row.album_name ?? null,
      album_url: row.album_url ?? null,
      status: row.status,
      delivery: effDelivery,
      telegram_recipients: tgRecs,
      custom_name: customName,
      title: row.title ?? null
    });
  }
  const mPrevHook = path.match(/^\/api\/webhook\/preview\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mPrevHook) {
    await ensurePreviewTable(env);
    const pRow = await env.DB.prepare("SELECT mime_type, full_b64, full_asset_id FROM job_previews WHERE job_id = ?").bind(mPrevHook[1]).first();
    if (!pRow) return errorJson("Preview not found", 404);
    const signedUrl = pRow.full_asset_id ? await signMediaAssetUrl(env, pRow.full_asset_id) : null;
    if (signedUrl) {
      return json({ ok: true, mime_type: pRow.mime_type || "image/webp", full_url: signedUrl });
    }
    if (!pRow.full_b64) return errorJson("Preview not found", 404);
    return json({ ok: true, mime_type: pRow.mime_type || "image/webp", full_b64: pRow.full_b64 });
  }
  const mTor = path.match(/^\/api\/webhook\/torrent\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mTor) {
    const row = await env.DB.prepare("SELECT torrent_b64 FROM inspections WHERE id = ?").bind(mTor[1]).first();
    if (!row?.torrent_b64) return errorJson("Torrent file not cached", 404);
    const bytes = fromBase64(row.torrent_b64);
    return new Response(bytes, {
      status: 200,
      headers: { "Content-Type": "application/x-bittorrent", "Cache-Control": "no-store" }
    });
  }
  if (request.method === "POST" && path === "/api/webhook/preview") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const jobId = String(d.job_id || "").trim();
    if (!jobId || !/^[A-Za-z0-9_-]{4,64}$/.test(jobId)) return errorJson("Invalid job_id");
    const mimeRaw = String(d.mime_type || "image/webp").toLowerCase().trim();
    const mimeType = mimeRaw === "image/jpeg" || mimeRaw === "image/jpg" ? "image/jpeg" : "image/webp";
    const thumbAssetId = /^\d{1,20}$/.test(String(d.thumb_asset_id || "").trim()) ? String(d.thumb_asset_id).trim() : null;
    const fullAssetId = /^\d{1,20}$/.test(String(d.full_asset_id || "").trim()) ? String(d.full_asset_id).trim() : null;
    const isExternal = Boolean(thumbAssetId && fullAssetId);
    const thumbB64 = isExternal ? "" : String(d.thumb_b64 || "").trim();
    const fullB64 = isExternal ? "" : String(d.full_b64 || "").trim();
    if (!isExternal && (!thumbB64 || !fullB64)) return errorJson("Missing preview payload");
    if (!isExternal && (thumbB64.length > 14e4 || fullB64.length > 78e4)) {
      return errorJson("Preview exceeds D1 row size budget", 413);
    }
    const width = typeof d.width === "number" && Number.isFinite(d.width) ? Math.round(d.width) : null;
    const height = typeof d.height === "number" && Number.isFinite(d.height) ? Math.round(d.height) : null;
    const frames = typeof d.frames === "number" && Number.isFinite(d.frames) && d.frames > 0 ? Math.round(d.frames) : null;
    const rawFileIdx = typeof d.file_index === "number" && Number.isFinite(d.file_index) ? Math.round(d.file_index) : null;
    const fileIndex = rawFileIdx !== null && rawFileIdx >= 1 && rawFileIdx <= 200 ? rawFileIdx : null;
    const fileName = typeof d.file_name === "string" && d.file_name.trim() ? d.file_name.trim().slice(0, 200) : null;
    const isPrimary = d.is_primary === true || fileIndex === null || fileIndex === 1;
    const ts = nowIso();
    await ensurePreviewTable(env);
    const stmts = [];
    if (fileIndex !== null) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO job_item_previews (job_id, file_index, file_name, mime_type, thumb_b64, full_b64, width, height, thumb_asset_id, full_asset_id, frames, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(job_id, file_index) DO UPDATE SET
             file_name = COALESCE(excluded.file_name, job_item_previews.file_name),
             mime_type = excluded.mime_type,
             thumb_b64 = excluded.thumb_b64,
             full_b64 = excluded.full_b64,
             width = excluded.width,
             height = excluded.height,
             thumb_asset_id = excluded.thumb_asset_id,
             full_asset_id = excluded.full_asset_id,
             frames = excluded.frames,
             created_at = excluded.created_at`
        ).bind(jobId, fileIndex, fileName, mimeType, thumbB64, fullB64, width, height, thumbAssetId, fullAssetId, frames, ts)
      );
    }
    if (isPrimary) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO job_previews (job_id, mime_type, thumb_b64, full_b64, width, height, thumb_asset_id, full_asset_id, frames, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(job_id) DO UPDATE SET
             mime_type = excluded.mime_type,
             thumb_b64 = excluded.thumb_b64,
             full_b64 = excluded.full_b64,
             width = excluded.width,
             height = excluded.height,
             thumb_asset_id = excluded.thumb_asset_id,
             full_asset_id = excluded.full_asset_id,
             frames = excluded.frames,
             created_at = excluded.created_at`
        ).bind(jobId, mimeType, thumbB64, fullB64, width, height, thumbAssetId, fullAssetId, frames, ts)
      );
    }
    if (stmts.length > 0) {
      await env.DB.batch(stmts);
    }
    ctx.waitUntil(maybePurgeOldPreviews(env).catch(() => {
    }));
    return json({ ok: true });
  }
  if (request.method === "POST" && path === "/api/webhook/progress") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const jobId = String(d.job_id || "");
    if (!jobId) return errorJson("Missing job_id");
    const relayParent = parseRelayParentId(jobId);
    if (relayParent) {
      const pRow = await env.DB.prepare("SELECT config_json FROM jobs WHERE id = ?").bind(relayParent).first();
      if (!pRow) return json({ ok: true, cancelled: true });
      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(pRow.config_json, {}) };
      const curRel = pCfg.telegramRelay;
      if (!curRel || curRel.relayId !== jobId) {
        return json({ ok: true, cancelled: false });
      }
      if (curRel.status === "cancelled") {
        return json({ ok: true, cancelled: true });
      }
      const ts = nowIso();
      pCfg.telegramRelay = {
        ...curRel,
        status: "running",
        stageLabel: String(d.stage_label || curRel.stageLabel || "Sending to Telegram..."),
        progressPct: typeof d.progress_pct === "number" ? d.progress_pct : curRel.progressPct,
        speedText: d.speed_text === null ? null : d.speed_text !== void 0 ? String(d.speed_text) : curRel.speedText,
        etaSec: d.eta_sec === null ? null : typeof d.eta_sec === "number" ? d.eta_sec : curRel.etaSec,
        ghRunId: typeof d.gh_run_id === "number" ? d.gh_run_id : curRel.ghRunId,
        ghRunUrl: typeof d.gh_run_url === "string" ? d.gh_run_url : curRel.ghRunUrl,
        updatedAt: ts
      };
      await env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(pCfg), ts, relayParent).run();
      return json({ ok: true, cancelled: false });
    }
    const btrParent = parseBunkrTransferParentId(jobId);
    if (btrParent) {
      const pRow = await env.DB.prepare("SELECT config_json FROM jobs WHERE id = ?").bind(btrParent).first();
      if (!pRow) return json({ ok: true, cancelled: true });
      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(pRow.config_json, {}) };
      const curBt = pCfg.bunkrTransfer;
      if (!curBt || curBt.transferId !== jobId) {
        return json({ ok: true, cancelled: false });
      }
      const ts = nowIso();
      pCfg.bunkrTransfer = {
        ...curBt,
        status: "running",
        stageLabel: String(d.stage_label || curBt.stageLabel || "Transferring to Bunkr..."),
        progressPct: typeof d.progress_pct === "number" ? d.progress_pct : curBt.progressPct,
        speedText: d.speed_text === null ? null : d.speed_text !== void 0 ? String(d.speed_text) : curBt.speedText,
        etaSec: d.eta_sec === null ? null : typeof d.eta_sec === "number" ? d.eta_sec : curBt.etaSec,
        ghRunId: typeof d.gh_run_id === "number" ? d.gh_run_id : curBt.ghRunId,
        ghRunUrl: typeof d.gh_run_url === "string" ? d.gh_run_url : curBt.ghRunUrl,
        updatedAt: ts
      };
      await env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(pCfg), ts, btrParent).run();
      return json({ ok: true, cancelled: false });
    }
    const sets = ["updated_at = ?"];
    const vals = [nowIso()];
    const add = (col, val) => {
      if (val !== void 0) {
        sets.push(`${col} = ?`);
        vals.push(val);
      }
    };
    add("status", d.status);
    add("stage_label", d.stage_label);
    add("progress_pct", typeof d.progress_pct === "number" ? d.progress_pct : void 0);
    add("speed_text", d.speed_text === null ? null : d.speed_text !== void 0 ? String(d.speed_text) : void 0);
    add("eta_sec", d.eta_sec === null ? null : typeof d.eta_sec === "number" ? d.eta_sec : void 0);
    add("current_file_index", typeof d.current_file_index === "number" ? d.current_file_index : void 0);
    add("total_files_count", typeof d.total_files_count === "number" ? d.total_files_count : void 0);
    add("gh_run_id", typeof d.gh_run_id === "number" ? d.gh_run_id : void 0);
    add("gh_run_url", typeof d.gh_run_url === "string" ? d.gh_run_url : void 0);
    add("runner_cores", typeof d.runner_cores === "number" ? d.runner_cores : void 0);
    add("disk_cleaned", typeof d.disk_cleaned === "boolean" ? d.disk_cleaned ? 1 : 0 : void 0);
    add("input_size_bytes", typeof d.input_size_bytes === "number" ? d.input_size_bytes : void 0);
    add("duration_sec", typeof d.duration_sec === "number" ? d.duration_sec : void 0);
    if (d.input_info) add("input_info_json", JSON.stringify(d.input_info));
    if (d.probe_est) add("probe_est_json", JSON.stringify(d.probe_est));
    vals.push(jobId);
    const batchRes = await env.DB.batch([
      env.DB.prepare(
        `UPDATE jobs SET ${sets.join(", ")} WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
      ).bind(...vals),
      env.DB.prepare("SELECT status, config_json FROM jobs WHERE id = ?").bind(jobId)
    ]);
    const cur = batchRes[1]?.results?.[0] || null;
    if (cur?.status === "cancelled") {
      return json({ ok: true, cancelled: true, skip_encode: false });
    }
    const curCfg = safeJsonParse(cur?.config_json, {});
    const skipRecs = Array.isArray(curCfg.skipEncodeRecipients) ? curCfg.skipEncodeRecipients.map((r) => String(r || "").trim()).filter((r) => /^\d{5,16}$/.test(r)) : null;
    return json({
      ok: true,
      cancelled: false,
      skip_encode: Boolean(curCfg.skipEncodeRequested),
      skip_encode_delivery: curCfg.skipEncodeDelivery === "bunkr" || curCfg.skipEncodeDelivery === "telegram" || curCfg.skipEncodeDelivery === "both" ? curCfg.skipEncodeDelivery : null,
      skip_encode_recipients: skipRecs && skipRecs.length > 0 ? skipRecs : null
    });
  }
  if (request.method === "POST" && path === "/api/webhook/job") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const jobId = String(d.job_id || "");
    if (!jobId) return errorJson("Missing job_id");
    const relayParent = parseRelayParentId(jobId);
    if (relayParent) {
      const status2 = d.status === "completed" ? "completed" : "failed";
      const ts2 = nowIso();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jobId).run();
      const pRow = await env.DB.prepare("SELECT id, title, destination, config_json, visibility FROM jobs WHERE id = ?").bind(relayParent).first();
      if (!pRow) return json({ ok: true });
      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(pRow.config_json, {}) };
      const curRel = pCfg.telegramRelay;
      const incomingMsgs = normalizeDeliveredMsgRefs(d.telegram_delivered_msgs);
      const deliveredRecs2 = mergeUniqueRecipientIds(
        Array.isArray(d.delivered_recipients) ? d.delivered_recipients : null,
        status2 === "completed" ? curRel?.recipients : null
      );
      if (incomingMsgs.length > 0) {
        pCfg.telegramDeliveredMsgs = mergeDeliveredMsgRefs(pCfg.telegramDeliveredMsgs, incomingMsgs);
      }
      let nextDest = pRow.destination;
      const isWholeJob = !curRel?.fileIds || curRel.fileIds.length === 0;
      if (status2 === "completed" && deliveredRecs2.length > 0) {
        pCfg.telegramRecipients = mergeUniqueRecipientIds(pCfg.telegramRecipients, deliveredRecs2);
        if (isWholeJob) {
          pCfg.telegramSentRecipients = mergeUniqueRecipientIds(pCfg.telegramSentRecipients, deliveredRecs2);
          if (nextDest === "bunkr") {
            nextDest = "both";
            pCfg.delivery = "both";
          }
        }
      }
      if (curRel && curRel.relayId === jobId) {
        pCfg.telegramRelay = {
          ...curRel,
          status: curRel.status === "cancelled" ? "cancelled" : status2,
          stageLabel: String(d.stage_label || (status2 === "completed" ? "Sent to Telegram" : "Telegram send failed")),
          progressPct: status2 === "completed" ? 100 : curRel.progressPct,
          speedText: null,
          etaSec: null,
          ghRunId: typeof d.gh_run_id === "number" ? d.gh_run_id : curRel.ghRunId,
          ghRunUrl: typeof d.gh_run_url === "string" ? d.gh_run_url : curRel.ghRunUrl,
          error: d.error_message ? String(d.error_message).slice(0, 600) : null,
          updatedAt: ts2,
          completedAt: ts2
        };
      }
      await env.DB.prepare("UPDATE jobs SET config_json = ?, destination = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(pCfg), nextDest, ts2, relayParent).run();
      ctx.waitUntil(
        logActivity(env, {
          level: status2 === "completed" ? "ok" : "err",
          category: "telegram",
          action: status2 === "completed" ? "telegram.relay_completed" : "telegram.relay_failed",
          message: status2 === "completed" ? `Sent "${pRow.title.slice(0, 80)}" to ${deliveredRecs2.length} Telegram recipient(s)` : `Failed sending "${pRow.title.slice(0, 80)}" to Telegram: ${String(d.error_message || "error").slice(0, 160)}`,
          entityId: relayParent,
          visibility: pRow.visibility === "private" ? "private" : "shared"
        }).catch(() => {
        })
      );
      return json({ ok: true });
    }
    const btrParent = parseBunkrTransferParentId(jobId);
    if (btrParent) {
      const status2 = d.status === "completed" ? "completed" : "failed";
      const ts2 = nowIso();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jobId).run();
      const pRow = await env.DB.prepare(
        "SELECT id, title, destination, album_id, album_name, album_url, release_tag, config_json, warnings_json, visibility FROM jobs WHERE id = ?"
      ).bind(btrParent).first();
      if (!pRow) return json({ ok: true });
      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(pRow.config_json, {}) };
      const curBt = pCfg.bunkrTransfer;
      const hasTg = Array.isArray(pCfg.telegramSentRecipients) && pCfg.telegramSentRecipients.length > 0 || pCfg.delivery === "both";
      const fileDest = hasTg ? "both" : "bunkr";
      const newAlbumId = d.album_id ? String(d.album_id) : pRow.album_id;
      const newAlbumName = d.album_name ? String(d.album_name) : pRow.album_name;
      const newAlbumUrl = d.album_url ? String(d.album_url) : pRow.album_url;
      const transferredFiles = Array.isArray(d.transferred_files) ? d.transferred_files : [];
      const transferredAssetIds = /* @__PURE__ */ new Set();
      for (const tf of transferredFiles) {
        const aid = Number(tf.asset_id || 0);
        if (aid > 0) transferredAssetIds.add(aid);
        const bunkrUrl = String(tf.url || "").trim();
        if (!bunkrUrl) continue;
        const fName = String(tf.file_name || "video.mp4");
        const fAlbUrl = tf.album_url ? String(tf.album_url) : newAlbumUrl;
        const fbUrl = tf.fallback_url ? String(tf.fallback_url) : "";
        const pIdx = Number(tf.part_index || 1);
        let updated = 0;
        if (fbUrl) {
          const r1 = await env.DB.prepare(
            `UPDATE job_files
             SET url = ?, file_name = ?, album_url = ?, destination = ?
             WHERE job_id = ? AND destination = 'github_release' AND url = ?`
          ).bind(bunkrUrl, fName, fAlbUrl, fileDest, btrParent, fbUrl).run();
          updated = Number(r1.meta?.changes || 0);
        }
        if (updated === 0) {
          const cand = await env.DB.prepare(
            `SELECT id FROM job_files
             WHERE job_id = ? AND destination = 'github_release'
             ORDER BY CASE WHEN part_index = ? THEN 0 ELSE 1 END, id ASC
             LIMIT 1`
          ).bind(btrParent, pIdx).first();
          if (cand?.id) {
            await env.DB.prepare(
              `UPDATE job_files
               SET url = ?, file_name = ?, album_url = ?, destination = ?
               WHERE id = ?`
            ).bind(bunkrUrl, fName, fAlbUrl, fileDest, cand.id).run();
          }
        }
      }
      const nextAssets = (curBt?.assets || []).map(
        (a) => transferredAssetIds.has(a.assetId) ? { ...a, transferred: true } : a
      );
      const remaining = nextAssets.filter((a) => !a.transferred);
      if (status2 === "completed" && remaining.length === 0) {
        const tagToDelete = curBt?.releaseTag || pRow.release_tag;
        const repoToDelete = curBt?.repo || null;
        if (d.release_deleted !== true && tagToDelete) {
          ctx.waitUntil(deleteReleaseByTag(env, tagToDelete, repoToDelete).catch(() => {
          }));
        }
        const prevWarnings = safeJsonParse(pRow.warnings_json, []);
        const cleanedWarnings = prevWarnings.filter(
          (w) => !/private github release|bunkr pre-flight failed|bunkr upload failed/i.test(String(w || ""))
        );
        if (curBt) {
          pCfg.bunkrTransfer = {
            ...curBt,
            assets: nextAssets,
            status: "completed",
            transferId: null,
            nextCheckAt: null,
            stageLabel: "Transferred to Bunkr (temp Release removed)",
            progressPct: 100,
            speedText: null,
            etaSec: null,
            ghRunId: typeof d.gh_run_id === "number" ? d.gh_run_id : curBt.ghRunId,
            ghRunUrl: typeof d.gh_run_url === "string" ? d.gh_run_url : curBt.ghRunUrl,
            error: null,
            updatedAt: ts2,
            completedAt: ts2
          };
        }
        await env.DB.prepare(
          `UPDATE jobs
           SET destination = ?, release_tag = NULL, album_id = ?, album_name = ?, album_url = ?,
               warnings_json = ?, config_json = ?, updated_at = ?
           WHERE id = ?`
        ).bind(
          fileDest,
          newAlbumId,
          newAlbumName,
          newAlbumUrl,
          JSON.stringify(cleanedWarnings),
          JSON.stringify(pCfg),
          ts2,
          btrParent
        ).run();
        ctx.waitUntil(
          logActivity(env, {
            level: "ok",
            category: "job",
            action: "bunkr.fallback_transferred",
            message: `Auto-transferred "${pRow.title.slice(0, 75)}" from private GitHub Release to Bunkr and deleted temporary release`,
            entityId: btrParent,
            visibility: pRow.visibility === "private" ? "private" : "shared"
          }).catch(() => {
          })
        );
        return json({ ok: true });
      }
      const nextAttempt = (curBt?.attempts || 0) + 1;
      const maxAtt = curBt?.maxAttempts || 48;
      const exhausted = nextAttempt > maxAtt;
      const errText = d.error_message ? String(d.error_message).slice(0, 500) : "Bunkr transfer paused";
      if (curBt) {
        pCfg.bunkrTransfer = {
          ...curBt,
          assets: nextAssets,
          status: exhausted ? "failed" : "waiting",
          transferId: null,
          attempts: nextAttempt,
          nextCheckAt: exhausted ? null : new Date(Date.now() + getTransferCheckIntervalMs(nextAttempt)).toISOString(),
          stageLabel: exhausted ? `Auto-transfer paused after ${maxAtt} tries \u2014 click Transfer to Bunkr` : `Saved to private Release \xB7 retrying Bunkr (${remaining.length} file${remaining.length === 1 ? "" : "s"} left)`,
          progressPct: Math.round((nextAssets.length - remaining.length) / Math.max(1, nextAssets.length) * 100),
          speedText: null,
          etaSec: null,
          ghRunId: typeof d.gh_run_id === "number" ? d.gh_run_id : curBt.ghRunId,
          ghRunUrl: typeof d.gh_run_url === "string" ? d.gh_run_url : curBt.ghRunUrl,
          error: errText,
          updatedAt: ts2
        };
      }
      await env.DB.prepare(
        `UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, config_json = ?, updated_at = ? WHERE id = ?`
      ).bind(newAlbumId, newAlbumName, newAlbumUrl, JSON.stringify(pCfg), ts2, btrParent).run();
      ctx.waitUntil(
        logActivity(env, {
          level: "warn",
          category: "job",
          action: "bunkr.transfer_retry",
          message: `Bunkr transfer for "${pRow.title.slice(0, 75)}" deferred (${errText.slice(0, 120)})`,
          entityId: btrParent,
          visibility: pRow.visibility === "private" ? "private" : "shared"
        }).catch(() => {
        })
      );
      return json({ ok: true });
    }
    const status = d.status === "completed" ? "completed" : "failed";
    const ts = nowIso();
    const files = Array.isArray(d.files) ? d.files : [];
    if (status === "failed") {
      const errMsgRaw = d.error_message ? String(d.error_message).slice(0, 1e3) : "";
      const preRow = await env.DB.prepare(
        "SELECT id, status, title, source_url, source_type, config_json, visibility FROM jobs WHERE id = ?"
      ).bind(jobId).first();
      if (preRow && preRow.status !== "cancelled" && isTransientSourceFailure(
        preRow.source_type,
        errMsgRaw,
        typeof d.output_size_bytes === "number" ? d.output_size_bytes : null
      )) {
        const preCfg = {
          ...BASE_ENCODER_CONFIG,
          ...safeJsonParse(preRow.config_json, {})
        };
        const prevDr = preCfg.deferredRetry;
        const nextAttempt = (prevDr?.attempt || 0) + 1;
        const maxAtt = prevDr?.maxAttempts || MAX_DEFERRED_RETRIES;
        if (nextAttempt <= maxAtt) {
          const intervalMs = getRetryIntervalMs(nextAttempt);
          const nextDr = {
            active: true,
            attempt: nextAttempt,
            maxAttempts: maxAtt,
            nextCheckAt: new Date(Date.now() + intervalMs).toISOString(),
            startedAt: prevDr?.startedAt || ts,
            lastError: errMsgRaw.slice(0, 300),
            cdnHost: extractCdnHost(errMsgRaw) || prevDr?.cdnHost || null
          };
          const nextCfg = { ...preCfg, deferredRetry: nextDr };
          const deferStage = buildDeferredStageLabel(nextDr);
          await env.DB.prepare(
            `UPDATE jobs
             SET status = 'queued',
                 stage_label = ?,
                 progress_pct = 0,
                 speed_text = NULL,
                 eta_sec = NULL,
                 gh_run_id = NULL,
                 gh_run_url = NULL,
                 error_message = NULL,
                 completed_at = NULL,
                 config_json = ?,
                 updated_at = ?
             WHERE id = ? AND status != 'cancelled'`
          ).bind(deferStage, JSON.stringify(nextCfg), ts, jobId).run();
          ctx.waitUntil(
            logActivity(env, {
              level: "warn",
              category: "job",
              action: "job.deferred_retry",
              message: `"${preRow.title.slice(0, 70)}" source offline \u2014 queued auto-retry ${nextAttempt}/${maxAtt} (0 runner minutes used)`,
              entityId: jobId,
              visibility: preRow.visibility === "private" ? "private" : "shared",
              details: { attempt: nextAttempt, maxAttempts: maxAtt, cdnHost: nextDr.cdnHost, error: nextDr.lastError }
            }).catch(() => {
            })
          );
          return json({ ok: true, deferred: true, attempt: nextAttempt, nextCheckAt: nextDr.nextCheckAt });
        }
      }
    }
    const albumSynced = d.album_synced === true;
    await env.DB.prepare(
      `UPDATE jobs SET
        status = ?,
        stage_label = ?,
        progress_pct = ?,
        speed_text = NULL,
        eta_sec = NULL,
        disk_cleaned = COALESCE(?, disk_cleaned),
        runner_cores = COALESCE(?, runner_cores),
        input_size_bytes = COALESCE(?, input_size_bytes),
        output_size_bytes = COALESCE(?, output_size_bytes),
        duration_sec = COALESCE(?, duration_sec),
        input_info_json = COALESCE(?, input_info_json),
        output_info_json = COALESCE(?, output_info_json),
        probe_est_json = COALESCE(?, probe_est_json),
        destination = COALESCE(?, destination),
        release_tag = COALESCE(?, release_tag),
        album_id = CASE WHEN ? = 1 THEN ? ELSE COALESCE(?, album_id) END,
        album_name = CASE WHEN ? = 1 THEN ? ELSE COALESCE(?, album_name) END,
        album_url = CASE WHEN ? = 1 THEN ? ELSE COALESCE(?, album_url) END,
        gh_run_id = COALESCE(?, gh_run_id),
        gh_run_url = COALESCE(?, gh_run_url),
        gh_duration_sec = COALESCE(?, gh_duration_sec),
        warnings_json = ?,
        error_message = ?,
        updated_at = ?,
        completed_at = ?
       WHERE id = ?`
    ).bind(
      status,
      String(d.stage_label || (status === "completed" ? "Completed" : "Failed")),
      status === "completed" ? 100 : Number(d.progress_pct || 0),
      typeof d.disk_cleaned === "boolean" ? d.disk_cleaned ? 1 : 0 : null,
      typeof d.runner_cores === "number" ? d.runner_cores : null,
      typeof d.input_size_bytes === "number" ? d.input_size_bytes : null,
      typeof d.output_size_bytes === "number" ? d.output_size_bytes : null,
      typeof d.duration_sec === "number" ? d.duration_sec : null,
      d.input_info ? JSON.stringify(d.input_info) : null,
      d.output_info ? JSON.stringify(d.output_info) : null,
      d.probe_est ? JSON.stringify(d.probe_est) : null,
      typeof d.destination === "string" ? d.destination : null,
      typeof d.release_tag === "string" ? d.release_tag : null,
      albumSynced ? 1 : 0,
      d.album_id ? String(d.album_id) : null,
      d.album_id ? String(d.album_id) : null,
      albumSynced ? 1 : 0,
      d.album_name ? String(d.album_name) : null,
      d.album_name ? String(d.album_name) : null,
      albumSynced ? 1 : 0,
      d.album_url ? String(d.album_url) : null,
      d.album_url ? String(d.album_url) : null,
      typeof d.gh_run_id === "number" ? d.gh_run_id : null,
      typeof d.gh_run_url === "string" ? d.gh_run_url : null,
      typeof d.gh_duration_sec === "number" ? d.gh_duration_sec : null,
      JSON.stringify(Array.isArray(d.warnings) ? d.warnings : []),
      d.error_message ? String(d.error_message).slice(0, 1e3) : null,
      ts,
      ts,
      jobId
    ).run();
    if (files.length > 0) {
      await env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(jobId).run();
      const stmts = files.map(
        (f, i) => env.DB.prepare(
          `INSERT INTO job_files (id, job_id, file_name, original_name, input_size_bytes, output_size_bytes,
           duration_sec, url, album_url, destination, part_index, part_total, skipped_reencode, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          randomId("jf"),
          jobId,
          String(f.file_name || `file_${i + 1}`),
          f.original_name ? String(f.original_name) : null,
          typeof f.input_size_bytes === "number" ? f.input_size_bytes : null,
          typeof f.output_size_bytes === "number" ? f.output_size_bytes : null,
          typeof f.duration_sec === "number" ? f.duration_sec : null,
          String(f.url || ""),
          f.album_url ? String(f.album_url) : null,
          f.destination === "github_release" || f.destination === "telegram" || f.destination === "both" ? f.destination : "bunkr",
          Number(f.part_index || 1),
          Number(f.part_total || 1),
          Number(f.skipped_reencode || 0),
          ts
        )
      );
      for (let i = 0; i < stmts.length; i += 30) {
        await env.DB.batch(stmts.slice(i, i + 30));
      }
    }
    await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jobId).run();
    const jobRow = await env.DB.prepare("SELECT title, album_name, album_url, gh_run_id, destination, config_json, visibility FROM jobs WHERE id = ?").bind(jobId).first();
    const jobCfg = safeJsonParse(jobRow?.config_json, {});
    const deliveredMsgs = normalizeDeliveredMsgRefs(d.telegram_delivered_msgs);
    const deliveredRecs = mergeUniqueRecipientIds(
      Array.isArray(d.delivered_recipients) ? d.delivered_recipients : null
    );
    const fallbackRel = status === "completed" ? normalizeFallbackReleasePayload(d.fallback_release) : null;
    if (status === "completed" && (deliveredMsgs.length > 0 || deliveredRecs.length > 0 || jobCfg.deferredRetry || fallbackRel)) {
      const mergedCfg = { ...jobCfg };
      delete mergedCfg.deferredRetry;
      if (deliveredMsgs.length > 0) {
        mergedCfg.telegramDeliveredMsgs = mergeDeliveredMsgRefs(jobCfg.telegramDeliveredMsgs, deliveredMsgs);
      }
      if (deliveredRecs.length > 0) {
        mergedCfg.telegramRecipients = mergeUniqueRecipientIds(jobCfg.telegramRecipients, deliveredRecs);
        if (d.telegram_delivered === true) {
          mergedCfg.telegramSentRecipients = mergeUniqueRecipientIds(jobCfg.telegramSentRecipients, deliveredRecs);
        }
      }
      if (fallbackRel) {
        mergedCfg.bunkrTransfer = createInitialBunkrTransferState(fallbackRel);
      }
      await env.DB.prepare("UPDATE jobs SET config_json = ? WHERE id = ?").bind(JSON.stringify(mergedCfg), jobId).run();
    }
    const targetChatId = jobCfg.tgMeta?.chatId ? String(jobCfg.tgMeta.chatId).trim() : null;
    const targetChatIds = Array.isArray(jobCfg.telegramRecipients) && jobCfg.telegramRecipients.length > 0 ? jobCfg.telegramRecipients.map((c) => String(c || "").trim()).filter((c) => /^\d{5,16}$/.test(c)) : targetChatId ? [targetChatId] : null;
    const settings = await getAppSettings(env);
    const outInfoObj = d.output_info && typeof d.output_info === "object" ? d.output_info : null;
    ctx.waitUntil(
      (async () => {
        const jobVis = jobRow?.visibility === "private" ? "private" : "shared";
        let sbCleaned = false;
        if (status === "completed" && jobCfg.seedboxHash && jobCfg.seedboxOwned && jobCfg.seedboxCleanup === "delete_after") {
          sbCleaned = await maybeAutoCleanupSeedboxHash(env, jobCfg.seedboxHash).catch(() => false);
          if (sbCleaned) {
            await logActivity(env, {
              level: "info",
              category: "seedbox",
              action: "seedbox.cleanup",
              message: `Auto-removed completed Squash torrent (${jobCfg.seedboxHash.slice(0, 10)}) from Seedbox`,
              entityId: jobId,
              visibility: jobVis,
              details: { hash: jobCfg.seedboxHash }
            });
          }
        }
        await logActivity(env, {
          level: status === "completed" ? "ok" : "err",
          category: "job",
          action: status === "completed" ? "job.completed" : "job.failed",
          message: status === "completed" ? `Completed "${(jobRow?.title || jobId).slice(0, 90)}" (${files.length} file${files.length === 1 ? "" : "s"})` : `Failed "${(jobRow?.title || jobId).slice(0, 90)}": ${String(d.error_message || "Unknown error").slice(0, 180)}`,
          entityId: jobId,
          visibility: jobVis,
          details: {
            engine: jobCfg.torrentEngine || null,
            files: files.length,
            durationSec: typeof d.gh_duration_sec === "number" ? d.gh_duration_sec : null,
            seedboxCleaned: sbCleaned || void 0
          }
        });
        await sendCompletionNotifications(
          settings,
          {
            jobId,
            title: jobRow?.title || jobId,
            status,
            inputBytes: typeof d.input_size_bytes === "number" ? d.input_size_bytes : null,
            outputBytes: typeof d.output_size_bytes === "number" ? d.output_size_bytes : null,
            firstUrl: files[0]?.url ? String(files[0].url) : null,
            albumUrl: d.album_url || jobRow?.album_url || null,
            albumName: d.album_name || jobRow?.album_name || null,
            error: d.error_message ? String(d.error_message) : null,
            fileCount: files.length,
            durationWallSec: typeof d.gh_duration_sec === "number" ? d.gh_duration_sec : null,
            destination: (typeof d.destination === "string" ? d.destination : jobRow?.destination) || "bunkr",
            telegramDelivered: Boolean(d.telegram_delivered),
            targetChatId,
            targetChatIds,
            torrentUploadedBytes: typeof outInfoObj?.torrentUploadedBytes === "number" ? outInfoObj.torrentUploadedBytes : null,
            torrentRatio: typeof outInfoObj?.torrentRatio === "number" ? outInfoObj.torrentRatio : null,
            torrentRoute: typeof outInfoObj?.torrentRoute === "string" ? outInfoObj.torrentRoute : null
          },
          { botToken: env.TG_BOT_TOKEN, chatId: env.TG_OWNER_ID }
        );
      })()
    );
    return json({ ok: true });
  }
  if (request.method === "POST" && path === "/api/webhook/tg-lease") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const action = String(d.action || "acquire");
    const jid = String(d.job_id || "").trim().slice(0, 64);
    if (!jid) return errorJson("Missing job_id");
    const ttlMs = Math.max(60, Math.min(600, Number(d.ttl_sec || 240))) * 1e3;
    const MAX_TG_SLOTS = 3;
    const TG_LOGIN_STAGGER_MS = 18e3;
    const SLOT_IP_COOLDOWN_MS = 18e3;
    const tokenTag = typeof d.token_tag === "string" && d.token_tag.trim() ? d.token_tag.trim().slice(0, 24) : null;
    const supportsPool = d.supports_pool === true;
    const hasLocalSession = d.has_local_session === true;
    if (action === "acquire") {
      const relayParent = parseRelayParentId(jid);
      if (relayParent) {
        const prow = await env.DB.prepare("SELECT config_json FROM jobs WHERE id = ?").bind(relayParent).first();
        const pcfg = safeJsonParse(prow?.config_json, {});
        if (pcfg.telegramRelay?.relayId === jid && pcfg.telegramRelay.status === "cancelled") {
          return json({ ok: true, acquired: false, cancelled: true, retryAfterSec: 0 });
        }
      } else {
        const jrow = await env.DB.prepare("SELECT status FROM jobs WHERE id = ?").bind(jid).first();
        if (jrow?.status === "cancelled") {
          return json({ ok: true, acquired: false, cancelled: true, retryAfterSec: 0 });
        }
      }
    }
    const emptySlots = () => Array.from({ length: MAX_TG_SLOTS }, (_, i) => ({
      slotId: i,
      holder: null,
      expiresAt: 0,
      releasedAt: 0,
      sessionEnc: null,
      tokenTag: null
    }));
    const initJson = JSON.stringify({ slots: emptySlots(), lastLoginAt: 0, authBlockedUntil: 0 });
    await env.DB.prepare(
      `INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES ('tg_mtproto_lease', ?, datetime('now'))`
    ).bind(initJson).run();
    const parseLease = (raw, nowMs) => {
      const obj = safeJsonParse(raw, {});
      const slots = emptySlots();
      if (Array.isArray(obj.slots)) {
        const rawSlots = obj.slots;
        const hasSlotIds = rawSlots.some((s) => s && typeof s.slotId === "number");
        if (hasSlotIds) {
          for (const s of rawSlots) {
            const idx = Number(s?.slotId);
            if (!Number.isInteger(idx) || idx < 0 || idx >= MAX_TG_SLOTS) continue;
            const exp = Number(s.expiresAt || 0);
            const active = Boolean(s.holder && exp > nowMs);
            slots[idx] = {
              slotId: idx,
              holder: active ? String(s.holder) : null,
              expiresAt: active ? exp : 0,
              releasedAt: Number(s.releasedAt || 0),
              sessionEnc: typeof s.sessionEnc === "string" && s.sessionEnc ? s.sessionEnc : null,
              tokenTag: typeof s.tokenTag === "string" && s.tokenTag ? s.tokenTag : null
            };
          }
        } else {
          let nextIdx = 0;
          for (const s of rawSlots) {
            if (nextIdx >= MAX_TG_SLOTS) break;
            const exp = Number(s?.expiresAt || 0);
            if (s?.holder && exp > nowMs) {
              slots[nextIdx].holder = String(s.holder);
              slots[nextIdx].expiresAt = exp;
              nextIdx++;
            }
          }
        }
      } else if (obj.holder && Number(obj.expiresAt || 0) > nowMs) {
        slots[0].holder = String(obj.holder);
        slots[0].expiresAt = Number(obj.expiresAt);
      }
      return {
        slots,
        lastLoginAt: Number(obj.lastLoginAt || obj.lastAcquireAt || 0),
        authBlockedUntil: Number(obj.authBlockedUntil || 0)
      };
    };
    const activeCount = (st) => st.slots.filter((s) => Boolean(s.holder)).length;
    for (let attempt = 0; attempt < 8; attempt++) {
      const now = Date.now();
      const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'tg_mtproto_lease'").first();
      const rawVal = row?.value_json ?? initJson;
      const cur = parseLease(rawVal, now);
      if (action === "cooldown") {
        const cdSec = Math.max(10, Math.min(14400, Math.ceil(Number(d.cooldown_sec || 60))));
        const nextBlocked = Math.max(cur.authBlockedUntil, now + cdSec * 1e3);
        const nextSlots2 = cur.slots.map((s) => {
          if (s.holder !== jid) return s;
          return {
            ...s,
            holder: null,
            expiresAt: 0,
            releasedAt: now,
            sessionEnc: d.invalidate_session ? null : s.sessionEnc,
            tokenTag: d.invalidate_session ? null : s.tokenTag
          };
        });
        const nextJson2 = JSON.stringify({ slots: nextSlots2, lastLoginAt: now, authBlockedUntil: nextBlocked });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          return json({ ok: true, authBlockedUntil: nextBlocked, retryAfterSec: Math.min(30, cdSec) });
        }
        continue;
      }
      if (action === "save_session") {
        const target = cur.slots.find((s) => s.holder === jid || typeof d.slot_id === "number" && s.slotId === d.slot_id && s.holder === jid);
        if (!target) return json({ ok: true, saved: false });
        const cleanEnc = d.invalidate_session ? null : typeof d.session_enc === "string" && d.session_enc.trim().length > 16 && d.session_enc.trim().length <= 4096 ? d.session_enc.trim() : target.sessionEnc;
        const cleanTag = d.invalidate_session ? null : tokenTag || target.tokenTag;
        const nextSlots2 = cur.slots.map(
          (s) => s.slotId === target.slotId ? { ...s, sessionEnc: cleanEnc, tokenTag: cleanTag, expiresAt: now + ttlMs } : s
        );
        const nextJson2 = JSON.stringify({
          slots: nextSlots2,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil
        });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          return json({ ok: true, saved: true, slotId: target.slotId });
        }
        continue;
      }
      if (action === "release") {
        const held = cur.slots.find((s) => s.holder === jid);
        if (!held) return json({ ok: true, released: true });
        const cleanEnc = d.invalidate_session ? null : typeof d.session_enc === "string" && d.session_enc.trim().length > 16 && d.session_enc.trim().length <= 4096 ? d.session_enc.trim() : held.sessionEnc;
        const cleanTag = d.invalidate_session ? null : tokenTag || held.tokenTag;
        const nextSlots2 = cur.slots.map(
          (s) => s.holder === jid ? {
            ...s,
            holder: null,
            expiresAt: 0,
            releasedAt: now,
            sessionEnc: cleanEnc,
            tokenTag: cleanTag
          } : s
        );
        const nextJson2 = JSON.stringify({
          slots: nextSlots2,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil
        });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          return json({ ok: true, released: true });
        }
        continue;
      }
      if (action === "renew") {
        const held = cur.slots.find((s) => s.holder === jid);
        if (!held) return json({ ok: true, acquired: false });
        const nextSlots2 = cur.slots.map((s) => s.slotId === held.slotId ? { ...s, expiresAt: now + ttlMs } : s);
        const nextJson2 = JSON.stringify({
          slots: nextSlots2,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil
        });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          return json({
            ok: true,
            acquired: true,
            slotId: held.slotId,
            expiresAt: now + ttlMs,
            activeSlots: activeCount({ ...cur, slots: nextSlots2 }),
            maxSlots: MAX_TG_SLOTS
          });
        }
        continue;
      }
      const existing = cur.slots.find((s) => s.holder === jid);
      if (existing) {
        const nextSlots2 = cur.slots.map((s) => s.slotId === existing.slotId ? { ...s, expiresAt: now + ttlMs } : s);
        const nextJson2 = JSON.stringify({
          slots: nextSlots2,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil
        });
        const upd2 = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
        ).bind(nextJson2, nowIso(), rawVal).run();
        if (Number(upd2.meta?.changes || 0) > 0) {
          const validSession = supportsPool && !hasLocalSession && existing.sessionEnc && (!tokenTag || existing.tokenTag === tokenTag) ? existing.sessionEnc : null;
          return json({
            ok: true,
            acquired: true,
            slotId: existing.slotId,
            sessionEnc: validSession,
            retryAfterSec: 0,
            activeSlots: activeCount({ ...cur, slots: nextSlots2 }),
            maxSlots: MAX_TG_SLOTS
          });
        }
        continue;
      }
      const freeSlots = cur.slots.filter((s) => !s.holder);
      if (!freeSlots.length) {
        return json({
          ok: true,
          acquired: false,
          retryAfterSec: 8,
          activeSlots: MAX_TG_SLOTS,
          maxSlots: MAX_TG_SLOTS
        });
      }
      const authBlocked = cur.authBlockedUntil > now;
      const authWaitSec = authBlocked ? Math.max(5, Math.ceil((cur.authBlockedUntil - now) / 1e3)) : 0;
      let chosen = null;
      let needsFreshLogin = false;
      if (supportsPool && hasLocalSession) {
        chosen = freeSlots.find((s) => !s.sessionEnc) || freeSlots[0];
        needsFreshLogin = false;
      } else if (supportsPool) {
        const warmReady = freeSlots.find(
          (s) => Boolean(s.sessionEnc) && (!tokenTag || s.tokenTag === tokenTag) && now - s.releasedAt >= SLOT_IP_COOLDOWN_MS
        );
        if (warmReady) {
          chosen = warmReady;
          needsFreshLogin = false;
        } else {
          const warmCooling = freeSlots.find(
            (s) => Boolean(s.sessionEnc) && (!tokenTag || s.tokenTag === tokenTag) && now - s.releasedAt < SLOT_IP_COOLDOWN_MS
          );
          if (warmCooling) {
            const waitSec = Math.max(2, Math.ceil((SLOT_IP_COOLDOWN_MS - (now - warmCooling.releasedAt)) / 1e3));
            return json({
              ok: true,
              acquired: false,
              retryAfterSec: waitSec,
              reason: "slot_cooldown",
              activeSlots: activeCount(cur),
              maxSlots: MAX_TG_SLOTS
            });
          }
          chosen = freeSlots.find((s) => !s.sessionEnc) || freeSlots[0];
          needsFreshLogin = true;
        }
      } else {
        chosen = freeSlots.find((s) => !s.sessionEnc) || freeSlots[0];
        needsFreshLogin = true;
      }
      if (needsFreshLogin) {
        if (authBlocked) {
          return json({
            ok: true,
            acquired: false,
            retryAfterSec: Math.min(30, authWaitSec),
            authBlockedUntil: cur.authBlockedUntil,
            reason: "auth_cooldown",
            activeSlots: activeCount(cur),
            maxSlots: MAX_TG_SLOTS
          });
        }
        const sinceLast = now - cur.lastLoginAt;
        if (sinceLast < TG_LOGIN_STAGGER_MS) {
          const waitSec = Math.max(2, Math.ceil((TG_LOGIN_STAGGER_MS - sinceLast) / 1e3));
          return json({
            ok: true,
            acquired: false,
            retryAfterSec: waitSec,
            reason: "login_stagger",
            activeSlots: activeCount(cur),
            maxSlots: MAX_TG_SLOTS
          });
        }
      }
      const chosenId = chosen.slotId;
      const nextSlots = cur.slots.map(
        (s) => s.slotId === chosenId ? { ...s, holder: jid, expiresAt: now + ttlMs } : s
      );
      const nextLastLoginAt = needsFreshLogin ? now : cur.lastLoginAt;
      const nextJson = JSON.stringify({
        slots: nextSlots,
        lastLoginAt: nextLastLoginAt,
        authBlockedUntil: cur.authBlockedUntil
      });
      const upd = await env.DB.prepare(
        "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?"
      ).bind(nextJson, nowIso(), rawVal).run();
      if (Number(upd.meta?.changes || 0) > 0) {
        const giveSession = supportsPool && !hasLocalSession && !needsFreshLogin && chosen.sessionEnc ? chosen.sessionEnc : null;
        return json({
          ok: true,
          acquired: true,
          slotId: chosenId,
          sessionEnc: giveSession,
          retryAfterSec: 0,
          activeSlots: activeCount({ ...cur, slots: nextSlots }),
          maxSlots: MAX_TG_SLOTS
        });
      }
    }
    return json({ ok: true, acquired: false, retryAfterSec: 5 });
  }
  if (request.method === "POST" && path === "/api/webhook/inspect") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const inspId = String(d.inspection_id || "");
    if (!inspId) return errorJson("Missing inspection_id");
    const status = d.status === "ready" ? "ready" : "failed";
    await env.DB.prepare(
      `UPDATE inspections SET
        status = ?,
        source_type = COALESCE(?, source_type),
        title = COALESCE(?, title),
        gh_run_id = COALESCE(?, gh_run_id),
        files_json = COALESCE(?, files_json),
        torrent_b64 = COALESCE(?, torrent_b64),
        total_size_bytes = COALESCE(?, total_size_bytes),
        error_message = ?,
        updated_at = ?
       WHERE id = ?`
    ).bind(
      status,
      typeof d.source_type === "string" ? d.source_type : null,
      typeof d.title === "string" ? d.title : null,
      typeof d.gh_run_id === "number" ? d.gh_run_id : null,
      Array.isArray(d.files) ? JSON.stringify(d.files) : null,
      typeof d.torrent_b64 === "string" ? d.torrent_b64 : null,
      typeof d.total_size_bytes === "number" ? d.total_size_bytes : null,
      d.error_message ? String(d.error_message).slice(0, 800) : null,
      nowIso(),
      inspId
    ).run();
    await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(inspId).run();
    return json({ ok: true });
  }
  if (request.method === "POST" && path === "/api/webhook/seedbox-tick") {
    const summary = await checkDeferredSeedboxJobs(env, { force: true, source: "cron" });
    return json({ ok: true, ...summary });
  }
  if (request.method === "POST" && path === "/api/webhook/maintenance") {
    const seedbox = await checkDeferredSeedboxJobs(env, { force: true, source: "cron" });
    const autoRetry = await checkDeferredRetryJobs(env, { force: true, source: "cron" }).catch(() => ({
      checked: 0,
      stillOffline: 0,
      dispatched: 0,
      failed: 0
    }));
    const bunkrTransfer = await checkPendingBunkrTransfers(env, { force: true, source: "cron" }).catch(() => ({
      reconciled: 0,
      waiting: 0,
      bunkrOnline: null,
      dispatched: 0,
      stillDown: 0
    }));
    await reconcileActiveJobs(env, { force: true }).catch(() => {
    });
    await maybeAutoPurgeOldRuns(env).catch(() => {
    });
    await maybePurgeOldPreviews(env).catch(() => {
    });
    let cleanedPayloads = 0;
    let cleanedInspections = 0;
    try {
      const lastHkRow = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'last_maintenance_hk_at'").first();
      const lastHkMs = lastHkRow ? Date.parse(safeJsonParse(lastHkRow.value_json, "")) : 0;
      const nowMs = Date.now();
      if (!Number.isFinite(lastHkMs) || nowMs - lastHkMs >= 36e5) {
        const payloadCutoff = new Date(nowMs - 24 * 36e5).toISOString();
        const delPay = await env.DB.prepare(
          `DELETE FROM job_payloads
           WHERE created_at < ?
             AND id NOT IN (SELECT id FROM jobs WHERE status NOT IN ('completed','failed','cancelled'))`
        ).bind(payloadCutoff).run();
        cleanedPayloads = Number(delPay.meta?.changes || 0);
        const inspCutoff = new Date(nowMs - 30 * 6e4).toISOString();
        const updInsp = await env.DB.prepare(
          `UPDATE inspections
           SET status = 'failed', error_message = COALESCE(error_message, 'Inspection timed out after 30 minutes.'), updated_at = ?
           WHERE status IN ('queued','running') AND updated_at < ?`
        ).bind(nowIso(), inspCutoff).run();
        cleanedInspections = Number(updInsp.meta?.changes || 0);
        await saveSettingKey(env, "last_maintenance_hk_at", nowIso()).catch(() => {
        });
      }
    } catch {
    }
    return json({
      ok: true,
      seedbox,
      autoRetry,
      bunkrTransfer,
      reconciled: true,
      cleanedPayloads,
      cleanedInspections
    });
  }
  return errorJson("Unknown webhook route", 404);
}
var onRequest = async (ctx) => {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  try {
    if (path.startsWith("/api/webhook/")) {
      return await handleWebhook(ctx, path);
    }
    await ensureVisibilitySchema(env);
    if (path === "/api/telegram/webhook" && request.method === "POST") {
      return await handleTelegramWebhook(env, request, {
        waitUntil: (p) => ctx.waitUntil(p),
        reconcileActiveJobs: (e, opts) => reconcileActiveJobs(e, opts),
        retryFailedBatch: (e, opts) => retryJobsBatch(e, { dedupeActiveOrCompleted: true, limit: 40, allowPrivate: opts?.allowPrivate }),
        purgeCompletedRuns: async (e) => {
          const r = await purgeCompletedWorkflowRuns(e, { maxAgeHours: 0, limit: 50 });
          if (r.remaining === 0) {
            await saveSettingKey(e, "last_run_purge_at", nowIso()).catch(() => {
            });
            lastRunSweepMemMs = Date.now();
          }
          return { deleted: r.deleted, failed: r.failed, remaining: r.remaining };
        },
        listCustomPresets,
        retryJobById: async (e, origId, opts) => {
          const orig = await e.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(origId).first();
          if (!orig || opts?.allowPrivate === false && orig.visibility === "private") {
            return { ok: false, error: "Job not found" };
          }
          const origVis = orig.visibility === "private" ? "private" : "shared";
          const nextCfg = {
            ...BASE_ENCODER_CONFIG,
            ...safeJsonParse(orig.config_json, {})
          };
          delete nextCfg.skipEncodeRequested;
          delete nextCfg.skipEncodeDelivery;
          delete nextCfg.skipEncodeRecipients;
          delete nextCfg.seedboxDeferred;
          const appSettings = await getAppSettings(e);
          const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(e) : null;
          let includeSeedbox = false;
          let stagedTgRetry = null;
          const isSbUri = String(orig.source_url || "").toLowerCase().startsWith("seedbox://");
          if ((nextCfg.torrentEngine === "seedbox" || isSbUri) && runnerSeedbox) {
            try {
              let tb64 = null;
              if (orig.inspection_id) {
                const iRow = await e.DB.prepare("SELECT torrent_b64 FROM inspections WHERE id = ?").bind(orig.inspection_id).first();
                tb64 = iRow?.torrent_b64 ?? null;
              }
              const selSetStr = expandSelectedIndexSet(orig.selected_files);
              const wantedIds = selSetStr ? new Set(Array.from(selSetStr, (s) => Number(s)).filter((n) => n > 0)) : null;
              const wantedPaths = Array.isArray(nextCfg.seedboxSelectedPaths) && nextCfg.seedboxSelectedPaths.length > 0 ? new Set(nextCfg.seedboxSelectedPaths.map(normalizeRelPath)) : null;
              const staged = await stageTorrentOnSeedbox(e, {
                sourceUrl: String(orig.source_url),
                infoHash: nextCfg.seedboxHash || nextCfg.torrentInfoHash || null,
                torrentB64: tb64,
                wantedIds1Based: wantedIds,
                wantedRelPaths: wantedPaths,
                selectedBytes: typeof orig.input_size_bytes === "number" ? orig.input_size_bytes : null,
                cleanup: nextCfg.seedboxCleanup || appSettings.seedboxDefaultPrivateCleanup,
                settings: appSettings
              });
              stagedTgRetry = staged;
              nextCfg.torrentEngine = "seedbox";
              nextCfg.seedboxHash = staged.hash;
              nextCfg.seedboxOwned = staged.seedboxOwned;
              nextCfg.seedboxSavePath = staged.savePath;
              includeSeedbox = true;
            } catch (sbErr) {
              const msg = sbErr instanceof Error ? sbErr.message : "Seedbox staging failed";
              await logActivity(e, {
                level: "err",
                category: "seedbox",
                action: "seedbox.stage_failed",
                message: `Telegram retry blocked (Seedbox error for "${String(orig.title).slice(0, 70)}"): ${msg}`,
                entityId: origId
              });
              return { ok: false, error: `Seedbox staging failed (${msg}). Job was NOT started on GitHub Runner.` };
            }
          } else if (isSbUri) {
            return { ok: false, error: "Seedbox is not configured or disabled." };
          } else if (nextCfg.torrentEngine === "seedbox") {
            nextCfg.torrentEngine = "runner";
          }
          const isDeferredSb = Boolean(stagedTgRetry && !stagedTgRetry.readyNow);
          const sbPctInit = stagedTgRetry ? Math.max(0, Math.min(1, stagedTgRetry.initialProgress)) : 0;
          const sbLbl = runnerSeedbox?.label || "Seedbox";
          if (isDeferredSb && stagedTgRetry) {
            nextCfg.seedboxDeferred = true;
            nextCfg.seedboxDeferredMaxParallel = 1;
            nextCfg.seedboxPublicAutoUpload = stagedTgRetry.publicAutoUpload;
            nextCfg.seedboxInitialUpLimitBytes = stagedTgRetry.initialUpLimitBytes;
          } else {
            nextCfg.seedboxDeferred = false;
          }
          const initStatus = isDeferredSb ? "downloading" : "queued";
          const initPct = stagedTgRetry ? isDeferredSb ? Number((12 + sbPctInit * 9).toFixed(1)) : 21 : 0;
          const initStage = stagedTgRetry ? isDeferredSb ? `${sbLbl}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : "Connecting to peers..."}` : `${sbLbl}: Ready (100%) \xB7 waiting for GitHub runner...` : "Waiting for GitHub runner...";
          const newId = randomId("j");
          const ts = nowIso();
          const delivery = nextCfg.delivery || (orig.destination === "telegram" || orig.destination === "both" ? orig.destination : "bunkr");
          const tgRetryRecs = delivery === "telegram" || delivery === "both" ? Array.isArray(nextCfg.telegramRecipients) && nextCfg.telegramRecipients.length > 0 ? nextCfg.telegramRecipients : nextCfg.tgMeta?.chatId ? [String(nextCfg.tgMeta.chatId)] : void 0 : void 0;
          if (tgRetryRecs) nextCfg.telegramRecipients = tgRetryRecs;
          await e.DB.prepare(
            `INSERT INTO jobs (id, title, source_url, source_url_hash, source_type, status, stage_label,
             progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
             selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            newId,
            String(orig.title),
            String(orig.source_url),
            String(orig.source_url_hash),
            String(orig.source_type),
            initStatus,
            initStage,
            initPct,
            String(orig.preset_id),
            String(orig.preset_name),
            JSON.stringify(nextCfg),
            orig.album_id ?? null,
            orig.album_name ?? null,
            orig.album_url ?? null,
            orig.selected_files ?? null,
            orig.inspection_id ?? null,
            orig.input_size_bytes ?? null,
            delivery,
            origVis,
            ts,
            ts
          ).run();
          const enc = await encryptPayloadAesGcm(
            {
              job_id: newId,
              title: String(orig.title),
              source_url: String(orig.source_url),
              source_type: String(orig.source_type),
              config: nextCfg,
              file_names: nextCfg.fileNames || null,
              cookies: null,
              selected_files: orig.selected_files ?? null,
              inspection_id: orig.inspection_id ?? null,
              known_size_bytes: orig.input_size_bytes ?? null,
              album_id: orig.album_id ?? null,
              album_name: orig.album_name ?? null,
              album_url: orig.album_url ?? null,
              delivery,
              tg_meta: nextCfg.tgMeta || null,
              ...tgRetryRecs ? { telegram_recipients: tgRetryRecs } : {},
              bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
              ...includeSeedbox && runnerSeedbox ? { seedbox: runnerSeedbox } : {}
            },
            e.PAYLOAD_SECRET
          );
          await e.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(newId, "job", enc, ts).run();
          if (!isDeferredSb) {
            const dispatched = await dispatchCompressWorkflow(e, [newId], 1);
            await saveDispatchedRunInfo(e, [newId], dispatched);
            await logActivity(e, {
              level: "ok",
              category: "telegram",
              action: "job.retry",
              message: `Retried "${String(orig.title).slice(0, 80)}" via Telegram${includeSeedbox ? " (Seedbox)" : ""}`,
              entityId: newId,
              visibility: origVis,
              details: { runId: dispatched.runId, engine: nextCfg.torrentEngine || null }
            });
          } else {
            await logActivity(e, {
              level: "info",
              category: "seedbox",
              action: "seedbox.deferred",
              message: `Retried "${String(orig.title).slice(0, 80)}" on ${sbLbl} \u2014 GitHub runner will auto-start at 100%`,
              entityId: newId,
              visibility: origVis
            });
          }
          if ((orig.status === "failed" || orig.status === "cancelled") && !orig.release_tag) {
            await e.DB.batch([
              e.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(origId),
              e.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(origId),
              e.DB.prepare("DELETE FROM jobs WHERE id = ?").bind(origId)
            ]);
          }
          return { ok: true, newJobId: newId, title: String(orig.title) };
        },
        reassignJobAlbum: reassignSingleJobAlbum
      });
    }
    if (path === "/api/auth/status" && request.method === "GET") {
      const [versions, ownerHash] = await Promise.all([getRoleSessionVersions(env), getOwnerPasswordHash(env)]);
      const token = getCookie(request, SESSION_COOKIE_NAME);
      const check = await verifySessionToken(token, versions, env.SESSION_SECRET);
      let refreshCookie = null;
      if (check.valid && check.needsRefresh) {
        const fresh = await createSessionToken(versions[check.role], env.SESSION_SECRET, check.role);
        refreshCookie = buildSessionCookieHeader(fresh, request.url);
      }
      return withCookie(
        json({
          authenticated: check.valid,
          appName: env.APP_NAME || "Squash",
          role: check.valid ? check.role : void 0,
          ownerPasswordConfigured: Boolean(ownerHash)
        }),
        refreshCookie
      );
    }
    if (path === "/api/auth/login" && request.method === "POST") {
      let password = "";
      const ct = (request.headers.get("Content-Type") || "").toLowerCase();
      if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
        const fd = await request.formData();
        password = String(fd.get("password") || "");
      } else {
        const body = await readJsonBody(request);
        password = String(body.password || "");
      }
      let matchedRole = null;
      if (password.length > 0) {
        const ownerHash = await getOwnerPasswordHash(env);
        if (ownerHash && await verifyPassword(password, ownerHash)) {
          matchedRole = "owner";
        } else if (env.APP_PASSWORD_HASH && await verifyPassword(password, env.APP_PASSWORD_HASH)) {
          matchedRole = "shared";
        }
      }
      if (!matchedRole) {
        await logActivity(env, {
          level: "warn",
          category: "auth",
          action: "auth.login_failed",
          message: "Failed login attempt (incorrect password)"
        });
        await new Promise((r) => setTimeout(r, 450));
        return errorJson("Incorrect password", 401);
      }
      const sv = await getRoleSessionVersion(env, matchedRole);
      const token = await createSessionToken(sv, env.SESSION_SECRET, matchedRole);
      const cookie = buildSessionCookieHeader(token, request.url);
      await logActivity(env, {
        level: "ok",
        category: "auth",
        action: "auth.login",
        message: matchedRole === "owner" ? "Signed in as Owner" : "Signed in to Squash dashboard",
        visibility: matchedRole === "owner" ? "private" : "shared"
      });
      const accept = request.headers.get("Accept") || "";
      if (ct.includes("application/x-www-form-urlencoded") && accept.includes("text/html")) {
        return new Response(null, {
          status: 303,
          headers: { Location: "/", "Set-Cookie": cookie }
        });
      }
      return withCookie(json({ ok: true, authenticated: true, role: matchedRole }), cookie);
    }
    if (path === "/api/auth/logout" && request.method === "POST") {
      const versions = await getRoleSessionVersions(env);
      const curTok = getCookie(request, SESSION_COOKIE_NAME);
      const curCheck = await verifySessionToken(curTok, versions, env.SESSION_SECRET);
      await logActivity(env, {
        level: "info",
        category: "auth",
        action: "auth.logout",
        message: "Signed out of session",
        visibility: curCheck.valid && curCheck.role === "owner" ? "private" : "shared"
      });
      return withCookie(json({ ok: true }), buildClearCookieHeader(request.url));
    }
    const roleVersions = await getRoleSessionVersions(env);
    const cookieToken = getCookie(request, SESSION_COOKIE_NAME);
    const verified = await verifySessionToken(cookieToken, roleVersions, env.SESSION_SECRET);
    if (!verified.valid) {
      return errorJson("Authentication required", 401);
    }
    const role = verified.role;
    const isOwner = role === "owner";
    let slidingCookie = null;
    if (verified.needsRefresh) {
      const fresh = await createSessionToken(roleVersions[role], env.SESSION_SECRET, role);
      slidingCookie = buildSessionCookieHeader(fresh, request.url);
    }
    if (path === "/api/auth/logout-all" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const requestedTarget = isOwner ? body.targetRole || "self" : "self";
      if (isOwner && requestedTarget === "shared") {
        await bumpRoleSessionVersion(env, "shared");
        await logActivity(env, {
          level: "info",
          category: "auth",
          action: "auth.logout_shared",
          message: "Signed out all Shared access devices",
          visibility: "private"
        });
        return withCookie(json({ ok: true, loggedOut: false, revokedRole: "shared" }), slidingCookie);
      }
      const newVersion = await bumpRoleSessionVersion(env, role);
      if (isOwner && requestedTarget === "all") {
        await bumpRoleSessionVersion(env, "shared");
      }
      await logActivity(env, {
        level: "info",
        category: "auth",
        action: "auth.logout_all",
        message: body.includeCurrent ? "Revoked all active sessions including current device" : requestedTarget === "all" ? "Revoked all other Owner and Shared sessions" : "Revoked all other device sessions",
        visibility: isOwner ? "private" : "shared"
      });
      if (body.includeCurrent) {
        return withCookie(json({ ok: true, loggedOut: true }), buildClearCookieHeader(request.url));
      }
      const fresh = await createSessionToken(newVersion, env.SESSION_SECRET, role);
      return withCookie(json({ ok: true, loggedOut: false }), buildSessionCookieHeader(fresh, request.url));
    }
    if (path === "/api/auth/owner-password" && request.method === "POST") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const body = await readJsonBody(request);
      const curPw = String(body.currentPassword || "");
      const newPw = String(body.newPassword || "");
      if (newPw.length < 6 || newPw.length > 128) {
        return errorJson("New Owner password must be 6\u2013128 characters.", 400);
      }
      const curHash = await getOwnerPasswordHash(env);
      if (!curHash || !await verifyPassword(curPw, curHash)) {
        await new Promise((r) => setTimeout(r, 400));
        return errorJson("Current Owner password is incorrect.", 401);
      }
      if (env.APP_PASSWORD_HASH && await verifyPassword(newPw, env.APP_PASSWORD_HASH)) {
        return errorJson("Owner password must be different from the Shared password.", 400);
      }
      const nextHash = await hashPassword(newPw);
      await saveSettingKey(env, "owner_password_hash", nextHash);
      const nextVer = await bumpRoleSessionVersion(env, "owner");
      const fresh = await createSessionToken(nextVer, env.SESSION_SECRET, "owner");
      await logActivity(env, {
        level: "ok",
        category: "auth",
        action: "auth.owner_password_changed",
        message: "Updated Owner password and refreshed Owner sessions",
        visibility: "private"
      });
      return withCookie(json({ ok: true }), buildSessionCookieHeader(fresh, request.url));
    }
    if (path === "/api/bootstrap" && request.method === "GET") {
      const appSettings = await getAppSettings(env);
      const [
        composerState,
        sharedComposerState,
        ownerSettings,
        privateAlbumIds,
        customPresets,
        rawAlbums,
        bunkrHealth,
        repoInfo,
        seedboxHealth,
        stats,
        tgRecipientInfo
      ] = await Promise.all([
        getComposerState(env, role),
        isOwner ? getComposerState(env, "shared") : Promise.resolve(void 0),
        isOwner ? getOwnerSettings(env) : Promise.resolve(void 0),
        getPrivateBunkrAlbumIds(env),
        listCustomPresets(env),
        bunkrListAlbums(env).catch(() => []),
        bunkrCheck(env),
        getRepoInfo(env),
        getSeedboxHealth(env, { timeoutMs: 5500, settings: appSettings }),
        getDashboardStats(env, appSettings.monthlyMinuteBudget, isOwner ? "all" : "shared"),
        listTelegramRecipients(env).catch(() => ({ configured: false, ownerId: null, recipients: [] }))
      ]);
      const albums = isOwner ? rawAlbums.map((a) => ({ ...a, isPrivate: privateAlbumIds.has(String(a.id)) })) : rawAlbums.filter((a) => !privateAlbumIds.has(String(a.id)));
      return withCookie(
        json({
          ok: true,
          appName: env.APP_NAME || "Squash",
          role,
          appSettings: isOwner ? appSettings : redactSettingsForShared(appSettings),
          composerState,
          ...isOwner ? { ownerSettings, sharedComposerState, privateAlbumIds: Array.from(privateAlbumIds) } : {},
          customPresets,
          albums,
          stats,
          bunkrHealth,
          repoInfo,
          seedboxHealth,
          telegramConfigured: tgRecipientInfo.configured,
          telegramRecipients: tgRecipientInfo.recipients
        }),
        slidingCookie
      );
    }
    if (path === "/api/settings" && request.method === "GET") {
      const s = await getAppSettings(env);
      return withCookie(
        json({
          ok: true,
          settings: isOwner ? s : redactSettingsForShared(s),
          ...isOwner ? { ownerSettings: await getOwnerSettings(env) } : {}
        }),
        slidingCookie
      );
    }
    if (path === "/api/settings" && request.method === "PUT") {
      const incoming = await readJsonBody(request);
      const current = await getAppSettings(env);
      const pubClean = incoming.seedboxDefaultPublicCleanup === "keep_seeding" || incoming.seedboxDefaultPublicCleanup === "delete_after" ? incoming.seedboxDefaultPublicCleanup : current.seedboxDefaultPublicCleanup;
      const privClean = incoming.seedboxDefaultPrivateCleanup === "keep_seeding" || incoming.seedboxDefaultPrivateCleanup === "delete_after" ? incoming.seedboxDefaultPrivateCleanup : current.seedboxDefaultPrivateCleanup;
      const merged = {
        ...DEFAULT_APP_SETTINGS,
        ...current,
        ...incoming,
        // Never allow Shared sessions to overwrite Owner's bot/webhook secrets
        ...!isOwner ? {
          discordWebhookUrl: current.discordWebhookUrl,
          telegramBotToken: current.telegramBotToken,
          telegramChatId: current.telegramChatId
        } : {},
        monthlyMinuteBudget: Math.max(100, Math.min(1e5, Number(incoming.monthlyMinuteBudget ?? current.monthlyMinuteBudget) || 2e3)),
        bunkrChunkMb: Math.max(10, Math.min(90, Number(incoming.bunkrChunkMb ?? current.bunkrChunkMb) || 50)),
        seedboxEnabled: typeof incoming.seedboxEnabled === "boolean" ? incoming.seedboxEnabled : current.seedboxEnabled,
        seedboxQuotaGb: Math.max(50, Math.min(1e5, Number(incoming.seedboxQuotaGb ?? current.seedboxQuotaGb) || 500)),
        seedboxCycleResetDay: Math.max(1, Math.min(28, Math.round(Number(incoming.seedboxCycleResetDay ?? current.seedboxCycleResetDay) || 7))),
        seedboxDefaultPublicCleanup: pubClean,
        seedboxDefaultPrivateCleanup: privClean,
        seedboxPrivateMaxRatio: Math.max(0, Math.min(50, Number(incoming.seedboxPrivateMaxRatio ?? current.seedboxPrivateMaxRatio) || 0)),
        seedboxPublicUploadLimitKbps: (() => {
          const v = Number(incoming.seedboxPublicUploadLimitKbps ?? current.seedboxPublicUploadLimitKbps);
          if (!Number.isFinite(v)) return -1;
          if (v < 0) return -1;
          if (v === 0) return 0;
          return Math.max(10, Math.min(2e3, Math.round(v)));
        })(),
        seedboxPublicSequential: typeof incoming.seedboxPublicSequential === "boolean" ? incoming.seedboxPublicSequential : current.seedboxPublicSequential !== false
      };
      await saveSettingKey(env, "app_settings", merged);
      await logActivity(env, {
        level: "info",
        category: "system",
        action: "settings.updated",
        message: "Updated global settings",
        details: { seedboxEnabled: merged.seedboxEnabled, seedboxPublicUploadLimitKbps: merged.seedboxPublicUploadLimitKbps }
      });
      return withCookie(json({ ok: true, settings: isOwner ? merged : redactSettingsForShared(merged) }), slidingCookie);
    }
    if (path === "/api/settings/owner" && request.method === "PUT") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const incoming = await readJsonBody(request);
      const current = await getOwnerSettings(env);
      const merged = {
        ...DEFAULT_OWNER_SETTINGS,
        ...current,
        ...incoming,
        defaultDispatchVisibility: incoming.defaultDispatchVisibility === "shared" ? "shared" : incoming.defaultDispatchVisibility === "private" ? "private" : current.defaultDispatchVisibility
      };
      await saveSettingKey(env, "owner_settings", merged);
      return withCookie(json({ ok: true, ownerSettings: merged }), slidingCookie);
    }
    if (path === "/api/composer-state" && request.method === "GET") {
      return withCookie(json({ ok: true, state: await getComposerState(env, role) }), slidingCookie);
    }
    if (path === "/api/composer-state" && request.method === "PUT") {
      const incoming = await readJsonBody(request);
      const current = await getComposerState(env, role);
      const merged = {
        ...DEFAULT_COMPOSER_STATE,
        ...current,
        ...incoming,
        maxParallel: Math.max(
          1,
          Math.min(MAX_PARALLEL_RUNNERS, Number(incoming.maxParallel ?? current.maxParallel) || MAX_PARALLEL_RUNNERS)
        ),
        config: {
          ...BASE_ENCODER_CONFIG,
          ...current.config,
          ...incoming.config || {}
        }
      };
      await saveSettingKey(env, composerStateKeyForRole(role), merged);
      return withCookie(json({ ok: true, state: merged }), slidingCookie);
    }
    if (path === "/api/composer-state/shared" && request.method === "GET") {
      if (!isOwner) return errorJson("Owner access required", 403);
      return withCookie(json({ ok: true, state: await getComposerState(env, "shared") }), slidingCookie);
    }
    if (path === "/api/composer-state/shared" && request.method === "PUT") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const incoming = await readJsonBody(request);
      const current = await getComposerState(env, "shared");
      const merged = {
        ...DEFAULT_COMPOSER_STATE,
        ...current,
        ...incoming,
        maxParallel: Math.max(
          1,
          Math.min(MAX_PARALLEL_RUNNERS, Number(incoming.maxParallel ?? current.maxParallel) || MAX_PARALLEL_RUNNERS)
        ),
        config: {
          ...BASE_ENCODER_CONFIG,
          ...current.config,
          ...incoming.config || {}
        }
      };
      await saveSettingKey(env, "composer_state", merged);
      return withCookie(json({ ok: true, state: merged }), slidingCookie);
    }
    if (path === "/api/presets" && request.method === "GET") {
      return withCookie(json({ ok: true, presets: await listCustomPresets(env) }), slidingCookie);
    }
    if (path === "/api/presets" && request.method === "POST") {
      const body = await readJsonBody(request);
      const name = String(body.name || "").trim().slice(0, 60);
      if (!name) return errorJson("Preset name is required");
      const id = randomId("preset");
      const ts = nowIso();
      const cfg = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      await env.DB.prepare(
        "INSERT INTO presets (id, name, description, badge, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).bind(id, name, String(body.description || "").slice(0, 200), String(body.badge || "Custom").slice(0, 24), JSON.stringify(cfg), ts, ts).run();
      return withCookie(
        json({ ok: true, preset: { id, name, description: body.description || "", badge: body.badge || "Custom", estLabel: "Custom", builtIn: false, config: cfg } }),
        slidingCookie
      );
    }
    const mPreset = path.match(/^\/api\/presets\/([A-Za-z0-9_-]+)$/);
    if (mPreset && request.method === "PUT") {
      const body = await readJsonBody(request);
      const cfg = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      await env.DB.prepare(
        "UPDATE presets SET name = COALESCE(?, name), description = COALESCE(?, description), badge = COALESCE(?, badge), config_json = ?, updated_at = ? WHERE id = ?"
      ).bind(body.name?.trim().slice(0, 60) || null, body.description?.slice(0, 200) ?? null, body.badge?.slice(0, 24) ?? null, JSON.stringify(cfg), nowIso(), mPreset[1]).run();
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (mPreset && request.method === "DELETE") {
      await env.DB.prepare("DELETE FROM presets WHERE id = ?").bind(mPreset[1]).run();
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/preflight" && request.method === "POST") {
      const body = await readJsonBody(request);
      const urls = (body.urls || []).map((u) => String(u).trim()).filter(Boolean).slice(0, 25);
      if (!urls.length) return errorJson("Provide at least one URL");
      const appSettings = await getAppSettings(env);
      const checkSeedbox = Boolean(getSeedboxConfig(env) && appSettings.seedboxEnabled !== false);
      const hasGofile = urls.some(isGofileUrl);
      const gofileTokens = hasGofile ? await listGofileTokenPool(env) : [];
      const [bunkrHealth, rawItems] = await Promise.all([
        body.skipHealthCheck ? Promise.resolve(null) : bunkrCheck(env),
        mapWithConcurrency(
          urls,
          5,
          (u) => runPreflightForUrl(env, u, {
            referer: body.referer,
            userAgent: body.userAgent,
            cookie: body.cookie,
            sourceOverride: body.sourceOverride,
            allowPrivate: isOwner,
            ...hasGofile ? { gofileTokens } : {}
          })
        )
      ]);
      const items = checkSeedbox ? await mapWithConcurrency(rawItems, 5, async (it) => {
        if (it.sourceType !== "torrent" && it.sourceType !== "magnet") return it;
        const h = it.infoHash || (it.sourceType === "magnet" ? extractMagnetInfoHashHex(it.normalizedUrl) : null);
        if (!h) return it;
        const match = await findSeedboxTorrentByHash(env, h, 1800);
        if (!match) return { ...it, infoHash: h };
        const nextFiles = it.files?.length ? await annotateFilesWithSeedboxProgress(env, h, it.files, 1800) : it.files;
        return { ...it, infoHash: h, seedboxMatch: match, ...nextFiles ? { files: nextFiles } : {} };
      }) : rawItems;
      return withCookie(json({ ok: true, bunkrHealth, items }), slidingCookie);
    }
    if (path === "/api/inspect/torrent-upload" && request.method === "POST") {
      const ct = (request.headers.get("Content-Type") || "").toLowerCase();
      let bytes;
      let fileName = "uploaded.torrent";
      if (ct.includes("multipart/form-data")) {
        const fd = await request.formData();
        const f = fd.get("file");
        if (!f || typeof f !== "object" || !("arrayBuffer" in f)) return errorJson("Missing .torrent file");
        const fileObj = f;
        fileName = fileObj.name || fileName;
        bytes = new Uint8Array(await fileObj.arrayBuffer());
      } else {
        const body = await readJsonBody(request);
        if (!body.dataB64) return errorJson("Missing torrent base64 data");
        fileName = body.name || fileName;
        bytes = fromBase64(body.dataB64);
      }
      if (bytes.byteLength > 4e6) return errorJson(".torrent file must be under 4 MB");
      const parsed = parseTorrentBytes(bytes);
      const infoHash = await computeTorrentInfoHash(parsed);
      const appSettings = await getAppSettings(env);
      const checkSeedbox = Boolean(getSeedboxConfig(env) && appSettings.seedboxEnabled !== false);
      const [{ files: annotatedFilesRaw, alreadyDoneCount }, seedboxMatch] = await Promise.all([
        annotateTorrentFilesWithHistory(env, infoHash, parsed.files, isOwner),
        checkSeedbox ? findSeedboxTorrentByHash(env, infoHash, 1800) : Promise.resolve(null)
      ]);
      const annotatedFiles = seedboxMatch ? await annotateFilesWithSeedboxProgress(env, infoHash, annotatedFilesRaw, 2e3) : annotatedFilesRaw;
      const id = randomId("insp");
      const safeTorrentUri = `torrent://${id}/${encodeURIComponent(fileName)}`;
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
         VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`
      ).bind(id, safeTorrentUri, parsed.name, JSON.stringify(parsed.files), toBase64(bytes), parsed.totalSizeBytes, ts, ts).run();
      return withCookie(
        json({
          ok: true,
          inspection: {
            id,
            source_url: safeTorrentUri,
            source_type: "torrent",
            title: parsed.name,
            status: "ready",
            total_size_bytes: parsed.totalSizeBytes,
            info_hash: infoHash,
            already_done_count: alreadyDoneCount,
            is_private: parsed.isRatioTracked,
            tracker_tier: parsed.trackerTier,
            tracker_label: parsed.trackerLabel,
            tracker_count: parsed.trackerCount,
            is_v2_only: parsed.isV2Only,
            seedbox_match: seedboxMatch,
            files: annotatedFiles
          }
        }),
        slidingCookie
      );
    }
    if (path === "/api/inspect/remote" && request.method === "POST") {
      const body = await readJsonBody(request);
      const targetUrl = String(body.url || "").trim();
      if (!targetUrl) return errorJson("URL is required");
      const stype = classifySourceUrl(targetUrl, body.sourceType || "auto");
      const id = randomId("insp");
      const ts = nowIso();
      if (stype === "magnet" && targetUrl.toLowerCase().startsWith("magnet:")) {
        const sbRes = await inspectMagnetViaSeedbox(env, targetUrl, 14e3);
        if (sbRes.status === "ready" && sbRes.files?.length) {
          const histRes = await annotateTorrentFilesWithHistory(env, sbRes.infoHash || null, sbRes.files, isOwner);
          const seedboxMatch = sbRes.alreadyOnSeedbox && sbRes.infoHash ? await findSeedboxTorrentByHash(env, sbRes.infoHash, 1800) : null;
          await env.DB.prepare(
            `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
             VALUES (?, ?, 'magnet', ?, 'ready', ?, ?, ?, ?, ?)`
          ).bind(
            id,
            targetUrl,
            sbRes.title || filenameFromUrl(targetUrl),
            JSON.stringify(sbRes.files),
            sbRes.torrentB64 ?? null,
            sbRes.totalSizeBytes ?? null,
            ts,
            ts
          ).run();
          return withCookie(
            json({
              ok: true,
              id,
              status: "ready",
              via: "seedbox",
              inspection: {
                id,
                source_url: targetUrl,
                source_type: "magnet",
                title: sbRes.title || filenameFromUrl(targetUrl),
                status: "ready",
                total_size_bytes: sbRes.totalSizeBytes ?? null,
                info_hash: sbRes.infoHash || null,
                already_done_count: histRes.alreadyDoneCount,
                is_private: Boolean(sbRes.isPrivate),
                tracker_tier: sbRes.trackerTier || (sbRes.isPrivate ? "private" : "public"),
                tracker_label: sbRes.trackerLabel ?? null,
                seedbox_match: seedboxMatch,
                files: histRes.files,
                created_at: ts
              }
            }),
            slidingCookie
          );
        }
        if (sbRes.status === "pending") {
          await env.DB.prepare(
            `INSERT INTO inspections (id, source_url, source_type, title, status, created_at, updated_at)
             VALUES (?, ?, 'magnet', ?, 'running', ?, ?)`
          ).bind(id, targetUrl, filenameFromUrl(targetUrl), ts, ts).run();
          const encFallback = await encryptPayloadAesGcm(
            {
              source_url: targetUrl,
              source_type: "magnet",
              config: { referer: body.referer || "", userAgent: body.userAgent || "", sourceOverride: body.sourceType || "auto" },
              cookies: body.cookies || null
            },
            env.PAYLOAD_SECRET
          );
          await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(id, "inspect", encFallback, ts).run();
          return withCookie(json({ ok: true, id, status: "running", via: "seedbox" }), slidingCookie);
        }
      }
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'queued', ?, ?)`
      ).bind(id, targetUrl, stype, filenameFromUrl(targetUrl), ts, ts).run();
      const enc = await encryptPayloadAesGcm(
        {
          source_url: targetUrl,
          source_type: stype,
          config: { referer: body.referer || "", userAgent: body.userAgent || "", sourceOverride: body.sourceType || "auto" },
          cookies: body.cookies || null
        },
        env.PAYLOAD_SECRET
      );
      await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(id, "inspect", enc, ts).run();
      try {
        await dispatchInspectWorkflow(env, id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to dispatch inspect workflow";
        await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?").bind(msg, nowIso(), id).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(id).run();
        return errorJson(msg, 502);
      }
      return withCookie(json({ ok: true, id, status: "queued", via: "runner" }), slidingCookie);
    }
    const mInsp = path.match(/^\/api\/inspect\/([A-Za-z0-9_-]+)$/);
    if (mInsp && request.method === "GET") {
      const row = await env.DB.prepare(
        "SELECT id, source_url, source_type, title, status, gh_run_id, files_json, total_size_bytes, error_message, created_at, updated_at FROM inspections WHERE id = ?"
      ).bind(mInsp[1]).first();
      if (!row) return errorJson("Inspection not found", 404);
      if (row.status === "queued" || row.status === "running") {
        const ageMs = Date.now() - new Date(String(row.created_at)).getTime();
        if (row.source_type === "magnet" && row.status === "running" && !row.gh_run_id) {
          const timedOutOnSeedbox = ageMs > 55e3;
          const pollRes = await pollSeedboxMagnetInspection(env, String(row.source_url || ""), timedOutOnSeedbox);
          if (pollRes.status === "ready" && pollRes.files?.length) {
            const tsNow = nowIso();
            await env.DB.prepare(
              `UPDATE inspections SET status = 'ready', title = ?, files_json = ?, torrent_b64 = ?, total_size_bytes = ?, updated_at = ? WHERE id = ?`
            ).bind(
              pollRes.title || String(row.title || "Torrent"),
              JSON.stringify(pollRes.files),
              pollRes.torrentB64 ?? null,
              pollRes.totalSizeBytes ?? null,
              tsNow,
              mInsp[1]
            ).run();
            await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(mInsp[1]).run();
            row.status = "ready";
            row.title = pollRes.title || row.title;
            row.files_json = JSON.stringify(pollRes.files);
            row.total_size_bytes = pollRes.totalSizeBytes ?? null;
          } else if (pollRes.status === "unavailable" || timedOutOnSeedbox) {
            try {
              await dispatchInspectWorkflow(env, mInsp[1]);
              await env.DB.prepare("UPDATE inspections SET status = 'queued', updated_at = ? WHERE id = ?").bind(nowIso(), mInsp[1]).run();
              row.status = "queued";
            } catch (err) {
              const msg = err instanceof Error ? err.message : "Magnet inspect failed";
              await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?").bind(msg, nowIso(), mInsp[1]).run();
              row.status = "failed";
              row.error_message = msg;
            }
          }
        }
        if ((row.status === "queued" || row.status === "running") && ageMs > 11 * 6e4) {
          await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = 'Inspection timed out after 11 minutes.', updated_at = ? WHERE id = ?").bind(nowIso(), mInsp[1]).run();
          row.status = "failed";
          row.error_message = "Inspection timed out after 11 minutes.";
        }
      }
      const rawFiles = safeJsonParse(row.files_json, []);
      const isTorInsp = row.source_type === "torrent" || row.source_type === "magnet";
      const inspHash = isTorInsp ? extractMagnetInfoHashHex(String(row.source_url || "")) || extractMagnetInfoHash(String(row.source_url || "")) : null;
      const appSettings = isTorInsp && row.status === "ready" ? await getAppSettings(env).catch(() => null) : null;
      const checkSb = Boolean(appSettings && appSettings.seedboxEnabled !== false && getSeedboxConfig(env));
      const [histRes, seedboxMatch] = await Promise.all([
        isTorInsp && row.status === "ready" && rawFiles.length > 0 ? annotateTorrentFilesWithHistory(env, inspHash, rawFiles, isOwner) : Promise.resolve({ files: rawFiles, alreadyDoneCount: 0 }),
        checkSb && inspHash ? findSeedboxTorrentByHash(env, inspHash, 1500) : Promise.resolve(null)
      ]);
      const finalFiles = seedboxMatch && inspHash && histRes.files.length > 0 ? await annotateFilesWithSeedboxProgress(env, inspHash, histRes.files, 1800) : histRes.files;
      return withCookie(
        json({
          ok: true,
          inspection: {
            id: row.id,
            source_url: row.source_url,
            source_type: row.source_type,
            title: row.title,
            status: row.status,
            total_size_bytes: row.total_size_bytes,
            info_hash: inspHash,
            already_done_count: histRes.alreadyDoneCount,
            is_private: seedboxMatch?.isPrivate,
            tracker_tier: seedboxMatch?.trackerTier,
            tracker_label: seedboxMatch?.trackerLabel ?? null,
            seedbox_match: seedboxMatch,
            error_message: row.error_message,
            files: finalFiles,
            created_at: row.created_at
          }
        }),
        slidingCookie
      );
    }
    if (path === "/api/jobs" && request.method === "GET") {
      const isFast = url.searchParams.get("fast") === "1";
      const recParam = url.searchParams.get("reconcile");
      if (!isFast) {
        const forceRec = recParam === "force";
        const bgTasks = [
          checkDeferredSeedboxJobs(env, { force: forceRec, source: "poll" }).catch(() => {
          }),
          checkDeferredRetryJobs(env, { force: forceRec, source: "poll" }).catch(() => {
          }),
          checkPendingBunkrTransfers(env, { force: forceRec, source: "poll" }).catch(() => {
          })
        ];
        if (recParam !== "0") {
          bgTasks.unshift(
            reconcileActiveJobs(env, { force: forceRec }).catch(() => {
            }),
            maybeAutoPurgeOldRuns(env).catch(() => {
            })
          );
        }
        const bgAll = Promise.allSettled(bgTasks);
        ctx.waitUntil(bgAll);
        await Promise.race([bgAll, new Promise((resolve) => setTimeout(resolve, 4500))]);
      }
      const statusFilter = (url.searchParams.get("status") || "all").toLowerCase();
      const rawScope = (url.searchParams.get("scope") || "all").toLowerCase();
      const effectiveScope = isOwner ? rawScope === "private" ? "private" : rawScope === "shared" ? "shared" : "all" : "shared";
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const defaultLimit = statusFilter === "active" ? 200 : 120;
      const limit = Math.max(1, Math.min(250, Number(url.searchParams.get("limit") || defaultLimit)));
      const where = [];
      const binds = [];
      if (effectiveScope === "private") {
        where.push("visibility = 'private'");
      } else if (effectiveScope === "shared") {
        where.push("COALESCE(visibility, 'shared') = 'shared'");
      }
      if (statusFilter === "active") {
        where.push("status NOT IN ('completed','failed','cancelled')");
      } else if (statusFilter === "completed" || statusFilter === "failed" || statusFilter === "cancelled") {
        where.push("status = ?");
        binds.push(statusFilter);
      }
      if (q) {
        const tokens = q.slice(0, 240).split(/\s+/).filter(Boolean).slice(0, 6);
        for (const tok of tokens) {
          where.push(
            "(INSTR(LOWER(title), ?) > 0 OR INSTR(LOWER(source_url), ?) > 0 OR INSTR(LOWER(COALESCE(album_name, '')), ?) > 0 OR INSTR(LOWER(id), ?) > 0)"
          );
          binds.push(tok, tok, tok, tok);
        }
      }
      const sql = `SELECT * FROM jobs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`;
      binds.push(limit);
      const { results: jobRows } = await env.DB.prepare(sql).bind(...binds).all();
      const ids = (jobRows || []).map((r) => String(r.id));
      const filesByJob = /* @__PURE__ */ new Map();
      const previewJobIds = /* @__PURE__ */ new Set();
      const previewMetaByJob = /* @__PURE__ */ new Map();
      const previewItemsByJob = /* @__PURE__ */ new Map();
      await ensurePreviewTable(env).catch(() => {
      });
      ctx.waitUntil(maybePurgeOldPreviews(env).catch(() => {
      }));
      const cutoffIso2 = previewCutoffIso();
      if (ids.length > 0) {
        for (let i = 0; i < ids.length; i += 40) {
          const slice = ids.slice(i, i + 40);
          const placeholders = slice.map(() => "?").join(",");
          const bRes = await env.DB.batch([
            env.DB.prepare(
              `SELECT * FROM job_files WHERE job_id IN (${placeholders}) ORDER BY part_index ASC, created_at ASC`
            ).bind(...slice),
            env.DB.prepare(
              `SELECT job_id, thumb_asset_id, full_asset_id, frames, width, height FROM job_previews
               WHERE job_id IN (${placeholders}) AND ((full_asset_id IS NOT NULL AND full_asset_id != '') OR created_at >= ?)`
            ).bind(...slice, cutoffIso2),
            env.DB.prepare(
              `SELECT job_id, file_index, file_name, thumb_asset_id, full_asset_id, frames, width, height FROM job_item_previews
               WHERE job_id IN (${placeholders}) AND ((full_asset_id IS NOT NULL AND full_asset_id != '') OR created_at >= ?)
               ORDER BY file_index ASC`
            ).bind(...slice, cutoffIso2)
          ]);
          const fRows = bRes[0]?.results || [];
          for (const fr of fRows) {
            const list = filesByJob.get(fr.job_id) || [];
            list.push(fr);
            filesByJob.set(fr.job_id, list);
          }
          const pRows = bRes[1]?.results || [];
          for (const pr of pRows) {
            if (!pr?.job_id) continue;
            const jid = String(pr.job_id);
            previewJobIds.add(jid);
            const [tUrl, fUrl] = await Promise.all([
              pr.thumb_asset_id ? signMediaAssetUrl(env, pr.thumb_asset_id) : Promise.resolve(null),
              pr.full_asset_id ? signMediaAssetUrl(env, pr.full_asset_id) : Promise.resolve(null)
            ]);
            previewMetaByJob.set(jid, {
              thumbUrl: tUrl,
              fullUrl: fUrl,
              frames: inferPreviewFrames(pr.frames, pr.width, pr.height)
            });
          }
          const piRows = bRes[2]?.results || [];
          for (const pir of piRows) {
            if (!pir?.job_id) continue;
            const [tUrl, fUrl] = await Promise.all([
              pir.thumb_asset_id ? signMediaAssetUrl(env, pir.thumb_asset_id) : Promise.resolve(null),
              pir.full_asset_id ? signMediaAssetUrl(env, pir.full_asset_id) : Promise.resolve(null)
            ]);
            const list = previewItemsByJob.get(pir.job_id) || [];
            list.push({
              fileIndex: Number(pir.file_index),
              fileName: pir.file_name ?? null,
              ...tUrl ? { thumbUrl: tUrl } : {},
              ...fUrl ? { fullUrl: fUrl } : {},
              frames: inferPreviewFrames(pir.frames, pir.width, pir.height)
            });
            previewItemsByJob.set(pir.job_id, list);
          }
        }
      }
      const jobs = (jobRows || []).map((r) => {
        const jid = String(r.id);
        return hydrateJobRow(
          r,
          filesByJob.get(jid) || [],
          previewJobIds.has(jid),
          previewItemsByJob.get(jid),
          previewMetaByJob.get(jid) || null
        );
      });
      const appSettings = await getAppSettings(env);
      if (!isFast && appSettings.seedboxEnabled !== false) {
        const queuedSbHashes = Array.from(
          new Set(
            jobs.filter((j) => j.status === "queued" && j.config?.torrentEngine === "seedbox" && j.config?.seedboxHash).map((j) => String(j.config.seedboxHash || "").trim().toLowerCase()).filter(Boolean)
          )
        );
        if (queuedSbHashes.length > 0) {
          const { label: sbLabel, byHash } = await getSeedboxTorrentsByHashes(env, queuedSbHashes, 3500);
          const liveNow = nowIso();
          for (const j of jobs) {
            if (j.status !== "queued" || j.config?.torrentEngine !== "seedbox" || !j.config?.seedboxHash) continue;
            const tor = byHash.get(String(j.config.seedboxHash).trim().toLowerCase());
            if (!tor) continue;
            const pct = Math.max(0, Math.min(100, tor.progress * 100));
            const mappedPct = Number((12 + pct / 100 * 9).toFixed(1));
            const spd = tor.dlspeed >= 1024 * 1024 ? `${(tor.dlspeed / (1024 * 1024)).toFixed(1)} MB/s` : tor.dlspeed >= 1024 ? `${Math.round(tor.dlspeed / 1024)} KB/s` : null;
            const eta = tor.eta > 0 && tor.eta < 86400 * 7 ? tor.eta : null;
            const st = String(tor.state || "");
            if (pct >= 99.99) {
              j.progress_pct = 21;
              j.stage_label = `${sbLabel}: Ready (100%) \xB7 waiting for GitHub runner...`;
              j.speed_text = null;
              j.eta_sec = null;
            } else if (st === "metaDL" || st === "checkingDL" || st === "allocating") {
              j.status = "downloading";
              j.progress_pct = mappedPct;
              j.stage_label = `${sbLabel}: ${st === "metaDL" ? "Fetching metadata" : "Checking files"} (${pct.toFixed(1)}%) \xB7 runner queued`;
              j.speed_text = spd;
              j.eta_sec = eta;
            } else if (tor.dlspeed > 0) {
              j.status = "downloading";
              j.progress_pct = mappedPct;
              j.stage_label = `${sbLabel}: Downloading ${pct.toFixed(1)}% (${tor.numSeeds}s/${tor.numLeechs}p) \xB7 runner queued`;
              j.speed_text = spd;
              j.eta_sec = eta;
            } else {
              j.status = "downloading";
              j.progress_pct = mappedPct;
              j.stage_label = `${sbLabel}: Stalled at ${pct.toFixed(1)}% (${tor.numSeeds} seeds, ${tor.numLeechs} peers) \xB7 runner queued`;
              j.speed_text = null;
              j.eta_sec = null;
            }
            j.updated_at = liveNow;
          }
        }
      }
      const [stats, scopeAgg] = await Promise.all([
        getDashboardStats(env, appSettings.monthlyMinuteBudget, effectiveScope),
        isOwner ? env.DB.prepare(
          `SELECT
                 COUNT(*) AS all_cnt,
                 SUM(CASE WHEN visibility = 'private' THEN 1 ELSE 0 END) AS priv_cnt,
                 SUM(CASE WHEN COALESCE(visibility, 'shared') = 'shared' THEN 1 ELSE 0 END) AS shared_cnt
               FROM jobs`
        ).first() : Promise.resolve(null)
      ]);
      return withCookie(
        json({
          ok: true,
          jobs,
          stats,
          ...isOwner && scopeAgg ? {
            scopeCounts: {
              all: Number(scopeAgg.all_cnt || 0),
              private: Number(scopeAgg.priv_cnt || 0),
              shared: Number(scopeAgg.shared_cnt || 0)
            }
          } : {}
        }),
        slidingCookie
      );
    }
    if (path === "/api/jobs" && request.method === "POST") {
      const body = await readJsonBody(request);
      const jobVisibility = isOwner ? body.visibility === "shared" ? "shared" : "private" : "shared";
      const items = (body.items || []).filter((it) => it && String(it.url || "").trim()).slice(0, 200);
      if (!items.length) return errorJson("Provide at least one source URL or torrent");
      const appSettings = await getAppSettings(env);
      const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
      const anyGofileInBatch = items.some(
        (it) => isGofileUrl(String(it.url || "")) || Array.isArray(it.sourceUrls) && it.sourceUrls.some((u) => isGofileUrl(String(u || "")))
      );
      const batchGofileTokens = anyGofileInBatch ? await listGofileTokenPool(env) : [];
      const config = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      const rawBatchArcPw = typeof body.archivePassword === "string" && body.archivePassword.trim() || typeof config.archivePassword === "string" && config.archivePassword.trim() || "";
      const batchArchivePassword = rawBatchArcPw ? rawBatchArcPw.slice(0, 128) : "";
      delete config.archivePassword;
      delete config.sourceUrls;
      delete config.sourceFileNames;
      const delivery = config.delivery === "telegram" || config.delivery === "both" ? config.delivery : "bunkr";
      let validatedTgRecipients;
      if (delivery === "telegram" || delivery === "both") {
        const rawRecs = Array.isArray(config.telegramRecipients) && config.telegramRecipients.length > 0 ? config.telegramRecipients : config.tgMeta?.chatId ? [String(config.tgMeta.chatId)] : [];
        const checked = await validateTelegramRecipients(env, rawRecs);
        if (!checked.configured) {
          return errorJson("Telegram bot is not configured yet. Set it up in Settings \u2192 Telegram first.", 400);
        }
        if (!checked.valid.length) {
          return errorJson("Select at least one allowed Telegram recipient for Telegram delivery.", 400);
        }
        validatedTgRecipients = checked.valid;
        config.telegramRecipients = checked.valid;
      } else {
        delete config.telegramRecipients;
      }
      const customPresets = await listCustomPresets(env);
      const presetId = body.presetId || "custom";
      const presetObj = BUILTIN_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      const presetName = body.presetName || presetObj?.name || "Custom";
      const stagedByGroup = /* @__PURE__ */ new Map();
      const fallbackWarnings = [];
      const sbGroupMap = /* @__PURE__ */ new Map();
      const itemGroupKey = /* @__PURE__ */ new Map();
      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx];
        const srcUrl = String(it.url).trim();
        const isSbUri = srcUrl.toLowerCase().startsWith("seedbox://");
        const stype = it.sourceType && it.sourceType !== "auto" ? it.sourceType : classifySourceUrl(srcUrl, config.sourceOverride || "auto");
        if (stype !== "torrent" && stype !== "magnet" && !isSbUri) continue;
        const wantsSeedbox = isSbUri || it.torrentEngine === "seedbox";
        if (!wantsSeedbox) continue;
        if (!runnerSeedbox) {
          if (isSbUri) return errorJson("Seedbox is not configured or disabled.", 503);
          continue;
        }
        const rawHash = (it.seedboxHash || it.torrentInfoHash || extractMagnetInfoHashHex(srcUrl) || "").trim().toLowerCase();
        const gKey = rawHash || it.inspectionId || srcUrl;
        itemGroupKey.set(idx, gKey);
        let grp = sbGroupMap.get(gKey);
        if (!grp) {
          const defClean = it.torrentIsPrivate ? appSettings.seedboxDefaultPrivateCleanup : appSettings.seedboxDefaultPublicCleanup;
          const cleanRatio = typeof it.seedboxRatioLimit === "number" && Number.isFinite(it.seedboxRatioLimit) ? it.seedboxRatioLimit : null;
          grp = {
            sourceUrl: srcUrl,
            infoHash: rawHash || null,
            inspectionId: it.inspectionId || null,
            wantsAll: false,
            ids: /* @__PURE__ */ new Set(),
            relPaths: /* @__PURE__ */ new Set(),
            totalBytes: 0,
            isPrivateHint: Boolean(it.torrentIsPrivate),
            trackerTierHint: it.torrentTrackerTier,
            ratioLimit: cleanRatio,
            cleanup: it.seedboxCleanup === "delete_after" || it.seedboxCleanup === "keep_seeding" ? it.seedboxCleanup : defClean,
            isSeedboxOnly: isSbUri,
            leaderIdx: idx
          };
          sbGroupMap.set(gKey, grp);
        }
        if (!it.selectedFiles || it.selectedFiles === "all") {
          grp.wantsAll = true;
        } else {
          const parsedIds = expandSelectedIndexSet(it.selectedFiles);
          if (parsedIds) {
            for (const idStr of parsedIds) {
              const n = Number(idStr);
              if (n > 0) grp.ids.add(n);
            }
          }
        }
        if (Array.isArray(it.seedboxSelectedPaths)) {
          for (const rp of it.seedboxSelectedPaths) {
            const norm = normalizeRelPath(rp);
            if (norm) grp.relPaths.add(norm);
          }
        }
        if (typeof it.knownSizeBytes === "number" && it.knownSizeBytes > 0) {
          grp.totalBytes += it.knownSizeBytes;
        }
      }
      for (const [gKey, grp] of sbGroupMap.entries()) {
        try {
          let torrentB64 = null;
          if (grp.inspectionId) {
            const iRow = await env.DB.prepare("SELECT torrent_b64 FROM inspections WHERE id = ?").bind(grp.inspectionId).first();
            torrentB64 = iRow?.torrent_b64 ?? null;
          }
          const staged = await stageTorrentOnSeedbox(env, {
            sourceUrl: grp.sourceUrl,
            infoHash: grp.infoHash,
            torrentB64,
            wantedIds1Based: grp.wantsAll ? null : grp.ids.size > 0 ? grp.ids : null,
            wantedRelPaths: grp.wantsAll ? null : grp.relPaths.size > 0 ? grp.relPaths : null,
            selectedBytes: grp.totalBytes > 0 ? grp.totalBytes : null,
            isPrivateHint: grp.isPrivateHint,
            trackerTierHint: grp.trackerTierHint,
            ratioLimit: grp.ratioLimit,
            isMultiFileHint: grp.ids.size > 1 || grp.relPaths.size > 1,
            cleanup: grp.cleanup,
            settings: appSettings
          });
          stagedByGroup.set(gKey, staged);
          await logActivity(env, {
            level: "ok",
            category: "seedbox",
            action: "seedbox.stage_ok",
            message: staged.alreadyPresent ? `Matched existing torrent on Seedbox (${staged.hash.slice(0, 10)})` : `Staged torrent on Seedbox (${staged.hash.slice(0, 10)} \xB7 ${staged.trackerTier})`,
            entityId: staged.hash,
            visibility: jobVisibility,
            details: { alreadyPresent: staged.alreadyPresent, trackerTier: staged.trackerTier, owned: staged.seedboxOwned }
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Seedbox staging failed";
          await logActivity(env, {
            level: "err",
            category: "seedbox",
            action: "seedbox.stage_failed",
            message: `Seedbox staging failed (${msg}) \u2014 dispatch aborted to avoid silent GitHub WARP fallback`,
            entityId: grp.infoHash || null,
            visibility: jobVisibility
          });
          return errorJson(
            `Seedbox staging failed (${msg}). Nothing was started on GitHub Runner \u2014 retry in a moment or switch Download to Runner.`,
            502
          );
        }
      }
      let albumId = null;
      let albumName = null;
      let albumUrl = null;
      let createdAlbum = null;
      const needsBunkrAlbum = delivery !== "telegram";
      const mode = body.albumMode || "none";
      if (needsBunkrAlbum && mode === "existing" && body.albumId) {
        const reqAlbId = String(body.albumId);
        if (!isOwner) {
          const privSet = await getPrivateBunkrAlbumIds(env);
          if (privSet.has(reqAlbId)) {
            return errorJson("Selected Bunkr album is not available.", 403);
          }
        }
        albumId = reqAlbId;
        albumName = body.albumName || null;
        albumUrl = body.albumUrl || null;
      } else if (needsBunkrAlbum && (mode === "create_new" || mode === "auto_per_batch")) {
        const autoTitle = mode === "create_new" && body.newAlbumName?.trim() ? body.newAlbumName.trim() : `Batch \xB7 ${items[0].title || filenameFromUrl(items[0].url)}`.slice(0, 80);
        try {
          const created = await bunkrCreateAlbum(env, autoTitle, "Created by Squash Video Compressor", Boolean(body.newAlbumPublic));
          createdAlbum = created;
          albumId = String(created.id);
          albumName = created.name;
          albumUrl = created.url;
          if (jobVisibility === "private") {
            await addPrivateBunkrAlbumId(env, albumId).catch(() => {
            });
            createdAlbum = { ...created, isPrivate: true };
          }
        } catch (err) {
          if (!config.fallbackToRelease) {
            return errorJson(`Could not create Bunkr album: ${err instanceof Error ? err.message : "error"}`, 502);
          }
        }
      }
      const batchId = items.length > 1 ? randomId("batch") : null;
      const maxParallel = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Number(body.maxParallel || MAX_PARALLEL_RUNNERS)));
      const ts = nowIso();
      const createdJobIds = [];
      const immediateDispatchIds = [];
      const deferredJobIds = [];
      const sbLabelName = runnerSeedbox?.label || "Seedbox";
      const insertStmts = [];
      for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
        const item = items[itemIdx];
        const srcUrl = String(item.url).trim();
        const cleanSourceUrls = Array.isArray(item.sourceUrls) ? item.sourceUrls.map((u) => String(u || "").trim()).filter((u) => /^https?:\/\//i.test(u)).slice(0, 64) : [];
        const cleanSourceNames = Array.isArray(item.sourceFileNames) ? item.sourceFileNames.map((n) => String(n || "").trim().slice(0, 240)).slice(0, 64) : [];
        const isMultiPartJob = cleanSourceUrls.length > 1;
        const stype = item.sourceType && item.sourceType !== "auto" ? item.sourceType : isMultiPartJob ? "archive" : classifySourceUrl(srcUrl, config.sourceOverride || "auto");
        const itemCustomName = typeof item.customName === "string" ? item.customName.trim().slice(0, 180) : "";
        const cleanFileNames = {};
        if (item.fileNames && typeof item.fileNames === "object") {
          for (const [k, v] of Object.entries(item.fileNames)) {
            const ck = String(k || "").trim().slice(0, 240);
            const cv = typeof v === "string" ? v.trim().slice(0, 180) : "";
            if (ck && cv) cleanFileNames[ck] = cv;
          }
        }
        const hasFileNames = Object.keys(cleanFileNames).length > 0;
        const gKey = itemGroupKey.get(itemIdx);
        const staged = gKey ? stagedByGroup.get(gKey) : void 0;
        const cleanInfoHash = staged?.hash || (typeof item.torrentInfoHash === "string" && /^[a-fA-F0-9]{32,64}$/.test(item.torrentInfoHash.trim()) ? item.torrentInfoHash.trim().toLowerCase() : void 0);
        const cleanSelNames = Array.isArray(item.torrentSelectedNames) ? item.torrentSelectedNames.map((n) => String(n || "").trim().slice(0, 240)).filter(Boolean).slice(0, 200) : void 0;
        const cleanSelPaths = Array.isArray(item.seedboxSelectedPaths) ? item.seedboxSelectedPaths.map((p) => String(p || "").trim().slice(0, 400)).filter(Boolean).slice(0, 400) : void 0;
        const sbCleanup = item.seedboxCleanup === "delete_after" || item.seedboxCleanup === "keep_seeding" ? item.seedboxCleanup : staged?.isPrivate ? appSettings.seedboxDefaultPrivateCleanup : appSettings.seedboxDefaultPublicCleanup;
        let itemReadyNow = true;
        let itemInitialProg = 1;
        if (staged) {
          itemReadyNow = staged.readyNow;
          itemInitialProg = Math.max(0, Math.min(1, staged.initialProgress));
          const hasFilter = Boolean(
            item.selectedFiles && item.selectedFiles !== "all" || cleanSelPaths && cleanSelPaths.length > 0
          );
          if (staged.fileSnapshot && staged.fileSnapshot.length > 0 && hasFilter) {
            const selStr = expandSelectedIndexSet(item.selectedFiles);
            const selIds = selStr ? new Set(Array.from(selStr, (s) => Number(s)).filter((n) => n > 0)) : null;
            const selPaths = cleanSelPaths?.length ? new Set(cleanSelPaths.map(normalizeRelPath).filter(Boolean)) : null;
            const ev = evaluateSeedboxFilesReadiness(staged.fileSnapshot, selIds, selPaths, true);
            if (ev.matchedCount > 0) {
              itemReadyNow = ev.ready;
              itemInitialProg = ev.progress;
            }
          }
        }
        const isDeferredSb = Boolean(staged && !itemReadyNow);
        const isGroupLeader = Boolean(staged && gKey && sbGroupMap.get(gKey)?.leaderIdx === itemIdx);
        const initStatus = isDeferredSb ? "downloading" : "queued";
        const initPct = staged ? isDeferredSb ? Number((12 + itemInitialProg * 9).toFixed(1)) : 21 : 0;
        const initStage = staged ? isDeferredSb ? `${sbLabelName}: ${itemInitialProg > 0 ? `Downloading ${(itemInitialProg * 100).toFixed(1)}%` : "Connecting to peers..."}` : `${sbLabelName}: Ready (100%) \xB7 waiting for GitHub runner...` : "Waiting for GitHub runner...";
        const itemConfig = {
          ...config,
          ...itemCustomName ? { customName: itemCustomName } : {},
          ...hasFileNames ? { fileNames: cleanFileNames } : {},
          ...isMultiPartJob ? { sourceUrls: cleanSourceUrls, sourceFileNames: cleanSourceNames } : {},
          ...cleanInfoHash ? { torrentInfoHash: cleanInfoHash } : {},
          ...cleanSelNames?.length ? { torrentSelectedNames: cleanSelNames } : {},
          ...typeof item.torrentNoCompress === "boolean" ? { torrentNoCompress: item.torrentNoCompress } : {},
          ...typeof item.torrentBundleNonVideo === "boolean" ? { torrentBundleNonVideo: item.torrentBundleNonVideo } : {},
          ...typeof item.torrentPackZip === "boolean" ? { torrentPackZip: item.torrentPackZip } : {},
          ...staged ? {
            torrentEngine: "seedbox",
            seedboxHash: staged.hash,
            seedboxOwned: staged.seedboxOwned,
            seedboxCleanup: staged.seedboxOwned ? sbCleanup : "keep_seeding",
            seedboxSavePath: staged.savePath,
            ...cleanSelPaths?.length ? { seedboxSelectedPaths: cleanSelPaths } : {},
            ...isDeferredSb ? {
              seedboxDeferred: true,
              seedboxDeferredMaxParallel: maxParallel,
              seedboxPublicAutoUpload: Boolean(staged.publicAutoUpload && isGroupLeader),
              seedboxInitialUpLimitBytes: staged.initialUpLimitBytes
            } : { seedboxDeferred: false }
          } : stype === "torrent" || stype === "magnet" ? { torrentEngine: "runner" } : {}
        };
        const title = (itemCustomName || item.title || config.customName || filenameFromUrl(srcUrl)).trim().slice(0, 160);
        const jobId = randomId("j");
        const urlHash = await sha256Hex(isMultiPartJob ? [...cleanSourceUrls].sort().join("\n") : srcUrl);
        insertStmts.push(
          env.DB.prepare(
            `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
             progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
             selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            jobId,
            batchId,
            title,
            srcUrl,
            urlHash,
            stype,
            initStatus,
            initStage,
            initPct,
            presetId,
            presetName,
            JSON.stringify(itemConfig),
            albumId,
            albumName,
            albumUrl,
            item.selectedFiles || null,
            item.inspectionId || null,
            item.knownSizeBytes ?? null,
            delivery,
            jobVisibility,
            ts,
            ts
          )
        );
        const itemNeedsGofile = batchGofileTokens.length > 0 && (isGofileUrl(srcUrl) || cleanSourceUrls.some((u) => isGofileUrl(u)));
        const enc = await encryptPayloadAesGcm(
          {
            job_id: jobId,
            title,
            source_url: srcUrl,
            ...isMultiPartJob ? { source_urls: cleanSourceUrls, source_file_names: cleanSourceNames } : {},
            ...batchArchivePassword ? { archive_password: batchArchivePassword } : {},
            source_type: stype,
            config: itemConfig,
            file_names: hasFileNames ? cleanFileNames : null,
            cookies: body.cookies?.trim() || null,
            selected_files: item.selectedFiles || null,
            inspection_id: item.inspectionId || null,
            known_size_bytes: item.knownSizeBytes ?? null,
            album_id: albumId,
            album_name: albumName,
            album_url: albumUrl,
            delivery,
            tg_meta: itemConfig.tgMeta || null,
            ...validatedTgRecipients ? { telegram_recipients: validatedTgRecipients } : {},
            ...itemNeedsGofile ? { gofile_tokens: batchGofileTokens } : {},
            bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
            ...staged && runnerSeedbox ? {
              seedbox: {
                ...runnerSeedbox,
                tracker_tier: staged.trackerTier,
                public_auto_upload: Boolean(staged.publicAutoUpload && isGroupLeader),
                initial_up_limit_bytes: staged.initialUpLimitBytes
              }
            } : {}
          },
          env.PAYLOAD_SECRET
        );
        insertStmts.push(
          env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(
            jobId,
            "job",
            enc,
            ts
          )
        );
        createdJobIds.push(jobId);
        if (isDeferredSb) {
          deferredJobIds.push(jobId);
        } else {
          immediateDispatchIds.push(jobId);
        }
      }
      for (let i = 0; i < insertStmts.length; i += 24) {
        await env.DB.batch(insertStmts.slice(i, i + 24));
      }
      if (immediateDispatchIds.length > 0) {
        try {
          const dispatched = await dispatchCompressWorkflow(
            env,
            immediateDispatchIds,
            Math.min(maxParallel, immediateDispatchIds.length)
          );
          await saveDispatchedRunInfo(env, immediateDispatchIds, dispatched);
          const sbCount = stagedByGroup.size;
          await logActivity(env, {
            level: "ok",
            category: "job",
            action: "job.dispatch",
            message: `Dispatched ${immediateDispatchIds.length} job${immediateDispatchIds.length === 1 ? "" : "s"} (${sbCount > 0 ? "Seedbox" : "Runner"}, cap ${Math.min(maxParallel, immediateDispatchIds.length)}\xD7)${deferredJobIds.length > 0 ? ` \xB7 ${deferredJobIds.length} waiting on ${sbLabelName}` : ""}`,
            entityId: batchId || immediateDispatchIds[0] || null,
            visibility: jobVisibility,
            details: {
              count: immediateDispatchIds.length,
              deferred: deferredJobIds.length,
              maxParallel: Math.min(maxParallel, immediateDispatchIds.length),
              runId: dispatched.runId,
              seedboxGroups: sbCount
            }
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "GitHub workflow dispatch failed";
          const failTs = nowIso();
          const failStmts = [];
          for (const jid of immediateDispatchIds) {
            failStmts.push(
              env.DB.prepare(
                "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?"
              ).bind(msg, failTs, failTs, jid),
              env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jid)
            );
          }
          for (let i = 0; i < failStmts.length; i += 24) {
            await env.DB.batch(failStmts.slice(i, i + 24)).catch(() => {
            });
          }
          await logActivity(env, {
            level: "err",
            category: "github",
            action: "job.dispatch_failed",
            message: `GitHub dispatch failed (${immediateDispatchIds.length} job(s)): ${msg}`,
            entityId: batchId || immediateDispatchIds[0] || null,
            visibility: jobVisibility
          });
          return errorJson(msg, 502);
        }
      } else if (deferredJobIds.length > 0) {
        await logActivity(env, {
          level: "info",
          category: "seedbox",
          action: "seedbox.deferred",
          message: `Staged ${deferredJobIds.length} job${deferredJobIds.length === 1 ? "" : "s"} on ${sbLabelName} \u2014 GitHub runner will auto-start at 100%`,
          entityId: batchId || deferredJobIds[0] || null,
          visibility: jobVisibility,
          details: { deferred: deferredJobIds.length, maxParallel }
        });
      }
      return withCookie(
        json({
          ok: true,
          batchId,
          jobIds: createdJobIds,
          deferredCount: deferredJobIds.length,
          album: albumId ? { id: albumId, name: albumName, url: albumUrl } : null,
          createdAlbum,
          ...fallbackWarnings.length ? { warnings: fallbackWarnings } : {}
        }),
        slidingCookie
      );
    }
    if (path === "/api/jobs/album" && request.method === "PATCH") {
      const body = await readJsonBody(request);
      const jobIds = Array.from(
        new Set((body.jobIds || []).map((id) => String(id || "").trim()).filter((id) => /^[A-Za-z0-9_-]{4,64}$/.test(id)))
      ).slice(0, 100);
      if (!jobIds.length) return errorJson("Select at least one active job");
      const mode = body.albumMode || "none";
      let albumId = null;
      let albumName = null;
      let albumUrl = null;
      let createdAlbum = null;
      if (mode === "existing") {
        const rawId = String(body.albumId || "").trim();
        if (!rawId) return errorJson("Select a target Bunkr album");
        if (!isOwner) {
          const privSet = await getPrivateBunkrAlbumIds(env);
          if (privSet.has(rawId)) return errorJson("Selected Bunkr album is not available.", 403);
        }
        albumId = rawId;
        albumName = body.albumName?.trim() || null;
        albumUrl = body.albumUrl?.trim() || null;
        if (!albumName || !albumUrl) {
          const allAlbums = await bunkrListAlbums(env).catch(() => []);
          const found = allAlbums.find((a) => String(a.id) === rawId);
          if (found) {
            albumName = albumName || found.name;
            albumUrl = albumUrl || found.url;
          }
        }
      } else if (mode === "create_new") {
        const name = (body.newAlbumName || "").trim();
        if (!name) return errorJson("Enter a name for the new Bunkr album");
        try {
          createdAlbum = await bunkrCreateAlbum(env, name, "Created by Squash Video Compressor", Boolean(body.newAlbumPublic));
          albumId = String(createdAlbum.id);
          albumName = createdAlbum.name;
          albumUrl = createdAlbum.url;
        } catch (err) {
          return errorJson(`Could not create Bunkr album: ${err instanceof Error ? err.message : "error"}`, 502);
        }
      }
      const ts = nowIso();
      const updatedIds = [];
      const uploadingIds = [];
      const skippedIds = [];
      let anyUpdatedShared = false;
      for (const jid of jobIds) {
        const row = await env.DB.prepare("SELECT id, status, visibility FROM jobs WHERE id = ?").bind(jid).first();
        if (!row || !isOwner && row.visibility === "private" || ["completed", "failed", "cancelled"].includes(row.status)) {
          skippedIds.push(jid);
          continue;
        }
        if (row.visibility !== "private") anyUpdatedShared = true;
        await env.DB.prepare(
          `UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, updated_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
        ).bind(albumId, albumName, albumUrl, ts, jid).run();
        updatedIds.push(jid);
        if (row.status === "uploading") uploadingIds.push(jid);
        const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?").bind(jid, "job").first();
        if (pRow?.payload_enc) {
          try {
            const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
            dec.album_id = albumId;
            dec.album_name = albumName;
            dec.album_url = albumUrl;
            const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
            await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ?").bind(reEnc, jid).run();
          } catch {
          }
        }
      }
      if (isOwner && createdAlbum && updatedIds.length > 0 && !anyUpdatedShared) {
        await addPrivateBunkrAlbumId(env, String(createdAlbum.id)).catch(() => {
        });
        createdAlbum = { ...createdAlbum, isPrivate: true };
      }
      return withCookie(
        json({
          ok: true,
          updatedIds,
          uploadingIds,
          skippedIds,
          album: albumId ? { id: albumId, name: albumName, url: albumUrl } : null,
          createdAlbum
        }),
        slidingCookie
      );
    }
    if (path === "/api/jobs/failed" && request.method === "DELETE") {
      const deadVisAnd = isOwner ? "" : "AND COALESCE(visibility, 'shared') = 'shared'";
      const { results: deadRows } = await env.DB.prepare(
        `SELECT id FROM jobs WHERE status IN ('failed','cancelled') AND (release_tag IS NULL OR release_tag = '') ${deadVisAnd} LIMIT 200`
      ).all();
      const deadIds = (deadRows || []).map((r) => r.id);
      if (deadIds.length > 0) {
        await ensurePreviewTable(env).catch(() => {
        });
      }
      const orphanAssets = [];
      for (const id of deadIds) {
        const pAss = await env.DB.prepare("SELECT thumb_asset_id, full_asset_id FROM job_previews WHERE job_id = ?").bind(id).first().catch(() => null);
        if (pAss?.thumb_asset_id) orphanAssets.push(pAss.thumb_asset_id);
        if (pAss?.full_asset_id) orphanAssets.push(pAss.full_asset_id);
        const piAss = await env.DB.prepare("SELECT thumb_asset_id, full_asset_id FROM job_item_previews WHERE job_id = ?").bind(id).all().catch(() => ({ results: [] }));
        for (const r of piAss.results || []) {
          if (r.thumb_asset_id) orphanAssets.push(r.thumb_asset_id);
          if (r.full_asset_id) orphanAssets.push(r.full_asset_id);
        }
        await env.DB.batch([
          env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(id),
          env.DB.prepare("DELETE FROM job_previews WHERE job_id = ?").bind(id),
          env.DB.prepare("DELETE FROM job_item_previews WHERE job_id = ?").bind(id),
          env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(id),
          env.DB.prepare("DELETE FROM jobs WHERE id = ?").bind(id)
        ]);
      }
      if (orphanAssets.length > 0) {
        ctx.waitUntil(deleteGithubMediaAssets(env, orphanAssets));
      }
      return withCookie(json({ ok: true, deleted: deadIds.length }), slidingCookie);
    }
    if (path === "/api/jobs/retry-batch" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const res = await retryJobsBatch(env, {
        jobIds: Array.isArray(body.jobIds) ? body.jobIds : void 0,
        dedupeActiveOrCompleted: body.dedupe !== false,
        allowPrivate: isOwner
      });
      if (!res.ok) return errorJson(res.error || "Could not retry failed jobs", 400);
      return withCookie(json(res), slidingCookie);
    }
    const mVis = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/visibility$/);
    if (mVis && request.method === "PATCH") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const body = await readJsonBody(request);
      if (body.visibility !== "private" && body.visibility !== "shared") {
        return errorJson('visibility must be "private" or "shared"', 400);
      }
      const row = await env.DB.prepare("SELECT id, title FROM jobs WHERE id = ?").bind(mVis[1]).first();
      if (!row) return errorJson("Job not found", 404);
      const ts = nowIso();
      await env.DB.batch([
        env.DB.prepare("UPDATE jobs SET visibility = ?, updated_at = ? WHERE id = ?").bind(body.visibility, ts, row.id),
        env.DB.prepare("UPDATE activity_logs SET visibility = ? WHERE entity_id = ?").bind(body.visibility, row.id)
      ]);
      await logActivity(env, {
        level: "info",
        category: "job",
        action: "job.visibility",
        message: body.visibility === "shared" ? `Moved "${row.title.slice(0, 75)}" to Shared history` : `Marked "${row.title.slice(0, 75)}" as Private (Owner-only)`,
        entityId: row.id,
        visibility: "private"
      });
      return withCookie(json({ ok: true, id: row.id, visibility: body.visibility }), slidingCookie);
    }
    const mPrev = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/preview$/);
    if (mPrev && request.method === "GET") {
      if (!isOwner) {
        const jobVisRow = await env.DB.prepare("SELECT visibility FROM jobs WHERE id = ?").bind(mPrev[1]).first();
        if (!jobVisRow || jobVisRow.visibility === "private") {
          return errorJson("Preview not found or expired", 404);
        }
      }
      const size = (url.searchParams.get("size") || "thumb").toLowerCase() === "full" ? "full" : "thumb";
      const col = size === "full" ? "full_b64" : "thumb_b64";
      const assetCol = size === "full" ? "full_asset_id" : "thumb_asset_id";
      const idxRaw = url.searchParams.get("idx");
      const reqIdx = idxRaw && /^\d+$/.test(idxRaw) ? Number(idxRaw) : null;
      await ensurePreviewTable(env);
      let row = null;
      if (reqIdx !== null && reqIdx >= 1) {
        row = await env.DB.prepare(
          `SELECT mime_type, ${col} AS b64, ${assetCol} AS asset_id, created_at FROM job_item_previews WHERE job_id = ? AND file_index = ?`
        ).bind(mPrev[1], reqIdx).first();
      }
      if (!row && (reqIdx === null || reqIdx === 1)) {
        row = await env.DB.prepare(
          `SELECT mime_type, ${col} AS b64, ${assetCol} AS asset_id, created_at FROM job_previews WHERE job_id = ?`
        ).bind(mPrev[1]).first();
      }
      if (row?.asset_id) {
        const signed = await signMediaAssetUrl(env, row.asset_id);
        if (signed) {
          return withCookie(
            new Response(null, {
              status: 302,
              headers: { Location: signed, "Cache-Control": "private, max-age=3600" }
            }),
            slidingCookie
          );
        }
      }
      if (!row?.b64 || row.created_at < previewCutoffIso()) {
        return errorJson("Preview not found or expired", 404);
      }
      const bytes = fromBase64(row.b64);
      return withCookie(
        new Response(bytes, {
          status: 200,
          headers: {
            "Content-Type": row.mime_type === "image/jpeg" ? "image/jpeg" : "image/webp",
            "Cache-Control": "private, max-age=86400, immutable",
            "X-Content-Type-Options": "nosniff"
          }
        }),
        slidingCookie
      );
    }
    const mRename = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/rename$/);
    if (mRename && request.method === "PATCH") {
      const body = await readJsonBody(request);
      const cleanTitle = String(body.title || "").replace(/[\r\n\t\x00-\x1f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
      if (!cleanTitle) return errorJson("Enter a non-empty filename.", 400);
      const row = await env.DB.prepare("SELECT id, status, total_files_count, config_json, visibility FROM jobs WHERE id = ?").bind(mRename[1]).first();
      if (!row || !isOwner && row.visibility === "private") return errorJson("Job not found", 404);
      if (["completed", "failed", "cancelled"].includes(row.status)) {
        return errorJson(`Cannot rename a ${row.status} job \u2014 only active jobs can be renamed before upload.`, 409);
      }
      if ((row.total_files_count || 1) > 1) {
        return errorJson("Multi-file jobs keep each file\u2019s individual name \u2014 single-title rename is only available for single-file jobs.", 400);
      }
      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
      curCfg.customName = cleanTitle;
      const ts = nowIso();
      await env.DB.prepare(
        `UPDATE jobs SET title = ?, config_json = ?, updated_at = ?
         WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
      ).bind(cleanTitle, JSON.stringify(curCfg), ts, row.id).run();
      const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?").bind(row.id, "job").first();
      if (pRow?.payload_enc) {
        try {
          const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
          const pCfg = dec.config && typeof dec.config === "object" ? dec.config : {};
          pCfg.customName = cleanTitle;
          dec.title = cleanTitle;
          dec.config = pCfg;
          const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
          await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ?").bind(reEnc, row.id).run();
        } catch {
        }
      }
      return withCookie(json({ ok: true, id: row.id, title: cleanTitle, status: row.status }), slidingCookie);
    }
    const mSkipEnc = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/skip-encode$/);
    if (mSkipEnc && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const row = await env.DB.prepare("SELECT id, status, config_json, destination, visibility FROM jobs WHERE id = ?").bind(mSkipEnc[1]).first();
      if (!row || !isOwner && row.visibility === "private") return errorJson("Job not found", 404);
      const allowedStatuses = /* @__PURE__ */ new Set(["queued", "preflight", "cleanup", "downloading", "probing", "encoding"]);
      if (!allowedStatuses.has(row.status)) {
        return errorJson(`Cannot skip compression while job is ${row.status}`, 409);
      }
      const deliveryOverride = body.delivery === "bunkr" || body.delivery === "telegram" || body.delivery === "both" ? body.delivery : void 0;
      const curCfg = {
        ...BASE_ENCODER_CONFIG,
        ...safeJsonParse(row.config_json, {})
      };
      const nextDest = deliveryOverride || (row.destination === "telegram" || row.destination === "both" ? row.destination : "bunkr");
      let validatedSkipRecs;
      if (nextDest === "telegram" || nextDest === "both") {
        const rawRecs = Array.isArray(body.recipients) && body.recipients.length > 0 ? body.recipients : Array.isArray(curCfg.telegramRecipients) && curCfg.telegramRecipients.length > 0 ? curCfg.telegramRecipients : curCfg.tgMeta?.chatId ? [String(curCfg.tgMeta.chatId)] : [];
        const checked = await validateTelegramRecipients(env, rawRecs);
        if (!checked.configured) {
          return errorJson("Telegram bot is not configured yet.", 400);
        }
        if (!checked.valid.length) {
          return errorJson("Select at least one Telegram recipient to send raw to Telegram.", 400);
        }
        validatedSkipRecs = checked.valid;
      }
      curCfg.skipEncodeRequested = true;
      if (deliveryOverride) {
        curCfg.skipEncodeDelivery = deliveryOverride;
        curCfg.delivery = deliveryOverride;
      }
      if (validatedSkipRecs) {
        curCfg.skipEncodeRecipients = validatedSkipRecs;
        curCfg.telegramRecipients = validatedSkipRecs;
      }
      const nextStage = row.status === "probing" || row.status === "encoding" ? "Stopping encode \u2192 sending raw..." : "Will skip encode \u2192 send raw after download";
      const ts = nowIso();
      await env.DB.prepare(
        `UPDATE jobs SET config_json = ?, destination = ?, stage_label = ?, updated_at = ?
         WHERE id = ? AND status NOT IN ('completed','failed','cancelled','uploading','splitting')`
      ).bind(JSON.stringify(curCfg), nextDest, nextStage, ts, row.id).run();
      const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?").bind(row.id, "job").first();
      if (pRow?.payload_enc) {
        try {
          const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
          const pCfg = dec.config && typeof dec.config === "object" ? dec.config : {};
          pCfg.skipEncodeRequested = true;
          if (deliveryOverride) {
            pCfg.skipEncodeDelivery = deliveryOverride;
            pCfg.delivery = deliveryOverride;
            dec.delivery = deliveryOverride;
          }
          if (validatedSkipRecs) {
            pCfg.skipEncodeRecipients = validatedSkipRecs;
            pCfg.telegramRecipients = validatedSkipRecs;
            dec.telegram_recipients = validatedSkipRecs;
          }
          dec.config = pCfg;
          const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
          await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ?").bind(reEnc, row.id).run();
        } catch {
        }
      }
      return withCookie(json({ ok: true, delivery: nextDest, status: row.status }), slidingCookie);
    }
    if (path === "/api/jobs/bulk-send-telegram" && request.method === "POST") {
      const body = await readJsonBody(request);
      const jobIds = Array.isArray(body.jobIds) ? Array.from(new Set(body.jobIds.map((x) => String(x || "").trim()).filter((x) => /^[A-Za-z0-9_-]{4,64}$/.test(x)))) : [];
      if (!jobIds.length) return errorJson("Select at least one active job.");
      const checked = await validateTelegramRecipients(env, body.recipients);
      if (!checked.configured) return errorJson("Telegram bot is not configured yet.", 400);
      if (!checked.valid.length) return errorJson("Select at least one Telegram recipient.", 400);
      const ts = nowIso();
      const updatedIds = [];
      const uploadingIds = [];
      const skippedIds = [];
      for (const jid of jobIds) {
        const row = await env.DB.prepare("SELECT id, status, destination, config_json, visibility FROM jobs WHERE id = ?").bind(jid).first();
        if (!row || !isOwner && row.visibility === "private" || ["completed", "failed", "cancelled"].includes(row.status)) {
          skippedIds.push(jid);
          continue;
        }
        const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
        const nextDest = row.destination === "telegram" ? "telegram" : "both";
        const mergedRecs = mergeUniqueRecipientIds(curCfg.telegramRecipients, checked.valid);
        curCfg.delivery = nextDest;
        curCfg.telegramRecipients = mergedRecs;
        await env.DB.prepare(
          `UPDATE jobs SET config_json = ?, destination = ?, updated_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
        ).bind(JSON.stringify(curCfg), nextDest, ts, jid).run();
        updatedIds.push(jid);
        if (row.status === "uploading") uploadingIds.push(jid);
        const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?").bind(jid, "job").first();
        if (pRow?.payload_enc) {
          try {
            const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
            const pCfg = dec.config && typeof dec.config === "object" ? dec.config : {};
            pCfg.delivery = nextDest;
            pCfg.telegramRecipients = mergedRecs;
            dec.delivery = nextDest;
            dec.telegram_recipients = mergedRecs;
            dec.config = pCfg;
            const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
            await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ?").bind(reEnc, jid).run();
          } catch {
          }
        }
      }
      return withCookie(json({ ok: true, updatedIds, uploadingIds, skippedIds, recipients: checked.valid }), slidingCookie);
    }
    const mSendTgCancel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/send-telegram\/cancel$/);
    if (mSendTgCancel && request.method === "POST") {
      const row = await env.DB.prepare("SELECT id, config_json, visibility FROM jobs WHERE id = ?").bind(mSendTgCancel[1]).first();
      if (!row || !isOwner && row.visibility === "private") return errorJson("Job not found", 404);
      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
      const rel = curCfg.telegramRelay;
      if (!rel || !["queued", "running"].includes(rel.status)) {
        return withCookie(json({ ok: true, alreadyStopped: true }), slidingCookie);
      }
      const ts = nowIso();
      curCfg.telegramRelay = {
        ...rel,
        status: "cancelled",
        stageLabel: "Cancelled",
        speedText: null,
        etaSec: null,
        updatedAt: ts,
        completedAt: ts
      };
      await env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(curCfg), ts, row.id).run();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(rel.relayId).run();
      let ghCancelled = false;
      if (rel.ghRunId) {
        ghCancelled = await cancelWorkflowRun(env, rel.ghRunId).catch(() => false);
      }
      return withCookie(json({ ok: true, ghCancelled }), slidingCookie);
    }
    const mSendTgDismiss = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/send-telegram\/dismiss$/);
    if (mSendTgDismiss && request.method === "POST") {
      const row = await env.DB.prepare("SELECT id, config_json, visibility FROM jobs WHERE id = ?").bind(mSendTgDismiss[1]).first();
      if (!row || !isOwner && row.visibility === "private") return errorJson("Job not found", 404);
      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json, {}) };
      if (curCfg.telegramRelay && !["queued", "running"].includes(curCfg.telegramRelay.status)) {
        curCfg.telegramRelay = null;
        await env.DB.prepare("UPDATE jobs SET config_json = ? WHERE id = ?").bind(JSON.stringify(curCfg), row.id).run();
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }
    const mSendTg = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/send-telegram$/);
    if (mSendTg && request.method === "POST") {
      const body = await readJsonBody(request);
      const checked = await validateTelegramRecipients(env, body.recipients);
      if (!checked.configured) return errorJson("Telegram bot is not configured yet.", 400);
      if (!checked.valid.length) return errorJson("Select at least one Telegram recipient.", 400);
      const jobRow = await env.DB.prepare(
        "SELECT id, title, status, destination, album_name, album_url, input_size_bytes, duration_sec, config_json, visibility FROM jobs WHERE id = ?"
      ).bind(mSendTg[1]).first();
      if (!jobRow || !isOwner && jobRow.visibility === "private") return errorJson("Job not found", 404);
      if (jobRow.status === "failed" || jobRow.status === "cancelled") {
        return errorJson(`Cannot send a ${jobRow.status} job to Telegram \u2014 use Retry instead.`, 409);
      }
      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(jobRow.config_json, {}) };
      const ts = nowIso();
      if (jobRow.status !== "completed") {
        const nextDest = jobRow.destination === "telegram" ? "telegram" : "both";
        const nextRecs = body.replaceRecipients ? checked.valid : mergeUniqueRecipientIds(curCfg.telegramRecipients, checked.valid);
        curCfg.delivery = nextDest;
        curCfg.telegramRecipients = nextRecs;
        await env.DB.prepare(
          `UPDATE jobs SET config_json = ?, destination = ?, updated_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
        ).bind(JSON.stringify(curCfg), nextDest, ts, jobRow.id).run();
        const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?").bind(jobRow.id, "job").first();
        if (pRow?.payload_enc) {
          try {
            const dec = await decryptPayloadAesGcm(pRow.payload_enc, env.PAYLOAD_SECRET);
            const pCfg = dec.config && typeof dec.config === "object" ? dec.config : {};
            pCfg.delivery = nextDest;
            pCfg.telegramRecipients = nextRecs;
            dec.delivery = nextDest;
            dec.telegram_recipients = nextRecs;
            dec.config = pCfg;
            const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
            await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ?").bind(reEnc, jobRow.id).run();
          } catch {
          }
        }
        return withCookie(
          json({
            ok: true,
            mode: "live_sync",
            status: jobRow.status,
            destination: nextDest,
            recipients: nextRecs
          }),
          slidingCookie
        );
      }
      const { results: allFileRows } = await env.DB.prepare(
        `SELECT id, job_id, file_name, original_name, input_size_bytes, output_size_bytes, duration_sec,
                url, album_url, destination, part_index, part_total, skipped_reencode, created_at
         FROM job_files WHERE job_id = ? ORDER BY rowid ASC`
      ).bind(jobRow.id).all();
      const allFiles = allFileRows || [];
      if (allFiles.length === 0) {
        return errorJson("This completed job has no recorded output files to send.", 400);
      }
      const reqFileIds = Array.isArray(body.fileIds) ? body.fileIds.map((x) => String(x || "").trim()).filter(Boolean) : [];
      const targetFiles = reqFileIds.length > 0 ? allFiles.filter((f) => reqFileIds.includes(f.id)) : allFiles;
      if (targetFiles.length === 0) {
        return errorJson("Requested file(s) not found on this job.", 404);
      }
      const isWholeJob = targetFiles.length === allFiles.length;
      const storedMsgs = normalizeDeliveredMsgRefs(curCfg.telegramDeliveredMsgs);
      if (storedMsgs.length > 0) {
        const matchedGroups = [];
        for (const tf of targetFiles) {
          const tfIdx = allFiles.findIndex((f) => f.id === tf.id);
          const match = storedMsgs.find((m) => m.fileIndex === tfIdx) || storedMsgs.find((m) => tf.url && m.fileUrl === tf.url) || storedMsgs.find((m) => m.fileName === tf.file_name);
          if (!match) {
            matchedGroups.length = 0;
            break;
          }
          matchedGroups.push({
            fromChatId: match.chatId,
            messageIds: match.messageIds,
            bunkrUrl: /^https?:\/\//i.test(tf.url || "") ? tf.url : null,
            albumUrl: tf.album_url || jobRow.album_url || null
          });
        }
        if (matchedGroups.length === targetFiles.length) {
          const copyRes = await copyTelegramMessagesToRecipients(env, matchedGroups, checked.valid);
          if (copyRes.ok) {
            const nextRecs = mergeUniqueRecipientIds(curCfg.telegramRecipients, copyRes.deliveredChatIds);
            curCfg.telegramRecipients = nextRecs;
            let nextDest = jobRow.destination;
            if (isWholeJob) {
              curCfg.telegramSentRecipients = mergeUniqueRecipientIds(curCfg.telegramSentRecipients, copyRes.deliveredChatIds);
              if (nextDest === "bunkr") {
                nextDest = "both";
                curCfg.delivery = "both";
              }
            }
            await env.DB.prepare("UPDATE jobs SET config_json = ?, destination = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(curCfg), nextDest, ts, jobRow.id).run();
            ctx.waitUntil(
              logActivity(env, {
                level: "ok",
                category: "telegram",
                action: "telegram.instant_copy",
                message: `Instant-copied "${jobRow.title.slice(0, 80)}" (${targetFiles.length} file${targetFiles.length === 1 ? "" : "s"}) to ${copyRes.deliveredChatIds.length} user(s)`,
                entityId: jobRow.id,
                visibility: jobRow.visibility === "private" ? "private" : "shared"
              }).catch(() => {
              })
            );
            return withCookie(
              json({
                ok: true,
                mode: "instant",
                deliveredCount: copyRes.deliveredChatIds.length,
                deliveredChatIds: copyRes.deliveredChatIds,
                failedRecipients: copyRes.failedRecipients
              }),
              slidingCookie
            );
          }
          if (!copyRes.sourceMissing) {
            const firstErr = Object.values(copyRes.failedRecipients)[0] || "Instant Telegram copy failed";
            return errorJson(`Telegram copy failed: ${firstErr}`, 400);
          }
        }
      }
      const httpFiles = targetFiles.filter((f) => /^https?:\/\//i.test(f.url || ""));
      if (httpFiles.length === 0) {
        return errorJson(
          "This Telegram-only job has no Bunkr URL and no stored Telegram message IDs to copy from. Re-run with Retry or send a newer job.",
          409
        );
      }
      if (curCfg.telegramRelay && ["queued", "running"].includes(curCfg.telegramRelay.status)) {
        const ageMs = Date.now() - Date.parse(curCfg.telegramRelay.updatedAt || curCfg.telegramRelay.startedAt || "");
        if (!Number.isFinite(ageMs) || ageMs < 20 * 6e4) {
          return errorJson("This job is already sending to Telegram \u2014 wait for it to finish or cancel it first.", 409);
        }
      }
      const relayId = `rel_${jobRow.id}__${randomId("r").slice(2, 8)}`;
      const relayState = {
        relayId,
        status: "queued",
        stageLabel: `Queued for Telegram (${checked.valid.length} recipient${checked.valid.length === 1 ? "" : "s"})...`,
        progressPct: 0,
        speedText: null,
        etaSec: null,
        recipients: checked.valid,
        fileIds: isWholeJob ? void 0 : targetFiles.map((f) => f.id),
        ghRunId: null,
        ghRunUrl: null,
        error: null,
        startedAt: ts,
        updatedAt: ts,
        completedAt: null
      };
      const relayFilesPayload = httpFiles.map((f) => ({
        file_index: allFiles.findIndex((af) => af.id === f.id),
        file_id: f.id,
        file_name: f.file_name,
        original_name: f.original_name || f.file_name,
        url: f.url,
        album_url: f.album_url || jobRow.album_url || null,
        input_size_bytes: f.input_size_bytes ?? jobRow.input_size_bytes ?? null,
        output_size_bytes: f.output_size_bytes ?? null,
        duration_sec: f.duration_sec ?? jobRow.duration_sec ?? null,
        part_index: f.part_index || 1,
        part_total: f.part_total || 1,
        destination: f.destination
      }));
      const hasPrevRow = await env.DB.prepare("SELECT 1 AS ok FROM job_previews WHERE job_id = ? LIMIT 1").bind(jobRow.id).first().catch(() => null);
      const relayPayload = {
        relay_mode: true,
        parent_job_id: jobRow.id,
        relay_id: relayId,
        title: jobRow.title,
        album_name: jobRow.album_name,
        album_url: jobRow.album_url,
        has_parent_preview: Boolean(hasPrevRow?.ok),
        telegram_recipients: checked.valid,
        files: relayFilesPayload
      };
      const encPayload = await encryptPayloadAesGcm(relayPayload, env.PAYLOAD_SECRET);
      curCfg.telegramRelay = relayState;
      await env.DB.batch([
        env.DB.prepare("UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(curCfg), ts, jobRow.id),
        env.DB.prepare(
          `INSERT OR REPLACE INTO job_payloads (id, kind, payload_enc, fetch_count, created_at)
           VALUES (?, 'job', ?, 0, ?)`
        ).bind(relayId, encPayload, ts)
      ]);
      try {
        await dispatchCompressWorkflow(env, [relayId], 1);
      } catch (err) {
        curCfg.telegramRelay = {
          ...relayState,
          status: "failed",
          stageLabel: "Failed to start runner",
          error: err instanceof Error ? err.message : "GitHub Actions dispatch failed",
          updatedAt: nowIso(),
          completedAt: nowIso()
        };
        await env.DB.batch([
          env.DB.prepare("UPDATE jobs SET config_json = ? WHERE id = ?").bind(JSON.stringify(curCfg), jobRow.id),
          env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(relayId)
        ]);
        return errorJson(err instanceof Error ? err.message : "Failed to start Telegram relay runner", 502);
      }
      ctx.waitUntil(
        logActivity(env, {
          level: "info",
          category: "telegram",
          action: "telegram.relay_started",
          message: `Started Bunkr \u2192 Telegram relay for "${jobRow.title.slice(0, 80)}" (${httpFiles.length} file${httpFiles.length === 1 ? "" : "s"}) \u2192 ${checked.valid.length} user(s)`,
          entityId: jobRow.id,
          visibility: jobRow.visibility === "private" ? "private" : "shared"
        }).catch(() => {
        })
      );
      return withCookie(
        json({
          ok: true,
          mode: "relay",
          relayId,
          fileCount: httpFiles.length,
          recipients: checked.valid
        }),
        slidingCookie
      );
    }
    const mCancel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/cancel$/);
    if (mCancel && request.method === "POST") {
      const res = await cancelJobCleanly(env, mCancel[1], "web", isOwner);
      if (!res.found) return errorJson("Job not found", 404);
      return withCookie(
        json({
          ok: true,
          ghCancelled: res.ghCancelled,
          cooperativeOnly: res.cooperativeOnly,
          otherActiveSiblings: res.otherActiveSiblings,
          seedboxCleaned: res.seedboxCleaned
        }),
        slidingCookie
      );
    }
    const mRetryNow = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/retry-now$/);
    if (mRetryNow && request.method === "POST") {
      const res = await triggerDeferredRetryNow(env, mRetryNow[1], isOwner);
      if (!res.ok) return errorJson(res.error || "Could not retry job now", res.error === "Job not found" ? 404 : 400);
      return withCookie(json({ ok: true, runId: res.runId ?? null }), slidingCookie);
    }
    const mTransferBunkr = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/transfer-bunkr$/);
    if (mTransferBunkr && request.method === "POST") {
      const res = await triggerBunkrTransferNow(env, mTransferBunkr[1], isOwner);
      if (!res.ok) return errorJson(res.error || "Could not start Bunkr transfer", 400);
      return withCookie(json({ ok: true, transferId: res.transferId ?? null }), slidingCookie);
    }
    const mRetry = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/retry$/);
    if (mRetry && request.method === "POST") {
      const orig = await env.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(mRetry[1]).first();
      if (!orig || !isOwner && orig.visibility === "private") return errorJson("Job not found", 404);
      const retryVis = orig.visibility === "private" ? "private" : "shared";
      const body = await request.json().catch(() => ({}));
      const origCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(orig.config_json, {}) };
      const nextCfg = { ...origCfg, ...body.config || {} };
      delete nextCfg.skipEncodeRequested;
      delete nextCfg.skipEncodeDelivery;
      delete nextCfg.skipEncodeRecipients;
      delete nextCfg.seedboxDeferred;
      delete nextCfg.deferredRetry;
      delete nextCfg.bunkrTransfer;
      const retryDelivery = nextCfg.delivery === "telegram" || nextCfg.delivery === "both" ? nextCfg.delivery : orig.destination === "telegram" || orig.destination === "both" ? orig.destination : "bunkr";
      let validatedRetryRecs;
      if (retryDelivery === "telegram" || retryDelivery === "both") {
        const rawRecs = Array.isArray(nextCfg.telegramRecipients) && nextCfg.telegramRecipients.length > 0 ? nextCfg.telegramRecipients : nextCfg.tgMeta?.chatId ? [String(nextCfg.tgMeta.chatId)] : [];
        const checked = await validateTelegramRecipients(env, rawRecs);
        if (!checked.valid.length) {
          return errorJson("Select at least one Telegram recipient before retrying this job.", 400);
        }
        validatedRetryRecs = checked.valid;
        nextCfg.telegramRecipients = checked.valid;
      } else {
        delete nextCfg.telegramRecipients;
      }
      const appSettings = await getAppSettings(env);
      const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
      let includeSeedbox = false;
      let stagedSingle = null;
      const isSbUri = String(orig.source_url || "").toLowerCase().startsWith("seedbox://");
      if ((nextCfg.torrentEngine === "seedbox" || isSbUri) && runnerSeedbox) {
        try {
          let tb64 = null;
          if (orig.inspection_id) {
            const iRow = await env.DB.prepare("SELECT torrent_b64 FROM inspections WHERE id = ?").bind(orig.inspection_id).first();
            tb64 = iRow?.torrent_b64 ?? null;
          }
          const selSetStr = expandSelectedIndexSet(orig.selected_files);
          const wantedIds = selSetStr ? new Set(Array.from(selSetStr, (s) => Number(s)).filter((n) => n > 0)) : null;
          const wantedPaths = Array.isArray(nextCfg.seedboxSelectedPaths) && nextCfg.seedboxSelectedPaths.length > 0 ? new Set(nextCfg.seedboxSelectedPaths.map(normalizeRelPath)) : null;
          const staged = await stageTorrentOnSeedbox(env, {
            sourceUrl: String(orig.source_url),
            infoHash: nextCfg.seedboxHash || nextCfg.torrentInfoHash || null,
            torrentB64: tb64,
            wantedIds1Based: wantedIds,
            wantedRelPaths: wantedPaths,
            selectedBytes: typeof orig.input_size_bytes === "number" ? orig.input_size_bytes : null,
            cleanup: nextCfg.seedboxCleanup || appSettings.seedboxDefaultPrivateCleanup,
            settings: appSettings
          });
          stagedSingle = staged;
          nextCfg.torrentEngine = "seedbox";
          nextCfg.seedboxHash = staged.hash;
          nextCfg.seedboxOwned = staged.seedboxOwned;
          nextCfg.seedboxSavePath = staged.savePath;
          includeSeedbox = true;
        } catch (sbErr) {
          const msg = sbErr instanceof Error ? sbErr.message : "unavailable";
          await logActivity(env, {
            level: "err",
            category: "seedbox",
            action: "seedbox.stage_failed",
            message: `Retry blocked (Seedbox failed for "${String(orig.title).slice(0, 70)}"): ${msg}`,
            entityId: mRetry[1]
          });
          return errorJson(
            `Seedbox staging failed (${msg}). Job was NOT started on GitHub Runner \u2014 retry in a moment.`,
            502
          );
        }
      } else if (isSbUri) {
        return errorJson("Seedbox is not configured or disabled.", 503);
      } else if (nextCfg.torrentEngine === "seedbox") {
        nextCfg.torrentEngine = "runner";
      }
      const isDeferredSb = Boolean(stagedSingle && !stagedSingle.readyNow);
      const sbPctInit = stagedSingle ? Math.max(0, Math.min(1, stagedSingle.initialProgress)) : 0;
      const sbLbl = runnerSeedbox?.label || "Seedbox";
      if (isDeferredSb && stagedSingle) {
        nextCfg.seedboxDeferred = true;
        nextCfg.seedboxDeferredMaxParallel = 1;
        nextCfg.seedboxPublicAutoUpload = stagedSingle.publicAutoUpload;
        nextCfg.seedboxInitialUpLimitBytes = stagedSingle.initialUpLimitBytes;
      } else {
        nextCfg.seedboxDeferred = false;
      }
      const initStatus = isDeferredSb ? "downloading" : "queued";
      const initPct = stagedSingle ? isDeferredSb ? Number((12 + sbPctInit * 9).toFixed(1)) : 21 : 0;
      const initStage = stagedSingle ? isDeferredSb ? `${sbLbl}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : "Connecting to peers..."}` : `${sbLbl}: Ready (100%) \xB7 waiting for GitHub runner...` : "Waiting for GitHub runner...";
      const newId = randomId("j");
      const ts = nowIso();
      const rawRetryArcPw = typeof body.archivePassword === "string" && body.archivePassword.trim() || typeof nextCfg.archivePassword === "string" && nextCfg.archivePassword.trim() || "";
      const retryArchivePassword = rawRetryArcPw ? rawRetryArcPw.slice(0, 128) : "";
      delete nextCfg.archivePassword;
      const retrySrcUrls = Array.isArray(nextCfg.sourceUrls) ? nextCfg.sourceUrls.filter((u) => /^https?:\/\//i.test(String(u || ""))) : [];
      const retrySrcNames = Array.isArray(nextCfg.sourceFileNames) ? nextCfg.sourceFileNames.map((n) => String(n || "")) : [];
      await env.DB.prepare(
        `INSERT INTO jobs (id, title, source_url, source_url_hash, source_type, status, stage_label,
         progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
         selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        newId,
        String(orig.title),
        String(orig.source_url),
        String(orig.source_url_hash),
        String(orig.source_type),
        initStatus,
        initStage,
        initPct,
        body.presetId || String(orig.preset_id),
        body.presetName || String(orig.preset_name),
        JSON.stringify(nextCfg),
        orig.album_id ?? null,
        orig.album_name ?? null,
        orig.album_url ?? null,
        orig.selected_files ?? null,
        orig.inspection_id ?? null,
        orig.input_size_bytes ?? null,
        retryDelivery,
        retryVis,
        ts,
        ts
      ).run();
      const retryNeedsGofile = isGofileUrl(String(orig.source_url || "")) || retrySrcUrls.some((u) => isGofileUrl(u));
      const retryGofileTokens = retryNeedsGofile ? await listGofileTokenPool(env) : [];
      const enc = await encryptPayloadAesGcm(
        {
          job_id: newId,
          title: String(orig.title),
          source_url: String(orig.source_url),
          ...retrySrcUrls.length > 1 ? { source_urls: retrySrcUrls, source_file_names: retrySrcNames } : {},
          ...retryArchivePassword ? { archive_password: retryArchivePassword } : {},
          source_type: String(orig.source_type),
          config: nextCfg,
          file_names: nextCfg.fileNames || null,
          cookies: body.cookies?.trim() || null,
          selected_files: orig.selected_files ?? null,
          inspection_id: orig.inspection_id ?? null,
          known_size_bytes: orig.input_size_bytes ?? null,
          album_id: orig.album_id ?? null,
          album_name: orig.album_name ?? null,
          album_url: orig.album_url ?? null,
          delivery: retryDelivery,
          tg_meta: nextCfg.tgMeta || null,
          ...validatedRetryRecs ? { telegram_recipients: validatedRetryRecs } : {},
          ...retryGofileTokens.length > 0 ? { gofile_tokens: retryGofileTokens } : {},
          bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
          ...includeSeedbox && runnerSeedbox ? { seedbox: runnerSeedbox } : {}
        },
        env.PAYLOAD_SECRET
      );
      await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(newId, "job", enc, ts).run();
      if (!isDeferredSb) {
        const dispatched = await dispatchCompressWorkflow(env, [newId], 1);
        await saveDispatchedRunInfo(env, [newId], dispatched);
        await logActivity(env, {
          level: "ok",
          category: "job",
          action: "job.retry",
          message: `Retried "${String(orig.title).slice(0, 80)}"${includeSeedbox ? " (Seedbox)" : ""}`,
          entityId: newId,
          visibility: retryVis,
          details: { runId: dispatched.runId, engine: nextCfg.torrentEngine || null }
        });
      } else {
        await logActivity(env, {
          level: "info",
          category: "seedbox",
          action: "seedbox.deferred",
          message: `Retried "${String(orig.title).slice(0, 80)}" on ${sbLbl} \u2014 GitHub runner will auto-start at 100%`,
          entityId: newId,
          visibility: retryVis
        });
      }
      if ((orig.status === "failed" || orig.status === "cancelled") && !orig.release_tag) {
        await ensurePreviewTable(env).catch(() => {
        });
        await env.DB.batch([
          env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(mRetry[1]),
          env.DB.prepare("DELETE FROM job_previews WHERE job_id = ?").bind(mRetry[1]),
          env.DB.prepare("DELETE FROM job_item_previews WHERE job_id = ?").bind(mRetry[1]),
          env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(mRetry[1]),
          env.DB.prepare("DELETE FROM jobs WHERE id = ?").bind(mRetry[1])
        ]);
      }
      return withCookie(json({ ok: true, jobId: newId, deferred: isDeferredSb }), slidingCookie);
    }
    const mDelRel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/release$/);
    if (mDelRel && request.method === "DELETE") {
      const row = await env.DB.prepare("SELECT release_tag, config_json, visibility FROM jobs WHERE id = ?").bind(mDelRel[1]).first();
      if (!row || !isOwner && row.visibility === "private") return errorJson("Job not found", 404);
      if (row?.release_tag) {
        const cfg = safeJsonParse(row.config_json, {});
        await deleteReleaseByTag(env, row.release_tag, cfg.bunkrTransfer?.repo || null);
        if (cfg.bunkrTransfer) {
          delete cfg.bunkrTransfer;
          await env.DB.prepare("UPDATE jobs SET release_tag = NULL, config_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(cfg), nowIso(), mDelRel[1]).run();
        } else {
          await env.DB.prepare("UPDATE jobs SET release_tag = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), mDelRel[1]).run();
        }
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }
    const mJob = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)$/);
    if (mJob && request.method === "DELETE") {
      const targetRow = await env.DB.prepare("SELECT release_tag, config_json, visibility FROM jobs WHERE id = ?").bind(mJob[1]).first();
      if (!targetRow || !isOwner && targetRow.visibility === "private") return errorJson("Job not found", 404);
      if (url.searchParams.get("deleteRelease") === "1" && targetRow.release_tag) {
        const cfg = safeJsonParse(targetRow.config_json, {});
        await deleteReleaseByTag(env, targetRow.release_tag, cfg.bunkrTransfer?.repo || null).catch(() => {
        });
      }
      await ensurePreviewTable(env).catch(() => {
      });
      const delAssets = [];
      const dpMain = await env.DB.prepare("SELECT thumb_asset_id, full_asset_id FROM job_previews WHERE job_id = ?").bind(mJob[1]).first().catch(() => null);
      if (dpMain?.thumb_asset_id) delAssets.push(dpMain.thumb_asset_id);
      if (dpMain?.full_asset_id) delAssets.push(dpMain.full_asset_id);
      const dpItems = await env.DB.prepare("SELECT thumb_asset_id, full_asset_id FROM job_item_previews WHERE job_id = ?").bind(mJob[1]).all().catch(() => ({ results: [] }));
      for (const r of dpItems.results || []) {
        if (r.thumb_asset_id) delAssets.push(r.thumb_asset_id);
        if (r.full_asset_id) delAssets.push(r.full_asset_id);
      }
      await env.DB.batch([
        env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM job_previews WHERE job_id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM job_item_previews WHERE job_id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM jobs WHERE id = ?").bind(mJob[1])
      ]);
      if (delAssets.length > 0) {
        ctx.waitUntil(deleteGithubMediaAssets(env, delAssets));
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/gofile/tokens" && request.method === "GET") {
      const envTok = (env.GOFILE_TOKEN || "").trim();
      const stored = await listStoredGofileTokens(env);
      return withCookie(
        json({
          ok: true,
          envConfigured: Boolean(envTok),
          envPreview: envTok ? maskGofileToken(envTok) : null,
          tokens: stored.map((t) => ({
            id: t.id,
            label: t.label,
            preview: t.preview,
            email: t.email ?? null,
            tier: t.tier ?? null,
            addedAt: t.addedAt
          }))
        }),
        slidingCookie
      );
    }
    if (path === "/api/gofile/tokens" && request.method === "POST") {
      const body = await readJsonBody(request);
      const rawTok = String(body.token || "").trim();
      if (rawTok.length < 12 || rawTok.length > 128 || /\s/.test(rawTok)) {
        return errorJson("Enter a valid Gofile API token.", 400);
      }
      const label = String(body.label || "").trim().slice(0, 48) || "Gofile Account";
      const vRes = await fetch("https://api.gofile.io/accounts/getid", {
        headers: {
          Authorization: `Bearer ${rawTok}`,
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
        }
      }).catch(() => null);
      if (!vRes || !vRes.ok) {
        return errorJson("Gofile rejected this token (invalid or expired). Copy a fresh token from gofile.io \u2192 API.", 400);
      }
      const vj = await vRes.json().catch(() => ({}));
      if (vj.status !== "ok") {
        return errorJson(`Gofile rejected this token (${vj.status || "invalid"}).`, 400);
      }
      let acctEmail = vj.data?.email ? String(vj.data.email).slice(0, 120) : null;
      let acctTier = vj.data?.tier ? String(vj.data.tier).slice(0, 32) : null;
      if ((!acctEmail || !acctTier) && vj.data?.id) {
        const infoRes = await fetch(`https://api.gofile.io/accounts/${encodeURIComponent(vj.data.id)}`, {
          headers: {
            Authorization: `Bearer ${rawTok}`,
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36"
          }
        }).catch(() => null);
        if (infoRes?.ok) {
          const ij = await infoRes.json().catch(() => ({}));
          if (ij.status === "ok") {
            if (ij.data?.email) acctEmail = String(ij.data.email).slice(0, 120);
            if (ij.data?.tier) acctTier = String(ij.data.tier).slice(0, 32);
          }
        }
      }
      const existing = await listStoredGofileTokens(env);
      if (existing.length >= 12) {
        return errorJson("Maximum 12 extra Gofile tokens saved. Remove an old one first.", 400);
      }
      const tokHash = await sha256Hex(rawTok);
      const envTok = (env.GOFILE_TOKEN || "").trim();
      if (envTok && envTok === rawTok || existing.some((x) => x.tokenHash === tokHash)) {
        return errorJson("This Gofile token is already saved.", 409);
      }
      const enc = await encryptPayloadAesGcm({ token: rawTok }, env.PAYLOAD_SECRET);
      const entry = {
        id: randomId("gf"),
        label,
        tokenEnc: enc,
        tokenHash: tokHash,
        preview: maskGofileToken(rawTok),
        email: acctEmail,
        tier: acctTier,
        addedAt: nowIso()
      };
      await saveSettingKey(env, "gofile_tokens", [...existing, entry]);
      return withCookie(
        json({
          ok: true,
          token: {
            id: entry.id,
            label: entry.label,
            preview: entry.preview,
            email: entry.email,
            tier: entry.tier,
            addedAt: entry.addedAt
          }
        }),
        slidingCookie
      );
    }
    const mGfTok = path.match(/^\/api\/gofile\/tokens\/([A-Za-z0-9_-]+)$/);
    if (mGfTok && request.method === "DELETE") {
      const existing = await listStoredGofileTokens(env);
      const next = existing.filter((t) => t.id !== mGfTok[1]);
      await saveSettingKey(env, "gofile_tokens", next);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/bunkr/health" && request.method === "GET") {
      return withCookie(json({ ok: true, health: await bunkrCheck(env) }), slidingCookie);
    }
    if (path === "/api/bunkr/albums" && request.method === "GET") {
      const [rawAlbums, privateIds] = await Promise.all([bunkrListAlbums(env), getPrivateBunkrAlbumIds(env)]);
      const albums = isOwner ? rawAlbums.map((a) => ({ ...a, isPrivate: privateIds.has(String(a.id)) })) : rawAlbums.filter((a) => !privateIds.has(String(a.id)));
      return withCookie(json({ ok: true, albums }), slidingCookie);
    }
    if (path === "/api/bunkr/albums" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body.name?.trim()) return errorJson("Album name is required");
      const album = await bunkrCreateAlbum(env, body.name, body.description || "", Boolean(body.public));
      const markPrivate = isOwner && Boolean(body.isPrivate);
      if (markPrivate) {
        await addPrivateBunkrAlbumId(env, String(album.id)).catch(() => {
        });
      }
      return withCookie(json({ ok: true, album: markPrivate ? { ...album, isPrivate: true } : album }), slidingCookie);
    }
    const mAlbPriv = path.match(/^\/api\/bunkr\/albums\/(\d+)\/privacy$/);
    if (mAlbPriv && request.method === "PATCH") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const body = await readJsonBody(request);
      const privateAlbumIds = await setBunkrAlbumPrivacy(env, mAlbPriv[1], Boolean(body.isPrivate));
      return withCookie(json({ ok: true, id: mAlbPriv[1], isPrivate: Boolean(body.isPrivate), privateAlbumIds }), slidingCookie);
    }
    if (path === "/api/bunkr/uploads" && request.method === "GET") {
      const page = Math.max(0, Number(url.searchParams.get("page") || 0) || 0);
      const data = await bunkrListUploads(env, page);
      if (!isOwner && data.files.length > 0) {
        const privateAlbumIds = await getPrivateBunkrAlbumIds(env);
        const pageUrls = Array.from(new Set(data.files.map((f) => String(f.url || "").trim()).filter(Boolean)));
        const pageNames = Array.from(
          new Set(data.files.map((f) => String(f.original || f.name || "").trim().toLowerCase()).filter(Boolean))
        );
        const privateUrls = /* @__PURE__ */ new Set();
        const sharedUrls = /* @__PURE__ */ new Set();
        const privateSlugs = /* @__PURE__ */ new Set();
        const sharedSlugs = /* @__PURE__ */ new Set();
        const privateNames = /* @__PURE__ */ new Set();
        const sharedNames = /* @__PURE__ */ new Set();
        for (let i = 0; i < pageUrls.length; i += 40) {
          const sl = pageUrls.slice(i, i + 40);
          const ph = sl.map(() => "?").join(",");
          const rows = await env.DB.prepare(
            `SELECT jf.url, j.visibility FROM job_files jf JOIN jobs j ON j.id = jf.job_id WHERE jf.url IN (${ph})`
          ).bind(...sl).all();
          for (const r of rows.results || []) {
            const slug = extractBunkrFileSlug(r.url);
            if (r.visibility === "private") {
              if (r.url) privateUrls.add(r.url);
              if (slug) privateSlugs.add(slug);
            } else {
              if (r.url) sharedUrls.add(r.url);
              if (slug) sharedSlugs.add(slug);
            }
          }
        }
        for (let i = 0; i < pageNames.length; i += 40) {
          const sl = pageNames.slice(i, i + 40);
          const ph = sl.map(() => "?").join(",");
          const rows = await env.DB.prepare(
            `SELECT jf.url, LOWER(jf.file_name) AS fname, LOWER(COALESCE(jf.original_name, '')) AS oname, j.visibility
             FROM job_files jf JOIN jobs j ON j.id = jf.job_id
             WHERE LOWER(jf.file_name) IN (${ph}) OR LOWER(COALESCE(jf.original_name, '')) IN (${ph})`
          ).bind(...sl, ...sl).all();
          for (const r of rows.results || []) {
            const slug = extractBunkrFileSlug(r.url);
            if (r.visibility === "private") {
              if (r.fname) privateNames.add(r.fname);
              if (r.oname) privateNames.add(r.oname);
              if (slug) privateSlugs.add(slug);
            } else {
              if (r.fname) sharedNames.add(r.fname);
              if (r.oname) sharedNames.add(r.oname);
              if (slug) sharedSlugs.add(slug);
            }
          }
        }
        const beforeLen = data.files.length;
        data.files = data.files.filter((f) => {
          if (f.albumid && privateAlbumIds.has(String(f.albumid))) return false;
          const u = String(f.url || "").trim();
          const slug = extractBunkrFileSlug(u);
          const nm = String(f.original || f.name || "").trim().toLowerCase();
          if (u && sharedUrls.has(u)) return true;
          if (u && privateUrls.has(u)) return false;
          if (slug && sharedSlugs.has(slug)) return true;
          if (slug && privateSlugs.has(slug)) return false;
          if (nm && privateNames.has(nm) && !sharedNames.has(nm)) return false;
          return true;
        });
        const hiddenHere = beforeLen - data.files.length;
        if (hiddenHere > 0) {
          data.count = Math.max(data.files.length, data.count - hiddenHere);
        }
      }
      try {
        if (data.files.length > 0) {
          await ensurePreviewTable(env).catch(() => {
          });
          const urlList = Array.from(new Set(data.files.map((f) => String(f.url || "").trim()).filter(Boolean)));
          const nameList = Array.from(
            new Set(data.files.map((f) => String(f.original || f.name || "").trim().toLowerCase()).filter(Boolean))
          );
          const visJoin = isOwner ? "" : "JOIN jobs j ON j.id = jf.job_id AND COALESCE(j.visibility, 'shared') = 'shared'";
          const matchedJobs = /* @__PURE__ */ new Map();
          for (let i = 0; i < urlList.length; i += 40) {
            const sl = urlList.slice(i, i + 40);
            const ph = sl.map(() => "?").join(",");
            const rows = await env.DB.prepare(
              `SELECT jf.job_id, jf.url, jf.file_name FROM job_files jf ${visJoin} WHERE jf.url IN (${ph}) ORDER BY jf.created_at DESC`
            ).bind(...sl).all();
            for (const r of rows.results || []) {
              if (r.url && !matchedJobs.has(r.url)) matchedJobs.set(r.url, { jobId: r.job_id, fileName: r.file_name });
            }
          }
          const byNameJobs = /* @__PURE__ */ new Map();
          for (let i = 0; i < nameList.length; i += 40) {
            const sl = nameList.slice(i, i + 40);
            const ph = sl.map(() => "?").join(",");
            const rows = await env.DB.prepare(
              `SELECT jf.job_id, jf.file_name FROM job_files jf ${visJoin} WHERE LOWER(jf.file_name) IN (${ph}) ORDER BY jf.created_at DESC`
            ).bind(...sl).all();
            for (const r of rows.results || []) {
              const k = String(r.file_name || "").toLowerCase();
              if (k && !byNameJobs.has(k)) byNameJobs.set(k, { jobId: r.job_id, fileName: r.file_name });
            }
          }
          const jIds = Array.from(
            /* @__PURE__ */ new Set([
              ...Array.from(matchedJobs.values()).map((v) => v.jobId),
              ...Array.from(byNameJobs.values()).map((v) => v.jobId)
            ])
          );
          if (jIds.length > 0) {
            const cutIso = previewCutoffIso();
            const jobPrevMap = /* @__PURE__ */ new Map();
            for (let i = 0; i < jIds.length; i += 40) {
              const sl = jIds.slice(i, i + 40);
              const ph = sl.map(() => "?").join(",");
              const pRows = await env.DB.prepare(
                `SELECT job_id, thumb_asset_id, full_asset_id, frames, width, height FROM job_previews
                 WHERE job_id IN (${ph}) AND ((full_asset_id IS NOT NULL AND full_asset_id != '') OR created_at >= ?)`
              ).bind(...sl, cutIso).all();
              for (const pr of pRows.results || []) {
                const [tUrl, fUrl] = await Promise.all([
                  pr.thumb_asset_id ? signMediaAssetUrl(env, pr.thumb_asset_id) : Promise.resolve(null),
                  pr.full_asset_id ? signMediaAssetUrl(env, pr.full_asset_id) : Promise.resolve(null)
                ]);
                jobPrevMap.set(pr.job_id, {
                  thumbUrl: tUrl || `/api/jobs/${encodeURIComponent(pr.job_id)}/preview?size=thumb`,
                  fullUrl: fUrl || `/api/jobs/${encodeURIComponent(pr.job_id)}/preview?size=full`,
                  frames: inferPreviewFrames(pr.frames, pr.width, pr.height)
                });
              }
            }
            for (const f of data.files) {
              const hit = matchedJobs.get(String(f.url || "").trim()) || byNameJobs.get(String(f.original || f.name || "").trim().toLowerCase());
              const pm = hit ? jobPrevMap.get(hit.jobId) : void 0;
              if (pm) {
                f.previewThumbUrl = pm.thumbUrl;
                f.previewFullUrl = pm.fullUrl;
                f.previewFrames = pm.frames;
              }
            }
          }
        }
      } catch {
      }
      return withCookie(json({ ok: true, ...data }), slidingCookie);
    }
    if (path === "/api/bunkr/uploads/delete" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body.id || !Number.isInteger(body.id)) return errorJson("Valid file ID is required");
      await bunkrDeleteFile(env, body.id);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/bunkr/uploads/send-telegram" && request.method === "POST") {
      const body = await readJsonBody(request);
      const checked = await validateTelegramRecipients(env, body.recipients);
      if (!checked.configured) return errorJson("Telegram bot is not configured yet.", 400);
      if (!checked.valid.length) return errorJson("Select at least one Telegram recipient.", 400);
      const vaultVis = isOwner ? body.visibility === "shared" ? "shared" : "private" : "shared";
      const fileUrl = String(body.url || "").trim();
      const fileIdStr = body.fileId !== void 0 && body.fileId !== null ? String(body.fileId).trim() : "";
      if (!/^https?:\/\//i.test(fileUrl) && !/^\d+$/.test(fileIdStr)) {
        return errorJson("Valid Bunkr file URL or ID is required.");
      }
      const sourceUrl = /^https?:\/\//i.test(fileUrl) ? fileUrl : `https://dl.bunkr.cr/file/${fileIdStr}`;
      const title = String(body.fileName || filenameFromUrl(sourceUrl) || "Bunkr File").trim().slice(0, 180);
      const jobId = randomId("j");
      const batchId = randomId("b");
      const ts = nowIso();
      const urlHash = await sha256Hex(sourceUrl);
      const settings = await getAppSettings(env);
      const cfg = {
        ...BASE_ENCODER_CONFIG,
        delivery: "telegram",
        directRelay: true,
        bunkrFileId: /^\d+$/.test(fileIdStr) ? fileIdStr : void 0,
        telegramRecipients: checked.valid,
        customName: title
      };
      const payload = {
        job_id: jobId,
        source_url: sourceUrl,
        source_type: "bunkr",
        title,
        config: cfg,
        delivery: "telegram",
        telegram_recipients: checked.valid,
        album_id: null,
        album_name: body.albumName || null,
        album_url: body.albumUrl || null,
        bunkr_chunk_mb: settings.bunkrChunkMb || 50,
        known_size_bytes: typeof body.sizeBytes === "number" && body.sizeBytes > 0 ? body.sizeBytes : null
      };
      const encPayload = await encryptPayloadAesGcm(payload, env.PAYLOAD_SECRET);
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
           progress_pct, preset_id, preset_name, config_json, album_name, album_url, destination,
           visibility, input_size_bytes, total_files_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'bunkr', 'queued', 'Queued for Telegram...', 0, 'direct-send', 'Direct Send',
                   ?, ?, ?, 'telegram', ?, ?, 1, ?, ?)`
        ).bind(
          jobId,
          batchId,
          title,
          sourceUrl,
          urlHash,
          JSON.stringify(cfg),
          body.albumName || null,
          body.albumUrl || null,
          vaultVis,
          typeof body.sizeBytes === "number" && body.sizeBytes > 0 ? body.sizeBytes : null,
          ts,
          ts
        ),
        env.DB.prepare(
          `INSERT INTO job_payloads (id, kind, payload_enc, fetch_count, created_at)
           VALUES (?, 'job', ?, 0, ?)`
        ).bind(jobId, encPayload, ts)
      ]);
      try {
        await dispatchCompressWorkflow(env, [jobId], 1);
      } catch (err) {
        await env.DB.batch([
          env.DB.prepare("UPDATE jobs SET status = 'failed', stage_label = 'Failed', error_message = ?, updated_at = ? WHERE id = ?").bind(err instanceof Error ? err.message : "Dispatch failed", nowIso(), jobId),
          env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jobId)
        ]);
        return errorJson(err instanceof Error ? err.message : "Failed to start Telegram send runner", 502);
      }
      return withCookie(json({ ok: true, jobId, recipients: checked.valid }), slidingCookie);
    }
    if (path === "/api/telegram/status" && request.method === "GET") {
      if (!isOwner) return errorJson("Owner access required", 403);
      return withCookie(json({ ok: true, status: await getTelegramBotStatus(env, request.url) }), slidingCookie);
    }
    if (path === "/api/telegram/setup" && request.method === "POST") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const res = await registerTelegramWebhook(env, request.url);
      if (!res.ok) return errorJson(res.error || "Webhook setup failed", 400);
      return withCookie(
        json({ ok: true, webhookUrl: res.webhookUrl, status: await getTelegramBotStatus(env, request.url) }),
        slidingCookie
      );
    }
    if (path === "/api/telegram/disconnect" && request.method === "POST") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const res = await deleteTelegramWebhook(env);
      if (!res.ok) return errorJson(res.error || "Webhook disconnect failed", 400);
      return withCookie(json({ ok: true, status: await getTelegramBotStatus(env, request.url) }), slidingCookie);
    }
    if (path === "/api/telegram/test" && request.method === "POST") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const res = await sendTelegramTestPing(env);
      if (!res.ok) return errorJson(res.error || "Failed to send test ping", 400);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/telegram/users" && request.method === "GET") {
      const [users, authCfg, recInfo] = await Promise.all([
        listTelegramAllowedUsers(env),
        getTelegramAuthConfig(env),
        listTelegramRecipients(env)
      ]);
      return withCookie(
        json({
          ok: true,
          users,
          recipients: recInfo.recipients,
          configured: recInfo.configured,
          ownerId: recInfo.ownerId,
          ownerLabel: authCfg.ownerLabel || null,
          ownerUsername: authCfg.ownerUsername || null,
          ownerFirstName: authCfg.ownerFirstName || null,
          allowPasswordLogin: authCfg.allowPasswordLogin
        }),
        slidingCookie
      );
    }
    if (path === "/api/telegram/users" && request.method === "POST") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const body = await readJsonBody(request);
      const res = await addTelegramAllowedUser(env, String(body.id || ""), {
        label: typeof body.label === "string" ? body.label : void 0,
        addedVia: "admin"
      });
      if (!res.ok) return errorJson(res.error || "Could not add Telegram user ID", 400);
      const recInfo = await listTelegramRecipients(env);
      await logActivity(env, {
        level: "info",
        category: "telegram",
        action: "telegram.user_added",
        message: `Added Telegram user ${res.user?.id || body.id}${res.user?.label ? ` (${res.user.label})` : ""}`,
        entityId: res.user?.id || null,
        visibility: "private"
      });
      return withCookie(json({ ok: true, user: res.user, users: res.users, recipients: recInfo.recipients }), slidingCookie);
    }
    if (path === "/api/telegram/users/config" && request.method === "PATCH") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const body = await readJsonBody(request);
      const next = await setTelegramAuthConfig(env, body.allowPasswordLogin !== false);
      return withCookie(json({ ok: true, ...next }), slidingCookie);
    }
    const mTgUser = path.match(/^\/api\/telegram\/users\/(\d{5,16})$/);
    if (mTgUser && request.method === "PATCH") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const body = await readJsonBody(request);
      const res = await renameTelegramUser(env, mTgUser[1], typeof body.label === "string" ? body.label : "");
      if (!res.ok) return errorJson(res.error || "Could not rename Telegram user", 400);
      const recInfo = await listTelegramRecipients(env);
      const nextLabel = res.isOwner ? res.ownerLabel : res.user?.label;
      await logActivity(env, {
        level: "info",
        category: "telegram",
        action: "telegram.user_renamed",
        message: nextLabel ? `Renamed Telegram account ${mTgUser[1]} to "${nextLabel}"` : `Cleared custom label for Telegram account ${mTgUser[1]}`,
        entityId: mTgUser[1],
        visibility: "private"
      });
      return withCookie(
        json({
          ok: true,
          isOwner: Boolean(res.isOwner),
          ownerLabel: res.ownerLabel ?? null,
          user: res.user ?? null,
          users: res.users,
          recipients: recInfo.recipients
        }),
        slidingCookie
      );
    }
    if (mTgUser && request.method === "DELETE") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const res = await removeTelegramAllowedUser(env, mTgUser[1]);
      if (!res.ok) return errorJson(res.error || "Could not remove user", 400);
      const recInfo = await listTelegramRecipients(env);
      return withCookie(json({ ok: true, removed: res.removed, users: res.users, recipients: recInfo.recipients }), slidingCookie);
    }
    if (path === "/api/telegram/inbox" && request.method === "GET") {
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || void 0 : void 0;
      return withCookie(json({ ok: true, items: await listTelegramInbox(env, { excludeChatId }) }), slidingCookie);
    }
    if (path === "/api/telegram/inbox" && request.method === "DELETE") {
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || void 0 : void 0;
      const cleared = await clearTelegramInbox(env, { excludeChatId });
      return withCookie(json({ ok: true, cleared }), slidingCookie);
    }
    if (path === "/api/telegram/inbox/start" && request.method === "POST") {
      const body = await readJsonBody(request);
      const config = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      const inboxDelivery = config.delivery === "telegram" || config.delivery === "both" ? config.delivery : "bunkr";
      if (inboxDelivery === "telegram" || inboxDelivery === "both") {
        const checked = await validateTelegramRecipients(env, config.telegramRecipients || []);
        if (!checked.configured) {
          return errorJson("Telegram bot is not configured yet.", 400);
        }
        if (!checked.valid.length) {
          return errorJson("Select at least one Telegram recipient before starting Telegram delivery.", 400);
        }
        config.telegramRecipients = checked.valid;
      } else {
        delete config.telegramRecipients;
      }
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || void 0 : void 0;
      const inboxVis = isOwner ? body.visibility === "shared" ? "shared" : "private" : "shared";
      const customPresets = await listCustomPresets(env);
      const presetId = body.presetId || "custom";
      const presetObj = BUILTIN_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      const presetName = body.presetName || presetObj?.name || "Custom";
      const launched = await dispatchTelegramInbox(env, {
        itemIds: body.itemIds,
        presetId,
        presetName,
        config,
        albumMode: body.albumMode || "none",
        albumId: body.albumId || null,
        albumName: body.albumName || null,
        albumUrl: body.albumUrl || null,
        newAlbumName: body.newAlbumName || null,
        newAlbumPublic: Boolean(body.newAlbumPublic),
        maxParallel: Number(body.maxParallel || MAX_PARALLEL_RUNNERS),
        cookies: body.cookies,
        rememberCreatedAlbumInBot: false,
        excludeChatId,
        isOwner,
        visibility: inboxVis
      });
      return withCookie(json({ ok: true, ...launched }), slidingCookie);
    }
    const mTgItem = path.match(/^\/api\/telegram\/inbox\/([A-Za-z0-9_-]+)$/);
    if (mTgItem && request.method === "PATCH") {
      const body = await readJsonBody(request);
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || void 0 : void 0;
      const ok = await renameTelegramInboxItem(env, mTgItem[1], String(body.customName || ""), { excludeChatId });
      if (!ok) return errorJson("Inbox item not found", 404);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (mTgItem && request.method === "DELETE") {
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || void 0 : void 0;
      const ok = await removeTelegramInboxItem(env, mTgItem[1], { excludeChatId });
      if (!ok) return errorJson("Inbox item not found", 404);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/seedbox/status" && request.method === "GET") {
      const appSettings = await getAppSettings(env);
      const health = await getSeedboxHealth(env, { timeoutMs: 5e3, settings: appSettings });
      return withCookie(json({ ok: true, health }), slidingCookie);
    }
    if (path === "/api/seedbox/privacy" && request.method === "POST") {
      const body = await readJsonBody(request);
      const dht = Boolean(body.dht);
      const pex = Boolean(body.pex);
      const lsd = Boolean(body.lsd);
      const res = await setSeedboxPrivacy(env, { dht, pex, lsd });
      if (!res.ok) return errorJson(res.error || "Could not update Seedbox privacy settings", 502);
      await logActivity(env, {
        level: "ok",
        category: "seedbox",
        action: "seedbox.privacy_updated",
        message: `Updated Seedbox privacy (DHT=${res.dht ? "ON" : "OFF"}, PeX=${res.pex ? "ON" : "OFF"}, LSD=${res.lsd ? "ON" : "OFF"})`,
        details: { dht: res.dht, pex: res.pex, lsd: res.lsd }
      });
      const appSettings = await getAppSettings(env);
      const health = await getSeedboxHealth(env, { timeoutMs: 5e3, settings: appSettings });
      return withCookie(json({ ok: true, dht: res.dht, pex: res.pex, lsd: res.lsd, health }), slidingCookie);
    }
    if (path === "/api/seedbox/torrents" && request.method === "GET") {
      const appSettings = await getAppSettings(env);
      const health = await getSeedboxHealth(env, { timeoutMs: 5e3, settings: appSettings });
      if (!health.ok) {
        return withCookie(json({ ok: true, health, torrents: [] }), slidingCookie);
      }
      const torrents = await listSeedboxTorrents(env, 8e3);
      return withCookie(json({ ok: true, health, torrents }), slidingCookie);
    }
    const mSbFiles = path.match(/^\/api\/seedbox\/torrents\/([a-fA-F0-9]{32,64})\/files$/);
    if (mSbFiles && request.method === "GET") {
      const appSettings = await getAppSettings(env);
      if (appSettings.seedboxEnabled === false || !getSeedboxConfig(env)) {
        return errorJson("Seedbox is not available", 503);
      }
      const res = await getSeedboxTorrentFiles(env, mSbFiles[1]);
      if (!res) return errorJson("Torrent not found on Seedbox", 404);
      const hist = await annotateTorrentFilesWithHistory(env, res.torrent.hash, res.files, isOwner);
      return withCookie(
        json({
          ok: true,
          torrent: res.torrent,
          files: hist.files,
          already_done_count: hist.alreadyDoneCount
        }),
        slidingCookie
      );
    }
    const mSbDel = path.match(/^\/api\/seedbox\/torrents\/([a-fA-F0-9]{32,64})$/);
    if (mSbDel && request.method === "DELETE") {
      const cleanHash = mSbDel[1].toLowerCase();
      const forceDel = url.searchParams.get("force") === "1";
      if (!forceDel) {
        const activeRow = await env.DB.prepare(
          `SELECT COUNT(*) AS n FROM jobs
           WHERE status NOT IN ('completed','failed','cancelled')
             AND INSTR(LOWER(config_json), ?) > 0`
        ).bind(cleanHash).first();
        if (Number(activeRow?.n || 0) > 0) {
          return errorJson("Cannot delete torrent while an active Squash runner is pulling from it.", 409);
        }
      }
      const del = await deleteSeedboxTorrent(env, cleanHash, true);
      if (!del.ok) return errorJson(del.error || "Delete failed", 502);
      await logActivity(env, {
        level: "info",
        category: "seedbox",
        action: "seedbox.delete",
        message: `Deleted torrent (${cleanHash.slice(0, 10)}) from Seedbox`,
        entityId: cleanHash
      });
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/logs" && request.method === "GET") {
      const data = await listActivityLogs(env, {
        category: url.searchParams.get("category") || "all",
        level: url.searchParams.get("level") || "all",
        q: url.searchParams.get("q") || "",
        limit: Number(url.searchParams.get("limit") || 120),
        allowPrivate: isOwner
      });
      return withCookie(json({ ok: true, ...data }), slidingCookie);
    }
    if (path === "/api/logs" && request.method === "DELETE") {
      const deleted = await clearActivityLogs(env, isOwner);
      return withCookie(json({ ok: true, deleted }), slidingCookie);
    }
    if (path === "/api/actions/purge" && request.method === "POST") {
      if (!isOwner) return errorJson("Owner access required", 403);
      const raw = await request.text().catch(() => "");
      const parsed = raw.trim() ? safeJsonParse(raw, {}) : {};
      const maxAgeHours = typeof parsed.maxAgeHours === "number" && Number.isFinite(parsed.maxAgeHours) && parsed.maxAgeHours >= 0 ? Math.min(24 * 365, parsed.maxAgeHours) : 0;
      const result = await purgeCompletedWorkflowRuns(env, { maxAgeHours, limit: 50 });
      if (result.deleted === 0 && result.failed > 0) {
        return errorJson(
          `GitHub rejected deleting workflow runs (HTTP ${result.firstErrorStatus || "error"}). Check GITHUB_TOKEN Actions write permission.`,
          502
        );
      }
      if (result.remaining === 0) {
        await saveSettingKey(env, "last_run_purge_at", nowIso()).catch(() => {
        });
        lastRunSweepMemMs = Date.now();
      }
      await logActivity(env, {
        level: "info",
        category: "github",
        action: "github.runs_purged",
        message: `Cleaned ${result.deleted} finished GitHub Actions run${result.deleted === 1 ? "" : "s"}`,
        visibility: "private",
        details: { deleted: result.deleted, remaining: result.remaining, failed: result.failed }
      });
      return withCookie(json({ ok: true, ...result }), slidingCookie);
    }
    if (path === "/api/health/system" && request.method === "GET") {
      await maybeAutoPurgeOldRuns(env).catch(() => {
      });
      const appSettings = await getAppSettings(env);
      const [bunkrHealth, repoInfo, recentRuns, seedboxHealth, stats] = await Promise.all([
        bunkrCheck(env),
        getRepoInfo(env),
        isOwner ? listRecentRuns(env, 8) : Promise.resolve([]),
        getSeedboxHealth(env, { timeoutMs: 6e3, settings: appSettings }),
        getDashboardStats(env, appSettings.monthlyMinuteBudget, isOwner ? "all" : "shared")
      ]);
      return withCookie(json({ ok: true, bunkrHealth, repoInfo, recentRuns, seedboxHealth, stats }), slidingCookie);
    }
    return errorJson("API endpoint not found", 404);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal server error";
    return errorJson(msg, 500);
  }
};

// functions/_lib/d1-rest.ts
var RestPreparedStatement = class _RestPreparedStatement {
  adapter;
  sql;
  params = [];
  constructor(adapter, sql, params = []) {
    this.adapter = adapter;
    this.sql = sql;
    this.params = params;
  }
  bind(...values) {
    const normalized = values.map((v) => v === void 0 ? null : v);
    return new _RestPreparedStatement(this.adapter, this.sql, normalized);
  }
  toSpec() {
    return { sql: this.sql, params: this.params };
  }
  async first(colName) {
    const res = await this.adapter.execOne(this.sql, this.params);
    const row = res.results?.[0];
    if (!row) return null;
    if (colName) return row[colName] ?? null;
    return row;
  }
  async all() {
    const res = await this.adapter.execOne(this.sql, this.params);
    return {
      results: res.results || [],
      success: Boolean(res.success),
      meta: res.meta || {}
    };
  }
  async run() {
    const res = await this.adapter.execOne(this.sql, this.params);
    return {
      results: res.results || [],
      success: Boolean(res.success),
      meta: res.meta || {}
    };
  }
};
var D1RestClient = class {
  endpoint;
  headers;
  constructor(cfg) {
    this.endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfg.accountId)}/d1/database/${encodeURIComponent(cfg.databaseId)}/query`;
    this.headers = { "Content-Type": "application/json" };
    if (cfg.apiToken?.trim()) {
      this.headers.Authorization = `Bearer ${cfg.apiToken.trim()}`;
    } else if (cfg.email?.trim() && cfg.apiKey?.trim()) {
      this.headers["X-Auth-Email"] = cfg.email.trim();
      this.headers["X-Auth-Key"] = cfg.apiKey.trim();
    } else {
      throw new Error("D1 REST adapter requires CLOUDFLARE_API_TOKEN or CLOUDFLARE_EMAIL + CLOUDFLARE_API_KEY");
    }
  }
  async post(payload) {
    const resp = await fetch(this.endpoint, {
      method: "POST",
      headers: this.headers,
      body: JSON.stringify(payload)
    });
    const text = await resp.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`D1 REST HTTP ${resp.status}: ${text.slice(0, 200)}`);
    }
    if (!resp.ok || !data.success) {
      const msg = data.errors?.map((e) => e.message).filter(Boolean).join("; ") || `HTTP ${resp.status}`;
      throw new Error(`D1 REST error: ${msg}`);
    }
    return data.result || [];
  }
  async execOne(sql, params) {
    const body = params.length > 0 ? { sql, params } : { sql };
    const results = await this.post(body);
    return results[0] || { results: [], success: true, meta: {} };
  }
  prepare(sql) {
    return new RestPreparedStatement(this, sql);
  }
  async batch(statements) {
    if (!statements.length) return [];
    const batch = statements.map((st) => {
      const spec = st.toSpec();
      return spec.params.length > 0 ? { sql: spec.sql, params: spec.params } : { sql: spec.sql };
    });
    return this.post({ batch });
  }
};
function createD1RestDatabase(cfg) {
  const client = new D1RestClient(cfg);
  return client;
}

// functions/_lib/vercel-entry.ts
var SQUASH_BUILD_ID = true ? "deedc2e9f684" : "";
var VERCEL_CTX_SYMBOL = Symbol.for("@vercel/request-context");
function getVercelWaitUntil() {
  const holder = globalThis[VERCEL_CTX_SYMBOL];
  const reqCtx = holder?.get?.();
  return typeof reqCtx?.waitUntil === "function" ? reqCtx.waitUntil.bind(reqCtx) : null;
}
var maxDuration = 30;
var cachedDb = null;
function getEnv() {
  const e = process.env;
  if (!cachedDb) {
    const accountId = (e.CLOUDFLARE_ACCOUNT_ID || "").trim();
    const databaseId = (e.D1_DATABASE_ID || "").trim();
    if (!accountId || !databaseId) {
      throw new Error("Missing CLOUDFLARE_ACCOUNT_ID or D1_DATABASE_ID environment variables");
    }
    cachedDb = createD1RestDatabase({
      accountId,
      databaseId,
      apiToken: e.CLOUDFLARE_API_TOKEN,
      email: e.CLOUDFLARE_EMAIL,
      apiKey: e.CLOUDFLARE_API_KEY
    });
  }
  return {
    DB: cachedDb,
    GITHUB_OWNER: (e.GITHUB_OWNER || "bankbunk").trim(),
    GITHUB_REPO: (e.GITHUB_REPO || "squashvid").trim(),
    GITHUB_BRANCH: (e.GITHUB_BRANCH || "main").trim(),
    APP_NAME: (e.APP_NAME || "Squash").trim(),
    GITHUB_TOKEN: (e.GITHUB_TOKEN || "").trim(),
    BUNKR_TOKEN: (e.BUNKR_TOKEN || "").trim(),
    GOFILE_TOKEN: (e.GOFILE_TOKEN || "").trim() || void 0,
    TG_BOT_TOKEN: (e.TG_BOT_TOKEN || "").trim() || void 0,
    TG_OWNER_ID: (e.TG_OWNER_ID || "").trim() || void 0,
    TG_WEBHOOK_SECRET: (e.TG_WEBHOOK_SECRET || "").trim() || void 0,
    APP_BASE_URL: (e.APP_BASE_URL || "").trim() || void 0,
    EDGE_WORKER_URL: (e.EDGE_WORKER_URL || "").trim() || void 0,
    MEDIA_GITHUB_REPO: (e.MEDIA_GITHUB_REPO || "").trim() || void 0,
    MEDIA_GITHUB_TOKEN: (e.MEDIA_GITHUB_TOKEN || "").trim() || void 0,
    PAYLOAD_SECRET: (e.PAYLOAD_SECRET || "").trim(),
    WEBHOOK_SECRET: (e.WEBHOOK_SECRET || "").trim(),
    SESSION_SECRET: (e.SESSION_SECRET || "").trim(),
    APP_PASSWORD_HASH: (e.APP_PASSWORD_HASH || "").trim(),
    OWNER_PASSWORD_HASH: (e.OWNER_PASSWORD_HASH || "").trim() || void 0,
    SEEDBOX_QBT_URL: (e.SEEDBOX_QBT_URL || "").trim() || void 0,
    SEEDBOX_QBT_USER: (e.SEEDBOX_QBT_USER || "").trim() || void 0,
    SEEDBOX_QBT_PASS: (e.SEEDBOX_QBT_PASS || "").trim() || void 0,
    SEEDBOX_HTTP_URL: (e.SEEDBOX_HTTP_URL || "").trim() || void 0,
    SEEDBOX_HTTP_USER: (e.SEEDBOX_HTTP_USER || "").trim() || void 0,
    SEEDBOX_HTTP_PASS: (e.SEEDBOX_HTTP_PASS || "").trim() || void 0,
    SEEDBOX_FTP_HOST: (e.SEEDBOX_FTP_HOST || "").trim() || void 0,
    SEEDBOX_FTP_PORT: (e.SEEDBOX_FTP_PORT || "").trim() || void 0,
    SEEDBOX_FTP_USER: (e.SEEDBOX_FTP_USER || "").trim() || void 0,
    SEEDBOX_FTP_PASS: (e.SEEDBOX_FTP_PASS || "").trim() || void 0,
    SEEDBOX_ROOT_STRIP: (e.SEEDBOX_ROOT_STRIP || "").trim() || void 0,
    SEEDBOX_TOTAL_DISK_GB: (e.SEEDBOX_TOTAL_DISK_GB || "").trim() || void 0,
    SEEDBOX_LABEL: (e.SEEDBOX_LABEL || "").trim() || void 0
  };
}
function normalizeRewrittenRequest(request) {
  const url = new URL(request.url);
  const routeParam = url.searchParams.get("__route");
  if (routeParam === null) return request;
  url.searchParams.delete("__route");
  if (url.pathname === "/api/index" || url.pathname === "/api/index.mjs" || url.pathname === "/api") {
    const clean = routeParam.replace(/^\/+/, "");
    url.pathname = `/api/${clean}`;
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const init = {
    method: request.method,
    headers: request.headers
  };
  if (hasBody && request.body) {
    init.body = request.body;
    init.duplex = "half";
  }
  return new Request(url.toString(), init);
}
var vercel_entry_default = {
  async fetch(request) {
    const bgTasks = [];
    let env;
    try {
      env = getEnv();
    } catch (err) {
      return new Response(
        JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Server misconfigured" }),
        { status: 500, headers: { "Content-Type": "application/json; charset=utf-8" } }
      );
    }
    const req = normalizeRewrittenRequest(request);
    const nativeWaitUntil = getVercelWaitUntil();
    const ctx = {
      request: req,
      env,
      params: {},
      data: {},
      functionPath: new URL(req.url).pathname,
      waitUntil(promise) {
        const safe = promise.catch(() => {
        });
        if (nativeWaitUntil) {
          nativeWaitUntil(safe);
        } else {
          bgTasks.push(safe);
        }
      },
      passThroughOnException() {
      },
      next: async () => new Response("Not Found", { status: 404 })
    };
    const response = await onRequest(ctx);
    if (!nativeWaitUntil && bgTasks.length > 0) {
      await Promise.race([
        Promise.allSettled(bgTasks),
        new Promise((r) => setTimeout(r, 12e3))
      ]);
    }
    if (SQUASH_BUILD_ID) {
      const headers = new Headers(response.headers);
      headers.set("X-Squash-Build", SQUASH_BUILD_ID);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
      });
    }
    return response;
  }
};
export {
  vercel_entry_default as default,
  maxDuration
};
