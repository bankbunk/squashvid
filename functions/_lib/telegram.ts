import type { Env } from './env.ts';
import { isAllowedHttpUrl, nowIso, randomId, safeJsonParse } from './env.ts';
import { decryptPayloadAesGcm, encryptPayloadAesGcm, sha256Hex, toBase64, verifyPassword } from './crypto.ts';
import { bunkrCreateAlbum, bunkrListAlbums } from './bunkr.ts';
import { cancelWorkflowRun, dispatchCompressWorkflow, isRunnerWorkflowName, listRecentRuns } from './github.ts';
import { cancelJobCleanly, saveDispatchedRunInfo } from './jobs.ts';
import { logActivity } from './activity.ts';
import {
  addPrivateBunkrAlbumId,
  ensureVisibilitySchema,
  getAppSettings,
  getComposerState,
  getDashboardStats,
  getPrivateBunkrAlbumIds,
  saveSettingKey,
} from './db.ts';
import { classifySourceUrl, filenameFromUrl } from './preflight.ts';
import {
  ARCHIVE_EXTENSIONS,
  BASE_ENCODER_CONFIG,
  BUILTIN_PRESETS,
  estimateEncodeMinutes,
  estimateOutputSizeBytes,
  formatBunkrAlbumUrl,
  MAX_PARALLEL_RUNNERS,
  VIDEO_EXTENSIONS,
} from '../../shared/presets.ts';
import {
  buildRunnerSeedboxPayload,
  getSeedboxConfig,
  getSeedboxHealth,
  listSeedboxTorrents,
  stageTorrentOnSeedbox,
} from './seedbox.ts';
import { parseTorrentBytes } from '../../shared/bencode.ts';
import type {
  AlbumMode,
  AppSettings,
  BunkrAlbum,
  DeliveryMode,
  EncoderConfig,
  JobVisibility,
  PresetDefinition,
  SourceType,
  TelegramAllowedUser,
  TelegramBotStatus,
  TelegramInboxItem,
  TelegramRecipientOption,
  TelegramSourceMeta,
} from '../../shared/types.ts';

const TG_API_BASE = 'https://api.telegram.org';
const BOT_STATE_KEY = 'telegram_bot_state';
const ALLOWED_USERS_KEY = 'telegram_allowed_users';
const AUTH_CONFIG_KEY = 'telegram_auth_config';
const AUTH_ATTEMPTS_KEY = 'telegram_auth_attempts';
const ALBUM_CACHE_TTL_MS = 5 * 60_000;
const MAX_INBOX_ITEMS = 50;
const MAX_TG_FILE_BYTES = 4_300_000_000; // Telegram Premium max is 4 GiB
const MAX_ALLOWED_USERS = 100;

const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.opus', '.ogg', '.wma']);

export interface CachedAlbumLite {
  id: string;
  name: string;
  url: string;
  uploads?: number;
  public?: boolean;
}

export type AwaitingInput =
  | { type: 'new_album' }
  | { type: 'rename'; itemId: string; itemTitle: string }
  | { type: 'crf' };

export interface TelegramBotState {
  stateKey?: string;
  presetId: string;
  crfOverride: number | null;
  speedOverride: string | null;
  audioMode: 'copy' | 'aac_192' | 'opus_128' | null;
  maxResOverride: 'source' | '1080' | '720' | null;
  filmGrainOverride: number | null;
  albumMode: AlbumMode;
  albumId: string;
  albumName: string;
  albumUrl: string;
  newAlbumName: string;
  newAlbumPublic: boolean;
  delivery: DeliveryMode;
  visibility?: JobVisibility;
  maxParallel: number;
  autoStart: boolean;
  awaitingInput: AwaitingInput | null;
  panelMessageId: number | null;
  lastPanelAt: number;
  lastMessageId: number | null;
  albumCache: CachedAlbumLite[];
  albumCacheAt: number;
}

export interface TgInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  username?: string;
}

interface TgChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
}

interface TgMediaBase {
  file_id: string;
  file_unique_id: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
  duration?: number;
  width?: number;
  height?: number;
}

interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: TgChat;
  date?: number;
  text?: string;
  caption?: string;
  media_group_id?: string;
  forward_origin?: unknown;
  forward_date?: number;
  forward_from?: unknown;
  forward_from_chat?: unknown;
  reply_to_message?: TgMessage;
  video?: TgMediaBase;
  document?: TgMediaBase;
  animation?: TgMediaBase;
  audio?: TgMediaBase;
}

interface TgCallbackQuery {
  id: string;
  from: TgUser;
  message?: TgMessage;
  data?: string;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: TgCallbackQuery;
}

export interface TelegramRuntimeHooks {
  waitUntil?: (promise: Promise<unknown>) => void;
  reconcileActiveJobs: (env: Env, opts?: { force?: boolean }) => Promise<void>;
  retryFailedBatch: (
    env: Env,
    opts?: { allowPrivate?: boolean },
  ) => Promise<{ ok: boolean; jobIds: string[]; batchId: string | null; skipped: number; error?: string }>;
  purgeCompletedRuns: (env: Env) => Promise<{ deleted: number; failed: number; remaining: number }>;
  listCustomPresets: (env: Env) => Promise<PresetDefinition[]>;
  retryJobById: (
    env: Env,
    jobId: string,
    opts?: { allowPrivate?: boolean },
  ) => Promise<{ ok: boolean; newJobId?: string; error?: string; title?: string }>;
  reassignJobAlbum: (
    env: Env,
    jobId: string,
    album: { id: string | null; name: string | null; url: string | null },
    opts?: { allowPrivate?: boolean },
  ) => Promise<{ ok: boolean; status?: string; error?: string }>;
}

export const BOT_COMMANDS = [
  { command: 'start', description: 'Open Inbox & control panel' },
  { command: 'menu', description: 'Refresh live control panel' },
  { command: 'go', description: 'Start compressing queued items' },
  { command: 'album', description: 'Pick or create Bunkr album (/album Name)' },
  { command: 'preset', description: 'Switch encoder preset' },
  { command: 'tune', description: 'Tune CRF, speed, res, audio, grain, runners' },
  { command: 'status', description: 'Live active jobs, progress, cancel & move' },
  { command: 'recent', description: 'Recent completed jobs & Bunkr links' },
  { command: 'stats', description: 'Compression savings & runner stats' },
  { command: 'rename', description: 'Rename queued item (/rename 1 New Name)' },
  { command: 'remove', description: 'Remove queued item (/remove 1)' },
  { command: 'clear', description: 'Clear queued inbox' },
  { command: 'autostart', description: 'Toggle instant auto-start for single sends' },
  { command: 'sync', description: 'Sync preset & album from Squash web app' },
  { command: 'cleanruns', description: 'Delete finished GitHub Actions runs (owner)' },
  { command: 'users', description: 'Manage allowed Telegram accounts (owner)' },
  { command: 'help', description: 'Show usage guide & shortcuts' },
];

let tableEnsured = false;

export async function ensureTelegramInboxTable(env: Env): Promise<void> {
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
      )`,
    ),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_tg_inbox_status ON telegram_inbox(status, created_at ASC)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_tg_inbox_msg ON telegram_inbox(chat_id, message_id)'),
  ]);
  tableEnsured = true;
}

function constantTimeEq(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function escHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function trunc(s: string, max: number): string {
  const clean = String(s || '').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, Math.max(1, max - 1)) + '…';
}

function fmtSize(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '?';
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(2)} GB`;
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${Math.round(bytes / 1_000)} KB`;
  return `${bytes} B`;
}

function fmtDur(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const s = Math.round(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m${String(r).padStart(2, '0')}s`;
  return `${r}s`;
}

function fmtBar(pct: number, width = 10): string {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const filled = Math.round((clamped / 100) * width);
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled));
}

function getFileExt(name: string): string {
  const base = name.split('?')[0].split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  return idx >= 0 ? base.slice(idx).toLowerCase() : '';
}

function extFromMime(mime?: string): string {
  const m = (mime || '').toLowerCase();
  if (m.includes('matroska') || m.includes('mkv')) return '.mkv';
  if (m.includes('webm')) return '.webm';
  if (m.includes('quicktime')) return '.mov';
  if (m.includes('x-msvideo') || m.includes('avi')) return '.avi';
  if (m.includes('mpeg')) return '.mp4';
  if (m.includes('mp2t')) return '.ts';
  if (m.includes('flac')) return '.flac';
  if (m.includes('opus')) return '.opus';
  if (m.includes('ogg')) return '.ogg';
  if (m.includes('mp4') || m.includes('m4a')) return m.startsWith('audio/') ? '.m4a' : '.mp4';
  if (m.includes('zip')) return '.zip';
  if (m.includes('7z')) return '.7z';
  if (m.includes('rar')) return '.rar';
  return '.mp4';
}

let credsCache: { botToken: string; ownerId: string; webhookSecret: string; at: number } | null = null;
let allowedUsersCache: { list: TelegramAllowedUser[]; at: number } | null = null;

export async function resolveTelegramCreds(
  env: Env,
  existingSettings?: AppSettings,
): Promise<{ botToken: string; ownerId: string; webhookSecret: string }> {
  if (!existingSettings && credsCache && Date.now() - credsCache.at < 60_000) {
    return { botToken: credsCache.botToken, ownerId: credsCache.ownerId, webhookSecret: credsCache.webhookSecret };
  }
  // Fast zero-D1 path when Vercel secrets are configured (still allows settings override on cold start)
  if (!existingSettings && env.TG_BOT_TOKEN && env.TG_OWNER_ID && env.TG_WEBHOOK_SECRET) {
    const out = {
      botToken: env.TG_BOT_TOKEN.trim(),
      ownerId: env.TG_OWNER_ID.trim(),
      webhookSecret: env.TG_WEBHOOK_SECRET.trim(),
    };
    credsCache = { ...out, at: Date.now() };
    return out;
  }
  const settings = existingSettings || (await getAppSettings(env));
  const botToken = (settings.telegramBotToken || env.TG_BOT_TOKEN || '').trim();
  const ownerId = (settings.telegramChatId || env.TG_OWNER_ID || '').trim();
  const webhookSecret = (env.TG_WEBHOOK_SECRET || '').trim();
  credsCache = { botToken, ownerId, webhookSecret, at: Date.now() };
  return { botToken, ownerId, webhookSecret };
}

async function setMessageReaction(botToken: string, chatId: string, messageId: number, emoji: string): Promise<void> {
  await tgApi(botToken, 'setMessageReaction', {
    chat_id: chatId,
    message_id: messageId,
    reaction: [{ type: 'emoji', emoji }],
    is_big: false,
  }).catch(() => {});
}

function runBackground(hooks: TelegramRuntimeHooks, task: () => Promise<void>): Promise<void> {
  const safe = task().catch(() => {});
  if (hooks.waitUntil) {
    hooks.waitUntil(safe);
    return Promise.resolve();
  }
  return safe;
}

export async function tgApi<T = unknown>(
  botToken: string,
  method: string,
  body?: Record<string, unknown>,
): Promise<{ ok: boolean; result?: T; description?: string; error_code?: number }> {
  try {
    const res = await fetch(`${TG_API_BASE}/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = (await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }))) as {
      ok: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
    return data;
  } catch (err) {
    return { ok: false, description: err instanceof Error ? err.message : 'Telegram request failed' };
  }
}

function hydrateInboxRow(r: Record<string, unknown>): TelegramInboxItem {
  return {
    id: String(r.id),
    kind: r.kind === 'url' ? 'url' : 'media',
    chat_id: String(r.chat_id),
    message_id: Number(r.message_id || 0),
    media_group_id: (r.media_group_id as string | null) ?? null,
    file_id: (r.file_id as string | null) ?? null,
    file_unique_id: (r.file_unique_id as string | null) ?? null,
    source_url: String(r.source_url),
    source_type: String(r.source_type || 'telegram') as SourceType,
    title: String(r.title || 'Video'),
    custom_name: (r.custom_name as string | null) ?? null,
    mime_type: (r.mime_type as string | null) ?? null,
    size_bytes: r.size_bytes !== null && r.size_bytes !== undefined ? Number(r.size_bytes) : null,
    duration_sec: r.duration_sec !== null && r.duration_sec !== undefined ? Number(r.duration_sec) : null,
    width: r.width !== null && r.width !== undefined ? Number(r.width) : null,
    height: r.height !== null && r.height !== undefined ? Number(r.height) : null,
    inspection_id: (r.inspection_id as string | null) ?? null,
    is_duplicate: Boolean(r.is_duplicate),
    duplicate_url: (r.duplicate_url as string | null) ?? null,
    status: (r.status === 'dispatched' || r.status === 'removed' ? r.status : 'queued'),
    job_id: (r.job_id as string | null) ?? null,
    created_at: String(r.created_at),
  };
}

// ---------------------------------------------------------------------------
// Multi-User Allowlist & Password Self-Enrollment Helpers
// ---------------------------------------------------------------------------

interface AuthAttemptRecord {
  count: number;
  lockedUntil: number;
}

export function normalizeTelegramUserId(raw: string): string | null {
  const clean = String(raw || '').trim();
  if (!/^\d{5,16}$/.test(clean)) return null;
  return clean;
}

export async function listTelegramAllowedUsers(env: Env, skipCache = false): Promise<TelegramAllowedUser[]> {
  if (!skipCache && allowedUsersCache && Date.now() - allowedUsersCache.at < 15_000) {
    return allowedUsersCache.list.map((u) => ({ ...u }));
  }
  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
    .bind(ALLOWED_USERS_KEY)
    .first<{ value_json: string }>();
  if (!row) {
    allowedUsersCache = { list: [], at: Date.now() };
    return [];
  }
  const raw = safeJsonParse<unknown[]>(row.value_json, []);
  if (!Array.isArray(raw)) {
    allowedUsersCache = { list: [], at: Date.now() };
    return [];
  }
  const out: TelegramAllowedUser[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const u = item as Partial<TelegramAllowedUser>;
    const id = normalizeTelegramUserId(String(u.id || ''));
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: typeof u.label === 'string' && u.label.trim() ? u.label.trim().slice(0, 60) : undefined,
      username: typeof u.username === 'string' && u.username.trim() ? u.username.trim().slice(0, 60) : undefined,
      firstName: typeof u.firstName === 'string' && u.firstName.trim() ? u.firstName.trim().slice(0, 80) : undefined,
      addedVia: u.addedVia === 'password' ? 'password' : 'admin',
      addedAt: typeof u.addedAt === 'string' && u.addedAt ? u.addedAt : nowIso(),
      lastSeenAt: typeof u.lastSeenAt === 'string' && u.lastSeenAt ? u.lastSeenAt : undefined,
    });
  }
  allowedUsersCache = { list: out.map((u) => ({ ...u })), at: Date.now() };
  return out;
}

export async function addTelegramAllowedUser(
  env: Env,
  rawId: string,
  opts?: { label?: string; username?: string; firstName?: string; addedVia?: 'password' | 'admin' },
): Promise<{ ok: boolean; error?: string; user?: TelegramAllowedUser; users: TelegramAllowedUser[] }> {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env);
  if (!id) {
    return { ok: false, error: 'Enter a valid numeric Telegram User ID (5–16 digits).', users: current };
  }
  const { botToken, ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    return { ok: false, error: 'That ID is already the permanent bot owner.', users: current };
  }
  const label = opts?.label?.trim() ? opts.label.trim().slice(0, 60) : undefined;
  let username = opts?.username?.replace(/^@+/, '').trim().slice(0, 60) || undefined;
  let firstName = opts?.firstName?.trim().slice(0, 80) || undefined;
  if (botToken && (!username || !firstName)) {
    const chatRes = await tgApi<{ username?: string; first_name?: string }>(botToken, 'getChat', { chat_id: id }).catch(
      () => ({ ok: false as const, result: undefined }),
    );
    if (chatRes.ok && chatRes.result) {
      if (!username && chatRes.result.username) username = String(chatRes.result.username).trim().slice(0, 60);
      if (!firstName && chatRes.result.first_name) firstName = String(chatRes.result.first_name).trim().slice(0, 80);
    }
  }
  const now = nowIso();

  const existingIdx = current.findIndex((u) => u.id === id);
  let saved: TelegramAllowedUser;
  if (existingIdx >= 0) {
    const prev = current[existingIdx];
    saved = {
      ...prev,
      ...(label !== undefined ? { label } : {}),
      ...(username ? { username } : {}),
      ...(firstName ? { firstName } : {}),
      lastSeenAt: opts?.addedVia === 'password' ? now : prev.lastSeenAt,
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
      addedVia: opts?.addedVia === 'password' ? 'password' : 'admin',
      addedAt: now,
      lastSeenAt: opts?.addedVia === 'password' ? now : undefined,
    };
    current.push(saved);
  }
  await saveSettingKey(env, ALLOWED_USERS_KEY, current);
  allowedUsersCache = { list: current.map((u) => ({ ...u })), at: Date.now() };
  return { ok: true, user: saved, users: current };
}

export async function removeTelegramAllowedUser(
  env: Env,
  rawId: string,
): Promise<{ ok: boolean; removed: boolean; error?: string; users: TelegramAllowedUser[] }> {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env);
  if (!id) return { ok: false, removed: false, error: 'Invalid user ID.', users: current };
  const { ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    return { ok: false, removed: false, error: 'Cannot remove the primary owner account.', users: current };
  }
  const next = current.filter((u) => u.id !== id);
  const removed = next.length !== current.length;
  if (removed) {
    await saveSettingKey(env, ALLOWED_USERS_KEY, next);
    allowedUsersCache = { list: next.map((u) => ({ ...u })), at: Date.now() };
  }
  return { ok: true, removed, users: next };
}

export interface TelegramAuthConfig {
  allowPasswordLogin: boolean;
  ownerLabel?: string;
  ownerUsername?: string;
  ownerFirstName?: string;
}

export async function getTelegramAuthConfig(env: Env): Promise<TelegramAuthConfig> {
  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
    .bind(AUTH_CONFIG_KEY)
    .first<{ value_json: string }>();
  if (!row) return { allowPasswordLogin: true };
  const parsed = safeJsonParse<Partial<TelegramAuthConfig>>(row.value_json, {});
  return {
    allowPasswordLogin: parsed.allowPasswordLogin !== false,
    ownerLabel: typeof parsed.ownerLabel === 'string' && parsed.ownerLabel.trim() ? parsed.ownerLabel.trim().slice(0, 60) : undefined,
    ownerUsername: typeof parsed.ownerUsername === 'string' && parsed.ownerUsername.trim() ? parsed.ownerUsername.trim().slice(0, 60) : undefined,
    ownerFirstName: typeof parsed.ownerFirstName === 'string' && parsed.ownerFirstName.trim() ? parsed.ownerFirstName.trim().slice(0, 80) : undefined,
  };
}

export async function setTelegramAuthConfig(
  env: Env,
  allowPasswordLogin: boolean,
): Promise<TelegramAuthConfig> {
  const prev = await getTelegramAuthConfig(env);
  const next: TelegramAuthConfig = { ...prev, allowPasswordLogin: Boolean(allowPasswordLogin) };
  await saveSettingKey(env, AUTH_CONFIG_KEY, next);
  return next;
}

export async function renameTelegramUser(
  env: Env,
  rawId: string,
  rawLabel: string,
): Promise<{
  ok: boolean;
  error?: string;
  isOwner?: boolean;
  ownerLabel?: string | null;
  user?: TelegramAllowedUser;
  users: TelegramAllowedUser[];
}> {
  const id = normalizeTelegramUserId(rawId);
  const current = await listTelegramAllowedUsers(env, true);
  if (!id) return { ok: false, error: 'Invalid Telegram user ID.', users: current };
  const cleanLabel = String(rawLabel || '').trim().slice(0, 60);
  const { ownerId } = await resolveTelegramCreds(env);
  if (ownerId && id === ownerId) {
    const prev = await getTelegramAuthConfig(env);
    const next: TelegramAuthConfig = {
      ...prev,
      ownerLabel: cleanLabel || undefined,
    };
    await saveSettingKey(env, AUTH_CONFIG_KEY, next);
    return { ok: true, isOwner: true, ownerLabel: cleanLabel || null, users: current };
  }
  const idx = current.findIndex((u) => u.id === id);
  if (idx < 0) {
    return { ok: false, error: 'Telegram user not found in allowed list.', users: current };
  }
  const updated: TelegramAllowedUser = {
    ...current[idx],
    label: cleanLabel || undefined,
  };
  current[idx] = updated;
  await saveSettingKey(env, ALLOWED_USERS_KEY, current);
  allowedUsersCache = { list: current.map((u) => ({ ...u })), at: Date.now() };
  return { ok: true, isOwner: false, user: updated, users: current };
}

export async function listTelegramRecipients(env: Env): Promise<{
  configured: boolean;
  ownerId: string | null;
  recipients: TelegramRecipientOption[];
}> {
  const [{ botToken, ownerId }, allowed, authCfg] = await Promise.all([
    resolveTelegramCreds(env),
    listTelegramAllowedUsers(env),
    getTelegramAuthConfig(env),
  ]);
  const recipients: TelegramRecipientOption[] = [];
  const cleanOwner = normalizeTelegramUserId(ownerId || '');
  if (cleanOwner) {
    recipients.push({
      id: cleanOwner,
      label: authCfg.ownerLabel,
      username: authCfg.ownerUsername,
      firstName: authCfg.ownerFirstName,
      isOwner: true,
    });
  }
  for (const u of allowed) {
    if (cleanOwner && u.id === cleanOwner) continue;
    recipients.push({
      id: u.id,
      label: u.label,
      username: u.username,
      firstName: u.firstName,
      isOwner: false,
    });
  }
  return {
    configured: Boolean(botToken && recipients.length > 0),
    ownerId: cleanOwner || null,
    recipients,
  };
}

export async function validateTelegramRecipients(
  env: Env,
  rawIds: unknown,
): Promise<{ valid: string[]; invalid: string[]; configured: boolean }> {
  const { configured, recipients } = await listTelegramRecipients(env);
  const allowedSet = new Set(recipients.map((r) => r.id));
  const arr = Array.isArray(rawIds) ? rawIds : typeof rawIds === 'string' && rawIds.trim() ? [rawIds] : [];
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  for (const item of arr) {
    const clean = normalizeTelegramUserId(String(item || ''));
    if (!clean) {
      if (String(item || '').trim()) invalid.push(String(item));
      continue;
    }
    if (seen.has(clean)) continue;
    seen.add(clean);
    if (allowedSet.has(clean)) valid.push(clean);
    else invalid.push(clean);
  }
  return { valid, invalid, configured };
}

async function touchAllowedUserProfile(env: Env, user: TgUser, allowed: TelegramAllowedUser[]): Promise<void> {
  const uid = String(user.id);
  const idx = allowed.findIndex((u) => u.id === uid);
  if (idx < 0) return;
  const cur = allowed[idx];
  const nextUname = user.username?.trim().slice(0, 60) || cur.username;
  const nextFirst = user.first_name?.trim().slice(0, 80) || cur.firstName;
  const lastMs = cur.lastSeenAt ? Date.parse(cur.lastSeenAt) : 0;
  const changed = nextUname !== cur.username || nextFirst !== cur.firstName;
  if (!changed && Number.isFinite(lastMs) && Date.now() - lastMs < 3_600_000) return;
  allowed[idx] = { ...cur, username: nextUname, firstName: nextFirst, lastSeenAt: nowIso() };
  await saveSettingKey(env, ALLOWED_USERS_KEY, allowed).catch(() => {});
}

function formatAllowedUserDisplay(u: TelegramAllowedUser): string {
  const name = u.label || u.firstName || (u.username ? `@${u.username}` : `ID ${u.id}`);
  const extra = u.username && !name.includes(`@${u.username}`) ? ` (@${u.username})` : '';
  return `${name}${extra}`;
}

export async function listTelegramInbox(
  env: Env,
  chatIdOrOpts?: string | { chatId?: string; excludeChatId?: string },
): Promise<TelegramInboxItem[]> {
  await ensureTelegramInboxTable(env);
  const chatId = typeof chatIdOrOpts === 'string' ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === 'object' ? chatIdOrOpts?.excludeChatId : undefined;
  const stmt = chatId
    ? env.DB.prepare(
        "SELECT * FROM telegram_inbox WHERE status = 'queued' AND chat_id = ? ORDER BY created_at ASC LIMIT ?",
      ).bind(String(chatId), MAX_INBOX_ITEMS)
    : excludeChatId
      ? env.DB.prepare(
          "SELECT * FROM telegram_inbox WHERE status = 'queued' AND chat_id != ? ORDER BY created_at ASC LIMIT ?",
        ).bind(String(excludeChatId), MAX_INBOX_ITEMS)
      : env.DB.prepare(
          "SELECT * FROM telegram_inbox WHERE status = 'queued' ORDER BY created_at ASC LIMIT ?",
        ).bind(MAX_INBOX_ITEMS);
  const { results } = await stmt.all<Record<string, unknown>>();
  const rows = (results || []).map(hydrateInboxRow);
  if (!chatId && rows.length > 0) {
    const [{ ownerId }, allowed] = await Promise.all([resolveTelegramCreds(env), listTelegramAllowedUsers(env)]);
    const labelMap = new Map<string, string>();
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

export async function renameTelegramInboxItem(
  env: Env,
  id: string,
  customName: string,
  chatIdOrOpts?: string | { chatId?: string; excludeChatId?: string },
): Promise<boolean> {
  await ensureTelegramInboxTable(env);
  const clean = customName.trim().slice(0, 160) || null;
  const chatId = typeof chatIdOrOpts === 'string' ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === 'object' ? chatIdOrOpts?.excludeChatId : undefined;
  const res = chatId
    ? await env.DB.prepare(
        "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND chat_id = ? AND status = 'queued'",
      )
        .bind(clean, id, String(chatId))
        .run()
    : excludeChatId
      ? await env.DB.prepare(
          "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND chat_id != ? AND status = 'queued'",
        )
          .bind(clean, id, String(excludeChatId))
          .run()
      : await env.DB.prepare(
          "UPDATE telegram_inbox SET custom_name = ? WHERE id = ? AND status = 'queued'",
        )
          .bind(clean, id)
          .run();
  return Boolean(res.meta?.changes);
}

export async function removeTelegramInboxItem(
  env: Env,
  id: string,
  chatIdOrOpts?: string | { chatId?: string; excludeChatId?: string },
): Promise<boolean> {
  await ensureTelegramInboxTable(env);
  const chatId = typeof chatIdOrOpts === 'string' ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === 'object' ? chatIdOrOpts?.excludeChatId : undefined;
  const res = chatId
    ? await env.DB.prepare(
        "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND chat_id = ? AND status = 'queued'",
      )
        .bind(id, String(chatId))
        .run()
    : excludeChatId
      ? await env.DB.prepare(
          "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND chat_id != ? AND status = 'queued'",
        )
          .bind(id, String(excludeChatId))
          .run()
      : await env.DB.prepare(
          "UPDATE telegram_inbox SET status = 'removed' WHERE id = ? AND status = 'queued'",
        )
          .bind(id)
          .run();
  return Boolean(res.meta?.changes);
}

export async function clearTelegramInbox(
  env: Env,
  chatIdOrOpts?: string | { chatId?: string; excludeChatId?: string },
): Promise<number> {
  await ensureTelegramInboxTable(env);
  const chatId = typeof chatIdOrOpts === 'string' ? chatIdOrOpts : chatIdOrOpts?.chatId;
  const excludeChatId = typeof chatIdOrOpts === 'object' ? chatIdOrOpts?.excludeChatId : undefined;
  const res = chatId
    ? await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id = ?")
        .bind(String(chatId))
        .run()
    : excludeChatId
      ? await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id != ?")
          .bind(String(excludeChatId))
          .run()
      : await env.DB.prepare("UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued'").run();
  return Number(res.meta?.changes || 0);
}

function botStateStorageKey(chatId?: string, isOwner = true): string {
  if (isOwner || !chatId) return BOT_STATE_KEY;
  return `${BOT_STATE_KEY}:${chatId}`;
}

async function getBotState(env: Env, chatId?: string, isOwner = true): Promise<TelegramBotState> {
  const storageKey = botStateStorageKey(chatId, isOwner);
  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
    .bind(storageKey)
    .first<{ value_json: string }>();
  if (row) {
    const p = safeJsonParse<Partial<TelegramBotState>>(row.value_json, {});
    return {
      stateKey: storageKey,
      presetId: p.presetId || 'asmr-av1-essential',
      crfOverride: typeof p.crfOverride === 'number' && Number.isFinite(p.crfOverride) ? p.crfOverride : null,
      speedOverride: typeof p.speedOverride === 'string' && p.speedOverride ? p.speedOverride : null,
      audioMode: p.audioMode === 'copy' || p.audioMode === 'aac_192' || p.audioMode === 'opus_128' ? p.audioMode : null,
      maxResOverride: p.maxResOverride === 'source' || p.maxResOverride === '1080' || p.maxResOverride === '720' ? p.maxResOverride : null,
      filmGrainOverride: typeof p.filmGrainOverride === 'number' && Number.isFinite(p.filmGrainOverride) ? p.filmGrainOverride : null,
      albumMode: p.albumMode === 'existing' || p.albumMode === 'create_new' || p.albumMode === 'auto_per_batch' ? p.albumMode : 'none',
      albumId: String(p.albumId || ''),
      albumName: String(p.albumName || ''),
      albumUrl: String(p.albumUrl || ''),
      newAlbumName: String(p.newAlbumName || ''),
      newAlbumPublic: Boolean(p.newAlbumPublic),
      delivery: p.delivery === 'telegram' || p.delivery === 'both' ? p.delivery : 'bunkr',
      visibility: isOwner ? (p.visibility === 'shared' ? 'shared' : 'private') : 'shared',
      maxParallel: MAX_PARALLEL_RUNNERS,
      autoStart: Boolean(p.autoStart),
      awaitingInput: p.awaitingInput || null,
      panelMessageId: typeof p.panelMessageId === 'number' ? p.panelMessageId : null,
      lastPanelAt: Number(p.lastPanelAt || 0),
      lastMessageId: typeof p.lastMessageId === 'number' ? p.lastMessageId : null,
      albumCache: Array.isArray(p.albumCache) ? p.albumCache : [],
      albumCacheAt: Number(p.albumCacheAt || 0),
    };
  }

  // First boot for additional account: start with clean default preset & no personal album pre-selected
  if (!isOwner) {
    const initUser: TelegramBotState = {
      stateKey: storageKey,
      presetId: 'asmr-av1-essential',
      crfOverride: null,
      speedOverride: null,
      audioMode: null,
      maxResOverride: null,
      filmGrainOverride: null,
      albumMode: 'none',
      albumId: '',
      albumName: '',
      albumUrl: '',
      newAlbumName: '',
      newAlbumPublic: false,
      delivery: 'both',
      visibility: 'shared',
      maxParallel: MAX_PARALLEL_RUNNERS,
      autoStart: false,
      awaitingInput: null,
      panelMessageId: null,
      lastPanelAt: 0,
      lastMessageId: null,
      albumCache: [],
      albumCacheAt: 0,
    };
    await saveSettingKey(env, storageKey, initUser);
    return initUser;
  }

  // First boot for owner: initialize seamlessly from Owner's web Composer defaults
  const comp = await getComposerState(env, 'owner');
  let albumName = '';
  let albumUrl = '';
  let albumCache: CachedAlbumLite[] = [];
  let albumCacheAt = 0;
  if (comp.albumMode === 'existing' && comp.albumId) {
    const list = await bunkrListAlbums(env).catch(() => [] as BunkrAlbum[]);
    if (list.length) {
      albumCache = list.map((a) => ({
        id: String(a.id),
        name: a.name,
        url: a.url,
        uploads: a.uploads,
        public: a.public,
      }));
      albumCacheAt = Date.now();
      const found = albumCache.find((a) => a.id === String(comp.albumId));
      if (found) {
        albumName = found.name;
        albumUrl = found.url;
      }
    }
  }
  const init: TelegramBotState = {
    stateKey: storageKey,
    presetId: comp.presetId || 'asmr-av1-essential',
    crfOverride: null,
    speedOverride: null,
    audioMode: null,
    maxResOverride: null,
    filmGrainOverride: null,
    albumMode: comp.albumMode || 'none',
    albumId: String(comp.albumId || ''),
    albumName,
    albumUrl,
    newAlbumName: comp.newAlbumName || '',
    newAlbumPublic: Boolean(comp.newAlbumPublic),
    delivery: comp.config.delivery || 'bunkr',
    visibility: 'private',
    maxParallel: MAX_PARALLEL_RUNNERS,
    autoStart: false,
    awaitingInput: null,
    panelMessageId: null,
    lastPanelAt: 0,
    lastMessageId: null,
    albumCache,
    albumCacheAt,
  };
  await saveSettingKey(env, storageKey, init);
  return init;
}

async function saveBotState(env: Env, state: TelegramBotState): Promise<void> {
  await saveSettingKey(env, state.stateKey || BOT_STATE_KEY, state);
}

async function getAlbumsCached(
  env: Env,
  state: TelegramBotState,
  force = false,
  isOwner = true,
): Promise<CachedAlbumLite[]> {
  const privateIds = isOwner ? new Set<string>() : await getPrivateBunkrAlbumIds(env);
  if (!force && state.albumCache.length > 0 && Date.now() - state.albumCacheAt < ALBUM_CACHE_TTL_MS) {
    return isOwner ? state.albumCache : state.albumCache.filter((a) => !privateIds.has(a.id));
  }
  const raw = await bunkrListAlbums(env);
  const mapped: CachedAlbumLite[] = raw
    .filter((a) => isOwner || !privateIds.has(String(a.id)))
    .map((a) => ({
      id: String(a.id),
      name: a.name,
      url: a.url,
      uploads: a.uploads,
      public: a.public,
    }));
  state.albumCache = mapped;
  state.albumCacheAt = Date.now();
  if (state.albumMode === 'existing' && state.albumId) {
    const match = mapped.find((a) => a.id === state.albumId);
    if (match) {
      state.albumName = match.name;
      state.albumUrl = match.url;
    } else if (!isOwner && privateIds.has(state.albumId)) {
      state.albumMode = 'none';
      state.albumId = '';
      state.albumName = '';
      state.albumUrl = '';
    }
  }
  await saveBotState(env, state);
  return mapped;
}

function resolveEffectiveConfig(
  state: TelegramBotState,
  allPresets: PresetDefinition[],
): { preset: PresetDefinition; config: EncoderConfig; tuned: boolean } {
  const preset = allPresets.find((p) => p.id === state.presetId) || BUILTIN_PRESETS[0];
  const cfg: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...preset.config };
  let tuned = false;

  if (state.crfOverride !== null && cfg.videoCodec !== 'none' && cfg.videoCodec !== 'copy') {
    const maxCrf = cfg.videoCodec === 'libsvtav1' ? 60 : 42;
    cfg.rateControl = 'crf';
    cfg.crf = Math.max(14, Math.min(maxCrf, Math.round(state.crfOverride)));
    tuned = true;
  }
  if (state.speedOverride && cfg.videoCodec !== 'none' && cfg.videoCodec !== 'copy') {
    cfg.encoderPreset = state.speedOverride;
    tuned = true;
  }
  if (state.maxResOverride && cfg.videoCodec !== 'none' && cfg.videoCodec !== 'copy') {
    cfg.maxResolution = state.maxResOverride;
    tuned = true;
  }
  if (state.audioMode === 'copy') {
    cfg.audioCodec = 'copy';
    tuned = true;
  } else if (state.audioMode === 'aac_192') {
    cfg.audioCodec = 'aac';
    cfg.audioBitrateKbps = 192;
    tuned = true;
  } else if (state.audioMode === 'opus_128') {
    cfg.audioCodec = 'libopus';
    cfg.audioBitrateKbps = 128;
    tuned = true;
  }
  if (state.filmGrainOverride !== null && cfg.videoCodec === 'libsvtav1') {
    cfg.av1FilmGrain = Math.max(0, Math.min(50, Math.round(state.filmGrainOverride)));
    tuned = true;
  }
  cfg.delivery = state.delivery || 'bunkr';

  return { preset, config: cfg, tuned };
}

function summarizeShortConfig(cfg: EncoderConfig): string {
  if (cfg.videoCodec === 'none') return `Audio only · ${cfg.audioCodec} · .${cfg.container}`;
  if (cfg.videoCodec === 'copy') return `Stream copy · a:${cfg.audioCodec} · .${cfg.container}`;
  const codec = cfg.videoCodec === 'libsvtav1' ? 'AV1' : cfg.videoCodec === 'libx265' ? 'HEVC' : 'H.264';
  const spd = cfg.videoCodec === 'libsvtav1' ? `P${cfg.encoderPreset}` : cfg.encoderPreset;
  const rate =
    cfg.rateControl === 'crf'
      ? `CRF ${cfg.crf}`
      : cfg.rateControl === 'target_mb'
        ? `≤${cfg.targetSizeMb}MB`
        : `${cfg.bitrateKbps}k`;
  const res = cfg.maxResolution === 'source' ? 'orig' : `≤${cfg.maxResolution}p`;
  const aud = cfg.audioCodec === 'copy' ? 'a:copy' : `${cfg.audioCodec.replace('lib', '').toUpperCase()} ${cfg.audioBitrateKbps}k`;
  const fg = cfg.videoCodec === 'libsvtav1' && (cfg.av1FilmGrain || 0) > 0 ? ` · fg${cfg.av1FilmGrain}` : '';
  return `${codec} ${cfg.bitDepth}b · ${rate} · ${spd}${fg} · ${res} · ${aud}`;
}

function albumSummaryText(state: TelegramBotState): string {
  if (state.delivery === 'telegram') return '⏭ Skipped (Telegram-only)';
  if (state.albumMode === 'existing' && state.albumId) {
    return `📁 <b>${escHtml(state.albumName || `Album #${state.albumId}`)}</b>`;
  }
  if (state.albumMode === 'create_new') {
    const vis = state.newAlbumPublic ? 'Public' : 'Private';
    return state.newAlbumName.trim()
      ? `🆕 Create: <b>${escHtml(state.newAlbumName.trim())}</b> (${vis})`
      : `🆕 Create new <i>(tap Album to name)</i>`;
  }
  if (state.albumMode === 'auto_per_batch') {
    return `✨ Auto per batch (${state.newAlbumPublic ? 'Public' : 'Private'})`;
  }
  return '🚫 No album (root)';
}

function deliveryBadge(d: DeliveryMode): string {
  if (d === 'telegram') return '📨 Telegram (≤2 GB)';
  if (d === 'both') return '☁️+📨 Bunkr & Telegram';
  return '☁️ Bunkr';
}

export async function dispatchTelegramInbox(
  env: Env,
  opts: {
    itemIds?: string[];
    presetId: string;
    presetName: string;
    config: EncoderConfig;
    albumMode: AlbumMode;
    albumId?: string | null;
    albumName?: string | null;
    albumUrl?: string | null;
    newAlbumName?: string | null;
    newAlbumPublic?: boolean;
    maxParallel: number;
    cookies?: string;
    rememberCreatedAlbumInBot?: boolean;
    replyToMessageId?: number | null;
    chatId?: string;
    excludeChatId?: string;
    isOwner?: boolean;
    visibility?: JobVisibility;
  },
): Promise<{
  jobIds: string[];
  batchId: string | null;
  album: { id: string; name: string; url: string } | null;
  createdAlbum: BunkrAlbum | null;
  titles: string[];
}> {
  await Promise.all([ensureTelegramInboxTable(env), ensureVisibilitySchema(env)]);
  const allQueued = await listTelegramInbox(env, { chatId: opts.chatId, excludeChatId: opts.excludeChatId });
  const wanted = opts.itemIds?.length ? new Set(opts.itemIds) : null;
  const items = wanted ? allQueued.filter((it) => wanted.has(it.id)) : allQueued;
  if (!items.length) {
    throw new Error('No queued Telegram inbox items to start.');
  }

  const jobVisibility: JobVisibility = opts.visibility === 'private' ? 'private' : 'shared';
  const delivery: DeliveryMode = opts.config.delivery || 'bunkr';
  const needsBunkr = delivery === 'bunkr' || delivery === 'both';

  let albumId: string | null = null;
  let albumName: string | null = null;
  let albumUrl: string | null = null;
  let createdAlbum: BunkrAlbum | null = null;

  if (needsBunkr) {
    const mode = opts.albumMode || 'none';
    if (mode === 'existing' && opts.albumId) {
      const requestedAlbumId = String(opts.albumId);
      if (opts.isOwner === false) {
        const privSet = await getPrivateBunkrAlbumIds(env);
        if (privSet.has(requestedAlbumId)) {
          throw new Error('Selected Bunkr album is not available.');
        }
      }
      albumId = requestedAlbumId;
      albumName = opts.albumName || null;
      albumUrl = opts.albumUrl || null;
      if (!albumName || !albumUrl) {
        const list = await bunkrListAlbums(env).catch(() => [] as BunkrAlbum[]);
        const found = list.find((a) => String(a.id) === albumId);
        if (found) {
          albumName = albumName || found.name;
          albumUrl = albumUrl || found.url;
        }
      }
    } else if (mode === 'create_new' || mode === 'auto_per_batch') {
      const firstLabel = items[0].custom_name || items[0].title;
      const autoTitle =
        mode === 'create_new' && opts.newAlbumName?.trim()
          ? opts.newAlbumName.trim()
          : `TG · ${firstLabel}`.slice(0, 80);
      const created = await bunkrCreateAlbum(
        env,
        autoTitle,
        'Created by Squash Video Compressor',
        Boolean(opts.newAlbumPublic),
      );
      createdAlbum = created;
      albumId = String(created.id);
      albumName = created.name;
      albumUrl = created.url;
      if (jobVisibility === 'private') {
        await addPrivateBunkrAlbumId(env, albumId).catch(() => {});
        createdAlbum = { ...created, isPrivate: true };
      }
    }
  }

  const appSettings = await getAppSettings(env);
  const hasTorItems = items.some((it) => it.source_type === 'torrent' || it.source_type === 'magnet');
  const runnerSeedbox = hasTorItems && appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
  const sbHealth = runnerSeedbox
    ? await getSeedboxHealth(env, { timeoutMs: 8000, settings: appSettings, skipVersion: true })
    : null;
  let sbFreeLeft = sbHealth?.ok && typeof sbHealth.effectiveFreeBytes === 'number' ? sbHealth.effectiveFreeBytes : 0;

  const batchId = items.length > 1 ? randomId('batch') : null;
  const maxParallel = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(opts.maxParallel || MAX_PARALLEL_RUNNERS)));
  const ts = nowIso();
  const createdJobIds: string[] = [];
  const immediateJobIds: string[] = [];
  const deferredJobIds: string[] = [];
  const titles: string[] = [];

  for (const item of items) {
    const cleanCustom = (item.custom_name || '').trim().slice(0, 180);
    const tgMeta: TelegramSourceMeta =
      item.kind === 'media'
        ? {
            chatId: item.chat_id,
            messageId: item.message_id,
            fileId: item.file_id || undefined,
            fileUniqueId: item.file_unique_id || undefined,
            fileName: item.title,
            mimeType: item.mime_type || undefined,
            sizeBytes: item.size_bytes ?? null,
            durationSec: item.duration_sec ?? null,
            replyToMessageId: item.message_id,
          }
        : {
            chatId: item.chat_id,
            messageId: item.message_id,
            replyToMessageId: opts.replyToMessageId || item.message_id,
          };

    let stagedSb: Awaited<ReturnType<typeof stageTorrentOnSeedbox>> | null = null;
    const isSbUri = item.source_url.toLowerCase().startsWith('seedbox://');
    const isTorItem = item.source_type === 'torrent' || item.source_type === 'magnet' || isSbUri;
    if (isTorItem && runnerSeedbox) {
      if (!sbHealth?.ok) {
        const errMsg = sbHealth?.error || 'Seedbox is temporarily unreachable';
        await logActivity(env, {
          level: 'err',
          category: 'seedbox',
          action: 'seedbox.stage_failed',
          message: `Telegram torrent dispatch blocked: ${errMsg}`,
          details: { title: item.title, sourceType: item.source_type },
        });
        throw new Error(`Seedbox unavailable (${errMsg}). Job was NOT started on GitHub Runner — please retry shortly.`);
      }
      const needBytes = !isSbUri && item.size_bytes && item.size_bytes > 0 ? item.size_bytes : 0;
      if (needBytes === 0 || needBytes <= sbFreeLeft) {
        try {
          let tb64: string | null = null;
          let isPrivHint = false;
          let tierHint: 'private' | 'registered' | 'public' | undefined;
          let isMultiHint = false;
          if (item.inspection_id) {
            const iRow = await env.DB.prepare('SELECT torrent_b64 FROM inspections WHERE id = ?')
              .bind(item.inspection_id)
              .first<{ torrent_b64: string | null }>();
            tb64 = iRow?.torrent_b64 ?? null;
            if (tb64) {
              try {
                const rawB = Uint8Array.from(atob(tb64), (c) => c.charCodeAt(0));
                const parsedT = parseTorrentBytes(rawB);
                isPrivHint = parsedT.isRatioTracked;
                tierHint = parsedT.trackerTier;
                isMultiHint = parsedT.files.length > 1;
              } catch { /* ignore */ }
            }
          }
          const defClean = isPrivHint
            ? appSettings.seedboxDefaultPrivateCleanup
            : appSettings.seedboxDefaultPublicCleanup;
          stagedSb = await stageTorrentOnSeedbox(env, {
            sourceUrl: item.source_url,
            torrentB64: tb64,
            wantedIds1Based: null,
            selectedBytes: needBytes || null,
            isPrivateHint: isPrivHint,
            trackerTierHint: tierHint,
            isMultiFileHint: isMultiHint,
            cleanup: defClean,
            settings: appSettings,
          });
          if (!stagedSb.alreadyPresent && needBytes > 0) {
            sbFreeLeft = Math.max(0, sbFreeLeft - needBytes);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Seedbox staging failed';
          await logActivity(env, {
            level: 'err',
            category: 'seedbox',
            action: 'seedbox.stage_failed',
            message: `Telegram torrent staging failed for "${item.title.slice(0, 70)}": ${msg}`,
            details: { sourceType: item.source_type },
          });
          throw new Error(`Seedbox staging failed (${msg}). Job was NOT started on GitHub Runner — please retry shortly.`);
        }
      } else if (isSbUri) {
        throw new Error('Not enough Seedbox free space for this torrent.');
      }
    }
    if (isSbUri && !stagedSb) {
      throw new Error('Seedbox is offline or torrent is no longer present on Seedbox.');
    }

    const isDeferredSb = Boolean(stagedSb && !stagedSb.readyNow);
    const sbPctInit = stagedSb ? Math.max(0, Math.min(1, stagedSb.initialProgress)) : 0;
    const sbLabelName = runnerSeedbox?.label || 'Seedbox';
    const initStatus = isDeferredSb ? 'downloading' : 'queued';
    const initProgress = stagedSb
      ? isDeferredSb
        ? Number((12 + sbPctInit * 9).toFixed(1))
        : 21.0
      : 0;
    const initStage = stagedSb
      ? isDeferredSb
        ? `${sbLabelName}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : 'Connecting to peers...'}`
        : `${sbLabelName}: Ready (100%) · waiting for GitHub runner...`
      : 'Waiting for GitHub runner...';

    const explicitRecipients =
      delivery === 'telegram' || delivery === 'both'
        ? Array.isArray(opts.config.telegramRecipients) && opts.config.telegramRecipients.length > 0
          ? opts.config.telegramRecipients
          : [String(item.chat_id)]
        : undefined;

    const itemConfig: EncoderConfig = {
      ...BASE_ENCODER_CONFIG,
      ...opts.config,
      delivery,
      ...(explicitRecipients ? { telegramRecipients: explicitRecipients } : { telegramRecipients: undefined }),
      ...(cleanCustom ? { customName: cleanCustom } : {}),
      ...(tgMeta ? { tgMeta } : {}),
      ...(stagedSb
        ? {
            torrentEngine: 'seedbox' as const,
            torrentInfoHash: stagedSb.hash,
            seedboxHash: stagedSb.hash,
            seedboxOwned: stagedSb.seedboxOwned,
            seedboxCleanup: stagedSb.seedboxOwned
              ? (stagedSb.isPrivate ? appSettings.seedboxDefaultPrivateCleanup : appSettings.seedboxDefaultPublicCleanup)
              : 'keep_seeding',
            seedboxSavePath: stagedSb.savePath,
            ...(isDeferredSb
              ? {
                  seedboxDeferred: true,
                  seedboxDeferredMaxParallel: maxParallel,
                  seedboxPublicAutoUpload: stagedSb.publicAutoUpload,
                  seedboxInitialUpLimitBytes: stagedSb.initialUpLimitBytes,
                }
              : { seedboxDeferred: false }),
          }
        : {}),
    };

    const title = (cleanCustom || item.title || filenameFromUrl(item.source_url)).trim().slice(0, 160);
    const jobId = randomId('j');
    const hashInput = item.file_unique_id ? `tg:uniq:${item.file_unique_id}` : item.source_url;
    const urlHash = await sha256Hex(hashInput);

    await env.DB.prepare(
      `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
       progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
       selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        jobId,
        batchId,
        title,
        item.source_url,
        urlHash,
        item.source_type,
        initStatus,
        initStage,
        initProgress,
        opts.presetId || 'custom',
        opts.presetName || 'Custom',
        JSON.stringify(itemConfig),
        albumId,
        albumName,
        albumUrl,
        item.inspection_id || null,
        item.size_bytes ?? null,
        delivery,
        jobVisibility,
        ts,
        ts,
      )
      .run();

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
        ...(explicitRecipients ? { telegram_recipients: explicitRecipients } : {}),
        bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
        ...(stagedSb && runnerSeedbox
          ? {
              seedbox: {
                ...runnerSeedbox,
                tracker_tier: stagedSb.trackerTier,
                public_auto_upload: stagedSb.publicAutoUpload,
                initial_up_limit_bytes: stagedSb.initialUpLimitBytes,
              },
            }
          : {}),
      },
      env.PAYLOAD_SECRET,
    );

    await env.DB.prepare('INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)')
      .bind(jobId, 'job', enc, ts)
      .run();

    await env.DB.prepare("UPDATE telegram_inbox SET status = 'dispatched', job_id = ? WHERE id = ?")
      .bind(jobId, item.id)
      .run();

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
        level: 'ok',
        category: 'telegram',
        action: 'telegram.dispatch',
        message: `Dispatched ${immediateJobIds.length} Telegram inbox job${immediateJobIds.length === 1 ? '' : 's'} (cap ${Math.min(maxParallel, immediateJobIds.length)}×)${deferredJobIds.length > 0 ? ` · ${deferredJobIds.length} waiting on Seedbox` : ''}`,
        entityId: batchId || immediateJobIds[0] || null,
        visibility: jobVisibility,
        details: { count: immediateJobIds.length, deferred: deferredJobIds.length, maxParallel: Math.min(maxParallel, immediateJobIds.length), runId: dispatched.runId },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub workflow dispatch failed';
      for (const jid of immediateJobIds) {
        await env.DB.prepare(
          "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?",
        )
          .bind(msg, nowIso(), nowIso(), jid)
          .run();
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jid).run();
      }
      await logActivity(env, {
        level: 'err',
        category: 'github',
        action: 'telegram.dispatch_failed',
        message: `Telegram dispatch failed (${immediateJobIds.length} job(s)): ${msg}`,
        entityId: batchId || immediateJobIds[0] || null,
        visibility: jobVisibility,
      });
      throw new Error(msg);
    }
  } else if (deferredJobIds.length > 0) {
    await logActivity(env, {
      level: 'info',
      category: 'seedbox',
      action: 'seedbox.deferred',
      message: `Staged ${deferredJobIds.length} Telegram torrent${deferredJobIds.length === 1 ? '' : 's'} on Seedbox — GitHub runner will auto-start at 100%`,
      entityId: batchId || deferredJobIds[0] || null,
      visibility: jobVisibility,
      details: { deferred: deferredJobIds.length },
    });
  }

  // Remember newly created album so the next batch defaults right into it (same UX as web app)
  if (createdAlbum && opts.rememberCreatedAlbumInBot && opts.albumMode === 'create_new') {
    const st = await getBotState(env, opts.chatId, opts.isOwner !== false);
    st.albumMode = 'existing';
    st.albumId = String(createdAlbum.id);
    st.albumName = createdAlbum.name;
    st.albumUrl = createdAlbum.url;
    st.newAlbumName = '';
    const entry: CachedAlbumLite = {
      id: String(createdAlbum.id),
      name: createdAlbum.name,
      url: createdAlbum.url,
      uploads: 0,
      public: Boolean(opts.newAlbumPublic),
    };
    st.albumCache = [entry, ...st.albumCache.filter((a) => a.id !== entry.id)];
    st.albumCacheAt = Date.now();
    await saveBotState(env, st);
  }

  return {
    jobIds: createdJobIds,
    batchId,
    album: albumId ? { id: albumId, name: albumName || `Album #${albumId}`, url: albumUrl || '' } : null,
    createdAlbum,
    titles,
  };
}

// ---------------------------------------------------------------------------
// Panel Rendering Helpers
// ---------------------------------------------------------------------------

async function removeDuplicateInboxItems(env: Env, chatId: string): Promise<number> {
  await ensureTelegramInboxTable(env);
  const res = await env.DB.prepare(
    "UPDATE telegram_inbox SET status = 'removed' WHERE status = 'queued' AND chat_id = ? AND is_duplicate = 1",
  )
    .bind(String(chatId))
    .run();
  return Number(res.meta?.changes || 0);
}

async function countActiveJobs(env: Env, allowPrivate = true): Promise<number> {
  const visAnd = allowPrivate ? '' : "AND COALESCE(visibility, 'shared') = 'shared'";
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM jobs WHERE status NOT IN ('completed','failed','cancelled') ${visAnd}`,
  ).first<{ n: number }>();
  return Number(row?.n || 0);
}

function buildMainPanel(
  items: TelegramInboxItem[],
  state: TelegramBotState,
  allPresets: PresetDefinition[],
  notice?: string,
  activeJobCount = 0,
): { text: string; keyboard: TgInlineButton[][] } {
  const { preset, config, tuned } = resolveEffectiveConfig(state, allPresets);
  const dupCount = items.filter((it) => it.is_duplicate).length;
  const lines: string[] = [];
  lines.push(`🎬 <b>Squash Inbox</b>${items.length ? ` · <b>${items.length}</b> queued` : ' · <i>empty</i>'}`);
  if (notice) lines.push(`<i>${escHtml(notice)}</i>`);
  lines.push('');

  if (items.length === 0) {
    lines.push('Forward/send any <b>video</b> (up to 2 GB free / 4 GB Premium), <b>.torrent</b>, or paste <b>URLs</b> (Gofile, Pixeldrain, yt-dlp, direct).');
    lines.push('<i>Tip: Multi-select &amp; forward as many videos as you want — Squash silently reacts 👍 (🔁 on duplicates) and posts one Start panel at the bottom once your batch lands.</i>');
  } else {
    let totalBytes = 0;
    let totalEstOut = 0;
    let totalEstMin = 0;
    let haveEstCount = 0;
    const maxVisible = items.length > 10 ? 8 : 10;
    const shown = items.slice(0, maxVisible);
    shown.forEach((it, idx) => {
      const icon = it.is_duplicate ? '🔁' : it.kind === 'media' ? '📹' : it.source_type === 'torrent' || it.source_type === 'magnet' ? '🧲' : '🔗';
      const label = it.custom_name
        ? `<b>${escHtml(trunc(it.custom_name, 30))}</b> ✏️`
        : escHtml(trunc(it.title, 34));
      const metaParts: string[] = [];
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
      if (it.is_duplicate) metaParts.push('dup');
      const meta = metaParts.length ? ` <code>[${metaParts.join(' · ')}]</code>` : '';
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
      lines.push(`<i>…and ${items.length - shown.length} more queued (tap ✏️ Items to browse/rename)</i>`);
    }
    const totParts: string[] = [];
    if (totalBytes > 0) totParts.push(`In: <b>${fmtSize(totalBytes)}</b>`);
    if (haveEstCount > 0 && totalEstOut > 0) {
      totParts.push(`Est out: <b>~${fmtSize(totalEstOut)}</b>`);
      const effPar = Math.min(MAX_PARALLEL_RUNNERS, items.length);
      const wallEst = Math.max(1, Math.ceil(totalEstMin / Math.max(1, effPar)));
      totParts.push(`~${wallEst}m wall`);
    }
    if (dupCount > 0) totParts.push(`⚠️ <b>${dupCount} dup${dupCount === 1 ? '' : 's'}</b>`);
    if (totParts.length) lines.push(`\n📦 ${totParts.join(' · ')}`);
  }

  lines.push('');
  lines.push(`🎛 <b>${escHtml(preset.name)}</b>${tuned ? ' <i>(tuned)</i>' : ''}`);
  lines.push(`<code>${escHtml(summarizeShortConfig(config))}</code>`);
  lines.push(`🗂 Album: ${albumSummaryText(state)}`);
  const overflowCount = Math.max(0, items.length - MAX_PARALLEL_RUNNERS);
  const isOwnerState = !state.stateKey || state.stateKey === BOT_STATE_KEY;
  const effVis: JobVisibility = isOwnerState ? (state.visibility === 'shared' ? 'shared' : 'private') : 'shared';
  lines.push(
    `📤 Dest: <b>${deliveryBadge(state.delivery)}</b> · ⚡ <b>Max (${MAX_PARALLEL_RUNNERS}) runners</b>${overflowCount > 0 ? ` <i>(+${overflowCount} auto-queued)</i>` : ''}${state.autoStart ? ' · 🚀 <b>Auto-start ON</b>' : ''}`,
  );
  if (isOwnerState) {
    lines.push(
      `👁 History: <b>${effVis === 'private' ? '🔒 Private (Owner only)' : '👥 Shared'}</b>`,
    );
  }

  const kb: TgInlineButton[][] = [];
  if (items.length > 0) {
    const startLabel =
      items.length === 1 ? '▶️ Start Compression (1 item)' : `▶️ Start Batch (${items.length} items)`;
    kb.push([{ text: startLabel, callback_data: 'p:go' }]);
    if (dupCount > 0) {
      kb.push([
        {
          text: `🧹 Remove ${dupCount} Duplicate${dupCount === 1 ? '' : 's'}`,
          callback_data: 'p:rmdups',
        },
      ]);
    }
  }
  kb.push([
    { text: '📁 Album', callback_data: 'p:alb:0' },
    { text: '🎛 Preset', callback_data: 'p:pre:0' },
    { text: '⚙️ Tune', callback_data: 'p:tune' },
  ]);
  const row3: TgInlineButton[] = [
    { text: `📤 ${state.delivery === 'both' ? 'Both' : state.delivery === 'telegram' ? 'Telegram' : 'Bunkr'}`, callback_data: 'p:dest' },
  ];
  if (isOwnerState) {
    row3.push({ text: effVis === 'private' ? '🔒 Private' : '👥 Shared', callback_data: 'p:vis' });
  }
  if (items.length > 0) {
    row3.push({ text: `✏️ Items (${items.length})`, callback_data: 'p:items:0' });
    row3.push({ text: '🗑 Clear', callback_data: items.length > 1 ? 'p:clr' : 'p:clr:ok' });
  } else {
    row3.push({ text: '🔄 Sync Web', callback_data: 'p:sync' });
  }
  kb.push(row3);
  kb.push([
    { text: activeJobCount > 0 ? `📊 Live Jobs (${activeJobCount})` : '📊 Live Jobs', callback_data: 'p:stat' },
    { text: '📜 Recent', callback_data: 'p:recent' },
  ]);

  return { text: lines.join('\n'), keyboard: kb };
}

function buildAlbumMenu(state: TelegramBotState, albums: CachedAlbumLite[], page: number, errMsg?: string): { text: string; keyboard: TgInlineButton[][] } {
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = albums.slice(p * perPage, (p + 1) * perPage);

  const lines = [
    '📁 <b>Bunkr Album Settings</b>',
    `Current: ${albumSummaryText(state)}`,
    `New album visibility: <b>${state.newAlbumPublic ? '🌐 Public' : '🔒 Private'}</b>`,
  ];
  if (state.delivery === 'telegram') {
    lines.push('<i>Note: Delivery is currently Telegram-only. Switch Dest to Bunkr or Both to upload here.</i>');
  }
  if (errMsg) lines.push(`⚠️ <i>${escHtml(errMsg)}</i>`);
  if (albums.length > 0) {
    lines.push(`\nPick an existing album (${albums.length} total · page ${p + 1}/${totalPages}):`);
  } else {
    lines.push('\n<i>No existing Bunkr albums found yet.</i>');
  }

  const kb: TgInlineButton[][] = [
    [
      { text: `${state.albumMode === 'none' ? '✓ ' : ''}🚫 No Album`, callback_data: 'p:aset:none' },
      { text: `${state.albumMode === 'auto_per_batch' ? '✓ ' : ''}✨ Auto / Batch`, callback_data: 'p:aset:auto' },
    ],
    [
      { text: `${state.albumMode === 'create_new' ? '✓ ' : ''}➕ New Album`, callback_data: 'p:aset:new' },
      { text: state.newAlbumPublic ? '🌐 New: Public' : '🔒 New: Private', callback_data: 'p:aset:pub' },
    ],
  ];

  for (const a of slice) {
    const active = state.albumMode === 'existing' && state.albumId === a.id;
    const count = typeof a.uploads === 'number' ? ` (${a.uploads})` : '';
    const vis = a.public === false ? ' 🔒' : '';
    kb.push([
      {
        text: `${active ? '✓ ' : '📁 '}${trunc(a.name, 34)}${count}${vis}`,
        callback_data: `p:aset:id:${a.id}`,
      },
    ]);
  }

  if (totalPages > 1) {
    const nav: TgInlineButton[] = [];
    if (p > 0) nav.push({ text: '◀ Prev', callback_data: `p:alb:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:alb:${p}` });
    if (p < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `p:alb:${p + 1}` });
    kb.push(nav);
  }

  kb.push([
    { text: '🔄 Refresh List', callback_data: 'p:albref' },
    { text: '⬅ Back to Inbox', callback_data: 'p:main' },
  ]);

  return { text: lines.join('\n'), keyboard: kb };
}

function buildPresetMenu(
  state: TelegramBotState,
  allPresets: PresetDefinition[],
  page: number,
): { text: string; keyboard: TgInlineButton[][] } {
  const perPage = 6;
  const totalPages = Math.max(1, Math.ceil(allPresets.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = allPresets.slice(p * perPage, (p + 1) * perPage);
  const current = allPresets.find((x) => x.id === state.presetId) || BUILTIN_PRESETS[0];

  const lines = [
    '🎛 <b>Encoder Preset</b>',
    `Active: <b>${escHtml(current.name)}</b>`,
    `<i>${escHtml(current.description)}</i>`,
    '\nSelecting a preset resets manual /tune overrides.',
  ];

  const kb: TgInlineButton[][] = [];
  for (let i = 0; i < slice.length; i++) {
    const pr = slice[i];
    const absIdx = p * perPage + i;
    const isSel = pr.id === state.presetId;
    const cb = pr.id.length <= 48 ? `p:pset:${pr.id}` : `p:pseti:${absIdx}`;
    kb.push([
      {
        text: `${isSel ? '✓ ' : ''}${trunc(pr.name, 26)} · ${pr.estLabel || pr.badge}`,
        callback_data: cb,
      },
    ]);
  }

  if (totalPages > 1) {
    const nav: TgInlineButton[] = [];
    if (p > 0) nav.push({ text: '◀ Prev', callback_data: `p:pre:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:pre:${p}` });
    if (p < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `p:pre:${p + 1}` });
    kb.push(nav);
  }

  kb.push([
    { text: '⚙️ Tune Settings', callback_data: 'p:tune' },
    { text: '⬅ Back to Inbox', callback_data: 'p:main' },
  ]);
  return { text: lines.join('\n'), keyboard: kb };
}

function buildTuneMenu(
  state: TelegramBotState,
  allPresets: PresetDefinition[],
): { text: string; keyboard: TgInlineButton[][] } {
  const { preset, config, tuned } = resolveEffectiveConfig(state, allPresets);
  const isAv1 = config.videoCodec === 'libsvtav1';
  const hasVideoEnc = config.videoCodec !== 'none' && config.videoCodec !== 'copy';

  const lines = [
    '⚙️ <b>Quick Encoder Tuning</b>',
    `Base preset: <b>${escHtml(preset.name)}</b>${tuned ? ' <i>(overrides active)</i>' : ''}`,
    `<code>${escHtml(summarizeShortConfig(config))}</code>`,
    '',
    `⚡ Parallel runners: <b>Max 100% (${MAX_PARALLEL_RUNNERS})</b> <i>(overflow auto-queued)</i>`,
    `🚀 Auto-start single sends: <b>${state.autoStart ? 'ON' : 'OFF'}</b>`,
    '<i>Lower CRF = sharper & bigger. Higher CRF = smaller.</i>',
  ];

  const kb: TgInlineButton[][] = [];
  if (hasVideoEnc) {
    kb.push([
      { text: '−4', callback_data: 'p:tc:-4' },
      { text: '−2', callback_data: 'p:tc:-2' },
      { text: `CRF ${config.crf} ✏️`, callback_data: 'p:tcin' },
      { text: '+2', callback_data: 'p:tc:2' },
      { text: '+4', callback_data: 'p:tc:4' },
    ]);
    const speeds = isAv1 ? ['4', '5', '6', '8'] : ['slow', 'medium', 'fast', 'veryfast'];
    kb.push(
      speeds.map((sp) => ({
        text: `${String(config.encoderPreset) === sp ? '✓ ' : ''}${isAv1 ? `P${sp}` : sp}`,
        callback_data: `p:tsp:${sp}`,
      })),
    );
    kb.push(
      (['source', '1080', '720'] as const).map((r) => ({
        text: `${config.maxResolution === r ? '✓ ' : ''}${r === 'source' ? 'Orig res' : `≤${r}p`}`,
        callback_data: `p:tres:${r}`,
      })),
    );
  }

  kb.push([
    { text: `${config.audioCodec === 'copy' ? '✓ ' : ''}🔊 Copy`, callback_data: 'p:ta:copy' },
    { text: `${config.audioCodec === 'aac' && config.audioBitrateKbps === 192 ? '✓ ' : ''}AAC 192k`, callback_data: 'p:ta:aac_192' },
    { text: `${config.audioCodec === 'libopus' && config.audioBitrateKbps === 128 ? '✓ ' : ''}Opus 128k`, callback_data: 'p:ta:opus_128' },
  ]);

  if (isAv1) {
    const fgNow = Number(config.av1FilmGrain || 0);
    kb.push(
      [0, 4, 6, 8, 12].map((fg) => ({
        text: `${fgNow === fg ? '✓ ' : ''}${fg === 0 ? 'Grain Off' : `fg${fg}`}`,
        callback_data: `p:tfg:${fg}`,
      })),
    );
  }

  kb.push([
    { text: `🚀 Auto-start: ${state.autoStart ? 'ON' : 'OFF'}`, callback_data: 'p:tauto' },
    ...(tuned ? [{ text: '↩ Reset overrides', callback_data: 'p:trst' }] : []),
  ]);

  kb.push([{ text: '⬅ Back to Inbox', callback_data: 'p:main' }]);
  return { text: lines.join('\n'), keyboard: kb };
}

function buildDeliveryMenu(state: TelegramBotState): { text: string; keyboard: TgInlineButton[][] } {
  const lines = [
    '📤 <b>Output Delivery Destination</b>',
    `Current: <b>${deliveryBadge(state.delivery)}</b>`,
    '',
    '• <b>☁️ Bunkr only</b> — Uploads to your selected Bunkr album and replies here with the link.',
    '• <b>📨 Telegram only</b> — Uploads the compressed video straight into this chat (up to 2 GB, with inline preview & thumbnail).',
    '• <b>☁️+📨 Both</b> — Uploads to Bunkr AND sends the compressed video back here.',
  ];
  return {
    text: lines.join('\n'),
    keyboard: [
      [{ text: `${state.delivery === 'bunkr' ? '✓ ' : ''}☁️ Bunkr only`, callback_data: 'p:dset:bunkr' }],
      [{ text: `${state.delivery === 'telegram' ? '✓ ' : ''}📨 Telegram only (≤2 GB)`, callback_data: 'p:dset:telegram' }],
      [{ text: `${state.delivery === 'both' ? '✓ ' : ''}☁️+📨 Both Bunkr & Telegram`, callback_data: 'p:dset:both' }],
      [{ text: '⬅ Back to Inbox', callback_data: 'p:main' }],
    ],
  };
}

function buildItemsMenu(items: TelegramInboxItem[], page: number): { text: string; keyboard: TgInlineButton[][] } {
  const perPage = 4;
  const totalPages = Math.max(1, Math.ceil(items.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = items.slice(p * perPage, (p + 1) * perPage);

  const lines = [`✏️ <b>Manage Queued Items</b> (${items.length} total · page ${p + 1}/${totalPages})`, ''];
  if (!slice.length) {
    lines.push('<i>Inbox is empty.</i>');
  } else {
    slice.forEach((it, idx) => {
      const n = p * perPage + idx + 1;
      lines.push(
        `<b>${n}.</b> ${escHtml(trunc(it.title, 44))}${it.size_bytes ? ` <code>[${fmtSize(it.size_bytes)}]</code>` : ''}` +
          (it.custom_name ? `\n   ↳ Rename: <b>${escHtml(trunc(it.custom_name, 42))}</b>` : '') +
          (it.is_duplicate ? `\n   ↳ ⚠️ Already compressed before` : ''),
      );
    });
  }
  lines.push('\n<i>Tip: You can also reply directly to any video message to rename it.</i>');

  const kb: TgInlineButton[][] = [];
  slice.forEach((it, idx) => {
    const n = p * perPage + idx + 1;
    kb.push([
      { text: `✏️ Rename #${n}`, callback_data: `p:ren:${it.id}` },
      { text: `⚡ Run #${n}`, callback_data: `p:run1:${it.id}` },
      { text: `❌ #${n}`, callback_data: `p:rm:${it.id}` },
    ]);
  });

  if (totalPages > 1) {
    const nav: TgInlineButton[] = [];
    if (p > 0) nav.push({ text: '◀ Prev', callback_data: `p:items:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:items:${p}` });
    if (p < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `p:items:${p + 1}` });
    kb.push(nav);
  }

  kb.push([
    ...(items.length > 0 ? [{ text: '🗑 Clear All', callback_data: 'p:clr' }] : []),
    { text: '⬅ Back to Inbox', callback_data: 'p:main' },
  ]);
  return { text: lines.join('\n'), keyboard: kb };
}

async function buildStatusView(env: Env, allowPrivate = true): Promise<{ text: string; keyboard: TgInlineButton[][] }> {
  const visAnd = allowPrivate ? '' : "AND COALESCE(visibility, 'shared') = 'shared'";
  const visAndJ = allowPrivate ? '' : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const visAndJ2 = allowPrivate ? '' : "AND COALESCE(j2.visibility, 'shared') = 'shared'";
  const { results: allActive } = await env.DB.prepare(
    `SELECT id, title, status, stage_label, progress_pct, speed_text, eta_sec, album_name, input_size_bytes
     FROM jobs
     WHERE status NOT IN ('completed','failed','cancelled') ${visAnd}
     ORDER BY progress_pct DESC, created_at ASC LIMIT 60`,
  ).all<Record<string, unknown>>();

  const cutoff48h = new Date(Date.now() - 48 * 3_600_000).toISOString();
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
     ORDER BY j.updated_at DESC LIMIT 20`,
  )
    .bind(cutoff48h)
    .all<Record<string, unknown>>();

  const active = allActive || [];
  const hhmmss = new Date().toISOString().slice(11, 19);
  const lines: string[] = [`📊 <b>Live Squash Status</b> · <code>${hhmmss} UTC</code>`, ''];
  const kb: TgInlineButton[][] = [];

  if (!active.length) {
    lines.push('✅ <i>No active jobs running right now.</i>');
  } else {
    let nUp = 0;
    let nEnc = 0;
    let nDl = 0;
    let nWait = 0;
    for (const j of active) {
      const st = String(j.status || '');
      const lbl = String(j.stage_label || '').toLowerCase();
      if (st === 'uploading') nUp++;
      else if (st === 'encoding' || st === 'splitting' || st === 'probing') nEnc++;
      else if (st === 'downloading' && !lbl.includes('waiting')) nDl++;
      else nWait++;
    }
    const pills = [
      nUp ? `☁️ ${nUp} uploading` : '',
      nEnc ? `🎬 ${nEnc} encoding` : '',
      nDl ? `⬇️ ${nDl} downloading` : '',
      nWait ? `⏳ ${nWait} waiting` : '',
    ].filter(Boolean);
    lines.push(`<b>⚡ ${active.length} Active</b>${pills.length ? ` · ${pills.join(' · ')}` : ''}`);

    // Show furthest-along / actively working jobs at the top
    const stageRank = (j: Record<string, unknown>): number => {
      const st = String(j.status || '');
      const lbl = String(j.stage_label || '').toLowerCase();
      if (st === 'uploading') return 5;
      if (st === 'encoding' || st === 'splitting') return 4;
      if (st === 'probing') return 3;
      if (st === 'downloading' && !lbl.includes('waiting')) return 2;
      return 1;
    };
    const sorted = [...active].sort((a, b) => stageRank(b) - stageRank(a) || Number(b.progress_pct || 0) - Number(a.progress_pct || 0));
    const shown = sorted.slice(0, 8);
    for (const j of shown) {
      const st = String(j.status || '');
      const lbl = String(j.stage_label || '');
      const isQuantStage = st === 'downloading' || st === 'encoding' || st === 'uploading';
      const mStagePct = isQuantStage
        ? lbl.match(/\((\d+(?:\.\d+)?)%\)/) || lbl.match(/(?:Downloading|Stalled at|at)\s+(\d+(?:\.\d+)?)%/i)
        : null;
      const stagePct = mStagePct ? Math.max(0, Math.min(100, Number(mStagePct[1]))) : null;
      const shortStage = lbl.toLowerCase().includes('waiting')
        ? 'waiting slot'
        : st === 'downloading' && /^[^:]+:\s*(Downloading|Fetching|Checking|Stalled|Waiting|Connecting)/i.test(lbl) && !/Pulling from/i.test(lbl)
          ? 'seedbox'
          : st;
      const spd = j.speed_text ? ` · ${j.speed_text}` : '';
      const eta = j.eta_sec ? ` · ETA ${fmtDur(Number(j.eta_sec))}` : '';
      const alb = j.album_name ? ` · 📁 ${escHtml(trunc(String(j.album_name), 18))}` : '';
      const barPart =
        stagePct !== null
          ? `<code>[${fmtBar(stagePct)}] ${stagePct.toFixed(0)}%</code> `
          : '<code>[··········]</code> ';
      lines.push(
        `• <b>${escHtml(trunc(String(j.title), 34))}</b>\n` +
          `  ${barPart}${escHtml(shortStage)}${escHtml(spd)}${escHtml(eta)}${alb}`,
      );
      const jid = String(j.id);
      if (kb.length < 3) {
        kb.push([
          { text: `📁 Move: ${trunc(String(j.title), 14)}`, callback_data: `p:move:${jid}:0` },
          { text: '🛑 Cancel', callback_data: `p:cancel:${jid}` },
        ]);
      }
    }
    if (sorted.length > shown.length) {
      lines.push(`<i>…and ${sorted.length - shown.length} more active/waiting</i>`);
    }
    if (active.length > 1) {
      kb.push([
        { text: `📁 Move All (${active.length}) Album`, callback_data: 'p:moveall:0' },
        { text: `🛑 Cancel All (${active.length})`, callback_data: 'p:canall' },
      ]);
    }
  }

  if (recentFailed?.length) {
    lines.push(`\n<b>Failed (${recentFailed.length}):</b>`);
    const shownFailed = recentFailed.slice(0, 4);
    for (const f of shownFailed) {
      lines.push(
        `• ❌ <b>${escHtml(trunc(String(f.title), 34))}</b> — <i>${escHtml(trunc(String(f.error_message || 'error'), 65))}</i>`,
      );
      if (recentFailed.length <= 3) {
        kb.push([{ text: `🔁 Retry: ${trunc(String(f.title), 26)}`, callback_data: `retry:${String(f.id)}` }]);
      }
    }
    if (recentFailed.length > shownFailed.length) {
      lines.push(`<i>…and ${recentFailed.length - shownFailed.length} more failed job(s)</i>`);
    }
    if (recentFailed.length > 1) {
      kb.push([{ text: `🔁 Retry All Failed (${recentFailed.length})`, callback_data: 'p:retryfail' }]);
    }
  }

  kb.push([
    { text: '🔄 Refresh', callback_data: 'p:stat' },
    ...(allowPrivate ? [{ text: '🧹 Clean GH Runs', callback_data: 'p:clean' }] : []),
    { text: '⬅ Inbox', callback_data: 'p:main' },
  ]);

  return { text: lines.join('\n'), keyboard: kb };
}

async function buildRecentView(env: Env, allowPrivate = true): Promise<{ text: string; keyboard: TgInlineButton[][] }> {
  const visAnd = allowPrivate ? '' : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const { results } = await env.DB.prepare(
    `SELECT j.id, j.title, j.input_size_bytes, j.output_size_bytes, j.album_name, j.album_url, j.destination,
            (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.status = 'completed' ${visAnd}
     ORDER BY j.completed_at DESC LIMIT 8`,
  ).all<Record<string, unknown>>();

  const settings = await getAppSettings(env);
  const stats = await getDashboardStats(env, settings.monthlyMinuteBudget, allowPrivate ? 'all' : 'shared');

  const lines = [
    `📜 <b>Recent Completed</b> · Total saved: <b>${fmtSize(stats.totalSavedBytes)}</b> (${stats.savedPct}%)`,
    '',
  ];
  if (!results?.length) {
    lines.push('<i>No completed jobs yet.</i>');
  } else {
    results.forEach((r, i) => {
      const inp = Number(r.input_size_bytes || 0);
      const out = Number(r.output_size_bytes || 0);
      const pct = inp > 0 && out > 0 ? ` (−${(((inp - out) / inp) * 100).toFixed(0)}%)` : '';
      const url = formatBunkrAlbumUrl(String(r.first_url || r.album_url || ''));
      const hasHttp = /^https?:\/\//i.test(url);
      const titleHtml = hasHttp
        ? `<a href="${escHtml(url)}">${escHtml(trunc(String(r.title), 36))}</a>`
        : escHtml(trunc(String(r.title), 36));
      const destTag = r.destination === 'telegram' ? ' 📨' : r.destination === 'both' ? ' ☁️📨' : '';
      lines.push(`${i + 1}. ${titleHtml}${destTag}\n   <code>${fmtSize(inp)} → ${fmtSize(out)}${pct}</code>`);
    });
  }

  return {
    text: lines.join('\n'),
    keyboard: [
      [
        { text: '📊 Live Jobs', callback_data: 'p:stat' },
        { text: '⬅ Inbox', callback_data: 'p:main' },
      ],
    ],
  };
}

async function buildSeedboxView(
  env: Env,
  page = 0,
): Promise<{ ok: boolean; text: string; keyboard: TgInlineButton[][] }> {
  const settings = await getAppSettings(env).catch(() => null);
  const health = await getSeedboxHealth(env, { timeoutMs: 3000, settings: settings || undefined });
  if (!health.ok) {
    return {
      ok: false,
      text: 'Seedbox is currently unavailable.',
      keyboard: [[{ text: '⬅ Inbox', callback_data: 'p:main' }]],
    };
  }
  const torrents = await listSeedboxTorrents(env, 5000).catch(() => []);
  const label = health.label || 'Seedbox';
  const freeTxt = fmtSize(health.freeDiskBytes ?? 0);
  const totTxt = fmtSize(health.totalDiskBytes ?? 0);
  const safeTxt = fmtSize(health.effectiveFreeBytes ?? health.freeDiskBytes ?? 0);
  const upTxt = fmtSize(health.cycleUpBytes ?? 0);
  const quotaTxt = fmtSize(health.cycleQuotaBytes ?? 0);
  const quotaPct =
    health.cycleQuotaBytes && health.cycleQuotaBytes > 0
      ? Math.round(((health.cycleUpBytes || 0) / health.cycleQuotaBytes) * 100)
      : 0;

  const perPage = 5;
  const totalPages = Math.max(1, Math.ceil(torrents.length / perPage));
  const p = Math.max(0, Math.min(totalPages - 1, page));
  const slice = torrents.slice(p * perPage, (p + 1) * perPage);

  const lines = [
    `⚡ <b>${escHtml(label)} Seedbox</b>`,
    `💾 Free: <b>${freeTxt}</b> / ${totTxt} <i>(safe ${safeTxt})</i>`,
    `📤 Est. cycle: <b>${upTxt}</b> / ${quotaTxt} (${quotaPct}%) · ${torrents.length} torrent${torrents.length === 1 ? '' : 's'}`,
    '',
  ];

  const kb: TgInlineButton[][] = [];
  if (!slice.length) {
    lines.push('<i>No torrents currently in qBittorrent.</i>');
  } else {
    slice.forEach((t, idx) => {
      const n = p * perPage + idx + 1;
      const pct = Math.round((t.progress || 0) * 100);
      const badge = pct >= 100 ? '✅' : '⏳';
      const priv = t.isPrivate ? ' 🔒' : '';
      lines.push(
        `${n}. ${badge} <b>${escHtml(trunc(t.name, 42))}</b>${priv}\n   <code>${fmtSize(t.sizeBytes)} · ${pct}% · ${t.ratio.toFixed(2)}×</code>`,
      );
      const h16 = t.hash.slice(0, 16);
      kb.push([
        { text: `➕ #${n} Queue`, callback_data: `p:sbq:${h16}` },
        { text: `🚀 #${n} Compress`, callback_data: `p:sbrun:${h16}` },
      ]);
    });
  }

  if (totalPages > 1) {
    const nav: TgInlineButton[] = [];
    if (p > 0) nav.push({ text: '◀ Prev', callback_data: `p:sb:${p - 1}` });
    nav.push({ text: `${p + 1}/${totalPages}`, callback_data: `p:sb:${p}` });
    if (p < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `p:sb:${p + 1}` });
    kb.push(nav);
  }
  kb.push([
    { text: '🔄 Refresh', callback_data: `p:sb:${p}` },
    { text: '⬅ Inbox', callback_data: 'p:main' },
  ]);

  return { ok: true, text: lines.join('\n'), keyboard: kb };
}

function panelTrackKey(chatId: string): string {
  return `telegram_panel:${chatId}`;
}

async function clearTrackedPanel(env: Env, chatId: string): Promise<number | null> {
  const key = panelTrackKey(chatId);
  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value_json: string }>();
  const prev = row
    ? safeJsonParse<{ panelMessageId?: number | null }>(row.value_json, {}).panelMessageId ?? null
    : null;
  await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(key).run();
  return typeof prev === 'number' && prev > 0 ? prev : null;
}

/**
 * Atomic CAS update of the single bottom-most active Inbox panel per chat.
 * Even when Telegram fires 10+ concurrent webhooks during a bulk forward,
 * exactly ONE panel (the highest message_id, always at the very bottom) survives.
 */
async function claimLatestPanel(
  env: Env,
  chatId: string,
  newPanelId: number,
  fallbackPrevId: number | null,
): Promise<{ kept: boolean; toDelete: number[] }> {
  const key = panelTrackKey(chatId);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES (?, '{"panelMessageId":0}', datetime('now'))`,
  )
    .bind(key)
    .run();

  const toDelete = new Set<number>();
  for (let attempt = 0; attempt < 6; attempt++) {
    const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
      .bind(key)
      .first<{ value_json: string }>();
    const curId = Number(safeJsonParse<{ panelMessageId?: number }>(row?.value_json, {}).panelMessageId || 0);
    if (curId >= newPanelId) {
      return { kept: false, toDelete: [newPanelId] };
    }
    const upd = await env.DB.prepare(
      `UPDATE settings SET value_json = ?, updated_at = ?
       WHERE key = ? AND CAST(COALESCE(json_extract(value_json, '$.panelMessageId'), 0) AS INTEGER) = ?`,
    )
      .bind(JSON.stringify({ panelMessageId: newPanelId }), nowIso(), key, curId)
      .run();
    if (Number(upd.meta?.changes || 0) > 0) {
      if (curId > 0 && curId !== newPanelId) toDelete.add(curId);
      if (fallbackPrevId && fallbackPrevId > 0 && fallbackPrevId !== newPanelId) toDelete.add(fallbackPrevId);
      return { kept: true, toDelete: Array.from(toDelete) };
    }
  }
  return { kept: false, toDelete: [newPanelId] };
}

/**
 * Adaptive sliding silence window for multi-file forward bursts / Telegram albums.
 * Because Vercel returns HTTP 200 immediately and runs this in waitUntil(), Telegram
 * delivers all 20 forwarded videos back-to-back (~200 ms apart). Every earlier video
 * sees `max_mid > myMessageId` and exits silently; ONLY the very last video waits for
 * ~2 seconds of silence and posts ONE crisp Start panel at the bottom.
 */
async function waitForBurstQuiet(
  env: Env,
  chatId: string,
  myMessageId: number,
  opts: { isBurstHint: boolean; checkMaxAgainstSelf?: boolean },
): Promise<boolean> {
  const initialMs = opts.isBurstHint ? 1700 : 900;
  const requiredQuietMs = opts.isBurstHint ? 2100 : 900;
  await new Promise((r) => setTimeout(r, initialMs));

  for (let pass = 0; pass < 4; pass++) {
    const row = await env.DB.prepare(
      "SELECT MAX(message_id) AS max_mid, MAX(created_at) AS max_ts, COUNT(*) AS cnt FROM telegram_inbox WHERE chat_id = ? AND status = 'queued'",
    )
      .bind(chatId)
      .first<{ max_mid: number | null; max_ts: string | null; cnt: number }>();
    const maxMid = Number(row?.max_mid || 0);
    if (opts.checkMaxAgainstSelf !== false && maxMid > myMessageId) {
      return true; // Superseded by a newer message in the same burst — exit quietly!
    }
    const cnt = Number(row?.cnt || 0);
    const quietNeed = cnt >= 2 || opts.isBurstHint ? Math.max(requiredQuietMs, 2000) : requiredQuietMs;
    const latestMs = row?.max_ts ? Date.parse(row.max_ts) : 0;
    const elapsed = latestMs ? Date.now() - latestMs : quietNeed;
    if (elapsed >= quietNeed) {
      return false; // Silence confirmed — this is the final message of the burst!
    }
    const waitMore = Math.max(250, Math.min(1800, quietNeed - elapsed + 150));
    await new Promise((r) => setTimeout(r, waitMore));
  }

  // Final check after sliding wait
  const last = await env.DB.prepare(
    "SELECT MAX(message_id) AS max_mid FROM telegram_inbox WHERE chat_id = ? AND status = 'queued'",
  )
    .bind(chatId)
    .first<{ max_mid: number | null }>();
  return opts.checkMaxAgainstSelf !== false && Number(last?.max_mid || 0) > myMessageId;
}

async function showOrEditPanel(
  env: Env,
  botToken: string,
  chatId: string,
  state: TelegramBotState,
  view: { text: string; keyboard: TgInlineButton[][] },
  opts?: { forceNew?: boolean; editMessageId?: number; silent?: boolean },
): Promise<void> {
  const payloadBase = {
    chat_id: chatId,
    text: view.text.slice(0, 4050),
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: view.keyboard },
  };

  // Inline button taps edit in place so menus don't jump around
  const targetEditId = opts?.editMessageId ?? (!opts?.forceNew ? state.panelMessageId : null);
  if (targetEditId) {
    const edited = await tgApi(botToken, 'editMessageText', {
      ...payloadBase,
      message_id: targetEditId,
    });
    if (edited.ok || (edited.description && edited.description.toLowerCase().includes('not modified'))) {
      state.panelMessageId = targetEditId;
      state.lastPanelAt = Date.now();
      await saveBotState(env, state);
      await saveSettingKey(env, panelTrackKey(chatId), { panelMessageId: targetEditId }).catch(() => {});
      return;
    }
  }

  // Spawn fresh panel at the bottom of the chat and atomically delete any previous panel
  const fallbackPrevId = state.panelMessageId;
  const sent = await tgApi<{ message_id: number }>(botToken, 'sendMessage', {
    ...payloadBase,
    ...(opts?.silent ? { disable_notification: true } : {}),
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
      await tgApi(botToken, 'deleteMessage', { chat_id: chatId, message_id: delId }).catch(() => {});
    }
  }
}

// ---------------------------------------------------------------------------
// Incoming Update Handler (Webhook)
// ---------------------------------------------------------------------------

function extractMediaFromMessage(msg: TgMessage): {
  media: TgMediaBase;
  mediaKind: 'video' | 'document' | 'animation' | 'audio';
  isTorrent: boolean;
  isSupported: boolean;
  fileName: string;
} | null {
  if (msg.video) {
    const fn = msg.video.file_name || `tg_video_${msg.message_id}${extFromMime(msg.video.mime_type)}`;
    return { media: msg.video, mediaKind: 'video', isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.animation) {
    const fn = msg.animation.file_name || `tg_anim_${msg.message_id}${extFromMime(msg.animation.mime_type)}`;
    return { media: msg.animation, mediaKind: 'animation', isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.audio) {
    const fn = msg.audio.file_name || `tg_audio_${msg.message_id}${extFromMime(msg.audio.mime_type)}`;
    return { media: msg.audio, mediaKind: 'audio', isTorrent: false, isSupported: true, fileName: fn };
  }
  if (msg.document) {
    const rawName = msg.document.file_name || `tg_file_${msg.message_id}${extFromMime(msg.document.mime_type)}`;
    const ext = getFileExt(rawName);
    const mime = (msg.document.mime_type || '').toLowerCase();
    if (ext === '.torrent' || mime === 'application/x-bittorrent') {
      return { media: msg.document, mediaKind: 'document', isTorrent: true, isSupported: true, fileName: rawName };
    }
    const isVid = mime.startsWith('video/') || VIDEO_EXTENSIONS.has(ext);
    const isArc = ARCHIVE_EXTENSIONS.has(ext) || rawName.toLowerCase().endsWith('.tar.gz');
    const isAud = mime.startsWith('audio/') || AUDIO_EXTS.has(ext);
    return {
      media: msg.document,
      mediaKind: 'document',
      isTorrent: false,
      isSupported: isVid || isArc || isAud,
      fileName: rawName,
    };
  }
  return null;
}

function extractUrlsWithNames(text: string): Array<{ url: string; customName: string | null }> {
  const out: Array<{ url: string; customName: string | null }> = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    // Support explicit "URL | Custom Name" syntax
    const pipeIdx = line.indexOf('|');
    if (pipeIdx > 8) {
      const left = line.slice(0, pipeIdx).trim();
      const right = line.slice(pipeIdx + 1).trim();
      if ((left.startsWith('magnet:?') || isAllowedHttpUrl(left)) && !seen.has(left)) {
        seen.add(left);
        out.push({ url: left, customName: right ? right.slice(0, 140) : null });
        continue;
      }
    }
    const matches = line.match(/(?:https?:\/\/[^\s<>"{}|\\^`[\]]+|magnet:\?[^\s]+)/gi);
    if (matches) {
      for (const m of matches) {
        const cleaned = m.replace(/[),.;]+$/, '');
        if ((cleaned.startsWith('magnet:?') || isAllowedHttpUrl(cleaned)) && !seen.has(cleaned)) {
          seen.add(cleaned);
          out.push({ url: cleaned, customName: null });
        }
      }
    }
  }
  return out.slice(0, 25);
}

async function checkDuplicate(
  env: Env,
  hashInput: string,
  allowPrivate = true,
): Promise<{ isDup: boolean; url: string | null }> {
  const hash = await sha256Hex(hashInput);
  const visAnd = allowPrivate ? '' : "AND COALESCE(j.visibility, 'shared') = 'shared'";
  const existing = await env.DB.prepare(
    `SELECT j.album_url,
            (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
     FROM jobs j
     WHERE j.source_url_hash = ? AND j.status = 'completed' ${visAnd}
     ORDER BY j.completed_at DESC LIMIT 1`,
  )
    .bind(hash)
    .first<{ album_url: string | null; first_url: string | null }>();
  if (existing) {
    return { isDup: true, url: formatBunkrAlbumUrl(existing.first_url || existing.album_url) || null };
  }
  return { isDup: false, url: null };
}

async function buildUsersView(env: Env, realOwnerId: string): Promise<{ text: string; keyboard: TgInlineButton[][] }> {
  const [users, authCfg] = await Promise.all([listTelegramAllowedUsers(env), getTelegramAuthConfig(env)]);
  const lines = [
    '👥 <b>Allowed Telegram Accounts</b>',
    `Password unlock in bot DM: <b>${authCfg.allowPasswordLogin ? '🔓 ON' : '🔒 OFF'}</b>`,
    '',
    `• <b>Owner:</b> <code>${escHtml(realOwnerId)}</code> <i>(permanent)</i>`,
  ];
  const kb: TgInlineButton[][] = [];
  if (!users.length) {
    lines.push('<i>No extra accounts added yet. Send the Squash password from another account, or add a User ID in Settings.</i>');
  } else {
    for (const u of users) {
      const via = u.addedVia === 'password' ? 'password' : 'admin';
      lines.push(`• <b>${escHtml(formatAllowedUserDisplay(u))}</b> · <code>${escHtml(u.id)}</code> <i>(${via})</i>`);
      if (kb.length < 12) {
        kb.push([{ text: `🚫 Revoke ${trunc(formatAllowedUserDisplay(u), 24)}`, callback_data: `u:rev:${u.id}` }]);
      }
    }
  }
  kb.push([
    {
      text: authCfg.allowPasswordLogin ? '🔒 Disable Password Login' : '🔓 Enable Password Login',
      callback_data: 'u:pw',
    },
  ]);
  kb.push([{ text: '⬅ Back to Inbox', callback_data: 'p:main' }]);
  return { text: lines.join('\n'), keyboard: kb };
}

async function getAuthAttempts(env: Env): Promise<Record<string, AuthAttemptRecord>> {
  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
    .bind(AUTH_ATTEMPTS_KEY)
    .first<{ value_json: string }>();
  if (!row) return {};
  return safeJsonParse<Record<string, AuthAttemptRecord>>(row.value_json, {});
}

async function saveAuthAttempts(env: Env, map: Record<string, AuthAttemptRecord>): Promise<void> {
  // Trim expired old entries so the JSON never grows unbounded
  const now = Date.now();
  const pruned: Record<string, AuthAttemptRecord> = {};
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

async function handleUnauthorizedDm(
  env: Env,
  botToken: string,
  realOwnerId: string,
  msg: TgMessage,
  hooks: TelegramRuntimeHooks,
): Promise<void> {
  if (!msg.from || msg.from.is_bot) return;
  const uid = String(msg.from.id);
  const text = (msg.text || '').trim();
  const authCfg = await getTelegramAuthConfig(env);

  if (!authCfg.allowPasswordLogin) {
    if (text.startsWith('/start')) {
      await tgApi(botToken, 'sendMessage', {
        chat_id: uid,
        text: `🔒 <b>Private Squash Bot</b>\nPassword unlock is disabled. Share your Telegram User ID with the owner to request access:\n<code>${escHtml(uid)}</code>`,
        parse_mode: 'HTML',
      });
    }
    return;
  }

  const attempts = await getAuthAttempts(env);
  const rec = attempts[uid] || { count: 0, lockedUntil: 0 };
  const now = Date.now();
  if (rec.lockedUntil > now) {
    // Stay silent during active lockout to discourage brute-force spam
    return;
  }

  // On /start, any command, or media before unlock: prompt cleanly without burning a guess
  if (!text || text.startsWith('/')) {
    await tgApi(botToken, 'sendMessage', {
      chat_id: uid,
      text: [
        '🔒 <b>Private Squash Bot</b>',
        '',
        'Send the <b>Squash password</b> to unlock permanent access for this account.',
        '',
        `<i>Or send this User ID to the owner so they can add you in Settings:</i>\n<code>${escHtml(uid)}</code>`,
      ].join('\n'),
      parse_mode: 'HTML',
    });
    return;
  }

  // Best-effort removal of plaintext password message (silently ignored if Telegram forbids deleting user's DM msg)
  await tgApi(botToken, 'deleteMessage', { chat_id: uid, message_id: msg.message_id }).catch(() => {});

  const ok = env.APP_PASSWORD_HASH ? await verifyPassword(text, env.APP_PASSWORD_HASH) : false;
  if (!ok) {
    await new Promise((r) => setTimeout(r, 450));
    const nextCount = rec.count + 1;
    let lockedUntil = 0;
    let reply = '';
    if (nextCount >= 10) {
      lockedUntil = now + 24 * 60 * 60_000;
      reply = '🚫 Too many wrong passwords. Locked for 24 hours.';
    } else if (nextCount >= 5) {
      lockedUntil = now + 30 * 60_000;
      reply = '🚫 Too many wrong passwords. Locked for 30 minutes.';
    } else {
      const left = 5 - nextCount;
      reply = `❌ Incorrect password. <b>${left}</b> attempt${left === 1 ? '' : 's'} left before cooldown.`;
    }
    attempts[uid] = { count: nextCount, lockedUntil };
    await saveAuthAttempts(env, attempts);
    await tgApi(botToken, 'sendMessage', { chat_id: uid, text: reply, parse_mode: 'HTML' });
    return;
  }

  // Password matched! Permanently authorize this Telegram user ID
  if (attempts[uid]) {
    delete attempts[uid];
    await saveAuthAttempts(env, attempts);
  }
  await addTelegramAllowedUser(env, uid, {
    username: msg.from.username,
    firstName: msg.from.first_name,
    addedVia: 'password',
  });

  // Alert the primary owner DM with one-tap Revoke
  const whoParts = [
    msg.from.first_name ? escHtml(msg.from.first_name) : 'Telegram user',
    msg.from.username ? `(@${escHtml(msg.from.username)})` : '',
  ].filter(Boolean);
  await tgApi(botToken, 'sendMessage', {
    chat_id: realOwnerId,
    text: `🔓 <b>New Telegram account unlocked Squash</b>\n• ${whoParts.join(' ')}\n• ID: <code>${escHtml(uid)}</code>\n• Method: password`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          { text: '🚫 Revoke Access', callback_data: `u:rev:${uid}` },
          { text: '👥 View Users', callback_data: 'u:list' },
        ],
      ],
    },
  }).catch(() => {});

  // Welcome the newly unlocked user & show their own independent Inbox control panel
  const state = await getBotState(env, uid, false);
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];
  const items = await listTelegramInbox(env, uid);
  const view = buildMainPanel(items, state, allPresets, '✅ Unlocked! You now have permanent access to Squash Bot.');
  await showOrEditPanel(env, botToken, uid, state, view, { forceNew: true });
}

export async function handleTelegramWebhook(
  env: Env,
  request: Request,
  hooks: TelegramRuntimeHooks,
): Promise<Response> {
  const { botToken, ownerId, webhookSecret } = await resolveTelegramCreds(env);
  if (!botToken || !ownerId || !webhookSecret) {
    return new Response(JSON.stringify({ ok: false, error: 'Telegram bot not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Layer 1: Constant-time verification of Telegram's X-Telegram-Bot-Api-Secret-Token header
  const gotSecret = (request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '').trim();
  if (!constantTimeEq(gotSecret, webhookSecret)) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let update: TgUpdate;
  try {
    update = (await request.json()) as TgUpdate;
  } catch {
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  await Promise.all([ensureTelegramInboxTable(env), ensureVisibilitySchema(env)]);

  let activeChatId = ownerId;
  try {
    if (update.callback_query) {
      const cq = update.callback_query;
      // Strict private DM only (never groups/channels)
      if (cq.message?.chat?.type !== 'private' || !cq.from || cq.from.is_bot) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      const senderId = String(cq.from.id);
      if (String(cq.message.chat.id) !== senderId) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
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
          await tgApi(botToken, 'answerCallbackQuery', {
            callback_query_id: cq.id,
            text: '🔒 Send /start and enter the Squash password first.',
            show_alert: true,
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      activeChatId = senderId;
      await handleCallback(env, botToken, senderId, cq, hooks, isOwner, ownerId);
    } else if (update.message) {
      const msg = update.message;
      // Strict private DM only (never groups/channels)
      if (msg.chat?.type !== 'private' || !msg.from || msg.from.is_bot) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      const senderId = String(msg.from.id);
      if (String(msg.chat.id) !== senderId) {
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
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
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      activeChatId = senderId;
      await handleMessage(env, botToken, senderId, msg, hooks, isOwner, ownerId);
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unexpected error';
    await tgApi(botToken, 'sendMessage', {
      chat_id: activeChatId,
      text: `⚠️ <b>Squash Bot Error:</b> <code>${escHtml(errMsg.slice(0, 350))}</code>`,
      parse_mode: 'HTML',
    }).catch(() => {});
  }

  // Always return 200 OK once authorized so Telegram never re-delivers duplicate updates in a loop
  return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function handleMessage(
  env: Env,
  botToken: string,
  ownerId: string,
  msg: TgMessage,
  hooks: TelegramRuntimeHooks,
  isOwner = true,
  realOwnerId = ownerId,
): Promise<void> {
  const text = (msg.text || '').trim();

  // 1. Incoming media (video, video document, audio, archive, .torrent)
  // Fast-path BEFORE reading botState/presets so 20-video forward bursts return HTTP 200 in ~200ms!
  const mediaInfo = extractMediaFromMessage(msg);
  if (mediaInfo) {
    if (!mediaInfo.isSupported) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, 'sendMessage', {
          chat_id: ownerId,
          reply_to_message_id: msg.message_id,
          text: `ℹ️ Skipped unsupported file <code>${escHtml(trunc(mediaInfo.fileName, 60))}</code>. Send a video, audio, archive (.zip/.7z/.rar), or .torrent file.`,
          parse_mode: 'HTML',
        });
      });
      return;
    }

    const sz = typeof mediaInfo.media.file_size === 'number' ? mediaInfo.media.file_size : null;
    if (sz && sz > MAX_TG_FILE_BYTES) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, 'sendMessage', {
          chat_id: ownerId,
          reply_to_message_id: msg.message_id,
          text: `⚠️ File exceeds Telegram's 4 GB limit (${fmtSize(sz)}). Upload to Gofile and paste the link here instead.`,
        });
      });
      return;
    }

    // Handle .torrent files right inside Vercel via standard Bot API getFile
    if (mediaInfo.isTorrent) {
      const currentInbox = await listTelegramInbox(env, ownerId);
      if (currentInbox.length >= MAX_INBOX_ITEMS) {
        await tgApi(botToken, 'sendMessage', {
          chat_id: ownerId,
          text: `⚠️ Inbox full (${MAX_INBOX_ITEMS} items max). Start or clear the current batch first.`,
        });
        return;
      }
      if (sz && sz > 18_000_000) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: '⚠️ .torrent file too large (>18 MB).' });
        return;
      }
      const gf = await tgApi<{ file_path?: string }>(botToken, 'getFile', { file_id: mediaInfo.media.file_id });
      if (!gf.ok || !gf.result?.file_path) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: '⚠️ Could not fetch .torrent file from Telegram.' });
        return;
      }
      const dl = await fetch(`${TG_API_BASE}/file/bot${botToken}/${gf.result.file_path}`);
      const bytes = new Uint8Array(await dl.arrayBuffer());
      const parsed = parseTorrentBytes(bytes);
      const inspId = randomId('insp');
      const torrentUri = `torrent://${inspId}/${encodeURIComponent(parsed.name || mediaInfo.fileName)}`;
      const ts = nowIso();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
           VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`,
        ).bind(
          inspId,
          torrentUri,
          parsed.name || mediaInfo.fileName,
          JSON.stringify(parsed.files),
          toBase64(bytes),
          parsed.totalSizeBytes,
          ts,
          ts,
        ),
        env.DB.prepare(
          `INSERT INTO telegram_inbox (id, kind, chat_id, message_id, file_unique_id, source_url, source_type, title, size_bytes, inspection_id, status, created_at)
           VALUES (?, 'url', ?, ?, ?, ?, 'torrent', ?, ?, ?, 'queued', ?)`,
        ).bind(
          randomId('tgi'),
          ownerId,
          msg.message_id,
          mediaInfo.media.file_unique_id,
          torrentUri,
          parsed.name || mediaInfo.fileName,
          parsed.totalSizeBytes,
          inspId,
          ts,
        ),
      ]);

      await runBackground(hooks, async () => {
        await setMessageReaction(botToken, ownerId, msg.message_id, '👍');
        if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: true })) return;
        const [freshState, customPresets, updated, activeCnt] = await Promise.all([
          getBotState(env, ownerId, isOwner),
          hooks.listCustomPresets(env),
          listTelegramInbox(env, ownerId),
          countActiveJobs(env, isOwner),
        ]);
        const allPresets = [...BUILTIN_PRESETS, ...customPresets];
        const view = buildMainPanel(
          updated,
          freshState,
          allPresets,
          `🧲 Added torrent (${parsed.files.length} files, ${fmtSize(parsed.totalSizeBytes)})`,
          activeCnt,
        );
        await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
      });
      return;
    }

    // Ultra-fast 1-batch D1 check (queued inbox + completed duplicate check in ONE HTTP round-trip!)
    const uniqHash = await sha256Hex(`tg:uniq:${mediaInfo.media.file_unique_id}`);
    const dupVisAnd = isOwner ? '' : "AND COALESCE(j.visibility, 'shared') = 'shared'";
    const batchRes = await env.DB.batch([
      env.DB.prepare(
        "SELECT id, message_id, file_unique_id, title, created_at FROM telegram_inbox WHERE chat_id = ? AND status = 'queued' ORDER BY created_at DESC LIMIT ?",
      ).bind(ownerId, MAX_INBOX_ITEMS),
      env.DB.prepare(
        `SELECT j.album_url,
                (SELECT url FROM job_files WHERE job_id = j.id ORDER BY part_index ASC LIMIT 1) AS first_url
         FROM jobs j
         WHERE j.source_url_hash = ? AND j.status = 'completed' ${dupVisAnd}
         ORDER BY j.completed_at DESC LIMIT 1`,
      ).bind(uniqHash),
    ]);
    const queuedRows = (batchRes[0]?.results || []) as Array<{
      id: string;
      message_id: number;
      file_unique_id: string | null;
      title: string;
      created_at: string;
    }>;
    const dupRow = (batchRes[1]?.results?.[0] || null) as { album_url: string | null; first_url: string | null } | null;

    if (queuedRows.length >= MAX_INBOX_ITEMS) {
      await runBackground(hooks, async () => {
        await tgApi(botToken, 'sendMessage', {
          chat_id: ownerId,
          text: `⚠️ Inbox full (${MAX_INBOX_ITEMS} items max). Start or clear the current batch first.`,
        });
      });
      return;
    }

    const isForwarded = Boolean(msg.forward_origin || msg.forward_date || msg.forward_from || msg.forward_from_chat);
    const hadRecentItem = queuedRows.length > 0 && Date.now() - Date.parse(queuedRows[0].created_at) < 12_000;
    const isBurstHint = isForwarded || Boolean(msg.media_group_id) || hadRecentItem;

    // Deduplicate against already-queued inbox items
    const alreadyQueued = queuedRows.find(
      (it) => it.message_id === msg.message_id || (it.file_unique_id && it.file_unique_id === mediaInfo.media.file_unique_id),
    );
    if (alreadyQueued) {
      await runBackground(hooks, async () => {
        await setMessageReaction(botToken, ownerId, msg.message_id, '👌');
        if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: true })) return;
        const [freshState, customPresets, updated, activeCnt] = await Promise.all([
          getBotState(env, ownerId, isOwner),
          hooks.listCustomPresets(env),
          listTelegramInbox(env, ownerId),
          countActiveJobs(env, isOwner),
        ]);
        const allPresets = [...BUILTIN_PRESETS, ...customPresets];
        const view = buildMainPanel(
          updated,
          freshState,
          allPresets,
          `👌 Already in inbox: ${trunc(alreadyQueued.title, 32)}`,
          activeCnt,
        );
        await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
      });
      return;
    }

    const isDup = Boolean(dupRow);
    const dupUrl = dupRow ? formatBunkrAlbumUrl(dupRow.first_url || dupRow.album_url) || null : null;
    const rawCaption = (msg.caption || '').trim();
    // Auto-use short clean single-line captions as custom rename ONLY on direct (non-forwarded) uploads
    const autoCustomName =
      !isForwarded &&
      rawCaption.length > 0 &&
      rawCaption.length <= 100 &&
      !rawCaption.includes('\n') &&
      !/https?:\/\//i.test(rawCaption) &&
      !rawCaption.startsWith('/')
        ? rawCaption
        : null;

    const srcUrl = `telegram://${ownerId}/${msg.message_id}?name=${encodeURIComponent(mediaInfo.fileName)}`;
    const itemId = randomId('tgi');
    await env.DB.prepare(
      `INSERT INTO telegram_inbox
       (id, kind, chat_id, message_id, media_group_id, file_id, file_unique_id, source_url, source_type,
        title, custom_name, mime_type, size_bytes, duration_sec, width, height, is_duplicate, duplicate_url, status, created_at)
       VALUES (?, 'media', ?, ?, ?, ?, ?, ?, 'telegram', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
    )
      .bind(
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
        typeof mediaInfo.media.duration === 'number' ? mediaInfo.media.duration : null,
        typeof mediaInfo.media.width === 'number' ? mediaInfo.media.width : null,
        typeof mediaInfo.media.height === 'number' ? mediaInfo.media.height : null,
        isDup ? 1 : 0,
        dupUrl,
        nowIso(),
      )
      .run();

    // Return HTTP 200 to Telegram IMMEDIATELY so all remaining forwards arrive in ~200ms each!
    // Reaction + sliding burst settle + ONE bottom panel run cleanly in Vercel waitUntil().
    await runBackground(hooks, async () => {
      await setMessageReaction(botToken, ownerId, msg.message_id, isDup ? '🔁' : '👍');

      if (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint })) {
        return; // Newer forward arrived — stay 100% silent (zero flicker!)
      }

      const [freshState, customPresets, updated, activeCnt] = await Promise.all([
        getBotState(env, ownerId, isOwner),
        hooks.listCustomPresets(env),
        listTelegramInbox(env, ownerId),
        countActiveJobs(env),
      ]);
      const allPresets = [...BUILTIN_PRESETS, ...customPresets];
      freshState.lastMessageId = Math.max(freshState.lastMessageId || 0, msg.message_id);

      // If /autostart is ON, bundle the entire settled burst into 1 parallel batch!
      if (
        freshState.autoStart &&
        updated.length > 0 &&
        !(freshState.albumMode === 'create_new' && !freshState.newAlbumName.trim())
      ) {
        await triggerBotBatchStart(env, botToken, ownerId, freshState, allPresets, { forceNew: true });
        return;
      }

      const recentBurstCount = updated.filter((it) => Date.now() - Date.parse(it.created_at) <= 15_000).length;
      const dupInInbox = updated.filter((it) => it.is_duplicate).length;
      const note =
        recentBurstCount > 1
          ? `✅ Caught ${recentBurstCount} files${dupInInbox ? ` (${dupInInbox} dup — tap Remove below)` : ''}`
          : isDup
            ? `🔁 Duplicate: "${trunc(mediaInfo.fileName, 26)}" was compressed before.`
            : autoCustomName
              ? `✏️ Added & renamed → ${trunc(autoCustomName, 30)}`
              : `➕ Queued ${trunc(mediaInfo.fileName, 34)}`;
      const view = buildMainPanel(updated, freshState, allPresets, note, activeCnt);
      await showOrEditPanel(env, botToken, ownerId, freshState, view, { forceNew: true, silent: true });
    });
    return;
  }

  if (!text) return;

  const state = await getBotState(env, ownerId, isOwner);
  state.lastMessageId = msg.message_id;
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];

  // 2. Slash Commands (always clear pending input state)
  if (text.startsWith('/')) {
    const [rawCmd, ...restParts] = text.split(/\s+/);
    const cmd = rawCmd.toLowerCase().split('@')[0];
    const arg = restParts.join(' ').trim();
    state.awaitingInput = null;

    if (cmd === '/start' || cmd === '/menu' || cmd === '/panel' || cmd === '/inbox') {
      const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
      const view = buildMainPanel(items, state, allPresets, undefined, activeCnt);
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }

    if (cmd === '/help') {
      const sbHealth = await getSeedboxHealth(env, { timeoutMs: 2000 }).catch(() => null);
      const help = [
        '🤖 <b>Squash Telegram Bot Guide</b>',
        '',
        '<b>Send or forward:</b>',
        '• Videos up to <b>2 GB</b> (free) or <b>4 GB</b> (Premium) via MTProto',
        '• Archives (<code>.zip</code>, <code>.7z</code>, <code>.rar</code>), audio, or <code>.torrent</code> files',
        '• Links (Gofile, Pixeldrain, Direct, yt-dlp, HLS, magnet) — one per line',
        '• Inline rename for links: <code>https://... | My Title</code>',
        '• Direct upload caption = auto output name',
        '• <b>Reply</b> to any queued video/link with text to rename it!',
        '',
        '<b>Commands:</b>',
        '<code>/menu</code> — Open live control panel',
        '<code>/go</code> — Start compressing all queued items',
        ...(sbHealth?.ok ? [`<code>/seedbox</code> — Browse &amp; compress ${escHtml(sbHealth.label || 'Seedbox')} torrents`] : []),
        '<code>/album [name]</code> — Pick Bunkr album or set new album name',
        '<code>/preset</code> — Pick encoder preset',
        '<code>/tune</code> — Tune CRF, speed, res, audio, film grain, runners',
        '<code>/status</code> — Live progress bars, cancel, retry & move album',
        '<code>/recent</code> — Recent completed jobs & Bunkr links',
        '<code>/stats</code> — All-time savings & runner usage',
        '<code>/rename 1 New Name</code> — Rename queued item #1',
        '<code>/remove 1</code> — Remove queued item #1',
        '<code>/clear</code> — Empty inbox',
        '<code>/autostart</code> — Toggle instant start for single sends',
        '<code>/sync</code> — Pull latest preset & album from web app',
        '<code>/cleanruns</code> — Delete finished GitHub Actions runs now',
      ].join('\n');
      await tgApi(botToken, 'sendMessage', {
        chat_id: ownerId,
        text: help,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🎬 Open Inbox Panel', callback_data: 'p:main' }]] },
      });
      return;
    }

    if (cmd === '/seedbox' || cmd === '/sb') {
      const sbView = await buildSeedboxView(env, 0);
      if (!sbView.ok) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: sbView.text });
        return;
      }
      await showOrEditPanel(env, botToken, ownerId, state, sbView, { forceNew: true });
      return;
    }

    if (cmd === '/album') {
      if (arg) {
        if (arg.toLowerCase() === 'none' || arg === '-') {
          state.albumMode = 'none';
          state.albumId = '';
          state.albumName = '';
          state.albumUrl = '';
        } else {
          state.albumMode = 'create_new';
          state.newAlbumName = arg.slice(0, 80);
        }
        await saveBotState(env, state);
        const items = await listTelegramInbox(env, ownerId);
        const view = buildMainPanel(items, state, allPresets, arg.toLowerCase() === 'none' ? '🚫 Cleared album' : `🆕 New album: ${state.newAlbumName}`);
        await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
        return;
      }
      let albums: CachedAlbumLite[] = [];
      let errMsg: string | undefined;
      try {
        albums = await getAlbumsCached(env, state, false, isOwner);
      } catch (e) {
        errMsg = e instanceof Error ? e.message : 'Failed to load Bunkr albums';
      }
      await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0, errMsg), { forceNew: true });
      return;
    }

    if (cmd === '/preset') {
      await showOrEditPanel(env, botToken, ownerId, state, buildPresetMenu(state, allPresets, 0), { forceNew: true });
      return;
    }

    if (cmd === '/tune') {
      await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { forceNew: true });
      return;
    }

    if (cmd === '/status') {
      await hooks.reconcileActiveJobs(env, { force: true }).catch(() => {});
      await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { forceNew: true });
      return;
    }

    if (cmd === '/recent') {
      await showOrEditPanel(env, botToken, ownerId, state, await buildRecentView(env, isOwner), { forceNew: true });
      return;
    }

    if (cmd === '/stats') {
      const settings = await getAppSettings(env);
      const stats = await getDashboardStats(env, settings.monthlyMinuteBudget, isOwner ? 'all' : 'shared');
      const txt = [
        '📈 <b>Squash Compression Stats</b>',
        '',
        `• Jobs: <b>${stats.completedJobs}</b> done · <b>${stats.activeJobs}</b> active · <b>${stats.failedJobs}</b> failed (${stats.totalJobs} total)`,
        `• Total input: <b>${fmtSize(stats.totalInputBytes)}</b>`,
        `• Total output: <b>${fmtSize(stats.totalOutputBytes)}</b>`,
        `• Space saved: <b>${fmtSize(stats.totalSavedBytes)}</b> (<b>${stats.savedPct}%</b>)`,
        `• Runner minutes (this month): <b>${stats.monthMinutesUsed} min</b> (unlimited on public repo)`,
      ].join('\n');
      await tgApi(botToken, 'sendMessage', {
        chat_id: ownerId,
        text: txt,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '📊 Live Jobs', callback_data: 'p:stat' }, { text: '🎬 Inbox', callback_data: 'p:main' }]] },
      });
      return;
    }

    if (cmd === '/go') {
      await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { forceNew: true });
      return;
    }

    if (cmd === '/clear') {
      const n = await clearTelegramInbox(env, ownerId);
      const view = buildMainPanel([], state, allPresets, n > 0 ? `🗑 Cleared ${n} item(s)` : 'Inbox was already empty');
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }

    if (cmd === '/autostart') {
      state.autoStart = !state.autoStart;
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      const view = buildMainPanel(items, state, allPresets, `🚀 Auto-start is now ${state.autoStart ? 'ON' : 'OFF'}`);
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }

    if (cmd === '/sync') {
      await syncStateFromWebComposer(env, state, isOwner);
      const items = await listTelegramInbox(env, ownerId);
      const view = buildMainPanel(items, state, allPresets, '🔄 Synced preset, album & runners from Squash web app');
      await showOrEditPanel(env, botToken, ownerId, state, view, { forceNew: true });
      return;
    }

    if (cmd === '/cleanruns') {
      if (!isOwner) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: '🔒 Owner-only command.' });
        return;
      }
      const res = await hooks.purgeCompletedRuns(env);
      await tgApi(botToken, 'sendMessage', {
        chat_id: ownerId,
        text: res.deleted > 0
          ? `🧹 Deleted <b>${res.deleted}</b> finished GitHub Actions run(s)${res.remaining ? ` (${res.remaining} more remaining)` : ''}.`
          : '🧹 No finished GitHub Actions runs to delete.',
        parse_mode: 'HTML',
      });
      return;
    }

    if (cmd === '/users') {
      if (!isOwner) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: '🔒 Owner-only command.' });
        return;
      }
      await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { forceNew: true });
      return;
    }

    if (cmd === '/rename') {
      const m = arg.match(/^(\d+)\s+(.+)$/);
      const items = await listTelegramInbox(env, ownerId);
      if (!m) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: 'Usage: <code>/rename 1 New Output Name</code>', parse_mode: 'HTML' });
        return;
      }
      const idx = Number(m[1]) - 1;
      const newName = m[2].trim();
      if (idx < 0 || idx >= items.length) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: `No queued item #${m[1]} (have ${items.length}).` });
        return;
      }
      await renameTelegramInboxItem(env, items[idx].id, newName, ownerId);
      const updated = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(updated, state, allPresets, `✏️ Renamed #${m[1]} → ${trunc(newName, 30)}`), { forceNew: true });
      return;
    }

    if (cmd === '/remove') {
      const idx = Number(arg) - 1;
      const items = await listTelegramInbox(env, ownerId);
      if (!Number.isInteger(idx) || idx < 0 || idx >= items.length) {
        await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: `Usage: <code>/remove 1</code> (1–${items.length})`, parse_mode: 'HTML' });
        return;
      }
      const removedTitle = items[idx].title;
      await removeTelegramInboxItem(env, items[idx].id, ownerId);
      const updated = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(updated, state, allPresets, `❌ Removed ${trunc(removedTitle, 32)}`), { forceNew: true });
      return;
    }

    if (cmd === '/cancel' && arg) {
      const res = await cancelJobFromBot(env, arg.trim(), isOwner);
      await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: res });
      return;
    }

    await tgApi(botToken, 'sendMessage', { chat_id: ownerId, text: 'Unknown command. Send /help or /menu.' });
    return;
  }

  // 3. Active awaiting prompt (New Album name, Item Rename, Custom CRF)
  if (state.awaitingInput) {
    const prompt = state.awaitingInput;
    state.awaitingInput = null;
    if (prompt.type === 'new_album') {
      state.albumMode = 'create_new';
      state.newAlbumName = text.slice(0, 80);
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, `🆕 New album set: ${state.newAlbumName}`),
        { forceNew: true },
      );
      return;
    }
    if (prompt.type === 'rename') {
      const clear = text === '-' || text.toLowerCase() === 'reset';
      await renameTelegramInboxItem(env, prompt.itemId, clear ? '' : text, ownerId);
      await saveBotState(env, state);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, clear ? '↩ Reset filename' : `✏️ Renamed → ${trunc(text, 32)}`),
        { forceNew: true },
      );
      return;
    }
    if (prompt.type === 'crf') {
      const n = Number(text);
      const { config } = resolveEffectiveConfig(state, allPresets);
      const maxCrf = config.videoCodec === 'libsvtav1' ? 60 : 42;
      if (!Number.isFinite(n) || n < 14 || n > maxCrf) {
        state.awaitingInput = prompt;
        await saveBotState(env, state);
        await tgApi(botToken, 'sendMessage', {
          chat_id: ownerId,
          text: `Enter a number between <b>14</b> and <b>${maxCrf}</b> (or tap Cancel).`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '✖ Cancel', callback_data: 'p:xc' }]] },
        });
        return;
      }
      state.crfOverride = Math.round(n);
      await saveBotState(env, state);
      await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { forceNew: true });
      return;
    }
  }

  // 4. Reply-to-rename shortcut (reply plain text directly to any queued video/link message!)
  if (msg.reply_to_message?.message_id) {
    const target = await env.DB.prepare(
      "SELECT id, title FROM telegram_inbox WHERE chat_id = ? AND message_id = ? AND status = 'queued' LIMIT 1",
    )
      .bind(ownerId, msg.reply_to_message.message_id)
      .first<{ id: string; title: string }>();
    if (target) {
      const clear = text === '-' || text.toLowerCase() === 'reset';
      await renameTelegramInboxItem(env, target.id, clear ? '' : text, ownerId);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, clear ? `↩ Reset name for ${trunc(target.title, 24)}` : `✏️ Renamed → ${trunc(text, 32)}`),
        { forceNew: true },
      );
      return;
    }
  }

  // 5. Pasted URLs / Magnets (1 or multiple per message, supports "url | custom name")
  const urls = extractUrlsWithNames(text);
  if (urls.length > 0) {
    const currentInbox = await listTelegramInbox(env, ownerId);
    const existingSet = new Set(currentInbox.map((it) => it.source_url));
    const room = Math.max(0, MAX_INBOX_ITEMS - currentInbox.length);
    const addedIds: string[] = [];
    let skippedDup = 0;

    for (const entry of urls.slice(0, room)) {
      if (existingSet.has(entry.url)) {
        skippedDup++;
        continue;
      }
      const stype = classifySourceUrl(entry.url, 'auto');
      const title = filenameFromUrl(entry.url);
      const dup = await checkDuplicate(env, entry.url, isOwner);
      const id = randomId('tgi');
      await env.DB.prepare(
        `INSERT INTO telegram_inbox
         (id, kind, chat_id, message_id, source_url, source_type, title, custom_name, is_duplicate, duplicate_url, status, created_at)
         VALUES (?, 'url', ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      )
        .bind(id, ownerId, msg.message_id, entry.url, stype, title, entry.customName, dup.isDup ? 1 : 0, dup.url, nowIso())
        .run();
      existingSet.add(entry.url);
      addedIds.push(id);
    }

    await runBackground(hooks, async () => {
      await setMessageReaction(botToken, ownerId, msg.message_id, addedIds.length > 0 ? '👍' : '👌');
      if (addedIds.length > 0 && (await waitForBurstQuiet(env, ownerId, msg.message_id, { isBurstHint: false }))) {
        return;
      }
      const [freshState, updated, activeCnt] = await Promise.all([
        getBotState(env, ownerId, isOwner),
        listTelegramInbox(env, ownerId),
        countActiveJobs(env, isOwner),
      ]);
      freshState.lastMessageId = Math.max(freshState.lastMessageId || 0, msg.message_id);
      if (
        freshState.autoStart &&
        updated.length > 0 &&
        !(freshState.albumMode === 'create_new' && !freshState.newAlbumName.trim())
      ) {
        await triggerBotBatchStart(env, botToken, ownerId, freshState, allPresets, { forceNew: true });
        return;
      }
      const note =
        addedIds.length > 0
          ? `🔗 Added ${addedIds.length} link${addedIds.length === 1 ? '' : 's'}${skippedDup ? ` (${skippedDup} already queued)` : ''}`
          : '👌 Link(s) already in inbox';
      await showOrEditPanel(env, botToken, ownerId, freshState, buildMainPanel(updated, freshState, allPresets, note, activeCnt), {
        forceNew: true,
        silent: true,
      });
    });
    return;
  }

  // Fallback for unrecognized plain text
  await saveBotState(env, state);
  await tgApi(botToken, 'sendMessage', {
    chat_id: ownerId,
    text: 'Send or forward a <b>video</b>, paste <b>URL(s)</b>, reply to a queued video to rename it, or tap /menu.',
    parse_mode: 'HTML',
  });
}

async function syncStateFromWebComposer(env: Env, state: TelegramBotState, isOwner = true): Promise<void> {
  const comp = await getComposerState(env, isOwner ? 'owner' : 'shared');
  state.presetId = comp.presetId || 'asmr-av1-essential';
  state.crfOverride = null;
  state.speedOverride = null;
  state.audioMode = null;
  state.maxResOverride = null;
  state.filmGrainOverride = null;
  state.albumMode = comp.albumMode || 'none';
  state.albumId = String(comp.albumId || '');
  state.newAlbumName = comp.newAlbumName || '';
  state.newAlbumPublic = Boolean(comp.newAlbumPublic);
  state.maxParallel = MAX_PARALLEL_RUNNERS;
  if (comp.config.delivery) state.delivery = comp.config.delivery;
  if (state.albumMode === 'existing' && state.albumId) {
    const albums = await getAlbumsCached(env, state, true, isOwner).catch(() => state.albumCache);
    const found = albums.find((a) => a.id === state.albumId);
    state.albumName = found?.name || '';
    state.albumUrl = found?.url || '';
  } else {
    state.albumName = '';
    state.albumUrl = '';
  }
  await saveBotState(env, state);
}

async function cancelJobFromBot(env: Env, jobId: string, allowPrivate = true): Promise<string> {
  const res = await cancelJobCleanly(env, jobId, 'telegram', allowPrivate);
  if (!res.found) return 'Job not found.';
  if (res.alreadyDone) return `Job already ${res.status}.`;
  const parts: string[] = [];
  if (res.ghCancelled) parts.push('GitHub runner stopped');
  else if (res.otherActiveSiblings > 0) parts.push('sibling jobs kept running');
  if (res.seedboxCleaned) parts.push('Seedbox download removed');
  const note = parts.length ? ` (${parts.join(' · ')})` : '';
  return `🛑 Cancelled "${trunc(res.title || jobId, 36)}"${note}.`;
}

async function triggerBotBatchStart(
  env: Env,
  botToken: string,
  ownerId: string,
  state: TelegramBotState,
  allPresets: PresetDefinition[],
  opts?: { itemIds?: string[]; editMessageId?: number; forceNew?: boolean },
): Promise<void> {
  const needsBunkr = state.delivery === 'bunkr' || state.delivery === 'both';
  if (needsBunkr && state.albumMode === 'create_new' && !state.newAlbumName.trim()) {
    state.awaitingInput = { type: 'new_album' };
    await saveBotState(env, state);
    await tgApi(botToken, 'sendMessage', {
      chat_id: ownerId,
      text: '🆕 Type a <b>name for the new Bunkr album</b> first (then tap Start):',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '✖ Cancel', callback_data: 'p:xc' }]] },
    });
    return;
  }

  const isOwner = !state.stateKey || state.stateKey === BOT_STATE_KEY;
  const effVis: JobVisibility = isOwner ? (state.visibility === 'shared' ? 'shared' : 'private') : 'shared';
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
    visibility: effVis,
  });

  // Reload bot state in case newly created album was remembered
  const freshState = await getBotState(env, ownerId, isOwner);
  const remaining = await listTelegramInbox(env, ownerId);

  const summary = [
    `🚀 <b>Started ${launched.jobIds.length} job${launched.jobIds.length === 1 ? '' : 's'}!</b>`,
    `🎛 <b>${escHtml(preset.name)}</b> · <code>${escHtml(summarizeShortConfig(config))}</code>`,
    launched.album
      ? `📁 Album: <b>${escHtml(launched.album.name)}</b>${launched.createdAlbum ? ' <i>(created & saved)</i>' : ''}`
      : needsBunkr
        ? '📁 Album: <i>No album (root)</i>'
        : '📤 Dest: <b>Telegram DM only</b>',
    `📤 Delivery: <b>${deliveryBadge(state.delivery)}</b> · ⚡ <b>${Math.min(MAX_PARALLEL_RUNNERS, launched.jobIds.length)}</b> parallel (max ${MAX_PARALLEL_RUNNERS})${launched.jobIds.length > MAX_PARALLEL_RUNNERS ? ` · <b>${launched.jobIds.length - MAX_PARALLEL_RUNNERS}</b> queued` : ''}`,
    launched.jobIds.length > 1
      ? '<i>Note: Telegram files download up to 3 at a time via parallel MTProto, then encode up to 20 in parallel.</i>'
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const kb: TgInlineButton[][] = [
    [
      { text: '📊 Live Status', callback_data: 'p:stat' },
      ...(launched.album?.url ? [{ text: '📂 Open Album', url: formatBunkrAlbumUrl(launched.album.url) }] : []),
    ],
    [{ text: remaining.length ? `🎬 Inbox (${remaining.length} left)` : '🎬 New Inbox Panel', callback_data: 'p:main' }],
  ];

  // Detach tracked panel so the "Started N job(s)!" receipt is never deleted by future forwards
  const prevTracked = await clearTrackedPanel(env, ownerId);
  const oldPanelToRemove = !opts?.editMessageId ? prevTracked || freshState.panelMessageId : null;
  freshState.panelMessageId = null;
  await saveBotState(env, freshState);

  if (opts?.editMessageId) {
    await tgApi(botToken, 'editMessageText', {
      chat_id: ownerId,
      message_id: opts.editMessageId,
      text: summary,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: kb },
    });
  } else {
    await tgApi(botToken, 'sendMessage', {
      chat_id: ownerId,
      text: summary,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: kb },
    });
    if (oldPanelToRemove) {
      await tgApi(botToken, 'deleteMessage', { chat_id: ownerId, message_id: oldPanelToRemove }).catch(() => {});
    }
  }
}

async function handleCallback(
  env: Env,
  botToken: string,
  ownerId: string,
  cq: TgCallbackQuery,
  hooks: TelegramRuntimeHooks,
  isOwner = true,
  realOwnerId = ownerId,
): Promise<void> {
  const data = String(cq.data || '');
  const msgId = cq.message?.message_id;
  const answer = (text?: string, alert = false) =>
    tgApi(botToken, 'answerCallbackQuery', {
      callback_query_id: cq.id,
      ...(text ? { text: text.slice(0, 190) } : {}),
      ...(alert ? { show_alert: true } : {}),
    });

  const state = await getBotState(env, ownerId, isOwner);
  const customPresets = await hooks.listCustomPresets(env);
  const allPresets = [...BUILTIN_PRESETS, ...customPresets];

  if (data === 'p:xc') {
    state.awaitingInput = null;
    await saveBotState(env, state);
    await answer('Cancelled');
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }

  if (data === 'p:main') {
    state.awaitingInput = null;
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, undefined, activeCnt), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data === 'p:vis') {
    if (!isOwner) {
      await answer('Shared history mode', false);
      return;
    }
    state.visibility = state.visibility === 'shared' ? 'private' : 'shared';
    await saveBotState(env, state);
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
    await answer(state.visibility === 'private' ? '🔒 Private (Owner only)' : '👥 Shared history');
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, undefined, activeCnt), { editMessageId: msgId });
    return;
  }

  if (data === 'p:rmdups') {
    const removed = await removeDuplicateInboxItems(env, ownerId);
    const [items, activeCnt] = await Promise.all([listTelegramInbox(env, ownerId), countActiveJobs(env, isOwner)]);
    await answer(removed > 0 ? `Removed ${removed} duplicate${removed === 1 ? '' : 's'}` : 'No duplicates in inbox');
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      buildMainPanel(items, state, allPresets, removed > 0 ? `🧹 Removed ${removed} duplicate${removed === 1 ? '' : 's'}` : undefined, activeCnt),
      { editMessageId: msgId },
    );
    return;
  }

  if (data === 'p:go') {
    const items = await listTelegramInbox(env, ownerId);
    if (!items.length) {
      await answer('Inbox is empty — forward a video or link first', true);
      return;
    }
    await answer(`Starting ${items.length} job(s)…`);
    await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { editMessageId: msgId });
    return;
  }

  // Album picker
  if (data.startsWith('p:alb:')) {
    const page = Number(data.slice(6)) || 0;
    let albums: CachedAlbumLite[] = [];
    let errMsg: string | undefined;
    try {
      albums = await getAlbumsCached(env, state, false, isOwner);
    } catch (e) {
      errMsg = e instanceof Error ? e.message : 'Failed to fetch albums';
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, page, errMsg), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data === 'p:albref') {
    let albums: CachedAlbumLite[] = [];
    let errMsg: string | undefined;
    try {
      albums = await getAlbumsCached(env, state, true, isOwner);
      await answer(`Loaded ${albums.length} album(s)`);
    } catch (e) {
      errMsg = e instanceof Error ? e.message : 'Refresh failed';
      await answer('Could not refresh Bunkr albums', true);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0, errMsg), { editMessageId: msgId });
    return;
  }

  if (data === 'p:aset:none') {
    state.albumMode = 'none';
    state.albumId = '';
    state.albumName = '';
    state.albumUrl = '';
    await saveBotState(env, state);
    await answer('Album: None (root)');
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }

  if (data === 'p:aset:auto') {
    state.albumMode = 'auto_per_batch';
    await saveBotState(env, state);
    await answer('Album: Auto per batch');
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }

  if (data === 'p:aset:pub') {
    state.newAlbumPublic = !state.newAlbumPublic;
    await saveBotState(env, state);
    const albums = state.albumCache;
    await showOrEditPanel(env, botToken, ownerId, state, buildAlbumMenu(state, albums, 0), { editMessageId: msgId });
    await answer(`New albums: ${state.newAlbumPublic ? 'Public' : 'Private'}`);
    return;
  }

  if (data === 'p:aset:new') {
    state.awaitingInput = { type: 'new_album' };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, 'sendMessage', {
      chat_id: ownerId,
      text: `🆕 Reply with the <b>new Bunkr album name</b> (${state.newAlbumPublic ? '🌐 Public' : '🔒 Private'}):`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '✖ Cancel', callback_data: 'p:xc' }]] },
    });
    return;
  }

  if (data.startsWith('p:aset:id:')) {
    const aid = data.slice(10);
    const found = state.albumCache.find((a) => a.id === aid);
    state.albumMode = 'existing';
    state.albumId = aid;
    state.albumName = found?.name || `Album #${aid}`;
    state.albumUrl = found?.url || '';
    await saveBotState(env, state);
    await answer(`Selected: ${trunc(state.albumName, 40)}`);
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }

  // Preset picker
  if (data.startsWith('p:pre:')) {
    const page = Number(data.slice(6)) || 0;
    await showOrEditPanel(env, botToken, ownerId, state, buildPresetMenu(state, allPresets, page), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data.startsWith('p:pset:') || data.startsWith('p:pseti:')) {
    const chosen = data.startsWith('p:pseti:')
      ? allPresets[Number(data.slice(8))]
      : allPresets.find((p) => p.id === data.slice(7));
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
      await answer('Preset not found');
    }
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }

  // Tune menu
  if (data === 'p:tune') {
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data.startsWith('p:tc:')) {
    const delta = Number(data.slice(5)) || 0;
    const { config } = resolveEffectiveConfig(state, allPresets);
    const maxCrf = config.videoCodec === 'libsvtav1' ? 60 : 42;
    state.crfOverride = Math.max(14, Math.min(maxCrf, config.crf + delta));
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`CRF → ${state.crfOverride}`);
    return;
  }

  if (data === 'p:tcin') {
    const { config } = resolveEffectiveConfig(state, allPresets);
    const maxCrf = config.videoCodec === 'libsvtav1' ? 60 : 42;
    state.awaitingInput = { type: 'crf' };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, 'sendMessage', {
      chat_id: ownerId,
      text: `🎚 Send a CRF value (<b>14–${maxCrf}</b>, current: <b>${config.crf}</b>):`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '✖ Cancel', callback_data: 'p:xc' }]] },
    });
    return;
  }

  if (data.startsWith('p:tsp:')) {
    state.speedOverride = data.slice(6);
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Speed → ${state.speedOverride}`);
    return;
  }

  if (data.startsWith('p:tres:')) {
    const r = data.slice(7);
    if (r === 'source' || r === '1080' || r === '720') {
      state.maxResOverride = r;
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Max res → ${r === 'source' ? 'Original' : `${r}p`}`);
    return;
  }

  if (data.startsWith('p:ta:')) {
    const a = data.slice(5);
    if (a === 'copy' || a === 'aac_192' || a === 'opus_128') {
      state.audioMode = a;
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Audio → ${a}`);
    return;
  }

  if (data.startsWith('p:tfg:')) {
    const fg = Number(data.slice(6));
    if (Number.isFinite(fg) && fg >= 0 && fg <= 50) {
      state.filmGrainOverride = Math.round(fg);
      await saveBotState(env, state);
    }
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(fg === 0 ? 'Film grain off' : `Film grain → ${fg}`);
    return;
  }

  if (data.startsWith('p:tpar:')) {
    state.maxParallel = MAX_PARALLEL_RUNNERS;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Always uses max (${MAX_PARALLEL_RUNNERS}) runners · overflow auto-queued`);
    return;
  }

  if (data === 'p:tauto') {
    state.autoStart = !state.autoStart;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer(`Auto-start ${state.autoStart ? 'ON' : 'OFF'}`);
    return;
  }

  if (data === 'p:trst') {
    state.crfOverride = null;
    state.speedOverride = null;
    state.audioMode = null;
    state.maxResOverride = null;
    state.filmGrainOverride = null;
    await saveBotState(env, state);
    await showOrEditPanel(env, botToken, ownerId, state, buildTuneMenu(state, allPresets), { editMessageId: msgId });
    await answer('Reset overrides');
    return;
  }

  // Delivery picker
  if (data === 'p:dest') {
    await showOrEditPanel(env, botToken, ownerId, state, buildDeliveryMenu(state), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data.startsWith('p:dset:')) {
    const d = data.slice(7);
    if (d === 'bunkr' || d === 'telegram' || d === 'both') {
      state.delivery = d;
      await saveBotState(env, state);
      await answer(`Delivery: ${deliveryBadge(d)}`);
    }
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets), { editMessageId: msgId });
    return;
  }

  // Manage queued items
  if (data.startsWith('p:items:')) {
    const page = Number(data.slice(8)) || 0;
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildItemsMenu(items, page), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data.startsWith('p:ren:')) {
    const id = data.slice(6);
    const items = await listTelegramInbox(env, ownerId);
    const found = items.find((i) => i.id === id);
    if (!found) {
      await answer('Item no longer in inbox');
      return;
    }
    state.awaitingInput = { type: 'rename', itemId: id, itemTitle: found.title };
    await saveBotState(env, state);
    await answer();
    await tgApi(botToken, 'sendMessage', {
      chat_id: ownerId,
      text: `✏️ Send the new output name for:\n<code>${escHtml(found.title)}</code>\n<i>(Send <code>-</code> to reset to original)</i>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: '✖ Cancel', callback_data: 'p:xc' }]] },
    });
    return;
  }

  if (data.startsWith('p:rm:')) {
    const id = data.slice(5);
    await removeTelegramInboxItem(env, id, ownerId);
    const items = await listTelegramInbox(env, ownerId);
    await answer('Removed');
    if (items.length === 0) {
      await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel([], state, allPresets), { editMessageId: msgId });
    } else {
      await showOrEditPanel(env, botToken, ownerId, state, buildItemsMenu(items, 0), { editMessageId: msgId });
    }
    return;
  }

  if (data.startsWith('p:run1:')) {
    const id = data.slice(7);
    await answer('Starting item…');
    await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { itemIds: [id], editMessageId: msgId });
    return;
  }

  if (data === 'p:clr') {
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      {
        text: `🗑 Clear all <b>${items.length}</b> queued items from Inbox?`,
        keyboard: [
          [
            { text: '✅ Yes, Clear All', callback_data: 'p:clr:ok' },
            { text: '✖ Keep', callback_data: 'p:main' },
          ],
        ],
      },
      { editMessageId: msgId },
    );
    await answer();
    return;
  }

  if (data === 'p:clr:ok') {
    const n = await clearTelegramInbox(env, ownerId);
    await answer(`Cleared ${n} item(s)`);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel([], state, allPresets, `🗑 Cleared ${n} item(s)`), {
      editMessageId: msgId,
    });
    return;
  }

  // Sync from web Composer
  if (data === 'p:sync') {
    await syncStateFromWebComposer(env, state, isOwner);
    await answer('Synced from Squash web app');
    const items = await listTelegramInbox(env, ownerId);
    await showOrEditPanel(env, botToken, ownerId, state, buildMainPanel(items, state, allPresets, '🔄 Synced defaults from web app'), {
      editMessageId: msgId,
    });
    return;
  }

  if (data.startsWith('p:sb:')) {
    const page = Number(data.slice(5)) || 0;
    const sbView = await buildSeedboxView(env, page);
    await showOrEditPanel(env, botToken, ownerId, state, sbView, { editMessageId: msgId });
    await answer(sbView.ok ? 'Refreshed' : 'Seedbox offline');
    return;
  }

  if (data.startsWith('p:sbq:') || data.startsWith('p:sbrun:')) {
    const isRunNow = data.startsWith('p:sbrun:');
    const prefix = data.slice(isRunNow ? 8 : 6).toLowerCase();
    const torrents = await listSeedboxTorrents(env, 5000).catch(() => []);
    const found = torrents.find((t) => t.hash.toLowerCase().startsWith(prefix));
    if (!found) {
      await answer('Torrent no longer found on Seedbox', true);
      return;
    }
    const sbUrl = `seedbox://${found.hash}/${encodeURIComponent(found.name.slice(0, 120))}`;
    await ensureTelegramInboxTable(env);
    const id = randomId('tgi');
    await env.DB.prepare(
      `INSERT INTO telegram_inbox
       (id, kind, chat_id, message_id, source_url, source_type, title, size_bytes, is_duplicate, status, created_at)
       VALUES (?, 'url', ?, ?, ?, 'torrent', ?, ?, 0, 'queued', ?)`,
    )
      .bind(id, ownerId, msgId || 0, sbUrl, found.name.slice(0, 160), found.sizeBytes || null, nowIso())
      .run();
    if (isRunNow) {
      await answer(`Starting ${trunc(found.name, 28)}…`);
      await triggerBotBatchStart(env, botToken, ownerId, state, allPresets, { itemIds: [id], editMessageId: msgId });
    } else {
      await answer(`Queued ${trunc(found.name, 28)}`);
      const items = await listTelegramInbox(env, ownerId);
      await showOrEditPanel(
        env,
        botToken,
        ownerId,
        state,
        buildMainPanel(items, state, allPresets, `⚡ Queued from Seedbox: ${trunc(found.name, 28)}`),
        { editMessageId: msgId },
      );
    }
    return;
  }

  // Status / Recent / Clean runs / Cancel / Retry / Live Move Album
  if (data === 'p:stat') {
    await hooks.reconcileActiveJobs(env, { force: true }).catch(() => {});
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    await answer('Refreshed');
    return;
  }

  if (data === 'p:retryfail') {
    const res = await hooks.retryFailedBatch(env, { allowPrivate: isOwner });
    if (res.ok) {
      await answer(`🔁 Retrying ${res.jobIds.length} failed job(s) in 1 batch`);
      await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    } else {
      await answer(res.error || 'No failed jobs to retry', true);
    }
    return;
  }

  if (data === 'p:recent') {
    await showOrEditPanel(env, botToken, ownerId, state, await buildRecentView(env, isOwner), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data === 'p:clean') {
    if (!isOwner) {
      await answer('🔒 Owner only', true);
      return;
    }
    const res = await hooks.purgeCompletedRuns(env);
    await answer(res.deleted > 0 ? `Deleted ${res.deleted} finished run(s)` : 'No finished runs to delete', true);
    return;
  }

  if (data === 'u:list') {
    if (!isOwner) {
      await answer('🔒 Owner only', true);
      return;
    }
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    await answer();
    return;
  }

  if (data === 'u:pw') {
    if (!isOwner) {
      await answer('🔒 Owner only', true);
      return;
    }
    const cur = await getTelegramAuthConfig(env);
    const next = await setTelegramAuthConfig(env, !cur.allowPasswordLogin);
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    await answer(`Password login ${next.allowPasswordLogin ? 'enabled' : 'disabled'}`);
    return;
  }

  if (data.startsWith('u:rev:')) {
    if (!isOwner) {
      await answer('🔒 Owner only', true);
      return;
    }
    const targetId = data.slice(6);
    const res = await removeTelegramAllowedUser(env, targetId);
    await answer(res.removed ? `Revoked ID ${targetId}` : res.error || 'Already removed', !res.ok);
    await showOrEditPanel(env, botToken, ownerId, state, await buildUsersView(env, realOwnerId), { editMessageId: msgId });
    return;
  }

  if (data.startsWith('p:cancel:')) {
    const jid = data.slice(9);
    const msg = await cancelJobFromBot(env, jid, isOwner);
    await answer(msg);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }

  if (data.startsWith('retry:')) {
    const jid = data.slice(6);
    const res = await hooks.retryJobById(env, jid, { allowPrivate: isOwner });
    if (res.ok) {
      await answer(`🔁 Retrying ${trunc(res.title || jid, 30)}`);
      await tgApi(botToken, 'sendMessage', {
        chat_id: ownerId,
        text: `🔁 <b>Retrying:</b> ${escHtml(res.title || jid)} (<code>${escHtml(res.newJobId || '')}</code>)`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '📊 Live Status', callback_data: 'p:stat' }]] },
      });
    } else {
      await answer(res.error || 'Retry failed', true);
    }
    return;
  }

  if (data === 'p:canall') {
    const activeCnt = await countActiveJobs(env, isOwner);
    if (activeCnt === 0) {
      await answer('No active jobs to cancel');
      return;
    }
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      {
        text: `🛑 Cancel all <b>${activeCnt}</b> active running/queued jobs?`,
        keyboard: [
          [
            { text: `✅ Yes, Cancel ${activeCnt}`, callback_data: 'p:canall:ok' },
            { text: '✖ Keep Running', callback_data: 'p:stat' },
          ],
        ],
      },
      { editMessageId: msgId },
    );
    await answer();
    return;
  }

  if (data === 'p:canall:ok') {
    const visAnd = isOwner ? '' : "AND COALESCE(visibility, 'shared') = 'shared'";
    const { results: activeRows } = await env.DB.prepare(
      `SELECT id, gh_run_id, config_json FROM jobs WHERE status NOT IN ('completed','failed','cancelled') ${visAnd} LIMIT 100`,
    ).all<{ id: string; gh_run_id: number | null; config_json: string | null }>();
    const rows = activeRows || [];
    const runIdSet = new Set<number>(
      rows.map((r) => r.gh_run_id).filter((x): x is number => typeof x === 'number' && x > 0),
    );
    // Only sweep orphan GH runs when owner cancels all (never touch owner runs from a shared account)
    if (isOwner) {
      const recent = await listRecentRuns(env, 15).catch(() => []);
      for (const rr of recent) {
        if (
          isRunnerWorkflowName(rr.name) &&
          ['queued', 'in_progress', 'waiting', 'pending', 'requested'].includes(rr.status)
        ) {
          runIdSet.add(rr.id);
        }
      }
    }
    await Promise.all(Array.from(runIdSet).map((rid) => cancelWorkflowRun(env, rid).catch(() => false)));
    const ts = nowIso();
    for (const r of rows) {
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE jobs SET status = 'cancelled', stage_label = 'Cancelled', speed_text = NULL, eta_sec = NULL, error_message = 'Cancelled by user', updated_at = ?, completed_at = ? WHERE id = ?",
        ).bind(ts, ts, r.id),
        env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(r.id),
      ]);
    }
    await logActivity(env, {
      level: 'info',
      category: 'telegram',
      action: 'job.cancel_all',
      message: `Cancelled all ${rows.length} active job${rows.length === 1 ? '' : 's'} via Telegram (${runIdSet.size} GitHub run(s) stopped)`,
      visibility: isOwner ? 'private' : 'shared',
      details: { jobs: rows.length, runs: runIdSet.size },
    });
    await answer(`Cancelled ${rows.length} job(s)`);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }

  if (data.startsWith('p:moveall:')) {
    const page = Number(data.slice(10)) || 0;
    const [albums, activeCnt] = await Promise.all([
      getAlbumsCached(env, state, false, isOwner).catch(() => state.albumCache),
      countActiveJobs(env, isOwner),
    ]);
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
    const p = Math.max(0, Math.min(totalPages - 1, page));
    const slice = albums.slice(p * perPage, (p + 1) * perPage);

    const kb: TgInlineButton[][] = [
      [{ text: '🚫 No Album (root)', callback_data: 'p:maset:none' }],
      ...slice.map((a) => [{ text: `📁 ${trunc(a.name, 36)}`, callback_data: `p:maset:${a.id}` }]),
    ];
    if (totalPages > 1) {
      const nav: TgInlineButton[] = [];
      if (p > 0) nav.push({ text: '◀ Prev', callback_data: `p:moveall:${p - 1}` });
      if (p < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `p:moveall:${p + 1}` });
      if (nav.length) kb.push(nav);
    }
    kb.push([{ text: '⬅ Back to Status', callback_data: 'p:stat' }]);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      { text: `📁 <b>Move all ${activeCnt} active jobs</b> to Bunkr album:`, keyboard: kb },
      { editMessageId: msgId },
    );
    await answer();
    return;
  }

  if (data.startsWith('p:maset:')) {
    const target = data.slice(8);
    if (!isOwner && target !== 'none') {
      const privSet = await getPrivateBunkrAlbumIds(env);
      if (privSet.has(target)) {
        await answer('Album not available', true);
        return;
      }
    }
    const album =
      target === 'none'
        ? { id: null, name: null, url: null }
        : (() => {
            const f = state.albumCache.find((a) => a.id === target);
            return { id: target, name: f?.name || `Album #${target}`, url: f?.url || null };
          })();
    const visAnd = isOwner ? '' : "AND COALESCE(visibility, 'shared') = 'shared'";
    const { results: activeRows } = await env.DB.prepare(
      `SELECT id FROM jobs WHERE status NOT IN ('completed','failed','cancelled') ${visAnd} LIMIT 100`,
    ).all<{ id: string }>();
    let moved = 0;
    for (const r of activeRows || []) {
      const res = await hooks.reassignJobAlbum(env, r.id, album, { allowPrivate: isOwner });
      if (res.ok) moved++;
    }
    await answer(`Moved ${moved} active job(s) → ${album.name || 'No Album'}`);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }

  if (data.startsWith('p:move:')) {
    const parts = data.split(':');
    const jid = parts[2];
    const page = Number(parts[3]) || 0;
    const albums = await getAlbumsCached(env, state, false, isOwner).catch(() => state.albumCache);
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(albums.length / perPage));
    const p = Math.max(0, Math.min(totalPages - 1, page));
    const slice = albums.slice(p * perPage, (p + 1) * perPage);

    const kb: TgInlineButton[][] = [
      [{ text: '🚫 No Album (root)', callback_data: `p:mset:${jid}:none` }],
      ...slice.map((a) => [{ text: `📁 ${trunc(a.name, 36)}`, callback_data: `p:mset:${jid}:${a.id}` }]),
    ];
    if (totalPages > 1) {
      const nav: TgInlineButton[] = [];
      if (p > 0) nav.push({ text: '◀ Prev', callback_data: `p:move:${jid}:${p - 1}` });
      if (p < totalPages - 1) nav.push({ text: 'Next ▶', callback_data: `p:move:${jid}:${p + 1}` });
      if (nav.length) kb.push(nav);
    }
    kb.push([{ text: '⬅ Back to Status', callback_data: 'p:stat' }]);
    await showOrEditPanel(
      env,
      botToken,
      ownerId,
      state,
      { text: `📁 <b>Move active job</b> <code>${escHtml(jid)}</code> to Bunkr album:`, keyboard: kb },
      { editMessageId: msgId },
    );
    await answer();
    return;
  }

  if (data.startsWith('p:mset:')) {
    const parts = data.split(':');
    const jid = parts[2];
    const target = parts[3];
    if (!isOwner && target !== 'none') {
      const privSet = await getPrivateBunkrAlbumIds(env);
      if (privSet.has(target)) {
        await answer('Album not available', true);
        return;
      }
    }
    const album =
      target === 'none'
        ? { id: null, name: null, url: null }
        : (() => {
            const f = state.albumCache.find((a) => a.id === target);
            return { id: target, name: f?.name || `Album #${target}`, url: f?.url || null };
          })();
    const res = await hooks.reassignJobAlbum(env, jid, album, { allowPrivate: isOwner });
    await answer(res.ok ? `Moved to ${album.name || 'No Album'}` : res.error || 'Could not move', !res.ok);
    await showOrEditPanel(env, botToken, ownerId, state, await buildStatusView(env, isOwner), { editMessageId: msgId });
    return;
  }

  await answer();
}

// ---------------------------------------------------------------------------
// Admin / Settings API Helpers
// ---------------------------------------------------------------------------

export function expectedWebhookUrl(env: Env, requestUrl?: string): string {
  const base = (env.APP_BASE_URL || (requestUrl ? new URL(requestUrl).origin : 'https://squashvid.vercel.app'))
    .trim()
    .replace(/\/+$/, '');
  return `${base}/api/telegram/webhook`;
}

export async function getTelegramBotStatus(env: Env, requestUrl?: string): Promise<TelegramBotStatus> {
  await ensureTelegramInboxTable(env);
  const [{ botToken, ownerId, webhookSecret }, allowedUsers, authCfg] = await Promise.all([
    resolveTelegramCreds(env),
    listTelegramAllowedUsers(env),
    getTelegramAuthConfig(env),
  ]);
  const expected = expectedWebhookUrl(env, requestUrl);
  const cntRow = await env.DB.prepare("SELECT COUNT(*) AS n FROM telegram_inbox WHERE status = 'queued'").first<{ n: number }>();
  const inboxCount = Number(cntRow?.n || 0);

  if (!botToken) {
    return {
      configured: false,
      hasWebhookSecret: Boolean(webhookSecret),
      webhookActive: false,
      webhookUrl: '',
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
      inboxCount,
    };
  }

  const cleanOwner = normalizeTelegramUserId(ownerId || '');
  const [me, wh, ownerChat] = await Promise.all([
    tgApi<{ username?: string; first_name?: string }>(botToken, 'getMe'),
    tgApi<{ url?: string; pending_update_count?: number; last_error_message?: string }>(botToken, 'getWebhookInfo'),
    cleanOwner
      ? tgApi<{ username?: string; first_name?: string }>(botToken, 'getChat', { chat_id: cleanOwner }).catch(() => ({
          ok: false as const,
          result: undefined,
        }))
      : Promise.resolve({ ok: false as const, result: undefined }),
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
        ownerUsername: nextU || undefined,
        ownerFirstName: nextF || undefined,
      }).catch(() => {});
    }
  }

  const whUrl = wh.ok ? String(wh.result?.url || '') : '';
  return {
    configured: Boolean(botToken && ownerId),
    hasWebhookSecret: Boolean(webhookSecret),
    webhookActive: Boolean(whUrl && whUrl === expected),
    webhookUrl: whUrl,
    expectedWebhookUrl: expected,
    pendingUpdates: Number(wh.result?.pending_update_count || 0),
    lastError: wh.result?.last_error_message || (!me.ok ? me.description || 'Bot API error' : null),
    botUsername: me.result?.username || null,
    botName: me.result?.first_name || null,
    ownerIdLocked: Boolean(ownerId && /^\d+$/.test(ownerId)),
    ownerId: ownerId || null,
    ownerLabel: authCfg.ownerLabel || null,
    ownerUsername,
    ownerFirstName,
    allowPasswordLogin: authCfg.allowPasswordLogin,
    allowedUsers,
    inboxCount,
  };
}

export async function registerTelegramWebhook(
  env: Env,
  requestUrl?: string,
): Promise<{ ok: boolean; webhookUrl?: string; error?: string }> {
  const { botToken, ownerId, webhookSecret } = await resolveTelegramCreds(env);
  if (!botToken) return { ok: false, error: 'Telegram Bot Token is not configured.' };
  if (!ownerId || !/^\d+$/.test(ownerId)) {
    return { ok: false, error: 'Telegram Chat / Owner ID must be a numeric user ID.' };
  }
  if (!webhookSecret) {
    return { ok: false, error: 'TG_WEBHOOK_SECRET environment variable is missing on the server.' };
  }

  const hookUrl = expectedWebhookUrl(env, requestUrl);
  const setRes = await tgApi(botToken, 'setWebhook', {
    url: hookUrl,
    secret_token: webhookSecret,
    allowed_updates: ['message', 'callback_query'],
    max_connections: 20,
    drop_pending_updates: false,
  });
  if (!setRes.ok) {
    return { ok: false, error: setRes.description || 'setWebhook failed' };
  }

  const commands = getSeedboxConfig(env)
    ? [
        ...BOT_COMMANDS.slice(0, 3),
        { command: 'seedbox', description: 'Browse & compress Seedbox torrents' },
        ...BOT_COMMANDS.slice(3),
      ]
    : BOT_COMMANDS;
  await tgApi(botToken, 'setMyCommands', { commands });
  return { ok: true, webhookUrl: hookUrl };
}

export async function deleteTelegramWebhook(env: Env): Promise<{ ok: boolean; error?: string }> {
  const { botToken } = await resolveTelegramCreds(env);
  if (!botToken) return { ok: false, error: 'Telegram Bot Token is not configured.' };
  const res = await tgApi(botToken, 'deleteWebhook', { drop_pending_updates: false });
  return res.ok ? { ok: true } : { ok: false, error: res.description || 'deleteWebhook failed' };
}

export async function sendTelegramTestPing(env: Env): Promise<{ ok: boolean; error?: string }> {
  const { botToken, ownerId } = await resolveTelegramCreds(env);
  if (!botToken || !ownerId) return { ok: false, error: 'Configure Telegram Bot Token & numeric Chat ID first.' };
  const res = await tgApi(botToken, 'sendMessage', {
    chat_id: ownerId,
    text: '✅ <b>Squash Bot connected!</b>\nForward any large video (up to 2 GB free / 4 GB Premium) or paste links right here.\nTap /menu anytime to pick Bunkr albums, presets & tune settings.',
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: '🎬 Open Inbox Panel', callback_data: 'p:main' }]] },
  });
  return res.ok ? { ok: true } : { ok: false, error: res.description || 'Failed to send test message' };
}

export interface TelegramCopyGroup {
  fromChatId: string;
  messageIds: number[];
  bunkrUrl?: string | null;
  albumUrl?: string | null;
}

export async function copyTelegramMessagesToRecipients(
  env: Env,
  groups: TelegramCopyGroup[],
  recipientIds: string[],
): Promise<{
  ok: boolean;
  deliveredChatIds: string[];
  failedRecipients: Record<string, string>;
  sourceMissing: boolean;
}> {
  const { botToken } = await resolveTelegramCreds(env);
  if (!botToken) {
    return {
      ok: false,
      deliveredChatIds: [],
      failedRecipients: Object.fromEntries(recipientIds.map((r) => [r, 'Bot token not configured'])),
      sourceMissing: false,
    };
  }

  const delivered: string[] = [];
  const failed: Record<string, string> = {};
  let sourceMissing = false;

  const isSourceMissingErr = (desc: string) => {
    const low = desc.toLowerCase();
    return (
      low.includes('message to copy not found') ||
      low.includes('message_id_invalid') ||
      low.includes('message_ids_empty') ||
      low.includes('messages not found')
    );
  };

  for (const rawRec of recipientIds) {
    const recId = String(rawRec || '').trim();
    if (!/^\d{5,16}$/.test(recId)) continue;
    let recFailedReason = '';

    for (const grp of groups) {
      const mids = Array.from(new Set(grp.messageIds.map((m) => Number(m)).filter((m) => Number.isInteger(m) && m > 0))).sort(
        (a, b) => a - b,
      );
      if (!mids.length || !grp.fromChatId) continue;

      if (mids.length > 1) {
        const res = await tgApi<Array<{ message_id: number }>>(botToken, 'copyMessages', {
          chat_id: recId,
          from_chat_id: grp.fromChatId,
          message_ids: mids,
        });
        if (!res.ok) {
          const desc = res.description || 'copyMessages failed';
          if (isSourceMissingErr(desc)) {
            sourceMissing = true;
            recFailedReason = desc;
            break;
          }
          // Non-permanent fallback: copy individual messages sequentially
          let seqOk = true;
          for (const mid of mids) {
            const sr = await tgApi<{ message_id: number }>(botToken, 'copyMessage', {
              chat_id: recId,
              from_chat_id: grp.fromChatId,
              message_id: mid,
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
        const buttons: Array<{ text: string; url: string }> = [];
        if (grp.bunkrUrl && /^https?:\/\//i.test(grp.bunkrUrl)) buttons.push({ text: '🔗 Open on Bunkr', url: grp.bunkrUrl });
        if (grp.albumUrl && /^https?:\/\//i.test(grp.albumUrl)) buttons.push({ text: '📂 Bunkr Album', url: formatBunkrAlbumUrl(grp.albumUrl) });
        const payload: Record<string, unknown> = {
          chat_id: recId,
          from_chat_id: grp.fromChatId,
          message_id: mids[0],
        };
        if (buttons.length > 0) {
          payload.reply_markup = { inline_keyboard: [buttons] };
        }
        const res = await tgApi<{ message_id: number }>(botToken, 'copyMessage', payload);
        if (!res.ok) {
          const desc = res.description || 'copyMessage failed';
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
    sourceMissing,
  };
}

export async function reassignSingleJobAlbum(
  env: Env,
  jobId: string,
  album: { id: string | null; name: string | null; url: string | null },
  opts?: { allowPrivate?: boolean },
): Promise<{ ok: boolean; status?: string; error?: string }> {
  const row = await env.DB.prepare('SELECT id, status, visibility FROM jobs WHERE id = ?')
    .bind(jobId)
    .first<{ id: string; status: string; visibility?: string | null }>();
  if (!row || (opts?.allowPrivate === false && row.visibility === 'private')) {
    return { ok: false, error: 'Job not found' };
  }
  if (['completed', 'failed', 'cancelled'].includes(row.status)) {
    return { ok: false, error: `Job already ${row.status}` };
  }
  await env.DB.prepare('UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, updated_at = ? WHERE id = ?')
    .bind(album.id, album.name, album.url, nowIso(), jobId)
    .run();

  const pRow = await env.DB.prepare("SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = 'job'")
    .bind(jobId)
    .first<{ payload_enc: string }>();
  if (pRow?.payload_enc) {
    try {
      const dec = await decryptPayloadAesGcm<Record<string, unknown>>(pRow.payload_enc, env.PAYLOAD_SECRET);
      dec.album_id = album.id;
      dec.album_name = album.name;
      dec.album_url = album.url;
      const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
      await env.DB.prepare("UPDATE job_payloads SET payload_enc = ? WHERE id = ? AND kind = 'job'")
        .bind(reEnc, jobId)
        .run();
    } catch {
      // Non-fatal: runner refreshes destination right before upload anyway
    }
  }
  return { ok: true, status: row.status };
}
