import type { Env } from './env.ts';
import { nowIso, randomId, safeJsonParse } from './env.ts';
import type { ActivityLogCategory, ActivityLogEntry, ActivityLogLevel, JobVisibility } from '../../shared/types.ts';

export const ACTIVITY_LOG_RETENTION_DAYS = 14;
const ACTIVITY_LOG_MAX_ROWS = 5000;
const PRUNE_INTERVAL_MS = 6 * 60 * 60 * 1000;

let tableReady = false;
let lastPruneMs = 0;

function cutoffIso(): string {
  return new Date(Date.now() - ACTIVITY_LOG_RETENTION_DAYS * 86_400_000).toISOString();
}

export async function ensureActivityLogTable(env: Env): Promise<void> {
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
      )`,
    ),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs(created_at DESC)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_activity_logs_cat_created ON activity_logs(category, created_at DESC)'),
  ]);
  await env.DB.prepare("ALTER TABLE activity_logs ADD COLUMN visibility TEXT NOT NULL DEFAULT 'shared'").run().catch(() => {});
  await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_activity_logs_vis_created ON activity_logs(visibility, created_at DESC)').run().catch(() => {});
  tableReady = true;
}

const SECRET_KEY_RE = /(pass|token|secret|cookie|auth|key|sid)/i;

function sanitizeDetails(details?: Record<string, unknown> | null): string | null {
  if (!details || typeof details !== 'object') return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    if (v === undefined || SECRET_KEY_RE.test(k)) continue;
    if (typeof v === 'string') {
      clean[k] = v.slice(0, 240);
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      clean[k] = v;
    } else if (Array.isArray(v)) {
      clean[k] = v.slice(0, 12).map((x) => (typeof x === 'string' ? x.slice(0, 120) : x));
    }
  }
  const keys = Object.keys(clean);
  if (!keys.length) return null;
  const serialized = JSON.stringify(clean);
  return serialized.length > 1200 ? serialized.slice(0, 1200) : serialized;
}

export async function pruneActivityLogs(env: Env, force = false): Promise<number> {
  const now = Date.now();
  if (!force && now - lastPruneMs < PRUNE_INTERVAL_MS) return 0;
  lastPruneMs = now;
  try {
    await ensureActivityLogTable(env);
    const cutoff = cutoffIso();
    const delOld = await env.DB.prepare('DELETE FROM activity_logs WHERE created_at < ?').bind(cutoff).run();
    const countRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM activity_logs').first<{ n: number }>();
    const total = Number(countRow?.n || 0);
    let trimmed = 0;
    if (total > ACTIVITY_LOG_MAX_ROWS) {
      const overflow = total - ACTIVITY_LOG_MAX_ROWS;
      const delExtra = await env.DB.prepare(
        `DELETE FROM activity_logs WHERE id IN (
          SELECT id FROM activity_logs ORDER BY created_at ASC LIMIT ?
        )`,
      )
        .bind(overflow)
        .run();
      trimmed = Number((delExtra.meta as { changes?: number } | undefined)?.changes || 0);
    }
    return Number((delOld.meta as { changes?: number } | undefined)?.changes || 0) + trimmed;
  } catch {
    return 0;
  }
}

export async function logActivity(
  env: Env,
  entry: {
    level?: ActivityLogLevel;
    category: ActivityLogCategory;
    action: string;
    message: string;
    entityId?: string | null;
    details?: Record<string, unknown> | null;
    visibility?: JobVisibility;
  },
): Promise<void> {
  try {
    await ensureActivityLogTable(env);
    const id = randomId('log');
    const ts = nowIso();
    const level: ActivityLogLevel =
      entry.level === 'ok' || entry.level === 'warn' || entry.level === 'err' ? entry.level : 'info';
    const category: ActivityLogCategory = entry.category || 'system';
    const action = String(entry.action || 'event').trim().slice(0, 64);
    const message = String(entry.message || '').replace(/\s+/g, ' ').trim().slice(0, 420);
    const entityId = entry.entityId ? String(entry.entityId).trim().slice(0, 96) : null;
    const detailsJson = sanitizeDetails(entry.details);
    const visibility: JobVisibility = entry.visibility === 'private' ? 'private' : 'shared';

    await env.DB.prepare(
      `INSERT INTO activity_logs (id, created_at, level, category, action, message, entity_id, details_json, visibility)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, ts, level, category, action, message, entityId, detailsJson, visibility)
      .run();

    if (Date.now() - lastPruneMs >= PRUNE_INTERVAL_MS) {
      await pruneActivityLogs(env, false);
    }
  } catch {
    // Logging must never break primary workflows
  }
}

export async function listActivityLogs(
  env: Env,
  opts: {
    category?: string;
    level?: string;
    q?: string;
    limit?: number;
    allowPrivate?: boolean;
  } = {},
): Promise<{ logs: ActivityLogEntry[]; retentionDays: number; totalCount: number }> {
  await ensureActivityLogTable(env);
  await pruneActivityLogs(env, false);

  const clauses: string[] = ['created_at >= ?'];
  const binds: unknown[] = [cutoffIso()];
  if (!opts.allowPrivate) {
    clauses.push("COALESCE(visibility, 'shared') = 'shared'");
  }

  const cat = String(opts.category || '').trim().toLowerCase();
  if (cat && cat !== 'all') {
    clauses.push('category = ?');
    binds.push(cat);
  }
  const lvl = String(opts.level || '').trim().toLowerCase();
  if (lvl === 'issues') {
    clauses.push("level IN ('warn', 'err')");
  } else if (lvl && lvl !== 'all') {
    clauses.push('level = ?');
    binds.push(lvl);
  }
  const q = String(opts.q || '').trim();
  if (q) {
    const like = `%${q.slice(0, 80)}%`;
    clauses.push('(message LIKE ? OR action LIKE ? OR COALESCE(entity_id, \'\') LIKE ? OR COALESCE(details_json, \'\') LIKE ?)');
    binds.push(like, like, like, like);
  }

  const limit = Math.max(10, Math.min(300, Math.round(Number(opts.limit || 120))));
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const [rowsRes, countRow] = await Promise.all([
    env.DB.prepare(
      `SELECT id, created_at, level, category, action, message, entity_id, details_json, visibility
       FROM activity_logs ${whereSql}
       ORDER BY created_at DESC LIMIT ?`,
    )
      .bind(...binds, limit)
      .all<Record<string, unknown>>(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM activity_logs ${whereSql}`)
      .bind(...binds)
      .first<{ n: number }>(),
  ]);

  const logs: ActivityLogEntry[] = (rowsRes.results || []).map((r) => ({
    id: String(r.id),
    created_at: String(r.created_at),
    level: (r.level as ActivityLogLevel) || 'info',
    category: (r.category as ActivityLogCategory) || 'system',
    action: String(r.action || 'event'),
    message: String(r.message || ''),
    entity_id: r.entity_id ? String(r.entity_id) : null,
    details: r.details_json ? safeJsonParse<Record<string, unknown> | null>(String(r.details_json), null) : null,
    visibility: r.visibility === 'private' ? 'private' : 'shared',
  }));

  return {
    logs,
    retentionDays: ACTIVITY_LOG_RETENTION_DAYS,
    totalCount: Number(countRow?.n || logs.length),
  };
}

export async function clearActivityLogs(env: Env, allowPrivate = true): Promise<number> {
  await ensureActivityLogTable(env);
  const res = allowPrivate
    ? await env.DB.prepare('DELETE FROM activity_logs').run()
    : await env.DB.prepare("DELETE FROM activity_logs WHERE COALESCE(visibility, 'shared') = 'shared'").run();
  return Number((res.meta as { changes?: number } | undefined)?.changes || 0);
}
