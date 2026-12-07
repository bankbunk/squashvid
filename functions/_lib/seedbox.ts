import type { Env } from './env.ts';
import { safeJsonParse } from './env.ts';
import { getAppSettings, saveSettingKey } from './db.ts';
import { fromBase64, toBase64 } from './crypto.ts';
import { VIDEO_EXTENSIONS } from '../../shared/presets.ts';
import {
  classifyTorrentTrackers,
  extractMagnetTrackers,
  type TorrentTrackerClassification,
} from '../../shared/bencode.ts';
import type {
  AppSettings,
  InspectedFileItem,
  SeedboxCleanupPolicy,
  SeedboxHealth,
  SeedboxMatchInfo,
  SeedboxTorrentSummary,
  TorrentTrackerTier,
} from '../../shared/types.ts';

const GIB = 1024 ** 3;
const SAFETY_BUFFER_BYTES = 6 * GIB;
export const SQUASH_AUTO_TAG = 'squash-auto';
export const SQUASH_INSPECT_TAG = 'squash-inspect';
const SQUASH_CATEGORY = 'squash';

// Curated public trackers appended ONLY to confirmed PUBLIC torrents (never private/registered/passkey!)
// so public torrents stay fast even when DHT/PeX/LSD are disabled globally for Pornolab/private tracker safety.
const PUBLIC_TRACKERS_SEEDBOX = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://open.tracker.cl:1337/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://explodie.org:6969/announce',
  'https://tracker.tamersunion.org:443/announce',
  'http://tracker.openbittorrent.com:80/announce',
];

const DL_STATES = new Set([
  'downloading',
  'forcedDL',
  'stalledDL',
  'metaDL',
  'queuedDL',
  'checkingDL',
  'allocating',
]);

const PAUSED_STATES = new Set([
  'pausedDL',
  'stoppedDL',
  'pausedUP',
  'stoppedUP',
]);

export interface SeedboxConfig {
  qbtUrl: string;
  qbtUser: string;
  qbtPass: string;
  httpUrl?: string;
  httpUser?: string;
  httpPass?: string;
  ftpHost?: string;
  ftpPort?: number;
  ftpUser?: string;
  ftpPass?: string;
  rootStrip: string;
  totalDiskBytes: number;
  label: string;
  transport: 'https+ftps' | 'https' | 'ftps';
}

export interface RunnerSeedboxPayload {
  label: string;
  qbt_url: string;
  qbt_user: string;
  qbt_pass: string;
  http_url?: string;
  http_user?: string;
  http_pass?: string;
  ftp_host?: string;
  ftp_port?: number;
  ftp_user?: string;
  ftp_pass?: string;
  root_strip: string;
  public_auto_upload?: boolean;
  tracker_tier?: TorrentTrackerTier;
  initial_up_limit_bytes?: number;
}

export function getSeedboxConfig(env: Env): SeedboxConfig | null {
  const qbtUrl = (env.SEEDBOX_QBT_URL || '').trim().replace(/\/+$/, '');
  const qbtUser = (env.SEEDBOX_QBT_USER || '').trim();
  const qbtPass = (env.SEEDBOX_QBT_PASS || '').trim();
  if (!qbtUrl || !qbtUser || !qbtPass) return null;

  const httpUrl = (env.SEEDBOX_HTTP_URL || '').trim().replace(/\/+$/, '') || undefined;
  const httpUser = (env.SEEDBOX_HTTP_USER || '').trim() || undefined;
  const httpPass = (env.SEEDBOX_HTTP_PASS || '').trim() || undefined;
  const hasHttp = Boolean(httpUrl && httpUser && httpPass);

  const ftpHost = (env.SEEDBOX_FTP_HOST || '').trim() || undefined;
  const ftpPortRaw = Number((env.SEEDBOX_FTP_PORT || '').trim() || '21');
  const ftpPort = Number.isInteger(ftpPortRaw) && ftpPortRaw > 0 && ftpPortRaw <= 65535 ? ftpPortRaw : 21;
  const ftpUser = (env.SEEDBOX_FTP_USER || '').trim() || undefined;
  const ftpPass = (env.SEEDBOX_FTP_PASS || '').trim() || undefined;
  const hasFtp = Boolean(ftpHost && ftpUser && ftpPass);

  if (!hasHttp && !hasFtp) return null;

  const totalGb = Math.max(10, Number(env.SEEDBOX_TOTAL_DISK_GB || 125) || 125);
  return {
    qbtUrl,
    qbtUser,
    qbtPass,
    httpUrl: hasHttp ? httpUrl : undefined,
    httpUser: hasHttp ? httpUser : undefined,
    httpPass: hasHttp ? httpPass : undefined,
    ftpHost: hasFtp ? ftpHost : undefined,
    ftpPort: hasFtp ? ftpPort : undefined,
    ftpUser: hasFtp ? ftpUser : undefined,
    ftpPass: hasFtp ? ftpPass : undefined,
    rootStrip: (env.SEEDBOX_ROOT_STRIP || '').trim().replace(/\/+$/, ''),
    totalDiskBytes: Math.round(totalGb * GIB),
    label: (env.SEEDBOX_LABEL || 'Giga-Rapid').trim() || 'Giga-Rapid',
    transport: hasHttp && hasFtp ? 'https+ftps' : hasHttp ? 'https' : 'ftps',
  };
}

export function buildRunnerSeedboxPayload(env: Env): RunnerSeedboxPayload | null {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return null;
  return {
    label: cfg.label,
    qbt_url: cfg.qbtUrl,
    qbt_user: cfg.qbtUser,
    qbt_pass: cfg.qbtPass,
    ...(cfg.httpUrl ? { http_url: cfg.httpUrl, http_user: cfg.httpUser, http_pass: cfg.httpPass } : {}),
    ...(cfg.ftpHost ? { ftp_host: cfg.ftpHost, ftp_port: cfg.ftpPort, ftp_user: cfg.ftpUser, ftp_pass: cfg.ftpPass } : {}),
    root_strip: cfg.rootStrip,
  };
}

let cachedSid: { key: string; cookie: string; at: number } | null = null;
const loginInFlight = new Map<string, Promise<string>>();
const SID_TTL_MS = 10 * 60_000;

function sleepMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function isRetryableError(err: unknown): boolean {
  if (!(err instanceof Error)) return true;
  if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
  const msg = err.message.toLowerCase();
  if (msg.includes('auth rejected')) return false;
  return (
    err.name === 'TypeError' ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('socket') ||
    msg.includes('timed out')
  );
}

async function fetchTimed(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function extractSidCookie(res: Response): string | null {
  const h = res.headers as Headers & { getSetCookie?: () => string[] };
  const list = typeof h.getSetCookie === 'function' ? h.getSetCookie() : [];
  const rawList = list.length ? list : [res.headers.get('set-cookie') || ''].filter(Boolean);
  for (const raw of rawList) {
    const m = raw.match(/\b((?:QBT_)?SID[^=;\s]*=[^;\s]+)/i);
    if (m) return m[1];
  }
  return null;
}

async function loginQbt(cfg: SeedboxConfig, timeoutMs: number, force = false): Promise<string> {
  const cacheKey = `${cfg.qbtUrl}|${cfg.qbtUser}`;
  if (!force && cachedSid && cachedSid.key === cacheKey && Date.now() - cachedSid.at < SID_TTL_MS) {
    return cachedSid.cookie;
  }
  if (!force) {
    const pending = loginInFlight.get(cacheKey);
    if (pending) return pending;
  }

  const doLogin = async (): Promise<string> => {
    const body = new URLSearchParams({ username: cfg.qbtUser, password: cfg.qbtPass }).toString();
    const attemptTimeout = Math.max(timeoutMs, 6000);
    let lastErr: Error | null = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetchTimed(
          `${cfg.qbtUrl}/api/v2/auth/login`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              Origin: cfg.qbtUrl,
              Referer: `${cfg.qbtUrl}/`,
            },
            body,
          },
          attemptTimeout,
        );
        const txt = (await res.text().catch(() => '')).trim();
        const okStatus = res.status === 204 || (res.status === 200 && txt.toLowerCase().startsWith('ok'));
        if (okStatus) {
          const cookie = extractSidCookie(res) || '';
          if (cookie) {
            cachedSid = { key: cacheKey, cookie, at: Date.now() };
          }
          return cookie;
        }
        cachedSid = null;
        if (res.status === 403 && !isRetryableStatus(res.status)) {
          throw new Error('Seedbox auth rejected (check credentials)');
        }
        lastErr = new Error(`Seedbox login HTTP ${res.status}`);
        if (!isRetryableStatus(res.status) || attempt >= 3) throw lastErr;
      } catch (err) {
        cachedSid = null;
        lastErr =
          err instanceof Error && err.name === 'AbortError'
            ? new Error('Seedbox login timed out')
            : err instanceof Error
              ? err
              : new Error('Seedbox login failed');
        if (!isRetryableError(err) || attempt >= 3) throw lastErr;
      }
      await sleepMs(attempt === 1 ? 350 : 900);
    }
    throw lastErr || new Error('Seedbox login failed');
  };

  const promise = doLogin().finally(() => {
    if (loginInFlight.get(cacheKey) === promise) {
      loginInFlight.delete(cacheKey);
    }
  });
  loginInFlight.set(cacheKey, promise);
  return promise;
}

async function qbtFetch(
  cfg: SeedboxConfig,
  path: string,
  init: RequestInit = {},
  timeoutMs = 8000,
  opts: { retries?: number; buildBody?: () => BodyInit } = {},
): Promise<Response> {
  const method = String(init.method || 'GET').toUpperCase();
  const maxAttempts = Math.max(1, 1 + (opts.retries ?? (method === 'GET' ? 2 : 1)));
  let cookie = await loginQbt(cfg, Math.min(timeoutMs, 6500), false);
  let lastErr: unknown = null;

  const runOnce = async (sid: string) => {
    const headers = new Headers(init.headers || {});
    headers.set('Origin', cfg.qbtUrl);
    headers.set('Referer', `${cfg.qbtUrl}/`);
    if (sid) headers.set('Cookie', sid);
    const body = opts.buildBody ? opts.buildBody() : init.body;
    return fetchTimed(`${cfg.qbtUrl}${path}`, { ...init, body, headers }, timeoutMs);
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
        await sleepMs(attempt === 1 ? 400 : 1000);
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (!isRetryableError(err) || attempt >= maxAttempts) throw err;
      await sleepMs(attempt === 1 ? 400 : 1000);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Seedbox request failed');
}

async function qbtJson<T>(cfg: SeedboxConfig, path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  const res = await qbtFetch(cfg, path, init, timeoutMs);
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Seedbox API ${path} HTTP ${res.status}${t ? `: ${t.slice(0, 120)}` : ''}`);
  }
  return (await res.json()) as T;
}

function parseTags(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function getExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot).toLowerCase() : '';
}

export function normalizeRelPath(p: string): string {
  return String(p || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .trim()
    .toLowerCase();
}

export function extractMagnetInfoHashHex(uri: string): string | null {
  const m = String(uri || '').match(/xt=urn:btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i);
  if (!m) return null;
  const raw = m[1];
  if (/^[a-fA-F0-9]{40}$/.test(raw)) return raw.toLowerCase();
  // Decode 32-char Base32 RFC 4648 infohash to 40-char lowercase hex
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of raw.toUpperCase()) {
    const idx = alpha.indexOf(ch);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  if (out.length !== 20) return null;
  return out.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function currentCycleKey(resetDay: number): string {
  const day = Math.max(1, Math.min(28, Math.round(resetDay || 7)));
  const now = new Date();
  let y = now.getUTCFullYear();
  let m = now.getUTCMonth() + 1;
  if (now.getUTCDate() < day) {
    m -= 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
  }
  return `${y}-${String(m).padStart(2, '0')}-d${day}`;
}

async function computeCycleUploadBytes(env: Env, alltimeUl: number, resetDay: number): Promise<number> {
  const key = currentCycleKey(resetDay);
  try {
    const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'seedbox_cycle_tracker'")
      .first<{ value_json: string }>();
    const prev = row ? safeJsonParse<{ cycleKey?: string; baselineAlltimeUl?: number }>(row.value_json, {}) : null;
    if (!prev || prev.cycleKey !== key || typeof prev.baselineAlltimeUl !== 'number' || prev.baselineAlltimeUl > alltimeUl) {
      // On first-ever tracking of a fresh slot (<25 GiB uploaded), anchor at 0 so current cycle reflects true usage
      const nextBase = !prev && alltimeUl < 25 * GIB ? 0 : alltimeUl;
      await saveSettingKey(env, 'seedbox_cycle_tracker', { cycleKey: key, baselineAlltimeUl: nextBase }).catch(() => {});
      return Math.max(0, alltimeUl - nextBase);
    }
    return Math.max(0, alltimeUl - prev.baselineAlltimeUl);
  } catch {
    return alltimeUl;
  }
}

interface QbtMainData {
  server_state?: {
    free_space_on_disk?: number;
    alltime_ul?: number;
    dl_info_speed?: number;
    up_info_speed?: number;
    connection_status?: string;
  };
  torrents?: Record<string, QbtRawTorrent>;
}

interface QbtRawTorrent {
  hash?: string;
  infohash_v1?: string;
  infohash_v2?: string;
  name?: string;
  size?: number;
  total_size?: number;
  progress?: number;
  state?: string;
  dlspeed?: number;
  upspeed?: number;
  eta?: number;
  ratio?: number;
  uploaded?: number;
  amount_left?: number;
  num_seeds?: number;
  num_leechs?: number;
  added_on?: number;
  completion_on?: number;
  category?: string;
  tags?: string;
  tracker?: string;
  seq_dl?: boolean;
  is_private?: boolean | null;
  save_path?: string;
}

interface QbtRawFile {
  index?: number;
  name?: string;
  size?: number;
  progress?: number;
  priority?: number;
}

function mapRawTorrent(hashKey: string, t: QbtRawTorrent): SeedboxTorrentSummary {
  const hash = (t.hash || hashKey || '').trim().toLowerCase();
  const tags = parseTags(t.tags);
  const cls = classifyTorrentTrackers(Boolean(t.is_private), t.tracker ? [String(t.tracker)] : []);
  return {
    hash,
    name: String(t.name || hash || 'Torrent'),
    sizeBytes: Number(t.size || 0),
    totalSizeBytes: Number(t.total_size || t.size || 0),
    progress: Number(t.progress || 0),
    state: String(t.state || 'unknown'),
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
    category: String(t.category || ''),
    tags,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    isSquashOwned: tags.includes(SQUASH_AUTO_TAG),
    savePath: String(t.save_path || ''),
  };
}

export async function getSeedboxHealth(
  env: Env,
  opts: { timeoutMs?: number; settings?: AppSettings; includeDisabledCheck?: boolean; skipVersion?: boolean } = {},
): Promise<SeedboxHealth> {
  const cfg = getSeedboxConfig(env);
  if (!cfg) {
    return { configured: false, status: 'unconfigured', ok: false };
  }
  const settings = opts.settings ?? (await getAppSettings(env).catch(() => null));
  if (opts.includeDisabledCheck !== false && settings && settings.seedboxEnabled === false) {
    return {
      configured: true,
      status: 'offline',
      ok: false,
      label: cfg.label,
      transport: cfg.transport,
      error: 'Disabled in Settings',
    };
  }
  const timeoutMs = opts.timeoutMs ?? 6000;
  try {
    // Establish/verify session once before issuing parallel API calls (avoids cold-start double-login)
    await loginQbt(cfg, Math.min(timeoutMs, 6500), false);
    const [md, verRes, prefs] = await Promise.all([
      qbtJson<QbtMainData>(cfg, '/api/v2/sync/maindata?rid=0', {}, timeoutMs),
      opts.skipVersion
        ? Promise.resolve('')
        : qbtFetch(cfg, '/api/v2/app/version', {}, Math.min(timeoutMs, 5000), { retries: 0 })
            .then((r) => (r.ok ? r.text() : ''))
            .catch(() => ''),
      opts.skipVersion
        ? Promise.resolve(null)
        : qbtJson<{ dht?: boolean; pex?: boolean; lsd?: boolean }>(
            cfg,
            '/api/v2/app/preferences',
            {},
            Math.min(timeoutMs, 5000),
          ).catch(() => null),
    ]);
    const ss = md.server_state || {};
    const freeDiskBytes = Math.max(0, Number(ss.free_space_on_disk || 0));
    const alltimeUpBytes = Math.max(0, Number(ss.alltime_ul || 0));
    const rawTorrents = Object.entries(md.torrents || {})
      .map(([k, v]) => mapRawTorrent(k, v))
      .filter((t) => !t.tags.includes(SQUASH_INSPECT_TAG));

    let pendingDownloadBytes = 0;
    let activeDownloads = 0;
    let activeSeeds = 0;
    for (const t of rawTorrents) {
      if (DL_STATES.has(t.state)) {
        pendingDownloadBytes += Math.max(0, t.amountLeftBytes);
        if (t.state === 'downloading' || t.state === 'forcedDL' || t.dlspeed > 0) activeDownloads += 1;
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
      status: 'ready',
      ok: true,
      label: cfg.label,
      qbtVersion: verRes.trim() || undefined,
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
      connectionStatus: String(ss.connection_status || 'unknown'),
      ...(typeof prefs?.dht === 'boolean' ? { dhtEnabled: prefs.dht } : {}),
      ...(typeof prefs?.pex === 'boolean' ? { pexEnabled: prefs.pex } : {}),
      ...(typeof prefs?.lsd === 'boolean' ? { lsdEnabled: prefs.lsd } : {}),
    };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? 'Seedbox timed out'
        : err instanceof Error
          ? err.message
          : 'Seedbox unreachable';
    return {
      configured: true,
      status: 'offline',
      ok: false,
      label: cfg.label,
      transport: cfg.transport,
      error: msg.slice(0, 180),
    };
  }
}

export async function listSeedboxTorrents(env: Env, timeoutMs = 8000): Promise<SeedboxTorrentSummary[]> {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return [];
  const list = await qbtJson<QbtRawTorrent[]>(cfg, '/api/v2/torrents/info', {}, timeoutMs);
  return (list || [])
    .map((t) => mapRawTorrent(String(t.hash || ''), t))
    .filter((t) => t.hash && !t.tags.includes(SQUASH_INSPECT_TAG))
    .sort((a, b) => {
      const aDl = DL_STATES.has(a.state) ? 1 : 0;
      const bDl = DL_STATES.has(b.state) ? 1 : 0;
      if (aDl !== bDl) return bDl - aDl;
      return b.addedOn - a.addedOn;
    });
}

export async function getSeedboxTorrentsByHashes(
  env: Env,
  hashes: string[],
  timeoutMs = 3500,
): Promise<{ label: string; byHash: Map<string, SeedboxTorrentSummary> }> {
  const byHash = new Map<string, SeedboxTorrentSummary>();
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { label: 'Seedbox', byHash };
  const clean = Array.from(
    new Set(hashes.map((h) => String(h || '').trim().toLowerCase()).filter((h) => /^[a-f0-9]{32,64}$/.test(h))),
  ).slice(0, 40);
  if (!clean.length) return { label: cfg.label, byHash };
  try {
    const list = await qbtJson<QbtRawTorrent[]>(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean.join('|'))}`,
      {},
      timeoutMs,
    );
    for (const raw of list || []) {
      const mapped = mapRawTorrent(String(raw.hash || ''), raw);
      if (mapped.hash) byHash.set(mapped.hash, mapped);
    }
  } catch {
    // Non-fatal: UI still shows queued state if Seedbox momentarily doesn't answer
  }
  return { label: cfg.label, byHash };
}

export async function findSeedboxTorrentByHash(
  env: Env,
  infoHash: string | null | undefined,
  timeoutMs = 2200,
): Promise<SeedboxMatchInfo | null> {
  const clean = String(infoHash || '').trim().toLowerCase();
  if (!clean || !/^[a-f0-9]{32,64}$/.test(clean)) return null;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return null;
  try {
    const list = await qbtJson<QbtRawTorrent[]>(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`,
      {},
      timeoutMs,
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
      isSquashOwned: mapped.isSquashOwned,
    };
  } catch {
    return null;
  }
}

function mapQbtFilesToInspected(
  rootName: string,
  qFiles: QbtRawFile[],
  includeProgress = true,
): InspectedFileItem[] {
  const out: InspectedFileItem[] = [];
  const multi = qFiles.length > 1;
  for (let i = 0; i < qFiles.length; i++) {
    const f = qFiles[i];
    const idx = typeof f.index === 'number' ? f.index : i;
    const rawPath = String(f.name || `file_${idx + 1}`).replace(/\\/g, '/');
    const parts = rawPath.split('/').filter(Boolean);
    const fname = parts[parts.length - 1] || rawPath;
    if (fname.startsWith('_____padding_file_')) continue;
    let relPath = rawPath;
    if (multi && rootName && rawPath.startsWith(`${rootName}/`)) {
      relPath = rawPath.slice(rootName.length + 1);
    }
    const ext = getExt(fname);
    out.push({
      id: String(idx + 1),
      name: fname,
      path: rawPath,
      relPath,
      sizeBytes: Number(f.size || 0),
      isVideo: VIDEO_EXTENSIONS.has(ext),
      ext,
      ...(includeProgress && typeof f.progress === 'number' ? { progress: f.progress } : {}),
      ...(includeProgress && typeof f.priority === 'number' ? { seedboxPriority: f.priority } : {}),
    });
  }
  return out;
}

async function detectQbtTorrentClassification(
  cfg: SeedboxConfig,
  hash: string,
  infoRaw: QbtRawTorrent,
  timeoutMs = 5000,
): Promise<TorrentTrackerClassification> {
  let isPrivateFlag = infoRaw.is_private === true;
  let comment = '';
  const trackerUrls: string[] = [];
  if (infoRaw.tracker) trackerUrls.push(String(infoRaw.tracker));

  const [props, trs] = await Promise.all([
    qbtJson<{ is_private?: boolean; comment?: string }>(
      cfg,
      `/api/v2/torrents/properties?hash=${encodeURIComponent(hash)}`,
      {},
      timeoutMs,
    ).catch(() => null),
    qbtJson<Array<{ url?: string; status?: number; msg?: string }>>(
      cfg,
      `/api/v2/torrents/trackers?hash=${encodeURIComponent(hash)}`,
      {},
      timeoutMs,
    ).catch(() => []),
  ]);

  if (typeof props?.is_private === 'boolean') isPrivateFlag = props.is_private;
  if (props?.comment) comment = String(props.comment);
  for (const tr of trs || []) {
    const u = String(tr.url || '').trim();
    const m = String(tr.msg || '').toLowerCase();
    if (u.startsWith('**')) {
      if (m.includes('private')) isPrivateFlag = true;
    } else if (u) {
      trackerUrls.push(u);
    }
  }
  return classifyTorrentTrackers(isPrivateFlag, trackerUrls, { comment });
}

export async function getSeedboxTorrentFiles(
  env: Env,
  hash: string,
): Promise<{ torrent: SeedboxTorrentSummary; files: InspectedFileItem[] } | null> {
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return null;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return null;

  const [infoArr, qFiles] = await Promise.all([
    qbtJson<QbtRawTorrent[]>(cfg, `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`, {}, 8000),
    qbtJson<QbtRawFile[]>(cfg, `/api/v2/torrents/files?hash=${encodeURIComponent(clean)}`, {}, 8000),
  ]);
  const raw = Array.isArray(infoArr) ? infoArr[0] : null;
  if (!raw) return null;
  const cls = await detectQbtTorrentClassification(cfg, clean, raw, 5000);
  const torrent: SeedboxTorrentSummary = {
    ...mapRawTorrent(clean, raw),
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
  };
  const files = mapQbtFilesToInspected(torrent.name, qFiles || []);
  return { torrent, files };
}

/**
 * Merge live per-file Seedbox download progress & priority onto an already-parsed
 * `.torrent` / magnet file list so partial torrents show exact `on box` vs `not on box` state.
 */
export async function annotateFilesWithSeedboxProgress(
  env: Env,
  hash: string,
  files: InspectedFileItem[],
  timeoutMs = 2000,
): Promise<InspectedFileItem[]> {
  if (!files.length) return files;
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return files;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return files;

  try {
    const qFiles = await qbtJson<QbtRawFile[]>(
      cfg,
      `/api/v2/torrents/files?hash=${encodeURIComponent(clean)}`,
      {},
      timeoutMs,
    );
    if (!Array.isArray(qFiles) || !qFiles.length) return files;

    const byFull = new Map<string, QbtRawFile>();
    const byStripped = new Map<string, QbtRawFile>();
    const byIdx1 = new Map<string, QbtRawFile>();
    for (let i = 0; i < qFiles.length; i++) {
      const qf = qFiles[i];
      const idx0 = typeof qf.index === 'number' ? qf.index : i;
      const fullNorm = normalizeRelPath(String(qf.name || ''));
      const slash = fullNorm.indexOf('/');
      const strippedNorm = slash > 0 ? fullNorm.slice(slash + 1) : fullNorm;
      if (fullNorm) byFull.set(fullNorm, qf);
      if (strippedNorm && !byStripped.has(strippedNorm)) byStripped.set(strippedNorm, qf);
      byIdx1.set(String(idx0 + 1), qf);
    }

    return files.map((f) => {
      const pNorm = normalizeRelPath(f.path || f.name);
      const rNorm = normalizeRelPath(f.relPath || '');
      const pSlash = pNorm.indexOf('/');
      const pStripped = pSlash > 0 ? pNorm.slice(pSlash + 1) : pNorm;
      const match =
        byFull.get(pNorm) ||
        (rNorm ? byFull.get(rNorm) || byStripped.get(rNorm) : undefined) ||
        byStripped.get(pStripped) ||
        byIdx1.get(f.id);
      if (!match) return f;
      return {
        ...f,
        progress: typeof match.progress === 'number' ? match.progress : f.progress,
        seedboxPriority: typeof match.priority === 'number' ? match.priority : f.seedboxPriority,
      };
    });
  } catch {
    return files;
  }
}

export async function deleteSeedboxTorrent(
  env: Env,
  hash: string,
  deleteFiles = true,
): Promise<{ ok: boolean; error?: string }> {
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return { ok: false, error: 'Invalid torrent hash' };
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { ok: false, error: 'Seedbox is not configured' };
  const body = new URLSearchParams({
    hashes: clean,
    deleteFiles: deleteFiles ? 'true' : 'false',
  }).toString();
  const res = await qbtFetch(
    cfg,
    '/api/v2/torrents/delete',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    },
    10_000,
  );
  if (!res.ok) return { ok: false, error: `Delete failed (HTTP ${res.status})` };
  return { ok: true };
}

async function startOrResumeQbt(cfg: SeedboxConfig, hash: string): Promise<void> {
  const body = new URLSearchParams({ hashes: hash }).toString();
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const r1 = await qbtFetch(cfg, '/api/v2/torrents/start', { method: 'POST', headers, body }, 6000);
  if (r1.ok) return;
  await qbtFetch(cfg, '/api/v2/torrents/resume', { method: 'POST', headers, body }, 6000);
}

async function setQbtFilePrio(cfg: SeedboxConfig, hash: string, indices0: number[], priority: number): Promise<void> {
  if (!indices0.length) return;
  // Batch in chunks of 100 to avoid oversized query bodies on huge torrents
  for (let i = 0; i < indices0.length; i += 100) {
    const slice = indices0.slice(i, i + 100).join('|');
    const body = new URLSearchParams({ hash, id: slice, priority: String(priority) }).toString();
    await qbtFetch(
      cfg,
      '/api/v2/torrents/filePrio',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      },
      8000,
    );
  }
}

export interface SeedboxMagnetInspectResult {
  status: 'ready' | 'pending' | 'unavailable';
  infoHash?: string;
  title?: string;
  files?: InspectedFileItem[];
  totalSizeBytes?: number;
  torrentB64?: string | null;
  isPrivate?: boolean;
  trackerTier?: TorrentTrackerTier;
  trackerLabel?: string | null;
  alreadyOnSeedbox?: boolean;
}

async function exportAndBuildMagnetResult(
  cfg: SeedboxConfig,
  hash: string,
  infoRaw: QbtRawTorrent,
  qFiles: QbtRawFile[],
  isExisting: boolean,
): Promise<SeedboxMagnetInspectResult> {
  const title = String(infoRaw.name || 'Torrent');
  const files = mapQbtFilesToInspected(title, qFiles, isExisting);
  const totalSizeBytes = files.reduce((a, f) => a + (f.sizeBytes || 0), 0);
  const cls = await detectQbtTorrentClassification(cfg, hash, infoRaw, 4000);
  let torrentB64: string | null = null;
  try {
    const exp = await qbtFetch(cfg, `/api/v2/torrents/export?hash=${encodeURIComponent(hash)}`, {}, 8000);
    if (exp.ok) {
      const buf = new Uint8Array(await exp.arrayBuffer());
      if (buf.byteLength > 0 && buf.byteLength <= 2_500_000) {
        torrentB64 = toBase64(buf);
      }
    }
  } catch {
    // Export optional
  }
  if (!isExisting) {
    // Clean up temporary metadata-only probe entry immediately
    await qbtFetch(
      cfg,
      '/api/v2/torrents/delete',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ hashes: hash, deleteFiles: 'true' }).toString(),
      },
      6000,
    ).catch(() => {});
  }
  return {
    status: 'ready',
    infoHash: hash,
    title,
    files,
    totalSizeBytes,
    torrentB64,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    alreadyOnSeedbox: isExisting,
  };
}

/**
 * Fast magnet metadata inspection via Giga-Rapid qBittorrent (`stopCondition=MetadataReceived`, 0 payload bytes).
 * Runs inside Vercel with 0 GitHub Actions runs; seamlessly returns 'pending' or 'unavailable' for fallback.
 */
export async function inspectMagnetViaSeedbox(
  env: Env,
  magnetUri: string,
  timeoutMs = 15_000,
): Promise<SeedboxMagnetInspectResult> {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { status: 'unavailable' };
  const settings = await getAppSettings(env).catch(() => null);
  if (settings && settings.seedboxEnabled === false) return { status: 'unavailable' };

  const hash = extractMagnetInfoHashHex(magnetUri);
  if (!hash) return { status: 'unavailable' };

  try {
    const existingArr = await qbtJson<QbtRawTorrent[]>(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(hash)}`,
      {},
      4000,
    );
    const existing = Array.isArray(existingArr) ? existingArr[0] : null;
    if (existing) {
      const isTemp = parseTags(existing.tags).includes(SQUASH_INSPECT_TAG);
      if (!String(existing.state || '').toLowerCase().includes('metadl')) {
        const qFiles = await qbtJson<QbtRawFile[]>(
          cfg,
          `/api/v2/torrents/files?hash=${encodeURIComponent(hash)}`,
          {},
          5000,
        );
        if (qFiles?.length) {
          return await exportAndBuildMagnetResult(cfg, hash, existing, qFiles, !isTemp);
        }
      }
      if (!isTemp) {
        // User's own magnet is currently resolving metadata; don't disturb it
        return { status: 'pending', infoHash: hash };
      }
    } else {
      let probeUrl = magnetUri.trim();
      const magTrs = extractMagnetTrackers(probeUrl);
      const magCls = classifyTorrentTrackers(false, magTrs);
      // For bare/weak PUBLIC magnets only (never private/registered!), append public trackers so metadata resolves even with DHT OFF
      if (magCls.tier === 'public' && !magCls.isRatioTracked && magTrs.length < 2) {
        const existingSet = new Set(magTrs.map((t) => t.toLowerCase()));
        const extra = PUBLIC_TRACKERS_SEEDBOX.filter((t) => !existingSet.has(t.toLowerCase()))
          .map((t) => `&tr=${encodeURIComponent(t)}`)
          .join('');
        probeUrl = `${probeUrl}${extra}`;
      }
      const fd = new FormData();
      fd.append('urls', probeUrl);
      fd.append('stopCondition', 'MetadataReceived');
      fd.append('tags', SQUASH_INSPECT_TAG);
      fd.append('category', SQUASH_INSPECT_TAG);
      fd.append('autoTMM', 'false');
      fd.append('contentLayout', 'Original');
      const addRes = await qbtFetch(cfg, '/api/v2/torrents/add', { method: 'POST', body: fd }, 8000);
      if (!addRes.ok) return { status: 'unavailable' };
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1100));
      const arr = await qbtJson<QbtRawTorrent[]>(
        cfg,
        `/api/v2/torrents/info?hashes=${encodeURIComponent(hash)}`,
        {},
        4000,
      ).catch(() => []);
      const cur = arr?.[0];
      if (!cur) continue;
      if (!String(cur.state || '').toLowerCase().includes('metadl') && Number(cur.size || 0) > 0) {
        const qFiles = await qbtJson<QbtRawFile[]>(
          cfg,
          `/api/v2/torrents/files?hash=${encodeURIComponent(hash)}`,
          {},
          5000,
        ).catch(() => []);
        if (qFiles?.length) {
          const isTemp = parseTags(cur.tags).includes(SQUASH_INSPECT_TAG);
          return await exportAndBuildMagnetResult(cfg, hash, cur, qFiles, !isTemp);
        }
      }
    }
    return { status: 'pending', infoHash: hash };
  } catch {
    return { status: 'unavailable' };
  }
}

export async function pollSeedboxMagnetInspection(
  env: Env,
  magnetUri: string,
  cleanupIfPending = false,
): Promise<SeedboxMagnetInspectResult> {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { status: 'unavailable' };
  const hash = extractMagnetInfoHashHex(magnetUri);
  if (!hash) return { status: 'unavailable' };

  try {
    const arr = await qbtJson<QbtRawTorrent[]>(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(hash)}`,
      {},
      4500,
    );
    const cur = arr?.[0];
    if (!cur) return { status: 'unavailable' };
    const isTemp = parseTags(cur.tags).includes(SQUASH_INSPECT_TAG);
    if (!String(cur.state || '').toLowerCase().includes('metadl') && Number(cur.size || 0) > 0) {
      const qFiles = await qbtJson<QbtRawFile[]>(
        cfg,
        `/api/v2/torrents/files?hash=${encodeURIComponent(hash)}`,
        {},
        5000,
      );
      if (qFiles?.length) {
        return await exportAndBuildMagnetResult(cfg, hash, cur, qFiles, !isTemp);
      }
    }
    if (cleanupIfPending && isTemp) {
      await deleteSeedboxTorrent(env, hash, true).catch(() => {});
      return { status: 'unavailable' };
    }
    return { status: 'pending', infoHash: hash };
  } catch {
    return { status: 'unavailable' };
  }
}

export interface StageTorrentParams {
  sourceUrl: string;
  infoHash?: string | null;
  torrentB64?: string | null;
  wantedIds1Based: Set<number> | null; // null means ALL files
  wantedRelPaths?: Set<string> | null; // normalized relative paths for path-first matching
  selectedBytes?: number | null;
  isPrivateHint?: boolean;
  trackerTierHint?: TorrentTrackerTier;
  ratioLimit?: number | null; // >0 custom, -1 unlimited, null/undefined = Settings default
  isMultiFileHint?: boolean;
  cleanup: SeedboxCleanupPolicy;
  settings: AppSettings;
}

export interface SeedboxRawFileSnapshot {
  index: number;
  name: string;
  size: number;
  progress: number;
  priority: number;
}

export interface StagedSeedboxResult {
  hash: string;
  savePath: string;
  seedboxOwned: boolean;
  alreadyPresent: boolean;
  isPrivate: boolean;
  trackerTier: TorrentTrackerTier;
  trackerLabel: string | null;
  publicAutoUpload: boolean;
  initialUpLimitBytes: number;
  readyNow: boolean;
  initialProgress: number;
  fileSnapshot?: SeedboxRawFileSnapshot[];
}

export function evaluateSeedboxFilesReadiness(
  qFiles: SeedboxRawFileSnapshot[],
  wantedIds1Based: Set<number> | null,
  wantedRelPaths: Set<string> | null,
  existingPartialDefault = true,
): { ready: boolean; progress: number; totalBytes: number; matchedCount: number } {
  if (!qFiles.length) return { ready: false, progress: 0, totalBytes: 0, matchedCount: 0 };
  const normPaths = wantedRelPaths && wantedRelPaths.size > 0 ? wantedRelPaths : null;
  const barePaths = normPaths ? new Set(Array.from(normPaths).filter((p) => !p.includes('/'))) : null;

  const entries = qFiles.map((f, i) => {
    const idx0 = typeof f.index === 'number' ? f.index : i;
    const fullNorm = normalizeRelPath(f.name);
    const slash = fullNorm.indexOf('/');
    const strippedNorm = slash > 0 ? fullNorm.slice(slash + 1) : fullNorm;
    const baseNorm = fullNorm.split('/').pop() || fullNorm;
    return { f, idx0, fullNorm, strippedNorm, baseNorm };
  });

  let matchedIdxSet: Set<number> | null = null;
  if (normPaths) {
    const byPath = new Set<number>();
    for (const e of entries) {
      if (
        normPaths.has(e.fullNorm) ||
        normPaths.has(e.strippedNorm) ||
        (barePaths && barePaths.size > 0 && barePaths.has(e.baseNorm))
      ) {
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
    matchedCount,
  };
}

export async function getSeedboxTorrentRawFiles(
  env: Env,
  hash: string,
  timeoutMs = 6000,
): Promise<SeedboxRawFileSnapshot[]> {
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return [];
  const cfg = getSeedboxConfig(env);
  if (!cfg) return [];
  try {
    const qFiles = await qbtJson<QbtRawFile[]>(
      cfg,
      `/api/v2/torrents/files?hash=${encodeURIComponent(clean)}`,
      {},
      timeoutMs,
    );
    return (qFiles || []).map((f, i) => ({
      index: typeof f.index === 'number' ? f.index : i,
      name: String(f.name || ''),
      size: Number(f.size || 0),
      progress: Math.max(0, Math.min(1, Number(f.progress || 0))),
      priority: Number(f.priority ?? 1),
    }));
  } catch {
    return [];
  }
}

export async function setSeedboxTorrentUploadLimit(
  env: Env,
  hash: string,
  limitBytes: number,
): Promise<boolean> {
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return false;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return false;
  try {
    const res = await qbtFetch(
      cfg,
      '/api/v2/torrents/setUploadLimit',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ hashes: clean, limit: String(Math.max(0, Math.round(limitBytes))) }).toString(),
      },
      6000,
    );
    return res.ok;
  } catch {
    return false;
  }
}

export async function setSeedboxPrivacy(
  env: Env,
  opts: { dht: boolean; pex: boolean; lsd: boolean },
): Promise<{ ok: boolean; dht?: boolean; pex?: boolean; lsd?: boolean; error?: string }> {
  const cfg = getSeedboxConfig(env);
  if (!cfg) return { ok: false, error: 'Seedbox is not configured' };
  try {
    const payload = JSON.stringify({
      dht: Boolean(opts.dht),
      pex: Boolean(opts.pex),
      lsd: Boolean(opts.lsd),
    });
    const res = await qbtFetch(
      cfg,
      '/api/v2/app/setPreferences',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ json: payload }).toString(),
      },
      8000,
    );
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      return { ok: false, error: `qBittorrent rejected preference update (HTTP ${res.status}${t ? `: ${t.slice(0, 100)}` : ''})` };
    }
    const verify = await qbtJson<{ dht?: boolean; pex?: boolean; lsd?: boolean }>(
      cfg,
      '/api/v2/app/preferences',
      {},
      6000,
    ).catch(() => null);
    return {
      ok: true,
      dht: typeof verify?.dht === 'boolean' ? verify.dht : Boolean(opts.dht),
      pex: typeof verify?.pex === 'boolean' ? verify.pex : Boolean(opts.pex),
      lsd: typeof verify?.lsd === 'boolean' ? verify.lsd : Boolean(opts.lsd),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not update Seedbox preferences' };
  }
}

function resolvePublicUploadPolicy(settings: AppSettings): { upLimitBytes: number; autoUpload: boolean } {
  const raw = typeof settings.seedboxPublicUploadLimitKbps === 'number' ? settings.seedboxPublicUploadLimitKbps : -1;
  if (raw < 0) return { upLimitBytes: 51_200, autoUpload: true }; // Auto: start at 50 KB/s + safe smart boost on rare swarms
  if (raw === 0) return { upLimitBytes: 0, autoUpload: false }; // Normal qBt global cap
  return { upLimitBytes: Math.max(5_120, Math.round(raw * 1024)), autoUpload: false };
}

function resolvePrivateRatioString(ratioOverride: number | null | undefined, settings: AppSettings): string {
  if (typeof ratioOverride === 'number' && Number.isFinite(ratioOverride)) {
    if (ratioOverride < 0) return '-1'; // Unlimited
    if (ratioOverride > 0) return String(Math.min(50, Math.round(ratioOverride * 100) / 100));
  }
  return settings.seedboxPrivateMaxRatio > 0 ? String(settings.seedboxPrivateMaxRatio) : '-2';
}

async function applySeedboxTorrentPolicy(
  cfg: SeedboxConfig,
  hash: string,
  infoRaw: QbtRawTorrent,
  wantedCount: number,
  cls: TorrentTrackerClassification,
  ratioOverride: number | null | undefined,
  settings: AppSettings,
): Promise<{ publicAutoUpload: boolean; initialUpLimitBytes: number }> {
  const isPublic = cls.tier === 'public';
  const pubPol = resolvePublicUploadPolicy(settings);
  const ratioLimit = isPublic ? '0' : resolvePrivateRatioString(ratioOverride, settings);
  const seedingTimeLimit = isPublic ? '0' : '-2';
  const shareLimitAction = isPublic ? 'Stop' : 'Default';
  const upLimit = isPublic ? pubPol.upLimitBytes : 0;
  const wantSeq = isPublic && settings.seedboxPublicSequential !== false && wantedCount > 1;
  const curSeq = Boolean(infoRaw.seq_dl);
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };

  const tasks: Promise<unknown>[] = [
    qbtFetch(
      cfg,
      '/api/v2/torrents/setShareLimits',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          hashes: hash,
          ratioLimit,
          seedingTimeLimit,
          inactiveSeedingTimeLimit: '-2',
          shareLimitAction,
        }).toString(),
      },
      6000,
    ).catch(() => {}),
    qbtFetch(
      cfg,
      '/api/v2/torrents/setUploadLimit',
      {
        method: 'POST',
        headers,
        body: new URLSearchParams({ hashes: hash, limit: String(upLimit) }).toString(),
      },
      6000,
    ).catch(() => {}),
  ];

  if (wantSeq !== curSeq) {
    tasks.push(
      qbtFetch(
        cfg,
        '/api/v2/torrents/toggleSequentialDownload',
        { method: 'POST', headers, body: new URLSearchParams({ hashes: hash }).toString() },
        6000,
      ).catch(() => {}),
    );
  }

  // Strictly PUBLIC torrents ONLY: append reliable public trackers so downloads stay fast even with global DHT/PeX OFF!
  if (isPublic && !cls.isRatioTracked) {
    tasks.push(
      qbtFetch(
        cfg,
        '/api/v2/torrents/addTrackers',
        {
          method: 'POST',
          headers,
          body: new URLSearchParams({ hash, urls: PUBLIC_TRACKERS_SEEDBOX.join('\n') }).toString(),
        },
        6000,
      ).catch(() => {}),
    );
  }

  await Promise.all(tasks);
  return {
    publicAutoUpload: isPublic && pubPol.autoUpload,
    initialUpLimitBytes: upLimit,
  };
}

export async function stageTorrentOnSeedbox(
  env: Env,
  params: StageTorrentParams,
): Promise<StagedSeedboxResult> {
  const cfg = getSeedboxConfig(env);
  if (!cfg) throw new Error('Seedbox is not configured');

  let knownHash = (params.infoHash || '').trim().toLowerCase() || null;
  if (!knownHash && params.sourceUrl.toLowerCase().startsWith('seedbox://')) {
    const m = params.sourceUrl.match(/^seedbox:\/\/([a-f0-9]{32,64})/i);
    if (m) knownHash = m[1].toLowerCase();
  }
  if (!knownHash && params.sourceUrl.toLowerCase().startsWith('magnet:')) {
    knownHash = extractMagnetInfoHashHex(params.sourceUrl);
  }

  // 1. Check if torrent ALREADY exists on Giga-Rapid (personal or previous Squash wave)
  let existing: QbtRawTorrent | null = null;
  if (knownHash) {
    const arr = await qbtJson<QbtRawTorrent[]>(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(knownHash)}`,
      {},
      6000,
    ).catch(() => []);
    if (arr?.[0]) {
      const tags = parseTags(arr[0].tags);
      if (tags.includes(SQUASH_INSPECT_TAG)) {
        // Remove stale inspect entry so we add cleanly with proper category/ratio/filePrio
        await deleteSeedboxTorrent(env, knownHash, true).catch(() => {});
      } else {
        existing = arr[0];
      }
    }
  }

  const resolveWantedIndices = (
    qFiles: QbtRawFile[],
    existingTorrent = false,
  ): { wanted: number[]; unwanted: number[]; needsDownload: boolean } => {
    const wanted: number[] = [];
    const unwanted: number[] = [];
    let needsDownload = false;
    const normPaths = params.wantedRelPaths && params.wantedRelPaths.size > 0 ? params.wantedRelPaths : null;
    const barePaths = normPaths ? new Set(Array.from(normPaths).filter((p) => !p.includes('/'))) : null;
    const idSet = params.wantedIds1Based;

    const entries = qFiles.map((f, i) => {
      const idx0 = typeof f.index === 'number' ? f.index : i;
      const rawName = String(f.name || '');
      const fullNorm = normalizeRelPath(rawName);
      const slash = fullNorm.indexOf('/');
      const strippedNorm = slash > 0 ? fullNorm.slice(slash + 1) : fullNorm;
      const baseNorm = fullNorm.split('/').pop() || fullNorm;
      return { f, idx0, fullNorm, strippedNorm, baseNorm };
    });

    // Pass 1: path-first match (prevents BEP-47 padding-file index shifts from selecting wrong files)
    let matchedIdxSet: Set<number> | null = null;
    if (normPaths) {
      const byPath = new Set<number>();
      for (const e of entries) {
        if (
          normPaths.has(e.fullNorm) ||
          normPaths.has(e.strippedNorm) ||
          (barePaths && barePaths.size > 0 && barePaths.has(e.baseNorm))
        ) {
          byPath.add(e.idx0);
        }
      }
      if (byPath.size > 0) matchedIdxSet = byPath;
    }

    for (const e of entries) {
      let isWanted = false;
      if (!idSet && !normPaths) {
        // For an existing partial torrent with no explicit file filter (e.g. Telegram /seedbox),
        // ONLY target files already downloaded or actively wanted — never expand skipped priority=0 files!
        isWanted = existingTorrent
          ? Number(e.f.progress || 0) >= 0.9999 || Number(e.f.priority ?? 1) > 0
          : true;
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
    const cls = await detectQbtTorrentClassification(cfg, knownHash, existing, 5000);
    const qFiles = await qbtJson<QbtRawFile[]>(
      cfg,
      `/api/v2/torrents/files?hash=${encodeURIComponent(knownHash)}`,
      {},
      8000,
    ).catch(() => []);

    let existingReadyNow = Number(existing.progress || 0) >= 0.9999 && !DL_STATES.has(String(existing.state || ''));
    let existingProg = Math.max(0, Math.min(1, Number(existing.progress || 0)));
    const fileSnapshot: SeedboxRawFileSnapshot[] = qFiles.map((f, i) => ({
      index: typeof f.index === 'number' ? f.index : i,
      name: String(f.name || ''),
      size: Number(f.size || 0),
      progress: Math.max(0, Math.min(1, Number(f.progress || 0))),
      priority: Number(f.priority ?? 1),
    }));

    if (qFiles.length > 0) {
      const { wanted, needsDownload } = resolveWantedIndices(qFiles, true);
      existingReadyNow = !needsDownload && wanted.length > 0;
      const evalRes = evaluateSeedboxFilesReadiness(
        fileSnapshot,
        params.wantedIds1Based,
        params.wantedRelPaths || null,
        true,
      );
      if (evalRes.matchedCount > 0) {
        existingProg = evalRes.progress;
        existingReadyNow = evalRes.ready;
      }
      const qByIdx = new Map<number, QbtRawFile>();
      for (let i = 0; i < qFiles.length; i++) {
        const idx0 = typeof qFiles[i].index === 'number' ? qFiles[i].index! : i;
        qByIdx.set(idx0, qFiles[i]);
      }
      // NEVER downgrade existing files — ONLY upgrade newly requested priority=0 files that aren't already 100% on disk!
      const toUpgrade: number[] = [];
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
      // Guard Seedbox disk BEFORE enabling new files on a partial torrent!
      if (newUpgradeBytes > 0) {
        const health = await getSeedboxHealth(env, { timeoutMs: 10_000, settings: params.settings, skipVersion: true });
        if (!health.ok) {
          throw new Error(health.error || 'Seedbox is offline');
        }
        if (typeof health.effectiveFreeBytes === 'number' && newUpgradeBytes > health.effectiveFreeBytes) {
          const freeGb = (health.effectiveFreeBytes / GIB).toFixed(1);
          const needGb = (newUpgradeBytes / GIB).toFixed(1);
          throw new Error(
            `Not enough Seedbox free space (${freeGb} GiB safe free < ${needGb} GiB new download). Select already-downloaded files or switch Download to Runner.`,
          );
        }
      }
      if (toUpgrade.length > 0) {
        await setQbtFilePrio(cfg, knownHash, toUpgrade, 1);
      }
      if (needsDownload && (PAUSED_STATES.has(String(existing.state || '')) || toUpgrade.length > 0)) {
        await startOrResumeQbt(cfg, knownHash);
      }
    }

    const pubPol = resolvePublicUploadPolicy(params.settings);
    return {
      hash: knownHash,
      savePath: String(existing.save_path || ''),
      seedboxOwned,
      alreadyPresent: true,
      isPrivate: cls.isRatioTracked,
      trackerTier: cls.tier,
      trackerLabel: cls.trackerLabel,
      publicAutoUpload: seedboxOwned && cls.tier === 'public' && pubPol.autoUpload,
      initialUpLimitBytes: seedboxOwned && cls.tier === 'public' ? pubPol.upLimitBytes : 0,
      readyNow: existingReadyNow,
      initialProgress: existingProg,
      ...(fileSnapshot.length > 0 ? { fileSnapshot } : {}),
    };
  }

  // 2. Brand-new torrent: verify effective free space first!
  if (params.sourceUrl.toLowerCase().startsWith('seedbox://')) {
    throw new Error('Selected torrent is no longer present on Seedbox.');
  }
  const health = await getSeedboxHealth(env, { timeoutMs: 10_000, settings: params.settings, skipVersion: true });
  if (!health.ok) {
    throw new Error(health.error || 'Seedbox is currently offline');
  }
  if (
    params.selectedBytes &&
    params.selectedBytes > 0 &&
    typeof health.effectiveFreeBytes === 'number' &&
    params.selectedBytes > health.effectiveFreeBytes
  ) {
    const freeGb = (health.effectiveFreeBytes / GIB).toFixed(1);
    const needGb = (params.selectedBytes / GIB).toFixed(1);
    throw new Error(`Not enough Seedbox free space (${freeGb} GiB safe free < ${needGb} GiB selected)`);
  }

  // Add torrent to qBittorrent (stopped=true for .torrent so unwanted files never download!)
  const magCls = params.sourceUrl.toLowerCase().startsWith('magnet:')
    ? classifyTorrentTrackers(Boolean(params.isPrivateHint), extractMagnetTrackers(params.sourceUrl))
    : null;
  const initialTier: TorrentTrackerTier =
    params.trackerTierHint ||
    (params.isPrivateHint ? 'private' : magCls ? magCls.tier : 'public');
  const initialIsPublic = initialTier === 'public';
  const pubPol = resolvePublicUploadPolicy(params.settings);
  const ratioLim = initialIsPublic ? '0' : resolvePrivateRatioString(params.ratioLimit, params.settings);
  const initWantMulti = Boolean(
    params.isMultiFileHint ||
      (params.wantedIds1Based && params.wantedIds1Based.size > 1) ||
      (params.wantedRelPaths && params.wantedRelPaths.size > 1),
  );
  const hasTorrentBytes = Boolean(params.torrentB64);
  const rawTorrentBytes = hasTorrentBytes && params.torrentB64 ? fromBase64(params.torrentB64) : null;

  const buildAddForm = (): FormData => {
    const fd = new FormData();
    fd.append('tags', SQUASH_AUTO_TAG);
    fd.append('category', SQUASH_CATEGORY);
    fd.append('autoTMM', 'false');
    fd.append('contentLayout', 'Original');
    fd.append('ratioLimit', ratioLim);
    fd.append('seedingTimeLimit', initialIsPublic ? '0' : '-2');
    fd.append('shareLimitAction', initialIsPublic ? 'Stop' : 'Default');
    if (initialIsPublic && pubPol.upLimitBytes > 0) {
      fd.append('upLimit', String(pubPol.upLimitBytes));
    }
    if (initialIsPublic && params.settings.seedboxPublicSequential !== false && initWantMulti) {
      fd.append('sequentialDownload', 'true');
    }
    if (rawTorrentBytes) {
      const ab = new ArrayBuffer(rawTorrentBytes.byteLength);
      new Uint8Array(ab).set(rawTorrentBytes);
      fd.append('stopped', 'true');
      fd.append('paused', 'true');
      fd.append('torrents', new Blob([ab], { type: 'application/x-bittorrent' }), 'target.torrent');
    } else {
      if (params.wantedIds1Based || (params.wantedRelPaths && params.wantedRelPaths.size > 0)) {
        fd.append('stopCondition', 'MetadataReceived');
      }
      let addUrl = params.sourceUrl.trim();
      // For bare/trackerless PUBLIC magnets added without prior inspect, attach public trackers so metadata resolves even with DHT OFF
      if (initialIsPublic && !params.isPrivateHint && addUrl.toLowerCase().startsWith('magnet:')) {
        const curTrs = extractMagnetTrackers(addUrl);
        if (curTrs.length < 2) {
          const curSet = new Set(curTrs.map((t) => t.toLowerCase()));
          const extra = PUBLIC_TRACKERS_SEEDBOX.filter((t) => !curSet.has(t.toLowerCase()))
            .map((t) => `&tr=${encodeURIComponent(t)}`)
            .join('');
          addUrl = `${addUrl}${extra}`;
        }
      }
      fd.append('urls', addUrl);
    }
    return fd;
  };

  let addSucceeded = false;
  let lastAddErr: Error | null = null;
  for (let addTry = 1; addTry <= 2; addTry++) {
    try {
      const addRes = await qbtFetch(
        cfg,
        '/api/v2/torrents/add',
        { method: 'POST' },
        18_000,
        { retries: 0, buildBody: buildAddForm },
      );
      const addTxt = (await addRes.text().catch(() => '')).trim();
      if (addRes.ok && !addTxt.toLowerCase().includes('fails')) {
        addSucceeded = true;
        break;
      }
      lastAddErr = new Error(
        `Seedbox rejected torrent (HTTP ${addRes.status}${addTxt ? `: ${addTxt.slice(0, 120)}` : ''})`,
      );
      if (!isRetryableStatus(addRes.status)) break;
    } catch (err) {
      lastAddErr = err instanceof Error ? err : new Error('Seedbox add request failed');
      if (!isRetryableError(err)) break;
    }
    // Before retrying /torrents/add, check whether qBittorrent actually accepted it before a response drop!
    if (knownHash) {
      const already = await qbtJson<QbtRawTorrent[]>(
        cfg,
        `/api/v2/torrents/info?hashes=${encodeURIComponent(knownHash)}`,
        {},
        5000,
      ).catch(() => []);
      if (already?.[0]) {
        addSucceeded = true;
        break;
      }
    }
    await sleepMs(600);
  }
  if (!addSucceeded) {
    throw lastAddErr || new Error('Seedbox rejected torrent');
  }

  // Locate newly added torrent & wait briefly for file list so selective priority applies before downloading
  let addedInfo: QbtRawTorrent | null = null;
  let qFiles: QbtRawFile[] = [];
  const waitDeadline = Date.now() + (hasTorrentBytes ? 15_000 : 18_000);
  while (Date.now() < waitDeadline) {
    await new Promise((r) => setTimeout(r, 600));
    const qs = knownHash
      ? `/api/v2/torrents/info?hashes=${encodeURIComponent(knownHash)}`
      : `/api/v2/torrents/info?tag=${encodeURIComponent(SQUASH_AUTO_TAG)}&sort=added_on&reverse=true`;
    const arr = await qbtJson<QbtRawTorrent[]>(cfg, qs, {}, 6000).catch(() => []);
    if (arr?.[0]) {
      addedInfo = arr[0];
      knownHash = String(addedInfo.hash || knownHash || '').toLowerCase();
      if (knownHash && addedInfo.state !== 'metaDL') {
        qFiles = await qbtJson<QbtRawFile[]>(
          cfg,
          `/api/v2/torrents/files?hash=${encodeURIComponent(knownHash)}`,
          {},
          6000,
        ).catch(() => []);
        if (qFiles.length > 0) break;
      }
    }
  }

  if (!knownHash || !addedInfo) {
    throw new Error('Torrent was added to Seedbox but hash did not appear in time.');
  }

  let wantedCount = qFiles.length;
  if (qFiles.length > 1 && (params.wantedIds1Based || (params.wantedRelPaths && params.wantedRelPaths.size > 0))) {
    const { wanted, unwanted } = resolveWantedIndices(qFiles);
    wantedCount = wanted.length || qFiles.length;
    if (unwanted.length > 0 && wanted.length > 0) {
      await setQbtFilePrio(cfg, knownHash, unwanted, 0);
      await setQbtFilePrio(cfg, knownHash, wanted, 1);
    }
  }

  // Re-classify after metadata/trackers resolve (essential for magnets!) and enforce exact policy BEFORE starting!
  const fallbackCls: TorrentTrackerClassification = {
    tier: initialTier,
    isRatioTracked: initialTier !== 'public',
    trackerLabel: magCls?.trackerLabel ?? null,
  };
  const cls = await detectQbtTorrentClassification(cfg, knownHash, addedInfo, 4000).catch(() => fallbackCls);
  const applied = await applySeedboxTorrentPolicy(
    cfg,
    knownHash,
    addedInfo,
    wantedCount,
    cls,
    params.ratioLimit,
    params.settings,
  );
  await startOrResumeQbt(cfg, knownHash);

  const addedProg = Math.max(0, Math.min(1, Number(addedInfo.progress || 0)));
  const addedSnapshot: SeedboxRawFileSnapshot[] = qFiles.map((f, i) => ({
    index: typeof f.index === 'number' ? f.index : i,
    name: String(f.name || ''),
    size: Number(f.size || 0),
    progress: Math.max(0, Math.min(1, Number(f.progress || 0))),
    priority: Number(f.priority ?? 1),
  }));
  return {
    hash: knownHash,
    savePath: String(addedInfo.save_path || ''),
    seedboxOwned: true,
    alreadyPresent: false,
    isPrivate: cls.isRatioTracked,
    trackerTier: cls.tier,
    trackerLabel: cls.trackerLabel,
    publicAutoUpload: applied.publicAutoUpload,
    initialUpLimitBytes: applied.initialUpLimitBytes,
    readyNow: addedProg >= 0.9999 && !DL_STATES.has(String(addedInfo.state || '')),
    initialProgress: addedProg,
    ...(addedSnapshot.length > 0 ? { fileSnapshot: addedSnapshot } : {}),
  };
}

/**
 * Safe post-batch auto-cleanup: deletes a Squash-owned torrent from Giga-Rapid ONLY when:
 * 1. Zero active sibling jobs still reference this seedboxHash
 * 2. Zero sibling jobs in the latest run failed (preserves instant Retry cache!)
 * 3. Completed jobs explicitly requested `seedboxOwned === true && seedboxCleanup === 'delete_after'`
 * 4. The torrent on Giga-Rapid still carries the `squash-auto` tag (never touches personal torrents!)
 */
export async function maybeAutoCleanupSeedboxHash(env: Env, hash: string): Promise<boolean> {
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return false;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return false;

  try {
    const { results } = await env.DB.prepare(
      `SELECT id, batch_id, status, config_json, created_at
       FROM jobs
       WHERE source_type IN ('torrent','magnet') AND INSTR(LOWER(config_json), ?) > 0
       ORDER BY created_at DESC LIMIT 80`,
    )
      .bind(clean)
      .all<{ id: string; batch_id: string | null; status: string; config_json: string; created_at: string }>();

    const matching = (results || [])
      .map((r) => ({ ...r, cfg: safeJsonParse<Record<string, unknown>>(r.config_json, {}) }))
      .filter((r) => String(r.cfg.seedboxHash || '').toLowerCase() === clean);

    if (!matching.length) return false;

    // Never delete if ANY job referencing this hash is still active
    if (matching.some((r) => !['completed', 'failed', 'cancelled'].includes(r.status))) {
      return false;
    }

    // Scope failure check to the latest batch (or single latest job)
    const latest = matching[0];
    const scope = latest.batch_id
      ? matching.filter((r) => r.batch_id === latest.batch_id)
      : [latest];

    if (scope.some((r) => r.status === 'failed')) {
      return false; // Preserve seedbox files for instant Retry!
    }
    const wantsDelete =
      scope.some((r) => r.status === 'completed') &&
      scope.every((r) => r.cfg.seedboxOwned === true && r.cfg.seedboxCleanup === 'delete_after');
    if (!wantsDelete) return false;

    // Extra safety belt: confirm torrent on Giga-Rapid still carries squash-auto tag!
    const infoArr = await qbtJson<QbtRawTorrent[]>(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`,
      {},
      5000,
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

/**
 * Safe cleanup when a user explicitly cancels a Squash-owned `delete_after` Seedbox job:
 * removes the `squash-auto` torrent only if zero active sibling jobs still reference it.
 */
export async function maybeCleanupCancelledSeedboxHash(env: Env, hash: string, cancelledJobId: string): Promise<boolean> {
  const clean = String(hash || '').trim().toLowerCase();
  if (!/^[a-f0-9]{32,64}$/.test(clean)) return false;
  const cfg = getSeedboxConfig(env);
  if (!cfg) return false;
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, status, config_json
       FROM jobs
       WHERE id != ? AND source_type IN ('torrent','magnet') AND INSTR(LOWER(config_json), ?) > 0
       ORDER BY created_at DESC LIMIT 80`,
    )
      .bind(cancelledJobId, clean)
      .all<{ id: string; status: string; config_json: string }>();

    const others = (results || [])
      .map((r) => ({ ...r, cfg: safeJsonParse<Record<string, unknown>>(r.config_json, {}) }))
      .filter((r) => String(r.cfg.seedboxHash || '').toLowerCase() === clean);

    // Never touch if any other job using this hash is active or requested keep_seeding
    if (others.some((r) => !['completed', 'failed', 'cancelled'].includes(r.status))) {
      return false;
    }
    if (others.some((r) => r.cfg.seedboxCleanup === 'keep_seeding' || r.cfg.seedboxOwned === false)) {
      return false;
    }

    const infoArr = await qbtJson<QbtRawTorrent[]>(
      cfg,
      `/api/v2/torrents/info?hashes=${encodeURIComponent(clean)}`,
      {},
      6000,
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
