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
async function createSessionToken(sessionVersion, secret) {
  const now = Math.floor(Date.now() / 1e3);
  const payload = { v: sessionVersion, iat: now, exp: now + TOKEN_TTL_SEC };
  const body = toBase64Url(te.encode(JSON.stringify(payload)));
  const sig = await hmacSha256Hex(secret, body);
  return `${body}.${sig}`;
}
async function verifySessionToken(token, expectedVersion, secret) {
  if (!token || !token.includes(".")) return { valid: false, needsRefresh: false };
  const [body, sig] = token.split(".", 2);
  if (!body || !sig) return { valid: false, needsRefresh: false };
  const expectedSig = await hmacSha256Hex(secret, body);
  if (!timingSafeEqualStr(sig, expectedSig)) return { valid: false, needsRefresh: false };
  try {
    const parsed = JSON.parse(td.decode(fromBase64Url(body)));
    const now = Math.floor(Date.now() / 1e3);
    if (parsed.v !== expectedVersion) return { valid: false, needsRefresh: false };
    if (typeof parsed.exp !== "number" || parsed.exp < now) return { valid: false, needsRefresh: false };
    const needsRefresh = now - (parsed.iat || 0) >= 86400;
    return { valid: true, needsRefresh };
  } catch {
    return { valid: false, needsRefresh: false };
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
async function bunkrCheck(env) {
  try {
    const [checkRes, nodeRes] = await Promise.all([
      fetch(`${BUNKR_API}/check`, { headers: bunkrHeaders(env.BUNKR_TOKEN) }),
      fetch(`${BUNKR_API}/node`, { headers: bunkrHeaders(env.BUNKR_TOKEN) })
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
  const res = await fetch(`${BUNKR_API}/albums`, { headers: bunkrHeaders(env.BUNKR_TOKEN) });
  if (!res.ok) throw new Error(`Bunkr albums HTTP ${res.status}`);
  const data = await res.json();
  const domain = (data.homeDomain || "https://bunkr.cr").replace(/\/$/, "");
  return (data.albums || []).map((a) => ({
    ...a,
    url: `${domain}/a/${a.identifier}`
  }));
}
async function bunkrCreateAlbum(env, name, description = "", isPublic = false) {
  const res = await fetch(`${BUNKR_API}/albums`, {
    method: "POST",
    headers: bunkrHeaders(env.BUNKR_TOKEN, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      name: name.trim().slice(0, 120),
      description: description.trim().slice(0, 300),
      public: isPublic
    })
  });
  if (!res.ok) throw new Error(`Create album failed (HTTP ${res.status})`);
  const data = await res.json();
  if (!data.success || !data.id) {
    throw new Error(data.description || "Bunkr rejected album creation");
  }
  const albums = await bunkrListAlbums(env);
  const created = albums.find((a) => a.id === data.id);
  if (created) return created;
  return {
    id: data.id,
    name: name.trim(),
    identifier: "",
    public: isPublic,
    description,
    uploads: 0,
    size: 0,
    url: "https://dash.bunkr.cr/dashboard"
  };
}
async function bunkrListUploads(env, page = 0) {
  const res = await fetch(`${BUNKR_API}/uploads/${Math.max(0, page)}`, {
    headers: bunkrHeaders(env.BUNKR_TOKEN)
  });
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
  const res = await fetch(`${BUNKR_API}/uploads/delete`, {
    method: "POST",
    headers: bunkrHeaders(env.BUNKR_TOKEN, { "Content-Type": "application/json" }),
    body: JSON.stringify({ id: fileId })
  });
  if (res.ok) {
    const j = await res.json().catch(() => ({}));
    if (j.success !== false) return;
    throw new Error(j.description || "Delete failed");
  }
  throw new Error(`Bunkr delete returned HTTP ${res.status}`);
}

// shared/presets.ts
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
  sourceOverride: "auto"
};
var BUILTIN_PRESETS = [
  {
    id: "asmr-av1-essential",
    name: "ASMR AV1 Essential",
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
    name: "ASMR AV1 Tiny",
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
    name: "ASMR HEVC CRF",
    description: "10-bit HEVC (libx265) CRF 28 with dark-scene bias (aq-mode=3) + untouched audio. Best for older iPhones (14 & below).",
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
    id: "asmr-950k-match",
    name: "ASMR 950k (PC+)",
    description: "Matches your HandBrake 950 kbps \xB7 30 fps baseline using 2-pass 10-bit software HEVC for much sharper dark scenes.",
    badge: "PC Match",
    estLabel: "~490 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "abr",
      bitrateKbps: 950,
      twoPass: true,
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
    id: "universal-h264",
    name: "Universal H.264",
    description: "8-bit H.264 MP4 +faststart. Guaranteed native playback in every browser, TV, and Bunkr preview player.",
    badge: "Compatible",
    estLabel: "~520\u2013800 MB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx264",
      bitDepth: 8,
      rateControl: "crf",
      crf: 24,
      encoderPreset: "medium",
      aqDarkBias: false,
      maxResolution: "1080",
      maxFps: "30",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 192,
      container: "mp4"
    }
  },
  {
    id: "high-fidelity",
    name: "High Fidelity",
    description: "Near-transparent 10-bit HEVC CRF 22, original resolution & FPS, high-bitrate stereo audio for favorites.",
    badge: "Archive",
    estLabel: "~0.9\u20131.4 GB/hr",
    builtIn: true,
    config: {
      ...BASE_ENCODER_CONFIG,
      videoCodec: "libx265",
      bitDepth: 10,
      rateControl: "crf",
      crf: 22,
      encoderPreset: "medium",
      aqDarkBias: true,
      maxResolution: "source",
      maxFps: "source",
      fpsMode: "peak",
      audioCodec: "copy",
      audioBitrateKbps: 256,
      container: "mp4"
    }
  },
  {
    id: "mobile-720p",
    name: "Mobile 720p",
    description: "Compact 720p 30 fps HEVC 10-bit with crisp stereo audio \u2014 great for phone storage & fast downloads.",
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
    description: "Strips video completely for pure ASMR listening. Converts in seconds with minimal Actions minutes.",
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
  maxParallel: 3,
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
  telegramChatId: ""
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
async function dispatchCompressWorkflow(env, jobIds, maxParallel) {
  const clamped = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(maxParallel || 3)));
  const matrix = { include: jobIds.map((job_id) => ({ job_id })) };
  const res = await fetch(`${repoBase(env)}/actions/workflows/compress.yml/dispatches`, {
    method: "POST",
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || "main",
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
}
async function dispatchInspectWorkflow(env, inspectionId) {
  const res = await fetch(`${repoBase(env)}/actions/workflows/inspect.yml/dispatches`, {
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
async function cancelWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}/cancel`, {
    method: "POST",
    headers: ghHeaders(env)
  });
  return res.status === 202 || res.ok;
}
async function deleteWorkflowRun(env, runId) {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, {
    method: "DELETE",
    headers: ghHeaders(env)
  });
  return { ok: res.status === 204 || res.status === 404 || res.ok, status: res.status };
}
async function deleteReleaseByTag(env, tag) {
  const getRes = await fetch(`${repoBase(env)}/releases/tags/${encodeURIComponent(tag)}`, {
    headers: ghHeaders(env)
  });
  if (getRes.ok) {
    const rel = await getRes.json();
    await fetch(`${repoBase(env)}/releases/${rel.id}`, {
      method: "DELETE",
      headers: ghHeaders(env)
    });
  }
  await fetch(`${repoBase(env)}/git/refs/tags/${encodeURIComponent(tag)}`, {
    method: "DELETE",
    headers: ghHeaders(env)
  });
}
async function getRepoInfo(env) {
  try {
    const res = await fetch(repoBase(env), { headers: ghHeaders(env) });
    if (!res.ok) {
      return {
        fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
        isPrivate: true,
        defaultBranch: env.GITHUB_BRANCH || "main",
        runnerSpec: "2 vCPU \xB7 8 GB RAM",
        ok: false,
        error: `HTTP ${res.status}`
      };
    }
    const r = await res.json();
    return {
      fullName: r.full_name,
      isPrivate: Boolean(r.private),
      defaultBranch: r.default_branch,
      runnerSpec: r.private ? "2 vCPU \xB7 8 GB RAM (Private)" : "4 vCPU \xB7 16 GB RAM (Public)",
      ok: true
    };
  } catch (err) {
    return {
      fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
      isPrivate: true,
      defaultBranch: env.GITHUB_BRANCH || "main",
      runnerSpec: "2 vCPU \xB7 8 GB RAM",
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

// functions/_lib/db.ts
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
async function getAppSettings(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'app_settings'").first();
  if (!row) return { ...DEFAULT_APP_SETTINGS };
  return { ...DEFAULT_APP_SETTINGS, ...safeJsonParse(row.value_json, {}) };
}
async function getComposerState(env) {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'composer_state'").first();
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
function hydrateJobRow(row, files) {
  return {
    id: String(row.id),
    batch_id: row.batch_id ?? null,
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
    preset_id: String(row.preset_id || "asmr-smart-crf"),
    preset_name: String(row.preset_name || "ASMR Smart CRF"),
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
    destination: row.destination === "github_release" ? "github_release" : "bunkr",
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
    files
  };
}
async function getDashboardStats(env, budget = 2e3) {
  const monthPrefix = (/* @__PURE__ */ new Date()).toISOString().slice(0, 7);
  const agg = await env.DB.prepare(
    `SELECT
      COUNT(*) AS total_jobs,
      SUM(CASE WHEN status NOT IN ('completed','failed','cancelled') THEN 1 ELSE 0 END) AS active_jobs,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_jobs,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_jobs,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(input_size_bytes, 0) ELSE 0 END) AS total_in,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(output_size_bytes, 0) ELSE 0 END) AS total_out
     FROM jobs`
  ).first();
  const minAgg = await env.DB.prepare(
    `SELECT COALESCE(SUM(CAST((COALESCE(gh_duration_sec, 0) + 59) / 60 AS INTEGER)), 0) AS mins
     FROM jobs
     WHERE created_at LIKE ? AND gh_duration_sec IS NOT NULL AND gh_duration_sec > 0`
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
async function sendCompletionNotifications(settings, summary) {
  const fmtMb = (b) => b && b > 0 ? `${(b / 1e6).toFixed(1)} MB` : "?";
  const isOk = summary.status === "completed";
  const pct = summary.inputBytes && summary.outputBytes && summary.inputBytes > 0 ? ` (-${((summary.inputBytes - summary.outputBytes) / summary.inputBytes * 100).toFixed(1)}%)` : "";
  const line = isOk ? `\u2705 **Compressed:** ${summary.title}
${fmtMb(summary.inputBytes)} \u2192 ${fmtMb(summary.outputBytes)}${pct} \xB7 ${summary.fileCount || 1} file(s)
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
  if (settings.telegramBotToken && settings.telegramChatId) {
    tasks.push(
      fetch(`https://api.telegram.org/bot${settings.telegramBotToken.trim()}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: settings.telegramChatId.trim(),
          text: line.replace(/\*\*/g, ""),
          disable_web_page_preview: true
        })
      }).catch(() => {
      })
    );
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
function getExt(name) {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}
function parseTorrentBytes(bytes) {
  const [root] = parseAt(bytes, 0);
  if (!root || typeof root !== "object" || Array.isArray(root) || root instanceof Uint8Array) {
    throw new Error("Torrent root is not a dictionary");
  }
  const info = root.info;
  if (!info || typeof info !== "object" || Array.isArray(info) || info instanceof Uint8Array) {
    throw new Error("Missing torrent info dictionary");
  }
  const nameRaw = info["name.utf-8"] ?? info.name;
  const rootName = nameRaw instanceof Uint8Array ? bytesToString(nameRaw) : "Torrent";
  const files = [];
  let totalSizeBytes = 0;
  if (Array.isArray(info.files)) {
    info.files.forEach((entry, idx) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) || entry instanceof Uint8Array) return;
      const len = typeof entry.length === "number" ? entry.length : 0;
      const pathArr = Array.isArray(entry["path.utf-8"]) ? entry["path.utf-8"] : Array.isArray(entry.path) ? entry.path : [];
      const parts = pathArr.filter((p) => p instanceof Uint8Array).map(bytesToString);
      if (parts.some((p) => p.startsWith("_____padding_file_"))) return;
      const relPath = parts.join("/") || `file_${idx + 1}`;
      const name = parts[parts.length - 1] || relPath;
      const ext = getExt(name);
      totalSizeBytes += len;
      files.push({
        id: String(idx + 1),
        name,
        path: `${rootName}/${relPath}`,
        sizeBytes: len,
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
      sizeBytes: len,
      isVideo: VIDEO_EXTENSIONS.has(ext),
      ext
    });
  }
  return { name: rootName, totalSizeBytes, files };
}

// functions/_lib/preflight.ts
var GIB = 1024 ** 3;
var DEFAULT_FREE_BYTES = 14 * GIB;
var MAX_RUNNER_INPUT_BYTES = 58 * GIB;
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
function getExt2(pathStr) {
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
  if (/(^|\.)bunkr[a-z]*\.[a-z]{2,}$/.test(host)) return "bunkr";
  if (path.endsWith(".tar.gz") || path.endsWith(".tar.xz") || path.endsWith(".tar.bz2") || ARCHIVE_EXTENSIONS.has(getExt2(path))) {
    return "archive";
  }
  if (VIDEO_EXTENSIONS.has(getExt2(path))) return "direct";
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
  const req = isArchive ? sizeBytes * 2.4 + 2.5 * GIB : sizeBytes + Math.min(sizeBytes, 2.5 * GIB) + 2.5 * GIB;
  return {
    needsDiskCleanup: req > DEFAULT_FREE_BYTES,
    exceedsRunnerDisk: sizeBytes > MAX_RUNNER_INPUT_BYTES
  };
}
async function findDuplicate(env, normalizedUrl) {
  const hash = await sha256Hex(normalizedUrl);
  const row = await env.DB.prepare(
    `SELECT j.id, j.title, j.completed_at, j.preset_name, j.album_url,
            (SELECT f.url FROM job_files f WHERE f.job_id = j.id ORDER BY f.part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.source_url_hash = ? AND j.status = 'completed'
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
  const duplicateJob = await findDuplicate(env, trimmed);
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
    return {
      url: rawUrl,
      normalizedUrl: trimmed,
      sourceType: "magnet",
      status: "unverified",
      filename: dn,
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
  const gofileToken = (env.GOFILE_TOKEN || "").trim();
  if (gofileToken) {
    try {
      const pu = new URL(trimmed);
      const ph = pu.hostname.toLowerCase();
      if ((ph === "gofile.io" || ph.endsWith(".gofile.io")) && pu.pathname.toLowerCase().startsWith("/download/")) {
        const curCookie = reqHeaders.Cookie || "";
        if (!/(^|;\s*)accountToken=/i.test(curCookie)) {
          reqHeaders.Cookie = curCookie ? `${curCookie}; accountToken=${gofileToken}` : `accountToken=${gofileToken}`;
        }
        if (!reqHeaders.Referer) reqHeaders.Referer = "https://gofile.io/";
      }
    } catch {
    }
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
          const isArc2 = ARCHIVE_EXTENSIONS.has(getExt2(info.name || ""));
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
            const ext = getExt2(f.name);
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
        const token = gofileToken;
        if (!token) {
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "error",
            httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: "Gofile /d/ folder API requires a Premium GOFILE_TOKEN. Paste direct *.gofile.io/download/... link(s) instead.",
            duplicateJob
          };
        }
        const cRes = await fetchWithTimeout(`https://api.gofile.io/contents/${m[1]}`, {
          headers: { Authorization: `Bearer ${token}`, "User-Agent": DEFAULT_UA }
        });
        const cj = await cRes.json().catch(() => ({}));
        if (cj.status === "error-notPremium" || cRes.status === 401) {
          return {
            url: rawUrl,
            normalizedUrl: trimmed,
            sourceType,
            status: "error",
            httpStatus: 401,
            filename: filenameFromUrl(trimmed),
            message: "Gofile /d/ folder listing requires a Premium plan (error-notPremium). Paste direct *.gofile.io/download/... file link(s) \u2014 your Gofile token is applied automatically.",
            duplicateJob
          };
        }
        if (cj.status === "error-notFound" || cRes.status === 404) {
          return { url: rawUrl, normalizedUrl: trimmed, sourceType, status: "error", httpStatus: 404, message: "Gofile folder not found or expired", duplicateJob };
        }
        if (cRes.ok && cj.status === "ok" && cj.data) {
          const entries = Object.values(cj.data.children || {}).filter((c) => c.type === "file");
          const files = entries.map((c, i) => {
            const name = c.name || `file_${i + 1}`;
            const ext = getExt2(name);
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
        return {
          url: rawUrl,
          normalizedUrl: trimmed,
          sourceType,
          status: "unverified",
          httpStatus: cRes.status,
          filename: filenameFromUrl(trimmed),
          message: `Gofile API returned ${cj.status || `HTTP ${cRes.status}`}.`,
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
    if (sourceType === "gdrive" || sourceType === "mediafire" || sourceType === "bunkr") {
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
    const isArc = sourceType === "archive" || ARCHIVE_EXTENSIONS.has(getExt2(fname));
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

// functions/api/[[route]].ts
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
async function reconcileActiveJobs(env) {
  const staleCutoff = new Date(Date.now() - 45e3).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, batch_id, status, gh_run_id, created_at, updated_at
     FROM jobs
     WHERE status NOT IN ('completed','failed','cancelled') AND updated_at < ?
     ORDER BY created_at DESC LIMIT 30`
  ).bind(staleCutoff).all();
  if (!results?.length) return;
  const checkedRuns = /* @__PURE__ */ new Map();
  const batchRunCache = /* @__PURE__ */ new Map();
  let anyActiveGhRun = null;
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
    if (runId) {
      let run = checkedRuns.get(runId);
      if (run === void 0) {
        run = await getWorkflowRun(env, runId);
        checkedRuns.set(runId, run);
      }
      if (run && run.status === "completed") {
        const finalStatus = run.conclusion === "cancelled" ? "cancelled" : "failed";
        const durSec = Math.max(
          1,
          Math.round((new Date(run.updated_at).getTime() - new Date(run.created_at).getTime()) / 1e3)
        );
        const msg = run.conclusion === "cancelled" ? "Workflow cancelled on GitHub Actions." : run.conclusion === "timed_out" ? "Exceeded GitHub Actions 6-hour maximum job timeout." : `GitHub Actions job ended (${run.conclusion || "unknown"}) without reporting completion.`;
        await env.DB.prepare(
          `UPDATE jobs SET status = ?, stage_label = ?, error_message = COALESCE(error_message, ?),
           gh_duration_sec = COALESCE(gh_duration_sec, ?), updated_at = ?, completed_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
        ).bind(finalStatus, finalStatus === "cancelled" ? "Cancelled" : "Failed", msg, durSec, nowIso(), nowIso(), job.id).run();
        await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(job.id).run();
      }
    } else {
      const ageMs = Date.now() - new Date(job.created_at).getTime();
      if (ageMs > 15 * 6e4) {
        if (anyActiveGhRun === null) {
          const recent = await listRecentRuns(env, 15).catch(() => null);
          anyActiveGhRun = recent === null ? true : recent.some((r) => ["queued", "in_progress", "waiting", "pending", "requested"].includes(r.status));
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
  }
}
var RUN_RETENTION_HOURS = 48;
var RUN_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1e3;
var RUN_SWEEP_MEM_COOLDOWN_MS = 10 * 60 * 1e3;
var lastRunSweepMemMs = 0;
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
  const td2 = new TextDecoder();
  const mPayload = path.match(/^\/api\/webhook\/payload\/(job|inspect)\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mPayload) {
    const [, kind, id] = mPayload;
    const row = await env.DB.prepare("SELECT payload_enc, fetch_count FROM job_payloads WHERE id = ? AND kind = ?").bind(id, kind).first();
    if (!row) return errorJson("Payload not found or already consumed", 404);
    if (row.fetch_count >= 5) return errorJson("Payload fetch limit exceeded", 410);
    await env.DB.prepare("UPDATE job_payloads SET fetch_count = fetch_count + 1 WHERE id = ?").bind(id).run();
    return json({ ok: true, payload: row.payload_enc });
  }
  const mDest = path.match(/^\/api\/webhook\/destination\/([A-Za-z0-9_-]+)$/);
  if (request.method === "GET" && mDest) {
    const row = await env.DB.prepare("SELECT album_id, album_name, album_url, status FROM jobs WHERE id = ?").bind(mDest[1]).first();
    if (!row) return errorJson("Job not found", 404);
    return json({
      ok: true,
      album_id: row.album_id ?? null,
      album_name: row.album_name ?? null,
      album_url: row.album_url ?? null,
      status: row.status
    });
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
  if (request.method === "POST" && path === "/api/webhook/progress") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const jobId = String(d.job_id || "");
    if (!jobId) return errorJson("Missing job_id");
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
    await env.DB.prepare(
      `UPDATE jobs SET ${sets.join(", ")} WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`
    ).bind(...vals).run();
    return json({ ok: true });
  }
  if (request.method === "POST" && path === "/api/webhook/job") {
    const d = JSON.parse(td2.decode(bodyBytes) || "{}");
    const jobId = String(d.job_id || "");
    if (!jobId) return errorJson("Missing job_id");
    const status = d.status === "completed" ? "completed" : "failed";
    const ts = nowIso();
    const files = Array.isArray(d.files) ? d.files : [];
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
          f.destination === "github_release" ? "github_release" : "bunkr",
          Number(f.part_index || 1),
          Number(f.part_total || 1),
          Number(f.skipped_reencode || 0),
          ts
        )
      );
      await env.DB.batch(stmts);
    }
    await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jobId).run();
    const jobRow = await env.DB.prepare("SELECT title, album_url, gh_run_id FROM jobs WHERE id = ?").bind(jobId).first();
    const settings = await getAppSettings(env);
    ctx.waitUntil(
      (async () => {
        await sendCompletionNotifications(settings, {
          jobId,
          title: jobRow?.title || jobId,
          status,
          inputBytes: typeof d.input_size_bytes === "number" ? d.input_size_bytes : null,
          outputBytes: typeof d.output_size_bytes === "number" ? d.output_size_bytes : null,
          firstUrl: files[0]?.url ? String(files[0].url) : null,
          albumUrl: d.album_url || jobRow?.album_url || null,
          error: d.error_message ? String(d.error_message) : null,
          fileCount: files.length
        });
      })()
    );
    return json({ ok: true });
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
    if (path === "/api/auth/status" && request.method === "GET") {
      const sv = await getSessionVersion(env);
      const token = getCookie(request, SESSION_COOKIE_NAME);
      const check = await verifySessionToken(token, sv, env.SESSION_SECRET);
      let refreshCookie = null;
      if (check.valid && check.needsRefresh) {
        const fresh = await createSessionToken(sv, env.SESSION_SECRET);
        refreshCookie = buildSessionCookieHeader(fresh, request.url);
      }
      return withCookie(
        json({ authenticated: check.valid, appName: env.APP_NAME || "Squash" }),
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
      const ok = password.length > 0 && await verifyPassword(password, env.APP_PASSWORD_HASH);
      if (!ok) {
        await new Promise((r) => setTimeout(r, 450));
        return errorJson("Incorrect password", 401);
      }
      const sv = await getSessionVersion(env);
      const token = await createSessionToken(sv, env.SESSION_SECRET);
      const cookie = buildSessionCookieHeader(token, request.url);
      const accept = request.headers.get("Accept") || "";
      if (ct.includes("application/x-www-form-urlencoded") && accept.includes("text/html")) {
        return new Response(null, {
          status: 303,
          headers: { Location: "/", "Set-Cookie": cookie }
        });
      }
      return withCookie(json({ ok: true, authenticated: true }), cookie);
    }
    if (path === "/api/auth/logout" && request.method === "POST") {
      return withCookie(json({ ok: true }), buildClearCookieHeader(request.url));
    }
    const sessionVersion = await getSessionVersion(env);
    const cookieToken = getCookie(request, SESSION_COOKIE_NAME);
    const verified = await verifySessionToken(cookieToken, sessionVersion, env.SESSION_SECRET);
    if (!verified.valid) {
      return errorJson("Authentication required", 401);
    }
    let slidingCookie = null;
    if (verified.needsRefresh) {
      const fresh = await createSessionToken(sessionVersion, env.SESSION_SECRET);
      slidingCookie = buildSessionCookieHeader(fresh, request.url);
    }
    if (path === "/api/auth/logout-all" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      const newVersion = await bumpSessionVersion(env);
      if (body.includeCurrent) {
        return withCookie(json({ ok: true, loggedOut: true }), buildClearCookieHeader(request.url));
      }
      const fresh = await createSessionToken(newVersion, env.SESSION_SECRET);
      return withCookie(json({ ok: true, loggedOut: false }), buildSessionCookieHeader(fresh, request.url));
    }
    if (path === "/api/bootstrap" && request.method === "GET") {
      const [appSettings, composerState, customPresets, albums, bunkrHealth, repoInfo] = await Promise.all([
        getAppSettings(env),
        getComposerState(env),
        listCustomPresets(env),
        bunkrListAlbums(env).catch(() => []),
        bunkrCheck(env),
        getRepoInfo(env)
      ]);
      const stats = await getDashboardStats(env, appSettings.monthlyMinuteBudget);
      return withCookie(
        json({
          ok: true,
          appName: env.APP_NAME || "Squash",
          appSettings,
          composerState,
          customPresets,
          albums,
          stats,
          bunkrHealth,
          repoInfo
        }),
        slidingCookie
      );
    }
    if (path === "/api/settings" && request.method === "GET") {
      return withCookie(json({ ok: true, settings: await getAppSettings(env) }), slidingCookie);
    }
    if (path === "/api/settings" && request.method === "PUT") {
      const incoming = await readJsonBody(request);
      const current = await getAppSettings(env);
      const merged = {
        ...DEFAULT_APP_SETTINGS,
        ...current,
        ...incoming,
        monthlyMinuteBudget: Math.max(100, Math.min(1e5, Number(incoming.monthlyMinuteBudget ?? current.monthlyMinuteBudget) || 2e3)),
        bunkrChunkMb: Math.max(10, Math.min(90, Number(incoming.bunkrChunkMb ?? current.bunkrChunkMb) || 50))
      };
      await saveSettingKey(env, "app_settings", merged);
      return withCookie(json({ ok: true, settings: merged }), slidingCookie);
    }
    if (path === "/api/composer-state" && request.method === "GET") {
      return withCookie(json({ ok: true, state: await getComposerState(env) }), slidingCookie);
    }
    if (path === "/api/composer-state" && request.method === "PUT") {
      const incoming = await readJsonBody(request);
      const current = await getComposerState(env);
      const merged = {
        ...DEFAULT_COMPOSER_STATE,
        ...current,
        ...incoming,
        maxParallel: Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Number(incoming.maxParallel ?? current.maxParallel) || 3)),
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
      const [bunkrHealth, items] = await Promise.all([
        bunkrCheck(env),
        Promise.all(
          urls.map(
            (u) => runPreflightForUrl(env, u, {
              referer: body.referer,
              userAgent: body.userAgent,
              cookie: body.cookie,
              sourceOverride: body.sourceOverride
            })
          )
        )
      ]);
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
      if (bytes.byteLength > 2e6) return errorJson(".torrent file must be under 2 MB");
      const parsed = parseTorrentBytes(bytes);
      const id = randomId("insp");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
         VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`
      ).bind(id, `torrent://${fileName}`, parsed.name, JSON.stringify(parsed.files), toBase64(bytes), parsed.totalSizeBytes, ts, ts).run();
      return withCookie(
        json({
          ok: true,
          inspection: {
            id,
            source_url: `torrent://${fileName}`,
            source_type: "torrent",
            title: parsed.name,
            status: "ready",
            total_size_bytes: parsed.totalSizeBytes,
            files: parsed.files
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
      return withCookie(json({ ok: true, id, status: "queued" }), slidingCookie);
    }
    const mInsp = path.match(/^\/api\/inspect\/([A-Za-z0-9_-]+)$/);
    if (mInsp && request.method === "GET") {
      const row = await env.DB.prepare(
        "SELECT id, source_url, source_type, title, status, gh_run_id, files_json, total_size_bytes, error_message, created_at, updated_at FROM inspections WHERE id = ?"
      ).bind(mInsp[1]).first();
      if (!row) return errorJson("Inspection not found", 404);
      if (row.status === "queued" || row.status === "running") {
        const ageMs = Date.now() - new Date(String(row.created_at)).getTime();
        if (ageMs > 11 * 6e4) {
          await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = 'Inspection timed out after 11 minutes.', updated_at = ? WHERE id = ?").bind(nowIso(), mInsp[1]).run();
          row.status = "failed";
          row.error_message = "Inspection timed out after 11 minutes.";
        }
      }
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
            error_message: row.error_message,
            files: safeJsonParse(row.files_json, []),
            created_at: row.created_at
          }
        }),
        slidingCookie
      );
    }
    if (path === "/api/jobs" && request.method === "GET") {
      if (url.searchParams.get("reconcile") !== "0") {
        await reconcileActiveJobs(env).catch(() => {
        });
        await maybeAutoPurgeOldRuns(env).catch(() => {
        });
      }
      const statusFilter = (url.searchParams.get("status") || "all").toLowerCase();
      const q = (url.searchParams.get("q") || "").trim().toLowerCase();
      const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit") || 80)));
      const where = [];
      const binds = [];
      if (statusFilter === "active") {
        where.push("status NOT IN ('completed','failed','cancelled')");
      } else if (statusFilter === "completed" || statusFilter === "failed" || statusFilter === "cancelled") {
        where.push("status = ?");
        binds.push(statusFilter);
      }
      if (q) {
        where.push("(LOWER(title) LIKE ? OR LOWER(source_url) LIKE ? OR LOWER(COALESCE(album_name, '')) LIKE ?)");
        binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const sql = `SELECT * FROM jobs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT ?`;
      binds.push(limit);
      const { results: jobRows } = await env.DB.prepare(sql).bind(...binds).all();
      const ids = (jobRows || []).map((r) => String(r.id));
      const filesByJob = /* @__PURE__ */ new Map();
      if (ids.length > 0) {
        for (let i = 0; i < ids.length; i += 40) {
          const slice = ids.slice(i, i + 40);
          const placeholders = slice.map(() => "?").join(",");
          const { results: fRows } = await env.DB.prepare(
            `SELECT * FROM job_files WHERE job_id IN (${placeholders}) ORDER BY part_index ASC, created_at ASC`
          ).bind(...slice).all();
          for (const fr of fRows || []) {
            const list = filesByJob.get(fr.job_id) || [];
            list.push(fr);
            filesByJob.set(fr.job_id, list);
          }
        }
      }
      const jobs = (jobRows || []).map((r) => hydrateJobRow(r, filesByJob.get(String(r.id)) || []));
      const appSettings = await getAppSettings(env);
      const stats = await getDashboardStats(env, appSettings.monthlyMinuteBudget);
      return withCookie(json({ ok: true, jobs, stats }), slidingCookie);
    }
    if (path === "/api/jobs" && request.method === "POST") {
      const body = await readJsonBody(request);
      const items = (body.items || []).filter((it) => it && String(it.url || "").trim()).slice(0, 50);
      if (!items.length) return errorJson("Provide at least one source URL or torrent");
      const appSettings = await getAppSettings(env);
      const config = { ...BASE_ENCODER_CONFIG, ...body.config || {} };
      const customPresets = await listCustomPresets(env);
      const presetId = body.presetId || "custom";
      const presetObj = BUILTIN_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      const presetName = body.presetName || presetObj?.name || "Custom";
      let albumId = null;
      let albumName = null;
      let albumUrl = null;
      let createdAlbum = null;
      const mode = body.albumMode || "none";
      if (mode === "existing" && body.albumId) {
        albumId = String(body.albumId);
        albumName = body.albumName || null;
        albumUrl = body.albumUrl || null;
      } else if (mode === "create_new" || mode === "auto_per_batch") {
        const autoTitle = mode === "create_new" && body.newAlbumName?.trim() ? body.newAlbumName.trim() : `Batch \xB7 ${items[0].title || filenameFromUrl(items[0].url)}`.slice(0, 80);
        try {
          const created = await bunkrCreateAlbum(env, autoTitle, "Created by Squash Video Compressor", Boolean(body.newAlbumPublic));
          createdAlbum = created;
          albumId = String(created.id);
          albumName = created.name;
          albumUrl = created.url;
        } catch (err) {
          if (!config.fallbackToRelease) {
            return errorJson(`Could not create Bunkr album: ${err instanceof Error ? err.message : "error"}`, 502);
          }
        }
      }
      const batchId = items.length > 1 ? randomId("batch") : null;
      const maxParallel = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Number(body.maxParallel || 3)));
      const ts = nowIso();
      const createdJobIds = [];
      for (const item of items) {
        const srcUrl = String(item.url).trim();
        const stype = item.sourceType && item.sourceType !== "auto" ? item.sourceType : classifySourceUrl(srcUrl, config.sourceOverride || "auto");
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
        const itemConfig = {
          ...config,
          ...itemCustomName ? { customName: itemCustomName } : {},
          ...hasFileNames ? { fileNames: cleanFileNames } : {}
        };
        const title = (itemCustomName || item.title || config.customName || filenameFromUrl(srcUrl)).trim().slice(0, 160);
        const jobId = randomId("j");
        const urlHash = await sha256Hex(srcUrl);
        await env.DB.prepare(
          `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
           progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
           selected_files, inspection_id, input_size_bytes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 'queued', 'Waiting for GitHub runner...', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          jobId,
          batchId,
          title,
          srcUrl,
          urlHash,
          stype,
          presetId,
          presetName,
          JSON.stringify(itemConfig),
          albumId,
          albumName,
          albumUrl,
          item.selectedFiles || null,
          item.inspectionId || null,
          item.knownSizeBytes ?? null,
          ts,
          ts
        ).run();
        const enc = await encryptPayloadAesGcm(
          {
            job_id: jobId,
            title,
            source_url: srcUrl,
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
            bunkr_chunk_mb: appSettings.bunkrChunkMb || 50
          },
          env.PAYLOAD_SECRET
        );
        await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(jobId, "job", enc, ts).run();
        createdJobIds.push(jobId);
      }
      try {
        await dispatchCompressWorkflow(env, createdJobIds, Math.min(maxParallel, createdJobIds.length));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "GitHub workflow dispatch failed";
        for (const jid of createdJobIds) {
          await env.DB.prepare(
            "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?"
          ).bind(msg, nowIso(), nowIso(), jid).run();
          await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(jid).run();
        }
        return errorJson(msg, 502);
      }
      return withCookie(
        json({
          ok: true,
          batchId,
          jobIds: createdJobIds,
          album: albumId ? { id: albumId, name: albumName, url: albumUrl } : null,
          createdAlbum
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
      for (const jid of jobIds) {
        const row = await env.DB.prepare("SELECT id, status FROM jobs WHERE id = ?").bind(jid).first();
        if (!row || ["completed", "failed", "cancelled"].includes(row.status)) {
          skippedIds.push(jid);
          continue;
        }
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
    const mCancel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/cancel$/);
    if (mCancel && request.method === "POST") {
      const row = await env.DB.prepare("SELECT id, gh_run_id, status FROM jobs WHERE id = ?").bind(mCancel[1]).first();
      if (!row) return errorJson("Job not found", 404);
      let ghCancelled = false;
      if (row.gh_run_id) {
        ghCancelled = await cancelWorkflowRun(env, row.gh_run_id).catch(() => false);
      }
      await env.DB.prepare(
        "UPDATE jobs SET status = 'cancelled', stage_label = 'Cancelled', speed_text = NULL, eta_sec = NULL, error_message = 'Cancelled by user', updated_at = ?, completed_at = ? WHERE id = ?"
      ).bind(nowIso(), nowIso(), row.id).run();
      await env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(row.id).run();
      return withCookie(json({ ok: true, ghCancelled }), slidingCookie);
    }
    const mRetry = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/retry$/);
    if (mRetry && request.method === "POST") {
      const orig = await env.DB.prepare("SELECT * FROM jobs WHERE id = ?").bind(mRetry[1]).first();
      if (!orig) return errorJson("Job not found", 404);
      const body = await request.json().catch(() => ({}));
      const origCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse(orig.config_json, {}) };
      const nextCfg = { ...origCfg, ...body.config || {} };
      const appSettings = await getAppSettings(env);
      const newId = randomId("j");
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO jobs (id, title, source_url, source_url_hash, source_type, status, stage_label,
         progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
         selected_files, inspection_id, input_size_bytes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'queued', 'Waiting for GitHub runner...', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        newId,
        String(orig.title),
        String(orig.source_url),
        String(orig.source_url_hash),
        String(orig.source_type),
        body.presetId || String(orig.preset_id),
        body.presetName || String(orig.preset_name),
        JSON.stringify(nextCfg),
        orig.album_id ?? null,
        orig.album_name ?? null,
        orig.album_url ?? null,
        orig.selected_files ?? null,
        orig.inspection_id ?? null,
        orig.input_size_bytes ?? null,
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
          cookies: body.cookies?.trim() || null,
          selected_files: orig.selected_files ?? null,
          inspection_id: orig.inspection_id ?? null,
          known_size_bytes: orig.input_size_bytes ?? null,
          album_id: orig.album_id ?? null,
          album_name: orig.album_name ?? null,
          album_url: orig.album_url ?? null,
          bunkr_chunk_mb: appSettings.bunkrChunkMb || 50
        },
        env.PAYLOAD_SECRET
      );
      await env.DB.prepare("INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)").bind(newId, "job", enc, ts).run();
      await dispatchCompressWorkflow(env, [newId], 1);
      return withCookie(json({ ok: true, jobId: newId }), slidingCookie);
    }
    const mDelRel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/release$/);
    if (mDelRel && request.method === "DELETE") {
      const row = await env.DB.prepare("SELECT release_tag FROM jobs WHERE id = ?").bind(mDelRel[1]).first();
      if (row?.release_tag) {
        await deleteReleaseByTag(env, row.release_tag);
        await env.DB.prepare("UPDATE jobs SET release_tag = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), mDelRel[1]).run();
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }
    const mJob = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)$/);
    if (mJob && request.method === "DELETE") {
      if (url.searchParams.get("deleteRelease") === "1") {
        const row = await env.DB.prepare("SELECT release_tag FROM jobs WHERE id = ?").bind(mJob[1]).first();
        if (row?.release_tag) {
          await deleteReleaseByTag(env, row.release_tag).catch(() => {
          });
        }
      }
      await env.DB.batch([
        env.DB.prepare("DELETE FROM job_files WHERE job_id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM job_payloads WHERE id = ?").bind(mJob[1]),
        env.DB.prepare("DELETE FROM jobs WHERE id = ?").bind(mJob[1])
      ]);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/bunkr/health" && request.method === "GET") {
      return withCookie(json({ ok: true, health: await bunkrCheck(env) }), slidingCookie);
    }
    if (path === "/api/bunkr/albums" && request.method === "GET") {
      return withCookie(json({ ok: true, albums: await bunkrListAlbums(env) }), slidingCookie);
    }
    if (path === "/api/bunkr/albums" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body.name?.trim()) return errorJson("Album name is required");
      const album = await bunkrCreateAlbum(env, body.name, body.description || "", Boolean(body.public));
      return withCookie(json({ ok: true, album }), slidingCookie);
    }
    if (path === "/api/bunkr/uploads" && request.method === "GET") {
      const page = Math.max(0, Number(url.searchParams.get("page") || 0) || 0);
      const data = await bunkrListUploads(env, page);
      return withCookie(json({ ok: true, ...data }), slidingCookie);
    }
    if (path === "/api/bunkr/uploads/delete" && request.method === "POST") {
      const body = await readJsonBody(request);
      if (!body.id || !Number.isInteger(body.id)) return errorJson("Valid file ID is required");
      await bunkrDeleteFile(env, body.id);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === "/api/actions/purge" && request.method === "POST") {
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
      return withCookie(json({ ok: true, ...result }), slidingCookie);
    }
    if (path === "/api/health/system" && request.method === "GET") {
      await maybeAutoPurgeOldRuns(env).catch(() => {
      });
      const [bunkrHealth, repoInfo, recentRuns, appSettings] = await Promise.all([
        bunkrCheck(env),
        getRepoInfo(env),
        listRecentRuns(env, 8),
        getAppSettings(env)
      ]);
      const stats = await getDashboardStats(env, appSettings.monthlyMinuteBudget);
      return withCookie(json({ ok: true, bunkrHealth, repoInfo, recentRuns, stats }), slidingCookie);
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
    PAYLOAD_SECRET: (e.PAYLOAD_SECRET || "").trim(),
    WEBHOOK_SECRET: (e.WEBHOOK_SECRET || "").trim(),
    SESSION_SECRET: (e.SESSION_SECRET || "").trim(),
    APP_PASSWORD_HASH: (e.APP_PASSWORD_HASH || "").trim()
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
    const ctx = {
      request: req,
      env,
      params: {},
      data: {},
      functionPath: new URL(req.url).pathname,
      waitUntil(promise) {
        bgTasks.push(promise.catch(() => {
        }));
      },
      passThroughOnException() {
      },
      next: async () => new Response("Not Found", { status: 404 })
    };
    const response = await onRequest(ctx);
    if (bgTasks.length > 0) {
      await Promise.race([
        Promise.allSettled(bgTasks),
        new Promise((r) => setTimeout(r, 12e3))
      ]);
    }
    return response;
  }
};
export {
  vercel_entry_default as default,
  maxDuration
};
