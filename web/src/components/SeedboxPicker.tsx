import { useCallback, useMemo, useState } from 'react';
import { Download, HardDrive, Loader2, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { InspectedFileItem, SeedboxHealth, SeedboxTorrentSummary } from '@shared/types.ts';
import { api } from '../lib/api.ts';
import { fmtBytes } from '../lib/format.ts';

interface SeedboxPickerProps {
  health: SeedboxHealth;
  loadedHashes: Set<string>;
  onHealthUpdate?: (h: SeedboxHealth) => void;
  onLoadTorrent: (payload: {
    torrent: SeedboxTorrentSummary;
    files: InspectedFileItem[];
    alreadyDoneCount: number;
  }) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'warn' | 'info') => void;
}

function fmtSpeedShort(bps: number): string {
  if (!bps || bps <= 0) return '';
  if (bps >= 1_048_576) return `${(bps / 1_048_576).toFixed(1)} MB/s`;
  if (bps >= 1024) return `${Math.round(bps / 1024)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

function stateBadgeInfo(t: SeedboxTorrentSummary): { label: string; cls: string } {
  const s = t.state;
  if (t.progress >= 0.9999) {
    if (s === 'pausedUP' || s === 'stoppedUP') return { label: 'Completed', cls: 'green' };
    return { label: 'Seeding', cls: 'green' };
  }
  if (s === 'downloading' || s === 'forcedDL') {
    return { label: `DL ${(t.progress * 100).toFixed(0)}%`, cls: 'cyan' };
  }
  if (s === 'metaDL') return { label: 'Metadata', cls: 'amber' };
  if (s === 'stalledDL' || s === 'queuedDL') return { label: `Queued ${(t.progress * 100).toFixed(0)}%`, cls: 'amber' };
  if (s === 'pausedDL' || s === 'stoppedDL') return { label: `Paused ${(t.progress * 100).toFixed(0)}%`, cls: '' };
  if (s === 'error' || s === 'missingFiles') return { label: 'Error', cls: 'rose' };
  return { label: `${(t.progress * 100).toFixed(0)}%`, cls: '' };
}

export function SeedboxPicker({
  health,
  loadedHashes,
  onHealthUpdate,
  onLoadTorrent,
  notify,
}: SeedboxPickerProps) {
  const [open, setOpen] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [loading, setLoading] = useState(false);
  const [torrents, setTorrents] = useState<SeedboxTorrentSummary[]>([]);
  const [query, setQuery] = useState('');
  const [busyHash, setBusyHash] = useState<string | null>(null);
  const [deletingHash, setDeletingHash] = useState<string | null>(null);

  const fetchList = useCallback(
    async (silent = false) => {
      setLoading(true);
      try {
        const res = await api.seedboxTorrents();
        if (res.health) onHealthUpdate?.(res.health);
        setTorrents(res.torrents || []);
        setLoadedOnce(true);
      } catch (err) {
        if (!silent) notify(err instanceof Error ? err.message : 'Could not load Seedbox torrents', 'err');
      } finally {
        setLoading(false);
      }
    },
    [onHealthUpdate, notify],
  );

  function handleToggle(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen && !loadedOnce && !loading) {
      void fetchList(false);
    }
  }

  async function handlePick(t: SeedboxTorrentSummary) {
    if (busyHash) return;
    setBusyHash(t.hash);
    try {
      const res = await api.seedboxTorrentFiles(t.hash);
      onLoadTorrent({
        torrent: res.torrent,
        files: res.files,
        alreadyDoneCount: res.already_done_count || 0,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load torrent files from Seedbox', 'err');
    } finally {
      setBusyHash(null);
    }
  }

  async function handleDelete(t: SeedboxTorrentSummary) {
    if (deletingHash) return;
    const msg = `Permanently delete "${t.name}" and its files (${fmtBytes(t.sizeBytes)}) from ${health.label || 'Seedbox'}?`;
    if (!window.confirm(msg)) return;
    setDeletingHash(t.hash);
    try {
      await api.seedboxDeleteTorrent(t.hash);
      setTorrents((prev) => prev.filter((x) => x.hash !== t.hash));
      notify(`Deleted "${t.name}" from ${health.label || 'Seedbox'}`, 'info');
      void fetchList(true);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete from Seedbox', 'err');
    } finally {
      setDeletingHash(null);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return torrents;
    const toks = q.split(/\s+/).filter(Boolean);
    return torrents.filter((t) => {
      const hay = `${t.name} ${t.category} ${t.tags.join(' ')}`.toLowerCase();
      return toks.every((tok) => hay.includes(tok));
    });
  }, [torrents, query]);

  if (!health.ok) return null;

  const totalDisk = health.totalDiskBytes || 125 * 1024 ** 3;
  const freeDisk = health.freeDiskBytes ?? 0;
  const usedDisk = Math.max(0, totalDisk - freeDisk);
  const usedPct = Math.min(100, Math.round((usedDisk / Math.max(1, totalDisk)) * 100));
  const label = health.label || 'Seedbox';
  const countNum = loadedOnce ? torrents.length : (health.torrentCount ?? 0);

  return (
    <details
      className="panel sb-disclosure"
      open={open}
      onToggle={(e) => handleToggle((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="sb-summary">
        <div className="sb-summary-left">
          <HardDrive size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span className="sb-summary-title">From Seedbox ({label})</span>
          <span className="badge green">{countNum} torrent{countNum === 1 ? '' : 's'}</span>
          <span className="badge cyan">{fmtBytes(freeDisk, 1)} free</span>
          {health.dlSpeedBytes && health.dlSpeedBytes > 10_000 ? (
            <span className="badge">↓{fmtSpeedShort(health.dlSpeedBytes)}</span>
          ) : null}
        </div>
        <div className="sb-summary-right">
          <progress
            className={`sb-meter${usedPct >= 88 ? ' is-warn' : ''}`}
            value={usedPct}
            max={100}
            aria-label={`Seedbox disk usage ${usedPct}%`}
          />
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
            {usedPct}%
          </span>
        </div>
      </summary>

      <div className="sb-body">
        <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div className="file-picker-search" style={{ maxWidth: 340 }}>
            <Search
              size={12}
              style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }}
            />
            <input
              type="search"
              className="input"
              aria-label="Filter Seedbox torrents"
              placeholder="Filter Seedbox torrents…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="row-wrap" style={{ gap: 6 }}>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
              Safe headroom: {fmtBytes(health.effectiveFreeBytes ?? freeDisk, 1)}
              {typeof health.cycleUpBytes === 'number' && health.cycleQuotaBytes
                ? ` · Cycle ↑${fmtBytes(health.cycleUpBytes, 1)} / ${fmtBytes(health.cycleQuotaBytes, 0)}`
                : ''}
            </span>
            <button
              type="button"
              className="btn btn-xs"
              disabled={loading}
              onClick={() => void fetchList(false)}
            >
              <RefreshCw size={11} className={loading ? 'spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {loading && !loadedOnce ? (
          <div className="stack-sm">
            {[0, 1].map((i) => (
              <div key={i} className="skel-file">
                <div className="skel" style={{ width: `${55 + i * 16}%`, height: 13 }} />
                <div className="skel" style={{ width: 72, height: 22 }} />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)', padding: '14px 4px', textAlign: 'center' }}>
            {torrents.length === 0
              ? `No torrents currently on ${label}. Drop a .torrent or magnet below to download directly on your Seedbox.`
              : 'No Seedbox torrents match your filter.'}
          </div>
        ) : (
          <div className="sb-list">
            {filtered.map((t) => {
              const st = stateBadgeInfo(t);
              const alreadyLoaded = loadedHashes.has(t.hash);
              const isBusy = busyHash === t.hash;
              const isDel = deletingHash === t.hash;
              const isPartial = t.totalSizeBytes > 0 && t.sizeBytes > 0 && t.totalSizeBytes > t.sizeBytes * 1.05;
              return (
                <div key={t.hash} className="sb-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row-wrap" style={{ gap: 5 }}>
                      <span className={`badge ${st.cls}`}>{st.label}</span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)' }}>
                        {isPartial
                          ? `${fmtBytes(t.sizeBytes, 1)} / ${fmtBytes(t.totalSizeBytes, 1)}`
                          : fmtBytes(t.sizeBytes, 1)}
                      </span>
                      {isPartial ? (
                        <span className="badge" title="Only a subset of files in this torrent is downloaded on your Seedbox">
                          partial
                        </span>
                      ) : null}
                      {t.trackerTier === 'registered' || t.trackerTier === 'private' ? (
                        <span
                          className="badge amber"
                          title={
                            t.trackerTier === 'registered'
                              ? `Passkey-registered tracker${t.trackerLabel ? ` (${t.trackerLabel})` : ''} · ratio protected`
                              : 'Private tracker · ratio protected'
                          }
                        >
                          {t.trackerLabel || (t.trackerTier === 'private' ? 'private' : 'registered')}
                        </span>
                      ) : null}
                      {t.ratio > 0 ? (
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                          ratio {t.ratio.toFixed(2)}
                        </span>
                      ) : null}
                      {t.dlspeed > 10_000 ? (
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--cyan)' }}>
                          ↓{fmtSpeedShort(t.dlspeed)}
                        </span>
                      ) : null}
                      {t.upspeed > 10_000 ? (
                        <span className="mono" style={{ fontSize: 10.5, color: 'var(--accent)' }}>
                          ↑{fmtSpeedShort(t.upspeed)}
                        </span>
                      ) : null}
                      {t.isSquashOwned ? <span className="badge">squash</span> : null}
                    </div>
                    <div className="mono sb-name" title={t.name}>
                      {t.name}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                    <button
                      type="button"
                      className={`btn btn-xs ${alreadyLoaded ? '' : 'btn-primary'}`}
                      disabled={isBusy || isDel || alreadyLoaded}
                      onClick={() => void handlePick(t)}
                      title={alreadyLoaded ? 'Already loaded in Sources below' : 'Open files in Squash picker'}
                    >
                      {isBusy ? <Loader2 size={11} className="spin" /> : <Download size={11} />}
                      {alreadyLoaded ? 'Loaded' : 'Load Files'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      disabled={isBusy || isDel}
                      onClick={() => void handleDelete(t)}
                      title={`Delete torrent and data from ${label}`}
                      aria-label={`Delete ${t.name} from ${label}`}
                    >
                      {isDel ? <Loader2 size={11} className="spin" /> : <Trash2 size={11} />}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </details>
  );
}
