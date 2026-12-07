import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Cloud,
  FolderOpen,
  Loader2,
  RefreshCw,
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
  SeedboxHealth,
} from '@shared/types.ts';
import { api, ApiError, VERIFY_NEEDED_EVENT, VERIFY_OK_EVENT, type BunkrHealth, type RepoInfo } from './lib/api.ts';
import { fmtBytes } from './lib/format.ts';
import { LoginView } from './components/LoginView.tsx';
import { ComposerView } from './components/ComposerView.tsx';
import { JobsView } from './components/JobsView.tsx';
import { VaultView } from './components/VaultView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { SquashLoader } from './components/SquashLoader.tsx';
import { CylindricalBackdrop } from './components/CylindricalBackdrop.tsx';

type NavPage = 'new' | 'jobs' | 'vault' | 'settings';

const VALID_PAGES = new Set<NavPage>(['new', 'jobs', 'vault', 'settings']);
const TAB_STORAGE_KEY = 'squash_active_tab';
const MIN_SPLASH_MS = 3000;

function normalizePage(raw: string | null | undefined): NavPage | null {
  if (!raw) return null;
  const cleaned = raw.replace(/^#\/?/, '').trim().toLowerCase();
  if (cleaned === 'compress') return 'new';
  return VALID_PAGES.has(cleaned as NavPage) ? (cleaned as NavPage) : null;
}

function readInitialPage(): NavPage {
  if (typeof window === 'undefined') return 'new';
  const fromHash = normalizePage(window.location.hash);
  if (fromHash) return fromHash;
  try {
    const saved = normalizePage(window.sessionStorage.getItem(TAB_STORAGE_KEY));
    if (saved) return saved;
  } catch { /* ignore */ }
  return 'new';
}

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
  const [splashMinDone, setSplashMinDone] = useState(false);
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashExiting, setSplashExiting] = useState(false);
  const [splashError, setSplashError] = useState<string | null>(null);
  const [appName, setAppName] = useState('Squash');
  const [page, setPage] = useState<NavPage>(readInitialPage);

  useEffect(() => {
    const targetHash = `#${page}`;
    if (window.location.hash !== targetHash) {
      window.history.replaceState(null, '', targetHash);
    }
    try {
      window.sessionStorage.setItem(TAB_STORAGE_KEY, page);
    } catch { /* ignore */ }
  }, [page]);

  useEffect(() => {
    const onHash = () => {
      const next = normalizePage(window.location.hash);
      if (next) setPage(next);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [composerState, setComposerState] = useState<ComposerSavedState>(DEFAULT_COMPOSER_STATE);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'saving' | 'error'>('synced');
  const [customPresets, setCustomPresets] = useState<PresetDefinition[]>([]);
  const [albums, setAlbums] = useState<BunkrAlbum[]>([]);
  const [bunkrHealth, setBunkrHealth] = useState<BunkrHealth | null>(null);
  const [repoInfo, setRepoInfo] = useState<RepoInfo | null>(null);
  const [seedboxHealth, setSeedboxHealth] = useState<SeedboxHealth | null>(null);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [bootstrapHydrated, setBootstrapHydrated] = useState(false);

  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsHydrated, setJobsHydrated] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [prefillUrl, setPrefillUrl] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [verifyNeeded, setVerifyNeeded] = useState(false);

  const bootstrappedRef = useRef(false);
  const startupRanRef = useRef(false);
  const filterInitRef = useRef(false);
  const jobsInFlightRef = useRef(false);
  const pollTickRef = useRef(0);
  const lastVisFetchRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const toastSeq = useRef(1);

  useEffect(() => {
    const onNeed = () => setVerifyNeeded(true);
    const onOk = () => setVerifyNeeded(false);
    window.addEventListener(VERIFY_NEEDED_EVENT, onNeed);
    window.addEventListener(VERIFY_OK_EVENT, onOk);
    return () => {
      window.removeEventListener(VERIFY_NEEDED_EVENT, onNeed);
      window.removeEventListener(VERIFY_OK_EVENT, onOk);
    };
  }, []);

  const notify = useCallback((msg: string, type: 'ok' | 'err' | 'info' = 'info') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, msg, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const loadJobs = useCallback(
    async (opts?: { silent?: boolean; reconcile?: boolean | 'force' }) => {
      if (opts?.silent && jobsInFlightRef.current) return;
      jobsInFlightRef.current = true;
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
        if (err instanceof ApiError && err.isChallenge) {
          setVerifyNeeded(true);
        } else if (err instanceof ApiError && err.status === 401) {
          setAuthState('anon');
        } else if (!opts?.silent) {
          notify(err instanceof Error ? err.message : 'Failed to load jobs', 'err');
        }
      } finally {
        jobsInFlightRef.current = false;
        setJobsHydrated(true);
        if (!opts?.silent) setJobsLoading(false);
      }
    },
    [statusFilter, searchQuery, appSettings.browserNotifications, notify],
  );

  const loadBootstrap = useCallback(async () => {
    const jobsPromise = loadJobs({ silent: true, reconcile: true });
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
      setSeedboxHealth(b.seedboxHealth ?? null);
      bootstrappedRef.current = true;
      setSyncStatus('synced');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState('anon');
      }
    } finally {
      setBootstrapHydrated(true);
      await jobsPromise;
    }
  }, [loadJobs]);

  const checkStartupAuth = useCallback(async () => {
    setSplashError(null);
    try {
      const s = await api.authStatus();
      setAppName(s.appName || 'Squash');
      if (s.authenticated) {
        setAuthState('authed');
        void loadBootstrap();
      } else {
        setAuthState('anon');
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState('anon');
      } else if (err instanceof ApiError && err.isChallenge) {
        setSplashError('Browser verification required — reload the page to continue.');
      } else {
        setSplashError(err instanceof Error ? err.message : 'Unable to reach Squash server.');
      }
    }
  }, [loadBootstrap]);

  useEffect(() => {
    const timer = setTimeout(() => setSplashMinDone(true), MIN_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (startupRanRef.current) return;
    startupRanRef.current = true;
    void checkStartupAuth();
  }, [checkStartupAuth]);

  useEffect(() => {
    if (!splashVisible || splashExiting) return;
    if (!splashMinDone || authState === 'checking' || splashError) return;
    setSplashExiting(true);
  }, [splashVisible, splashExiting, splashMinDone, authState, splashError]);

  useEffect(() => {
    if (!splashVisible || !splashExiting) return;
    const done = setTimeout(() => setSplashVisible(false), 280);
    return () => clearTimeout(done);
  }, [splashVisible, splashExiting]);

  // Re-fetch jobs when filter or search changes (skip duplicate fetch on initial bootstrap)
  useEffect(() => {
    if (authState !== 'authed') {
      filterInitRef.current = false;
      return;
    }
    if (!filterInitRef.current) {
      filterInitRef.current = true;
      return;
    }
    const t = setTimeout(() => {
      void loadJobs({ silent: false, reconcile: false });
    }, 350);
    return () => clearTimeout(t);
  }, [authState, statusFilter, searchQuery, loadJobs]);

  // Gentle 15-second polling while jobs are active (matches 12s runner heartbeat,
  // pauses when tab is hidden or verification is needed, and reconciles GitHub only ~1/min)
  useEffect(() => {
    if (authState !== 'authed' || stats.activeJobs === 0 || verifyNeeded) return;
    const t = setInterval(() => {
      if (document.hidden) return;
      pollTickRef.current += 1;
      const shouldReconcile = pollTickRef.current % 4 === 0;
      void loadJobs({ silent: true, reconcile: shouldReconcile });
    }, 15_000);
    const onVisibility = () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastVisFetchRef.current < 8_000) return;
      lastVisFetchRef.current = now;
      void loadJobs({ silent: true, reconcile: true });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [authState, stats.activeJobs, verifyNeeded, loadJobs]);

  // Auto-save GUI composer state to Cloudflare D1 (debounced 900ms to prevent slider bursts)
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
    }, 900);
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
      setPage('new');
      notify('Loaded job settings into New Job', 'info');
    },
    [composerState, handleComposerStateChange, notify],
  );

  const runnerCores = repoInfo && !repoInfo.isPrivate ? 4 : 2;
  const statsLoading = !bootstrapHydrated && !jobsHydrated;

  return (
    <>
      {authState === 'anon' ? (
        <LoginView
          appName={appName}
          onSuccess={() => {
            setBootstrapHydrated(false);
            setJobsHydrated(false);
            setAuthState('authed');
            void loadBootstrap();
          }}
        />
      ) : authState === 'authed' ? (
        <>
          <CylindricalBackdrop />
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
              aria-current={page === 'new' ? 'page' : undefined}
              onClick={() => setPage('new')}
            >
              <Zap size={14} />
              <span>New Job</span>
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

            {seedboxHealth?.ok ? (
              <span
                className="status-pill hide-md"
                title={`${seedboxHealth.label || 'Seedbox'} · ${fmtBytes(seedboxHealth.freeDiskBytes ?? 0, 1)} free · ${(seedboxHealth.transport || 'ftps').toUpperCase()}`}
              >
                <span className="dot ok" />
                seedbox · {Math.round((seedboxHealth.freeDiskBytes ?? 0) / (1024 ** 3))}G
              </span>
            ) : null}
          </div>
        </div>
      </header>

      <main className="main-wrap">
        {verifyNeeded ? (
          <div className="alert warn" style={{ marginBottom: 14, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div className="row" style={{ gap: 8 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0 }} />
              <span>
                <strong>Browser verification expired</strong> — live polling is paused. Reload once to complete Vercel&apos;s quick check and resume updates.
              </span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                onClick={() => window.location.reload()}
              >
                <RefreshCw size={11} /> Reload Page
              </button>
              <button
                type="button"
                className="btn btn-xs btn-ghost"
                onClick={() => setVerifyNeeded(false)}
              >
                Dismiss
              </button>
            </div>
          </div>
        ) : null}
        {page === 'new' ? (
          <ComposerView
            state={composerState}
            onStateChange={handleComposerStateChange}
            appSettings={appSettings}
            customPresets={customPresets}
            onCreatePreset={handleCreatePreset}
            onDeletePreset={handleDeletePreset}
            albums={albums}
            onRefreshAlbums={refreshAlbums}
            onAlbumCreated={handleAlbumCreated}
            bunkrHealth={bunkrHealth}
            seedboxHealth={seedboxHealth}
            onSeedboxHealthChange={setSeedboxHealth}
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
            initialLoading={!jobsHydrated}
            statsLoading={statsLoading}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            onRefresh={() => loadJobs({ silent: false, reconcile: 'force' })}
            onLoadIntoComposer={handleLoadIntoComposer}
            notify={notify}
          />
        ) : page === 'vault' ? (
          <VaultView albums={albums} albumsLoading={!bootstrapHydrated} onRefreshAlbums={refreshAlbums} notify={notify} />
        ) : (
          <SettingsView
            settings={appSettings}
            onSave={handleSaveSettings}
            customPresets={customPresets}
            albums={albums}
            bunkrHealth={bunkrHealth}
            repoInfo={repoInfo}
            seedboxHealth={seedboxHealth}
            onSeedboxHealthChange={setSeedboxHealth}
            onLogout={async () => {
              await api.logout();
              bootstrappedRef.current = false;
              setBootstrapHydrated(false);
              setJobsHydrated(false);
              setAuthState('anon');
            }}
            onLogoutAll={async (inc) => {
              await api.logoutAll(inc);
              if (inc) {
                bootstrappedRef.current = false;
                setBootstrapHydrated(false);
                setJobsHydrated(false);
                setAuthState('anon');
              } else {
                notify('Revoked all other device sessions', 'ok');
              }
            }}
            onRunsPurged={() => void loadJobs({ silent: true, reconcile: false })}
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
        </>
      ) : null}
      {splashVisible ? (
        <SquashLoader
          exiting={splashExiting}
          error={splashError}
          onRetry={() => {
            if (splashError?.includes('verification')) {
              window.location.reload();
            } else {
              void checkStartupAuth();
            }
          }}
        />
      ) : null}
    </>
  );
}
