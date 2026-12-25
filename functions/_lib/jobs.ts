import type { Env } from './env.ts';
import { nowIso, safeJsonParse } from './env.ts';
import { cancelWorkflowRun, findWorkflowRunForOrphanJob, type DispatchRunResult } from './github.ts';
import { maybeCleanupCancelledSeedboxHash } from './seedbox.ts';
import { logActivity } from './activity.ts';

export async function saveDispatchedRunInfo(
  env: Env,
  jobIds: string[],
  dispatched: DispatchRunResult | null | undefined,
): Promise<void> {
  if (!dispatched?.runId || !jobIds.length) return;
  // Chunk IN() queries safely under Cloudflare D1's 100-parameter SQLite limit
  for (let i = 0; i < jobIds.length; i += 40) {
    const slice = jobIds.slice(i, i + 40);
    const ph = slice.map(() => '?').join(',');
    await env.DB.prepare(
      `UPDATE jobs SET gh_run_id = COALESCE(gh_run_id, ?), gh_run_url = COALESCE(gh_run_url, ?) WHERE id IN (${ph})`,
    )
      .bind(dispatched.runId, dispatched.htmlUrl ?? null, ...slice)
      .run()
      .catch(() => {});
  }
}

export interface CancelJobResult {
  found: boolean;
  alreadyDone?: boolean;
  status?: string;
  title?: string;
  ghCancelled: boolean;
  cooperativeOnly: boolean;
  otherActiveSiblings: number;
  seedboxCleaned: boolean;
  runId: number | null;
}

export async function cancelJobCleanly(
  env: Env,
  jobId: string,
  source: 'web' | 'telegram' = 'web',
  allowPrivate = true,
): Promise<CancelJobResult> {
  const row = await env.DB.prepare(
    'SELECT id, title, batch_id, gh_run_id, gh_run_url, status, config_json, created_at, visibility FROM jobs WHERE id = ?',
  )
    .bind(jobId)
    .first<{
      id: string;
      title: string;
      batch_id: string | null;
      gh_run_id: number | null;
      gh_run_url: string | null;
      status: string;
      config_json: string | null;
      created_at: string;
      visibility?: string | null;
    }>();

  if (!row || (!allowPrivate && row.visibility === 'private')) {
    return {
      found: false,
      ghCancelled: false,
      cooperativeOnly: false,
      otherActiveSiblings: 0,
      seedboxCleaned: false,
      runId: null,
    };
  }
  if (['completed', 'failed', 'cancelled'].includes(row.status)) {
    return {
      found: true,
      alreadyDone: true,
      status: row.status,
      title: row.title,
      ghCancelled: false,
      cooperativeOnly: false,
      otherActiveSiblings: 0,
      seedboxCleaned: false,
      runId: row.gh_run_id,
    };
  }

  const parsedCfg = safeJsonParse<Record<string, unknown>>(row.config_json, {});
  const drObj = parsedCfg.deferredRetry as { active?: boolean } | null | undefined;
  const isDeferredSeedbox = (parsedCfg.seedboxDeferred === true || drObj?.active === true) && !row.gh_run_id;

  let runId = row.gh_run_id;
  let runUrl = row.gh_run_url;

  if (!runId && !isDeferredSeedbox && row.batch_id) {
    const sib = await env.DB.prepare(
      'SELECT gh_run_id, gh_run_url FROM jobs WHERE batch_id = ? AND gh_run_id IS NOT NULL LIMIT 1',
    )
      .bind(row.batch_id)
      .first<{ gh_run_id: number | null; gh_run_url: string | null }>();
    if (sib?.gh_run_id) {
      runId = sib.gh_run_id;
      runUrl = runUrl || sib.gh_run_url;
    }
  }

  if (!runId && !isDeferredSeedbox) {
    const claimedRes = await env.DB.prepare(
      'SELECT DISTINCT gh_run_id FROM jobs WHERE gh_run_id IS NOT NULL ORDER BY created_at DESC LIMIT 40',
    ).all<{ gh_run_id: number }>();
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
       WHERE (gh_run_id = ? OR batch_id = ?) AND id != ? AND status NOT IN ('completed','failed','cancelled')`,
    )
      .bind(runId, row.batch_id, row.id)
      .first<{ n: number }>();
    otherActiveSiblings = Number(sibRow?.n || 0);
  } else if (runId) {
    const sibRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM jobs
       WHERE gh_run_id = ? AND id != ? AND status NOT IN ('completed','failed','cancelled')`,
    )
      .bind(runId, row.id)
      .first<{ n: number }>();
    otherActiveSiblings = Number(sibRow?.n || 0);
  } else if (row.batch_id) {
    const sibRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM jobs
       WHERE batch_id = ? AND id != ? AND status NOT IN ('completed','failed','cancelled')`,
    )
      .bind(row.batch_id, row.id)
      .first<{ n: number }>();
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
     WHERE id = ?`,
  )
    .bind(runId, runUrl, ts, ts, row.id)
    .run();
  await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(row.id).run();

  let seedboxCleaned = false;
  const cfg = safeJsonParse<Record<string, unknown>>(row.config_json, {});
  const sbHash = typeof cfg.seedboxHash === 'string' ? cfg.seedboxHash.trim().toLowerCase() : '';
  if (sbHash && cfg.torrentEngine === 'seedbox' && cfg.seedboxOwned === true && cfg.seedboxCleanup === 'delete_after') {
    seedboxCleaned = await maybeCleanupCancelledSeedboxHash(env, sbHash, row.id);
  }

  await logActivity(env, {
    level: 'info',
    category: source === 'telegram' ? 'telegram' : 'job',
    action: 'job.cancel',
    message: `Cancelled "${row.title.slice(0, 80)}"${ghCancelled ? ' (stopped GitHub run)' : otherActiveSiblings > 0 ? ` (${otherActiveSiblings} sibling job(s) kept running)` : ''}${seedboxCleaned ? ' · removed Seedbox download' : ''}`,
    entityId: row.id,
    visibility: row.visibility === 'private' ? 'private' : 'shared',
    details: {
      source,
      runId,
      ghCancelled,
      otherActiveSiblings,
      seedboxCleaned,
    },
  });

  return {
    found: true,
    title: row.title,
    ghCancelled,
    cooperativeOnly: otherActiveSiblings > 0,
    otherActiveSiblings,
    seedboxCleaned,
    runId,
  };
}
