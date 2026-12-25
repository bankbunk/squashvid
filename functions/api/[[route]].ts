import type { AppContext, Env } from '../_lib/env.ts';
import { errorJson, json, nowIso, randomId, safeJsonParse } from '../_lib/env.ts';
import {
  buildClearCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  decryptPayloadAesGcm,
  encryptPayloadAesGcm,
  fromBase64,
  getCookie,
  hashPassword,
  SESSION_COOKIE_NAME,
  sha256Hex,
  toBase64,
  verifyPassword,
  verifySessionToken,
  verifyWebhookRequest,
} from '../_lib/crypto.ts';
import {
  bunkrCheck,
  bunkrCreateAlbum,
  bunkrDeleteFile,
  bunkrListAlbums,
  bunkrListUploads,
} from '../_lib/bunkr.ts';
import {
  cancelWorkflowRun,
  deleteReleaseByTag,
  deleteWorkflowRun,
  dispatchCompressWorkflow,
  dispatchInspectWorkflow,
  findWorkflowRunForOrphanJob,
  getRepoInfo,
  getWorkflowRun,
  listRecentRuns,
  listWorkflowRunJobs,
  type WorkflowRunJob,
} from '../_lib/github.ts';
import { clearActivityLogs, listActivityLogs, logActivity } from '../_lib/activity.ts';
import { cancelJobCleanly, saveDispatchedRunInfo } from '../_lib/jobs.ts';
import {
  addPrivateBunkrAlbumId,
  bumpRoleSessionVersion,
  composerStateKeyForRole,
  DEFAULT_OWNER_SETTINGS,
  ensureVisibilitySchema,
  getAppSettings,
  getComposerState,
  getDashboardStats,
  getOwnerPasswordHash,
  getOwnerSettings,
  getPrivateBunkrAlbumIds,
  getRoleSessionVersion,
  getRoleSessionVersions,
  hydrateJobRow,
  saveSettingKey,
  sendCompletionNotifications,
  setBunkrAlbumPrivacy,
} from '../_lib/db.ts';
import { classifySourceUrl, filenameFromUrl, runPreflightForUrl } from '../_lib/preflight.ts';
import {
  addTelegramAllowedUser,
  clearTelegramInbox,
  copyTelegramMessagesToRecipients,
  deleteTelegramWebhook,
  dispatchTelegramInbox,
  getTelegramAuthConfig,
  getTelegramBotStatus,
  handleTelegramWebhook,
  listTelegramAllowedUsers,
  listTelegramInbox,
  listTelegramRecipients,
  reassignSingleJobAlbum,
  registerTelegramWebhook,
  removeTelegramAllowedUser,
  removeTelegramInboxItem,
  renameTelegramInboxItem,
  renameTelegramUser,
  resolveTelegramCreds,
  sendTelegramTestPing,
  setTelegramAuthConfig,
  validateTelegramRecipients,
} from '../_lib/telegram.ts';
import {
  annotateFilesWithSeedboxProgress,
  buildRunnerSeedboxPayload,
  deleteSeedboxTorrent,
  evaluateSeedboxFilesReadiness,
  extractMagnetInfoHashHex,
  findSeedboxTorrentByHash,
  getSeedboxConfig,
  getSeedboxHealth,
  getSeedboxTorrentFiles,
  getSeedboxTorrentsByHashes,
  inspectMagnetViaSeedbox,
  listSeedboxTorrents,
  maybeAutoCleanupSeedboxHash,
  normalizeRelPath,
  pollSeedboxMagnetInspection,
  setSeedboxPrivacy,
  stageTorrentOnSeedbox,
  type StagedSeedboxResult,
} from '../_lib/seedbox.ts';
import { checkDeferredSeedboxJobs } from '../_lib/seedbox-watcher.ts';
import {
  buildDeferredStageLabel,
  checkDeferredRetryJobs,
  extractCdnHost,
  getRetryIntervalMs,
  isTransientSourceFailure,
  MAX_DEFERRED_RETRIES,
  triggerDeferredRetryNow,
} from '../_lib/retry-watcher.ts';
import {
  checkPendingBunkrTransfers,
  createInitialBunkrTransferState,
  getTransferCheckIntervalMs,
  normalizeFallbackReleasePayload,
  parseBunkrTransferParentId,
  reconcileStaleBunkrTransfers,
  triggerBunkrTransferNow,
} from '../_lib/bunkr-transfer.ts';
import {
  BASE_ENCODER_CONFIG,
  BUILTIN_PRESETS,
  DEFAULT_APP_SETTINGS,
  DEFAULT_COMPOSER_STATE,
  MAX_PARALLEL_RUNNERS,
} from '../../shared/presets.ts';
import { computeTorrentInfoHash, parseTorrentBytes } from '../../shared/bencode.ts';
import type {
  AppSettings,
  ComposerSavedState,
  DeliveryMode,
  JobPreviewItem,
  EncoderConfig,
  InspectedFileItem,
  JobFileRecord,
  JobScopeFilter,
  JobVisibility,
  OwnerWorkspaceSettings,
  PresetDefinition,
  SourceType,
  TelegramDeliveredMessageRef,
  TelegramRelayState,
  TorrentFileHistoryItem,
  UserRole,
} from '../../shared/types.ts';

function parseRelayParentId(id: string): string | null {
  const m = String(id || '').match(/^rel_([A-Za-z0-9_-]+)__[A-Za-z0-9_-]+$/);
  return m ? m[1] : null;
}

function mergeUniqueRecipientIds(...lists: Array<string[] | undefined | null>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const id = String(raw || '').trim();
      if (/^\d{5,16}$/.test(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  return out;
}

function normalizeDeliveredMsgRefs(raw: unknown): TelegramDeliveredMessageRef[] {
  if (!Array.isArray(raw)) return [];
  const out: TelegramDeliveredMessageRef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const chatId = String(obj.chatId ?? obj.chat_id ?? '').trim();
    const rawMids = obj.messageIds ?? obj.message_ids;
    const mids = Array.isArray(rawMids)
      ? Array.from(new Set(rawMids.map((m) => Number(m)).filter((m) => Number.isInteger(m) && m > 0))).sort((a, b) => a - b)
      : [];
    if (!/^\d{5,16}$/.test(chatId) || mids.length === 0) continue;
    out.push({
      fileIndex: Number(obj.fileIndex ?? obj.file_index ?? out.length),
      fileName: String(obj.fileName ?? obj.file_name ?? `file_${out.length + 1}`),
      chatId,
      messageIds: mids,
      fileUrl: obj.fileUrl ? String(obj.fileUrl) : obj.file_url ? String(obj.file_url) : null,
    });
  }
  return out;
}

function mergeDeliveredMsgRefs(
  existing: TelegramDeliveredMessageRef[] | undefined,
  incoming: TelegramDeliveredMessageRef[],
): TelegramDeliveredMessageRef[] {
  const map = new Map<string, TelegramDeliveredMessageRef>();
  const keyOf = (m: TelegramDeliveredMessageRef) => `${m.fileIndex}:${m.fileUrl || m.fileName}`;
  for (const m of existing || []) map.set(keyOf(m), m);
  for (const m of incoming) map.set(keyOf(m), m);
  return Array.from(map.values()).sort((a, b) => a.fileIndex - b.fileIndex);
}

function expandSelectedIndexSet(expr?: string | null): Set<string> | null {
  if (!expr || expr === 'all') return null;
  const out = new Set<string>();
  for (const part of String(expr).split(',')) {
    const t = part.trim();
    if (!t) continue;
    if (t.includes('-')) {
      const [a, b] = t.split('-', 2).map((s) => Number(s.trim()));
      if (Number.isInteger(a) && Number.isInteger(b) && a > 0 && b >= a && b - a <= 5000) {
        for (let i = a; i <= b; i++) out.add(String(i));
      }
    } else if (/^\d+$/.test(t)) {
      out.add(t);
    }
  }
  return out;
}

function extractMagnetInfoHash(url: string): string | null {
  const m = String(url || '').match(/xt=urn:btih:([a-fA-F0-9]{40}|[A-Z2-7]{32})/i);
  return m ? m[1].toLowerCase() : null;
}

function extractBunkrFileSlug(rawUrl: string | null | undefined): string | null {
  const s = String(rawUrl || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    const m = u.pathname.match(/\/(?:f|v|i|d|file)\/([A-Za-z0-9_-]{4,64})/i);
    if (m) return m[1].toLowerCase();
  } catch {
    /* ignore */
  }
  return null;
}

function redactSettingsForShared(s: AppSettings): AppSettings {
  return {
    ...s,
    discordWebhookUrl: '',
    telegramBotToken: '',
    telegramChatId: '',
  };
}

async function annotateTorrentFilesWithHistory(
  env: Env,
  infoHash: string | null,
  files: InspectedFileItem[],
  allowPrivate = true,
): Promise<{ files: InspectedFileItem[]; alreadyDoneCount: number }> {
  if (!files.length) return { files, alreadyDoneCount: 0 };
  const normHash = (infoHash || '').trim().toLowerCase();
  const visAnd = allowPrivate ? '' : "AND COALESCE(visibility, 'shared') = 'shared'";

  const { results: jobRows } = await env.DB.prepare(
    `SELECT id, title, source_url, status, selected_files, input_size_bytes, album_url, config_json, completed_at
     FROM jobs
     WHERE source_type IN ('torrent', 'magnet') AND status != 'cancelled' ${visAnd}
     ORDER BY created_at DESC LIMIT 300`,
  ).all<Record<string, unknown>>();
  if (!jobRows?.length) return { files, alreadyDoneCount: 0 };

  const completedIds = jobRows.filter((r) => r.status === 'completed').map((r) => String(r.id));
  const filesByJob = new Map<string, Array<{ original_name: string | null; file_name: string; url: string; album_url: string | null }>>();
  for (let i = 0; i < completedIds.length; i += 40) {
    const slice = completedIds.slice(i, i + 40);
    const ph = slice.map(() => '?').join(',');
    const { results: fRows } = await env.DB.prepare(
      `SELECT job_id, original_name, file_name, url, album_url FROM job_files WHERE job_id IN (${ph})`,
    )
      .bind(...slice)
      .all<{ job_id: string; original_name: string | null; file_name: string; url: string; album_url: string | null }>();
    for (const fr of fRows || []) {
      const list = filesByJob.get(fr.job_id) || [];
      list.push(fr);
      filesByJob.set(fr.job_id, list);
    }
  }

  const rankOf = (s: TorrentFileHistoryItem['status']) => (s === 'completed' ? 3 : s === 'active' ? 2 : 1);
  const parsedJobs = jobRows.map((r) => {
    const cfg = safeJsonParse<Partial<EncoderConfig>>(r.config_json as string, {});
    const jHash = (cfg.torrentInfoHash || extractMagnetInfoHash(String(r.source_url || '')) || '').toLowerCase();
    const rawStatus = String(r.status || 'queued');
    const normStatus: TorrentFileHistoryItem['status'] =
      rawStatus === 'completed' ? 'completed' : rawStatus === 'failed' ? 'failed' : 'active';
    const selSet = expandSelectedIndexSet(r.selected_files as string | null);
    const selNames = new Set((cfg.torrentSelectedNames || []).map((n) => String(n).toLowerCase()));
    const outFiles = filesByJob.get(String(r.id)) || [];
    const outByOrig = new Map<string, { url: string; album_url: string | null }>();
    for (const ofr of outFiles) {
      if (ofr.original_name) outByOrig.set(ofr.original_name.toLowerCase(), { url: ofr.url, album_url: ofr.album_url });
      if (ofr.file_name) outByOrig.set(ofr.file_name.toLowerCase(), { url: ofr.url, album_url: ofr.album_url });
    }
    return {
      id: String(r.id),
      titleLower: String(r.title || '').toLowerCase(),
      inputBytes: typeof r.input_size_bytes === 'number' ? r.input_size_bytes : null,
      albumUrl: (r.album_url as string | null) ?? null,
      completedAt: (r.completed_at as string | null) ?? null,
      status: normStatus,
      hash: jHash,
      selSet,
      selNames,
      outFiles,
      outByOrig,
    };
  });

  let alreadyDoneCount = 0;
  const annotated = files.map((f) => {
    const nameLower = f.name.toLowerCase();
    const stemLower = nameLower.replace(/\.[^.]+$/, '');
    let best: TorrentFileHistoryItem | null = null;

    for (const j of parsedJobs) {
      let matched = false;
      let fileUrl: string | null = null;
      let albUrl: string | null = j.albumUrl;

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
        // Legacy match for jobs completed before info_hash tracking existed
        if (byOrig) {
          matched = true;
        } else if (
          (j.titleLower === nameLower || (stemLower.length >= 10 && j.titleLower === stemLower)) &&
          (!j.inputBytes || !f.sizeBytes || Math.abs(j.inputBytes - f.sizeBytes) <= Math.max(2_000_000, f.sizeBytes * 0.02))
        ) {
          matched = true;
        }
      }

      if (matched) {
        const cand: TorrentFileHistoryItem = {
          status: j.status,
          jobId: j.id,
          url: fileUrl || (j.outFiles.length === 1 ? j.outFiles[0].url : null),
          albumUrl: albUrl,
          completedAt: j.completedAt,
        };
        if (!best || rankOf(cand.status) > rankOf(best.status)) {
          best = cand;
          if (best.status === 'completed' && best.url) break;
        }
      }
    }

    if (best?.status === 'completed') alreadyDoneCount++;
    return best ? { ...f, history: best } : f;
  });

  return { files: annotated, alreadyDoneCount };
}

function withCookie(resp: Response, cookieHeader: string | null): Response {
  if (!cookieHeader) return resp;
  const headers = new Headers(resp.headers);
  headers.append('Set-Cookie', cookieHeader);
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers });
}

async function readJsonBody<T>(request: Request): Promise<T> {
  try {
    return (await request.json()) as T;
  } catch {
    throw new Error('Invalid JSON request body');
  }
}

async function listCustomPresets(env: Env): Promise<PresetDefinition[]> {
  const { results } = await env.DB.prepare('SELECT * FROM presets ORDER BY updated_at DESC').all<Record<string, unknown>>();
  return (results || []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    description: String(r.description || ''),
    badge: String(r.badge || 'Custom'),
    estLabel: 'Custom',
    builtIn: false,
    config: { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(r.config_json as string, {}) },
  }));
}

interface StoredGofileToken {
  id: string;
  label: string;
  tokenEnc: string;
  tokenHash: string;
  preview: string;
  email?: string | null;
  tier?: string | null;
  addedAt: string;
}

function maskGofileToken(tok: string): string {
  const s = tok.trim();
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 4)}••••${s.slice(-4)}`;
}

function isGofileUrl(raw: string): boolean {
  try {
    const h = new URL(String(raw || '').trim()).hostname.toLowerCase();
    return h === 'gofile.io' || h.endsWith('.gofile.io');
  } catch {
    return false;
  }
}

async function listStoredGofileTokens(env: Env): Promise<StoredGofileToken[]> {
  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'gofile_tokens'")
    .first<{ value_json: string }>()
    .catch(() => null);
  const parsed = row ? safeJsonParse<unknown>(row.value_json, []) : [];
  return Array.isArray(parsed) ? (parsed as StoredGofileToken[]) : [];
}

async function listGofileTokenPool(env: Env): Promise<string[]> {
  const out: string[] = [];
  const seen = new Set<string>();
  const envTok = (env.GOFILE_TOKEN || '').trim();
  if (envTok) {
    seen.add(envTok);
    out.push(envTok);
  }
  const stored = await listStoredGofileTokens(env);
  for (const item of stored) {
    if (!item?.tokenEnc) continue;
    try {
      const dec = await decryptPayloadAesGcm<{ token?: string }>(item.tokenEnc, env.PAYLOAD_SECRET);
      const t = String(dec?.token || '').trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    } catch {
      /* ignore corrupted entry */
    }
  }
  return out;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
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

let lastReconcileMemMs = 0;
const RECONCILE_MEM_COOLDOWN_MS = 12_000;

async function reconcileActiveJobs(env: Env, opts?: { force?: boolean }): Promise<void> {
  const nowMs = Date.now();
  if (!opts?.force && nowMs - lastReconcileMemMs < RECONCILE_MEM_COOLDOWN_MS) {
    return;
  }
  lastReconcileMemMs = nowMs;

  const staleCutoff = new Date(nowMs - 45_000).toISOString();
  const { results } = await env.DB.prepare(
    `SELECT id, batch_id, status, gh_run_id, created_at, updated_at, visibility
     FROM jobs
     WHERE status NOT IN ('completed','failed','cancelled')
       AND updated_at < ?
       AND NOT (gh_run_id IS NULL AND INSTR(config_json, '"seedboxDeferred":true') > 0)
       AND NOT (gh_run_id IS NULL AND INSTR(config_json, '"deferredRetry":{"active":true') > 0)
     ORDER BY created_at DESC LIMIT 250`,
  )
    .bind(staleCutoff)
    .all<{
      id: string;
      batch_id: string | null;
      status: string;
      gh_run_id: number | null;
      created_at: string;
      updated_at: string;
      visibility?: string | null;
    }>();

  if (!results?.length) return;
  const checkedRuns = new Map<number, Awaited<ReturnType<typeof getWorkflowRun>>>();
  const checkedRunJobs = new Map<number, WorkflowRunJob[]>();
  const batchRunCache = new Map<string, { gh_run_id: number; gh_run_url: string | null } | null>();
  let recentRunsCache: Awaited<ReturnType<typeof listRecentRuns>> | null | undefined = undefined;
  let anyActiveGhRun: boolean | null = null;

  const getRunJobsCached = async (rid: number): Promise<WorkflowRunJob[]> => {
    let list = checkedRunJobs.get(rid);
    if (list === undefined) {
      list = await listWorkflowRunJobs(env, rid).catch(() => []);
      checkedRunJobs.set(rid, list);
    }
    return list;
  };

  const matchMatrixJob = (ghJobs: WorkflowRunJob[], jobId: string): WorkflowRunJob | null => {
    const exactNew = `Runner (${jobId})`;
    const exactOld = `Compress (${jobId})`;
    return (
      ghJobs.find((j) => j.name === exactNew || j.name === exactOld) ||
      ghJobs.find((j) => j.name.includes(jobId)) ||
      null
    );
  };

  const settleDeadJob = async (
    jobId: string,
    conclusion: string | null,
    durSec: number | null,
    directUrl: string | null,
    isMatrixJob: boolean,
    jobVisibility: JobVisibility = 'shared',
  ): Promise<void> => {
    const finalStatus = conclusion === 'cancelled' ? 'cancelled' : 'failed';
    const msg =
      conclusion === 'cancelled'
        ? 'Job cancelled on GitHub Actions.'
        : conclusion === 'startup_failure'
          ? 'GitHub Actions failed to start this workflow (GitHub service disruption). Click Retry once GitHub Actions recovers.'
          : conclusion === 'timed_out'
            ? 'Exceeded GitHub Actions 6-hour maximum job timeout.'
            : conclusion === 'success'
              ? 'GitHub Actions runner exited cleanly, but its completion webhook could not reach the dashboard (check Bunkr/Telegram for output).'
              : isMatrixJob
                ? `GitHub Actions runner failed (${conclusion || 'failure'}) without delivering its error report (open the Run link to inspect logs).`
                : `GitHub Actions job ended (${conclusion || 'unknown'}) without reporting completion.`;
    const ts = nowIso();
    await env.DB.prepare(
      `UPDATE jobs SET status = ?, stage_label = ?, speed_text = NULL, eta_sec = NULL,
       error_message = COALESCE(error_message, ?),
       gh_duration_sec = COALESCE(gh_duration_sec, ?),
       gh_run_url = COALESCE(?, gh_run_url),
       updated_at = ?, completed_at = ?
       WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`,
    )
      .bind(
        finalStatus,
        finalStatus === 'cancelled' ? 'Cancelled' : 'Failed',
        msg,
        durSec,
        directUrl,
        ts,
        ts,
        jobId,
      )
      .run();
    await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jobId).run();
    await logActivity(env, {
      level: finalStatus === 'cancelled' ? 'info' : 'err',
      category: 'github',
      action: conclusion === 'startup_failure' ? 'github.startup_failure' : 'job.reconciled',
      message: `${msg}`,
      entityId: jobId,
      visibility: jobVisibility,
      details: { conclusion, isMatrixJob },
    });
  };

  for (const job of results) {
    let runId = job.gh_run_id;

    // Backfill gh_run_id from a sibling in the same matrix batch so queued overflow jobs
    // waiting for an open maxParallel slot are NEVER timed out at 15 minutes!
    if (!runId && job.batch_id) {
      let sib = batchRunCache.get(job.batch_id);
      if (sib === undefined) {
        const row = await env.DB.prepare(
          'SELECT gh_run_id, gh_run_url FROM jobs WHERE batch_id = ? AND gh_run_id IS NOT NULL LIMIT 1',
        )
          .bind(job.batch_id)
          .first<{ gh_run_id: number | null; gh_run_url: string | null }>();
        sib = row?.gh_run_id ? { gh_run_id: row.gh_run_id, gh_run_url: row.gh_run_url ?? null } : null;
        batchRunCache.set(job.batch_id, sib);
      }
      if (sib) {
        runId = sib.gh_run_id;
        await env.DB.prepare(
          `UPDATE jobs SET gh_run_id = ?, gh_run_url = COALESCE(gh_run_url, ?),
           stage_label = CASE WHEN status = 'queued' THEN 'Waiting for open runner slot...' ELSE stage_label END
           WHERE id = ? AND gh_run_id IS NULL`,
        )
          .bind(sib.gh_run_id, sib.gh_run_url, job.id)
          .run();
      }
    }

    // If still no gh_run_id after 45s (legacy pre-return_run_details jobs or startup_failure runs), scan recent GH runs
    const ageMs = nowMs - new Date(job.created_at).getTime();
    if (!runId && ageMs > 45_000) {
      if (recentRunsCache === undefined) {
        recentRunsCache = await listRecentRuns(env, 15).catch(() => null);
      }
      if (recentRunsCache) {
        for (const cand of recentRunsCache.slice(0, 8)) {
          const candJobs = await getRunJobsCached(cand.id);
          const matched = matchMatrixJob(candJobs, job.id);
          if (matched) {
            runId = cand.id;
            await env.DB.prepare(
              'UPDATE jobs SET gh_run_id = ?, gh_run_url = COALESCE(gh_run_url, ?) WHERE id = ? AND gh_run_id IS NULL',
            )
              .bind(cand.id, matched.html_url || cand.html_url, job.id)
              .run();
            break;
          }
        }
        // Fallback for 0-job startup_failure / stuck queued runs whose matrix never expanded
        if (!runId) {
          const claimedRes = await env.DB.prepare(
            'SELECT DISTINCT gh_run_id FROM jobs WHERE gh_run_id IS NOT NULL ORDER BY created_at DESC LIMIT 40',
          ).all<{ gh_run_id: number }>();
          const claimed = new Set((claimedRes.results || []).map((r) => Number(r.gh_run_id)));
          const orphan = await findWorkflowRunForOrphanJob(env, job.id, job.created_at, claimed).catch(() => null);
          if (orphan?.id) {
            runId = orphan.id;
            await env.DB.prepare(
              'UPDATE jobs SET gh_run_id = ?, gh_run_url = COALESCE(gh_run_url, ?) WHERE id = ? AND gh_run_id IS NULL',
            )
              .bind(orphan.id, orphan.html_url || null, job.id)
              .run();
          }
        }
      }
    }

    if (runId) {
      let run = checkedRuns.get(runId);
      if (run === undefined) {
        run = await getWorkflowRun(env, runId);
        checkedRuns.set(runId, run);
      }

      // Check per-matrix-job status EVEN WHILE the parent workflow run is still in_progress!
      // Otherwise failed matrix jobs stay stuck showing "downloading/queued" until all 19 siblings finish.
      const ghJobs = await getRunJobsCached(runId);
      const ghJob = matchMatrixJob(ghJobs, job.id);
      if (ghJob && ghJob.status === 'completed') {
        const compMs = ghJob.completed_at ? Date.parse(ghJob.completed_at) : 0;
        // Give 30s grace after matrix job completion so normal complete() webhook isn't raced
        if (!compMs || nowMs - compMs >= 30_000) {
          const startMs = ghJob.started_at ? Date.parse(ghJob.started_at) : 0;
          const durSec =
            startMs && compMs && compMs > startMs ? Math.max(1, Math.round((compMs - startMs) / 1000)) : null;
          const jVis: JobVisibility = job.visibility === 'private' ? 'private' : 'shared';
          await settleDeadJob(job.id, ghJob.conclusion, durSec, ghJob.html_url || run?.html_url || null, true, jVis);
          continue;
        }
      }

      if (run && run.status === 'completed') {
        const durSec = Math.max(
          1,
          Math.round((new Date(run.updated_at).getTime() - new Date(run.created_at).getTime()) / 1000),
        );
        const jVis: JobVisibility = job.visibility === 'private' ? 'private' : 'shared';
        await settleDeadJob(job.id, run.conclusion, durSec, ghJob?.html_url || run.html_url || null, false, jVis);
      }
    } else if (ageMs > 15 * 60_000) {
      // No gh_run_id yet: only fail after 15m if NO GitHub Actions runs are queued/active
      // (avoids killing a new batch waiting behind GitHub's 20-runner account concurrency cap)
      if (anyActiveGhRun === null) {
        if (recentRunsCache === undefined) {
          recentRunsCache = await listRecentRuns(env, 15).catch(() => null);
        }
        anyActiveGhRun =
          recentRunsCache === null
            ? true
            : recentRunsCache.some((r) => ['queued', 'in_progress', 'waiting', 'pending', 'requested'].includes(r.status));
      }
      if (!anyActiveGhRun) {
        await env.DB.prepare(
          `UPDATE jobs SET status = 'failed', stage_label = 'Failed',
           error_message = 'Runner did not start or check in within 15 minutes (no active GitHub Actions run found).',
           updated_at = ?, completed_at = ?
           WHERE id = ? AND status = 'queued'`,
        )
          .bind(nowIso(), nowIso(), job.id)
          .run();
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(job.id).run();
      }
    }
  }

  // Also reconcile stale Bunkr->Telegram relay jobs & Release->Bunkr transfer jobs
  await reconcileStaleRelays(env, nowMs).catch(() => {});
  await reconcileStaleBunkrTransfers(env, nowMs).catch(() => {});
}

async function reconcileStaleRelays(env: Env, nowMs = Date.now()): Promise<number> {
  const { results: relayRows } = await env.DB.prepare(
    `SELECT id, title, config_json
     FROM jobs
     WHERE status = 'completed'
       AND INSTR(config_json, '"telegramRelay"') > 0
       AND (INSTR(config_json, '"status":"queued"') > 0 OR INSTR(config_json, '"status":"running"') > 0)
     ORDER BY updated_at DESC LIMIT 30`,
  ).all<{ id: string; title: string; config_json: string }>();

  if (!relayRows?.length) return 0;
  let settled = 0;

  for (const row of relayRows) {
    const cfg = safeJsonParse<Partial<EncoderConfig>>(row.config_json, {});
    const rel = cfg.telegramRelay;
    if (!rel || (rel.status !== 'queued' && rel.status !== 'running')) continue;
    const updMs = Date.parse(rel.updatedAt || rel.startedAt || '');
    if (Number.isFinite(updMs) && nowMs - updMs < 60_000) continue;

    let deadMsg: string | null = null;
    if (rel.ghRunId) {
      const run = await getWorkflowRun(env, rel.ghRunId).catch(() => null);
      if (run && run.status === 'completed') {
        const compMs = Date.parse(run.updated_at || '');
        if (!Number.isFinite(compMs) || nowMs - compMs >= 30_000) {
          deadMsg =
            run.conclusion === 'cancelled'
              ? 'Telegram send cancelled on GitHub Actions.'
              : `Telegram send runner ended (${run.conclusion || 'failure'}) without reporting completion.`;
        }
      }
    } else if (Number.isFinite(updMs) && nowMs - updMs > 20 * 60_000) {
      deadMsg = 'Telegram send runner did not check in within 20 minutes.';
    }

    if (deadMsg) {
      const ts = nowIso();
      cfg.telegramRelay = {
        ...rel,
        status: deadMsg.includes('cancelled') ? 'cancelled' : 'failed',
        stageLabel: deadMsg.includes('cancelled') ? 'Cancelled' : 'Telegram send failed',
        speedText: null,
        etaSec: null,
        error: deadMsg,
        updatedAt: ts,
        completedAt: ts,
      };
      await env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(cfg), ts, row.id)
        .run();
      if (rel.relayId) {
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(rel.relayId).run().catch(() => {});
      }
      settled++;
    }
  }
  return settled;
}

async function retryJobsBatch(
  env: Env,
  opts: { jobIds?: string[]; dedupeActiveOrCompleted?: boolean; limit?: number; allowPrivate?: boolean } = {},
): Promise<{ ok: boolean; jobIds: string[]; batchId: string | null; skipped: number; error?: string }> {
  const cap = Math.max(1, Math.min(50, Number(opts.limit || 40)));
  const allowPrivate = opts.allowPrivate !== false;
  const visAnd = allowPrivate ? '' : "AND COALESCE(visibility, 'shared') = 'shared'";
  let rows: Array<Record<string, unknown>> = [];

  if (opts.jobIds && opts.jobIds.length > 0) {
    const cleanIds = Array.from(
      new Set(opts.jobIds.map((id) => String(id || '').trim()).filter((id) => /^[A-Za-z0-9_-]{4,64}$/.test(id))),
    ).slice(0, cap);
    if (!cleanIds.length) return { ok: false, jobIds: [], batchId: null, skipped: 0, error: 'No valid job IDs provided' };
    const ph = cleanIds.map(() => '?').join(',');
    const res = await env.DB.prepare(`SELECT * FROM jobs WHERE id IN (${ph}) ${visAnd} ORDER BY created_at ASC`)
      .bind(...cleanIds)
      .all<Record<string, unknown>>();
    rows = res.results || [];
  } else {
    const cutoff = new Date(Date.now() - 48 * 3_600_000).toISOString();
    const res = await env.DB.prepare(
      `SELECT * FROM jobs WHERE status = 'failed' AND created_at >= ? ${visAnd} ORDER BY created_at ASC LIMIT ?`,
    )
      .bind(cutoff, cap)
      .all<Record<string, unknown>>();
    rows = res.results || [];
  }

  if (!rows.length) {
    return { ok: false, jobIds: [], batchId: null, skipped: 0, error: 'No failed jobs found to retry' };
  }

  // Optional idempotency guard: skip failed jobs whose exact source_url_hash is ALREADY active or completed
  let skipped = 0;
  let toRetry = rows;
  if (opts.dedupeActiveOrCompleted) {
    const hashes = Array.from(new Set(rows.map((r) => String(r.source_url_hash || '')).filter(Boolean)));
    const alreadyGood = new Set<string>();
    for (let i = 0; i < hashes.length; i += 40) {
      const slice = hashes.slice(i, i + 40);
      const ph = slice.map(() => '?').join(',');
      const existing = await env.DB.prepare(
        `SELECT DISTINCT source_url_hash FROM jobs
         WHERE source_url_hash IN (${ph}) ${visAnd} AND status NOT IN ('failed','cancelled')`,
      )
        .bind(...slice)
        .all<{ source_url_hash: string }>();
      for (const e of existing.results || []) alreadyGood.add(e.source_url_hash);
    }
    const seenHashes = new Set<string>();
    const filtered: Array<Record<string, unknown>> = [];
    for (const r of rows) {
      const h = String(r.source_url_hash || '');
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
      error: 'All failed items are already queued, running, or completed.',
    };
  }

  const appSettings = await getAppSettings(env);
  const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
  const hasAnyGofile = toRetry.some((r) => {
    if (isGofileUrl(String(r.source_url || ''))) return true;
    const c = safeJsonParse<Partial<EncoderConfig>>(r.config_json as string, {});
    return Array.isArray(c.sourceUrls) && c.sourceUrls.some((u) => isGofileUrl(String(u || '')));
  });
  const batchGofileTokens = hasAnyGofile ? await listGofileTokenPool(env) : [];
  const batchId = toRetry.length > 1 ? randomId('batch') : null;
  const ts = nowIso();
  const newIds: string[] = [];
  const immediateIds: string[] = [];
  const deferredIds: string[] = [];

  for (const orig of toRetry) {
    const nextCfg: EncoderConfig = {
      ...BASE_ENCODER_CONFIG,
      ...safeJsonParse<Partial<EncoderConfig>>(orig.config_json as string, {}),
    };
    delete nextCfg.skipEncodeRequested;
    delete nextCfg.skipEncodeDelivery;
    delete nextCfg.skipEncodeRecipients;
    delete nextCfg.seedboxDeferred;
    let includeSeedbox = false;
    let stagedRetry: StagedSeedboxResult | null = null;
    if (nextCfg.torrentEngine === 'seedbox' && runnerSeedbox) {
      try {
        let tb64: string | null = null;
        if (orig.inspection_id) {
          const iRow = await env.DB.prepare('SELECT torrent_b64 FROM inspections WHERE id = ?')
            .bind(orig.inspection_id)
            .first<{ torrent_b64: string | null }>();
          tb64 = iRow?.torrent_b64 ?? null;
        }
        const selSetStr = expandSelectedIndexSet(orig.selected_files as string | null);
        const wantedIds = selSetStr ? new Set(Array.from(selSetStr, (s) => Number(s)).filter((n) => n > 0)) : null;
        const wantedPaths =
          Array.isArray(nextCfg.seedboxSelectedPaths) && nextCfg.seedboxSelectedPaths.length > 0
            ? new Set(nextCfg.seedboxSelectedPaths.map(normalizeRelPath))
            : null;
        const staged = await stageTorrentOnSeedbox(env, {
          sourceUrl: String(orig.source_url),
          infoHash: nextCfg.seedboxHash || nextCfg.torrentInfoHash || null,
          torrentB64: tb64,
          wantedIds1Based: wantedIds,
          wantedRelPaths: wantedPaths,
          selectedBytes: typeof orig.input_size_bytes === 'number' ? orig.input_size_bytes : null,
          cleanup: nextCfg.seedboxCleanup || appSettings.seedboxDefaultPrivateCleanup,
          settings: appSettings,
        });
        stagedRetry = staged;
        nextCfg.seedboxHash = staged.hash;
        nextCfg.seedboxOwned = staged.seedboxOwned;
        nextCfg.seedboxSavePath = staged.savePath;
        includeSeedbox = true;
      } catch (sbErr) {
        const msg = sbErr instanceof Error ? sbErr.message : 'Seedbox staging failed';
        await logActivity(env, {
          level: 'err',
          category: 'seedbox',
          action: 'seedbox.stage_failed',
          message: `Batch retry blocked (Seedbox failed for "${String(orig.title).slice(0, 70)}"): ${msg}`,
          entityId: String(orig.id),
        });
        return {
          ok: false,
          jobIds: [],
          batchId: null,
          skipped,
          error: `Seedbox staging failed (${msg}). Batch retry aborted instead of falling back to GitHub Runner.`,
        };
      }
    } else if (nextCfg.torrentEngine === 'seedbox' && !runnerSeedbox && !String(orig.source_url || '').toLowerCase().startsWith('seedbox://')) {
      nextCfg.torrentEngine = 'runner';
    }
    const isDeferredSb = Boolean(stagedRetry && !stagedRetry.readyNow);
    const sbPctInit = stagedRetry ? Math.max(0, Math.min(1, stagedRetry.initialProgress)) : 0;
    const sbLbl = runnerSeedbox?.label || 'Seedbox';
    if (isDeferredSb && stagedRetry) {
      nextCfg.seedboxDeferred = true;
      nextCfg.seedboxDeferredMaxParallel = MAX_PARALLEL_RUNNERS;
      nextCfg.seedboxPublicAutoUpload = stagedRetry.publicAutoUpload;
      nextCfg.seedboxInitialUpLimitBytes = stagedRetry.initialUpLimitBytes;
    } else {
      nextCfg.seedboxDeferred = false;
    }
    const initStatus = isDeferredSb ? 'downloading' : 'queued';
    const initPct = stagedRetry ? (isDeferredSb ? Number((12 + sbPctInit * 9).toFixed(1)) : 21.0) : 0;
    const initStage = stagedRetry
      ? isDeferredSb
        ? `${sbLbl}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : 'Connecting to peers...'}`
        : `${sbLbl}: Ready (100%) · waiting for GitHub runner...`
      : 'Waiting for GitHub runner...';
    const delivery =
      nextCfg.delivery === 'telegram' || nextCfg.delivery === 'both'
        ? nextCfg.delivery
        : orig.destination === 'telegram' || orig.destination === 'both'
          ? orig.destination
          : 'bunkr';
    const rawBatchRecs =
      Array.isArray(nextCfg.telegramRecipients) && nextCfg.telegramRecipients.length > 0
        ? nextCfg.telegramRecipients
        : nextCfg.tgMeta?.chatId
          ? [String(nextCfg.tgMeta.chatId)]
          : [];
    let batchTgRecipients: string[] | undefined;
    if (delivery === 'telegram' || delivery === 'both') {
      const checked = await validateTelegramRecipients(env, rawBatchRecs);
      if (!checked.valid.length) continue; // Never fall back to TG_OWNER_ID for legacy jobs without explicit recipients
      batchTgRecipients = checked.valid;
      nextCfg.telegramRecipients = checked.valid;
    } else {
      delete nextCfg.telegramRecipients;
    }
    const origVisibility: JobVisibility = orig.visibility === 'private' ? 'private' : 'shared';
    const newId = randomId('j');
    await env.DB.prepare(
      `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
       progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
       selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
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
        ts,
      )
      .run();

    const batchSrcUrls = Array.isArray(nextCfg.sourceUrls) ? nextCfg.sourceUrls.filter((u) => /^https?:\/\//i.test(String(u || ''))) : [];
    const batchSrcNames = Array.isArray(nextCfg.sourceFileNames) ? nextCfg.sourceFileNames.map((n) => String(n || '')) : [];
    const batchNeedsGofile =
      batchGofileTokens.length > 0 &&
      (isGofileUrl(String(orig.source_url || '')) || batchSrcUrls.some((u) => isGofileUrl(u)));
    const enc = await encryptPayloadAesGcm(
      {
        job_id: newId,
        title: String(orig.title),
        source_url: String(orig.source_url),
        ...(batchSrcUrls.length > 1 ? { source_urls: batchSrcUrls, source_file_names: batchSrcNames } : {}),
        source_type: String(orig.source_type),
        config: nextCfg,
        file_names: (nextCfg as EncoderConfig & { fileNames?: Record<string, string> }).fileNames || null,
        cookies: null,
        selected_files: orig.selected_files ?? null,
        inspection_id: orig.inspection_id ?? null,
        known_size_bytes: orig.input_size_bytes ?? null,
        album_id: orig.album_id ?? null,
        album_name: orig.album_name ?? null,
        album_url: orig.album_url ?? null,
        delivery,
        tg_meta: nextCfg.tgMeta || null,
        ...(batchTgRecipients ? { telegram_recipients: batchTgRecipients } : {}),
        bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
        ...(includeSeedbox && runnerSeedbox ? { seedbox: runnerSeedbox } : {}),
        ...(batchNeedsGofile ? { gofile_tokens: batchGofileTokens } : {}),
      },
      env.PAYLOAD_SECRET,
    );
    await env.DB.prepare('INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)')
      .bind(newId, 'job', enc, ts)
      .run();
    newIds.push(newId);
    if (isDeferredSb) deferredIds.push(newId);
    else immediateIds.push(newId);
  }

  const retryBatchVis: JobVisibility = toRetry.some((r) => r.visibility === 'private') ? 'private' : 'shared';
  if (immediateIds.length > 0) {
    try {
      const dispatched = await dispatchCompressWorkflow(env, immediateIds, Math.min(MAX_PARALLEL_RUNNERS, immediateIds.length));
      await saveDispatchedRunInfo(env, immediateIds, dispatched);
      await logActivity(env, {
        level: 'ok',
        category: 'job',
        action: 'job.retry_batch',
        message: `Retried ${immediateIds.length} job${immediateIds.length === 1 ? '' : 's'} in 1 batch${deferredIds.length > 0 ? ` · ${deferredIds.length} waiting on Seedbox` : ''}`,
        entityId: batchId || immediateIds[0] || null,
        visibility: retryBatchVis,
        details: { count: immediateIds.length, deferred: deferredIds.length, skipped, runId: dispatched.runId },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub workflow dispatch failed';
      for (const jid of immediateIds) {
        await env.DB.prepare(
          "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?",
        )
          .bind(msg, nowIso(), nowIso(), jid)
          .run();
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jid).run();
      }
      return { ok: false, jobIds: [], batchId: null, skipped, error: msg };
    }
  } else if (deferredIds.length > 0) {
    await logActivity(env, {
      level: 'info',
      category: 'seedbox',
      action: 'seedbox.deferred',
      message: `Retried ${deferredIds.length} job${deferredIds.length === 1 ? '' : 's'} on Seedbox — GitHub runner will auto-start at 100%`,
      entityId: batchId || deferredIds[0] || null,
      visibility: retryBatchVis,
      details: { deferred: deferredIds.length },
    });
  }

  // Auto-remove replaced failed/cancelled rows once the replacement batch is dispatched cleanly
  const replaceableOldIds = toRetry
    .filter((r) => (r.status === 'failed' || r.status === 'cancelled') && !r.release_tag)
    .map((r) => String(r.id));
  if (replaceableOldIds.length > 0) {
    await ensurePreviewTable(env).catch(() => {});
  }
  for (const oldId of replaceableOldIds) {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM job_files WHERE job_id = ?').bind(oldId),
      env.DB.prepare('DELETE FROM job_previews WHERE job_id = ?').bind(oldId),
      env.DB.prepare('DELETE FROM job_item_previews WHERE job_id = ?').bind(oldId),
      env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(oldId),
      env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(oldId),
    ]);
  }

  return { ok: true, jobIds: newIds, batchId, skipped };
}

const RUN_RETENTION_HOURS = 48;
const RUN_SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RUN_SWEEP_MEM_COOLDOWN_MS = 10 * 60 * 1000;
let lastRunSweepMemMs = 0;

const PREVIEW_RETENTION_DAYS = 30;
const PREVIEW_PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;
let previewTableReady = false;
let lastPreviewPurgeMs = 0;

function previewCutoffIso(): string {
  return new Date(Date.now() - PREVIEW_RETENTION_DAYS * 86_400_000).toISOString();
}

async function signMediaAssetUrl(env: Env, assetId: string | null | undefined): Promise<string | null> {
  const cleanId = String(assetId || '').trim();
  const secret = String(env.WEBHOOK_SECRET || '').trim();
  const edgeBase = String(env.EDGE_WORKER_URL || '').trim().replace(/\/+$/, '');
  if (!cleanId || !/^\d{1,20}$/.test(cleanId) || !secret || !edgeBase) return null;
  // Quantize expiry to 7-day buckets so signed URLs stay identical all week (maximum browser disk cache hit rate!)
  const BUCKET_SEC = 7 * 86_400;
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = Math.floor(nowSec / BUCKET_SEC) * BUCKET_SEC + BUCKET_SEC * 2;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`media:gh:${cleanId}:${exp}`)));
  const sig = Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${edgeBase}/media/gh/${cleanId}?exp=${exp}&sig=${sig}`;
}

async function deleteGithubMediaAssets(env: Env, assetIds: string[]): Promise<void> {
  const repo = String(env.MEDIA_GITHUB_REPO || '').trim();
  const token = String(env.MEDIA_GITHUB_TOKEN || '').trim();
  if (!repo || !token || !assetIds.length) return;
  const unique = Array.from(new Set(assetIds.map((x) => String(x || '').trim()).filter((x) => /^\d{1,20}$/.test(x))));
  for (const aid of unique) {
    await fetch(`https://api.github.com/repos/${repo}/releases/assets/${aid}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'Squash-API',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    }).catch(() => {});
  }
}

function inferPreviewFrames(frames: number | null | undefined, width: number | null | undefined, height: number | null | undefined): number {
  if (typeof frames === 'number' && Number.isFinite(frames) && frames > 0) return Math.round(frames);
  if (width && height && height > 0) {
    const ar = width / height;
    if (ar > 2.0) return 12; // legacy 4x3 sheet (~2.33:1)
    if (ar < 1.25 && width > 1800) return 18; // portrait 6x3 sheet
    return 16; // 4x4 sheet
  }
  return 12;
}

async function ensurePreviewTable(env: Env): Promise<void> {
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
      )`,
    ),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_job_previews_created ON job_previews(created_at)'),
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
      )`,
    ),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_job_item_previews_created ON job_item_previews(created_at)'),
  ]);
  // Idempotently add new Release Asset pointer columns on existing D1 tables
  const alters = [
    'ALTER TABLE job_previews ADD COLUMN thumb_asset_id TEXT',
    'ALTER TABLE job_previews ADD COLUMN full_asset_id TEXT',
    'ALTER TABLE job_previews ADD COLUMN frames INTEGER',
    'ALTER TABLE job_item_previews ADD COLUMN thumb_asset_id TEXT',
    'ALTER TABLE job_item_previews ADD COLUMN full_asset_id TEXT',
    'ALTER TABLE job_item_previews ADD COLUMN frames INTEGER',
  ];
  for (const sql of alters) {
    await env.DB.prepare(sql).run().catch(() => {});
  }
  previewTableReady = true;
}

async function maybePurgeOldPreviews(env: Env, force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastPreviewPurgeMs < PREVIEW_PURGE_INTERVAL_MS) return;
  lastPreviewPurgeMs = now;
  await ensurePreviewTable(env);
  const cut = previewCutoffIso();
  // Only expire legacy D1 inline base64 previews — external GitHub Release Asset previews are permanent forever!
  await env.DB.batch([
    env.DB.prepare("DELETE FROM job_previews WHERE (full_asset_id IS NULL OR full_asset_id = '') AND created_at < ?").bind(cut),
    env.DB.prepare("DELETE FROM job_item_previews WHERE (full_asset_id IS NULL OR full_asset_id = '') AND created_at < ?").bind(cut),
  ]);
}

async function purgeCompletedWorkflowRuns(
  env: Env,
  opts: { maxAgeHours: number; limit: number },
): Promise<{
  deleted: number;
  failed: number;
  kept: number;
  remaining: number;
  firstErrorStatus: number | null;
}> {
  const runs = await listRecentRuns(env, 100, 'completed');
  const maxAgeMs = Math.max(0, opts.maxAgeHours) * 3_600_000;
  const cutoffMs = Date.now() - maxAgeMs;

  const eligible = runs
    .filter((r) => {
      if (r.status !== 'completed') return false;
      const finishedMs = Date.parse(r.updated_at || r.created_at);
      return Number.isFinite(finishedMs) && finishedMs <= cutoffMs;
    })
    .sort((a, b) => Date.parse(a.updated_at || a.created_at) - Date.parse(b.updated_at || b.created_at));

  const kept = Math.max(0, runs.length - eligible.length);
  const batch = eligible.slice(0, Math.max(1, opts.limit));
  const remaining = Math.max(0, eligible.length - batch.length);

  const deletedRunIds: number[] = [];
  let failed = 0;
  let firstErrorStatus: number | null = null;

  for (let i = 0; i < batch.length; i += 5) {
    const chunk = batch.slice(i, i + 5);
    const results = await Promise.all(
      chunk.map(async (r) => ({ id: r.id, res: await deleteWorkflowRun(env, r.id).catch(() => ({ ok: false, status: 0 })) })),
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
    const stmts = deletedRunIds.map((rid) =>
      env.DB.prepare('UPDATE jobs SET log_purged = 1, gh_run_url = NULL WHERE gh_run_id = ?').bind(rid),
    );
    await env.DB.batch(stmts);
  }

  // If a full purge cleared every completed run on GitHub, also clear any stale run links
  // left on finished D1 rows whose runs were already removed manually on GitHub.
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
         )`,
    ).run();
  }

  return { deleted: deletedRunIds.length, failed, kept, remaining, firstErrorStatus };
}

async function maybeAutoPurgeOldRuns(env: Env): Promise<void> {
  const now = Date.now();
  if (now - lastRunSweepMemMs < RUN_SWEEP_MEM_COOLDOWN_MS) return;
  lastRunSweepMemMs = now;

  const settings = await getAppSettings(env);
  if (!settings.autoPurgeLogs) return;

  const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'last_run_purge_at'")
    .first<{ value_json: string }>();
  const lastIso = row ? safeJsonParse<string>(row.value_json, '') : '';
  const lastMs = lastIso ? Date.parse(lastIso) : 0;
  if (Number.isFinite(lastMs) && lastMs > 0 && now - lastMs < RUN_SWEEP_INTERVAL_MS) return;

  const res = await purgeCompletedWorkflowRuns(env, { maxAgeHours: RUN_RETENTION_HOURS, limit: 25 });
  // Only defer bumping the timestamp if a large backlog still remains and we are making progress.
  if (res.remaining === 0 || res.deleted === 0) {
    await saveSettingKey(env, 'last_run_purge_at', nowIso());
  } else {
    lastRunSweepMemMs = 0;
  }
}

async function handleWebhook(ctx: AppContext, path: string): Promise<Response> {
  const { request, env } = ctx;
  const { valid, bodyBytes } = await verifyWebhookRequest(request, env.WEBHOOK_SECRET);
  if (!valid) return errorJson('Invalid webhook signature', 401);
  await ensureVisibilitySchema(env);

  const td = new TextDecoder();

  // GET /api/webhook/payload/:kind/:id
  const mPayload = path.match(/^\/api\/webhook\/payload\/(job|inspect)\/([A-Za-z0-9_-]+)$/);
  if (request.method === 'GET' && mPayload) {
    const [, kind, id] = mPayload;
    const relayParent = kind === 'job' ? parseRelayParentId(id) : null;
    const btrParent = kind === 'job' && !relayParent ? parseBunkrTransferParentId(id) : null;
    if (relayParent) {
      const pJob = await env.DB.prepare('SELECT config_json FROM jobs WHERE id = ?')
        .bind(relayParent)
        .first<{ config_json: string }>();
      const pCfg = safeJsonParse<Partial<EncoderConfig>>(pJob?.config_json, {});
      if (pCfg.telegramRelay?.relayId === id && pCfg.telegramRelay.status === 'cancelled') {
        return json({ ok: true, cancelled: true });
      }
    }
    const row = await env.DB.prepare('SELECT payload_enc, fetch_count FROM job_payloads WHERE id = ? AND kind = ?')
      .bind(id, kind)
      .first<{ payload_enc: string; fetch_count: number }>();
    if (!row) {
      if (kind === 'job' && !relayParent && !btrParent) {
        const jRow = await env.DB.prepare('SELECT status FROM jobs WHERE id = ?').bind(id).first<{ status: string }>();
        if (jRow?.status === 'cancelled') {
          return json({ ok: true, cancelled: true });
        }
      }
      return errorJson('Payload not found or already consumed', 404);
    }
    if (row.fetch_count >= 5) return errorJson('Payload fetch limit exceeded', 410);
    await env.DB.prepare('UPDATE job_payloads SET fetch_count = fetch_count + 1 WHERE id = ?').bind(id).run();
    return json({ ok: true, payload: row.payload_enc });
  }

  // GET /api/webhook/destination/:id (runner syncs live Bunkr album & Telegram delivery/recipients right before & after upload)
  const mDest = path.match(/^\/api\/webhook\/destination\/([A-Za-z0-9_-]+)$/);
  if (request.method === 'GET' && mDest) {
    const destId = mDest[1];
    const relayParent = parseRelayParentId(destId);
    if (relayParent) {
      const pJob = await env.DB.prepare('SELECT config_json FROM jobs WHERE id = ?')
        .bind(relayParent)
        .first<{ config_json: string }>();
      if (!pJob) return errorJson('Job not found', 404);
      const pCfg = safeJsonParse<Partial<EncoderConfig>>(pJob.config_json, {});
      const isCancelled = pCfg.telegramRelay?.relayId === destId && pCfg.telegramRelay.status === 'cancelled';
      return json({
        ok: true,
        album_id: null,
        album_name: null,
        album_url: null,
        status: isCancelled ? 'cancelled' : 'uploading',
      });
    }
    const row = await env.DB.prepare(
      'SELECT title, album_id, album_name, album_url, status, destination, config_json FROM jobs WHERE id = ?',
    )
      .bind(destId)
      .first<{
        title: string | null;
        album_id: string | null;
        album_name: string | null;
        album_url: string | null;
        status: string;
        destination: string | null;
        config_json: string | null;
      }>();
    if (!row) return errorJson('Job not found', 404);
    const cfg = safeJsonParse<Partial<EncoderConfig>>(row.config_json, {});
    const effDelivery: DeliveryMode =
      row.destination === 'telegram' || row.destination === 'both'
        ? row.destination
        : cfg.delivery === 'telegram' || cfg.delivery === 'both'
          ? cfg.delivery
          : 'bunkr';
    const tgRecs = mergeUniqueRecipientIds(cfg.telegramRecipients);
    const customName = typeof cfg.customName === 'string' && cfg.customName.trim() ? cfg.customName.trim() : null;
    return json({
      ok: true,
      album_id: row.album_id ?? null,
      album_name: row.album_name ?? null,
      album_url: row.album_url ?? null,
      status: row.status,
      delivery: effDelivery,
      telegram_recipients: tgRecs,
      custom_name: customName,
      title: row.title ?? null,
    });
  }

  // GET /api/webhook/preview/:id (relay runner fetches parent job's saved contact sheet for .zip packs)
  const mPrevHook = path.match(/^\/api\/webhook\/preview\/([A-Za-z0-9_-]+)$/);
  if (request.method === 'GET' && mPrevHook) {
    await ensurePreviewTable(env);
    const pRow = await env.DB.prepare('SELECT mime_type, full_b64, full_asset_id FROM job_previews WHERE job_id = ?')
      .bind(mPrevHook[1])
      .first<{ mime_type: string; full_b64: string; full_asset_id: string | null }>();
    if (!pRow) return errorJson('Preview not found', 404);
    const signedUrl = pRow.full_asset_id ? await signMediaAssetUrl(env, pRow.full_asset_id) : null;
    if (signedUrl) {
      return json({ ok: true, mime_type: pRow.mime_type || 'image/webp', full_url: signedUrl });
    }
    if (!pRow.full_b64) return errorJson('Preview not found', 404);
    return json({ ok: true, mime_type: pRow.mime_type || 'image/webp', full_b64: pRow.full_b64 });
  }

  // GET /api/webhook/torrent/:id
  const mTor = path.match(/^\/api\/webhook\/torrent\/([A-Za-z0-9_-]+)$/);
  if (request.method === 'GET' && mTor) {
    const row = await env.DB.prepare('SELECT torrent_b64 FROM inspections WHERE id = ?')
      .bind(mTor[1])
      .first<{ torrent_b64: string | null }>();
    if (!row?.torrent_b64) return errorJson('Torrent file not cached', 404);
    const bytes = fromBase64(row.torrent_b64);
    return new Response(bytes as BodyInit, {
      status: 200,
      headers: { 'Content-Type': 'application/x-bittorrent', 'Cache-Control': 'no-store' },
    });
  }

  // POST /api/webhook/preview (runner uploads Release Asset IDs or D1 inline fallback collage)
  if (request.method === 'POST' && path === '/api/webhook/preview') {
    const d = JSON.parse(td.decode(bodyBytes) || '{}') as Record<string, unknown>;
    const jobId = String(d.job_id || '').trim();
    if (!jobId || !/^[A-Za-z0-9_-]{4,64}$/.test(jobId)) return errorJson('Invalid job_id');
    const mimeRaw = String(d.mime_type || 'image/webp').toLowerCase().trim();
    const mimeType = mimeRaw === 'image/jpeg' || mimeRaw === 'image/jpg' ? 'image/jpeg' : 'image/webp';
    const thumbAssetId = /^\d{1,20}$/.test(String(d.thumb_asset_id || '').trim()) ? String(d.thumb_asset_id).trim() : null;
    const fullAssetId = /^\d{1,20}$/.test(String(d.full_asset_id || '').trim()) ? String(d.full_asset_id).trim() : null;
    const isExternal = Boolean(thumbAssetId && fullAssetId);
    const thumbB64 = isExternal ? '' : String(d.thumb_b64 || '').trim();
    const fullB64 = isExternal ? '' : String(d.full_b64 || '').trim();
    if (!isExternal && (!thumbB64 || !fullB64)) return errorJson('Missing preview payload');
    if (!isExternal && (thumbB64.length > 140_000 || fullB64.length > 780_000)) {
      return errorJson('Preview exceeds D1 row size budget', 413);
    }
    const width = typeof d.width === 'number' && Number.isFinite(d.width) ? Math.round(d.width) : null;
    const height = typeof d.height === 'number' && Number.isFinite(d.height) ? Math.round(d.height) : null;
    const frames = typeof d.frames === 'number' && Number.isFinite(d.frames) && d.frames > 0 ? Math.round(d.frames) : null;
    const rawFileIdx = typeof d.file_index === 'number' && Number.isFinite(d.file_index) ? Math.round(d.file_index) : null;
    const fileIndex = rawFileIdx !== null && rawFileIdx >= 1 && rawFileIdx <= 200 ? rawFileIdx : null;
    const fileName = typeof d.file_name === 'string' && d.file_name.trim() ? d.file_name.trim().slice(0, 200) : null;
    const isPrimary = d.is_primary === true || fileIndex === null || fileIndex === 1;
    const ts = nowIso();
    await ensurePreviewTable(env);
    const stmts: ReturnType<Env['DB']['prepare']>[] = [];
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
             created_at = excluded.created_at`,
        ).bind(jobId, fileIndex, fileName, mimeType, thumbB64, fullB64, width, height, thumbAssetId, fullAssetId, frames, ts),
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
             created_at = excluded.created_at`,
        ).bind(jobId, mimeType, thumbB64, fullB64, width, height, thumbAssetId, fullAssetId, frames, ts),
      );
    }
    if (stmts.length > 0) {
      await env.DB.batch(stmts);
    }
    ctx.waitUntil(maybePurgeOldPreviews(env).catch(() => {}));
    return json({ ok: true });
  }

  // POST /api/webhook/progress
  if (request.method === 'POST' && path === '/api/webhook/progress') {
    const d = JSON.parse(td.decode(bodyBytes) || '{}') as Record<string, unknown>;
    const jobId = String(d.job_id || '');
    if (!jobId) return errorJson('Missing job_id');

    const relayParent = parseRelayParentId(jobId);
    if (relayParent) {
      const pRow = await env.DB.prepare('SELECT config_json FROM jobs WHERE id = ?')
        .bind(relayParent)
        .first<{ config_json: string }>();
      if (!pRow) return json({ ok: true, cancelled: true });
      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(pRow.config_json, {}) };
      const curRel = pCfg.telegramRelay;
      if (!curRel || curRel.relayId !== jobId) {
        return json({ ok: true, cancelled: false });
      }
      if (curRel.status === 'cancelled') {
        return json({ ok: true, cancelled: true });
      }
      const ts = nowIso();
      pCfg.telegramRelay = {
        ...curRel,
        status: 'running',
        stageLabel: String(d.stage_label || curRel.stageLabel || 'Sending to Telegram...'),
        progressPct: typeof d.progress_pct === 'number' ? d.progress_pct : curRel.progressPct,
        speedText: d.speed_text === null ? null : d.speed_text !== undefined ? String(d.speed_text) : curRel.speedText,
        etaSec: d.eta_sec === null ? null : typeof d.eta_sec === 'number' ? d.eta_sec : curRel.etaSec,
        ghRunId: typeof d.gh_run_id === 'number' ? d.gh_run_id : curRel.ghRunId,
        ghRunUrl: typeof d.gh_run_url === 'string' ? d.gh_run_url : curRel.ghRunUrl,
        updatedAt: ts,
      };
      await env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(pCfg), ts, relayParent)
        .run();
      return json({ ok: true, cancelled: false });
    }

    const btrParent = parseBunkrTransferParentId(jobId);
    if (btrParent) {
      const pRow = await env.DB.prepare('SELECT config_json FROM jobs WHERE id = ?')
        .bind(btrParent)
        .first<{ config_json: string }>();
      if (!pRow) return json({ ok: true, cancelled: true });
      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(pRow.config_json, {}) };
      const curBt = pCfg.bunkrTransfer;
      if (!curBt || curBt.transferId !== jobId) {
        return json({ ok: true, cancelled: false });
      }
      const ts = nowIso();
      pCfg.bunkrTransfer = {
        ...curBt,
        status: 'running',
        stageLabel: String(d.stage_label || curBt.stageLabel || 'Transferring to Bunkr...'),
        progressPct: typeof d.progress_pct === 'number' ? d.progress_pct : curBt.progressPct,
        speedText: d.speed_text === null ? null : d.speed_text !== undefined ? String(d.speed_text) : curBt.speedText,
        etaSec: d.eta_sec === null ? null : typeof d.eta_sec === 'number' ? d.eta_sec : curBt.etaSec,
        ghRunId: typeof d.gh_run_id === 'number' ? d.gh_run_id : curBt.ghRunId,
        ghRunUrl: typeof d.gh_run_url === 'string' ? d.gh_run_url : curBt.ghRunUrl,
        updatedAt: ts,
      };
      await env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(pCfg), ts, btrParent)
        .run();
      return json({ ok: true, cancelled: false });
    }

    const sets: string[] = ['updated_at = ?'];
    const vals: unknown[] = [nowIso()];
    const add = (col: string, val: unknown) => {
      if (val !== undefined) {
        sets.push(`${col} = ?`);
        vals.push(val);
      }
    };
    add('status', d.status);
    add('stage_label', d.stage_label);
    add('progress_pct', typeof d.progress_pct === 'number' ? d.progress_pct : undefined);
    add('speed_text', d.speed_text === null ? null : d.speed_text !== undefined ? String(d.speed_text) : undefined);
    add('eta_sec', d.eta_sec === null ? null : typeof d.eta_sec === 'number' ? d.eta_sec : undefined);
    add('current_file_index', typeof d.current_file_index === 'number' ? d.current_file_index : undefined);
    add('total_files_count', typeof d.total_files_count === 'number' ? d.total_files_count : undefined);
    add('gh_run_id', typeof d.gh_run_id === 'number' ? d.gh_run_id : undefined);
    add('gh_run_url', typeof d.gh_run_url === 'string' ? d.gh_run_url : undefined);
    add('runner_cores', typeof d.runner_cores === 'number' ? d.runner_cores : undefined);
    add('disk_cleaned', typeof d.disk_cleaned === 'boolean' ? (d.disk_cleaned ? 1 : 0) : undefined);
    add('input_size_bytes', typeof d.input_size_bytes === 'number' ? d.input_size_bytes : undefined);
    add('duration_sec', typeof d.duration_sec === 'number' ? d.duration_sec : undefined);
    if (d.input_info) add('input_info_json', JSON.stringify(d.input_info));
    if (d.probe_est) add('probe_est_json', JSON.stringify(d.probe_est));

    vals.push(jobId);
    const batchRes = await env.DB.batch([
      env.DB.prepare(
        `UPDATE jobs SET ${sets.join(', ')} WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`,
      ).bind(...vals),
      env.DB.prepare('SELECT status, config_json FROM jobs WHERE id = ?').bind(jobId),
    ]);
    const cur = (batchRes[1]?.results?.[0] as { status?: string; config_json?: string } | undefined) || null;
    if (cur?.status === 'cancelled') {
      return json({ ok: true, cancelled: true, skip_encode: false });
    }
    const curCfg = safeJsonParse<Partial<EncoderConfig>>(cur?.config_json, {});
    const skipRecs = Array.isArray(curCfg.skipEncodeRecipients)
      ? curCfg.skipEncodeRecipients.map((r) => String(r || '').trim()).filter((r) => /^\d{5,16}$/.test(r))
      : null;
    return json({
      ok: true,
      cancelled: false,
      skip_encode: Boolean(curCfg.skipEncodeRequested),
      skip_encode_delivery:
        curCfg.skipEncodeDelivery === 'bunkr' ||
        curCfg.skipEncodeDelivery === 'telegram' ||
        curCfg.skipEncodeDelivery === 'both'
          ? curCfg.skipEncodeDelivery
          : null,
      skip_encode_recipients: skipRecs && skipRecs.length > 0 ? skipRecs : null,
    });
  }

  // POST /api/webhook/job
  if (request.method === 'POST' && path === '/api/webhook/job') {
    const d = JSON.parse(td.decode(bodyBytes) || '{}') as Record<string, unknown>;
    const jobId = String(d.job_id || '');
    if (!jobId) return errorJson('Missing job_id');

    const relayParent = parseRelayParentId(jobId);
    if (relayParent) {
      const status: 'completed' | 'failed' = d.status === 'completed' ? 'completed' : 'failed';
      const ts = nowIso();
      await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jobId).run();
      const pRow = await env.DB.prepare('SELECT id, title, destination, config_json, visibility FROM jobs WHERE id = ?')
        .bind(relayParent)
        .first<{ id: string; title: string; destination: string; config_json: string; visibility?: string | null }>();
      if (!pRow) return json({ ok: true });
      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(pRow.config_json, {}) };
      const curRel = pCfg.telegramRelay;
      const incomingMsgs = normalizeDeliveredMsgRefs(d.telegram_delivered_msgs);
      const deliveredRecs = mergeUniqueRecipientIds(
        Array.isArray(d.delivered_recipients) ? (d.delivered_recipients as string[]) : null,
        status === 'completed' ? curRel?.recipients : null,
      );
      if (incomingMsgs.length > 0) {
        pCfg.telegramDeliveredMsgs = mergeDeliveredMsgRefs(pCfg.telegramDeliveredMsgs, incomingMsgs);
      }
      let nextDest = pRow.destination;
      const isWholeJob = !curRel?.fileIds || curRel.fileIds.length === 0;
      if (status === 'completed' && deliveredRecs.length > 0) {
        pCfg.telegramRecipients = mergeUniqueRecipientIds(pCfg.telegramRecipients, deliveredRecs);
        if (isWholeJob) {
          pCfg.telegramSentRecipients = mergeUniqueRecipientIds(pCfg.telegramSentRecipients, deliveredRecs);
          if (nextDest === 'bunkr') {
            nextDest = 'both';
            pCfg.delivery = 'both';
          }
        }
      }
      if (curRel && curRel.relayId === jobId) {
        pCfg.telegramRelay = {
          ...curRel,
          status: curRel.status === 'cancelled' ? 'cancelled' : status,
          stageLabel: String(d.stage_label || (status === 'completed' ? 'Sent to Telegram' : 'Telegram send failed')),
          progressPct: status === 'completed' ? 100 : curRel.progressPct,
          speedText: null,
          etaSec: null,
          ghRunId: typeof d.gh_run_id === 'number' ? d.gh_run_id : curRel.ghRunId,
          ghRunUrl: typeof d.gh_run_url === 'string' ? d.gh_run_url : curRel.ghRunUrl,
          error: d.error_message ? String(d.error_message).slice(0, 600) : null,
          updatedAt: ts,
          completedAt: ts,
        };
      }
      await env.DB.prepare('UPDATE jobs SET config_json = ?, destination = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(pCfg), nextDest, ts, relayParent)
        .run();
      ctx.waitUntil(
        logActivity(env, {
          level: status === 'completed' ? 'ok' : 'err',
          category: 'telegram',
          action: status === 'completed' ? 'telegram.relay_completed' : 'telegram.relay_failed',
          message:
            status === 'completed'
              ? `Sent "${pRow.title.slice(0, 80)}" to ${deliveredRecs.length} Telegram recipient(s)`
              : `Failed sending "${pRow.title.slice(0, 80)}" to Telegram: ${String(d.error_message || 'error').slice(0, 160)}`,
          entityId: relayParent,
          visibility: pRow.visibility === 'private' ? 'private' : 'shared',
        }).catch(() => {}),
      );
      return json({ ok: true });
    }

    const btrParent = parseBunkrTransferParentId(jobId);
    if (btrParent) {
      const status: 'completed' | 'failed' = d.status === 'completed' ? 'completed' : 'failed';
      const ts = nowIso();
      await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jobId).run();
      const pRow = await env.DB.prepare(
        'SELECT id, title, destination, album_id, album_name, album_url, release_tag, config_json, warnings_json, visibility FROM jobs WHERE id = ?',
      )
        .bind(btrParent)
        .first<{
          id: string;
          title: string;
          destination: string;
          album_id: string | null;
          album_name: string | null;
          album_url: string | null;
          release_tag: string | null;
          config_json: string;
          warnings_json: string | null;
          visibility?: string | null;
        }>();
      if (!pRow) return json({ ok: true });

      const pCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(pRow.config_json, {}) };
      const curBt = pCfg.bunkrTransfer;
      const hasTg =
        (Array.isArray(pCfg.telegramSentRecipients) && pCfg.telegramSentRecipients.length > 0) ||
        pCfg.delivery === 'both';
      const fileDest: 'bunkr' | 'both' = hasTg ? 'both' : 'bunkr';

      const newAlbumId = d.album_id ? String(d.album_id) : pRow.album_id;
      const newAlbumName = d.album_name ? String(d.album_name) : pRow.album_name;
      const newAlbumUrl = d.album_url ? String(d.album_url) : pRow.album_url;

      const transferredFiles = Array.isArray(d.transferred_files)
        ? (d.transferred_files as Array<Record<string, unknown>>)
        : [];
      const transferredAssetIds = new Set<number>();

      for (const tf of transferredFiles) {
        const aid = Number(tf.asset_id || 0);
        if (aid > 0) transferredAssetIds.add(aid);
        const bunkrUrl = String(tf.url || '').trim();
        if (!bunkrUrl) continue;
        const fName = String(tf.file_name || 'video.mp4');
        const fAlbUrl = tf.album_url ? String(tf.album_url) : newAlbumUrl;
        const fbUrl = tf.fallback_url ? String(tf.fallback_url) : '';
        const pIdx = Number(tf.part_index || 1);

        let updated = 0;
        if (fbUrl) {
          const r1 = await env.DB.prepare(
            `UPDATE job_files
             SET url = ?, file_name = ?, album_url = ?, destination = ?
             WHERE job_id = ? AND destination = 'github_release' AND url = ?`,
          )
            .bind(bunkrUrl, fName, fAlbUrl, fileDest, btrParent, fbUrl)
            .run();
          updated = Number(r1.meta?.changes || 0);
        }
        if (updated === 0) {
          const cand = await env.DB.prepare(
            `SELECT id FROM job_files
             WHERE job_id = ? AND destination = 'github_release'
             ORDER BY CASE WHEN part_index = ? THEN 0 ELSE 1 END, id ASC
             LIMIT 1`,
          )
            .bind(btrParent, pIdx)
            .first<{ id: string }>();
          if (cand?.id) {
            await env.DB.prepare(
              `UPDATE job_files
               SET url = ?, file_name = ?, album_url = ?, destination = ?
               WHERE id = ?`,
            )
              .bind(bunkrUrl, fName, fAlbUrl, fileDest, cand.id)
              .run();
          }
        }
      }

      const nextAssets = (curBt?.assets || []).map((a) =>
        transferredAssetIds.has(a.assetId) ? { ...a, transferred: true } : a,
      );
      const remaining = nextAssets.filter((a) => !a.transferred);

      if (status === 'completed' && remaining.length === 0) {
        const tagToDelete = curBt?.releaseTag || pRow.release_tag;
        const repoToDelete = curBt?.repo || null;
        if (d.release_deleted !== true && tagToDelete) {
          ctx.waitUntil(deleteReleaseByTag(env, tagToDelete, repoToDelete).catch(() => {}));
        }

        const prevWarnings = safeJsonParse<string[]>(pRow.warnings_json, []);
        const cleanedWarnings = prevWarnings.filter(
          (w) =>
            !/private github release|bunkr pre-flight failed|bunkr upload failed/i.test(String(w || '')),
        );

        if (curBt) {
          pCfg.bunkrTransfer = {
            ...curBt,
            assets: nextAssets,
            status: 'completed',
            transferId: null,
            nextCheckAt: null,
            stageLabel: 'Transferred to Bunkr (temp Release removed)',
            progressPct: 100,
            speedText: null,
            etaSec: null,
            ghRunId: typeof d.gh_run_id === 'number' ? d.gh_run_id : curBt.ghRunId,
            ghRunUrl: typeof d.gh_run_url === 'string' ? d.gh_run_url : curBt.ghRunUrl,
            error: null,
            updatedAt: ts,
            completedAt: ts,
          };
        }

        await env.DB.prepare(
          `UPDATE jobs
           SET destination = ?, release_tag = NULL, album_id = ?, album_name = ?, album_url = ?,
               warnings_json = ?, config_json = ?, updated_at = ?
           WHERE id = ?`,
        )
          .bind(
            fileDest,
            newAlbumId,
            newAlbumName,
            newAlbumUrl,
            JSON.stringify(cleanedWarnings),
            JSON.stringify(pCfg),
            ts,
            btrParent,
          )
          .run();

        ctx.waitUntil(
          logActivity(env, {
            level: 'ok',
            category: 'job',
            action: 'bunkr.fallback_transferred',
            message: `Auto-transferred "${pRow.title.slice(0, 75)}" from private GitHub Release to Bunkr and deleted temporary release`,
            entityId: btrParent,
            visibility: pRow.visibility === 'private' ? 'private' : 'shared',
          }).catch(() => {}),
        );
        return json({ ok: true });
      }

      // Partial or failed transfer — keep Release intact and re-schedule auto-retry!
      const nextAttempt = (curBt?.attempts || 0) + 1;
      const maxAtt = curBt?.maxAttempts || 48;
      const exhausted = nextAttempt > maxAtt;
      const errText = d.error_message ? String(d.error_message).slice(0, 500) : 'Bunkr transfer paused';
      if (curBt) {
        pCfg.bunkrTransfer = {
          ...curBt,
          assets: nextAssets,
          status: exhausted ? 'failed' : 'waiting',
          transferId: null,
          attempts: nextAttempt,
          nextCheckAt: exhausted ? null : new Date(Date.now() + getTransferCheckIntervalMs(nextAttempt)).toISOString(),
          stageLabel: exhausted
            ? `Auto-transfer paused after ${maxAtt} tries — click Transfer to Bunkr`
            : `Saved to private Release · retrying Bunkr (${remaining.length} file${remaining.length === 1 ? '' : 's'} left)`,
          progressPct: Math.round(((nextAssets.length - remaining.length) / Math.max(1, nextAssets.length)) * 100),
          speedText: null,
          etaSec: null,
          ghRunId: typeof d.gh_run_id === 'number' ? d.gh_run_id : curBt.ghRunId,
          ghRunUrl: typeof d.gh_run_url === 'string' ? d.gh_run_url : curBt.ghRunUrl,
          error: errText,
          updatedAt: ts,
        };
      }
      await env.DB.prepare(
        `UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, config_json = ?, updated_at = ? WHERE id = ?`,
      )
        .bind(newAlbumId, newAlbumName, newAlbumUrl, JSON.stringify(pCfg), ts, btrParent)
        .run();

      ctx.waitUntil(
        logActivity(env, {
          level: 'warn',
          category: 'job',
          action: 'bunkr.transfer_retry',
          message: `Bunkr transfer for "${pRow.title.slice(0, 75)}" deferred (${errText.slice(0, 120)})`,
          entityId: btrParent,
          visibility: pRow.visibility === 'private' ? 'private' : 'shared',
        }).catch(() => {}),
      );
      return json({ ok: true });
    }

    const status = d.status === 'completed' ? 'completed' : 'failed';
    const ts = nowIso();
    const files = Array.isArray(d.files) ? (d.files as Array<Record<string, unknown>>) : [];

    // Zero-runner auto-retry: if a download failed due to a transient upstream CDN outage (502/timeout/IncompleteRead),
    // keep job_payloads intact, release the GitHub runner immediately, and let the 1-minute cron probe & resume!
    if (status === 'failed') {
      const errMsgRaw = d.error_message ? String(d.error_message).slice(0, 1000) : '';
      const preRow = await env.DB.prepare(
        'SELECT id, status, title, source_url, source_type, config_json, visibility FROM jobs WHERE id = ?',
      )
        .bind(jobId)
        .first<{
          id: string;
          status: string;
          title: string;
          source_url: string;
          source_type: string;
          config_json: string;
          visibility?: string | null;
        }>();
      if (
        preRow &&
        preRow.status !== 'cancelled' &&
        isTransientSourceFailure(
          preRow.source_type,
          errMsgRaw,
          typeof d.output_size_bytes === 'number' ? d.output_size_bytes : null,
        )
      ) {
        const preCfg: EncoderConfig = {
          ...BASE_ENCODER_CONFIG,
          ...safeJsonParse<Partial<EncoderConfig>>(preRow.config_json, {}),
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
            cdnHost: extractCdnHost(errMsgRaw) || prevDr?.cdnHost || null,
          };
          const nextCfg: EncoderConfig = { ...preCfg, deferredRetry: nextDr };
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
             WHERE id = ? AND status != 'cancelled'`,
          )
            .bind(deferStage, JSON.stringify(nextCfg), ts, jobId)
            .run();
          ctx.waitUntil(
            logActivity(env, {
              level: 'warn',
              category: 'job',
              action: 'job.deferred_retry',
              message: `"${preRow.title.slice(0, 70)}" source offline — queued auto-retry ${nextAttempt}/${maxAtt} (0 runner minutes used)`,
              entityId: jobId,
              visibility: preRow.visibility === 'private' ? 'private' : 'shared',
              details: { attempt: nextAttempt, maxAttempts: maxAtt, cdnHost: nextDr.cdnHost, error: nextDr.lastError },
            }).catch(() => {}),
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
       WHERE id = ?`,
    )
      .bind(
        status,
        String(d.stage_label || (status === 'completed' ? 'Completed' : 'Failed')),
        status === 'completed' ? 100 : Number(d.progress_pct || 0),
        typeof d.disk_cleaned === 'boolean' ? (d.disk_cleaned ? 1 : 0) : null,
        typeof d.runner_cores === 'number' ? d.runner_cores : null,
        typeof d.input_size_bytes === 'number' ? d.input_size_bytes : null,
        typeof d.output_size_bytes === 'number' ? d.output_size_bytes : null,
        typeof d.duration_sec === 'number' ? d.duration_sec : null,
        d.input_info ? JSON.stringify(d.input_info) : null,
        d.output_info ? JSON.stringify(d.output_info) : null,
        d.probe_est ? JSON.stringify(d.probe_est) : null,
        typeof d.destination === 'string' ? d.destination : null,
        typeof d.release_tag === 'string' ? d.release_tag : null,
        albumSynced ? 1 : 0,
        d.album_id ? String(d.album_id) : null,
        d.album_id ? String(d.album_id) : null,
        albumSynced ? 1 : 0,
        d.album_name ? String(d.album_name) : null,
        d.album_name ? String(d.album_name) : null,
        albumSynced ? 1 : 0,
        d.album_url ? String(d.album_url) : null,
        d.album_url ? String(d.album_url) : null,
        typeof d.gh_run_id === 'number' ? d.gh_run_id : null,
        typeof d.gh_run_url === 'string' ? d.gh_run_url : null,
        typeof d.gh_duration_sec === 'number' ? d.gh_duration_sec : null,
        JSON.stringify(Array.isArray(d.warnings) ? d.warnings : []),
        d.error_message ? String(d.error_message).slice(0, 1000) : null,
        ts,
        ts,
        jobId,
      )
      .run();

    if (files.length > 0) {
      await env.DB.prepare('DELETE FROM job_files WHERE job_id = ?').bind(jobId).run();
      const stmts = files.map((f, i) =>
        env.DB.prepare(
          `INSERT INTO job_files (id, job_id, file_name, original_name, input_size_bytes, output_size_bytes,
           duration_sec, url, album_url, destination, part_index, part_total, skipped_reencode, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          randomId('jf'),
          jobId,
          String(f.file_name || `file_${i + 1}`),
          f.original_name ? String(f.original_name) : null,
          typeof f.input_size_bytes === 'number' ? f.input_size_bytes : null,
          typeof f.output_size_bytes === 'number' ? f.output_size_bytes : null,
          typeof f.duration_sec === 'number' ? f.duration_sec : null,
          String(f.url || ''),
          f.album_url ? String(f.album_url) : null,
          f.destination === 'github_release' || f.destination === 'telegram' || f.destination === 'both'
            ? f.destination
            : 'bunkr',
          Number(f.part_index || 1),
          Number(f.part_total || 1),
          Number(f.skipped_reencode || 0),
          ts,
        ),
      );
      for (let i = 0; i < stmts.length; i += 30) {
        await env.DB.batch(stmts.slice(i, i + 30));
      }
    }

    // Always wipe transient encrypted payload (cookies/headers) once finished
    await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jobId).run();

    const jobRow = await env.DB.prepare('SELECT title, album_name, album_url, gh_run_id, destination, config_json, visibility FROM jobs WHERE id = ?')
      .bind(jobId)
      .first<{
        title: string;
        album_name: string | null;
        album_url: string | null;
        gh_run_id: number | null;
        destination: string | null;
        config_json: string | null;
        visibility?: string | null;
      }>();
    const jobCfg = safeJsonParse<Partial<EncoderConfig>>(jobRow?.config_json, {});
    // Persist delivered Telegram message IDs, confirmed recipients, & any private GitHub Release auto-transfer queue
    const deliveredMsgs = normalizeDeliveredMsgRefs(d.telegram_delivered_msgs);
    const deliveredRecs = mergeUniqueRecipientIds(
      Array.isArray(d.delivered_recipients) ? (d.delivered_recipients as string[]) : null,
    );
    const fallbackRel = status === 'completed' ? normalizeFallbackReleasePayload(d.fallback_release) : null;
    if (status === 'completed' && (deliveredMsgs.length > 0 || deliveredRecs.length > 0 || jobCfg.deferredRetry || fallbackRel)) {
      const mergedCfg: Partial<EncoderConfig> = { ...jobCfg };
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
      await env.DB.prepare('UPDATE jobs SET config_json = ? WHERE id = ?')
        .bind(JSON.stringify(mergedCfg), jobId)
        .run();
    }
    const targetChatId = jobCfg.tgMeta?.chatId ? String(jobCfg.tgMeta.chatId).trim() : null;
    const targetChatIds =
      Array.isArray(jobCfg.telegramRecipients) && jobCfg.telegramRecipients.length > 0
        ? jobCfg.telegramRecipients.map((c) => String(c || '').trim()).filter((c) => /^\d{5,16}$/.test(c))
        : targetChatId
          ? [targetChatId]
          : null;
    const settings = await getAppSettings(env);

    const outInfoObj =
      d.output_info && typeof d.output_info === 'object' ? (d.output_info as Record<string, unknown>) : null;
    ctx.waitUntil(
      (async () => {
        const jobVis: JobVisibility = jobRow?.visibility === 'private' ? 'private' : 'shared';
        let sbCleaned = false;
        if (status === 'completed' && jobCfg.seedboxHash && jobCfg.seedboxOwned && jobCfg.seedboxCleanup === 'delete_after') {
          sbCleaned = await maybeAutoCleanupSeedboxHash(env, jobCfg.seedboxHash).catch(() => false);
          if (sbCleaned) {
            await logActivity(env, {
              level: 'info',
              category: 'seedbox',
              action: 'seedbox.cleanup',
              message: `Auto-removed completed Squash torrent (${jobCfg.seedboxHash.slice(0, 10)}) from Seedbox`,
              entityId: jobId,
              visibility: jobVis,
              details: { hash: jobCfg.seedboxHash },
            });
          }
        }
        await logActivity(env, {
          level: status === 'completed' ? 'ok' : 'err',
          category: 'job',
          action: status === 'completed' ? 'job.completed' : 'job.failed',
          message:
            status === 'completed'
              ? `Completed "${(jobRow?.title || jobId).slice(0, 90)}" (${files.length} file${files.length === 1 ? '' : 's'})`
              : `Failed "${(jobRow?.title || jobId).slice(0, 90)}": ${String(d.error_message || 'Unknown error').slice(0, 180)}`,
          entityId: jobId,
          visibility: jobVis,
          details: {
            engine: jobCfg.torrentEngine || null,
            files: files.length,
            durationSec: typeof d.gh_duration_sec === 'number' ? d.gh_duration_sec : null,
            seedboxCleaned: sbCleaned || undefined,
          },
        });
        await sendCompletionNotifications(
          settings,
          {
            jobId,
            title: jobRow?.title || jobId,
            status,
            inputBytes: typeof d.input_size_bytes === 'number' ? d.input_size_bytes : null,
            outputBytes: typeof d.output_size_bytes === 'number' ? d.output_size_bytes : null,
            firstUrl: files[0]?.url ? String(files[0].url) : null,
            albumUrl: (d.album_url as string | null) || jobRow?.album_url || null,
            albumName: (d.album_name as string | null) || jobRow?.album_name || null,
            error: d.error_message ? String(d.error_message) : null,
            fileCount: files.length,
            durationWallSec: typeof d.gh_duration_sec === 'number' ? d.gh_duration_sec : null,
            destination: (typeof d.destination === 'string' ? d.destination : jobRow?.destination) || 'bunkr',
            telegramDelivered: Boolean(d.telegram_delivered),
            targetChatId,
            targetChatIds,
            torrentUploadedBytes:
              typeof outInfoObj?.torrentUploadedBytes === 'number' ? outInfoObj.torrentUploadedBytes : null,
            torrentRatio: typeof outInfoObj?.torrentRatio === 'number' ? outInfoObj.torrentRatio : null,
            torrentRoute: typeof outInfoObj?.torrentRoute === 'string' ? outInfoObj.torrentRoute : null,
          },
          { botToken: env.TG_BOT_TOKEN, chatId: env.TG_OWNER_ID },
        );
      })(),
    );

    return json({ ok: true });
  }

  // POST /api/webhook/tg-lease — atomic 3-slot MTProto semaphore + encrypted StringSession pool + shared auth FloodWait cooldown
  if (request.method === 'POST' && path === '/api/webhook/tg-lease') {
    const d = JSON.parse(td.decode(bodyBytes) || '{}') as {
      action?: string;
      job_id?: string;
      ttl_sec?: number;
      slot_id?: number;
      supports_pool?: boolean;
      has_local_session?: boolean;
      token_tag?: string;
      session_enc?: string | null;
      invalidate_session?: boolean;
      cooldown_sec?: number;
    };
    const action = String(d.action || 'acquire');
    const jid = String(d.job_id || '').trim().slice(0, 64);
    if (!jid) return errorJson('Missing job_id');
    const ttlMs = Math.max(60, Math.min(600, Number(d.ttl_sec || 240))) * 1000;
    const MAX_TG_SLOTS = 3;
    const TG_LOGIN_STAGGER_MS = 18_000; // Space fresh auth.importBotAuthorization calls to prevent Telegram FloodWait
    const SLOT_IP_COOLDOWN_MS = 18_000; // Clean TCP teardown drain before reusing a pooled StringSession on another IP
    const tokenTag = typeof d.token_tag === 'string' && d.token_tag.trim() ? d.token_tag.trim().slice(0, 24) : null;
    const supportsPool = d.supports_pool === true;
    const hasLocalSession = d.has_local_session === true;

    // On acquire, fast-exit if this job (or in-place relay) was cancelled in the UI/bot while waiting for a slot
    if (action === 'acquire') {
      const relayParent = parseRelayParentId(jid);
      if (relayParent) {
        const prow = await env.DB.prepare('SELECT config_json FROM jobs WHERE id = ?')
          .bind(relayParent)
          .first<{ config_json: string }>();
        const pcfg = safeJsonParse<Partial<EncoderConfig>>(prow?.config_json, {});
        if (pcfg.telegramRelay?.relayId === jid && pcfg.telegramRelay.status === 'cancelled') {
          return json({ ok: true, acquired: false, cancelled: true, retryAfterSec: 0 });
        }
      } else {
        const jrow = await env.DB.prepare('SELECT status FROM jobs WHERE id = ?').bind(jid).first<{ status: string }>();
        if (jrow?.status === 'cancelled') {
          return json({ ok: true, acquired: false, cancelled: true, retryAfterSec: 0 });
        }
      }
    }

    interface PoolSlot {
      slotId: number;
      holder: string | null;
      expiresAt: number;
      releasedAt: number;
      sessionEnc: string | null;
      tokenTag: string | null;
    }
    interface LeaseState {
      slots: PoolSlot[];
      lastLoginAt: number;
      authBlockedUntil: number;
    }

    const emptySlots = (): PoolSlot[] =>
      Array.from({ length: MAX_TG_SLOTS }, (_, i) => ({
        slotId: i,
        holder: null,
        expiresAt: 0,
        releasedAt: 0,
        sessionEnc: null,
        tokenTag: null,
      }));

    const initJson = JSON.stringify({ slots: emptySlots(), lastLoginAt: 0, authBlockedUntil: 0 });
    await env.DB.prepare(
      `INSERT OR IGNORE INTO settings (key, value_json, updated_at) VALUES ('tg_mtproto_lease', ?, datetime('now'))`,
    )
      .bind(initJson)
      .run();

    const parseLease = (raw: string, nowMs: number): LeaseState => {
      const obj = safeJsonParse<Record<string, unknown>>(raw, {});
      const slots = emptySlots();
      if (Array.isArray(obj.slots)) {
        const rawSlots = obj.slots as Array<Record<string, unknown>>;
        // Detect new indexed pool vs legacy active-only array
        const hasSlotIds = rawSlots.some((s) => s && typeof s.slotId === 'number');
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
              sessionEnc: typeof s.sessionEnc === 'string' && s.sessionEnc ? s.sessionEnc : null,
              tokenTag: typeof s.tokenTag === 'string' && s.tokenTag ? s.tokenTag : null,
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
        authBlockedUntil: Number(obj.authBlockedUntil || 0),
      };
    };

    const activeCount = (st: LeaseState): number => st.slots.filter((s) => Boolean(s.holder)).length;

    for (let attempt = 0; attempt < 8; attempt++) {
      const now = Date.now();
      const row = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'tg_mtproto_lease'")
        .first<{ value_json: string }>();
      const rawVal = row?.value_json ?? initJson;
      const cur = parseLease(rawVal, now);

      if (action === 'cooldown') {
        const cdSec = Math.max(10, Math.min(14_400, Math.ceil(Number(d.cooldown_sec || 60))));
        const nextBlocked = Math.max(cur.authBlockedUntil, now + cdSec * 1000);
        const nextSlots = cur.slots.map((s) => {
          if (s.holder !== jid) return s;
          return {
            ...s,
            holder: null,
            expiresAt: 0,
            releasedAt: now,
            sessionEnc: d.invalidate_session ? null : s.sessionEnc,
            tokenTag: d.invalidate_session ? null : s.tokenTag,
          };
        });
        const nextJson = JSON.stringify({ slots: nextSlots, lastLoginAt: now, authBlockedUntil: nextBlocked });
        const upd = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?",
        )
          .bind(nextJson, nowIso(), rawVal)
          .run();
        if (Number(upd.meta?.changes || 0) > 0) {
          return json({ ok: true, authBlockedUntil: nextBlocked, retryAfterSec: Math.min(30, cdSec) });
        }
        continue;
      }

      if (action === 'save_session') {
        const target = cur.slots.find((s) => s.holder === jid || (typeof d.slot_id === 'number' && s.slotId === d.slot_id && s.holder === jid));
        if (!target) return json({ ok: true, saved: false });
        const cleanEnc = d.invalidate_session
          ? null
          : typeof d.session_enc === 'string' && d.session_enc.trim().length > 16 && d.session_enc.trim().length <= 4096
            ? d.session_enc.trim()
            : target.sessionEnc;
        const cleanTag = d.invalidate_session ? null : tokenTag || target.tokenTag;
        const nextSlots = cur.slots.map((s) =>
          s.slotId === target.slotId ? { ...s, sessionEnc: cleanEnc, tokenTag: cleanTag, expiresAt: now + ttlMs } : s,
        );
        const nextJson = JSON.stringify({
          slots: nextSlots,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil,
        });
        const upd = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?",
        )
          .bind(nextJson, nowIso(), rawVal)
          .run();
        if (Number(upd.meta?.changes || 0) > 0) {
          return json({ ok: true, saved: true, slotId: target.slotId });
        }
        continue;
      }

      if (action === 'release') {
        const held = cur.slots.find((s) => s.holder === jid);
        if (!held) return json({ ok: true, released: true });
        const cleanEnc = d.invalidate_session
          ? null
          : typeof d.session_enc === 'string' && d.session_enc.trim().length > 16 && d.session_enc.trim().length <= 4096
            ? d.session_enc.trim()
            : held.sessionEnc;
        const cleanTag = d.invalidate_session ? null : tokenTag || held.tokenTag;
        const nextSlots = cur.slots.map((s) =>
          s.holder === jid
            ? {
                ...s,
                holder: null,
                expiresAt: 0,
                releasedAt: now,
                sessionEnc: cleanEnc,
                tokenTag: cleanTag,
              }
            : s,
        );
        const nextJson = JSON.stringify({
          slots: nextSlots,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil,
        });
        const upd = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?",
        )
          .bind(nextJson, nowIso(), rawVal)
          .run();
        if (Number(upd.meta?.changes || 0) > 0) {
          return json({ ok: true, released: true });
        }
        continue;
      }

      if (action === 'renew') {
        const held = cur.slots.find((s) => s.holder === jid);
        if (!held) return json({ ok: true, acquired: false });
        const nextSlots = cur.slots.map((s) => (s.slotId === held.slotId ? { ...s, expiresAt: now + ttlMs } : s));
        const nextJson = JSON.stringify({
          slots: nextSlots,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil,
        });
        const upd = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?",
        )
          .bind(nextJson, nowIso(), rawVal)
          .run();
        if (Number(upd.meta?.changes || 0) > 0) {
          return json({
            ok: true,
            acquired: true,
            slotId: held.slotId,
            expiresAt: now + ttlMs,
            activeSlots: activeCount({ ...cur, slots: nextSlots }),
            maxSlots: MAX_TG_SLOTS,
          });
        }
        continue;
      }

      // action === 'acquire'
      const existing = cur.slots.find((s) => s.holder === jid);
      if (existing) {
        const nextSlots = cur.slots.map((s) => (s.slotId === existing.slotId ? { ...s, expiresAt: now + ttlMs } : s));
        const nextJson = JSON.stringify({
          slots: nextSlots,
          lastLoginAt: cur.lastLoginAt,
          authBlockedUntil: cur.authBlockedUntil,
        });
        const upd = await env.DB.prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?",
        )
          .bind(nextJson, nowIso(), rawVal)
          .run();
        if (Number(upd.meta?.changes || 0) > 0) {
          const validSession =
            supportsPool && !hasLocalSession && existing.sessionEnc && (!tokenTag || existing.tokenTag === tokenTag)
              ? existing.sessionEnc
              : null;
          return json({
            ok: true,
            acquired: true,
            slotId: existing.slotId,
            sessionEnc: validSession,
            retryAfterSec: 0,
            activeSlots: activeCount({ ...cur, slots: nextSlots }),
            maxSlots: MAX_TG_SLOTS,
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
          maxSlots: MAX_TG_SLOTS,
        });
      }

      const authBlocked = cur.authBlockedUntil > now;
      const authWaitSec = authBlocked ? Math.max(5, Math.ceil((cur.authBlockedUntil - now) / 1000)) : 0;

      // Pick best slot:
      // 1) If runner already has its own local StringSession (same VM download->upload), take any free slot (prefer empty slot so pooled keys stay warm)
      // 2) If runner supports pooling, prefer a free slot with a matching pooled StringSession whose 18s IP-drain cooldown elapsed
      // 3) Otherwise pick a free slot for fresh login (must pass authBlockedUntil AND 18s login stagger!)
      let chosen: PoolSlot | null = null;
      let needsFreshLogin = false;

      if (supportsPool && hasLocalSession) {
        chosen = freeSlots.find((s) => !s.sessionEnc) || freeSlots[0];
        needsFreshLogin = false;
      } else if (supportsPool) {
        const warmReady = freeSlots.find(
          (s) =>
            Boolean(s.sessionEnc) &&
            (!tokenTag || s.tokenTag === tokenTag) &&
            now - s.releasedAt >= SLOT_IP_COOLDOWN_MS,
        );
        if (warmReady) {
          chosen = warmReady;
          needsFreshLogin = false;
        } else {
          // Wait briefly if a warm slot is just finishing its 18s TCP-drain cooldown instead of minting a brand new login!
          const warmCooling = freeSlots.find(
            (s) => Boolean(s.sessionEnc) && (!tokenTag || s.tokenTag === tokenTag) && now - s.releasedAt < SLOT_IP_COOLDOWN_MS,
          );
          if (warmCooling) {
            const waitSec = Math.max(2, Math.ceil((SLOT_IP_COOLDOWN_MS - (now - warmCooling.releasedAt)) / 1000));
            return json({
              ok: true,
              acquired: false,
              retryAfterSec: waitSec,
              reason: 'slot_cooldown',
              activeSlots: activeCount(cur),
              maxSlots: MAX_TG_SLOTS,
            });
          }
          chosen = freeSlots.find((s) => !s.sessionEnc) || freeSlots[0];
          needsFreshLogin = true;
        }
      } else {
        // Legacy runner (e.g. already-running Run #15 jobs): always performs fresh login; protect it with stagger & auth cooldown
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
            reason: 'auth_cooldown',
            activeSlots: activeCount(cur),
            maxSlots: MAX_TG_SLOTS,
          });
        }
        const sinceLast = now - cur.lastLoginAt;
        if (sinceLast < TG_LOGIN_STAGGER_MS) {
          const waitSec = Math.max(2, Math.ceil((TG_LOGIN_STAGGER_MS - sinceLast) / 1000));
          return json({
            ok: true,
            acquired: false,
            retryAfterSec: waitSec,
            reason: 'login_stagger',
            activeSlots: activeCount(cur),
            maxSlots: MAX_TG_SLOTS,
          });
        }
      }

      const chosenId = chosen.slotId;
      const nextSlots = cur.slots.map((s) =>
        s.slotId === chosenId ? { ...s, holder: jid, expiresAt: now + ttlMs } : s,
      );
      const nextLastLoginAt = needsFreshLogin ? now : cur.lastLoginAt;
      const nextJson = JSON.stringify({
        slots: nextSlots,
        lastLoginAt: nextLastLoginAt,
        authBlockedUntil: cur.authBlockedUntil,
      });
      const upd = await env.DB.prepare(
        "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'tg_mtproto_lease' AND value_json = ?",
      )
        .bind(nextJson, nowIso(), rawVal)
        .run();
      if (Number(upd.meta?.changes || 0) > 0) {
        const giveSession =
          supportsPool && !hasLocalSession && !needsFreshLogin && chosen.sessionEnc ? chosen.sessionEnc : null;
        return json({
          ok: true,
          acquired: true,
          slotId: chosenId,
          sessionEnc: giveSession,
          retryAfterSec: 0,
          activeSlots: activeCount({ ...cur, slots: nextSlots }),
          maxSlots: MAX_TG_SLOTS,
        });
      }
    }
    return json({ ok: true, acquired: false, retryAfterSec: 5 });
  }

  // POST /api/webhook/inspect
  if (request.method === 'POST' && path === '/api/webhook/inspect') {
    const d = JSON.parse(td.decode(bodyBytes) || '{}') as Record<string, unknown>;
    const inspId = String(d.inspection_id || '');
    if (!inspId) return errorJson('Missing inspection_id');
    const status = d.status === 'ready' ? 'ready' : 'failed';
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
       WHERE id = ?`,
    )
      .bind(
        status,
        typeof d.source_type === 'string' ? d.source_type : null,
        typeof d.title === 'string' ? d.title : null,
        typeof d.gh_run_id === 'number' ? d.gh_run_id : null,
        Array.isArray(d.files) ? JSON.stringify(d.files) : null,
        typeof d.torrent_b64 === 'string' ? d.torrent_b64 : null,
        typeof d.total_size_bytes === 'number' ? d.total_size_bytes : null,
        d.error_message ? String(d.error_message).slice(0, 800) : null,
        nowIso(),
        inspId,
      )
      .run();
    await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(inspId).run();
    return json({ ok: true });
  }

  // POST /api/webhook/seedbox-tick — called by 1-minute Cloudflare Worker cron to check deferred Seedbox jobs
  if (request.method === 'POST' && path === '/api/webhook/seedbox-tick') {
    const summary = await checkDeferredSeedboxJobs(env, { force: true, source: 'cron' });
    return json({ ok: true, ...summary });
  }

  // POST /api/webhook/maintenance — unified 1-minute background cron tick from squash-edge:
  // 1. Seedbox 100% auto-handoff (exits in 1 SQL query when 0 deferred jobs)
  // 2. Active GitHub job & Telegram relay reconciliation (works even with browser tab closed)
  // 3. Throttled housekeeping (expired previews, old workflow logs if autoPurgeLogs=on, stale inspections, orphaned job_payloads)
  if (request.method === 'POST' && path === '/api/webhook/maintenance') {
    const seedbox = await checkDeferredSeedboxJobs(env, { force: true, source: 'cron' });
    const autoRetry = await checkDeferredRetryJobs(env, { force: true, source: 'cron' }).catch(() => ({
      checked: 0,
      stillOffline: 0,
      dispatched: 0,
      failed: 0,
    }));
    const bunkrTransfer = await checkPendingBunkrTransfers(env, { force: true, source: 'cron' }).catch(() => ({
      reconciled: 0,
      waiting: 0,
      bunkrOnline: null,
      dispatched: 0,
      stillDown: 0,
    }));
    await reconcileActiveJobs(env, { force: true }).catch(() => {});
    await maybeAutoPurgeOldRuns(env).catch(() => {});
    await maybePurgeOldPreviews(env).catch(() => {});

    let cleanedPayloads = 0;
    let cleanedInspections = 0;
    try {
      const lastHkRow = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'last_maintenance_hk_at'")
        .first<{ value_json: string }>();
      const lastHkMs = lastHkRow ? Date.parse(safeJsonParse<string>(lastHkRow.value_json, '')) : 0;
      const nowMs = Date.now();
      if (!Number.isFinite(lastHkMs) || nowMs - lastHkMs >= 3_600_000) {
        const payloadCutoff = new Date(nowMs - 24 * 3_600_000).toISOString();
        const delPay = await env.DB.prepare(
          `DELETE FROM job_payloads
           WHERE created_at < ?
             AND id NOT IN (SELECT id FROM jobs WHERE status NOT IN ('completed','failed','cancelled'))`,
        )
          .bind(payloadCutoff)
          .run();
        cleanedPayloads = Number(delPay.meta?.changes || 0);

        const inspCutoff = new Date(nowMs - 30 * 60_000).toISOString();
        const updInsp = await env.DB.prepare(
          `UPDATE inspections
           SET status = 'failed', error_message = COALESCE(error_message, 'Inspection timed out after 30 minutes.'), updated_at = ?
           WHERE status IN ('queued','running') AND updated_at < ?`,
        )
          .bind(nowIso(), inspCutoff)
          .run();
        cleanedInspections = Number(updInsp.meta?.changes || 0);

        await saveSettingKey(env, 'last_maintenance_hk_at', nowIso()).catch(() => {});
      }
    } catch {
      /* non-fatal housekeeping */
    }

    return json({
      ok: true,
      seedbox,
      autoRetry,
      bunkrTransfer,
      reconciled: true,
      cleanedPayloads,
      cleanedInspections,
    });
  }

  return errorJson('Unknown webhook route', 404);
}

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, env } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  try {
    // 1. Runner webhooks (HMAC-authenticated, separate from browser cookie)
    if (path.startsWith('/api/webhook/')) {
      return await handleWebhook(ctx, path);
    }

    await ensureVisibilitySchema(env);

    // 1b. Telegram Bot webhook (verified via X-Telegram-Bot-Api-Secret-Token + strict owner/allowlist private DM)
    if (path === '/api/telegram/webhook' && request.method === 'POST') {
      return await handleTelegramWebhook(env, request, {
        waitUntil: (p) => ctx.waitUntil(p),
        reconcileActiveJobs: (e, opts) => reconcileActiveJobs(e, opts),
        retryFailedBatch: (e, opts) =>
          retryJobsBatch(e, { dedupeActiveOrCompleted: true, limit: 40, allowPrivate: opts?.allowPrivate }),
        purgeCompletedRuns: async (e) => {
          const r = await purgeCompletedWorkflowRuns(e, { maxAgeHours: 0, limit: 50 });
          if (r.remaining === 0) {
            await saveSettingKey(e, 'last_run_purge_at', nowIso()).catch(() => {});
            lastRunSweepMemMs = Date.now();
          }
          return { deleted: r.deleted, failed: r.failed, remaining: r.remaining };
        },
        listCustomPresets,
        retryJobById: async (e, origId, opts) => {
          const orig = await e.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(origId).first<Record<string, unknown>>();
          if (!orig || (opts?.allowPrivate === false && orig.visibility === 'private')) {
            return { ok: false, error: 'Job not found' };
          }
          const origVis: JobVisibility = orig.visibility === 'private' ? 'private' : 'shared';
          const nextCfg: EncoderConfig = {
            ...BASE_ENCODER_CONFIG,
            ...safeJsonParse<Partial<EncoderConfig>>(orig.config_json as string, {}),
          };
          delete nextCfg.skipEncodeRequested;
          delete nextCfg.skipEncodeDelivery;
          delete nextCfg.skipEncodeRecipients;
          delete nextCfg.seedboxDeferred;
          const appSettings = await getAppSettings(e);
          const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(e) : null;
          let includeSeedbox = false;
          let stagedTgRetry: StagedSeedboxResult | null = null;
          const isSbUri = String(orig.source_url || '').toLowerCase().startsWith('seedbox://');
          if ((nextCfg.torrentEngine === 'seedbox' || isSbUri) && runnerSeedbox) {
            try {
              let tb64: string | null = null;
              if (orig.inspection_id) {
                const iRow = await e.DB.prepare('SELECT torrent_b64 FROM inspections WHERE id = ?')
                  .bind(orig.inspection_id)
                  .first<{ torrent_b64: string | null }>();
                tb64 = iRow?.torrent_b64 ?? null;
              }
              const selSetStr = expandSelectedIndexSet(orig.selected_files as string | null);
              const wantedIds = selSetStr ? new Set(Array.from(selSetStr, (s) => Number(s)).filter((n) => n > 0)) : null;
              const wantedPaths =
                Array.isArray(nextCfg.seedboxSelectedPaths) && nextCfg.seedboxSelectedPaths.length > 0
                  ? new Set(nextCfg.seedboxSelectedPaths.map(normalizeRelPath))
                  : null;
              const staged = await stageTorrentOnSeedbox(e, {
                sourceUrl: String(orig.source_url),
                infoHash: nextCfg.seedboxHash || nextCfg.torrentInfoHash || null,
                torrentB64: tb64,
                wantedIds1Based: wantedIds,
                wantedRelPaths: wantedPaths,
                selectedBytes: typeof orig.input_size_bytes === 'number' ? orig.input_size_bytes : null,
                cleanup: nextCfg.seedboxCleanup || appSettings.seedboxDefaultPrivateCleanup,
                settings: appSettings,
              });
              stagedTgRetry = staged;
              nextCfg.torrentEngine = 'seedbox';
              nextCfg.seedboxHash = staged.hash;
              nextCfg.seedboxOwned = staged.seedboxOwned;
              nextCfg.seedboxSavePath = staged.savePath;
              includeSeedbox = true;
            } catch (sbErr) {
              const msg = sbErr instanceof Error ? sbErr.message : 'Seedbox staging failed';
              await logActivity(e, {
                level: 'err',
                category: 'seedbox',
                action: 'seedbox.stage_failed',
                message: `Telegram retry blocked (Seedbox error for "${String(orig.title).slice(0, 70)}"): ${msg}`,
                entityId: origId,
              });
              return { ok: false, error: `Seedbox staging failed (${msg}). Job was NOT started on GitHub Runner.` };
            }
          } else if (isSbUri) {
            return { ok: false, error: 'Seedbox is not configured or disabled.' };
          } else if (nextCfg.torrentEngine === 'seedbox') {
            nextCfg.torrentEngine = 'runner';
          }
          const isDeferredSb = Boolean(stagedTgRetry && !stagedTgRetry.readyNow);
          const sbPctInit = stagedTgRetry ? Math.max(0, Math.min(1, stagedTgRetry.initialProgress)) : 0;
          const sbLbl = runnerSeedbox?.label || 'Seedbox';
          if (isDeferredSb && stagedTgRetry) {
            nextCfg.seedboxDeferred = true;
            nextCfg.seedboxDeferredMaxParallel = 1;
            nextCfg.seedboxPublicAutoUpload = stagedTgRetry.publicAutoUpload;
            nextCfg.seedboxInitialUpLimitBytes = stagedTgRetry.initialUpLimitBytes;
          } else {
            nextCfg.seedboxDeferred = false;
          }
          const initStatus = isDeferredSb ? 'downloading' : 'queued';
          const initPct = stagedTgRetry ? (isDeferredSb ? Number((12 + sbPctInit * 9).toFixed(1)) : 21.0) : 0;
          const initStage = stagedTgRetry
            ? isDeferredSb
              ? `${sbLbl}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : 'Connecting to peers...'}`
              : `${sbLbl}: Ready (100%) · waiting for GitHub runner...`
            : 'Waiting for GitHub runner...';
          const newId = randomId('j');
          const ts = nowIso();
          const delivery = nextCfg.delivery || (orig.destination === 'telegram' || orig.destination === 'both' ? orig.destination : 'bunkr');
          const tgRetryRecs =
            delivery === 'telegram' || delivery === 'both'
              ? Array.isArray(nextCfg.telegramRecipients) && nextCfg.telegramRecipients.length > 0
                ? nextCfg.telegramRecipients
                : nextCfg.tgMeta?.chatId
                  ? [String(nextCfg.tgMeta.chatId)]
                  : undefined
              : undefined;
          if (tgRetryRecs) nextCfg.telegramRecipients = tgRetryRecs;
          await e.DB.prepare(
            `INSERT INTO jobs (id, title, source_url, source_url_hash, source_type, status, stage_label,
             progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
             selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
            .bind(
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
              ts,
            )
            .run();
          const enc = await encryptPayloadAesGcm(
            {
              job_id: newId,
              title: String(orig.title),
              source_url: String(orig.source_url),
              source_type: String(orig.source_type),
              config: nextCfg,
              file_names: (nextCfg as EncoderConfig & { fileNames?: Record<string, string> }).fileNames || null,
              cookies: null,
              selected_files: orig.selected_files ?? null,
              inspection_id: orig.inspection_id ?? null,
              known_size_bytes: orig.input_size_bytes ?? null,
              album_id: orig.album_id ?? null,
              album_name: orig.album_name ?? null,
              album_url: orig.album_url ?? null,
              delivery,
              tg_meta: nextCfg.tgMeta || null,
              ...(tgRetryRecs ? { telegram_recipients: tgRetryRecs } : {}),
              bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
              ...(includeSeedbox && runnerSeedbox ? { seedbox: runnerSeedbox } : {}),
            },
            e.PAYLOAD_SECRET,
          );
          await e.DB.prepare('INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)')
            .bind(newId, 'job', enc, ts)
            .run();
          if (!isDeferredSb) {
            const dispatched = await dispatchCompressWorkflow(e, [newId], 1);
            await saveDispatchedRunInfo(e, [newId], dispatched);
            await logActivity(e, {
              level: 'ok',
              category: 'telegram',
              action: 'job.retry',
              message: `Retried "${String(orig.title).slice(0, 80)}" via Telegram${includeSeedbox ? ' (Seedbox)' : ''}`,
              entityId: newId,
              visibility: origVis,
              details: { runId: dispatched.runId, engine: nextCfg.torrentEngine || null },
            });
          } else {
            await logActivity(e, {
              level: 'info',
              category: 'seedbox',
              action: 'seedbox.deferred',
              message: `Retried "${String(orig.title).slice(0, 80)}" on ${sbLbl} — GitHub runner will auto-start at 100%`,
              entityId: newId,
              visibility: origVis,
            });
          }
          if ((orig.status === 'failed' || orig.status === 'cancelled') && !orig.release_tag) {
            await e.DB.batch([
              e.DB.prepare('DELETE FROM job_files WHERE job_id = ?').bind(origId),
              e.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(origId),
              e.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(origId),
            ]);
          }
          return { ok: true, newJobId: newId, title: String(orig.title) };
        },
        reassignJobAlbum: reassignSingleJobAlbum,
      });
    }

    // 2. Auth endpoints
    if (path === '/api/auth/status' && request.method === 'GET') {
      const [versions, ownerHash] = await Promise.all([getRoleSessionVersions(env), getOwnerPasswordHash(env)]);
      const token = getCookie(request, SESSION_COOKIE_NAME);
      const check = await verifySessionToken(token, versions, env.SESSION_SECRET);
      let refreshCookie: string | null = null;
      if (check.valid && check.needsRefresh) {
        const fresh = await createSessionToken(versions[check.role], env.SESSION_SECRET, check.role);
        refreshCookie = buildSessionCookieHeader(fresh, request.url);
      }
      return withCookie(
        json({
          authenticated: check.valid,
          appName: env.APP_NAME || 'Squash',
          role: check.valid ? check.role : undefined,
          ownerPasswordConfigured: Boolean(ownerHash),
        }),
        refreshCookie,
      );
    }

    if (path === '/api/auth/login' && request.method === 'POST') {
      let password = '';
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
        const fd = await request.formData();
        password = String(fd.get('password') || '');
      } else {
        const body = await readJsonBody<{ password?: string }>(request);
        password = String(body.password || '');
      }

      let matchedRole: UserRole | null = null;
      if (password.length > 0) {
        const ownerHash = await getOwnerPasswordHash(env);
        if (ownerHash && (await verifyPassword(password, ownerHash))) {
          matchedRole = 'owner';
        } else if (env.APP_PASSWORD_HASH && (await verifyPassword(password, env.APP_PASSWORD_HASH))) {
          matchedRole = 'shared';
        }
      }

      if (!matchedRole) {
        await logActivity(env, {
          level: 'warn',
          category: 'auth',
          action: 'auth.login_failed',
          message: 'Failed login attempt (incorrect password)',
        });
        await new Promise((r) => setTimeout(r, 450));
        return errorJson('Incorrect password', 401);
      }

      const sv = await getRoleSessionVersion(env, matchedRole);
      const token = await createSessionToken(sv, env.SESSION_SECRET, matchedRole);
      const cookie = buildSessionCookieHeader(token, request.url);
      await logActivity(env, {
        level: 'ok',
        category: 'auth',
        action: 'auth.login',
        message: matchedRole === 'owner' ? 'Signed in as Owner' : 'Signed in to Squash dashboard',
        visibility: matchedRole === 'owner' ? 'private' : 'shared',
      });

      // If submitted by native browser form navigation, redirect to / so Chrome Password Manager saves credentials cleanly
      const accept = request.headers.get('Accept') || '';
      if (ct.includes('application/x-www-form-urlencoded') && accept.includes('text/html')) {
        return new Response(null, {
          status: 303,
          headers: { Location: '/', 'Set-Cookie': cookie },
        });
      }
      return withCookie(json({ ok: true, authenticated: true, role: matchedRole }), cookie);
    }

    if (path === '/api/auth/logout' && request.method === 'POST') {
      const versions = await getRoleSessionVersions(env);
      const curTok = getCookie(request, SESSION_COOKIE_NAME);
      const curCheck = await verifySessionToken(curTok, versions, env.SESSION_SECRET);
      await logActivity(env, {
        level: 'info',
        category: 'auth',
        action: 'auth.logout',
        message: 'Signed out of session',
        visibility: curCheck.valid && curCheck.role === 'owner' ? 'private' : 'shared',
      });
      return withCookie(json({ ok: true }), buildClearCookieHeader(request.url));
    }

    // 3. Auth gate + 400-day sliding cookie renewal for every remaining /api/* route
    const roleVersions = await getRoleSessionVersions(env);
    const cookieToken = getCookie(request, SESSION_COOKIE_NAME);
    const verified = await verifySessionToken(cookieToken, roleVersions, env.SESSION_SECRET);
    if (!verified.valid) {
      return errorJson('Authentication required', 401);
    }
    const role: UserRole = verified.role;
    const isOwner = role === 'owner';
    let slidingCookie: string | null = null;
    if (verified.needsRefresh) {
      const fresh = await createSessionToken(roleVersions[role], env.SESSION_SECRET, role);
      slidingCookie = buildSessionCookieHeader(fresh, request.url);
    }

    if (path === '/api/auth/logout-all' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as {
        includeCurrent?: boolean;
        targetRole?: 'self' | 'shared' | 'all';
      };
      const requestedTarget = isOwner ? body.targetRole || 'self' : 'self';
      if (isOwner && requestedTarget === 'shared') {
        await bumpRoleSessionVersion(env, 'shared');
        await logActivity(env, {
          level: 'info',
          category: 'auth',
          action: 'auth.logout_shared',
          message: 'Signed out all Shared access devices',
          visibility: 'private',
        });
        return withCookie(json({ ok: true, loggedOut: false, revokedRole: 'shared' }), slidingCookie);
      }
      const newVersion = await bumpRoleSessionVersion(env, role);
      if (isOwner && requestedTarget === 'all') {
        await bumpRoleSessionVersion(env, 'shared');
      }
      await logActivity(env, {
        level: 'info',
        category: 'auth',
        action: 'auth.logout_all',
        message: body.includeCurrent
          ? 'Revoked all active sessions including current device'
          : requestedTarget === 'all'
            ? 'Revoked all other Owner and Shared sessions'
            : 'Revoked all other device sessions',
        visibility: isOwner ? 'private' : 'shared',
      });
      if (body.includeCurrent) {
        return withCookie(json({ ok: true, loggedOut: true }), buildClearCookieHeader(request.url));
      }
      const fresh = await createSessionToken(newVersion, env.SESSION_SECRET, role);
      return withCookie(json({ ok: true, loggedOut: false }), buildSessionCookieHeader(fresh, request.url));
    }

    if (path === '/api/auth/owner-password' && request.method === 'POST') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const body = await readJsonBody<{ currentPassword?: string; newPassword?: string }>(request);
      const curPw = String(body.currentPassword || '');
      const newPw = String(body.newPassword || '');
      if (newPw.length < 6 || newPw.length > 128) {
        return errorJson('New Owner password must be 6–128 characters.', 400);
      }
      const curHash = await getOwnerPasswordHash(env);
      if (!curHash || !(await verifyPassword(curPw, curHash))) {
        await new Promise((r) => setTimeout(r, 400));
        return errorJson('Current Owner password is incorrect.', 401);
      }
      if (env.APP_PASSWORD_HASH && (await verifyPassword(newPw, env.APP_PASSWORD_HASH))) {
        return errorJson('Owner password must be different from the Shared password.', 400);
      }
      const nextHash = await hashPassword(newPw);
      await saveSettingKey(env, 'owner_password_hash', nextHash);
      const nextVer = await bumpRoleSessionVersion(env, 'owner');
      const fresh = await createSessionToken(nextVer, env.SESSION_SECRET, 'owner');
      await logActivity(env, {
        level: 'ok',
        category: 'auth',
        action: 'auth.owner_password_changed',
        message: 'Updated Owner password and refreshed Owner sessions',
        visibility: 'private',
      });
      return withCookie(json({ ok: true }), buildSessionCookieHeader(fresh, request.url));
    }

    // 4. Bootstrap (fast parallel load of all cloud-synced GUI state)
    if (path === '/api/bootstrap' && request.method === 'GET') {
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
        tgRecipientInfo,
      ] = await Promise.all([
        getComposerState(env, role),
        isOwner ? getComposerState(env, 'shared') : Promise.resolve(undefined),
        isOwner ? getOwnerSettings(env) : Promise.resolve(undefined),
        getPrivateBunkrAlbumIds(env),
        listCustomPresets(env),
        bunkrListAlbums(env).catch(() => []),
        bunkrCheck(env),
        getRepoInfo(env),
        getSeedboxHealth(env, { timeoutMs: 5500, settings: appSettings }),
        getDashboardStats(env, appSettings.monthlyMinuteBudget, isOwner ? 'all' : 'shared'),
        listTelegramRecipients(env).catch(() => ({ configured: false, ownerId: null, recipients: [] })),
      ]);
      const albums = isOwner
        ? rawAlbums.map((a) => ({ ...a, isPrivate: privateAlbumIds.has(String(a.id)) }))
        : rawAlbums.filter((a) => !privateAlbumIds.has(String(a.id)));
      return withCookie(
        json({
          ok: true,
          appName: env.APP_NAME || 'Squash',
          role,
          appSettings: isOwner ? appSettings : redactSettingsForShared(appSettings),
          composerState,
          ...(isOwner ? { ownerSettings, sharedComposerState, privateAlbumIds: Array.from(privateAlbumIds) } : {}),
          customPresets,
          albums,
          stats,
          bunkrHealth,
          repoInfo,
          seedboxHealth,
          telegramConfigured: tgRecipientInfo.configured,
          telegramRecipients: tgRecipientInfo.recipients,
        }),
        slidingCookie,
      );
    }

    // 5. Cloud-synced GUI Settings & Composer State
    if (path === '/api/settings' && request.method === 'GET') {
      const s = await getAppSettings(env);
      return withCookie(
        json({
          ok: true,
          settings: isOwner ? s : redactSettingsForShared(s),
          ...(isOwner ? { ownerSettings: await getOwnerSettings(env) } : {}),
        }),
        slidingCookie,
      );
    }
    if (path === '/api/settings' && request.method === 'PUT') {
      const incoming = await readJsonBody<Partial<AppSettings>>(request);
      const current = await getAppSettings(env);
      const pubClean =
        incoming.seedboxDefaultPublicCleanup === 'keep_seeding' || incoming.seedboxDefaultPublicCleanup === 'delete_after'
          ? incoming.seedboxDefaultPublicCleanup
          : current.seedboxDefaultPublicCleanup;
      const privClean =
        incoming.seedboxDefaultPrivateCleanup === 'keep_seeding' || incoming.seedboxDefaultPrivateCleanup === 'delete_after'
          ? incoming.seedboxDefaultPrivateCleanup
          : current.seedboxDefaultPrivateCleanup;
      const merged: AppSettings = {
        ...DEFAULT_APP_SETTINGS,
        ...current,
        ...incoming,
        // Never allow Shared sessions to overwrite Owner's bot/webhook secrets
        ...(!isOwner
          ? {
              discordWebhookUrl: current.discordWebhookUrl,
              telegramBotToken: current.telegramBotToken,
              telegramChatId: current.telegramChatId,
            }
          : {}),
        monthlyMinuteBudget: Math.max(100, Math.min(100000, Number(incoming.monthlyMinuteBudget ?? current.monthlyMinuteBudget) || 2000)),
        bunkrChunkMb: Math.max(10, Math.min(90, Number(incoming.bunkrChunkMb ?? current.bunkrChunkMb) || 50)),
        seedboxEnabled: typeof incoming.seedboxEnabled === 'boolean' ? incoming.seedboxEnabled : current.seedboxEnabled,
        seedboxQuotaGb: Math.max(50, Math.min(100000, Number(incoming.seedboxQuotaGb ?? current.seedboxQuotaGb) || 500)),
        seedboxCycleResetDay: Math.max(1, Math.min(28, Math.round(Number(incoming.seedboxCycleResetDay ?? current.seedboxCycleResetDay) || 7))),
        seedboxDefaultPublicCleanup: pubClean,
        seedboxDefaultPrivateCleanup: privClean,
        seedboxPrivateMaxRatio: Math.max(0, Math.min(50, Number(incoming.seedboxPrivateMaxRatio ?? current.seedboxPrivateMaxRatio) || 0)),
        seedboxPublicUploadLimitKbps: (() => {
          const v = Number(incoming.seedboxPublicUploadLimitKbps ?? current.seedboxPublicUploadLimitKbps);
          if (!Number.isFinite(v)) return -1;
          if (v < 0) return -1;
          if (v === 0) return 0;
          return Math.max(10, Math.min(2000, Math.round(v)));
        })(),
        seedboxPublicSequential:
          typeof incoming.seedboxPublicSequential === 'boolean'
            ? incoming.seedboxPublicSequential
            : current.seedboxPublicSequential !== false,
      };
      await saveSettingKey(env, 'app_settings', merged);
      await logActivity(env, {
        level: 'info',
        category: 'system',
        action: 'settings.updated',
        message: 'Updated global settings',
        details: { seedboxEnabled: merged.seedboxEnabled, seedboxPublicUploadLimitKbps: merged.seedboxPublicUploadLimitKbps },
      });
      return withCookie(json({ ok: true, settings: isOwner ? merged : redactSettingsForShared(merged) }), slidingCookie);
    }

    if (path === '/api/settings/owner' && request.method === 'PUT') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const incoming = await readJsonBody<Partial<OwnerWorkspaceSettings>>(request);
      const current = await getOwnerSettings(env);
      const merged: OwnerWorkspaceSettings = {
        ...DEFAULT_OWNER_SETTINGS,
        ...current,
        ...incoming,
        defaultDispatchVisibility:
          incoming.defaultDispatchVisibility === 'shared'
            ? 'shared'
            : incoming.defaultDispatchVisibility === 'private'
              ? 'private'
              : current.defaultDispatchVisibility,
      };
      await saveSettingKey(env, 'owner_settings', merged);
      return withCookie(json({ ok: true, ownerSettings: merged }), slidingCookie);
    }

    if (path === '/api/composer-state' && request.method === 'GET') {
      return withCookie(json({ ok: true, state: await getComposerState(env, role) }), slidingCookie);
    }
    if (path === '/api/composer-state' && request.method === 'PUT') {
      const incoming = await readJsonBody<Partial<ComposerSavedState>>(request);
      const current = await getComposerState(env, role);
      const merged: ComposerSavedState = {
        ...DEFAULT_COMPOSER_STATE,
        ...current,
        ...incoming,
        maxParallel: Math.max(
          1,
          Math.min(MAX_PARALLEL_RUNNERS, Number(incoming.maxParallel ?? current.maxParallel) || MAX_PARALLEL_RUNNERS),
        ),
        config: {
          ...BASE_ENCODER_CONFIG,
          ...current.config,
          ...(incoming.config || {}),
        },
      };
      await saveSettingKey(env, composerStateKeyForRole(role), merged);
      return withCookie(json({ ok: true, state: merged }), slidingCookie);
    }

    if (path === '/api/composer-state/shared' && request.method === 'GET') {
      if (!isOwner) return errorJson('Owner access required', 403);
      return withCookie(json({ ok: true, state: await getComposerState(env, 'shared') }), slidingCookie);
    }
    if (path === '/api/composer-state/shared' && request.method === 'PUT') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const incoming = await readJsonBody<Partial<ComposerSavedState>>(request);
      const current = await getComposerState(env, 'shared');
      const merged: ComposerSavedState = {
        ...DEFAULT_COMPOSER_STATE,
        ...current,
        ...incoming,
        maxParallel: Math.max(
          1,
          Math.min(MAX_PARALLEL_RUNNERS, Number(incoming.maxParallel ?? current.maxParallel) || MAX_PARALLEL_RUNNERS),
        ),
        config: {
          ...BASE_ENCODER_CONFIG,
          ...current.config,
          ...(incoming.config || {}),
        },
      };
      await saveSettingKey(env, 'composer_state', merged);
      return withCookie(json({ ok: true, state: merged }), slidingCookie);
    }

    // 6. Custom Presets CRUD (synced in D1)
    if (path === '/api/presets' && request.method === 'GET') {
      return withCookie(json({ ok: true, presets: await listCustomPresets(env) }), slidingCookie);
    }
    if (path === '/api/presets' && request.method === 'POST') {
      const body = await readJsonBody<{ name?: string; description?: string; badge?: string; config?: Partial<EncoderConfig> }>(request);
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) return errorJson('Preset name is required');
      const id = randomId('preset');
      const ts = nowIso();
      const cfg: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...(body.config || {}) };
      await env.DB.prepare(
        'INSERT INTO presets (id, name, description, badge, config_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
        .bind(id, name, String(body.description || '').slice(0, 200), String(body.badge || 'Custom').slice(0, 24), JSON.stringify(cfg), ts, ts)
        .run();
      return withCookie(
        json({ ok: true, preset: { id, name, description: body.description || '', badge: body.badge || 'Custom', estLabel: 'Custom', builtIn: false, config: cfg } }),
        slidingCookie,
      );
    }
    const mPreset = path.match(/^\/api\/presets\/([A-Za-z0-9_-]+)$/);
    if (mPreset && request.method === 'PUT') {
      const body = await readJsonBody<{ name?: string; description?: string; badge?: string; config?: Partial<EncoderConfig> }>(request);
      const cfg: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...(body.config || {}) };
      await env.DB.prepare(
        'UPDATE presets SET name = COALESCE(?, name), description = COALESCE(?, description), badge = COALESCE(?, badge), config_json = ?, updated_at = ? WHERE id = ?',
      )
        .bind(body.name?.trim().slice(0, 60) || null, body.description?.slice(0, 200) ?? null, body.badge?.slice(0, 24) ?? null, JSON.stringify(cfg), nowIso(), mPreset[1])
        .run();
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (mPreset && request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM presets WHERE id = ?').bind(mPreset[1]).run();
      return withCookie(json({ ok: true }), slidingCookie);
    }

    // 7. Instant Free Cloudflare Worker Pre-Flight
    if (path === '/api/preflight' && request.method === 'POST') {
      const body = await readJsonBody<{
        urls?: string[];
        referer?: string;
        userAgent?: string;
        cookie?: string;
        sourceOverride?: SourceType;
        skipHealthCheck?: boolean;
      }>(request);
      const urls = (body.urls || []).map((u) => String(u).trim()).filter(Boolean).slice(0, 25);
      if (!urls.length) return errorJson('Provide at least one URL');

      const appSettings = await getAppSettings(env);
      const checkSeedbox = Boolean(getSeedboxConfig(env) && appSettings.seedboxEnabled !== false);
      const hasGofile = urls.some(isGofileUrl);
      const gofileTokens = hasGofile ? await listGofileTokenPool(env) : [];
      const [bunkrHealth, rawItems] = await Promise.all([
        body.skipHealthCheck ? Promise.resolve(null) : bunkrCheck(env),
        mapWithConcurrency(urls, 5, (u) =>
          runPreflightForUrl(env, u, {
            referer: body.referer,
            userAgent: body.userAgent,
            cookie: body.cookie,
            sourceOverride: body.sourceOverride,
            allowPrivate: isOwner,
            ...(hasGofile ? { gofileTokens } : {}),
          }),
        ),
      ]);
      const items = checkSeedbox
        ? await mapWithConcurrency(rawItems, 5, async (it) => {
            if (it.sourceType !== 'torrent' && it.sourceType !== 'magnet') return it;
            const h = it.infoHash || (it.sourceType === 'magnet' ? extractMagnetInfoHashHex(it.normalizedUrl) : null);
            if (!h) return it;
            const match = await findSeedboxTorrentByHash(env, h, 1800);
            if (!match) return { ...it, infoHash: h };
            const nextFiles = it.files?.length
              ? await annotateFilesWithSeedboxProgress(env, h, it.files, 1800)
              : it.files;
            return { ...it, infoHash: h, seedboxMatch: match, ...(nextFiles ? { files: nextFiles } : {}) };
          })
        : rawItems;
      return withCookie(json({ ok: true, bunkrHealth, items }), slidingCookie);
    }

    // 8. Instant Local .torrent Upload & Parse (0 GitHub Actions minutes!)
    if (path === '/api/inspect/torrent-upload' && request.method === 'POST') {
      const ct = (request.headers.get('Content-Type') || '').toLowerCase();
      let bytes: Uint8Array;
      let fileName = 'uploaded.torrent';
      if (ct.includes('multipart/form-data')) {
        const fd = await request.formData();
        const f = fd.get('file') as unknown;
        if (!f || typeof f !== 'object' || !('arrayBuffer' in f)) return errorJson('Missing .torrent file');
        const fileObj = f as File;
        fileName = fileObj.name || fileName;
        bytes = new Uint8Array(await fileObj.arrayBuffer());
      } else {
        const body = await readJsonBody<{ name?: string; dataB64?: string }>(request);
        if (!body.dataB64) return errorJson('Missing torrent base64 data');
        fileName = body.name || fileName;
        bytes = fromBase64(body.dataB64);
      }
      if (bytes.byteLength > 4_000_000) return errorJson('.torrent file must be under 4 MB');
      const parsed = parseTorrentBytes(bytes);
      const infoHash = await computeTorrentInfoHash(parsed);
      const appSettings = await getAppSettings(env);
      const checkSeedbox = Boolean(getSeedboxConfig(env) && appSettings.seedboxEnabled !== false);
      const [{ files: annotatedFilesRaw, alreadyDoneCount }, seedboxMatch] = await Promise.all([
        annotateTorrentFilesWithHistory(env, infoHash, parsed.files, isOwner),
        checkSeedbox ? findSeedboxTorrentByHash(env, infoHash, 1800) : Promise.resolve(null),
      ]);
      const annotatedFiles = seedboxMatch
        ? await annotateFilesWithSeedboxProgress(env, infoHash, annotatedFilesRaw, 2000)
        : annotatedFilesRaw;
      const id = randomId('insp');
      const safeTorrentUri = `torrent://${id}/${encodeURIComponent(fileName)}`;
      const ts = nowIso();
      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
         VALUES (?, ?, 'torrent', ?, 'ready', ?, ?, ?, ?, ?)`,
      )
        .bind(id, safeTorrentUri, parsed.name, JSON.stringify(parsed.files), toBase64(bytes), parsed.totalSizeBytes, ts, ts)
        .run();
      return withCookie(
        json({
          ok: true,
          inspection: {
            id,
            source_url: safeTorrentUri,
            source_type: 'torrent',
            title: parsed.name,
            status: 'ready',
            total_size_bytes: parsed.totalSizeBytes,
            info_hash: infoHash,
            already_done_count: alreadyDoneCount,
            is_private: parsed.isRatioTracked,
            tracker_tier: parsed.trackerTier,
            tracker_label: parsed.trackerLabel,
            tracker_count: parsed.trackerCount,
            is_v2_only: parsed.isV2Only,
            seedbox_match: seedboxMatch,
            files: annotatedFiles,
          },
        }),
        slidingCookie,
      );
    }

    // 9. Remote Metadata Inspection (instant Seedbox magnet resolve with 0 Actions runs, or inspect.yml fallback!)
    if (path === '/api/inspect/remote' && request.method === 'POST') {
      const body = await readJsonBody<{
        url?: string;
        sourceType?: SourceType;
        referer?: string;
        userAgent?: string;
        cookies?: string;
      }>(request);
      const targetUrl = String(body.url || '').trim();
      if (!targetUrl) return errorJson('URL is required');
      const stype = classifySourceUrl(targetUrl, body.sourceType || 'auto');
      const id = randomId('insp');
      const ts = nowIso();

      // Fast path: magnet metadata resolution directly on Giga-Rapid qBittorrent (stopCondition=MetadataReceived, 0 GitHub runs!)
      if (stype === 'magnet' && targetUrl.toLowerCase().startsWith('magnet:')) {
        const sbRes = await inspectMagnetViaSeedbox(env, targetUrl, 14_000);
        if (sbRes.status === 'ready' && sbRes.files?.length) {
          const histRes = await annotateTorrentFilesWithHistory(env, sbRes.infoHash || null, sbRes.files, isOwner);
          const seedboxMatch = sbRes.alreadyOnSeedbox && sbRes.infoHash
            ? await findSeedboxTorrentByHash(env, sbRes.infoHash, 1800)
            : null;
          await env.DB.prepare(
            `INSERT INTO inspections (id, source_url, source_type, title, status, files_json, torrent_b64, total_size_bytes, created_at, updated_at)
             VALUES (?, ?, 'magnet', ?, 'ready', ?, ?, ?, ?, ?)`,
          )
            .bind(
              id,
              targetUrl,
              sbRes.title || filenameFromUrl(targetUrl),
              JSON.stringify(sbRes.files),
              sbRes.torrentB64 ?? null,
              sbRes.totalSizeBytes ?? null,
              ts,
              ts,
            )
            .run();
          return withCookie(
            json({
              ok: true,
              id,
              status: 'ready',
              via: 'seedbox',
              inspection: {
                id,
                source_url: targetUrl,
                source_type: 'magnet',
                title: sbRes.title || filenameFromUrl(targetUrl),
                status: 'ready',
                total_size_bytes: sbRes.totalSizeBytes ?? null,
                info_hash: sbRes.infoHash || null,
                already_done_count: histRes.alreadyDoneCount,
                is_private: Boolean(sbRes.isPrivate),
                tracker_tier: sbRes.trackerTier || (sbRes.isPrivate ? 'private' : 'public'),
                tracker_label: sbRes.trackerLabel ?? null,
                seedbox_match: seedboxMatch,
                files: histRes.files,
                created_at: ts,
              },
            }),
            slidingCookie,
          );
        }
        if (sbRes.status === 'pending') {
          await env.DB.prepare(
            `INSERT INTO inspections (id, source_url, source_type, title, status, created_at, updated_at)
             VALUES (?, ?, 'magnet', ?, 'running', ?, ?)`,
          )
            .bind(id, targetUrl, filenameFromUrl(targetUrl), ts, ts)
            .run();
          // Also persist encrypted inspect payload in case seedbox times out after 55s and falls back to inspect.yml
          const encFallback = await encryptPayloadAesGcm(
            {
              source_url: targetUrl,
              source_type: 'magnet',
              config: { referer: body.referer || '', userAgent: body.userAgent || '', sourceOverride: body.sourceType || 'auto' },
              cookies: body.cookies || null,
            },
            env.PAYLOAD_SECRET,
          );
          await env.DB.prepare('INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)')
            .bind(id, 'inspect', encFallback, ts)
            .run();
          return withCookie(json({ ok: true, id, status: 'running', via: 'seedbox' }), slidingCookie);
        }
      }

      await env.DB.prepare(
        `INSERT INTO inspections (id, source_url, source_type, title, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'queued', ?, ?)`,
      )
        .bind(id, targetUrl, stype, filenameFromUrl(targetUrl), ts, ts)
        .run();

      const enc = await encryptPayloadAesGcm(
        {
          source_url: targetUrl,
          source_type: stype,
          config: { referer: body.referer || '', userAgent: body.userAgent || '', sourceOverride: body.sourceType || 'auto' },
          cookies: body.cookies || null,
        },
        env.PAYLOAD_SECRET,
      );
      await env.DB.prepare('INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)')
        .bind(id, 'inspect', enc, ts)
        .run();

      try {
        await dispatchInspectWorkflow(env, id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to dispatch inspect workflow';
        await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?")
          .bind(msg, nowIso(), id)
          .run();
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(id).run();
        return errorJson(msg, 502);
      }
      return withCookie(json({ ok: true, id, status: 'queued', via: 'runner' }), slidingCookie);
    }

    const mInsp = path.match(/^\/api\/inspect\/([A-Za-z0-9_-]+)$/);
    if (mInsp && request.method === 'GET') {
      const row = await env.DB.prepare(
        'SELECT id, source_url, source_type, title, status, gh_run_id, files_json, total_size_bytes, error_message, created_at, updated_at FROM inspections WHERE id = ?',
      )
        .bind(mInsp[1])
        .first<Record<string, unknown>>();
      if (!row) return errorJson('Inspection not found', 404);
      if (row.status === 'queued' || row.status === 'running') {
        const ageMs = Date.now() - new Date(String(row.created_at)).getTime();
        // Continue polling Giga-Rapid magnet metadata if initiated via Seedbox (status='running' & no gh_run_id)
        if (row.source_type === 'magnet' && row.status === 'running' && !row.gh_run_id) {
          const timedOutOnSeedbox = ageMs > 55_000;
          const pollRes = await pollSeedboxMagnetInspection(env, String(row.source_url || ''), timedOutOnSeedbox);
          if (pollRes.status === 'ready' && pollRes.files?.length) {
            const tsNow = nowIso();
            await env.DB.prepare(
              `UPDATE inspections SET status = 'ready', title = ?, files_json = ?, torrent_b64 = ?, total_size_bytes = ?, updated_at = ? WHERE id = ?`,
            )
              .bind(
                pollRes.title || String(row.title || 'Torrent'),
                JSON.stringify(pollRes.files),
                pollRes.torrentB64 ?? null,
                pollRes.totalSizeBytes ?? null,
                tsNow,
                mInsp[1],
              )
              .run();
            await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(mInsp[1]).run();
            row.status = 'ready';
            row.title = pollRes.title || row.title;
            row.files_json = JSON.stringify(pollRes.files);
            row.total_size_bytes = pollRes.totalSizeBytes ?? null;
          } else if (pollRes.status === 'unavailable' || timedOutOnSeedbox) {
            // Fall back seamlessly to inspect.yml on GitHub Actions!
            try {
              await dispatchInspectWorkflow(env, mInsp[1]);
              await env.DB.prepare("UPDATE inspections SET status = 'queued', updated_at = ? WHERE id = ?")
                .bind(nowIso(), mInsp[1])
                .run();
              row.status = 'queued';
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'Magnet inspect failed';
              await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = ?, updated_at = ? WHERE id = ?")
                .bind(msg, nowIso(), mInsp[1])
                .run();
              row.status = 'failed';
              row.error_message = msg;
            }
          }
        }
        if ((row.status === 'queued' || row.status === 'running') && ageMs > 11 * 60_000) {
          await env.DB.prepare("UPDATE inspections SET status = 'failed', error_message = 'Inspection timed out after 11 minutes.', updated_at = ? WHERE id = ?")
            .bind(nowIso(), mInsp[1])
            .run();
          row.status = 'failed';
          row.error_message = 'Inspection timed out after 11 minutes.';
        }
      }
      const rawFiles = safeJsonParse<InspectedFileItem[]>(row.files_json as string, []);
      const isTorInsp = row.source_type === 'torrent' || row.source_type === 'magnet';
      const inspHash = isTorInsp ? (extractMagnetInfoHashHex(String(row.source_url || '')) || extractMagnetInfoHash(String(row.source_url || ''))) : null;
      const appSettings = isTorInsp && row.status === 'ready' ? await getAppSettings(env).catch(() => null) : null;
      const checkSb = Boolean(appSettings && appSettings.seedboxEnabled !== false && getSeedboxConfig(env));
      const [histRes, seedboxMatch] = await Promise.all([
        isTorInsp && row.status === 'ready' && rawFiles.length > 0
          ? annotateTorrentFilesWithHistory(env, inspHash, rawFiles, isOwner)
          : Promise.resolve({ files: rawFiles, alreadyDoneCount: 0 }),
        checkSb && inspHash ? findSeedboxTorrentByHash(env, inspHash, 1500) : Promise.resolve(null),
      ]);
      const finalFiles =
        seedboxMatch && inspHash && histRes.files.length > 0
          ? await annotateFilesWithSeedboxProgress(env, inspHash, histRes.files, 1800)
          : histRes.files;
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
            created_at: row.created_at,
          },
        }),
        slidingCookie,
      );
    }

    // 10. Jobs (List + Reconcile, Create Single/Batch, Cancel, Retry, Delete, Release cleanup)
    if (path === '/api/jobs' && request.method === 'GET') {
      const isFast = url.searchParams.get('fast') === '1';
      const recParam = url.searchParams.get('reconcile');
      if (!isFast) {
        const forceRec = recParam === 'force';
        const bgTasks: Array<Promise<unknown>> = [
          checkDeferredSeedboxJobs(env, { force: forceRec, source: 'poll' }).catch(() => {}),
          checkDeferredRetryJobs(env, { force: forceRec, source: 'poll' }).catch(() => {}),
          checkPendingBunkrTransfers(env, { force: forceRec, source: 'poll' }).catch(() => {}),
        ];
        if (recParam !== '0') {
          bgTasks.unshift(
            reconcileActiveJobs(env, { force: forceRec }).catch(() => {}),
            maybeAutoPurgeOldRuns(env).catch(() => {}),
          );
        }
        // Run external reconcilers in parallel with a hard 4.5s budget so slow Bunkr/Seedbox/GitHub
        // responses never cause GET /api/jobs to time out and falsely trigger "api err" in the UI.
        const bgAll = Promise.allSettled(bgTasks);
        ctx.waitUntil(bgAll);
        await Promise.race([bgAll, new Promise((resolve) => setTimeout(resolve, 4500))]);
      }
      const statusFilter = (url.searchParams.get('status') || 'all').toLowerCase();
      const rawScope = (url.searchParams.get('scope') || 'all').toLowerCase();
      const effectiveScope: JobScopeFilter = isOwner
        ? rawScope === 'private'
          ? 'private'
          : rawScope === 'shared'
            ? 'shared'
            : 'all'
        : 'shared';
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const defaultLimit = statusFilter === 'active' ? 200 : 120;
      const limit = Math.max(1, Math.min(250, Number(url.searchParams.get('limit') || defaultLimit)));

      const where: string[] = [];
      const binds: unknown[] = [];
      if (effectiveScope === 'private') {
        where.push("visibility = 'private'");
      } else if (effectiveScope === 'shared') {
        where.push("COALESCE(visibility, 'shared') = 'shared'");
      }
      if (statusFilter === 'active') {
        where.push("status NOT IN ('completed','failed','cancelled')");
      } else if (statusFilter === 'completed' || statusFilter === 'failed' || statusFilter === 'cancelled') {
        where.push('status = ?');
        binds.push(statusFilter);
      }
      if (q) {
        // Use INSTR() instead of SQLite LIKE: avoids SQLITE_MAX_LIKE_PATTERN_LENGTH (50-byte) 500 errors,
        // matches literal `_` and `%` characters in filenames, and supports multi-word queries.
        const tokens = q.slice(0, 240).split(/\s+/).filter(Boolean).slice(0, 6);
        for (const tok of tokens) {
          where.push(
            "(INSTR(LOWER(title), ?) > 0 OR INSTR(LOWER(source_url), ?) > 0 OR INSTR(LOWER(COALESCE(album_name, '')), ?) > 0 OR INSTR(LOWER(id), ?) > 0)",
          );
          binds.push(tok, tok, tok, tok);
        }
      }
      const sql = `SELECT * FROM jobs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC LIMIT ?`;
      binds.push(limit);

      const { results: jobRows } = await env.DB.prepare(sql).bind(...binds).all<Record<string, unknown>>();
      const ids = (jobRows || []).map((r) => String(r.id));
      const filesByJob = new Map<string, JobFileRecord[]>();
      const previewJobIds = new Set<string>();
      const previewMetaByJob = new Map<string, { thumbUrl?: string | null; fullUrl?: string | null; frames?: number | null }>();
      const previewItemsByJob = new Map<string, JobPreviewItem[]>();
      await ensurePreviewTable(env).catch(() => {});
      ctx.waitUntil(maybePurgeOldPreviews(env).catch(() => {}));
      const cutoffIso = previewCutoffIso();
      if (ids.length > 0) {
        // Chunk IN() queries safely (D1 bind limit) and batch job_files + job_previews + job_item_previews in 1 round-trip
        for (let i = 0; i < ids.length; i += 40) {
          const slice = ids.slice(i, i + 40);
          const placeholders = slice.map(() => '?').join(',');
          const bRes = await env.DB.batch([
            env.DB.prepare(
              `SELECT * FROM job_files WHERE job_id IN (${placeholders}) ORDER BY part_index ASC, created_at ASC`,
            ).bind(...slice),
            env.DB.prepare(
              `SELECT job_id, thumb_asset_id, full_asset_id, frames, width, height FROM job_previews
               WHERE job_id IN (${placeholders}) AND ((full_asset_id IS NOT NULL AND full_asset_id != '') OR created_at >= ?)`,
            ).bind(...slice, cutoffIso),
            env.DB.prepare(
              `SELECT job_id, file_index, file_name, thumb_asset_id, full_asset_id, frames, width, height FROM job_item_previews
               WHERE job_id IN (${placeholders}) AND ((full_asset_id IS NOT NULL AND full_asset_id != '') OR created_at >= ?)
               ORDER BY file_index ASC`,
            ).bind(...slice, cutoffIso),
          ]);
          const fRows = (bRes[0]?.results as JobFileRecord[] | undefined) || [];
          for (const fr of fRows) {
            const list = filesByJob.get(fr.job_id) || [];
            list.push(fr);
            filesByJob.set(fr.job_id, list);
          }
          const pRows =
            (bRes[1]?.results as Array<{
              job_id: string;
              thumb_asset_id: string | null;
              full_asset_id: string | null;
              frames: number | null;
              width: number | null;
              height: number | null;
            }> | undefined) || [];
          for (const pr of pRows) {
            if (!pr?.job_id) continue;
            const jid = String(pr.job_id);
            previewJobIds.add(jid);
            const [tUrl, fUrl] = await Promise.all([
              pr.thumb_asset_id ? signMediaAssetUrl(env, pr.thumb_asset_id) : Promise.resolve(null),
              pr.full_asset_id ? signMediaAssetUrl(env, pr.full_asset_id) : Promise.resolve(null),
            ]);
            previewMetaByJob.set(jid, {
              thumbUrl: tUrl,
              fullUrl: fUrl,
              frames: inferPreviewFrames(pr.frames, pr.width, pr.height),
            });
          }
          const piRows =
            (bRes[2]?.results as Array<{
              job_id: string;
              file_index: number;
              file_name: string | null;
              thumb_asset_id: string | null;
              full_asset_id: string | null;
              frames: number | null;
              width: number | null;
              height: number | null;
            }> | undefined) || [];
          for (const pir of piRows) {
            if (!pir?.job_id) continue;
            const [tUrl, fUrl] = await Promise.all([
              pir.thumb_asset_id ? signMediaAssetUrl(env, pir.thumb_asset_id) : Promise.resolve(null),
              pir.full_asset_id ? signMediaAssetUrl(env, pir.full_asset_id) : Promise.resolve(null),
            ]);
            const list = previewItemsByJob.get(pir.job_id) || [];
            list.push({
              fileIndex: Number(pir.file_index),
              fileName: pir.file_name ?? null,
              ...(tUrl ? { thumbUrl: tUrl } : {}),
              ...(fUrl ? { fullUrl: fUrl } : {}),
              frames: inferPreviewFrames(pir.frames, pir.width, pir.height),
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
          previewMetaByJob.get(jid) || null,
        );
      });
      const appSettings = await getAppSettings(env);
      // Enrich queued Seedbox jobs with live Giga-Rapid download progress so UI never sits stuck at 0% while Seedbox downloads
      if (!isFast && appSettings.seedboxEnabled !== false) {
        const queuedSbHashes = Array.from(
          new Set(
            jobs
              .filter((j) => j.status === 'queued' && j.config?.torrentEngine === 'seedbox' && j.config?.seedboxHash)
              .map((j) => String(j.config.seedboxHash || '').trim().toLowerCase())
              .filter(Boolean),
          ),
        );
        if (queuedSbHashes.length > 0) {
          const { label: sbLabel, byHash } = await getSeedboxTorrentsByHashes(env, queuedSbHashes, 3500);
          const liveNow = nowIso();
          for (const j of jobs) {
            if (j.status !== 'queued' || j.config?.torrentEngine !== 'seedbox' || !j.config?.seedboxHash) continue;
            const tor = byHash.get(String(j.config.seedboxHash).trim().toLowerCase());
            if (!tor) continue;
            const pct = Math.max(0, Math.min(100, tor.progress * 100));
            const mappedPct = Number((12 + (pct / 100) * 9).toFixed(1));
            const spd =
              tor.dlspeed >= 1024 * 1024
                ? `${(tor.dlspeed / (1024 * 1024)).toFixed(1)} MB/s`
                : tor.dlspeed >= 1024
                  ? `${Math.round(tor.dlspeed / 1024)} KB/s`
                  : null;
            const eta = tor.eta > 0 && tor.eta < 86400 * 7 ? tor.eta : null;
            const st = String(tor.state || '');
            if (pct >= 99.99) {
              j.progress_pct = 21;
              j.stage_label = `${sbLabel}: Ready (100%) · waiting for GitHub runner...`;
              j.speed_text = null;
              j.eta_sec = null;
            } else if (st === 'metaDL' || st === 'checkingDL' || st === 'allocating') {
              j.status = 'downloading';
              j.progress_pct = mappedPct;
              j.stage_label = `${sbLabel}: ${st === 'metaDL' ? 'Fetching metadata' : 'Checking files'} (${pct.toFixed(1)}%) · runner queued`;
              j.speed_text = spd;
              j.eta_sec = eta;
            } else if (tor.dlspeed > 0) {
              j.status = 'downloading';
              j.progress_pct = mappedPct;
              j.stage_label = `${sbLabel}: Downloading ${pct.toFixed(1)}% (${tor.numSeeds}s/${tor.numLeechs}p) · runner queued`;
              j.speed_text = spd;
              j.eta_sec = eta;
            } else {
              j.status = 'downloading';
              j.progress_pct = mappedPct;
              j.stage_label = `${sbLabel}: Stalled at ${pct.toFixed(1)}% (${tor.numSeeds} seeds, ${tor.numLeechs} peers) · runner queued`;
              j.speed_text = null;
              j.eta_sec = null;
            }
            j.updated_at = liveNow;
          }
        }
      }
      const [stats, scopeAgg] = await Promise.all([
        getDashboardStats(env, appSettings.monthlyMinuteBudget, effectiveScope),
        isOwner
          ? env.DB.prepare(
              `SELECT
                 COUNT(*) AS all_cnt,
                 SUM(CASE WHEN visibility = 'private' THEN 1 ELSE 0 END) AS priv_cnt,
                 SUM(CASE WHEN COALESCE(visibility, 'shared') = 'shared' THEN 1 ELSE 0 END) AS shared_cnt
               FROM jobs`,
            ).first<{ all_cnt: number; priv_cnt: number; shared_cnt: number }>()
          : Promise.resolve(null),
      ]);
      return withCookie(
        json({
          ok: true,
          jobs,
          stats,
          ...(isOwner && scopeAgg
            ? {
                scopeCounts: {
                  all: Number(scopeAgg.all_cnt || 0),
                  private: Number(scopeAgg.priv_cnt || 0),
                  shared: Number(scopeAgg.shared_cnt || 0),
                },
              }
            : {}),
        }),
        slidingCookie,
      );
    }

    if (path === '/api/jobs' && request.method === 'POST') {
      const body = await readJsonBody<{
        items?: Array<{
          url: string;
          sourceUrls?: string[];
          sourceFileNames?: string[];
          title?: string;
          sourceType?: SourceType;
          selectedFiles?: string;
          inspectionId?: string;
          knownSizeBytes?: number | null;
          customName?: string;
          fileNames?: Record<string, string>;
          torrentInfoHash?: string;
          torrentSelectedNames?: string[];
          torrentNoCompress?: boolean;
          torrentBundleNonVideo?: boolean;
          torrentPackZip?: boolean;
          torrentEngine?: 'seedbox' | 'runner';
          seedboxHash?: string;
          seedboxCleanup?: 'keep_seeding' | 'delete_after';
          seedboxRatioLimit?: number | null;
          seedboxSelectedPaths?: string[];
          torrentIsPrivate?: boolean;
          torrentTrackerTier?: 'private' | 'registered' | 'public';
        }>;
        presetId?: string;
        presetName?: string;
        config?: Partial<EncoderConfig>;
        cookies?: string;
        archivePassword?: string;
        albumMode?: 'none' | 'existing' | 'create_new' | 'auto_per_batch';
        albumId?: string;
        albumName?: string;
        albumUrl?: string;
        newAlbumName?: string;
        newAlbumPublic?: boolean;
        maxParallel?: number;
        visibility?: JobVisibility;
      }>(request);

      const jobVisibility: JobVisibility = isOwner ? (body.visibility === 'shared' ? 'shared' : 'private') : 'shared';

      const items = (body.items || []).filter((it) => it && String(it.url || '').trim()).slice(0, 200);
      if (!items.length) return errorJson('Provide at least one source URL or torrent');

      const appSettings = await getAppSettings(env);
      const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
      const anyGofileInBatch = items.some(
        (it) =>
          isGofileUrl(String(it.url || '')) ||
          (Array.isArray(it.sourceUrls) && it.sourceUrls.some((u) => isGofileUrl(String(u || '')))),
      );
      const batchGofileTokens = anyGofileInBatch ? await listGofileTokenPool(env) : [];
      const config: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...(body.config || {}) };
      const rawBatchArcPw =
        (typeof body.archivePassword === 'string' && body.archivePassword.trim()) ||
        (typeof config.archivePassword === 'string' && config.archivePassword.trim()) ||
        '';
      const batchArchivePassword = rawBatchArcPw ? rawBatchArcPw.slice(0, 128) : '';
      delete config.archivePassword;
      delete config.sourceUrls;
      delete config.sourceFileNames;
      const delivery = config.delivery === 'telegram' || config.delivery === 'both' ? config.delivery : 'bunkr';
      let validatedTgRecipients: string[] | undefined;
      if (delivery === 'telegram' || delivery === 'both') {
        const rawRecs =
          Array.isArray(config.telegramRecipients) && config.telegramRecipients.length > 0
            ? config.telegramRecipients
            : config.tgMeta?.chatId
              ? [String(config.tgMeta.chatId)]
              : [];
        const checked = await validateTelegramRecipients(env, rawRecs);
        if (!checked.configured) {
          return errorJson('Telegram bot is not configured yet. Set it up in Settings → Telegram first.', 400);
        }
        if (!checked.valid.length) {
          return errorJson('Select at least one allowed Telegram recipient for Telegram delivery.', 400);
        }
        validatedTgRecipients = checked.valid;
        config.telegramRecipients = checked.valid;
      } else {
        delete config.telegramRecipients;
      }
      const customPresets = await listCustomPresets(env);
      const presetId = body.presetId || 'custom';
      const presetObj = BUILTIN_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      const presetName = body.presetName || presetObj?.name || 'Custom';

      // Atomic Seedbox Staging: group all items sharing the same torrent and stage ONCE in qBittorrent
      // with the union of selected files BEFORE dispatching parallel GitHub Actions runners!
      const stagedByGroup = new Map<string, StagedSeedboxResult>();
      const fallbackWarnings: string[] = [];
      const sbGroupMap = new Map<
        string,
        {
          sourceUrl: string;
          infoHash: string | null;
          inspectionId: string | null;
          wantsAll: boolean;
          ids: Set<number>;
          relPaths: Set<string>;
          totalBytes: number;
          isPrivateHint: boolean;
          trackerTierHint?: 'private' | 'registered' | 'public';
          ratioLimit?: number | null;
          cleanup: 'keep_seeding' | 'delete_after';
          isSeedboxOnly: boolean;
          leaderIdx: number;
        }
      >();
      const itemGroupKey = new Map<number, string>();

      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx];
        const srcUrl = String(it.url).trim();
        const isSbUri = srcUrl.toLowerCase().startsWith('seedbox://');
        const stype =
          it.sourceType && it.sourceType !== 'auto'
            ? it.sourceType
            : classifySourceUrl(srcUrl, config.sourceOverride || 'auto');
        if (stype !== 'torrent' && stype !== 'magnet' && !isSbUri) continue;
        const wantsSeedbox = isSbUri || it.torrentEngine === 'seedbox';
        if (!wantsSeedbox) continue;
        if (!runnerSeedbox) {
          if (isSbUri) return errorJson('Seedbox is not configured or disabled.', 503);
          continue;
        }
        const rawHash = (it.seedboxHash || it.torrentInfoHash || extractMagnetInfoHashHex(srcUrl) || '').trim().toLowerCase();
        const gKey = rawHash || it.inspectionId || srcUrl;
        itemGroupKey.set(idx, gKey);
        let grp = sbGroupMap.get(gKey);
        if (!grp) {
          const defClean = it.torrentIsPrivate
            ? appSettings.seedboxDefaultPrivateCleanup
            : appSettings.seedboxDefaultPublicCleanup;
          const cleanRatio =
            typeof it.seedboxRatioLimit === 'number' && Number.isFinite(it.seedboxRatioLimit)
              ? it.seedboxRatioLimit
              : null;
          grp = {
            sourceUrl: srcUrl,
            infoHash: rawHash || null,
            inspectionId: it.inspectionId || null,
            wantsAll: false,
            ids: new Set<number>(),
            relPaths: new Set<string>(),
            totalBytes: 0,
            isPrivateHint: Boolean(it.torrentIsPrivate),
            trackerTierHint: it.torrentTrackerTier,
            ratioLimit: cleanRatio,
            cleanup: it.seedboxCleanup === 'delete_after' || it.seedboxCleanup === 'keep_seeding' ? it.seedboxCleanup : defClean,
            isSeedboxOnly: isSbUri,
            leaderIdx: idx,
          };
          sbGroupMap.set(gKey, grp);
        }
        if (!it.selectedFiles || it.selectedFiles === 'all') {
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
        if (typeof it.knownSizeBytes === 'number' && it.knownSizeBytes > 0) {
          grp.totalBytes += it.knownSizeBytes;
        }
      }

      for (const [gKey, grp] of sbGroupMap.entries()) {
        try {
          let torrentB64: string | null = null;
          if (grp.inspectionId) {
            const iRow = await env.DB.prepare('SELECT torrent_b64 FROM inspections WHERE id = ?')
              .bind(grp.inspectionId)
              .first<{ torrent_b64: string | null }>();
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
            settings: appSettings,
          });
          stagedByGroup.set(gKey, staged);
          await logActivity(env, {
            level: 'ok',
            category: 'seedbox',
            action: 'seedbox.stage_ok',
            message: staged.alreadyPresent
              ? `Matched existing torrent on Seedbox (${staged.hash.slice(0, 10)})`
              : `Staged torrent on Seedbox (${staged.hash.slice(0, 10)} · ${staged.trackerTier})`,
            entityId: staged.hash,
            visibility: jobVisibility,
            details: { alreadyPresent: staged.alreadyPresent, trackerTier: staged.trackerTier, owned: staged.seedboxOwned },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Seedbox staging failed';
          await logActivity(env, {
            level: 'err',
            category: 'seedbox',
            action: 'seedbox.stage_failed',
            message: `Seedbox staging failed (${msg}) — dispatch aborted to avoid silent GitHub WARP fallback`,
            entityId: grp.infoHash || null,
            visibility: jobVisibility,
          });
          return errorJson(
            `Seedbox staging failed (${msg}). Nothing was started on GitHub Runner — retry in a moment or switch Download to Runner.`,
            502,
          );
        }
      }

      // Handle Bunkr album resolution ONCE for the entire batch
      let albumId: string | null = null;
      let albumName: string | null = null;
      let albumUrl: string | null = null;
      let createdAlbum: Awaited<ReturnType<typeof bunkrCreateAlbum>> | null = null;
      const needsBunkrAlbum = delivery !== 'telegram';
      const mode = body.albumMode || 'none';
      if (needsBunkrAlbum && mode === 'existing' && body.albumId) {
        const reqAlbId = String(body.albumId);
        if (!isOwner) {
          const privSet = await getPrivateBunkrAlbumIds(env);
          if (privSet.has(reqAlbId)) {
            return errorJson('Selected Bunkr album is not available.', 403);
          }
        }
        albumId = reqAlbId;
        albumName = body.albumName || null;
        albumUrl = body.albumUrl || null;
      } else if (needsBunkrAlbum && (mode === 'create_new' || mode === 'auto_per_batch')) {
        const autoTitle =
          mode === 'create_new' && body.newAlbumName?.trim()
            ? body.newAlbumName.trim()
            : `Batch · ${items[0].title || filenameFromUrl(items[0].url)}`.slice(0, 80);
        try {
          const created = await bunkrCreateAlbum(env, autoTitle, 'Created by Squash Video Compressor', Boolean(body.newAlbumPublic));
          createdAlbum = created;
          albumId = String(created.id);
          albumName = created.name;
          albumUrl = created.url;
          if (jobVisibility === 'private') {
            await addPrivateBunkrAlbumId(env, albumId).catch(() => {});
            createdAlbum = { ...created, isPrivate: true };
          }
        } catch (err) {
          if (!config.fallbackToRelease) {
            return errorJson(`Could not create Bunkr album: ${err instanceof Error ? err.message : 'error'}`, 502);
          }
        }
      }

      const batchId = items.length > 1 ? randomId('batch') : null;
      const maxParallel = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Number(body.maxParallel || MAX_PARALLEL_RUNNERS)));
      const ts = nowIso();
      const createdJobIds: string[] = [];
      const immediateDispatchIds: string[] = [];
      const deferredJobIds: string[] = [];
      const sbLabelName = runnerSeedbox?.label || 'Seedbox';
      const insertStmts: ReturnType<Env['DB']['prepare']>[] = [];

      for (let itemIdx = 0; itemIdx < items.length; itemIdx++) {
        const item = items[itemIdx];
        const srcUrl = String(item.url).trim();
        const cleanSourceUrls = Array.isArray(item.sourceUrls)
          ? item.sourceUrls
              .map((u) => String(u || '').trim())
              .filter((u) => /^https?:\/\//i.test(u))
              .slice(0, 64)
          : [];
        const cleanSourceNames = Array.isArray(item.sourceFileNames)
          ? item.sourceFileNames
              .map((n) => String(n || '').trim().slice(0, 240))
              .slice(0, 64)
          : [];
        const isMultiPartJob = cleanSourceUrls.length > 1;
        const stype = item.sourceType && item.sourceType !== 'auto'
          ? item.sourceType
          : isMultiPartJob
            ? 'archive'
            : classifySourceUrl(srcUrl, config.sourceOverride || 'auto');
        const itemCustomName = typeof item.customName === 'string' ? item.customName.trim().slice(0, 180) : '';
        const cleanFileNames: Record<string, string> = {};
        if (item.fileNames && typeof item.fileNames === 'object') {
          for (const [k, v] of Object.entries(item.fileNames)) {
            const ck = String(k || '').trim().slice(0, 240);
            const cv = typeof v === 'string' ? v.trim().slice(0, 180) : '';
            if (ck && cv) cleanFileNames[ck] = cv;
          }
        }
        const hasFileNames = Object.keys(cleanFileNames).length > 0;
        const gKey = itemGroupKey.get(itemIdx);
        const staged = gKey ? stagedByGroup.get(gKey) : undefined;
        const cleanInfoHash =
          staged?.hash ||
          (typeof item.torrentInfoHash === 'string' && /^[a-fA-F0-9]{32,64}$/.test(item.torrentInfoHash.trim())
            ? item.torrentInfoHash.trim().toLowerCase()
            : undefined);
        const cleanSelNames = Array.isArray(item.torrentSelectedNames)
          ? item.torrentSelectedNames.map((n) => String(n || '').trim().slice(0, 240)).filter(Boolean).slice(0, 200)
          : undefined;
        const cleanSelPaths = Array.isArray(item.seedboxSelectedPaths)
          ? item.seedboxSelectedPaths.map((p) => String(p || '').trim().slice(0, 400)).filter(Boolean).slice(0, 400)
          : undefined;
        const sbCleanup =
          item.seedboxCleanup === 'delete_after' || item.seedboxCleanup === 'keep_seeding'
            ? item.seedboxCleanup
            : staged?.isPrivate
              ? appSettings.seedboxDefaultPrivateCleanup
              : appSettings.seedboxDefaultPublicCleanup;

        // Per-job Seedbox readiness: launch GitHub immediately ONLY if this job's assigned files are already 100% on Seedbox
        let itemReadyNow = true;
        let itemInitialProg = 1;
        if (staged) {
          itemReadyNow = staged.readyNow;
          itemInitialProg = Math.max(0, Math.min(1, staged.initialProgress));
          const hasFilter = Boolean(
            (item.selectedFiles && item.selectedFiles !== 'all') || (cleanSelPaths && cleanSelPaths.length > 0),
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
        const initStatus = isDeferredSb ? 'downloading' : 'queued';
        const initPct = staged ? (isDeferredSb ? Number((12 + itemInitialProg * 9).toFixed(1)) : 21.0) : 0;
        const initStage = staged
          ? isDeferredSb
            ? `${sbLabelName}: ${itemInitialProg > 0 ? `Downloading ${(itemInitialProg * 100).toFixed(1)}%` : 'Connecting to peers...'}`
            : `${sbLabelName}: Ready (100%) · waiting for GitHub runner...`
          : 'Waiting for GitHub runner...';

        const itemConfig: EncoderConfig & { fileNames?: Record<string, string> } = {
          ...config,
          ...(itemCustomName ? { customName: itemCustomName } : {}),
          ...(hasFileNames ? { fileNames: cleanFileNames } : {}),
          ...(isMultiPartJob ? { sourceUrls: cleanSourceUrls, sourceFileNames: cleanSourceNames } : {}),
          ...(cleanInfoHash ? { torrentInfoHash: cleanInfoHash } : {}),
          ...(cleanSelNames?.length ? { torrentSelectedNames: cleanSelNames } : {}),
          ...(typeof item.torrentNoCompress === 'boolean' ? { torrentNoCompress: item.torrentNoCompress } : {}),
          ...(typeof item.torrentBundleNonVideo === 'boolean' ? { torrentBundleNonVideo: item.torrentBundleNonVideo } : {}),
          ...(typeof item.torrentPackZip === 'boolean' ? { torrentPackZip: item.torrentPackZip } : {}),
          ...(staged
            ? {
                torrentEngine: 'seedbox' as const,
                seedboxHash: staged.hash,
                seedboxOwned: staged.seedboxOwned,
                seedboxCleanup: staged.seedboxOwned ? sbCleanup : 'keep_seeding',
                seedboxSavePath: staged.savePath,
                ...(cleanSelPaths?.length ? { seedboxSelectedPaths: cleanSelPaths } : {}),
                ...(isDeferredSb
                  ? {
                      seedboxDeferred: true,
                      seedboxDeferredMaxParallel: maxParallel,
                      seedboxPublicAutoUpload: Boolean(staged.publicAutoUpload && isGroupLeader),
                      seedboxInitialUpLimitBytes: staged.initialUpLimitBytes,
                    }
                  : { seedboxDeferred: false }),
              }
            : stype === 'torrent' || stype === 'magnet'
              ? { torrentEngine: 'runner' as const }
              : {}),
        };
        const title = (itemCustomName || item.title || config.customName || filenameFromUrl(srcUrl)).trim().slice(0, 160);
        const jobId = randomId('j');
        const urlHash = await sha256Hex(isMultiPartJob ? [...cleanSourceUrls].sort().join('\n') : srcUrl);

        insertStmts.push(
          env.DB.prepare(
            `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
             progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
             selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
            ts,
          ),
        );

        const itemNeedsGofile =
          batchGofileTokens.length > 0 &&
          (isGofileUrl(srcUrl) || cleanSourceUrls.some((u) => isGofileUrl(u)));
        const enc = await encryptPayloadAesGcm(
          {
            job_id: jobId,
            title,
            source_url: srcUrl,
            ...(isMultiPartJob ? { source_urls: cleanSourceUrls, source_file_names: cleanSourceNames } : {}),
            ...(batchArchivePassword ? { archive_password: batchArchivePassword } : {}),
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
            ...(validatedTgRecipients ? { telegram_recipients: validatedTgRecipients } : {}),
            ...(itemNeedsGofile ? { gofile_tokens: batchGofileTokens } : {}),
            bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
            ...(staged && runnerSeedbox
              ? {
                  seedbox: {
                    ...runnerSeedbox,
                    tracker_tier: staged.trackerTier,
                    public_auto_upload: Boolean(staged.publicAutoUpload && isGroupLeader),
                    initial_up_limit_bytes: staged.initialUpLimitBytes,
                  },
                }
              : {}),
          },
          env.PAYLOAD_SECRET,
        );

        insertStmts.push(
          env.DB.prepare('INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)').bind(
            jobId,
            'job',
            enc,
            ts,
          ),
        );

        createdJobIds.push(jobId);
        if (isDeferredSb) {
          deferredJobIds.push(jobId);
        } else {
          immediateDispatchIds.push(jobId);
        }
      }

      // Batch all job + payload inserts in chunks of 24 statements (fast even for 100-200 jobs!)
      for (let i = 0; i < insertStmts.length; i += 24) {
        await env.DB.batch(insertStmts.slice(i, i + 24));
      }

      if (immediateDispatchIds.length > 0) {
        try {
          const dispatched = await dispatchCompressWorkflow(
            env,
            immediateDispatchIds,
            Math.min(maxParallel, immediateDispatchIds.length),
          );
          await saveDispatchedRunInfo(env, immediateDispatchIds, dispatched);
          const sbCount = stagedByGroup.size;
          await logActivity(env, {
            level: 'ok',
            category: 'job',
            action: 'job.dispatch',
            message: `Dispatched ${immediateDispatchIds.length} job${immediateDispatchIds.length === 1 ? '' : 's'} (${sbCount > 0 ? 'Seedbox' : 'Runner'}, cap ${Math.min(maxParallel, immediateDispatchIds.length)}×)${deferredJobIds.length > 0 ? ` · ${deferredJobIds.length} waiting on ${sbLabelName}` : ''}`,
            entityId: batchId || immediateDispatchIds[0] || null,
            visibility: jobVisibility,
            details: {
              count: immediateDispatchIds.length,
              deferred: deferredJobIds.length,
              maxParallel: Math.min(maxParallel, immediateDispatchIds.length),
              runId: dispatched.runId,
              seedboxGroups: sbCount,
            },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'GitHub workflow dispatch failed';
          const failTs = nowIso();
          const failStmts: ReturnType<Env['DB']['prepare']>[] = [];
          for (const jid of immediateDispatchIds) {
            failStmts.push(
              env.DB.prepare(
                "UPDATE jobs SET status = 'failed', stage_label = 'Dispatch Failed', error_message = ?, updated_at = ?, completed_at = ? WHERE id = ?",
              ).bind(msg, failTs, failTs, jid),
              env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jid),
            );
          }
          for (let i = 0; i < failStmts.length; i += 24) {
            await env.DB.batch(failStmts.slice(i, i + 24)).catch(() => {});
          }
          await logActivity(env, {
            level: 'err',
            category: 'github',
            action: 'job.dispatch_failed',
            message: `GitHub dispatch failed (${immediateDispatchIds.length} job(s)): ${msg}`,
            entityId: batchId || immediateDispatchIds[0] || null,
            visibility: jobVisibility,
          });
          return errorJson(msg, 502);
        }
      } else if (deferredJobIds.length > 0) {
        await logActivity(env, {
          level: 'info',
          category: 'seedbox',
          action: 'seedbox.deferred',
          message: `Staged ${deferredJobIds.length} job${deferredJobIds.length === 1 ? '' : 's'} on ${sbLabelName} — GitHub runner will auto-start at 100%`,
          entityId: batchId || deferredJobIds[0] || null,
          visibility: jobVisibility,
          details: { deferred: deferredJobIds.length, maxParallel },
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
          ...(fallbackWarnings.length ? { warnings: fallbackWarnings } : {}),
        }),
        slidingCookie,
      );
    }

    // Reassign Bunkr album destination on one or more active/running jobs
    if (path === '/api/jobs/album' && request.method === 'PATCH') {
      const body = await readJsonBody<{
        jobIds?: string[];
        albumMode?: 'none' | 'existing' | 'create_new';
        albumId?: string;
        albumName?: string;
        albumUrl?: string;
        newAlbumName?: string;
        newAlbumPublic?: boolean;
      }>(request);

      const jobIds = Array.from(
        new Set((body.jobIds || []).map((id) => String(id || '').trim()).filter((id) => /^[A-Za-z0-9_-]{4,64}$/.test(id))),
      ).slice(0, 100);
      if (!jobIds.length) return errorJson('Select at least one active job');

      const mode = body.albumMode || 'none';
      let albumId: string | null = null;
      let albumName: string | null = null;
      let albumUrl: string | null = null;
      let createdAlbum: Awaited<ReturnType<typeof bunkrCreateAlbum>> | null = null;

      if (mode === 'existing') {
        const rawId = String(body.albumId || '').trim();
        if (!rawId) return errorJson('Select a target Bunkr album');
        if (!isOwner) {
          const privSet = await getPrivateBunkrAlbumIds(env);
          if (privSet.has(rawId)) return errorJson('Selected Bunkr album is not available.', 403);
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
      } else if (mode === 'create_new') {
        const name = (body.newAlbumName || '').trim();
        if (!name) return errorJson('Enter a name for the new Bunkr album');
        try {
          createdAlbum = await bunkrCreateAlbum(env, name, 'Created by Squash Video Compressor', Boolean(body.newAlbumPublic));
          albumId = String(createdAlbum.id);
          albumName = createdAlbum.name;
          albumUrl = createdAlbum.url;
        } catch (err) {
          return errorJson(`Could not create Bunkr album: ${err instanceof Error ? err.message : 'error'}`, 502);
        }
      }

      const ts = nowIso();
      const updatedIds: string[] = [];
      const uploadingIds: string[] = [];
      const skippedIds: string[] = [];
      let anyUpdatedShared = false;

      for (const jid of jobIds) {
        const row = await env.DB.prepare('SELECT id, status, visibility FROM jobs WHERE id = ?')
          .bind(jid)
          .first<{ id: string; status: string; visibility?: string | null }>();
        if (!row || (!isOwner && row.visibility === 'private') || ['completed', 'failed', 'cancelled'].includes(row.status)) {
          skippedIds.push(jid);
          continue;
        }
        if (row.visibility !== 'private') anyUpdatedShared = true;
        await env.DB.prepare(
          `UPDATE jobs SET album_id = ?, album_name = ?, album_url = ?, updated_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`,
        )
          .bind(albumId, albumName, albumUrl, ts, jid)
          .run();
        updatedIds.push(jid);
        if (row.status === 'uploading') uploadingIds.push(jid);

        // Also update transient encrypted payload if the queued runner has not fetched it yet
        const pRow = await env.DB.prepare('SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?')
          .bind(jid, 'job')
          .first<{ payload_enc: string }>();
        if (pRow?.payload_enc) {
          try {
            const dec = await decryptPayloadAesGcm<Record<string, unknown>>(pRow.payload_enc, env.PAYLOAD_SECRET);
            dec.album_id = albumId;
            dec.album_name = albumName;
            dec.album_url = albumUrl;
            const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
            await env.DB.prepare('UPDATE job_payloads SET payload_enc = ? WHERE id = ?').bind(reEnc, jid).run();
          } catch {
            // Runner will also sync latest destination via GET /api/webhook/destination/:id before uploading
          }
        }
      }

      if (isOwner && createdAlbum && updatedIds.length > 0 && !anyUpdatedShared) {
        await addPrivateBunkrAlbumId(env, String(createdAlbum.id)).catch(() => {});
        createdAlbum = { ...createdAlbum, isPrivate: true };
      }

      return withCookie(
        json({
          ok: true,
          updatedIds,
          uploadingIds,
          skippedIds,
          album: albumId ? { id: albumId, name: albumName, url: albumUrl } : null,
          createdAlbum,
        }),
        slidingCookie,
      );
    }

    if (path === '/api/jobs/failed' && request.method === 'DELETE') {
      const deadVisAnd = isOwner ? '' : "AND COALESCE(visibility, 'shared') = 'shared'";
      const { results: deadRows } = await env.DB.prepare(
        `SELECT id FROM jobs WHERE status IN ('failed','cancelled') AND (release_tag IS NULL OR release_tag = '') ${deadVisAnd} LIMIT 200`,
      ).all<{ id: string }>();
      const deadIds = (deadRows || []).map((r) => r.id);
      if (deadIds.length > 0) {
        await ensurePreviewTable(env).catch(() => {});
      }
      const orphanAssets: string[] = [];
      for (const id of deadIds) {
        const pAss = await env.DB.prepare('SELECT thumb_asset_id, full_asset_id FROM job_previews WHERE job_id = ?').bind(id).first<{ thumb_asset_id: string | null; full_asset_id: string | null }>().catch(() => null);
        if (pAss?.thumb_asset_id) orphanAssets.push(pAss.thumb_asset_id);
        if (pAss?.full_asset_id) orphanAssets.push(pAss.full_asset_id);
        const piAss = await env.DB.prepare('SELECT thumb_asset_id, full_asset_id FROM job_item_previews WHERE job_id = ?').bind(id).all<{ thumb_asset_id: string | null; full_asset_id: string | null }>().catch(() => ({ results: [] }));
        for (const r of piAss.results || []) {
          if (r.thumb_asset_id) orphanAssets.push(r.thumb_asset_id);
          if (r.full_asset_id) orphanAssets.push(r.full_asset_id);
        }
        await env.DB.batch([
          env.DB.prepare('DELETE FROM job_files WHERE job_id = ?').bind(id),
          env.DB.prepare('DELETE FROM job_previews WHERE job_id = ?').bind(id),
          env.DB.prepare('DELETE FROM job_item_previews WHERE job_id = ?').bind(id),
          env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(id),
          env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(id),
        ]);
      }
      if (orphanAssets.length > 0) {
        ctx.waitUntil(deleteGithubMediaAssets(env, orphanAssets));
      }
      return withCookie(json({ ok: true, deleted: deadIds.length }), slidingCookie);
    }

    if (path === '/api/jobs/retry-batch' && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { jobIds?: string[]; dedupe?: boolean };
      const res = await retryJobsBatch(env, {
        jobIds: Array.isArray(body.jobIds) ? body.jobIds : undefined,
        dedupeActiveOrCompleted: body.dedupe !== false,
        allowPrivate: isOwner,
      });
      if (!res.ok) return errorJson(res.error || 'Could not retry failed jobs', 400);
      return withCookie(json(res), slidingCookie);
    }

    // Owner-only: move a job between Private (Owner-only) and Shared history
    const mVis = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/visibility$/);
    if (mVis && request.method === 'PATCH') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const body = await readJsonBody<{ visibility?: JobVisibility }>(request);
      if (body.visibility !== 'private' && body.visibility !== 'shared') {
        return errorJson('visibility must be "private" or "shared"', 400);
      }
      const row = await env.DB.prepare('SELECT id, title FROM jobs WHERE id = ?')
        .bind(mVis[1])
        .first<{ id: string; title: string }>();
      if (!row) return errorJson('Job not found', 404);
      const ts = nowIso();
      await env.DB.batch([
        env.DB.prepare('UPDATE jobs SET visibility = ?, updated_at = ? WHERE id = ?').bind(body.visibility, ts, row.id),
        env.DB.prepare('UPDATE activity_logs SET visibility = ? WHERE entity_id = ?').bind(body.visibility, row.id),
      ]);
      await logActivity(env, {
        level: 'info',
        category: 'job',
        action: 'job.visibility',
        message:
          body.visibility === 'shared'
            ? `Moved "${row.title.slice(0, 75)}" to Shared history`
            : `Marked "${row.title.slice(0, 75)}" as Private (Owner-only)`,
        entityId: row.id,
        visibility: 'private',
      });
      return withCookie(json({ ok: true, id: row.id, visibility: body.visibility }), slidingCookie);
    }

    // Serve lightweight card thumbnail (?size=thumb) or high-res full collage (?size=full), optionally per-file (?idx=1..N)
    const mPrev = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/preview$/);
    if (mPrev && request.method === 'GET') {
      if (!isOwner) {
        const jobVisRow = await env.DB.prepare('SELECT visibility FROM jobs WHERE id = ?')
          .bind(mPrev[1])
          .first<{ visibility?: string | null }>();
        if (!jobVisRow || jobVisRow.visibility === 'private') {
          return errorJson('Preview not found or expired', 404);
        }
      }
      const size = (url.searchParams.get('size') || 'thumb').toLowerCase() === 'full' ? 'full' : 'thumb';
      const col = size === 'full' ? 'full_b64' : 'thumb_b64';
      const assetCol = size === 'full' ? 'full_asset_id' : 'thumb_asset_id';
      const idxRaw = url.searchParams.get('idx');
      const reqIdx = idxRaw && /^\d+$/.test(idxRaw) ? Number(idxRaw) : null;
      await ensurePreviewTable(env);
      let row: { mime_type: string; b64: string; asset_id: string | null; created_at: string } | null = null;
      if (reqIdx !== null && reqIdx >= 1) {
        row = await env.DB.prepare(
          `SELECT mime_type, ${col} AS b64, ${assetCol} AS asset_id, created_at FROM job_item_previews WHERE job_id = ? AND file_index = ?`,
        )
          .bind(mPrev[1], reqIdx)
          .first<{ mime_type: string; b64: string; asset_id: string | null; created_at: string }>();
      }
      if (!row && (reqIdx === null || reqIdx === 1)) {
        row = await env.DB.prepare(
          `SELECT mime_type, ${col} AS b64, ${assetCol} AS asset_id, created_at FROM job_previews WHERE job_id = ?`,
        )
          .bind(mPrev[1])
          .first<{ mime_type: string; b64: string; asset_id: string | null; created_at: string }>();
      }
      if (row?.asset_id) {
        const signed = await signMediaAssetUrl(env, row.asset_id);
        if (signed) {
          return withCookie(
            new Response(null, {
              status: 302,
              headers: { Location: signed, 'Cache-Control': 'private, max-age=3600' },
            }),
            slidingCookie,
          );
        }
      }
      if (!row?.b64 || row.created_at < previewCutoffIso()) {
        return errorJson('Preview not found or expired', 404);
      }
      const bytes = fromBase64(row.b64);
      return withCookie(
        new Response(bytes as BodyInit, {
          status: 200,
          headers: {
            'Content-Type': row.mime_type === 'image/jpeg' ? 'image/jpeg' : 'image/webp',
            'Cache-Control': 'private, max-age=86400, immutable',
            'X-Content-Type-Options': 'nosniff',
          },
        }),
        slidingCookie,
      );
    }

    // Live-rename an active job's title & output filename (runner syncs via GET /api/webhook/destination/:id before upload)
    const mRename = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/rename$/);
    if (mRename && request.method === 'PATCH') {
      const body = await readJsonBody<{ title?: string }>(request);
      const cleanTitle = String(body.title || '')
        .replace(/[\r\n\t\x00-\x1f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 180);
      if (!cleanTitle) return errorJson('Enter a non-empty filename.', 400);

      const row = await env.DB.prepare('SELECT id, status, total_files_count, config_json, visibility FROM jobs WHERE id = ?')
        .bind(mRename[1])
        .first<{ id: string; status: string; total_files_count: number | null; config_json: string; visibility?: string | null }>();
      if (!row || (!isOwner && row.visibility === 'private')) return errorJson('Job not found', 404);
      if (['completed', 'failed', 'cancelled'].includes(row.status)) {
        return errorJson(`Cannot rename a ${row.status} job — only active jobs can be renamed before upload.`, 409);
      }
      if ((row.total_files_count || 1) > 1) {
        return errorJson('Multi-file jobs keep each file’s individual name — single-title rename is only available for single-file jobs.', 400);
      }

      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
      curCfg.customName = cleanTitle;
      const ts = nowIso();
      await env.DB.prepare(
        `UPDATE jobs SET title = ?, config_json = ?, updated_at = ?
         WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`,
      )
        .bind(cleanTitle, JSON.stringify(curCfg), ts, row.id)
        .run();

      // Also mirror into queued encrypted payload if the runner hasn't fetched it yet
      const pRow = await env.DB.prepare('SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?')
        .bind(row.id, 'job')
        .first<{ payload_enc: string }>();
      if (pRow?.payload_enc) {
        try {
          const dec = await decryptPayloadAesGcm<Record<string, unknown>>(pRow.payload_enc, env.PAYLOAD_SECRET);
          const pCfg = (dec.config && typeof dec.config === 'object' ? dec.config : {}) as Record<string, unknown>;
          pCfg.customName = cleanTitle;
          dec.title = cleanTitle;
          dec.config = pCfg;
          const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
          await env.DB.prepare('UPDATE job_payloads SET payload_enc = ? WHERE id = ?').bind(reEnc, row.id).run();
        } catch {
          // Runner will pick up custom_name via GET /api/webhook/destination/:id before uploading
        }
      }

      return withCookie(json({ ok: true, id: row.id, title: cleanTitle, status: row.status }), slidingCookie);
    }

    // Signal an active runner to stop FFmpeg (or skip encode) and upload raw file directly
    const mSkipEnc = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/skip-encode$/);
    if (mSkipEnc && request.method === 'POST') {
      const body = (await request.json().catch(() => ({}))) as { delivery?: DeliveryMode; recipients?: string[] };
      const row = await env.DB.prepare('SELECT id, status, config_json, destination, visibility FROM jobs WHERE id = ?')
        .bind(mSkipEnc[1])
        .first<{ id: string; status: string; config_json: string; destination: string; visibility?: string | null }>();
      if (!row || (!isOwner && row.visibility === 'private')) return errorJson('Job not found', 404);
      const allowedStatuses = new Set(['queued', 'preflight', 'cleanup', 'downloading', 'probing', 'encoding']);
      if (!allowedStatuses.has(row.status)) {
        return errorJson(`Cannot skip compression while job is ${row.status}`, 409);
      }
      const deliveryOverride: DeliveryMode | undefined =
        body.delivery === 'bunkr' || body.delivery === 'telegram' || body.delivery === 'both'
          ? body.delivery
          : undefined;
      const curCfg = {
        ...BASE_ENCODER_CONFIG,
        ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}),
      };
      const nextDest = deliveryOverride || (row.destination === 'telegram' || row.destination === 'both' ? row.destination : 'bunkr');
      let validatedSkipRecs: string[] | undefined;
      if (nextDest === 'telegram' || nextDest === 'both') {
        const rawRecs =
          Array.isArray(body.recipients) && body.recipients.length > 0
            ? body.recipients
            : Array.isArray(curCfg.telegramRecipients) && curCfg.telegramRecipients.length > 0
              ? curCfg.telegramRecipients
              : curCfg.tgMeta?.chatId
                ? [String(curCfg.tgMeta.chatId)]
                : [];
        const checked = await validateTelegramRecipients(env, rawRecs);
        if (!checked.configured) {
          return errorJson('Telegram bot is not configured yet.', 400);
        }
        if (!checked.valid.length) {
          return errorJson('Select at least one Telegram recipient to send raw to Telegram.', 400);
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
      const nextStage =
        row.status === 'probing' || row.status === 'encoding'
          ? 'Stopping encode → sending raw...'
          : 'Will skip encode → send raw after download';
      const ts = nowIso();
      await env.DB.prepare(
        `UPDATE jobs SET config_json = ?, destination = ?, stage_label = ?, updated_at = ?
         WHERE id = ? AND status NOT IN ('completed','failed','cancelled','uploading','splitting')`,
      )
        .bind(JSON.stringify(curCfg), nextDest, nextStage, ts, row.id)
        .run();

      // If runner hasn't fetched transient encrypted payload yet, mirror flag there too
      const pRow = await env.DB.prepare('SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?')
        .bind(row.id, 'job')
        .first<{ payload_enc: string }>();
      if (pRow?.payload_enc) {
        try {
          const dec = await decryptPayloadAesGcm<Record<string, unknown>>(pRow.payload_enc, env.PAYLOAD_SECRET);
          const pCfg = (dec.config && typeof dec.config === 'object' ? dec.config : {}) as Record<string, unknown>;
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
          await env.DB.prepare('UPDATE job_payloads SET payload_enc = ? WHERE id = ?').bind(reEnc, row.id).run();
        } catch {
          // Runner will pick up skip_encode on its very first /api/webhook/progress heartbeat
        }
      }

      return withCookie(json({ ok: true, delivery: nextDest, status: row.status }), slidingCookie);
    }

    // Bulk-add Telegram delivery/recipients to multiple active jobs (live-synced before/after Bunkr upload)
    if (path === '/api/jobs/bulk-send-telegram' && request.method === 'POST') {
      const body = await readJsonBody<{ jobIds?: string[]; recipients?: string[] }>(request);
      const jobIds = Array.isArray(body.jobIds)
        ? Array.from(new Set(body.jobIds.map((x) => String(x || '').trim()).filter((x) => /^[A-Za-z0-9_-]{4,64}$/.test(x))))
        : [];
      if (!jobIds.length) return errorJson('Select at least one active job.');
      const checked = await validateTelegramRecipients(env, body.recipients);
      if (!checked.configured) return errorJson('Telegram bot is not configured yet.', 400);
      if (!checked.valid.length) return errorJson('Select at least one Telegram recipient.', 400);

      const ts = nowIso();
      const updatedIds: string[] = [];
      const uploadingIds: string[] = [];
      const skippedIds: string[] = [];

      for (const jid of jobIds) {
        const row = await env.DB.prepare('SELECT id, status, destination, config_json, visibility FROM jobs WHERE id = ?')
          .bind(jid)
          .first<{ id: string; status: string; destination: string; config_json: string; visibility?: string | null }>();
        if (!row || (!isOwner && row.visibility === 'private') || ['completed', 'failed', 'cancelled'].includes(row.status)) {
          skippedIds.push(jid);
          continue;
        }
        const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
        const nextDest: DeliveryMode = row.destination === 'telegram' ? 'telegram' : 'both';
        const mergedRecs = mergeUniqueRecipientIds(curCfg.telegramRecipients, checked.valid);
        curCfg.delivery = nextDest;
        curCfg.telegramRecipients = mergedRecs;
        await env.DB.prepare(
          `UPDATE jobs SET config_json = ?, destination = ?, updated_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`,
        )
          .bind(JSON.stringify(curCfg), nextDest, ts, jid)
          .run();
        updatedIds.push(jid);
        if (row.status === 'uploading') uploadingIds.push(jid);

        const pRow = await env.DB.prepare('SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?')
          .bind(jid, 'job')
          .first<{ payload_enc: string }>();
        if (pRow?.payload_enc) {
          try {
            const dec = await decryptPayloadAesGcm<Record<string, unknown>>(pRow.payload_enc, env.PAYLOAD_SECRET);
            const pCfg = (dec.config && typeof dec.config === 'object' ? dec.config : {}) as Record<string, unknown>;
            pCfg.delivery = nextDest;
            pCfg.telegramRecipients = mergedRecs;
            dec.delivery = nextDest;
            dec.telegram_recipients = mergedRecs;
            dec.config = pCfg;
            const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
            await env.DB.prepare('UPDATE job_payloads SET payload_enc = ? WHERE id = ?').bind(reEnc, jid).run();
          } catch {
            // Runner will sync via GET /api/webhook/destination/:id
          }
        }
      }

      return withCookie(json({ ok: true, updatedIds, uploadingIds, skippedIds, recipients: checked.valid }), slidingCookie);
    }

    // Cancel an active in-place Bunkr -> Telegram relay for a completed job
    const mSendTgCancel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/send-telegram\/cancel$/);
    if (mSendTgCancel && request.method === 'POST') {
      const row = await env.DB.prepare('SELECT id, config_json, visibility FROM jobs WHERE id = ?')
        .bind(mSendTgCancel[1])
        .first<{ id: string; config_json: string; visibility?: string | null }>();
      if (!row || (!isOwner && row.visibility === 'private')) return errorJson('Job not found', 404);
      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
      const rel = curCfg.telegramRelay;
      if (!rel || !['queued', 'running'].includes(rel.status)) {
        return withCookie(json({ ok: true, alreadyStopped: true }), slidingCookie);
      }
      const ts = nowIso();
      curCfg.telegramRelay = {
        ...rel,
        status: 'cancelled',
        stageLabel: 'Cancelled',
        speedText: null,
        etaSec: null,
        updatedAt: ts,
        completedAt: ts,
      };
      await env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?')
        .bind(JSON.stringify(curCfg), ts, row.id)
        .run();
      await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(rel.relayId).run();
      let ghCancelled = false;
      if (rel.ghRunId) {
        ghCancelled = await cancelWorkflowRun(env, rel.ghRunId).catch(() => false);
      }
      return withCookie(json({ ok: true, ghCancelled }), slidingCookie);
    }

    // Dismiss a finished/failed/cancelled in-place Telegram relay banner
    const mSendTgDismiss = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/send-telegram\/dismiss$/);
    if (mSendTgDismiss && request.method === 'POST') {
      const row = await env.DB.prepare('SELECT id, config_json, visibility FROM jobs WHERE id = ?')
        .bind(mSendTgDismiss[1])
        .first<{ id: string; config_json: string; visibility?: string | null }>();
      if (!row || (!isOwner && row.visibility === 'private')) return errorJson('Job not found', 404);
      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(row.config_json, {}) };
      if (curCfg.telegramRelay && !['queued', 'running'].includes(curCfg.telegramRelay.status)) {
        curCfg.telegramRelay = null;
        await env.DB.prepare('UPDATE jobs SET config_json = ? WHERE id = ?')
          .bind(JSON.stringify(curCfg), row.id)
          .run();
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }

    // Unified Send to Telegram for any active OR completed job (live sync, instant copyMessages, or in-place Bunkr relay)
    const mSendTg = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/send-telegram$/);
    if (mSendTg && request.method === 'POST') {
      const body = await readJsonBody<{ recipients?: string[]; fileIds?: string[]; replaceRecipients?: boolean }>(request);
      const checked = await validateTelegramRecipients(env, body.recipients);
      if (!checked.configured) return errorJson('Telegram bot is not configured yet.', 400);
      if (!checked.valid.length) return errorJson('Select at least one Telegram recipient.', 400);

      const jobRow = await env.DB.prepare(
        'SELECT id, title, status, destination, album_name, album_url, input_size_bytes, duration_sec, config_json, visibility FROM jobs WHERE id = ?',
      )
        .bind(mSendTg[1])
        .first<{
          id: string;
          title: string;
          status: string;
          destination: string;
          album_name: string | null;
          album_url: string | null;
          input_size_bytes: number | null;
          duration_sec: number | null;
          config_json: string;
          visibility?: string | null;
        }>();
      if (!jobRow || (!isOwner && jobRow.visibility === 'private')) return errorJson('Job not found', 404);
      if (jobRow.status === 'failed' || jobRow.status === 'cancelled') {
        return errorJson(`Cannot send a ${jobRow.status} job to Telegram — use Retry instead.`, 409);
      }

      const curCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(jobRow.config_json, {}) };
      const ts = nowIso();

      // PATH A: Active / running job -> live sync (zero extra runner!)
      if (jobRow.status !== 'completed') {
        const nextDest: DeliveryMode = jobRow.destination === 'telegram' ? 'telegram' : 'both';
        const nextRecs = body.replaceRecipients
          ? checked.valid
          : mergeUniqueRecipientIds(curCfg.telegramRecipients, checked.valid);
        curCfg.delivery = nextDest;
        curCfg.telegramRecipients = nextRecs;
        await env.DB.prepare(
          `UPDATE jobs SET config_json = ?, destination = ?, updated_at = ?
           WHERE id = ? AND status NOT IN ('completed','failed','cancelled')`,
        )
          .bind(JSON.stringify(curCfg), nextDest, ts, jobRow.id)
          .run();

        const pRow = await env.DB.prepare('SELECT payload_enc FROM job_payloads WHERE id = ? AND kind = ?')
          .bind(jobRow.id, 'job')
          .first<{ payload_enc: string }>();
        if (pRow?.payload_enc) {
          try {
            const dec = await decryptPayloadAesGcm<Record<string, unknown>>(pRow.payload_enc, env.PAYLOAD_SECRET);
            const pCfg = (dec.config && typeof dec.config === 'object' ? dec.config : {}) as Record<string, unknown>;
            pCfg.delivery = nextDest;
            pCfg.telegramRecipients = nextRecs;
            dec.delivery = nextDest;
            dec.telegram_recipients = nextRecs;
            dec.config = pCfg;
            const reEnc = await encryptPayloadAesGcm(dec, env.PAYLOAD_SECRET);
            await env.DB.prepare('UPDATE job_payloads SET payload_enc = ? WHERE id = ?').bind(reEnc, jobRow.id).run();
          } catch {
            // Runner will sync via GET /api/webhook/destination/:id before & after Bunkr upload
          }
        }
        return withCookie(
          json({
            ok: true,
            mode: 'live_sync',
            status: jobRow.status,
            destination: nextDest,
            recipients: nextRecs,
          }),
          slidingCookie,
        );
      }

      // Completed job: load output files
      const { results: allFileRows } = await env.DB.prepare(
        `SELECT id, job_id, file_name, original_name, input_size_bytes, output_size_bytes, duration_sec,
                url, album_url, destination, part_index, part_total, skipped_reencode, created_at
         FROM job_files WHERE job_id = ? ORDER BY rowid ASC`,
      )
        .bind(jobRow.id)
        .all<JobFileRecord>();
      const allFiles = allFileRows || [];
      if (allFiles.length === 0) {
        return errorJson('This completed job has no recorded output files to send.', 400);
      }

      const reqFileIds = Array.isArray(body.fileIds)
        ? body.fileIds.map((x) => String(x || '').trim()).filter(Boolean)
        : [];
      const targetFiles = reqFileIds.length > 0 ? allFiles.filter((f) => reqFileIds.includes(f.id)) : allFiles;
      if (targetFiles.length === 0) {
        return errorJson('Requested file(s) not found on this job.', 404);
      }
      const isWholeJob = targetFiles.length === allFiles.length;

      // PATH B: Instant zero-runner copyMessages if we already have bot-owned chatId + messageIds for all target files!
      const storedMsgs = normalizeDeliveredMsgRefs(curCfg.telegramDeliveredMsgs);
      if (storedMsgs.length > 0) {
        const matchedGroups: Array<{ fromChatId: string; messageIds: number[]; bunkrUrl?: string | null; albumUrl?: string | null }> = [];
        for (const tf of targetFiles) {
          const tfIdx = allFiles.findIndex((f) => f.id === tf.id);
          const match =
            storedMsgs.find((m) => m.fileIndex === tfIdx) ||
            storedMsgs.find((m) => tf.url && m.fileUrl === tf.url) ||
            storedMsgs.find((m) => m.fileName === tf.file_name);
          if (!match) {
            matchedGroups.length = 0;
            break;
          }
          matchedGroups.push({
            fromChatId: match.chatId,
            messageIds: match.messageIds,
            bunkrUrl: /^https?:\/\//i.test(tf.url || '') ? tf.url : null,
            albumUrl: tf.album_url || jobRow.album_url || null,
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
              if (nextDest === 'bunkr') {
                nextDest = 'both';
                curCfg.delivery = 'both';
              }
            }
            await env.DB.prepare('UPDATE jobs SET config_json = ?, destination = ?, updated_at = ? WHERE id = ?')
              .bind(JSON.stringify(curCfg), nextDest, ts, jobRow.id)
              .run();
            ctx.waitUntil(
              logActivity(env, {
                level: 'ok',
                category: 'telegram',
                action: 'telegram.instant_copy',
                message: `Instant-copied "${jobRow.title.slice(0, 80)}" (${targetFiles.length} file${targetFiles.length === 1 ? '' : 's'}) to ${copyRes.deliveredChatIds.length} user(s)`,
                entityId: jobRow.id,
                visibility: jobRow.visibility === 'private' ? 'private' : 'shared',
              }).catch(() => {}),
            );
            return withCookie(
              json({
                ok: true,
                mode: 'instant',
                deliveredCount: copyRes.deliveredChatIds.length,
                deliveredChatIds: copyRes.deliveredChatIds,
                failedRecipients: copyRes.failedRecipients,
              }),
              slidingCookie,
            );
          }
          // If original Telegram messages weren't missing (e.g. every recipient blocked the bot), surface error directly
          if (!copyRes.sourceMissing) {
            const firstErr = Object.values(copyRes.failedRecipients)[0] || 'Instant Telegram copy failed';
            return errorJson(`Telegram copy failed: ${firstErr}`, 400);
          }
          // If original Telegram messages were deleted, fall through to Path C (Bunkr relay) if downloadable HTTP URLs exist!
        }
      }

      // PATH C: In-place Bunkr / Release -> Telegram relay runner (zero re-encoding, no duplicate job card)
      const httpFiles = targetFiles.filter((f) => /^https?:\/\//i.test(f.url || ''));
      if (httpFiles.length === 0) {
        return errorJson(
          'This Telegram-only job has no Bunkr URL and no stored Telegram message IDs to copy from. Re-run with Retry or send a newer job.',
          409,
        );
      }

      if (curCfg.telegramRelay && ['queued', 'running'].includes(curCfg.telegramRelay.status)) {
        const ageMs = Date.now() - Date.parse(curCfg.telegramRelay.updatedAt || curCfg.telegramRelay.startedAt || '');
        if (!Number.isFinite(ageMs) || ageMs < 20 * 60_000) {
          return errorJson('This job is already sending to Telegram — wait for it to finish or cancel it first.', 409);
        }
      }

      const relayId = `rel_${jobRow.id}__${randomId('r').slice(2, 8)}`;
      const relayState: TelegramRelayState = {
        relayId,
        status: 'queued',
        stageLabel: `Queued for Telegram (${checked.valid.length} recipient${checked.valid.length === 1 ? '' : 's'})...`,
        progressPct: 0,
        speedText: null,
        etaSec: null,
        recipients: checked.valid,
        fileIds: isWholeJob ? undefined : targetFiles.map((f) => f.id),
        ghRunId: null,
        ghRunUrl: null,
        error: null,
        startedAt: ts,
        updatedAt: ts,
        completedAt: null,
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
        destination: f.destination,
      }));

      const hasPrevRow = await env.DB.prepare('SELECT 1 AS ok FROM job_previews WHERE job_id = ? LIMIT 1')
        .bind(jobRow.id)
        .first<{ ok: number }>()
        .catch(() => null);

      const relayPayload = {
        relay_mode: true,
        parent_job_id: jobRow.id,
        relay_id: relayId,
        title: jobRow.title,
        album_name: jobRow.album_name,
        album_url: jobRow.album_url,
        has_parent_preview: Boolean(hasPrevRow?.ok),
        telegram_recipients: checked.valid,
        files: relayFilesPayload,
      };
      const encPayload = await encryptPayloadAesGcm(relayPayload, env.PAYLOAD_SECRET);

      curCfg.telegramRelay = relayState;
      await env.DB.batch([
        env.DB.prepare('UPDATE jobs SET config_json = ?, updated_at = ? WHERE id = ?')
          .bind(JSON.stringify(curCfg), ts, jobRow.id),
        env.DB.prepare(
          `INSERT OR REPLACE INTO job_payloads (id, kind, payload_enc, fetch_count, created_at)
           VALUES (?, 'job', ?, 0, ?)`,
        ).bind(relayId, encPayload, ts),
      ]);

      try {
        await dispatchCompressWorkflow(env, [relayId], 1);
      } catch (err) {
        curCfg.telegramRelay = {
          ...relayState,
          status: 'failed',
          stageLabel: 'Failed to start runner',
          error: err instanceof Error ? err.message : 'GitHub Actions dispatch failed',
          updatedAt: nowIso(),
          completedAt: nowIso(),
        };
        await env.DB.batch([
          env.DB.prepare('UPDATE jobs SET config_json = ? WHERE id = ?').bind(JSON.stringify(curCfg), jobRow.id),
          env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(relayId),
        ]);
        return errorJson(err instanceof Error ? err.message : 'Failed to start Telegram relay runner', 502);
      }

      ctx.waitUntil(
        logActivity(env, {
          level: 'info',
          category: 'telegram',
          action: 'telegram.relay_started',
          message: `Started Bunkr → Telegram relay for "${jobRow.title.slice(0, 80)}" (${httpFiles.length} file${httpFiles.length === 1 ? '' : 's'}) → ${checked.valid.length} user(s)`,
          entityId: jobRow.id,
          visibility: jobRow.visibility === 'private' ? 'private' : 'shared',
        }).catch(() => {}),
      );

      return withCookie(
        json({
          ok: true,
          mode: 'relay',
          relayId,
          fileCount: httpFiles.length,
          recipients: checked.valid,
        }),
        slidingCookie,
      );
    }

    const mCancel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/cancel$/);
    if (mCancel && request.method === 'POST') {
      const res = await cancelJobCleanly(env, mCancel[1], 'web', isOwner);
      if (!res.found) return errorJson('Job not found', 404);
      return withCookie(
        json({
          ok: true,
          ghCancelled: res.ghCancelled,
          cooperativeOnly: res.cooperativeOnly,
          otherActiveSiblings: res.otherActiveSiblings,
          seedboxCleaned: res.seedboxCleaned,
        }),
        slidingCookie,
      );
    }

    const mRetryNow = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/retry-now$/);
    if (mRetryNow && request.method === 'POST') {
      const res = await triggerDeferredRetryNow(env, mRetryNow[1], isOwner);
      if (!res.ok) return errorJson(res.error || 'Could not retry job now', res.error === 'Job not found' ? 404 : 400);
      return withCookie(json({ ok: true, runId: res.runId ?? null }), slidingCookie);
    }

    const mTransferBunkr = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/transfer-bunkr$/);
    if (mTransferBunkr && request.method === 'POST') {
      const res = await triggerBunkrTransferNow(env, mTransferBunkr[1], isOwner);
      if (!res.ok) return errorJson(res.error || 'Could not start Bunkr transfer', 400);
      return withCookie(json({ ok: true, transferId: res.transferId ?? null }), slidingCookie);
    }

    const mRetry = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/retry$/);
    if (mRetry && request.method === 'POST') {
      const orig = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(mRetry[1]).first<Record<string, unknown>>();
      if (!orig || (!isOwner && orig.visibility === 'private')) return errorJson('Job not found', 404);
      const retryVis: JobVisibility = orig.visibility === 'private' ? 'private' : 'shared';
      const body = (await request.json().catch(() => ({}))) as {
        config?: Partial<EncoderConfig>;
        cookies?: string;
        archivePassword?: string;
        presetId?: string;
        presetName?: string;
      };
      const origCfg = { ...BASE_ENCODER_CONFIG, ...safeJsonParse<Partial<EncoderConfig>>(orig.config_json as string, {}) };
      const nextCfg: EncoderConfig = { ...origCfg, ...(body.config || {}) };
      delete nextCfg.skipEncodeRequested;
      delete nextCfg.skipEncodeDelivery;
      delete nextCfg.skipEncodeRecipients;
      delete nextCfg.seedboxDeferred;
      delete nextCfg.deferredRetry;
      delete nextCfg.bunkrTransfer;
      const retryDelivery =
        nextCfg.delivery === 'telegram' || nextCfg.delivery === 'both'
          ? nextCfg.delivery
          : orig.destination === 'telegram' || orig.destination === 'both'
            ? orig.destination
            : 'bunkr';
      let validatedRetryRecs: string[] | undefined;
      if (retryDelivery === 'telegram' || retryDelivery === 'both') {
        const rawRecs =
          Array.isArray(nextCfg.telegramRecipients) && nextCfg.telegramRecipients.length > 0
            ? nextCfg.telegramRecipients
            : nextCfg.tgMeta?.chatId
              ? [String(nextCfg.tgMeta.chatId)]
              : [];
        const checked = await validateTelegramRecipients(env, rawRecs);
        if (!checked.valid.length) {
          return errorJson('Select at least one Telegram recipient before retrying this job.', 400);
        }
        validatedRetryRecs = checked.valid;
        nextCfg.telegramRecipients = checked.valid;
      } else {
        delete nextCfg.telegramRecipients;
      }
      const appSettings = await getAppSettings(env);
      const runnerSeedbox = appSettings.seedboxEnabled !== false ? buildRunnerSeedboxPayload(env) : null;
      let includeSeedbox = false;
      let stagedSingle: StagedSeedboxResult | null = null;
      const isSbUri = String(orig.source_url || '').toLowerCase().startsWith('seedbox://');
      if ((nextCfg.torrentEngine === 'seedbox' || isSbUri) && runnerSeedbox) {
        try {
          let tb64: string | null = null;
          if (orig.inspection_id) {
            const iRow = await env.DB.prepare('SELECT torrent_b64 FROM inspections WHERE id = ?')
              .bind(orig.inspection_id)
              .first<{ torrent_b64: string | null }>();
            tb64 = iRow?.torrent_b64 ?? null;
          }
          const selSetStr = expandSelectedIndexSet(orig.selected_files as string | null);
          const wantedIds = selSetStr ? new Set(Array.from(selSetStr, (s) => Number(s)).filter((n) => n > 0)) : null;
          const wantedPaths =
            Array.isArray(nextCfg.seedboxSelectedPaths) && nextCfg.seedboxSelectedPaths.length > 0
              ? new Set(nextCfg.seedboxSelectedPaths.map(normalizeRelPath))
              : null;
          const staged = await stageTorrentOnSeedbox(env, {
            sourceUrl: String(orig.source_url),
            infoHash: nextCfg.seedboxHash || nextCfg.torrentInfoHash || null,
            torrentB64: tb64,
            wantedIds1Based: wantedIds,
            wantedRelPaths: wantedPaths,
            selectedBytes: typeof orig.input_size_bytes === 'number' ? orig.input_size_bytes : null,
            cleanup: nextCfg.seedboxCleanup || appSettings.seedboxDefaultPrivateCleanup,
            settings: appSettings,
          });
          stagedSingle = staged;
          nextCfg.torrentEngine = 'seedbox';
          nextCfg.seedboxHash = staged.hash;
          nextCfg.seedboxOwned = staged.seedboxOwned;
          nextCfg.seedboxSavePath = staged.savePath;
          includeSeedbox = true;
        } catch (sbErr) {
          const msg = sbErr instanceof Error ? sbErr.message : 'unavailable';
          await logActivity(env, {
            level: 'err',
            category: 'seedbox',
            action: 'seedbox.stage_failed',
            message: `Retry blocked (Seedbox failed for "${String(orig.title).slice(0, 70)}"): ${msg}`,
            entityId: mRetry[1],
          });
          return errorJson(
            `Seedbox staging failed (${msg}). Job was NOT started on GitHub Runner — retry in a moment.`,
            502,
          );
        }
      } else if (isSbUri) {
        return errorJson('Seedbox is not configured or disabled.', 503);
      } else if (nextCfg.torrentEngine === 'seedbox') {
        nextCfg.torrentEngine = 'runner';
      }
      const isDeferredSb = Boolean(stagedSingle && !stagedSingle.readyNow);
      const sbPctInit = stagedSingle ? Math.max(0, Math.min(1, stagedSingle.initialProgress)) : 0;
      const sbLbl = runnerSeedbox?.label || 'Seedbox';
      if (isDeferredSb && stagedSingle) {
        nextCfg.seedboxDeferred = true;
        nextCfg.seedboxDeferredMaxParallel = 1;
        nextCfg.seedboxPublicAutoUpload = stagedSingle.publicAutoUpload;
        nextCfg.seedboxInitialUpLimitBytes = stagedSingle.initialUpLimitBytes;
      } else {
        nextCfg.seedboxDeferred = false;
      }
      const initStatus = isDeferredSb ? 'downloading' : 'queued';
      const initPct = stagedSingle ? (isDeferredSb ? Number((12 + sbPctInit * 9).toFixed(1)) : 21.0) : 0;
      const initStage = stagedSingle
        ? isDeferredSb
          ? `${sbLbl}: ${sbPctInit > 0 ? `Downloading ${(sbPctInit * 100).toFixed(1)}%` : 'Connecting to peers...'}`
          : `${sbLbl}: Ready (100%) · waiting for GitHub runner...`
        : 'Waiting for GitHub runner...';
      const newId = randomId('j');
      const ts = nowIso();

      const rawRetryArcPw =
        (typeof body.archivePassword === 'string' && body.archivePassword.trim()) ||
        (typeof nextCfg.archivePassword === 'string' && nextCfg.archivePassword.trim()) ||
        '';
      const retryArchivePassword = rawRetryArcPw ? rawRetryArcPw.slice(0, 128) : '';
      delete nextCfg.archivePassword;
      const retrySrcUrls = Array.isArray(nextCfg.sourceUrls)
        ? nextCfg.sourceUrls.filter((u) => /^https?:\/\//i.test(String(u || '')))
        : [];
      const retrySrcNames = Array.isArray(nextCfg.sourceFileNames)
        ? nextCfg.sourceFileNames.map((n) => String(n || ''))
        : [];
      await env.DB.prepare(
        `INSERT INTO jobs (id, title, source_url, source_url_hash, source_type, status, stage_label,
         progress_pct, preset_id, preset_name, config_json, album_id, album_name, album_url,
         selected_files, inspection_id, input_size_bytes, destination, visibility, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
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
          ts,
        )
        .run();

      const retryNeedsGofile =
        isGofileUrl(String(orig.source_url || '')) || retrySrcUrls.some((u) => isGofileUrl(u));
      const retryGofileTokens = retryNeedsGofile ? await listGofileTokenPool(env) : [];
      const enc = await encryptPayloadAesGcm(
        {
          job_id: newId,
          title: String(orig.title),
          source_url: String(orig.source_url),
          ...(retrySrcUrls.length > 1 ? { source_urls: retrySrcUrls, source_file_names: retrySrcNames } : {}),
          ...(retryArchivePassword ? { archive_password: retryArchivePassword } : {}),
          source_type: String(orig.source_type),
          config: nextCfg,
          file_names: (nextCfg as EncoderConfig & { fileNames?: Record<string, string> }).fileNames || null,
          cookies: body.cookies?.trim() || null,
          selected_files: orig.selected_files ?? null,
          inspection_id: orig.inspection_id ?? null,
          known_size_bytes: orig.input_size_bytes ?? null,
          album_id: orig.album_id ?? null,
          album_name: orig.album_name ?? null,
          album_url: orig.album_url ?? null,
          delivery: retryDelivery,
          tg_meta: nextCfg.tgMeta || null,
          ...(validatedRetryRecs ? { telegram_recipients: validatedRetryRecs } : {}),
          ...(retryGofileTokens.length > 0 ? { gofile_tokens: retryGofileTokens } : {}),
          bunkr_chunk_mb: appSettings.bunkrChunkMb || 50,
          ...(includeSeedbox && runnerSeedbox ? { seedbox: runnerSeedbox } : {}),
        },
        env.PAYLOAD_SECRET,
      );
      await env.DB.prepare('INSERT INTO job_payloads (id, kind, payload_enc, created_at) VALUES (?, ?, ?, ?)')
        .bind(newId, 'job', enc, ts)
        .run();

      if (!isDeferredSb) {
        const dispatched = await dispatchCompressWorkflow(env, [newId], 1);
        await saveDispatchedRunInfo(env, [newId], dispatched);
        await logActivity(env, {
          level: 'ok',
          category: 'job',
          action: 'job.retry',
          message: `Retried "${String(orig.title).slice(0, 80)}"${includeSeedbox ? ' (Seedbox)' : ''}`,
          entityId: newId,
          visibility: retryVis,
          details: { runId: dispatched.runId, engine: nextCfg.torrentEngine || null },
        });
      } else {
        await logActivity(env, {
          level: 'info',
          category: 'seedbox',
          action: 'seedbox.deferred',
          message: `Retried "${String(orig.title).slice(0, 80)}" on ${sbLbl} — GitHub runner will auto-start at 100%`,
          entityId: newId,
          visibility: retryVis,
        });
      }
      if ((orig.status === 'failed' || orig.status === 'cancelled') && !orig.release_tag) {
        await ensurePreviewTable(env).catch(() => {});
        await env.DB.batch([
          env.DB.prepare('DELETE FROM job_files WHERE job_id = ?').bind(mRetry[1]),
          env.DB.prepare('DELETE FROM job_previews WHERE job_id = ?').bind(mRetry[1]),
          env.DB.prepare('DELETE FROM job_item_previews WHERE job_id = ?').bind(mRetry[1]),
          env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(mRetry[1]),
          env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(mRetry[1]),
        ]);
      }
      return withCookie(json({ ok: true, jobId: newId, deferred: isDeferredSb }), slidingCookie);
    }

    const mDelRel = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)\/release$/);
    if (mDelRel && request.method === 'DELETE') {
      const row = await env.DB.prepare('SELECT release_tag, config_json, visibility FROM jobs WHERE id = ?')
        .bind(mDelRel[1])
        .first<{ release_tag: string | null; config_json: string | null; visibility?: string | null }>();
      if (!row || (!isOwner && row.visibility === 'private')) return errorJson('Job not found', 404);
      if (row?.release_tag) {
        const cfg = safeJsonParse<Partial<EncoderConfig>>(row.config_json, {});
        await deleteReleaseByTag(env, row.release_tag, cfg.bunkrTransfer?.repo || null);
        if (cfg.bunkrTransfer) {
          delete cfg.bunkrTransfer;
          await env.DB.prepare('UPDATE jobs SET release_tag = NULL, config_json = ?, updated_at = ? WHERE id = ?')
            .bind(JSON.stringify(cfg), nowIso(), mDelRel[1])
            .run();
        } else {
          await env.DB.prepare('UPDATE jobs SET release_tag = NULL, updated_at = ? WHERE id = ?')
            .bind(nowIso(), mDelRel[1])
            .run();
        }
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }

    const mJob = path.match(/^\/api\/jobs\/([A-Za-z0-9_-]+)$/);
    if (mJob && request.method === 'DELETE') {
      const targetRow = await env.DB.prepare('SELECT release_tag, config_json, visibility FROM jobs WHERE id = ?')
        .bind(mJob[1])
        .first<{ release_tag: string | null; config_json: string | null; visibility?: string | null }>();
      if (!targetRow || (!isOwner && targetRow.visibility === 'private')) return errorJson('Job not found', 404);
      if (url.searchParams.get('deleteRelease') === '1' && targetRow.release_tag) {
        const cfg = safeJsonParse<Partial<EncoderConfig>>(targetRow.config_json, {});
        await deleteReleaseByTag(env, targetRow.release_tag, cfg.bunkrTransfer?.repo || null).catch(() => {});
      }
      await ensurePreviewTable(env).catch(() => {});
      const delAssets: string[] = [];
      const dpMain = await env.DB.prepare('SELECT thumb_asset_id, full_asset_id FROM job_previews WHERE job_id = ?').bind(mJob[1]).first<{ thumb_asset_id: string | null; full_asset_id: string | null }>().catch(() => null);
      if (dpMain?.thumb_asset_id) delAssets.push(dpMain.thumb_asset_id);
      if (dpMain?.full_asset_id) delAssets.push(dpMain.full_asset_id);
      const dpItems = await env.DB.prepare('SELECT thumb_asset_id, full_asset_id FROM job_item_previews WHERE job_id = ?').bind(mJob[1]).all<{ thumb_asset_id: string | null; full_asset_id: string | null }>().catch(() => ({ results: [] }));
      for (const r of dpItems.results || []) {
        if (r.thumb_asset_id) delAssets.push(r.thumb_asset_id);
        if (r.full_asset_id) delAssets.push(r.full_asset_id);
      }
      await env.DB.batch([
        env.DB.prepare('DELETE FROM job_files WHERE job_id = ?').bind(mJob[1]),
        env.DB.prepare('DELETE FROM job_previews WHERE job_id = ?').bind(mJob[1]),
        env.DB.prepare('DELETE FROM job_item_previews WHERE job_id = ?').bind(mJob[1]),
        env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(mJob[1]),
        env.DB.prepare('DELETE FROM jobs WHERE id = ?').bind(mJob[1]),
      ]);
      if (delAssets.length > 0) {
        ctx.waitUntil(deleteGithubMediaAssets(env, delAssets));
      }
      return withCookie(json({ ok: true }), slidingCookie);
    }

    // 11. Bunkr Proxy Endpoints
    if (path === '/api/gofile/tokens' && request.method === 'GET') {
      const envTok = (env.GOFILE_TOKEN || '').trim();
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
            addedAt: t.addedAt,
          })),
        }),
        slidingCookie,
      );
    }

    if (path === '/api/gofile/tokens' && request.method === 'POST') {
      const body = await readJsonBody<{ label?: string; token?: string }>(request);
      const rawTok = String(body.token || '').trim();
      if (rawTok.length < 12 || rawTok.length > 128 || /\s/.test(rawTok)) {
        return errorJson('Enter a valid Gofile API token.', 400);
      }
      const label = String(body.label || '').trim().slice(0, 48) || 'Gofile Account';
      // Live-verify with Gofile so typos or expired guest tokens are caught immediately
      const vRes = await fetch('https://api.gofile.io/accounts/getid', {
        headers: {
          Authorization: `Bearer ${rawTok}`,
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
        },
      }).catch(() => null);
      if (!vRes || !vRes.ok) {
        return errorJson('Gofile rejected this token (invalid or expired). Copy a fresh token from gofile.io → API.', 400);
      }
      const vj = (await vRes.json().catch(() => ({}))) as {
        status?: string;
        data?: { id?: string; email?: string; tier?: string };
      };
      if (vj.status !== 'ok') {
        return errorJson(`Gofile rejected this token (${vj.status || 'invalid'}).`, 400);
      }
      let acctEmail = vj.data?.email ? String(vj.data.email).slice(0, 120) : null;
      let acctTier = vj.data?.tier ? String(vj.data.tier).slice(0, 32) : null;
      if ((!acctEmail || !acctTier) && vj.data?.id) {
        const infoRes = await fetch(`https://api.gofile.io/accounts/${encodeURIComponent(vj.data.id)}`, {
          headers: {
            Authorization: `Bearer ${rawTok}`,
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36',
          },
        }).catch(() => null);
        if (infoRes?.ok) {
          const ij = (await infoRes.json().catch(() => ({}))) as {
            status?: string;
            data?: { email?: string; tier?: string };
          };
          if (ij.status === 'ok') {
            if (ij.data?.email) acctEmail = String(ij.data.email).slice(0, 120);
            if (ij.data?.tier) acctTier = String(ij.data.tier).slice(0, 32);
          }
        }
      }

      const existing = await listStoredGofileTokens(env);
      if (existing.length >= 12) {
        return errorJson('Maximum 12 extra Gofile tokens saved. Remove an old one first.', 400);
      }
      const tokHash = await sha256Hex(rawTok);
      const envTok = (env.GOFILE_TOKEN || '').trim();
      if ((envTok && envTok === rawTok) || existing.some((x) => x.tokenHash === tokHash)) {
        return errorJson('This Gofile token is already saved.', 409);
      }

      const enc = await encryptPayloadAesGcm({ token: rawTok }, env.PAYLOAD_SECRET);
      const entry: StoredGofileToken = {
        id: randomId('gf'),
        label,
        tokenEnc: enc,
        tokenHash: tokHash,
        preview: maskGofileToken(rawTok),
        email: acctEmail,
        tier: acctTier,
        addedAt: nowIso(),
      };
      await saveSettingKey(env, 'gofile_tokens', [...existing, entry]);
      return withCookie(
        json({
          ok: true,
          token: {
            id: entry.id,
            label: entry.label,
            preview: entry.preview,
            email: entry.email,
            tier: entry.tier,
            addedAt: entry.addedAt,
          },
        }),
        slidingCookie,
      );
    }

    const mGfTok = path.match(/^\/api\/gofile\/tokens\/([A-Za-z0-9_-]+)$/);
    if (mGfTok && request.method === 'DELETE') {
      const existing = await listStoredGofileTokens(env);
      const next = existing.filter((t) => t.id !== mGfTok[1]);
      await saveSettingKey(env, 'gofile_tokens', next);
      return withCookie(json({ ok: true }), slidingCookie);
    }

    if (path === '/api/bunkr/health' && request.method === 'GET') {
      return withCookie(json({ ok: true, health: await bunkrCheck(env) }), slidingCookie);
    }
    if (path === '/api/bunkr/albums' && request.method === 'GET') {
      const [rawAlbums, privateIds] = await Promise.all([bunkrListAlbums(env), getPrivateBunkrAlbumIds(env)]);
      const albums = isOwner
        ? rawAlbums.map((a) => ({ ...a, isPrivate: privateIds.has(String(a.id)) }))
        : rawAlbums.filter((a) => !privateIds.has(String(a.id)));
      return withCookie(json({ ok: true, albums }), slidingCookie);
    }
    if (path === '/api/bunkr/albums' && request.method === 'POST') {
      const body = await readJsonBody<{ name?: string; description?: string; public?: boolean; isPrivate?: boolean }>(request);
      if (!body.name?.trim()) return errorJson('Album name is required');
      const album = await bunkrCreateAlbum(env, body.name, body.description || '', Boolean(body.public));
      const markPrivate = isOwner && Boolean(body.isPrivate);
      if (markPrivate) {
        await addPrivateBunkrAlbumId(env, String(album.id)).catch(() => {});
      }
      return withCookie(json({ ok: true, album: markPrivate ? { ...album, isPrivate: true } : album }), slidingCookie);
    }
    const mAlbPriv = path.match(/^\/api\/bunkr\/albums\/(\d+)\/privacy$/);
    if (mAlbPriv && request.method === 'PATCH') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const body = await readJsonBody<{ isPrivate?: boolean }>(request);
      const privateAlbumIds = await setBunkrAlbumPrivacy(env, mAlbPriv[1], Boolean(body.isPrivate));
      return withCookie(json({ ok: true, id: mAlbPriv[1], isPrivate: Boolean(body.isPrivate), privateAlbumIds }), slidingCookie);
    }
    if (path === '/api/bunkr/uploads' && request.method === 'GET') {
      const page = Math.max(0, Number(url.searchParams.get('page') || 0) || 0);
      const data = await bunkrListUploads(env, page);

      // For Shared sessions, strip any upload belonging to a Private (Owner-only) Bunkr album
      // OR tied to a visibility='private' job in job_files (matching URL, Bunkr /f/<slug>, or filename).
      if (!isOwner && data.files.length > 0) {
        const privateAlbumIds = await getPrivateBunkrAlbumIds(env);
        const pageUrls = Array.from(new Set(data.files.map((f) => String(f.url || '').trim()).filter(Boolean)));
        const pageNames = Array.from(
          new Set(data.files.map((f) => String(f.original || f.name || '').trim().toLowerCase()).filter(Boolean)),
        );
        const privateUrls = new Set<string>();
        const sharedUrls = new Set<string>();
        const privateSlugs = new Set<string>();
        const sharedSlugs = new Set<string>();
        const privateNames = new Set<string>();
        const sharedNames = new Set<string>();

        for (let i = 0; i < pageUrls.length; i += 40) {
          const sl = pageUrls.slice(i, i + 40);
          const ph = sl.map(() => '?').join(',');
          const rows = await env.DB.prepare(
            `SELECT jf.url, j.visibility FROM job_files jf JOIN jobs j ON j.id = jf.job_id WHERE jf.url IN (${ph})`,
          )
            .bind(...sl)
            .all<{ url: string; visibility?: string | null }>();
          for (const r of rows.results || []) {
            const slug = extractBunkrFileSlug(r.url);
            if (r.visibility === 'private') {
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
          const ph = sl.map(() => '?').join(',');
          const rows = await env.DB.prepare(
            `SELECT jf.url, LOWER(jf.file_name) AS fname, LOWER(COALESCE(jf.original_name, '')) AS oname, j.visibility
             FROM job_files jf JOIN jobs j ON j.id = jf.job_id
             WHERE LOWER(jf.file_name) IN (${ph}) OR LOWER(COALESCE(jf.original_name, '')) IN (${ph})`,
          )
            .bind(...sl, ...sl)
            .all<{ url: string; fname: string; oname: string; visibility?: string | null }>();
          for (const r of rows.results || []) {
            const slug = extractBunkrFileSlug(r.url);
            if (r.visibility === 'private') {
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
          const u = String(f.url || '').trim();
          const slug = extractBunkrFileSlug(u);
          const nm = String(f.original || f.name || '').trim().toLowerCase();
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

      // Enrich Vault uploads with matching permanent Squash 4x4/6x3 preview URLs (best-effort)
      try {
        if (data.files.length > 0) {
          await ensurePreviewTable(env).catch(() => {});
          const urlList = Array.from(new Set(data.files.map((f) => String(f.url || '').trim()).filter(Boolean)));
          const nameList = Array.from(
            new Set(data.files.map((f) => String(f.original || f.name || '').trim().toLowerCase()).filter(Boolean)),
          );
          const visJoin = isOwner ? '' : "JOIN jobs j ON j.id = jf.job_id AND COALESCE(j.visibility, 'shared') = 'shared'";
          const matchedJobs = new Map<string, { jobId: string; fileName: string }>();
          for (let i = 0; i < urlList.length; i += 40) {
            const sl = urlList.slice(i, i + 40);
            const ph = sl.map(() => '?').join(',');
            const rows = await env.DB.prepare(
              `SELECT jf.job_id, jf.url, jf.file_name FROM job_files jf ${visJoin} WHERE jf.url IN (${ph}) ORDER BY jf.created_at DESC`,
            )
              .bind(...sl)
              .all<{ job_id: string; url: string; file_name: string }>();
            for (const r of rows.results || []) {
              if (r.url && !matchedJobs.has(r.url)) matchedJobs.set(r.url, { jobId: r.job_id, fileName: r.file_name });
            }
          }
          const byNameJobs = new Map<string, { jobId: string; fileName: string }>();
          for (let i = 0; i < nameList.length; i += 40) {
            const sl = nameList.slice(i, i + 40);
            const ph = sl.map(() => '?').join(',');
            const rows = await env.DB.prepare(
              `SELECT jf.job_id, jf.file_name FROM job_files jf ${visJoin} WHERE LOWER(jf.file_name) IN (${ph}) ORDER BY jf.created_at DESC`,
            )
              .bind(...sl)
              .all<{ job_id: string; file_name: string }>();
            for (const r of rows.results || []) {
              const k = String(r.file_name || '').toLowerCase();
              if (k && !byNameJobs.has(k)) byNameJobs.set(k, { jobId: r.job_id, fileName: r.file_name });
            }
          }
          const jIds = Array.from(
            new Set([
              ...Array.from(matchedJobs.values()).map((v) => v.jobId),
              ...Array.from(byNameJobs.values()).map((v) => v.jobId),
            ]),
          );
          if (jIds.length > 0) {
            const cutIso = previewCutoffIso();
            const jobPrevMap = new Map<string, { thumbUrl: string; fullUrl: string; frames: number }>();
            for (let i = 0; i < jIds.length; i += 40) {
              const sl = jIds.slice(i, i + 40);
              const ph = sl.map(() => '?').join(',');
              const pRows = await env.DB.prepare(
                `SELECT job_id, thumb_asset_id, full_asset_id, frames, width, height FROM job_previews
                 WHERE job_id IN (${ph}) AND ((full_asset_id IS NOT NULL AND full_asset_id != '') OR created_at >= ?)`,
              )
                .bind(...sl, cutIso)
                .all<{
                  job_id: string;
                  thumb_asset_id: string | null;
                  full_asset_id: string | null;
                  frames: number | null;
                  width: number | null;
                  height: number | null;
                }>();
              for (const pr of pRows.results || []) {
                const [tUrl, fUrl] = await Promise.all([
                  pr.thumb_asset_id ? signMediaAssetUrl(env, pr.thumb_asset_id) : Promise.resolve(null),
                  pr.full_asset_id ? signMediaAssetUrl(env, pr.full_asset_id) : Promise.resolve(null),
                ]);
                jobPrevMap.set(pr.job_id, {
                  thumbUrl: tUrl || `/api/jobs/${encodeURIComponent(pr.job_id)}/preview?size=thumb`,
                  fullUrl: fUrl || `/api/jobs/${encodeURIComponent(pr.job_id)}/preview?size=full`,
                  frames: inferPreviewFrames(pr.frames, pr.width, pr.height),
                });
              }
            }
            for (const f of data.files) {
              const hit =
                matchedJobs.get(String(f.url || '').trim()) ||
                byNameJobs.get(String(f.original || f.name || '').trim().toLowerCase());
              const pm = hit ? jobPrevMap.get(hit.jobId) : undefined;
              if (pm) {
                f.previewThumbUrl = pm.thumbUrl;
                f.previewFullUrl = pm.fullUrl;
                f.previewFrames = pm.frames;
              }
            }
          }
        }
      } catch {
        // Best-effort Vault preview enrichment
      }
      return withCookie(json({ ok: true, ...data }), slidingCookie);
    }
    if (path === '/api/bunkr/uploads/delete' && request.method === 'POST') {
      const body = await readJsonBody<{ id?: number }>(request);
      if (!body.id || !Number.isInteger(body.id)) return errorJson('Valid file ID is required');
      await bunkrDeleteFile(env, body.id);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === '/api/bunkr/uploads/send-telegram' && request.method === 'POST') {
      const body = await readJsonBody<{
        fileId?: number | string;
        url?: string;
        fileName?: string;
        sizeBytes?: number;
        albumName?: string | null;
        albumUrl?: string | null;
        recipients?: string[];
        visibility?: JobVisibility;
      }>(request);
      const checked = await validateTelegramRecipients(env, body.recipients);
      if (!checked.configured) return errorJson('Telegram bot is not configured yet.', 400);
      if (!checked.valid.length) return errorJson('Select at least one Telegram recipient.', 400);
      const vaultVis: JobVisibility = isOwner ? (body.visibility === 'shared' ? 'shared' : 'private') : 'shared';
      const fileUrl = String(body.url || '').trim();
      const fileIdStr = body.fileId !== undefined && body.fileId !== null ? String(body.fileId).trim() : '';
      if (!/^https?:\/\//i.test(fileUrl) && !/^\d+$/.test(fileIdStr)) {
        return errorJson('Valid Bunkr file URL or ID is required.');
      }
      const sourceUrl = /^https?:\/\//i.test(fileUrl) ? fileUrl : `https://dl.bunkr.cr/file/${fileIdStr}`;
      const title = String(body.fileName || filenameFromUrl(sourceUrl) || 'Bunkr File').trim().slice(0, 180);
      const jobId = randomId('j');
      const batchId = randomId('b');
      const ts = nowIso();
      const urlHash = await sha256Hex(sourceUrl);
      const settings = await getAppSettings(env);
      const cfg: EncoderConfig = {
        ...BASE_ENCODER_CONFIG,
        delivery: 'telegram',
        directRelay: true,
        bunkrFileId: /^\d+$/.test(fileIdStr) ? fileIdStr : undefined,
        telegramRecipients: checked.valid,
        customName: title,
      };
      const payload = {
        job_id: jobId,
        source_url: sourceUrl,
        source_type: 'bunkr',
        title,
        config: cfg,
        delivery: 'telegram',
        telegram_recipients: checked.valid,
        album_id: null,
        album_name: body.albumName || null,
        album_url: body.albumUrl || null,
        bunkr_chunk_mb: settings.bunkrChunkMb || 50,
        known_size_bytes: typeof body.sizeBytes === 'number' && body.sizeBytes > 0 ? body.sizeBytes : null,
      };
      const encPayload = await encryptPayloadAesGcm(payload, env.PAYLOAD_SECRET);
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO jobs (id, batch_id, title, source_url, source_url_hash, source_type, status, stage_label,
           progress_pct, preset_id, preset_name, config_json, album_name, album_url, destination,
           visibility, input_size_bytes, total_files_count, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'bunkr', 'queued', 'Queued for Telegram...', 0, 'direct-send', 'Direct Send',
                   ?, ?, ?, 'telegram', ?, ?, 1, ?, ?)`,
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
          typeof body.sizeBytes === 'number' && body.sizeBytes > 0 ? body.sizeBytes : null,
          ts,
          ts,
        ),
        env.DB.prepare(
          `INSERT INTO job_payloads (id, kind, payload_enc, fetch_count, created_at)
           VALUES (?, 'job', ?, 0, ?)`,
        ).bind(jobId, encPayload, ts),
      ]);
      try {
        await dispatchCompressWorkflow(env, [jobId], 1);
      } catch (err) {
        await env.DB.batch([
          env.DB.prepare("UPDATE jobs SET status = 'failed', stage_label = 'Failed', error_message = ?, updated_at = ? WHERE id = ?")
            .bind(err instanceof Error ? err.message : 'Dispatch failed', nowIso(), jobId),
          env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(jobId),
        ]);
        return errorJson(err instanceof Error ? err.message : 'Failed to start Telegram send runner', 502);
      }
      return withCookie(json({ ok: true, jobId, recipients: checked.valid }), slidingCookie);
    }

    // 11b. Telegram Bot Management & Shared Inbox
    if (path === '/api/telegram/status' && request.method === 'GET') {
      if (!isOwner) return errorJson('Owner access required', 403);
      return withCookie(json({ ok: true, status: await getTelegramBotStatus(env, request.url) }), slidingCookie);
    }
    if (path === '/api/telegram/setup' && request.method === 'POST') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const res = await registerTelegramWebhook(env, request.url);
      if (!res.ok) return errorJson(res.error || 'Webhook setup failed', 400);
      return withCookie(
        json({ ok: true, webhookUrl: res.webhookUrl, status: await getTelegramBotStatus(env, request.url) }),
        slidingCookie,
      );
    }
    if (path === '/api/telegram/disconnect' && request.method === 'POST') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const res = await deleteTelegramWebhook(env);
      if (!res.ok) return errorJson(res.error || 'Webhook disconnect failed', 400);
      return withCookie(json({ ok: true, status: await getTelegramBotStatus(env, request.url) }), slidingCookie);
    }
    if (path === '/api/telegram/test' && request.method === 'POST') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const res = await sendTelegramTestPing(env);
      if (!res.ok) return errorJson(res.error || 'Failed to send test ping', 400);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (path === '/api/telegram/users' && request.method === 'GET') {
      const [users, authCfg, recInfo] = await Promise.all([
        listTelegramAllowedUsers(env),
        getTelegramAuthConfig(env),
        listTelegramRecipients(env),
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
          allowPasswordLogin: authCfg.allowPasswordLogin,
        }),
        slidingCookie,
      );
    }
    if (path === '/api/telegram/users' && request.method === 'POST') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const body = await readJsonBody<{ id?: string; label?: string }>(request);
      const res = await addTelegramAllowedUser(env, String(body.id || ''), {
        label: typeof body.label === 'string' ? body.label : undefined,
        addedVia: 'admin',
      });
      if (!res.ok) return errorJson(res.error || 'Could not add Telegram user ID', 400);
      const recInfo = await listTelegramRecipients(env);
      await logActivity(env, {
        level: 'info',
        category: 'telegram',
        action: 'telegram.user_added',
        message: `Added Telegram user ${res.user?.id || body.id}${res.user?.label ? ` (${res.user.label})` : ''}`,
        entityId: res.user?.id || null,
        visibility: 'private',
      });
      return withCookie(json({ ok: true, user: res.user, users: res.users, recipients: recInfo.recipients }), slidingCookie);
    }
    if (path === '/api/telegram/users/config' && request.method === 'PATCH') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const body = await readJsonBody<{ allowPasswordLogin?: boolean }>(request);
      const next = await setTelegramAuthConfig(env, body.allowPasswordLogin !== false);
      return withCookie(json({ ok: true, ...next }), slidingCookie);
    }
    const mTgUser = path.match(/^\/api\/telegram\/users\/(\d{5,16})$/);
    if (mTgUser && request.method === 'PATCH') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const body = await readJsonBody<{ label?: string }>(request);
      const res = await renameTelegramUser(env, mTgUser[1], typeof body.label === 'string' ? body.label : '');
      if (!res.ok) return errorJson(res.error || 'Could not rename Telegram user', 400);
      const recInfo = await listTelegramRecipients(env);
      const nextLabel = res.isOwner ? res.ownerLabel : res.user?.label;
      await logActivity(env, {
        level: 'info',
        category: 'telegram',
        action: 'telegram.user_renamed',
        message: nextLabel
          ? `Renamed Telegram account ${mTgUser[1]} to "${nextLabel}"`
          : `Cleared custom label for Telegram account ${mTgUser[1]}`,
        entityId: mTgUser[1],
        visibility: 'private',
      });
      return withCookie(
        json({
          ok: true,
          isOwner: Boolean(res.isOwner),
          ownerLabel: res.ownerLabel ?? null,
          user: res.user ?? null,
          users: res.users,
          recipients: recInfo.recipients,
        }),
        slidingCookie,
      );
    }
    if (mTgUser && request.method === 'DELETE') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const res = await removeTelegramAllowedUser(env, mTgUser[1]);
      if (!res.ok) return errorJson(res.error || 'Could not remove user', 400);
      const recInfo = await listTelegramRecipients(env);
      return withCookie(json({ ok: true, removed: res.removed, users: res.users, recipients: recInfo.recipients }), slidingCookie);
    }
    if (path === '/api/telegram/inbox' && request.method === 'GET') {
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || undefined : undefined;
      return withCookie(json({ ok: true, items: await listTelegramInbox(env, { excludeChatId }) }), slidingCookie);
    }
    if (path === '/api/telegram/inbox' && request.method === 'DELETE') {
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || undefined : undefined;
      const cleared = await clearTelegramInbox(env, { excludeChatId });
      return withCookie(json({ ok: true, cleared }), slidingCookie);
    }
    if (path === '/api/telegram/inbox/start' && request.method === 'POST') {
      const body = await readJsonBody<{
        itemIds?: string[];
        presetId?: string;
        presetName?: string;
        config?: Partial<EncoderConfig>;
        albumMode?: 'none' | 'existing' | 'create_new' | 'auto_per_batch';
        albumId?: string;
        albumName?: string;
        albumUrl?: string;
        newAlbumName?: string;
        newAlbumPublic?: boolean;
        maxParallel?: number;
        cookies?: string;
        visibility?: JobVisibility;
      }>(request);
      const config: EncoderConfig = { ...BASE_ENCODER_CONFIG, ...(body.config || {}) };
      const inboxDelivery = config.delivery === 'telegram' || config.delivery === 'both' ? config.delivery : 'bunkr';
      if (inboxDelivery === 'telegram' || inboxDelivery === 'both') {
        const checked = await validateTelegramRecipients(env, config.telegramRecipients || []);
        if (!checked.configured) {
          return errorJson('Telegram bot is not configured yet.', 400);
        }
        if (!checked.valid.length) {
          return errorJson('Select at least one Telegram recipient before starting Telegram delivery.', 400);
        }
        config.telegramRecipients = checked.valid;
      } else {
        delete config.telegramRecipients;
      }
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || undefined : undefined;
      const inboxVis: JobVisibility = isOwner ? (body.visibility === 'shared' ? 'shared' : 'private') : 'shared';
      const customPresets = await listCustomPresets(env);
      const presetId = body.presetId || 'custom';
      const presetObj = BUILTIN_PRESETS.find((p) => p.id === presetId) || customPresets.find((p) => p.id === presetId);
      const presetName = body.presetName || presetObj?.name || 'Custom';
      const launched = await dispatchTelegramInbox(env, {
        itemIds: body.itemIds,
        presetId,
        presetName,
        config,
        albumMode: body.albumMode || 'none',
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
        visibility: inboxVis,
      });
      return withCookie(json({ ok: true, ...launched }), slidingCookie);
    }
    const mTgItem = path.match(/^\/api\/telegram\/inbox\/([A-Za-z0-9_-]+)$/);
    if (mTgItem && request.method === 'PATCH') {
      const body = await readJsonBody<{ customName?: string }>(request);
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || undefined : undefined;
      const ok = await renameTelegramInboxItem(env, mTgItem[1], String(body.customName || ''), { excludeChatId });
      if (!ok) return errorJson('Inbox item not found', 404);
      return withCookie(json({ ok: true }), slidingCookie);
    }
    if (mTgItem && request.method === 'DELETE') {
      const excludeChatId = !isOwner ? (await resolveTelegramCreds(env)).ownerId || undefined : undefined;
      const ok = await removeTelegramInboxItem(env, mTgItem[1], { excludeChatId });
      if (!ok) return errorJson('Inbox item not found', 404);
      return withCookie(json({ ok: true }), slidingCookie);
    }

    // 11c. Seedbox (Giga-Rapid) Control & File Inspection Endpoints
    if (path === '/api/seedbox/status' && request.method === 'GET') {
      const appSettings = await getAppSettings(env);
      const health = await getSeedboxHealth(env, { timeoutMs: 5000, settings: appSettings });
      return withCookie(json({ ok: true, health }), slidingCookie);
    }
    if (path === '/api/seedbox/privacy' && request.method === 'POST') {
      const body = await readJsonBody<{ dht?: boolean; pex?: boolean; lsd?: boolean }>(request);
      const dht = Boolean(body.dht);
      const pex = Boolean(body.pex);
      const lsd = Boolean(body.lsd);
      const res = await setSeedboxPrivacy(env, { dht, pex, lsd });
      if (!res.ok) return errorJson(res.error || 'Could not update Seedbox privacy settings', 502);
      await logActivity(env, {
        level: 'ok',
        category: 'seedbox',
        action: 'seedbox.privacy_updated',
        message: `Updated Seedbox privacy (DHT=${res.dht ? 'ON' : 'OFF'}, PeX=${res.pex ? 'ON' : 'OFF'}, LSD=${res.lsd ? 'ON' : 'OFF'})`,
        details: { dht: res.dht, pex: res.pex, lsd: res.lsd },
      });
      const appSettings = await getAppSettings(env);
      const health = await getSeedboxHealth(env, { timeoutMs: 5000, settings: appSettings });
      return withCookie(json({ ok: true, dht: res.dht, pex: res.pex, lsd: res.lsd, health }), slidingCookie);
    }
    if (path === '/api/seedbox/torrents' && request.method === 'GET') {
      const appSettings = await getAppSettings(env);
      const health = await getSeedboxHealth(env, { timeoutMs: 5000, settings: appSettings });
      if (!health.ok) {
        return withCookie(json({ ok: true, health, torrents: [] }), slidingCookie);
      }
      const torrents = await listSeedboxTorrents(env, 8000);
      return withCookie(json({ ok: true, health, torrents }), slidingCookie);
    }
    const mSbFiles = path.match(/^\/api\/seedbox\/torrents\/([a-fA-F0-9]{32,64})\/files$/);
    if (mSbFiles && request.method === 'GET') {
      const appSettings = await getAppSettings(env);
      if (appSettings.seedboxEnabled === false || !getSeedboxConfig(env)) {
        return errorJson('Seedbox is not available', 503);
      }
      const res = await getSeedboxTorrentFiles(env, mSbFiles[1]);
      if (!res) return errorJson('Torrent not found on Seedbox', 404);
      const hist = await annotateTorrentFilesWithHistory(env, res.torrent.hash, res.files, isOwner);
      return withCookie(
        json({
          ok: true,
          torrent: res.torrent,
          files: hist.files,
          already_done_count: hist.alreadyDoneCount,
        }),
        slidingCookie,
      );
    }
    const mSbDel = path.match(/^\/api\/seedbox\/torrents\/([a-fA-F0-9]{32,64})$/);
    if (mSbDel && request.method === 'DELETE') {
      const cleanHash = mSbDel[1].toLowerCase();
      const forceDel = url.searchParams.get('force') === '1';
      if (!forceDel) {
        const activeRow = await env.DB.prepare(
          `SELECT COUNT(*) AS n FROM jobs
           WHERE status NOT IN ('completed','failed','cancelled')
             AND INSTR(LOWER(config_json), ?) > 0`,
        )
          .bind(cleanHash)
          .first<{ n: number }>();
        if (Number(activeRow?.n || 0) > 0) {
          return errorJson('Cannot delete torrent while an active Squash runner is pulling from it.', 409);
        }
      }
      const del = await deleteSeedboxTorrent(env, cleanHash, true);
      if (!del.ok) return errorJson(del.error || 'Delete failed', 502);
      await logActivity(env, {
        level: 'info',
        category: 'seedbox',
        action: 'seedbox.delete',
        message: `Deleted torrent (${cleanHash.slice(0, 10)}) from Seedbox`,
        entityId: cleanHash,
      });
      return withCookie(json({ ok: true }), slidingCookie);
    }

    // 11d. Unified Activity Log (14-day automatic retention)
    if (path === '/api/logs' && request.method === 'GET') {
      const data = await listActivityLogs(env, {
        category: url.searchParams.get('category') || 'all',
        level: url.searchParams.get('level') || 'all',
        q: url.searchParams.get('q') || '',
        limit: Number(url.searchParams.get('limit') || 120),
        allowPrivate: isOwner,
      });
      return withCookie(json({ ok: true, ...data }), slidingCookie);
    }
    if (path === '/api/logs' && request.method === 'DELETE') {
      const deleted = await clearActivityLogs(env, isOwner);
      return withCookie(json({ ok: true, deleted }), slidingCookie);
    }

    // 12. System Health & GitHub Actions Maintenance
    if (path === '/api/actions/purge' && request.method === 'POST') {
      if (!isOwner) return errorJson('Owner access required', 403);
      const raw = await request.text().catch(() => '');
      const parsed = raw.trim() ? safeJsonParse<{ maxAgeHours?: number }>(raw, {}) : {};
      const maxAgeHours =
        typeof parsed.maxAgeHours === 'number' && Number.isFinite(parsed.maxAgeHours) && parsed.maxAgeHours >= 0
          ? Math.min(24 * 365, parsed.maxAgeHours)
          : 0;
      const result = await purgeCompletedWorkflowRuns(env, { maxAgeHours, limit: 50 });
      if (result.deleted === 0 && result.failed > 0) {
        return errorJson(
          `GitHub rejected deleting workflow runs (HTTP ${result.firstErrorStatus || 'error'}). Check GITHUB_TOKEN Actions write permission.`,
          502,
        );
      }
      if (result.remaining === 0) {
        await saveSettingKey(env, 'last_run_purge_at', nowIso()).catch(() => {});
        lastRunSweepMemMs = Date.now();
      }
      await logActivity(env, {
        level: 'info',
        category: 'github',
        action: 'github.runs_purged',
        message: `Cleaned ${result.deleted} finished GitHub Actions run${result.deleted === 1 ? '' : 's'}`,
        visibility: 'private',
        details: { deleted: result.deleted, remaining: result.remaining, failed: result.failed },
      });
      return withCookie(json({ ok: true, ...result }), slidingCookie);
    }

    if (path === '/api/health/system' && request.method === 'GET') {
      await maybeAutoPurgeOldRuns(env).catch(() => {});
      const appSettings = await getAppSettings(env);
      const [bunkrHealth, repoInfo, recentRuns, seedboxHealth, stats] = await Promise.all([
        bunkrCheck(env),
        getRepoInfo(env),
        isOwner ? listRecentRuns(env, 8) : Promise.resolve([]),
        getSeedboxHealth(env, { timeoutMs: 6000, settings: appSettings }),
        getDashboardStats(env, appSettings.monthlyMinuteBudget, isOwner ? 'all' : 'shared'),
      ]);
      return withCookie(json({ ok: true, bunkrHealth, repoInfo, recentRuns, seedboxHealth, stats }), slidingCookie);
    }

    return errorJson('API endpoint not found', 404);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Internal server error';
    return errorJson(msg, 500);
  }
};
