import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Check,
  Cloud,
  FolderOpen,
  Loader2,
  Settings,
  Zap,
} from 'lucide-react';
import { DEFAULT_APP_SETTINGS, DEFAULT_COMPOSER_STATE } from '@shared/presets.ts';
import type {
  AppSettings,
  BunkrAlbum,
  ComposerSavedState,
  DashboardStats,
  EncoderConfig,
  JobRecord,
  PresetDefinition,
} from '@shared/types.ts';
import { api, ApiError, type BunkrHealth, type RepoInfo } from './lib/api.ts';
import { LoginView } from './components/LoginView.tsx';
import { ComposerView } from './components/ComposerView.tsx';
import { JobsView } from './components/JobsView.tsx';
import { VaultView } from './components/VaultView.tsx';
import { SettingsView } from './components/SettingsView.tsx';

type NavPage = 'compress' | 'jobs' | 'vault' | 'settings';

interface ToastItem {
  id: number;
  msg: string;
  type: 'ok' | 'err' | 'info';
}

const EMPTY_STATS: DashboardStats = {
  totalJobs: 0,
  activeJobs: 0,
  completedJobs: 0,
  failedJobs: 0,
  totalInputBytes: 0,
  totalOutputBytes: 0,
  totalSavedBytes: 0,
  savedPct: 0,
  monthMinutesUsed: 0,
  monthMinuteBudget: 2000,
};

export function App() {
  const [authState, setAuthState] = useState<'checking' | 'anon' | 'authed'>('checking');
  const [appName, setAppName] = useState('Squash');
  const [page, setPage] = useState<NavPage>('compress');

  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [composerState, setComposerState] = useState<ComposerSavedState>(DEFAULT_COMPOSER_STATE);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'saving' | 'error'>('synced');
  const [customPresets, setCustomPresets] = useState<PresetDefinition[]>([]);
  const [albums, setAlbums] = useState<BunkrAlbum[]>([]);
  const [bunkrHealth, setBunkrHealth] = useState<BunkrHealth | null>(null);
  const [repoInfo, setRepoInfo] = useState<RepoInfo | null>(null);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);

  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [prefillUrl, setPrefillUrl] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const bootstrappedRef = useRef(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const toastSeq = useRef(1);

  const notify = useCallback((msg: string, type: 'ok' | 'err' | 'info' = 'info') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, msg, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const loadJobs = useCallback(
    async (opts?: { silent?: boolean; reconcile?: boolean }) => {
      if (!opts?.silent) setJobsLoading(true);
      try {
        const res = await api.listJobs({
          status: statusFilter,
          q: searchQuery,
          reconcile: opts?.reconcile ?? true,
        });
        setJobs(res.jobs);
        setStats(res.stats);

        // Fire browser notification when a previously active job settles
        const prev = prevActiveIdsRef.current;
        if (prev.size > 0 && appSettings.browserNotifications) {
          for (const j of res.jobs) {
            if (prev.has(j.id) && (j.status === 'completed' || j.status === 'failed')) {
              const title = j.status === 'completed' ? `Compressed: ${j.title}` : `Failed: ${j.title}`;
              const body = j.status === 'completed' ? `${j.files.length} file(s) ready on Bunkr` : j.error_message || 'Job failed';
              notify(title, j.status === 'completed' ? 'ok' : 'err');
              if ('Notification' in window && Notification.permission === 'granted') {
                try { new Notification(title, { body }); } catch { /* ignore */ }
              }
            }
          }
        }
        prevActiveIdsRef.current = new Set(
          res.jobs
            .filter((j) => j.status !== 'completed' && j.status !== 'failed' && j.status !== 'cancelled')
            .map((j) => j.id),
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthState('anon');
        }
      } finally {
        if (!opts?.silent) setJobsLoading(false);
      }
    },
    [statusFilter, searchQuery, appSettings.browserNotifications, notify],
  );

  const loadBootstrap = useCallback(async () => {
    try {
      const b = await api.bootstrap();
      setAppName(b.appName || 'Squash');
      setAppSettings(b.appSettings);
      setComposerState(b.composerState);
      setCustomPresets(b.customPresets);
      setAlbums(b.albums);
      setStats(b.stats);
      setBunkrHealth(b.bunkrHealth);
      setRepoInfo(b.repoInfo);
      bootstrappedRef.current = true;
      setSyncStatus('synced');
      void loadJobs({ silent: true, reconcile: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState('anon');
      }
    }
  }, [loadJobs]);

  useEffect(() => {
    void (async () => {
      try {
        const s = await api.authStatus();
        setAppName(s.appName || 'Squash');
        if (s.authenticated) {
          setAuthState('authed');
          await loadBootstrap();
        } else {
          setAuthState('anon');
        }
      } catch {
        setAuthState('anon');
      }
    })();
  }, [loadBootstrap]);

  // Re-fetch jobs when filter or search changes
  useEffect(() => {
    if (authState !== 'authed') return;
    const t = setTimeout(() => {
      void loadJobs({ silent: false, reconcile: false });
    }, 150);
    return () => clearTimeout(t);
  }, [authState, statusFilter, searchQuery, loadJobs]);

  // Live 4-second polling while any job is active (stops automatically when idle!)
  useEffect(() => {
    if (authState !== 'authed' || stats.activeJobs === 0) return;
    const t = setInterval(() => {
      void loadJobs({ silent: true, reconcile: true });
    }, 4000);
    return () => clearInterval(t);
  }, [authState, stats.activeJobs, loadJobs]);

  // Auto-save GUI composer state to Cloudflare D1 (debounced 450ms)
  const handleComposerStateChange = useCallback((next: ComposerSavedState) => {
    setComposerState(next);
    if (!bootstrappedRef.current) return;
    setSyncStatus('saving');
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        await api.saveComposerState(next);
        setSyncStatus('synced');
      } catch {
        setSyncStatus('error');
      }
    }, 450);
  }, []);

  const refreshAlbums = useCallback(async () => {
    try {
      const res = await api.listAlbums();
      setAlbums(res.albums);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not fetch Bunkr albums', 'err');
    }
  }, [notify]);

  const handleAlbumCreated = useCallback((album: BunkrAlbum) => {
    setAlbums((prev) => (prev.some((a) => String(a.id) === String(album.id)) ? prev : [album, ...prev]));
  }, []);

  const handleCreatePreset = useCallback(
    async (name: string, description: string, config: EncoderConfig) => {
      const res = await api.createPreset({ name, description, config });
      setCustomPresets((prev) => [res.preset, ...prev]);
      handleComposerStateChange({ ...composerState, presetId: res.preset.id });
      notify(`Saved preset "${name}" to Cloudflare`, 'ok');
    },
    [composerState, handleComposerStateChange, notify],
  );

  const handleDeletePreset = useCallback(
    async (id: string) => {
      await api.deletePreset(id);
      setCustomPresets((prev) => prev.filter((p) => p.id !== id));
      if (composerState.presetId === id) {
        handleComposerStateChange({ ...composerState, presetId: 'custom' });
      }
      notify('Custom preset deleted', 'info');
    },
    [composerState, handleComposerStateChange, notify],
  );

  const handleSaveSettings = useCallback(async (next: AppSettings) => {
    const res = await api.saveSettings(next);
    setAppSettings(res.settings);
    setStats((s) => ({ ...s, monthMinuteBudget: res.settings.monthlyMinuteBudget }));
  }, []);

  const handleLoadIntoComposer = useCallback(
    (job: JobRecord) => {
      setPrefillUrl(job.source_url);
      handleComposerStateChange({
        ...composerState,
        presetId: job.preset_id,
        config: { ...job.config },
        settingsExpanded: true,
      });
      setPage('compress');
      notify('Loaded job settings into Composer', 'info');
    },
    [composerState, handleComposerStateChange, notify],
  );

  if (authState === 'checking') {
    return (
      <main className="login-shell" style={{ alignItems: 'center', paddingTop: 0 }}>
        <div className="row" style={{ color: 'var(--text-2)', fontFamily: 'var(--font-mono)', fontSize: 12.5 }}>
          <Loader2 size={16} className="spin" />
          <span>Connecting…</span>
        </div>
      </main>
    );
  }

  if (authState === 'anon') {
    return (
      <LoginView
        appName={appName}
        onSuccess={() => {
          setAuthState('authed');
          void loadBootstrap();
        }}
      />
    );
  }

  const runnerCores = repoInfo && !repoInfo.isPrivate ? 4 : 2;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square">
                <path d="M3 7h18M7 12h10M10 17h4" />
              </svg>
            </div>
            <span>{appName}</span>
            <span className="brand-tag">{repoInfo?.isPrivate === false ? '4c · public' : '2c · private'}</span>
          </div>

          <nav className="primary-nav" aria-label="Workspace navigation">
            <button
              type="button"
              className="nav-btn"
              aria-current={page === 'compress' ? 'page' : undefined}
              onClick={() => setPage('compress')}
            >
              <Zap size={14} />
              <span>Compress</span>
            </button>
            <button
              type="button"
              className="nav-btn"
              aria-current={page === 'jobs' ? 'page' : undefined}
              onClick={() => {
                setPage('jobs');
                void loadJobs({ silent: true, reconcile: true });
              }}
            >
              <Activity size={14} />
              <span>Jobs</span>
              {stats.activeJobs > 0 ? (
                <span className="nav-count live">{stats.activeJobs}</span>
              ) : stats.totalJobs > 0 ? (
                <span className="nav-count">{stats.totalJobs}</span>
              ) : null}
            </button>
            <button
              type="button"
              className="nav-btn"
              aria-current={page === 'vault' ? 'page' : undefined}
              onClick={() => setPage('vault')}
            >
              <FolderOpen size={14} />
              <span>Vault</span>
            </button>
            <button
              type="button"
              className="nav-btn"
              aria-current={page === 'settings' ? 'page' : undefined}
              onClick={() => setPage('settings')}
            >
              <Settings size={14} />
              <span>Settings</span>
            </button>
          </nav>

          <div className="topbar-meta">
            <span
              className="status-pill hide-sm"
              title="All GUI settings & presets auto-save to Cloudflare D1"
            >
              {syncStatus === 'saving' ? (
                <>
                  <Loader2 size={11} className="spin" /> saving
                </>
              ) : syncStatus === 'error' ? (
                <>
                  <span className="dot err" /> sync err
                </>
              ) : (
                <>
                  <Cloud size={11} style={{ color: 'var(--accent)' }} />
                  <Check size={10} style={{ color: 'var(--accent)', marginLeft: -4 }} />
                  synced
                </>
              )}
            </span>

            <span
              className="status-pill hide-md"
              title={bunkrHealth?.nodeUrl ? `Bunkr node: ${bunkrHealth.nodeUrl}` : bunkrHealth?.error || 'Checking Bunkr'}
            >
              <span className={`dot ${bunkrHealth?.ok ? 'ok' : bunkrHealth ? 'err' : 'warn'}`} />
              bunkr
            </span>
          </div>
        </div>
      </header>

      <main className="main-wrap">
        {page === 'compress' ? (
          <ComposerView
            state={composerState}
            onStateChange={handleComposerStateChange}
            customPresets={customPresets}
            onCreatePreset={handleCreatePreset}
            onDeletePreset={handleDeletePreset}
            albums={albums}
            onRefreshAlbums={refreshAlbums}
            onAlbumCreated={handleAlbumCreated}
            bunkrHealth={bunkrHealth}
            runnerCores={runnerCores}
            prefillUrl={prefillUrl}
            onPrefillConsumed={() => setPrefillUrl(null)}
            onDispatched={() => {
              setPage('jobs');
              setStatusFilter('all');
              void loadJobs({ silent: false, reconcile: false });
            }}
            notify={notify}
          />
        ) : page === 'jobs' ? (
          <JobsView
            jobs={jobs}
            stats={stats}
            isPrivateRepo={repoInfo?.isPrivate !== false}
            albums={albums}
            onRefreshAlbums={refreshAlbums}
            onAlbumCreated={handleAlbumCreated}
            loading={jobsLoading}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            onRefresh={() => loadJobs({ silent: false, reconcile: true })}
            onLoadIntoComposer={handleLoadIntoComposer}
            notify={notify}
          />
        ) : page === 'vault' ? (
          <VaultView albums={albums} onRefreshAlbums={refreshAlbums} notify={notify} />
        ) : (
          <SettingsView
            settings={appSettings}
            onSave={handleSaveSettings}
            customPresets={customPresets}
            albums={albums}
            bunkrHealth={bunkrHealth}
            repoInfo={repoInfo}
            onLogout={async () => {
              await api.logout();
              bootstrappedRef.current = false;
              setAuthState('anon');
            }}
            onLogoutAll={async (inc) => {
              await api.logoutAll(inc);
              if (inc) {
                bootstrappedRef.current = false;
                setAuthState('anon');
              } else {
                notify('Revoked all other device sessions', 'ok');
              }
            }}
            notify={notify}
          />
        )}
      </main>

      {toasts.length > 0 ? (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.type}`}>
              <span className={`dot ${t.type === 'ok' ? 'ok' : t.type === 'err' ? 'err' : 'live'}`} />
              <span>{t.msg}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
