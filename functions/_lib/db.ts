import type { Env } from './env.ts';
import type {
  AppSettings,
  ComposerSavedState,
  DashboardStats,
  JobFileRecord,
  JobPreviewItem,
  JobRecord,
  JobScopeFilter,
  JobVisibility,
  OwnerWorkspaceSettings,
  UserRole,
} from '../../shared/types.ts';
import { BASE_ENCODER_CONFIG, DEFAULT_APP_SETTINGS, DEFAULT_COMPOSER_STATE } from '../../shared/presets.ts';
import { safeJsonParse } from './env.ts';

export const DEFAULT_OWNER_SETTINGS: OwnerWorkspaceSettings = {
  defaultPresetId: 'asmr-av1-essential',
  defaultAlbumId: '',
  defaultAlbumName: '',
  defaultDispatchVisibility: 'private',
};

let visibilitySchemaReady = false;

export async function ensureVisibilitySchema(env: Env): Promise<void> {
  if (visibilitySchemaReady) return;
  const statements = [
    "ALTER TABLE jobs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared'",
    'CREATE INDEX IF NOT EXISTS idx_jobs_visibility_created ON jobs(visibility, created_at DESC)',
    "ALTER TABLE activity_logs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared'",
    'CREATE INDEX IF NOT EXISTS idx_activity_logs_vis_created ON activity_logs(visibility, created_at DESC)',
  ];
  for (const sql of statements) {
    await env.DB.prepare(sql).run().catch(() => {});
  }
  visibilitySchemaReady = true;
}

export async function getSessionVersion(env: Env): Promise<number> {
  const row = await env.DB.prepare('SELECT session_version FROM auth_meta WHERE id = 1').first<{ session_version: number }>();
  return row?.session_version ?? 1;
}

export async function bumpSessionVersion(env: Env): Promise<number> {
  await env.DB.prepare(
    "UPDATE auth_meta SET session_version = session_version + 1, updated_at = datetime('now') WHERE id = 1",
  ).run();
  return getSessionVersion(env);
}

export async function getRoleSessionVersions(env: Env): Promise<{ owner: number; shared: number }> {
  const [sharedRow, ownerRow] = await Promise.all([
    env.DB.prepare('SELECT session_version FROM auth_meta WHERE id = 1').first<{ session_version: number }>(),
    env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_session_version'").first<{ value_json: string }>(),
  ]);
  const ownerNum = ownerRow ? Number(safeJsonParse<number>(ownerRow.value_json, 1)) : 1;
  return {
    shared: sharedRow?.session_version ?? 1,
    owner: Number.isInteger(ownerNum) && ownerNum >= 1 ? ownerNum : 1,
  };
}

export async function getRoleSessionVersion(env: Env, role: UserRole): Promise<number> {
  if (role === 'shared') return getSessionVersion(env);
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_session_version'").first<{ value_json: string }>();
  const num = row ? Number(safeJsonParse<number>(row.value_json, 1)) : 1;
  return Number.isInteger(num) && num >= 1 ? num : 1;
}

export async function bumpRoleSessionVersion(env: Env, role: UserRole): Promise<number> {
  if (role === 'shared') return bumpSessionVersion(env);
  const cur = await getRoleSessionVersion(env, 'owner');
  const next = cur + 1;
  await saveSettingKey(env, 'owner_session_version', next);
  return next;
}

export async function getOwnerPasswordHash(env: Env): Promise<string> {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_password_hash'")
    .first<{ value_json: string }>()
    .catch(() => null);
  const stored = row ? String(safeJsonParse<string>(row.value_json, '') || '').trim() : '';
  if (stored.startsWith('pbkdf2_sha256:')) return stored;
  return (env.OWNER_PASSWORD_HASH || '').trim();
}

export async function getOwnerSettings(env: Env): Promise<OwnerWorkspaceSettings> {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'owner_settings'").first<{ value_json: string }>();
  if (!row) return { ...DEFAULT_OWNER_SETTINGS };
  const parsed = safeJsonParse<Partial<OwnerWorkspaceSettings>>(row.value_json, {});
  return {
    ...DEFAULT_OWNER_SETTINGS,
    ...parsed,
    defaultDispatchVisibility: parsed.defaultDispatchVisibility === 'shared' ? 'shared' : 'private',
  };
}

export async function getPrivateBunkrAlbumIds(env: Env): Promise<Set<string>> {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'private_bunkr_albums'")
    .first<{ value_json: string }>()
    .catch(() => null);
  if (!row) return new Set();
  const arr = safeJsonParse<unknown[]>(row.value_json, []);
  const out = new Set<string>();
  if (Array.isArray(arr)) {
    for (const item of arr) {
      const clean = String(item || '').trim();
      if (clean) out.add(clean);
    }
  }
  return out;
}

export async function setPrivateBunkrAlbumIds(env: Env, ids: Iterable<string>): Promise<string[]> {
  const clean = Array.from(new Set(Array.from(ids, (x) => String(x || '').trim()).filter(Boolean)));
  await saveSettingKey(env, 'private_bunkr_albums', clean);
  return clean;
}

export async function addPrivateBunkrAlbumId(env: Env, albumId: string): Promise<string[]> {
  const cleanId = String(albumId || '').trim();
  const cur = await getPrivateBunkrAlbumIds(env);
  if (cleanId) cur.add(cleanId);
  return setPrivateBunkrAlbumIds(env, cur);
}

export async function setBunkrAlbumPrivacy(env: Env, albumId: string, isPrivate: boolean): Promise<string[]> {
  const cleanId = String(albumId || '').trim();
  const cur = await getPrivateBunkrAlbumIds(env);
  if (cleanId) {
    if (isPrivate) cur.add(cleanId);
    else cur.delete(cleanId);
  }
  return setPrivateBunkrAlbumIds(env, cur);
}

export async function getAppSettings(env: Env): Promise<AppSettings> {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'app_settings'").first<{ value_json: string }>();
  if (!row) return { ...DEFAULT_APP_SETTINGS };
  return { ...DEFAULT_APP_SETTINGS, ...safeJsonParse<Partial<AppSettings>>(row.value_json, {}) };
}

export function composerStateKeyForRole(role: UserRole): string {
  return role === 'owner' ? 'composer_state_owner' : 'composer_state';
}

export async function getComposerState(env: Env, role: UserRole = 'shared'): Promise<ComposerSavedState> {
  const primaryKey = composerStateKeyForRole(role);
  let row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
    .bind(primaryKey)
    .first<{ value_json: string }>();
  // First boot for Owner: inherit current shared Composer defaults as a clean starting point
  if (!row && role === 'owner') {
    row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'composer_state'").first<{ value_json: string }>();
  }
  if (!row) return { ...DEFAULT_COMPOSER_STATE, config: { ...DEFAULT_COMPOSER_STATE.config } };
  const parsed = safeJsonParse<Partial<ComposerSavedState>>(row.value_json, {});
  return {
    ...DEFAULT_COMPOSER_STATE,
    ...parsed,
    config: { ...BASE_ENCODER_CONFIG, ...(parsed.config || {}) },
  };
}

export async function saveSettingKey(env: Env, key: string, value: unknown): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  )
    .bind(key, JSON.stringify(value))
    .run();
}

export function hydrateJobRow(
  row: Record<string, unknown>,
  files: JobFileRecord[],
  hasPreview = false,
  previewItems?: JobPreviewItem[],
  previewMeta?: { thumbUrl?: string | null; fullUrl?: string | null; frames?: number | null } | null,
): JobRecord {
  const visibility: JobVisibility = row.visibility === 'private' ? 'private' : 'shared';
  return {
    id: String(row.id),
    batch_id: (row.batch_id as string | null) ?? null,
    visibility,
    title: String(row.title || 'Video'),
    source_url: String(row.source_url || ''),
    source_type: String(row.source_type || 'direct') as JobRecord['source_type'],
    status: String(row.status || 'queued') as JobRecord['status'],
    stage_label: String(row.stage_label || 'Queued'),
    progress_pct: Number(row.progress_pct || 0),
    speed_text: (row.speed_text as string | null) ?? null,
    eta_sec: row.eta_sec !== null && row.eta_sec !== undefined ? Number(row.eta_sec) : null,
    current_file_index: Number(row.current_file_index || 0),
    total_files_count: Number(row.total_files_count || 1),
    preset_id: String(row.preset_id || 'asmr-av1-essential'),
    preset_name: String(row.preset_name || 'AV1 Essential'),
    config: { ...BASE_ENCODER_CONFIG, ...safeJsonParse(row.config_json as string, {}) },
    album_id: (row.album_id as string | null) ?? null,
    album_name: (row.album_name as string | null) ?? null,
    album_url: (row.album_url as string | null) ?? null,
    selected_files: (row.selected_files as string | null) ?? null,
    inspection_id: (row.inspection_id as string | null) ?? null,
    disk_cleaned: Boolean(row.disk_cleaned),
    runner_cores: row.runner_cores !== null && row.runner_cores !== undefined ? Number(row.runner_cores) : null,
    input_size_bytes: row.input_size_bytes !== null && row.input_size_bytes !== undefined ? Number(row.input_size_bytes) : null,
    output_size_bytes: row.output_size_bytes !== null && row.output_size_bytes !== undefined ? Number(row.output_size_bytes) : null,
    duration_sec: row.duration_sec !== null && row.duration_sec !== undefined ? Number(row.duration_sec) : null,
    input_info: safeJsonParse(row.input_info_json as string, null),
    output_info: safeJsonParse(row.output_info_json as string, null),
    probe_est: safeJsonParse(row.probe_est_json as string, null),
    destination:
      row.destination === 'github_release' || row.destination === 'telegram' || row.destination === 'both'
        ? row.destination
        : 'bunkr',
    release_tag: (row.release_tag as string | null) ?? null,
    gh_run_id: row.gh_run_id !== null && row.gh_run_id !== undefined ? Number(row.gh_run_id) : null,
    gh_run_url: (row.gh_run_url as string | null) ?? null,
    gh_duration_sec: row.gh_duration_sec !== null && row.gh_duration_sec !== undefined ? Number(row.gh_duration_sec) : null,
    log_purged: Boolean(row.log_purged),
    error_message: (row.error_message as string | null) ?? null,
    warnings: safeJsonParse<string[]>(row.warnings_json as string, []),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    completed_at: (row.completed_at as string | null) ?? null,
    has_preview: hasPreview || Boolean(previewItems && previewItems.length > 0),
    ...(previewMeta?.thumbUrl ? { preview_thumb_url: previewMeta.thumbUrl } : {}),
    ...(previewMeta?.fullUrl ? { preview_full_url: previewMeta.fullUrl } : {}),
    ...(previewMeta?.frames ? { preview_frames: previewMeta.frames } : {}),
    ...(previewItems && previewItems.length > 0 ? { preview_items: previewItems } : {}),
    files,
  };
}

export async function getDashboardStats(
  env: Env,
  budget = 2000,
  scope: JobScopeFilter = 'all',
): Promise<DashboardStats> {
  await ensureVisibilitySchema(env);
  const monthPrefix = new Date().toISOString().slice(0, 7); // YYYY-MM
  const visClause =
    scope === 'private'
      ? "WHERE visibility = 'private'"
      : scope === 'shared'
        ? "WHERE COALESCE(visibility, 'shared') = 'shared'"
        : '';
  const minVisAnd =
    scope === 'private'
      ? "AND visibility = 'private'"
      : scope === 'shared'
        ? "AND COALESCE(visibility, 'shared') = 'shared'"
        : '';

  const agg = await env.DB.prepare(
    `SELECT
      COUNT(*) AS total_jobs,
      SUM(CASE WHEN status NOT IN ('completed','failed','cancelled') THEN 1 ELSE 0 END) AS active_jobs,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_jobs,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed_jobs,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(input_size_bytes, 0) ELSE 0 END) AS total_in,
      SUM(CASE WHEN status = 'completed' THEN COALESCE(output_size_bytes, 0) ELSE 0 END) AS total_out
     FROM jobs ${visClause}`,
  ).first<{
    total_jobs: number;
    active_jobs: number;
    completed_jobs: number;
    failed_jobs: number;
    total_in: number;
    total_out: number;
  }>();

  // GitHub bills per job rounded UP to the next full minute
  const minAgg = await env.DB.prepare(
    `SELECT COALESCE(SUM(CAST((COALESCE(gh_duration_sec, 0) + 59) / 60 AS INTEGER)), 0) AS mins
     FROM jobs
     WHERE created_at LIKE ? ${minVisAnd} AND gh_duration_sec IS NOT NULL AND gh_duration_sec > 0`,
  )
    .bind(`${monthPrefix}%`)
    .first<{ mins: number }>();

  const totalIn = Number(agg?.total_in || 0);
  const totalOut = Number(agg?.total_out || 0);
  const saved = Math.max(0, totalIn - totalOut);
  const savedPct = totalIn > 0 ? Math.round((saved / totalIn) * 1000) / 10 : 0;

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
    monthMinuteBudget: budget,
  };
}

export async function sendCompletionNotifications(
  settings: AppSettings,
  summary: {
    jobId: string;
    title: string;
    status: string;
    inputBytes?: number | null;
    outputBytes?: number | null;
    firstUrl?: string | null;
    albumUrl?: string | null;
    albumName?: string | null;
    error?: string | null;
    fileCount?: number;
    durationWallSec?: number | null;
    destination?: string | null;
    telegramDelivered?: boolean;
    targetChatId?: string | null;
    targetChatIds?: string[] | null;
    torrentUploadedBytes?: number | null;
    torrentRatio?: number | null;
    torrentRoute?: string | null;
  },
  fallbackCreds?: { botToken?: string; chatId?: string },
): Promise<void> {
  const fmtSize = (b?: number | null) => {
    if (!b || b <= 0) return '?';
    if (b >= 1_000_000_000) return `${(b / 1_000_000_000).toFixed(2)} GB`;
    return `${(b / 1_000_000).toFixed(1)} MB`;
  };
  const fmtWall = (sec?: number | null) => {
    if (!sec || sec <= 0) return '';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    if (m >= 60) return ` · ${Math.floor(m / 60)}h ${m % 60}m`;
    if (m > 0) return ` · ${m}m ${s}s`;
    return ` · ${s}s`;
  };
  const escHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const isOk = summary.status === 'completed';
  const pct =
    summary.inputBytes && summary.outputBytes && summary.inputBytes > 0
      ? ` (-${(((summary.inputBytes - summary.outputBytes) / summary.inputBytes) * 100).toFixed(1)}%)`
      : '';
  const seedLineMd =
    typeof summary.torrentUploadedBytes === 'number'
      ? `\n🌱 Seeded: ${summary.torrentUploadedBytes > 0 ? `${fmtSize(summary.torrentUploadedBytes)} (${(summary.torrentRatio || 0).toFixed(2)}×)` : '0 B'}${summary.torrentRoute ? ` · ${summary.torrentRoute}` : ''}`
      : '';
  const line = isOk
    ? `✅ **Compressed:** ${summary.title}\n${fmtSize(summary.inputBytes)} → ${fmtSize(summary.outputBytes)}${pct} · ${summary.fileCount || 1} file(s)${fmtWall(summary.durationWallSec)}${seedLineMd}\n${summary.albumUrl || summary.firstUrl || ''}`
    : `❌ **Failed:** ${summary.title}\n${summary.error || 'Unknown error'}`;

  const tasks: Promise<unknown>[] = [];
  if (settings.discordWebhookUrl?.startsWith('https://')) {
    tasks.push(
      fetch(settings.discordWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: line.slice(0, 1900) }),
      }).catch(() => {}),
    );
  }

  const botToken = (settings.telegramBotToken || fallbackCreds?.botToken || '').trim();
  const explicitTargets = Array.isArray(summary.targetChatIds)
    ? Array.from(new Set(summary.targetChatIds.map((c) => String(c || '').trim()).filter((c) => /^\d{5,16}$/.test(c))))
    : [];
  const defaultChat = (summary.targetChatId || settings.telegramChatId || fallbackCreds?.chatId || '').trim();
  const chatTargets = explicitTargets.length > 0 ? explicitTargets : defaultChat ? [defaultChat] : [];
  // Skip redundant plain-text success ping when the runner already delivered the compressed video to Telegram
  const skipTg = isOk && Boolean(summary.telegramDelivered);
  if (botToken && chatTargets.length > 0 && !skipTg) {
    const fileUrl = summary.firstUrl && /^https?:\/\//i.test(summary.firstUrl) ? summary.firstUrl : null;
    const albumUrl = summary.albumUrl && /^https?:\/\//i.test(summary.albumUrl) ? summary.albumUrl : null;
    const seedLineHtml =
      typeof summary.torrentUploadedBytes === 'number'
        ? `🌱 Seeded: <code>${summary.torrentUploadedBytes > 0 ? `${fmtSize(summary.torrentUploadedBytes)} (${(summary.torrentRatio || 0).toFixed(2)}×)` : '0 B'}</code>${summary.torrentRoute ? ` · ${escHtml(summary.torrentRoute)}` : ''}`
        : '';
    const html = isOk
      ? [
          `✅ <b>Compressed:</b> ${escHtml(summary.title)}`,
          `📦 <code>${fmtSize(summary.inputBytes)} → ${fmtSize(summary.outputBytes)}${pct}</code> · ${summary.fileCount || 1} file(s)${fmtWall(summary.durationWallSec)}`,
          seedLineHtml,
          summary.albumName ? `📁 Album: <b>${escHtml(summary.albumName)}</b>` : '',
          fileUrl ? `🔗 ${escHtml(fileUrl)}` : '',
          albumUrl && albumUrl !== fileUrl ? `📂 ${escHtml(albumUrl)}` : '',
        ]
          .filter(Boolean)
          .join('\n')
      : [
          `❌ <b>Failed:</b> ${escHtml(summary.title)}`,
          `<code>${escHtml((summary.error || 'Unknown error').slice(0, 450))}</code>`,
        ].join('\n');

    const buttons: Array<Array<{ text: string; url?: string; callback_data?: string }>> = [];
    if (isOk) {
      const row: Array<{ text: string; url?: string }> = [];
      if (fileUrl) row.push({ text: '🔗 Direct Link', url: fileUrl });
      if (albumUrl) row.push({ text: '📂 Open Album', url: albumUrl });
      if (row.length) buttons.push(row);
    } else if (/^[A-Za-z0-9_-]{4,48}$/.test(summary.jobId)) {
      buttons.push([
        { text: '🔁 Retry Job', callback_data: `retry:${summary.jobId}` },
        { text: '📊 Status', callback_data: 'p:stat' },
      ]);
    }

    for (const cid of chatTargets) {
      tasks.push(
        fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cid,
            text: html.slice(0, 4000),
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            ...(buttons.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
          }),
        }).catch(() => {}),
      );
    }
  }
  if (tasks.length) await Promise.allSettled(tasks);
}
