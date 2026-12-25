import type { DeferredRetryState, EncoderConfig } from '../../shared/types.ts';
import { BASE_ENCODER_CONFIG } from '../../shared/presets.ts';
import { resolveBunkrFileMeta } from './bunkr.ts';
import type { Env } from './env.ts';
import { nowIso, safeJsonParse } from './env.ts';
import { dispatchCompressWorkflow } from './github.ts';
import { saveDispatchedRunInfo } from './jobs.ts';
import { logActivity } from './activity.ts';

export const MAX_DEFERRED_RETRIES = 15; // 6×5m + 6×10m + 3×15m = ~2h 15m zero-runner auto-recovery

const POLL_COOLDOWN_MS = 20_000;
let lastPollCheckMs = 0;

const ELIGIBLE_SOURCE_TYPES = new Set([
  'bunkr',
  'direct',
  'archive',
  'gofile',
  'pixeldrain',
  'mediafire',
  'dropbox',
  'embed',
  'ytdlp',
  'hls',
  'auto',
]);

const PERMANENT_ERROR_RE =
  /\b(404|410|not found|deleted|invalid password|wrong password|encrypted archive|html webpage|ffmpeg|encoder|corrupt|unsupported|quota|bunkr upload failed|telegram|cancelled|invalid url|zero files|no downloadable files)\b/i;

const TRANSIENT_ERROR_RE =
  /(read timed out|connect\s*timeout|connection timed out|timeouterror|timed out|download stalled|download interrupted after|http\s*(408|425|429|500|502|503|504|520|521|522|523|524)\b|incompleteread|chunkedencodingerror|connectionerror|connection broken|connection reset|remote end closed|bunkr metadata api|bunkr cdn sign api|could not resolve bunkr file download page)/i;

export function getRetryIntervalMs(attemptNumber: number): number {
  if (attemptNumber <= 6) return 5 * 60_000; // 5m for first 30m
  if (attemptNumber <= 12) return 10 * 60_000; // 10m for next 60m
  return 15 * 60_000; // 15m for final 45m
}

export function formatWaitMin(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  return `${m}m`;
}

export function extractCdnHost(errorMsg: string): string | null {
  const m = errorMsg.match(/host=['"]([a-z0-9.-]+\.[a-z]{2,})['"]/i);
  return m ? m[1].toLowerCase() : null;
}

export function isTransientSourceFailure(
  sourceType: string | null | undefined,
  errorMsg: string | null | undefined,
  outputSizeBytes?: number | null,
): boolean {
  const st = (sourceType || 'auto').toLowerCase();
  if (!ELIGIBLE_SOURCE_TYPES.has(st)) return false;
  if (typeof outputSizeBytes === 'number' && outputSizeBytes > 0) return false;
  const err = (errorMsg || '').trim();
  if (!err) return false;
  if (PERMANENT_ERROR_RE.test(err)) return false;
  return TRANSIENT_ERROR_RE.test(err);
}

export function buildDeferredStageLabel(state: DeferredRetryState): string {
  const hostNote = state.cdnHost ? ` (${state.cdnHost})` : '';
  const waitMs = Math.max(60_000, Date.parse(state.nextCheckAt) - Date.now());
  return `Source offline${hostNote} · auto-retry ${state.attempt}/${state.maxAttempts} · next in ${formatWaitMin(waitMs)}`;
}

async function probeDirectHttpReachable(
  rawUrl: string,
  referer?: string,
): Promise<{ status: 'ok' | 'transient' | 'not_found'; httpStatus?: number; host?: string }> {
  let host = '';
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return { status: 'not_found' };
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 4500);
  try {
    const hdrs: Record<string, string> = {
      Range: 'bytes=0-0',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
    };
    if (referer) hdrs.Referer = referer;
    const r = await fetch(rawUrl, { method: 'GET', headers: hdrs, redirect: 'follow', signal: ac.signal });
    try {
      await r.body?.cancel();
    } catch {
      /* ignore */
    }
    if (r.status === 404 || r.status === 410) return { status: 'not_found', httpStatus: r.status, host };
    if (r.status === 408 || r.status === 429 || r.status >= 500) {
      return { status: 'transient', httpStatus: r.status, host };
    }
    return { status: 'ok', httpStatus: r.status, host };
  } catch {
    return { status: 'transient', host };
  } finally {
    clearTimeout(timer);
  }
}

interface DeferredRetryRow {
  id: string;
  batch_id: string | null;
  title: string;
  source_url: string;
  source_type: string;
  config_json: string;
  updated_at: string;
  visibility?: string | null;
}

export interface DeferredRetrySummary {
  checked: number;
  stillOffline: number;
  dispatched: number;
  failed: number;
}

export async function checkDeferredRetryJobs(
  env: Env,
  opts: { force?: boolean; source?: 'cron' | 'poll' } = {},
): Promise<DeferredRetrySummary> {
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
     LIMIT 20`,
  ).all<DeferredRetryRow>();

  const rows = results || [];
  if (!rows.length) {
    return { checked: 0, stillOffline: 0, dispatched: 0, failed: 0 };
  }

  let checked = 0;
  let stillOffline = 0;
  let dispatched = 0;
  let failed = 0;

  // Cap live probes per 1-minute tick so cron stays fast and within Vercel execution limits
  const maxProbesThisTick = 6;

  for (const row of rows) {
    if (checked >= maxProbesThisTick) break;
    const cfg: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
    const dr = cfg.deferredRetry;
    if (!dr || !dr.active) continue;

    const dueMs = Date.parse(dr.nextCheckAt || '');
    if (Number.isFinite(dueMs) && nowMs < dueMs) continue;

    checked++;
    const ts = nowIso();
    const st = (row.source_type || 'auto').toLowerCase();
    const isBunkrFile = st === 'bunkr' && !/\/a\/[A-Za-z0-9_-]+/i.test(row.source_url || '');

    let probeOutcome: 'ready' | 'offline' | 'not_found' = 'ready';
    let detectedHost = dr.cdnHost || null;
    let probeErr = dr.lastError || 'Source temporarily unreachable';

    if (isBunkrFile) {
      const bf = await resolveBunkrFileMeta(row.source_url, env).catch(() => null);
      if (bf?.notFound) {
        probeOutcome = 'not_found';
        probeErr = bf.error || 'Bunkr file not found or deleted (HTTP 404)';
      } else if (!bf || !bf.ok || bf.cdnReachable === false) {
        probeOutcome = 'offline';
        if (bf?.cdnHost) detectedHost = bf.cdnHost;
        probeErr = bf?.cdnStatus
          ? `Bunkr CDN ${detectedHost || ''} returned HTTP ${bf.cdnStatus}`.trim()
          : `Bunkr CDN ${detectedHost || ''} timed out`.trim();
      } else {
        probeOutcome = 'ready';
        if (bf.cdnHost) detectedHost = bf.cdnHost;
      }
    } else if (
      (st === 'direct' || st === 'archive') &&
      /^https?:\/\//i.test(row.source_url || '') &&
      (!Array.isArray(cfg.sourceUrls) || cfg.sourceUrls.length <= 1)
    ) {
      const pr = await probeDirectHttpReachable(row.source_url, cfg.referer || undefined);
      if (pr.host) detectedHost = pr.host;
      if (pr.status === 'not_found') {
        probeOutcome = 'not_found';
        probeErr = `Source file not found (HTTP ${pr.httpStatus || 404})`;
      } else if (pr.status === 'transient') {
        probeOutcome = 'offline';
        probeErr = pr.httpStatus
          ? `Source ${detectedHost || ''} returned HTTP ${pr.httpStatus}`.trim()
          : `Source ${detectedHost || ''} timed out`.trim();
      } else {
        probeOutcome = 'ready';
      }
    }

    if (probeOutcome === 'not_found') {
      const cleanCfg: EncoderConfig = { ...cfg };
      delete cleanCfg.deferredRetry;
      await env.DB.prepare(
        `UPDATE jobs
         SET status = 'failed', stage_label = 'Failed', error_message = ?, config_json = ?, updated_at = ?, completed_at = ?
         WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`,
      )
        .bind(probeErr, JSON.stringify(cleanCfg), ts, ts, row.id)
        .run();
      await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(row.id).run();
      failed++;
      continue;
    }

    if (probeOutcome === 'offline') {
      const nextAttempt = dr.attempt + 1;
      if (nextAttempt > dr.maxAttempts) {
        const cleanCfg: EncoderConfig = { ...cfg };
        delete cleanCfg.deferredRetry;
        const finalErr = `Source stayed unreachable after ${dr.maxAttempts} auto-checks (~2h): ${probeErr}`;
        await env.DB.prepare(
          `UPDATE jobs
           SET status = 'failed', stage_label = 'Failed', error_message = ?, config_json = ?, updated_at = ?, completed_at = ?
           WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`,
        )
          .bind(finalErr, JSON.stringify(cleanCfg), ts, ts, row.id)
          .run();
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(row.id).run();
        await logActivity(env, {
          level: 'err',
          category: 'job',
          action: 'job.deferred_retry_exhausted',
          message: `"${row.title.slice(0, 70)}" stayed unreachable after ${dr.maxAttempts} checks`,
          entityId: row.id,
          visibility: row.visibility === 'private' ? 'private' : 'shared',
        }).catch(() => {});
        failed++;
      } else {
        const intervalMs = getRetryIntervalMs(nextAttempt);
        const nextDr: DeferredRetryState = {
          ...dr,
          active: true,
          attempt: nextAttempt,
          nextCheckAt: new Date(nowMs + intervalMs).toISOString(),
          lastError: probeErr.slice(0, 300),
          cdnHost: detectedHost,
        };
        const nextCfg: EncoderConfig = { ...cfg, deferredRetry: nextDr };
        await env.DB.prepare(
          `UPDATE jobs
           SET stage_label = ?, config_json = ?, updated_at = ?
           WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL
             AND INSTR(config_json, '"deferredRetry":{"active":true') > 0`,
        )
          .bind(buildDeferredStageLabel(nextDr), JSON.stringify(nextCfg), ts, row.id)
          .run();
        stillOffline++;
      }
      continue;
    }

    // Source is back online (or ready for scheduled attempt): atomically claim & dispatch GitHub runner!
    const claimedDr: DeferredRetryState = {
      ...dr,
      active: false,
      cdnHost: detectedHost,
    };
    const nextCfg: EncoderConfig = { ...cfg, deferredRetry: claimedDr };
    const claimRes = await env.DB.prepare(
      `UPDATE jobs
       SET stage_label = ?, config_json = ?, updated_at = ?
       WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL
         AND INSTR(config_json, '"deferredRetry":{"active":true') > 0`,
    )
      .bind('Source back online · starting GitHub runner...', JSON.stringify(nextCfg), ts, row.id)
      .run();
    const changes = Number((claimRes.meta as { changes?: number } | undefined)?.changes || 0);
    if (changes !== 1) continue;

    try {
      const disp = await dispatchCompressWorkflow(env, [row.id], 1);
      await saveDispatchedRunInfo(env, [row.id], disp);
      dispatched++;
      await logActivity(env, {
        level: 'ok',
        category: 'job',
        action: 'job.deferred_retry_dispatched',
        message: `"${row.title.slice(0, 70)}" came back online — auto-started runner (check ${dr.attempt}/${dr.maxAttempts})`,
        entityId: row.id,
        visibility: row.visibility === 'private' ? 'private' : 'shared',
        details: { runId: disp.runId, attempt: dr.attempt, cdnHost: detectedHost },
      }).catch(() => {});
    } catch {
      // Roll back cleanly so next 1-minute tick retries dispatch
      const rollbackDr: DeferredRetryState = {
        ...dr,
        active: true,
        nextCheckAt: new Date(nowMs + 2 * 60_000).toISOString(),
      };
      const rbCfg: EncoderConfig = { ...cfg, deferredRetry: rollbackDr };
      await env.DB.prepare(
        `UPDATE jobs SET stage_label = ?, config_json = ?, updated_at = ?
         WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`,
      )
        .bind('Source online · GitHub busy, retrying shortly...', JSON.stringify(rbCfg), nowIso(), row.id)
        .run()
        .catch(() => {});
    }
  }

  return { checked, stillOffline, dispatched, failed };
}

export async function triggerDeferredRetryNow(
  env: Env,
  jobId: string,
  allowPrivate = true,
): Promise<{ ok: boolean; error?: string; runId?: number | null }> {
  const row = await env.DB.prepare(
    `SELECT id, title, status, gh_run_id, config_json, visibility FROM jobs WHERE id = ?`,
  )
    .bind(jobId)
    .first<{ id: string; title: string; status: string; gh_run_id: number | null; config_json: string; visibility?: string | null }>();
  if (!row || (!allowPrivate && row.visibility === 'private')) return { ok: false, error: 'Job not found' };
  const cfg: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
  if (row.status !== 'queued' || row.gh_run_id || !cfg.deferredRetry?.active) {
    return { ok: false, error: 'Job is not waiting for auto-retry' };
  }

  const ts = nowIso();
  const nextDr: DeferredRetryState = { ...cfg.deferredRetry, active: false };
  const nextCfg: EncoderConfig = { ...cfg, deferredRetry: nextDr };
  const claim = await env.DB.prepare(
    `UPDATE jobs
     SET stage_label = 'Retrying now · starting GitHub runner...', config_json = ?, updated_at = ?
     WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL
       AND INSTR(config_json, '"deferredRetry":{"active":true') > 0`,
  )
    .bind(JSON.stringify(nextCfg), ts, jobId)
    .run();
  if (Number((claim.meta as { changes?: number } | undefined)?.changes || 0) !== 1) {
    return { ok: false, error: 'Job was already dispatched' };
  }

  try {
    const disp = await dispatchCompressWorkflow(env, [jobId], 1);
    await saveDispatchedRunInfo(env, [jobId], disp);
    return { ok: true, runId: disp.runId };
  } catch (err) {
    // Restore waiting state if GitHub dispatch failed
    await env.DB.prepare(
      `UPDATE jobs SET stage_label = ?, config_json = ?, updated_at = ? WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`,
    )
      .bind(buildDeferredStageLabel(cfg.deferredRetry), row.config_json, nowIso(), jobId)
      .run()
      .catch(() => {});
    return { ok: false, error: err instanceof Error ? err.message : 'GitHub dispatch failed' };
  }
}
