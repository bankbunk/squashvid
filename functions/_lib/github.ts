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

export async function dispatchCompressWorkflow(
  env: Env,
  jobIds: string[],
  maxParallel: number,
): Promise<void> {
  const clamped = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(maxParallel || MAX_PARALLEL_RUNNERS)));
  const matrix = { include: jobIds.map((job_id) => ({ job_id })) };
  const res = await fetch(`${repoBase(env)}/actions/workflows/compress.yml/dispatches`, {
    method: 'POST',
    headers: ghHeaders(env),
    body: JSON.stringify({
      ref: env.GITHUB_BRANCH || 'main',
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
}

export async function dispatchInspectWorkflow(env: Env, inspectionId: string): Promise<void> {
  const res = await fetch(`${repoBase(env)}/actions/workflows/inspect.yml/dispatches`, {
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
  for (let page = 1; page <= 2; page++) {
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
  return res.status === 202 || res.ok;
}

export async function deleteWorkflowRun(env: Env, runId: number): Promise<{ ok: boolean; status: number }> {
  const res = await fetch(`${repoBase(env)}/actions/runs/${runId}`, {
    method: 'DELETE',
    headers: ghHeaders(env),
  });
  return { ok: res.status === 204 || res.status === 404 || res.ok, status: res.status };
}

export async function deleteReleaseByTag(env: Env, tag: string): Promise<void> {
  const getRes = await fetch(`${repoBase(env)}/releases/tags/${encodeURIComponent(tag)}`, {
    headers: ghHeaders(env),
  });
  if (getRes.ok) {
    const rel = (await getRes.json()) as { id: number };
    await fetch(`${repoBase(env)}/releases/${rel.id}`, {
      method: 'DELETE',
      headers: ghHeaders(env),
    });
  }
  await fetch(`${repoBase(env)}/git/refs/tags/${encodeURIComponent(tag)}`, {
    method: 'DELETE',
    headers: ghHeaders(env),
  });
}

export async function getRepoInfo(env: Env): Promise<{
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  runnerSpec: string;
  ok: boolean;
  error?: string;
}> {
  try {
    const res = await fetch(repoBase(env), { headers: ghHeaders(env) });
    if (!res.ok) {
      return {
        fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
        isPrivate: true,
        defaultBranch: env.GITHUB_BRANCH || 'main',
        runnerSpec: '2 vCPU · 8 GB RAM',
        ok: false,
        error: `HTTP ${res.status}`,
      };
    }
    const r = (await res.json()) as { full_name: string; private: boolean; default_branch: string };
    return {
      fullName: r.full_name,
      isPrivate: Boolean(r.private),
      defaultBranch: r.default_branch,
      runnerSpec: r.private ? '2 vCPU · 8 GB RAM (Private)' : '4 vCPU · 16 GB RAM (Public)',
      ok: true,
    };
  } catch (err) {
    return {
      fullName: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}`,
      isPrivate: true,
      defaultBranch: env.GITHUB_BRANCH || 'main',
      runnerSpec: '2 vCPU · 8 GB RAM',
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
