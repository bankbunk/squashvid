import type { Env } from './env.ts';
import { MAX_PARALLEL_RUNNERS } from '../../shared/presets.ts';

function ghHeaders(env: Env): Record<string, string> {
  return {
    Authorization: `Bearer ${env.GITHUB_TOKEN.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'squash-cf-pages/1.0',
    'Content-Type': 'application/json',
  };
}

function repoBase(env: Env): string {
  return `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
}

export interface DispatchRunResult {
  runId: number | null;
  htmlUrl: string | null;
}

export function isRunnerWorkflowName(name: string | null | undefined): boolean {
  const s = String(name || '').trim().toLowerCase();
  return s === 'runner' || s.includes('runner') || s.includes('compress');
}

export async function dispatchCompressWorkflow(
  env: Env,
  jobIds: string[],
  maxParallel: number,
): Promise<DispatchRunResult> {
  const clamped = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(maxParallel || MAX_PARALLEL_RUNNERS)));
  const matrix = { include: jobIds.map((job_id) => ({ job_id })) };
  const res = await fetch(`${repoBase(env)}/actions/workflows/runner.yml/dispatches`, {
    method: 'POST',
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || 'main',
      return_run_details: true,
      inputs: {
        jobs_json: JSON.stringify(matrix),
        max_parallel: String(clamped),
      },
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub dispatch failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  if (res.status === 200) {
    try {
      const data = (await res.json()) as { workflow_run_id?: number; html_url?: string };
      const runId = typeof data.workflow_run_id === 'number' && data.workflow_run_id > 0 ? data.workflow_run_id : null;
      const htmlUrl = typeof data.html_url === 'string' && data.html_url.startsWith('http') ? data.html_url : null;
      return { runId, htmlUrl };
    } catch {
      return { runId: null, htmlUrl: null };
    }
  }
  return { runId: null, htmlUrl: null };
}

export async function dispatchInspectWorkflow(env: Env, inspectionId: string): Promise<void> {
  const res = await fetch(`${repoBase(env)}/actions/workflows/probe.yml/dispatches`, {
    method: 'POST',
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || 'main',
      inputs: { inspection_id: inspectionId },
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`GitHub inspect dispatch failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
}

export async function getWorkflowRun(env: Env, runId: number): Promise<{
  id: number;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
} | null> {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, { headers: ghHeaders(env) });
  if (!res.ok) return null;
  return (await res.json()) as {
    id: number;
    status: string;
    conclusion: string | null;
    html_url: string;
    created_at: string;
    updated_at: string;
  };
}

export interface WorkflowRunJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
  html_url: string;
}

export async function listWorkflowRunJobs(env: Env, runId: number): Promise<WorkflowRunJob[]> {
  const all: WorkflowRunJob[] = [];
  for (let page = 1; page <= 3; page++) {
    const res = await fetch(`${repoBase(env)}/actions/runs/${runId}/jobs?per_page=100&page=${page}`, {
      headers: ghHeaders(env),
    });
    if (!res.ok) break;
    const data = (await res.json()) as { total_count?: number; jobs?: WorkflowRunJob[] };
    const batch = data.jobs || [];
    all.push(...batch);
    if (batch.length < 100 || (typeof data.total_count === 'number' && all.length >= data.total_count)) break;
  }
  return all;
}

export async function cancelWorkflowRun(env: Env, runId: number): Promise<boolean> {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}/cancel`, {
    method: 'POST',
    headers: ghHeaders(env),
  });
  if (res.status === 202 || res.ok) return true;
  // Stuck queued runs or runs rejecting normal cancel respond to GitHub's force-cancel endpoint
  const forced = await fetch(`${repoBase(env)}/actions/runs/${runId}/force-cancel`, {
    method: 'POST',
    headers: ghHeaders(env),
  }).catch(() => null);
  return Boolean(forced && (forced.status === 202 || forced.ok));
}

/**
 * Fallback lookup for legacy/orphan jobs whose gh_run_id was not persisted at dispatch time.
 * Matches by exact matrix job name first, then falls back to an unclaimed zero-job run created
 * within [-5s, +45s] of the job (covers runs stuck in "Waiting for pending jobs" or startup_failure).
 */
export async function findWorkflowRunForOrphanJob(
  env: Env,
  jobId: string,
  createdAtIso: string,
  claimedRunIds: Set<number>,
): Promise<WorkflowRunSummary | null> {
  const runs = await listRecentRuns(env, 15).catch(() => []);
  const runnerRuns = runs.filter((r) => isRunnerWorkflowName(r.name));
  const exactNew = `Runner (${jobId})`;
  const exactOld = `Compress (${jobId})`;
  const jobMs = Date.parse(createdAtIso) || 0;

  // Pass 1: exact matrix job match across recent runs
  for (const run of runnerRuns.slice(0, 8)) {
    const ghJobs = await listWorkflowRunJobs(env, run.id).catch(() => []);
    if (ghJobs.some((j) => j.name === exactNew || j.name === exactOld || j.name.includes(jobId))) {
      return run;
    }
    // Pass 2 candidate: 0-job queued or startup_failure run matching creation timestamp closely
    if (
      ghJobs.length === 0 &&
      !claimedRunIds.has(run.id) &&
      jobMs > 0 &&
      (run.status !== 'completed' || run.conclusion === 'startup_failure')
    ) {
      const runMs = Date.parse(run.created_at) || 0;
      const delta = runMs - jobMs;
      if (delta >= -5000 && delta <= 45_000) {
        return run;
      }
    }
  }
  return null;
}

export async function deleteWorkflowRun(env: Env, runId: number): Promise<{ ok: boolean; status: number }> {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, {
    method: 'DELETE',
    headers: ghHeaders(env),
  });
  return { ok: res.status === 204 || res.status === 404 || res.ok, status: res.status };
}

function ghHeadersForToken(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'squash-cf-pages/1.0',
    'Content-Type': 'application/json',
  };
}

function resolveReleaseRepoAuth(
  env: Env,
  targetRepo?: string | null,
): Array<{ repo: string; token: string }> {
  const mainRepo = `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`;
  const mainToken = (env.GITHUB_TOKEN || '').trim();
  const mediaRepo = (env.MEDIA_GITHUB_REPO || '').trim();
  const mediaToken = (env.MEDIA_GITHUB_TOKEN || '').trim();
  const desired = (targetRepo || '').trim();

  const out: Array<{ repo: string; token: string }> = [];
  const push = (repo: string, token: string) => {
    if (!repo || !token) return;
    if (!out.some((x) => x.repo.toLowerCase() === repo.toLowerCase())) {
      out.push({ repo, token });
    }
  };

  if (desired) {
    if (mediaRepo && desired.toLowerCase() === mediaRepo.toLowerCase() && mediaToken) {
      push(mediaRepo, mediaToken);
    } else if (desired.toLowerCase() === mainRepo.toLowerCase() && mainToken) {
      push(mainRepo, mainToken);
    } else {
      // Unknown custom repo — try mediaToken first, then mainToken
      if (mediaToken) push(desired, mediaToken);
      if (mainToken) push(desired, mainToken);
    }
    return out;
  }

  // No explicit targetRepo: check private media cache repo first, then main repo
  if (mediaRepo && mediaToken) push(mediaRepo, mediaToken);
  if (mainRepo && mainToken) push(mainRepo, mainToken);
  return out;
}

export async function deleteReleaseAssetById(
  env: Env,
  assetId: number,
  targetRepo?: string | null,
): Promise<boolean> {
  const targets = resolveReleaseRepoAuth(env, targetRepo);
  for (const { repo, token } of targets) {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases/assets/${assetId}`, {
      method: 'DELETE',
      headers: ghHeadersForToken(token),
    }).catch(() => null);
    if (res && (res.status === 204 || res.status === 404 || res.ok)) {
      return true;
    }
  }
  return false;
}

export async function deleteReleaseByTag(
  env: Env,
  tag: string,
  targetRepo?: string | null,
): Promise<boolean> {
  const cleanTag = String(tag || '').trim();
  if (!cleanTag) return false;
  const targets = resolveReleaseRepoAuth(env, targetRepo);
  let deletedAny = false;
  for (const { repo, token } of targets) {
    const headers = ghHeadersForToken(token);
    const base = `https://api.github.com/repos/${repo}`;
    const getRes = await fetch(`${base}/releases/tags/${encodeURIComponent(cleanTag)}`, {
      headers,
    }).catch(() => null);
    if (getRes?.ok) {
      const rel = (await getRes.json().catch(() => null)) as { id?: number } | null;
      if (rel?.id) {
        const delRel = await fetch(`${base}/releases/${rel.id}`, {
          method: 'DELETE',
          headers,
        }).catch(() => null);
        if (delRel && (delRel.status === 204 || delRel.status === 404 || delRel.ok)) {
          deletedAny = true;
        }
      }
    }
    const delRef = await fetch(`${base}/git/refs/tags/${encodeURIComponent(cleanTag)}`, {
      method: 'DELETE',
      headers,
    }).catch(() => null);
    if (delRef && (delRef.status === 204 || delRef.ok)) {
      deletedAny = true;
    }
    if (deletedAny) return true;
  }
  return deletedAny;
}

export async function getRepoInfo(env: Env): Promise<{
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  runnerSpec: string;
  privateFallbackAvailable: boolean;
  fallbackRepo: string | null;
  ok: boolean;
  error?: string;
}> {
  const mediaRepo = (env.MEDIA_GITHUB_REPO || '').trim();
  const hasMediaFallback = Boolean(mediaRepo && (env.MEDIA_GITHUB_TOKEN || '').trim());
  try {
    const res = await fetch(repoBase(env), { headers: ghHeaders(env) });
    if (!res.ok) {
      return {
        fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
        isPrivate: true,
        defaultBranch: env.GITHUB_BRANCH || 'main',
        runnerSpec: '2 vCPU · 8 GB RAM',
        privateFallbackAvailable: hasMediaFallback,
        fallbackRepo: hasMediaFallback ? mediaRepo : null,
        ok: false,
        error: `HTTP ${res.status}`,
      };
    }
    const r = (await res.json()) as { full_name: string; private: boolean; default_branch: string };
    const isPrivate = Boolean(r.private);
    const privateFallbackAvailable = hasMediaFallback || isPrivate;
    return {
      fullName: r.full_name,
      isPrivate,
      defaultBranch: r.default_branch,
      runnerSpec: isPrivate ? '2 vCPU · 8 GB RAM (Private)' : '4 vCPU · 16 GB RAM (Public)',
      privateFallbackAvailable,
      fallbackRepo: hasMediaFallback ? mediaRepo : isPrivate ? r.full_name : null,
      ok: true,
    };
  } catch (err) {
    return {
      fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
      isPrivate: true,
      defaultBranch: env.GITHUB_BRANCH || 'main',
      runnerSpec: '2 vCPU · 8 GB RAM',
      privateFallbackAvailable: hasMediaFallback,
      fallbackRepo: hasMediaFallback ? mediaRepo : null,
      ok: false,
      error: err instanceof Error ? err.message : 'GitHub unreachable',
    };
  }
}

export interface WorkflowRunSummary {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
}

export async function listRecentRuns(
  env: Env,
  perPage = 10,
  status?: string,
): Promise<WorkflowRunSummary[]> {
  const capped = Math.max(1, Math.min(100, Math.round(perPage || 10)));
  const qs = new URLSearchParams({ per_page: String(capped) });
  if (status) qs.set('status', status);
  const res = await fetch(`${repoBase(env)}/actions/runs?${qs.toString()}`, { headers: ghHeaders(env) });
  if (!res.ok) return [];
  const data = (await res.json()) as { workflow_runs?: WorkflowRunSummary[] };
  return data.workflow_runs || [];
}
