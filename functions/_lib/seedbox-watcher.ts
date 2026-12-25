import type { Env } from './env.ts';
import { nowIso, safeJsonParse } from './env.ts';
import { dispatchCompressWorkflow } from './github.ts';
import { saveDispatchedRunInfo } from './jobs.ts';
import { logActivity } from './activity.ts';
import { getAppSettings, saveSettingKey } from './db.ts';
import { MAX_PARALLEL_RUNNERS } from '../../shared/presets.ts';
import type { EncoderConfig, SeedboxTorrentSummary } from '../../shared/types.ts';
import {
  evaluateSeedboxFilesReadiness,
  getSeedboxTorrentRawFiles,
  getSeedboxTorrentsByHashes,
  normalizeRelPath,
  setSeedboxTorrentUploadLimit,
  type SeedboxRawFileSnapshot,
} from './seedbox.ts';

const POLL_MIN_INTERVAL_MS = 8_000;
let lastPollRunMs = 0;

function expandSelectionToNums(expr?: string | null): Set<number> | null {
  if (!expr || expr === 'all') return null;
  const out = new Set<number>();
  for (const part of String(expr).split(',')) {
    const t = part.trim();
    if (!t) continue;
    if (t.includes('-')) {
      const [a, b] = t.split('-', 2).map((s) => Number(s.trim()));
      if (Number.isInteger(a) && Number.isInteger(b) && a > 0 && b >= a && b - a <= 5000) {
        for (let i = a; i <= b; i++) out.add(i);
      }
    } else if (/^\d+$/.test(t)) {
      const n = Number(t);
      if (n > 0) out.add(n);
    }
  }
  return out.size > 0 ? out : null;
}

function fmtSpeed(bytesPerSec: number): string | null {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec < 1024) return null;
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  return `${Math.round(bytesPerSec / 1024)} KB/s`;
}

// Serverless Safe Public Adaptive Upload Guard (mirrors runner's 50 -> 200 -> 500 KB/s guard with rollback & ceiling)
const PUB_STEPS = [51_200, 204_800, 512_000];
const MB = 1024 * 1024;

interface PubGuardState {
  stepIdx: number;
  chokedSinceMs: number;
  probeStartedMs: number;
  probeBaselineDl: number;
  cooldownUntilMs: number;
  ceilingHit: boolean;
}

async function runPublicUploadGuardTick(
  env: Env,
  hash: string,
  tor: SeedboxTorrentSummary,
  selectedBytes: number,
  initialLimit: number,
): Promise<void> {
  const key = `sb_up_guard:${hash}`;
  const now = Date.now();
  const maxUploadCeiling = Math.min(500 * MB, Math.max(150 * MB, Math.round(Math.max(1, selectedBytes) * 0.15)));

  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value_json: string }>()
    .catch(() => null);
  const st: PubGuardState = row
    ? {
        stepIdx: 0,
        chokedSinceMs: 0,
        probeStartedMs: 0,
        probeBaselineDl: 0,
        cooldownUntilMs: 0,
        ceilingHit: false,
        ...safeJsonParse<Partial<PubGuardState>>(row.value_json, {}),
      }
    : {
        stepIdx: 0,
        chokedSinceMs: 0,
        probeStartedMs: 0,
        probeBaselineDl: 0,
        cooldownUntilMs: 0,
        ceilingHit: false,
      };

  const curCap = PUB_STEPS[Math.max(0, Math.min(PUB_STEPS.length - 1, st.stepIdx))] || initialLimit || 51_200;

  // Hard cumulative upload ceiling check — always clamp back to 50 KB/s
  if (tor.uploadedBytes >= maxUploadCeiling) {
    if (!st.ceilingHit || st.stepIdx > 0) {
      await setSeedboxTorrentUploadLimit(env, hash, PUB_STEPS[0]);
      st.stepIdx = 0;
      st.probeStartedMs = 0;
      st.ceilingHit = true;
      await saveSettingKey(env, key, st).catch(() => {});
    }
    return;
  }

  // Evaluate active probe after >= 45s
  if (st.probeStartedMs > 0) {
    if (now - st.probeStartedMs >= 45_000) {
      const improved = tor.dlspeed >= Math.max(st.probeBaselineDl * 1.4, st.probeBaselineDl + 250 * 1024);
      st.probeStartedMs = 0;
      if (!improved && st.stepIdx > 0) {
        st.stepIdx -= 1;
        st.cooldownUntilMs = now + 5 * 60_000;
        await setSeedboxTorrentUploadLimit(env, hash, PUB_STEPS[st.stepIdx]);
      }
      await saveSettingKey(env, key, st).catch(() => {});
    }
    return;
  }

  if (now < st.cooldownUntilMs) return;

  // Rare/leecher-heavy swarm choking downloads while saturating upload cap
  const isRareChoked =
    tor.numSeeds <= 2 &&
    tor.numLeechs >= 3 &&
    tor.dlspeed < 500 * 1024 &&
    tor.upspeed >= curCap * 0.7;

  if (isRareChoked && st.stepIdx < PUB_STEPS.length - 1) {
    if (!st.chokedSinceMs) {
      st.chokedSinceMs = now;
      await saveSettingKey(env, key, st).catch(() => {});
      return;
    }
    if (now - st.chokedSinceMs >= 50_000) {
      st.stepIdx += 1;
      st.chokedSinceMs = 0;
      st.probeStartedMs = now;
      st.probeBaselineDl = tor.dlspeed;
      await setSeedboxTorrentUploadLimit(env, hash, PUB_STEPS[st.stepIdx]);
      await saveSettingKey(env, key, st).catch(() => {});
    }
  } else if (st.chokedSinceMs) {
    st.chokedSinceMs = 0;
    await saveSettingKey(env, key, st).catch(() => {});
  }
}

export interface DeferredCheckSummary {
  checked: number;
  readyClaimed: number;
  dispatched: number;
  failed: number;
  skippedThrottle?: boolean;
}

interface DeferredJobRow {
  id: string;
  batch_id: string | null;
  title: string;
  selected_files: string | null;
  config_json: string;
  input_size_bytes: number | null;
  stage_label: string | null;
  progress_pct: number | null;
  speed_text: string | null;
  created_at: string;
  updated_at: string;
  visibility?: string | null;
}

export async function checkDeferredSeedboxJobs(
  env: Env,
  opts: { force?: boolean; source?: 'cron' | 'poll' | 'webhook' } = {},
): Promise<DeferredCheckSummary> {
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
     LIMIT 60`,
  ).all<DeferredJobRow>();

  const rows = results || [];
  if (!rows.length) {
    return { checked: 0, readyClaimed: 0, dispatched: 0, failed: 0 };
  }

  const parsed = rows.map((r) => ({
    row: r,
    cfg: safeJsonParse<EncoderConfig>(r.config_json, {} as EncoderConfig),
    hash: '',
  }));
  for (const item of parsed) {
    item.hash = String(item.cfg.seedboxHash || '').trim().toLowerCase();
  }

  const uniqueHashes = Array.from(new Set(parsed.map((p) => p.hash).filter((h) => /^[a-f0-9]{32,64}$/.test(h))));
  if (!uniqueHashes.length) {
    return { checked: rows.length, readyClaimed: 0, dispatched: 0, failed: 0 };
  }

  const { label: sbLabel, byHash } = await getSeedboxTorrentsByHashes(env, uniqueHashes, 5000);
  // If Giga-Rapid returned 0 results while we had hashes, check whether Giga-Rapid is unreachable vs deleted
  const anyFound = byHash.size > 0;
  const filesByHash = new Map<string, SeedboxRawFileSnapshot[]>();
  const guardDoneHashes = new Set<string>();

  const readyItems: Array<{ row: DeferredJobRow; cfg: EncoderConfig; hash: string }> = [];
  let failedCount = 0;

  for (const item of parsed) {
    const { row, cfg, hash } = item;
    const tor = byHash.get(hash);
    if (!tor) {
      // Only treat as deleted if Seedbox actually answered for other hashes OR job is > 3m old & verified missing
      const ageMs = nowMs - (Date.parse(row.created_at) || nowMs);
      if (anyFound && ageMs > 90_000) {
        const ts = nowIso();
        await env.DB.prepare(
          `UPDATE jobs SET status = 'failed', stage_label = 'Failed', speed_text = NULL, eta_sec = NULL,
           error_message = 'Torrent was removed from Seedbox before download finished.',
           updated_at = ?, completed_at = ?
           WHERE id = ? AND status = 'downloading' AND gh_run_id IS NULL`,
        )
          .bind(ts, ts, row.id)
          .run();
        await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(row.id).run();
        await logActivity(env, {
          level: 'err',
          category: 'seedbox',
          action: 'seedbox.missing',
          message: `Torrent removed from ${sbLabel} before "${row.title.slice(0, 70)}" completed`,
          entityId: row.id,
          visibility: row.visibility === 'private' ? 'private' : 'shared',
          details: { hash },
        });
        failedCount += 1;
      }
      continue;
    }

    const st = String(tor.state || '');
    if (st === 'error' || st === 'missingFiles') {
      const ts = nowIso();
      await env.DB.prepare(
        `UPDATE jobs SET status = 'failed', stage_label = 'Failed', speed_text = NULL, eta_sec = NULL,
         error_message = ?, updated_at = ?, completed_at = ?
         WHERE id = ? AND status = 'downloading' AND gh_run_id IS NULL`,
      )
        .bind(`${sbLabel} reported torrent error (${st}).`, ts, ts, row.id)
        .run();
      await env.DB.prepare('DELETE FROM job_payloads WHERE id = ?').bind(row.id).run();
      await logActivity(env, {
        level: 'err',
        category: 'seedbox',
        action: 'seedbox.torrent_error',
        message: `${sbLabel} torrent error (${st}) for "${row.title.slice(0, 70)}"`,
        entityId: row.id,
        visibility: row.visibility === 'private' ? 'private' : 'shared',
        details: { hash, state: st },
      });
      failedCount += 1;
      continue;
    }

    const isMetaOrChecking = st === 'metaDL' || st === 'checkingDL' || st === 'allocating';
    const hasFileFilter = Boolean(
      (row.selected_files && row.selected_files !== 'all') ||
        (Array.isArray(cfg.seedboxSelectedPaths) && cfg.seedboxSelectedPaths.length > 0),
    );

    let isReady = false;
    let pct = Math.max(0, Math.min(100, tor.progress * 100));

    if (!isMetaOrChecking && tor.progress >= 0.9999) {
      isReady = true;
      pct = 100;
    } else if (!isMetaOrChecking && hasFileFilter) {
      let qFiles = filesByHash.get(hash);
      if (!qFiles) {
        qFiles = await getSeedboxTorrentRawFiles(env, hash, 6000);
        filesByHash.set(hash, qFiles);
      }
      if (qFiles.length > 0) {
        const selIds = expandSelectionToNums(row.selected_files);
        const selPaths =
          Array.isArray(cfg.seedboxSelectedPaths) && cfg.seedboxSelectedPaths.length > 0
            ? new Set(cfg.seedboxSelectedPaths.map(normalizeRelPath).filter(Boolean))
            : null;
        const ev = evaluateSeedboxFilesReadiness(qFiles, selIds, selPaths, true);
        if (ev.matchedCount > 0) {
          isReady = ev.ready;
          pct = Math.max(0, Math.min(100, ev.progress * 100));
        }
      }
    }

    if (isReady) {
      // Clean up adaptive upload guard tracking key once torrent reaches 100%
      if (tor.progress >= 0.9999 && cfg.seedboxPublicAutoUpload) {
        await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(`sb_up_guard:${hash}`).run().catch(() => {});
      }
      readyItems.push({ row, cfg, hash });
      continue;
    }

    // Run Safe Public Adaptive Upload Guard once per tick per public torrent
    if (cfg.seedboxPublicAutoUpload && !guardDoneHashes.has(hash)) {
      guardDoneHashes.add(hash);
      await runPublicUploadGuardTick(
        env,
        hash,
        tor,
        Number(row.input_size_bytes || tor.sizeBytes || 0),
        Number(cfg.seedboxInitialUpLimitBytes || 51_200),
      ).catch(() => {});
    }

    // Update live Seedbox download progress in D1
    const mappedPct = Number((12 + (pct / 100) * 9).toFixed(1));
    const spd = fmtSpeed(tor.dlspeed);
    const eta = tor.dlspeed > 0 && tor.eta > 0 && tor.eta < 86400 * 7 ? tor.eta : null;
    const nextLabel = isMetaOrChecking
      ? `${sbLabel}: ${st === 'metaDL' ? 'Fetching metadata' : 'Checking files'} (${pct.toFixed(1)}%)`
      : tor.dlspeed > 0
        ? `${sbLabel}: Downloading ${pct.toFixed(1)}% (${tor.numSeeds}s/${tor.numLeechs}p)`
        : `${sbLabel}: ${pct > 0 ? `Stalled at ${pct.toFixed(1)}%` : 'Waiting for peers'} (${tor.numSeeds} seeds, ${tor.numLeechs} peers)`;

    const lastUpdMs = Date.parse(row.updated_at) || 0;
    const changed =
      row.stage_label !== nextLabel ||
      Math.abs(Number(row.progress_pct || 0) - mappedPct) >= 0.1 ||
      (row.speed_text || null) !== spd ||
      nowMs - lastUpdMs >= 45_000;

    if (changed) {
      await env.DB.prepare(
        `UPDATE jobs SET progress_pct = ?, stage_label = ?, speed_text = ?, eta_sec = ?, updated_at = ?
         WHERE id = ? AND status = 'downloading' AND gh_run_id IS NULL`,
      )
        .bind(mappedPct, nextLabel, spd, eta, nowIso(), row.id)
        .run()
        .catch(() => {});
    }
  }

  if (!readyItems.length) {
    return { checked: rows.length, readyClaimed: 0, dispatched: 0, failed: failedCount };
  }

  // Atomically claim each 100%-ready job so concurrent CF cron + browser polls NEVER double-dispatch!
  const claimed: Array<{ row: DeferredJobRow; prevCfg: EncoderConfig; nextCfg: EncoderConfig }> = [];
  for (const item of readyItems) {
    const nextCfg: EncoderConfig = { ...item.cfg, seedboxDeferred: false };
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
         AND INSTR(config_json, '"seedboxDeferred":true') > 0`,
    )
      .bind(`${sbLabel}: Ready (100%) · starting GitHub runner...`, JSON.stringify(nextCfg), ts, item.row.id)
      .run();
    const changes = Number((res.meta as { changes?: number } | undefined)?.changes || 0);
    if (changes === 1) {
      claimed.push({ row: item.row, prevCfg: item.cfg, nextCfg });
    }
  }

  if (!claimed.length) {
    return { checked: rows.length, readyClaimed: 0, dispatched: 0, failed: failedCount };
  }

  // Group simultaneously-ready jobs by batch_id (single jobs dispatch individually, multi-job batches share 1 matrix run)
  const groups = new Map<string, typeof claimed>();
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
        ids.length,
      ),
    );
    const grpVisibility = grp.some((g) => g.row.visibility === 'private') ? 'private' : 'shared';
    try {
      const dispatched = await dispatchCompressWorkflow(env, ids, maxPar);
      await saveDispatchedRunInfo(env, ids, dispatched);
      dispatchedCount += ids.length;
      await logActivity(env, {
        level: 'ok',
        category: 'seedbox',
        action: 'seedbox.ready_dispatch',
        message: `${sbLabel} reached 100% — auto-started ${ids.length} GitHub runner${ids.length === 1 ? '' : 's'} (${opts.source || 'watcher'})`,
        entityId: grp[0].row.batch_id || ids[0],
        visibility: grpVisibility,
        details: { count: ids.length, runId: dispatched.runId, source: opts.source || 'watcher' },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub dispatch failed';
      // Roll back cleanly to seedboxDeferred: true so next 1-minute CF Worker tick retries automatically!
      const ts = nowIso();
      for (const g of grp) {
        await env.DB.prepare(
          `UPDATE jobs
           SET status = 'downloading',
               stage_label = ?,
               progress_pct = 21.0,
               config_json = ?,
               updated_at = ?
           WHERE id = ? AND status = 'queued' AND gh_run_id IS NULL`,
        )
          .bind(`${sbLabel}: Ready (100%) · GitHub busy, auto-retrying...`, JSON.stringify(g.prevCfg), ts, g.row.id)
          .run()
          .catch(() => {});
      }
      await logActivity(env, {
        level: 'warn',
        category: 'github',
        action: 'seedbox.dispatch_retry_later',
        message: `${sbLabel} ready (100%) but GitHub dispatch failed (${msg.slice(0, 140)}) — will auto-retry on next tick`,
        entityId: grp[0].row.batch_id || ids[0],
        visibility: grpVisibility,
      });
    }
  }

  return {
    checked: rows.length,
    readyClaimed: claimed.length,
    dispatched: dispatchedCount,
    failed: failedCount,
  };
}
