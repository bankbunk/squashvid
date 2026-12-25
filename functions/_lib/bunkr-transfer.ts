import type { BunkrFallbackAsset, BunkrTransferState, EncoderConfig } from '../../shared/types.ts';
import { BASE_ENCODER_CONFIG } from '../../shared/presets.ts';
import { logActivity } from './activity.ts';
import { bunkrCheck } from './bunkr.ts';
import { encryptPayloadAesGcm } from './crypto.ts';
import { getAppSettings } from './db.ts';
import type { Env } from './env.ts';
import { nowIso, randomId, safeJsonParse } from './env.ts';
import { deleteReleaseByTag, dispatchCompressWorkflow, getWorkflowRun } from './github.ts';

export const MAX_BUNKR_TRANSFER_ATTEMPTS = 48; // ~15h+ zero-runner auto-checks

const POLL_COOLDOWN_MS = 25_000;
let lastTransferPollMs = 0;

export function parseBunkrTransferParentId(id: string): string | null {
  const m = String(id || '').match(/^btr_([A-Za-z0-9_-]+)__[A-Za-z0-9_-]+$/);
  return m ? m[1] : null;
}

export function getTransferCheckIntervalMs(attempt: number): number {
  if (attempt <= 10) return 3 * 60_000; // 3m for first 30m
  if (attempt <= 24) return 10 * 60_000; // 10m for next ~2.3h
  return 30 * 60_000; // 30m for remaining checks (~12h)
}

export function normalizeFallbackReleasePayload(raw: unknown): {
  repo: string;
  releaseTag: string;
  releaseId: number | null;
  assets: BunkrFallbackAsset[];
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const repo = String(o.repo || '').trim();
  const releaseTag = String(o.release_tag || o.releaseTag || '').trim();
  const ridNum = Number(o.release_id ?? o.releaseId ?? 0);
  const releaseId = Number.isFinite(ridNum) && ridNum > 0 ? ridNum : null;
  const rawAssets = Array.isArray(o.assets) ? o.assets : [];
  const assets: BunkrFallbackAsset[] = [];
  for (const item of rawAssets) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    const assetId = Number(a.assetId ?? a.asset_id ?? 0);
    if (!Number.isFinite(assetId) || assetId <= 0) continue;
    const displayName = String(a.displayName ?? a.display_name ?? a.assetName ?? 'video.mp4').trim();
    const assetName = String(a.assetName ?? a.asset_name ?? displayName).trim();
    assets.push({
      assetId,
      assetName,
      displayName,
      originalName: a.originalName ? String(a.originalName) : null,
      size: Math.max(0, Number(a.size || 0)),
      partIndex: Math.max(1, Number(a.partIndex ?? a.part_index ?? 1)),
      partTotal: Math.max(1, Number(a.partTotal ?? a.part_total ?? 1)),
      inputSizeBytes: typeof a.inputSizeBytes === 'number' ? a.inputSizeBytes : null,
      durationSec: typeof a.durationSec === 'number' ? a.durationSec : null,
      skippedReencode: Number(a.skippedReencode ?? a.skipped_reencode ?? 0),
      fallbackUrl: a.fallbackUrl ? String(a.fallbackUrl) : null,
      transferred: Boolean(a.transferred),
    });
  }
  if (!repo || !releaseTag || assets.length === 0) return null;
  return { repo, releaseTag, releaseId, assets };
}

export function createInitialBunkrTransferState(
  info: { repo: string; releaseTag: string; releaseId: number | null; assets: BunkrFallbackAsset[] },
  nowMs = Date.now(),
): BunkrTransferState {
  const ts = new Date(nowMs).toISOString();
  const nextAt = new Date(nowMs + 2 * 60_000).toISOString();
  return {
    status: 'waiting',
    repo: info.repo,
    releaseTag: info.releaseTag,
    releaseId: info.releaseId,
    assets: info.assets,
    transferId: null,
    attempts: 0,
    maxAttempts: MAX_BUNKR_TRANSFER_ATTEMPTS,
    nextCheckAt: nextAt,
    stageLabel: 'Saved to private GitHub Release · waiting for Bunkr',
    progressPct: 0,
    speedText: null,
    etaSec: null,
    ghRunId: null,
    ghRunUrl: null,
    error: null,
    startedAt: ts,
    updatedAt: ts,
    completedAt: null,
  };
}

interface TransferJobRow {
  id: string;
  title: string;
  album_id: string | null;
  album_name: string | null;
  album_url: string | null;
  release_tag: string | null;
  config_json: string;
  updated_at: string;
  visibility?: string | null;
}

async function dispatchBunkrTransferForJob(
  env: Env,
  row: TransferJobRow,
  cfg: EncoderConfig,
  bt: BunkrTransferState,
  opts: { manual?: boolean; bunkrChunkMb?: number } = {},
): Promise<{ ok: boolean; transferId?: string; error?: string }> {
  const pendingAssets = (bt.assets || []).filter((a) => !a.transferred && a.assetId > 0);
  const ts = nowIso();
  if (pendingAssets.length === 0) {
    if (bt.releaseTag) {
      await deleteReleaseByTag(env, bt.releaseTag, bt.repo).catch(() => {});
    }
    const doneCfg: EncoderConfig = {
      ...cfg,
      bunkrTransfer: {
        ...bt,
        status: 'completed',
        stageLabel: 'Transferred to Bunkr',
        progressPct: 100,
        nextCheckAt: null,
        error: null,
        updatedAt: ts,
        completedAt: ts,
      },
    };
    const hasTg = Array.isArray(cfg.telegramSentRecipients) && cfg.telegramSentRecipients.length > 0;
    await env.DB.prepare(
      `UPDATE jobs SET destination = ?, release_tag = NULL, config_json = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(hasTg ? 'both' : 'bunkr', JSON.stringify(doneCfg), ts, row.id)
      .run();
    return { ok: true };
  }

  const transferId = `btr_${row.id}__${randomId('').slice(0, 8)}`;
  const chunkMb = opts.bunkrChunkMb || (await getAppSettings(env)).bunkrChunkMb || 50;

  const nextBt: BunkrTransferState = {
    ...bt,
    status: 'queued',
    transferId,
    nextCheckAt: null,
    stageLabel: opts.manual ? 'Starting Bunkr transfer...' : 'Bunkr online — starting transfer...',
    progressPct: 0,
    speedText: null,
    etaSec: null,
    ghRunId: null,
    ghRunUrl: null,
    error: null,
    updatedAt: ts,
  };
  const nextCfg: EncoderConfig = { ...cfg, bunkrTransfer: nextBt };

  // Atomic claim so concurrent cron ticks / double-clicks never dispatch two transfer runners
  const claim = await env.DB.prepare(
    `UPDATE jobs
     SET config_json = ?, updated_at = ?
     WHERE id = ?
       AND status = 'completed'
       AND release_tag IS NOT NULL
       AND INSTR(config_json, '"bunkrTransfer"') > 0
       AND (INSTR(config_json, '"status":"waiting"') > 0 OR INSTR(config_json, '"status":"failed"') > 0)`,
  )
    .bind(JSON.stringify(nextCfg), ts, row.id)
    .run();

  if (Number(claim.meta?.changes || 0) === 0) {
    return { ok: false, error: 'Transfer already queued or running' };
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
    custom_name: cfg.customName || '',
    bunkr_chunk_mb: chunkMb,
  };
  const encPayload = await encryptPayloadAesGcm(transferPayload, env.PAYLOAD_SECRET);

  await env.DB.prepare(
    `INSERT OR REPLACE INTO job_payloads (id, kind, payload_enc, fetch_count, created_at)
     VALUES (?, 'job', ?, 0, ?)`,
  )
    .bind(transferId, encPayload, ts)
    .run();

  try {
    const dispatched = await dispatchCompressWorkflow(env, [transferId], 1);
    if (dispatched.runId || dispatched.htmlUrl) {
      nextBt.ghRunId = dispatched.runId;
      nextBt.ghRunUrl = dispatched.htmlUrl;
      await env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify({ ...cfg, bunkrTransfer: nextBt }), nowIso(), row.id)
        .run()
        .catch(() => {});
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'GitHub Actions dispatch failed';
    const rollbackBt: BunkrTransferState = {
      ...bt,
      status: 'waiting',
      transferId: null,
      nextCheckAt: new Date(Date.now() + 2 * 60_000).toISOString(),
      stageLabel: 'Transfer dispatch failed — retrying soon',
      error: errMsg.slice(0, 300),
      updatedAt: nowIso(),
    };
    await env.DB.batch([
      env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?').bind(
        JSON.stringify({ ...cfg, bunkrTransfer: rollbackBt }),
        nowIso(),
        row.id,
      ),
      env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(transferId),
    ]);
    return { ok: false, error: errMsg };
  }

  await logActivity(env, {
    level: 'info',
    category: 'job',
    action: 'bunkr.transfer_started',
    message: `Started private Release → Bunkr transfer for "${row.title.slice(0, 75)}" (${pendingAssets.length} file${pendingAssets.length === 1 ? '' : 's'})`,
    entityId: row.id,
    visibility: row.visibility === 'private' ? 'private' : 'shared',
  }).catch(() => {});

  return { ok: true, transferId };
}

export async function reconcileStaleBunkrTransfers(env: Env, nowMs = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare(
    `SELECT id, title, config_json
     FROM jobs
     WHERE status = 'completed'
       AND release_tag IS NOT NULL
       AND INSTR(config_json, '"bunkrTransfer"') > 0
       AND (INSTR(config_json, '"status":"queued"') > 0 OR INSTR(config_json, '"status":"running"') > 0)
     ORDER BY updated_at ASC
     LIMIT 20`,
  ).all<{ id: string; title: string; config_json: string }>();

  if (!results?.length) return 0;
  let resetCount = 0;

  for (const row of results) {
    const cfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
    const bt = cfg.bunkrTransfer;
    if (!bt || (bt.status !== 'queued' && bt.status !== 'running')) continue;
    const updMs = Date.parse(bt.updatedAt || bt.startedAt || '');
    const ageMs = Number.isFinite(updMs) ? nowMs - updMs : 0;
    if (ageMs < 90_000) continue;

    let isDead = false;
    let reason = 'Transfer runner stopped unexpectedly — re-queued';
    if (bt.ghRunId) {
      const run = await getWorkflowRun(env, bt.ghRunId).catch(() => null);
      if (run && run.status === 'completed') {
        isDead = true;
        reason = `Transfer runner ended (${run.conclusion || 'stopped'}) — re-queued`;
      }
    } else if (ageMs > 6 * 60_000) {
      isDead = true;
    }

    if (isDead) {
      const ts = nowIso();
      const nextAttempt = bt.attempts + 1;
      const exhausted = nextAttempt > bt.maxAttempts;
      cfg.bunkrTransfer = {
        ...bt,
        status: exhausted ? 'failed' : 'waiting',
        transferId: null,
        attempts: nextAttempt,
        nextCheckAt: exhausted ? null : new Date(nowMs + 2 * 60_000).toISOString(),
        stageLabel: exhausted ? 'Auto-transfer paused (click Transfer to Bunkr)' : reason,
        speedText: null,
        etaSec: null,
        error: reason,
        updatedAt: ts,
      };
      await env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(cfg), ts, row.id)
        .run();
      if (bt.transferId) {
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(bt.transferId).run().catch(() => {});
      }
      resetCount++;
    }
  }
  return resetCount;
}

export interface BunkrTransferTickSummary {
  reconciled: number;
  waiting: number;
  bunkrOnline: boolean | null;
  dispatched: number;
  stillDown: number;
}

export async function checkPendingBunkrTransfers(
  env: Env,
  opts: { force?: boolean; source?: 'cron' | 'poll' } = {},
): Promise<BunkrTransferTickSummary> {
  const nowMs = Date.now();
  if (!opts.force && nowMs - lastTransferPollMs < POLL_COOLDOWN_MS) {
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
     LIMIT 12`,
  ).all<TransferJobRow>();

  const rows = results || [];
  if (!rows.length) {
    return { reconciled, waiting: 0, bunkrOnline: null, dispatched: 0, stillDown: 0 };
  }

  const due: Array<{ row: TransferJobRow; cfg: EncoderConfig; bt: BunkrTransferState }> = [];
  for (const row of rows) {
    const cfg: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
    const bt = cfg.bunkrTransfer;
    if (!bt || bt.status !== 'waiting') continue;
    const dueMs = Date.parse(bt.nextCheckAt || '');
    if (Number.isFinite(dueMs) && nowMs < dueMs) continue;
    due.push({ row, cfg, bt });
  }

  if (!due.length) {
    return { reconciled, waiting: rows.length, bunkrOnline: null, dispatched: 0, stillDown: 0 };
  }

  // Probe dash.bunkr.cr ONCE for the whole tick (0 runner minutes burned while Bunkr is still down!)
  const health = await bunkrCheck(env);
  if (!health.ok) {
    const ts = nowIso();
    const errText = health.error || 'Bunkr still unavailable';
    for (const { row, cfg, bt } of due) {
      const nextAttempt = bt.attempts + 1;
      const exhausted = nextAttempt > bt.maxAttempts;
      const intervalMs = getTransferCheckIntervalMs(nextAttempt);
      const nextBt: BunkrTransferState = {
        ...bt,
        status: exhausted ? 'failed' : 'waiting',
        attempts: nextAttempt,
        nextCheckAt: exhausted ? null : new Date(nowMs + intervalMs).toISOString(),
        stageLabel: exhausted
          ? `Auto-checks paused after ${bt.maxAttempts} tries — file safe in private Release`
          : `Saved to private Release · Bunkr offline (${errText})`,
        error: errText,
        updatedAt: ts,
      };
      await env.DB.prepare(
        `UPDATE jobs SET config_json = ?, updated_at = ?
         WHERE id = ? AND INSTR(config_json, '"status":"waiting"') > 0`,
      )
        .bind(JSON.stringify({ ...cfg, bunkrTransfer: nextBt }), ts, row.id)
        .run()
        .catch(() => {});
    }
    return { reconciled, waiting: rows.length, bunkrOnline: false, dispatched: 0, stillDown: due.length };
  }

  // Bunkr is healthy! Dispatch up to 3 waiting transfers per tick so we don't flood Bunkr on recovery
  const settings = await getAppSettings(env);
  let dispatched = 0;
  for (const { row, cfg, bt } of due.slice(0, 3)) {
    const res = await dispatchBunkrTransferForJob(env, row, cfg, bt, {
      manual: false,
      bunkrChunkMb: settings.bunkrChunkMb,
    });
    if (res.ok) dispatched++;
  }

  return { reconciled, waiting: rows.length, bunkrOnline: true, dispatched, stillDown: 0 };
}

export async function triggerBunkrTransferNow(
  env: Env,
  jobId: string,
  allowPrivate = true,
): Promise<{ ok: boolean; transferId?: string; error?: string }> {
  const row = await env.DB.prepare(
    `SELECT id, title, album_id, album_name, album_url, release_tag, config_json, updated_at, visibility
     FROM jobs WHERE id = ?`,
  )
    .bind(jobId)
    .first<TransferJobRow>();

  if (!row || (!allowPrivate && row.visibility === 'private') || !row.release_tag) {
    return { ok: false, error: 'No pending GitHub Release fallback found on this job.' };
  }
  const cfg: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
  const bt = cfg.bunkrTransfer;
  if (!bt || !bt.assets?.length) {
    return { ok: false, error: 'This fallback release predates auto-transfer metadata — download it directly.' };
  }
  if (bt.status === 'queued' || bt.status === 'running') {
    return { ok: false, error: 'Transfer to Bunkr is already in progress.' };
  }
  if (bt.status === 'completed') {
    return { ok: false, error: 'Already transferred to Bunkr.' };
  }

  // Verify Bunkr is reachable right now before spending a runner
  const health = await bunkrCheck(env);
  if (!health.ok) {
    return {
      ok: false,
      error: `Bunkr is still unavailable (${health.error || 'offline'}) — file remains safe in private Release.`,
    };
  }

  return dispatchBunkrTransferForJob(env, row, cfg, bt, { manual: true });
}
