import { useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  ExternalLink,
  FolderOpen,
  HardDrive,
  Loader2,
  PackageX,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Square,
  Trash2,
  AlertTriangle,
  Sparkles,
  Clock,
} from 'lucide-react';
import type { DashboardStats, JobRecord, JobStatus } from '@shared/types.ts';
import { api } from '../lib/api.ts';
import { copyToClipboard, fmtBytes, fmtDuration, fmtRelativeTime, sourceLabel } from '../lib/format.ts';

const STAGES: Array<{ key: string; label: string; statuses: JobStatus[] }> = [
  { key: 'queue', label: 'Queue', statuses: ['queued'] },
  { key: 'check', label: 'Check', statuses: ['preflight', 'cleanup'] },
  { key: 'fetch', label: 'Fetch', statuses: ['downloading'] },
  { key: 'probe', label: 'Probe', statuses: ['probing'] },
  { key: 'encode', label: 'Encode', statuses: ['encoding', 'splitting'] },
  { key: 'upload', label: 'Upload', statuses: ['uploading'] },
];

function stageIndex(status: JobStatus): number {
  if (status === 'completed') return STAGES.length;
  const idx = STAGES.findIndex((s) => s.statuses.includes(status));
  return idx === -1 ? 0 : idx;
}

function isActiveStatus(s: JobStatus): boolean {
  return s !== 'completed' && s !== 'failed' && s !== 'cancelled';
}

interface JobsViewProps {
  jobs: JobRecord[];
  stats: DashboardStats;
  isPrivateRepo: boolean;
  loading: boolean;
  statusFilter: string;
  onStatusFilterChange: (s: string) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onRefresh: () => Promise<void>;
  onLoadIntoComposer: (job: JobRecord) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'info') => void;
}

export function JobsView({
  jobs,
  stats,
  isPrivateRepo,
  loading,
  statusFilter,
  onStatusFilterChange,
  searchQuery,
  onSearchQueryChange,
  onRefresh,
  onLoadIntoComposer,
  notify,
}: JobsViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  async function doCopy(key: string, text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      notify(label, 'ok');
      setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1600);
    }
  }

  async function handleCancel(id: string) {
    setBusyId(id);
    try {
      await api.cancelJob(id);
      notify('Cancellation requested', 'info');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cancel failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetry(id: string) {
    setBusyId(id);
    try {
      await api.retryJob(id);
      notify('Re-dispatched job to GitHub Actions', 'ok');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Retry failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(job: JobRecord, deleteRelease = false) {
    setBusyId(job.id);
    try {
      await api.deleteJob(job.id, deleteRelease);
      notify('Job removed from history', 'info');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteReleaseOnly(job: JobRecord) {
    setBusyId(job.id);
    try {
      await api.deleteJobRelease(job.id);
      notify(`Deleted temporary GitHub Release (${job.release_tag})`, 'ok');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete release', 'err');
    } finally {
      setBusyId(null);
    }
  }

  const quotaPct = Math.min(100, (stats.monthMinutesUsed / Math.max(1, stats.monthMinuteBudget)) * 100);
  const quotaClass = quotaPct >= 85 ? 'rose' : quotaPct >= 65 ? 'amber' : '';

  return (
    <div className="stack-lg">
      {/* KPI Metrics Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Space Saved</span>
            <Sparkles size={13} style={{ color: 'var(--accent)' }} />
          </div>
          <div className="kpi-val" style={{ color: 'var(--accent-bright)' }}>
            {stats.totalSavedBytes > 0 ? fmtBytes(stats.totalSavedBytes, 2) : '0 MB'}
          </div>
          <div className="kpi-sub">
            {stats.totalInputBytes > 0
              ? `−${stats.savedPct.toFixed(1)}% · ${fmtBytes(stats.totalInputBytes, 1)} → ${fmtBytes(stats.totalOutputBytes, 1)}`
              : 'No completed encodes yet'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Active Runners</span>
            <Activity size={13} style={{ color: stats.activeJobs > 0 ? 'var(--cyan)' : 'var(--text-3)' }} />
          </div>
          <div className="kpi-val" style={{ color: stats.activeJobs > 0 ? 'var(--cyan)' : 'var(--text-1)' }}>
            {stats.activeJobs}
          </div>
          <div className="kpi-sub">
            {stats.activeJobs > 0 ? 'Live polling every 4s' : 'Idle · 0 min/s'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Completed</span>
          </div>
          <div className="kpi-val">{stats.completedJobs}</div>
          <div className="kpi-sub">
            {stats.totalJobs} total · {stats.failedJobs} failed
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>{isPrivateRepo ? 'Private Quota (Month)' : 'Runner Usage (Month)'}</span>
            <Clock size={13} style={{ color: 'var(--text-3)' }} />
          </div>
          <div className="kpi-val">
            {stats.monthMinutesUsed}m
            {isPrivateRepo ? (
              <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--text-3)' }}>
                {' '}/ {stats.monthMinuteBudget}m
              </span>
            ) : (
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--accent-bright)', marginLeft: 6 }}>
                unlimited
              </span>
            )}
          </div>
          {isPrivateRepo ? (
            <div className="bar-track" style={{ marginTop: 2 }}>
              <div className={`bar-fill ${quotaClass}`} style={{ width: `${quotaPct}%` }} />
            </div>
          ) : (
            <div className="kpi-sub">Public repo · 4 vCPU / 16 GB</div>
          )}
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="segmented" role="group" aria-label="Filter jobs by status">
          {(
            [
              ['all', `All (${stats.totalJobs})`],
              ['active', `Active (${stats.activeJobs})`],
              ['completed', `Completed (${stats.completedJobs})`],
              ['failed', `Failed (${stats.failedJobs})`],
            ] as const
          ).map(([key, lbl]) => (
            <button
              key={key}
              type="button"
              className={`seg-btn accent ${statusFilter === key ? 'active' : ''}`}
              onClick={() => onStatusFilterChange(key)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="row" style={{ flex: '1 1 240px', maxWidth: 380 }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={13} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }} />
            <input
              type="search"
              className="input"
              aria-label="Search jobs"
              placeholder="Search title, URL, or album…"
              style={{ paddingLeft: 30, height: 32 }}
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ height: 32 }}
            disabled={loading}
            onClick={() => void onRefresh()}
            aria-label="Refresh jobs"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {/* Jobs List */}
      {jobs.length === 0 ? (
        <div className="panel empty-state">
          <Activity size={24} style={{ opacity: 0.45 }} />
          <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-2)' }}>No matching jobs</div>
          <div style={{ fontSize: 12 }}>Submit a video URL or drop a .torrent in the Compress tab to get started.</div>
        </div>
      ) : (
        <div className="stack-md">
          {jobs.map((job) => {
            const active = isActiveStatus(job.status);
            const curStage = stageIndex(job.status);
            const isBusy = busyId === job.id;
            const savedBytes =
              job.input_size_bytes && job.output_size_bytes
                ? job.input_size_bytes - job.output_size_bytes
                : null;
            const savedPct =
              savedBytes !== null && job.input_size_bytes && job.input_size_bytes > 0
                ? (savedBytes / job.input_size_bytes) * 100
                : null;
            const outRatioPct =
              job.input_size_bytes && job.output_size_bytes && job.input_size_bytes > 0
                ? Math.max(2, Math.min(100, (job.output_size_bytes / job.input_size_bytes) * 100))
                : 0;
            const allLinks = job.files.map((f) => f.url).filter(Boolean);

            return (
              <article
                key={job.id}
                className={`job-card ${
                  active
                    ? 'is-active'
                    : job.status === 'completed'
                      ? 'is-completed'
                      : job.status === 'failed'
                        ? 'is-failed'
                        : 'is-cancelled'
                }`}
              >
                {/* Header */}
                <div className="row-between" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row-wrap" style={{ gap: 6, marginBottom: 4 }}>
                      {active ? (
                        <span className="badge cyan">
                          <span className="dot live" /> {job.status}
                        </span>
                      ) : job.status === 'completed' ? (
                        <span className="badge green">completed</span>
                      ) : job.status === 'failed' ? (
                        <span className="badge rose">failed</span>
                      ) : (
                        <span className="badge">cancelled</span>
                      )}
                      <span className="badge">{sourceLabel(job.source_type)}</span>
                      <span className="badge">{job.preset_name}</span>
                      {job.runner_cores ? <span className="badge">{job.runner_cores}c</span> : null}
                      {job.disk_cleaned ? (
                        <span className="badge amber">
                          <HardDrive size={10} /> disk cleaned
                        </span>
                      ) : null}
                      {job.destination === 'github_release' ? (
                        <span className="badge amber">GitHub Release fallback</span>
                      ) : null}
                      {job.log_purged ? <span className="badge">logs purged</span> : null}
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {fmtRelativeTime(job.created_at)}
                        {job.gh_duration_sec ? ` · ran ${fmtDuration(job.gh_duration_sec)}` : ''}
                      </span>
                    </div>
                    <div className="job-title">{job.title}</div>
                    <div className="job-url" title={job.source_url}>{job.source_url}</div>
                  </div>

                  {/* Action Buttons */}
                  <div className="row-wrap" style={{ gap: 5 }}>
                    {job.album_url ? (
                      <a href={job.album_url} target="_blank" rel="noreferrer" className="btn btn-xs">
                        <FolderOpen size={11} />
                        {job.album_name || 'Album'}
                      </a>
                    ) : null}
                    {allLinks.length > 0 ? (
                      <button
                        type="button"
                        className="btn btn-xs btn-primary"
                        onClick={() => void doCopy(`all-${job.id}`, allLinks.join('\n'), `Copied ${allLinks.length} link(s) for IDM`)}
                      >
                        {copiedKey === `all-${job.id}` ? <Check size={11} /> : <Copy size={11} />}
                        {allLinks.length > 1 ? `Copy All (${allLinks.length})` : 'Copy Link'}
                      </button>
                    ) : null}
                    {job.gh_run_url ? (
                      <a href={job.gh_run_url} target="_blank" rel="noreferrer" className="btn btn-xs" title="Open GitHub Actions run">
                        Run <ExternalLink size={10} />
                      </a>
                    ) : null}
                    {active ? (
                      <button
                        type="button"
                        className="btn btn-xs btn-danger"
                        disabled={isBusy}
                        onClick={() => void handleCancel(job.id)}
                      >
                        {isBusy ? <Loader2 size={11} className="spin" /> : <Square size={10} />}
                        Cancel
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-xs"
                          disabled={isBusy}
                          onClick={() => void handleRetry(job.id)}
                          title="Re-run with same settings"
                        >
                          {isBusy ? <Loader2 size={11} className="spin" /> : <RotateCcw size={11} />}
                          Retry
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() => onLoadIntoComposer(job)}
                          title="Load URL & settings back into Composer to tweak"
                        >
                          <Send size={10} /> Tweak
                        </button>
                        {job.release_tag ? (
                          <button
                            type="button"
                            className="btn btn-xs btn-danger"
                            disabled={isBusy}
                            onClick={() => void handleDeleteReleaseOnly(job)}
                            title="Delete temporary private GitHub Release asset"
                          >
                            <PackageX size={11} /> Del Release
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          disabled={isBusy}
                          onClick={() => void handleDelete(job, Boolean(job.release_tag))}
                          aria-label="Delete job from history"
                          title="Delete job record"
                        >
                          <Trash2 size={11} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Live Active Pipeline Progress */}
                {active ? (
                  <div className="stack-sm">
                    <div className="stage-steps">
                      {STAGES.map((st, idx) => (
                        <div key={st.key} className="stage-step">
                          <div className={`stage-seg ${idx < curStage ? 'done' : idx === curStage ? 'active' : ''}`} />
                          <span className={`stage-lbl ${idx < curStage ? 'done' : idx === curStage ? 'active' : ''}`}>
                            {st.label}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill cyan" style={{ width: `${Math.max(2, job.progress_pct)}%` }} />
                    </div>
                    <div className="row-between mono" style={{ fontSize: 11.5, color: 'var(--text-2)', flexWrap: 'wrap', gap: 8 }}>
                      <span>
                        <strong style={{ color: 'var(--cyan)' }}>{job.progress_pct.toFixed(1)}%</strong> · {job.stage_label}
                      </span>
                      <span className="row" style={{ gap: 10 }}>
                        {job.speed_text ? <span>{job.speed_text}</span> : null}
                        {job.eta_sec !== null && job.eta_sec !== undefined ? (
                          <span>ETA {fmtDuration(job.eta_sec)}</span>
                        ) : null}
                        {job.input_size_bytes ? <span>in {fmtBytes(job.input_size_bytes)}</span> : null}
                      </span>
                    </div>
                    {job.probe_est && job.probe_est.estTimeSec > 0 ? (
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        8s probe: {job.probe_est.sampleSpeed}x ({job.probe_est.sampleFps} fps) · est{' '}
                        {fmtDuration(job.probe_est.estTimeSec)} · est output {fmtBytes(job.probe_est.estSizeBytes)}
                        {job.probe_est.adjustedPreset ? ` · auto-preset → ${job.probe_est.adjustedPreset}` : ''}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Completed Size Reduction & Stream Comparison */}
                {job.status === 'completed' && job.input_size_bytes && job.output_size_bytes ? (
                  <div className="stack-sm">
                    <div className="row-between mono" style={{ fontSize: 12, flexWrap: 'wrap', gap: 8 }}>
                      <span>
                        <span style={{ color: 'var(--text-2)' }}>{fmtBytes(job.input_size_bytes, 2)}</span>
                        {' → '}
                        <strong style={{ color: 'var(--accent-bright)' }}>{fmtBytes(job.output_size_bytes, 2)}</strong>
                        {savedPct !== null ? (
                          <span style={{ color: savedPct >= 0 ? 'var(--accent-bright)' : '#fbbf24', marginLeft: 8 }}>
                            ({savedPct >= 0 ? `−${savedPct.toFixed(1)}%` : `+${Math.abs(savedPct).toFixed(1)}%`})
                          </span>
                        ) : null}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {job.input_info?.codec ? `${job.input_info.codec} ${job.input_info.height || ''}p` : ''}
                        {job.input_info?.codec && job.output_info?.codec ? ' → ' : ''}
                        {job.output_info?.codec
                          ? `${job.output_info.codec} ${job.output_info.height || ''}p @ ${job.output_info.bitrateKbps || '?'}k`
                          : ''}
                        {job.duration_sec ? ` · ${fmtDuration(job.duration_sec)}` : ''}
                      </span>
                    </div>
                    <div className="bar-track" title={`Output is ${outRatioPct.toFixed(1)}% of original size`}>
                      <div className="bar-fill" style={{ width: `${outRatioPct}%` }} />
                    </div>
                  </div>
                ) : null}

                {/* Warnings & Errors */}
                {job.warnings.length > 0 ? (
                  <div className="alert warn" style={{ padding: '6px 10px', fontSize: 11.5 }}>
                    <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>{job.warnings.join(' · ')}</span>
                  </div>
                ) : null}

                {job.error_message && job.status === 'failed' ? (
                  <div className="alert err" style={{ padding: '7px 10px', fontSize: 12 }}>
                    <span className="mono" style={{ wordBreak: 'break-word' }}>{job.error_message}</span>
                  </div>
                ) : null}

                {/* Output Files */}
                {job.files.length > 0 ? (
                  <div className="stack-sm">
                    {job.files.map((f) => (
                      <div key={f.id} className="out-file-row">
                        <div className="row" style={{ minWidth: 0, flex: 1, gap: 8 }}>
                          <span
                            className="mono"
                            style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            title={f.file_name}
                          >
                            {f.file_name}
                          </span>
                          {f.part_total > 1 ? (
                            <span className="badge">part {f.part_index}/{f.part_total}</span>
                          ) : null}
                          {f.skipped_reencode ? (
                            <span className="badge amber">original kept</span>
                          ) : null}
                          <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)', flexShrink: 0 }}>
                            {fmtBytes(f.output_size_bytes)}
                          </span>
                        </div>
                        <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn btn-xs"
                            onClick={() => void doCopy(f.id, f.url, 'Copied URL')}
                          >
                            {copiedKey === f.id ? <Check size={11} /> : <Copy size={11} />}
                            Copy
                          </button>
                          <a href={f.url} target="_blank" rel="noreferrer" className="btn btn-xs btn-primary">
                            Open <ExternalLink size={10} />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
