import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  FolderOpen,
  Info,
  Loader2,
  RefreshCw,
  Settings,
  X,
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
  JobScopeFilter,
  OwnerWorkspaceSettings,
  PresetDefinition,
  SeedboxHealth,
  TelegramRecipientOption,
  ToastLevel,
  UserRole,
} from '@shared/types.ts';
import {
  api,
  ApiError,
  getClientBuildId,
  NEW_BUILD_EVENT,
  reportObservedBuildId,
  VERIFY_NEEDED_EVENT,
  VERIFY_OK_EVENT,
  type BunkrHealth,
  type RepoInfo,
} from './lib/api.ts';
import { fmtBytes } from './lib/format.ts';
import { LoginView } from './components/LoginView.tsx';
import { ComposerView } from './components/ComposerView.tsx';
import { JobsView } from './components/JobsView.tsx';
import { VaultView } from './components/VaultView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { SquashLoader } from './components/SquashLoader.tsx';
import { CylindricalBackdrop, type BackdropTone } from './components/CylindricalBackdrop.tsx';

type NavPage = 'new' | 'jobs' | 'vault' | 'settings';

const VALID_PAGES = new Set<NavPage>(['new', 'jobs', 'vault', 'settings']);
const TAB_STORAGE_KEY = 'squash_active_tab';
const RESTORE_FILTER_KEY = 'squash_restore_filter';
const RELOADED_BUILD_KEY = 'squash_auto_reloaded_build';
const MIN_SPLASH_MS = 3000;

function readInitialStatusFilter(): string {
  if (typeof window === 'undefined') return 'all';
  try {
    const raw = window.sessionStorage.getItem(RESTORE_FILTER_KEY);
    if (!raw) return 'all';
    window.sessionStorage.removeItem(RESTORE_FILTER_KEY);
    const parsed = JSON.parse(raw) as { filter?: string; at?: number };
    if (
      parsed &&
      typeof parsed.filter === 'string' &&
      ['all', 'active', 'completed', 'failed'].includes(parsed.filter) &&
      typeof parsed.at === 'number' &&
      Date.now() - parsed.at < 30_000
    ) {
      return parsed.filter;
    }
  } catch {
    /* ignore */
  }
  return 'all';
}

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
  type: ToastLevel;
  createdAt: number;
}

function sanitizeToastMessage(raw: string): string {
  const flat = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!flat) return 'Done';
  // Trim overly long quoted filenames (e.g. scene torrent names) so notifications stay clean and legible
  const compactQuotes = flat.replace(/"([^"]{54,})"/g, (_m, inner: string) => `"${inner.slice(0, 50).trimEnd()}…"`);
  return compactQuotes.length > 260 ? `${compactQuotes.slice(0, 256).trimEnd()}…` : compactQuotes;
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

const DEFAULT_OWNER_SETTINGS: OwnerWorkspaceSettings = {
  defaultPresetId: 'asmr-av1-essential',
  defaultAlbumId: '',
  defaultAlbumName: '',
  defaultDispatchVisibility: 'private',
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

  const [role, setRole] = useState<UserRole>('shared');
  const [composerEditTarget, setComposerEditTarget] = useState<'owner' | 'shared'>('owner');
  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [composerState, setComposerState] = useState<ComposerSavedState>(DEFAULT_COMPOSER_STATE);
  const [ownerSettings, setOwnerSettings] = useState<OwnerWorkspaceSettings>(DEFAULT_OWNER_SETTINGS);
  const [sharedComposerState, setSharedComposerState] = useState<ComposerSavedState>(DEFAULT_COMPOSER_STATE);
  const [syncStatus, setSyncStatus] = useState<'synced' | 'saving' | 'error'>('synced');
  const [customPresets, setCustomPresets] = useState<PresetDefinition[]>([]);
  const [albums, setAlbums] = useState<BunkrAlbum[]>([]);
  const [bunkrHealth, setBunkrHealth] = useState<BunkrHealth | null>(null);
  const [repoInfo, setRepoInfo] = useState<RepoInfo | null>(null);
  const [seedboxHealth, setSeedboxHealth] = useState<SeedboxHealth | null>(null);
  const [telegramRecipients, setTelegramRecipients] = useState<TelegramRecipientOption[]>([]);
  const [telegramConfigured, setTelegramConfigured] = useState(false);
  const [stats, setStats] = useState<DashboardStats>(EMPTY_STATS);
  const [bootstrapHydrated, setBootstrapHydrated] = useState(false);

  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [wakingSync, setWakingSync] = useState(false);
  const [jobsSyncError, setJobsSyncError] = useState<string | null>(null);
  const [lastJobsFetchedAt, setLastJobsFetchedAt] = useState<number | null>(null);
  const [justAddedIds, setJustAddedIds] = useState<Set<string>>(() => new Set());
  const [batchFlash, setBatchFlash] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [retryingSync, setRetryingSync] = useState(false);
  const [recheckingBunkr, setRecheckingBunkr] = useState(false);
  const [recheckingSeedbox, setRecheckingSeedbox] = useState(false);
  const [jobsHydrated, setJobsHydrated] = useState(false);
  const [statusFilter, setStatusFilter] = useState(readInitialStatusFilter);
  const [jobScopeFilter, setJobScopeFilter] = useState<JobScopeFilter>('all');
  const [scopeCounts, setScopeCounts] = useState<{ all: number; private: number; shared: number } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingUpdateBuild, setPendingUpdateBuild] = useState<string | null>(null);
  const [prefillUrl, setPrefillUrl] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [liveAnnounce, setLiveAnnounce] = useState('');
  const [verifyNeeded, setVerifyNeeded] = useState(false);

  const roleRef = useRef<UserRole>(role);
  roleRef.current = role;

  const bootstrappedRef = useRef(false);
  const startupRanRef = useRef(false);
  const filterInitRef = useRef(false);
  const jobsInFlightRef = useRef(false);
  const jobsReqSeqRef = useRef(0);
  const jobsAbortRef = useRef<AbortController | null>(null);
  const lastJobsFetchedAtRef = useRef(0);
  const consecutivePollErrorsRef = useRef(0);
  const jobsSyncErrorRef = useRef<string | null>(null);
  jobsSyncErrorRef.current = jobsSyncError;
  const syncStatusRef = useRef<'synced' | 'saving' | 'error'>(syncStatus);
  syncStatusRef.current = syncStatus;
  const retryingSyncRef = useRef(false);
  const lastErrorRetryAtRef = useRef(0);
  const errorRetryAttemptRef = useRef(0);
  const wakingDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const justAddedClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadingForUpdateRef = useRef(false);
  const pendingUpdateBuildRef = useRef<string | null>(null);
  pendingUpdateBuildRef.current = pendingUpdateBuild;
  const justAddedFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const batchFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextTabWakeRef = useRef(false);
  const hiddenAtRef = useRef<number | null>(null);
  const pollTickRef = useRef(0);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sharedSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevActiveIdsRef = useRef<Set<string>>(new Set());
  const toastSeq = useRef(1);
  const toastStackRef = useRef<HTMLDivElement | null>(null);
  const toastTimersRef = useRef<
    Map<number, { timer: ReturnType<typeof setTimeout> | null; remaining: number; startedAt: number; paused: boolean }>
  >(new Map());
  const lastToastRef = useRef<{ key: string; at: number } | null>(null);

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

  const dismissToast = useCallback((id: number, fromUser = false) => {
    const entry = toastTimersRef.current.get(id);
    if (entry?.timer) clearTimeout(entry.timer);
    toastTimersRef.current.delete(id);

    const activeEl = document.activeElement as HTMLElement | null;
    const stackEl = toastStackRef.current;
    const focusInside = Boolean(fromUser && activeEl && stackEl && stackEl.contains(activeEl));

    setToasts((prev) => {
      const idx = prev.findIndex((t) => t.id === id);
      const next = prev.filter((t) => t.id !== id);
      if (focusInside && next.length > 0) {
        const nextTarget = next[Math.min(idx, next.length - 1)];
        requestAnimationFrame(() => {
          stackEl?.querySelector<HTMLButtonElement>(`button[data-toast-close="${nextTarget.id}"]`)?.focus();
        });
      }
      return next;
    });
  }, []);

  const scheduleToastTimer = useCallback(
    (id: number, durationMs: number) => {
      const prev = toastTimersRef.current.get(id);
      if (prev?.timer) clearTimeout(prev.timer);
      const timer = setTimeout(() => dismissToast(id, false), durationMs);
      toastTimersRef.current.set(id, { timer, remaining: durationMs, startedAt: Date.now(), paused: false });
    },
    [dismissToast],
  );

  const pauseToastTimer = useCallback((id: number) => {
    const entry = toastTimersRef.current.get(id);
    if (!entry || entry.paused) return;
    if (entry.timer) clearTimeout(entry.timer);
    const elapsed = Date.now() - entry.startedAt;
    entry.remaining = Math.max(1200, entry.remaining - elapsed);
    entry.timer = null;
    entry.paused = true;
  }, []);

  const resumeToastTimer = useCallback(
    (id: number) => {
      const entry = toastTimersRef.current.get(id);
      if (!entry || !entry.paused) return;
      scheduleToastTimer(id, Math.max(1200, entry.remaining));
    },
    [scheduleToastTimer],
  );

  const notify = useCallback(
    (msg: string, type: ToastLevel = 'info') => {
      const clean = sanitizeToastMessage(msg);
      const now = Date.now();
      const dedupeKey = `${type}:${clean}`;
      if (lastToastRef.current && lastToastRef.current.key === dedupeKey && now - lastToastRef.current.at < 1500) {
        return;
      }
      lastToastRef.current = { key: dedupeKey, at: now };

      const id = toastSeq.current++;
      const durationMs = type === 'err' || type === 'warn' ? 7000 : 4200;
      setToasts((prev) => {
        const dropped = prev.slice(0, Math.max(0, prev.length - 3));
        for (const d of dropped) {
          const old = toastTimersRef.current.get(d.id);
          if (old?.timer) clearTimeout(old.timer);
          toastTimersRef.current.delete(d.id);
        }
        return [...prev.slice(-3), { id, msg: clean, type, createdAt: now }];
      });
      scheduleToastTimer(id, durationMs);

      // Accessible announcement: prefer native ariaNotify() when available, fall back to live region
      const doc = document as Document & { ariaNotify?: (text: string) => void };
      if (typeof doc.ariaNotify === 'function') {
        try {
          doc.ariaNotify(clean);
        } catch {
          setLiveAnnounce(clean);
        }
      } else {
        setLiveAnnounce('');
        requestAnimationFrame(() => setLiveAnnounce(clean));
      }
    },
    [scheduleToastTimer],
  );

  // Sync Top-Layer popover="manual" state for the notification stack
  useEffect(() => {
    const el = toastStackRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el) return;
    if (toasts.length > 0) {
      try {
        if (!el.matches(':popover-open')) el.showPopover?.();
      } catch {
        // Fallback when polyfill hasn't initialized yet
      }
    } else {
      try {
        if (el.matches(':popover-open')) el.hidePopover?.();
      } catch {
        // ignore
      }
    }
  }, [toasts.length]);

  useEffect(() => {
    const map = toastTimersRef.current;
    return () => {
      for (const entry of map.values()) {
        if (entry.timer) clearTimeout(entry.timer);
      }
      map.clear();
    };
  }, []);

  const loadJobs = useCallback(
    async (opts?: {
      silent?: boolean;
      reconcile?: boolean | 'force';
      fast?: boolean;
      wakeup?: boolean;
      supersede?: boolean;
    }): Promise<boolean> => {
      if (opts?.silent && !opts?.supersede && jobsInFlightRef.current) return false;
      if (opts?.supersede && jobsAbortRef.current) {
        jobsAbortRef.current.abort();
      }
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      jobsAbortRef.current = ctrl;
      const reqSeq = ++jobsReqSeqRef.current;
      jobsInFlightRef.current = true;

      if (!opts?.silent) setJobsLoading(true);
      if (opts?.wakeup) {
        if (wakingDelayTimerRef.current) clearTimeout(wakingDelayTimerRef.current);
        // Delay 350ms before showing dimming / syncing hint so fast snapshots never flicker
        wakingDelayTimerRef.current = setTimeout(() => {
          if (jobsReqSeqRef.current === reqSeq) setWakingSync(true);
        }, 350);
      }

      try {
        const fetchOnce = () =>
          api.listJobs({
            status: statusFilter,
            scope: roleRef.current === 'owner' ? jobScopeFilter : undefined,
            q: searchQuery,
            reconcile: opts?.fast ? false : (opts?.reconcile ?? true),
            fast: opts?.fast,
            signal: ctrl?.signal,
            timeoutMs: opts?.fast ? 12_000 : 18_000,
          });
        let res;
        try {
          res = await fetchOnce();
        } catch (firstErr) {
          const isAbort = firstErr instanceof DOMException && firstErr.name === 'AbortError' && ctrl?.signal.aborted;
          const isAuthOrChallenge =
            firstErr instanceof ApiError && (firstErr.isChallenge || firstErr.status === 401);
          const isRetryableTransient =
            !isAbort &&
            !isAuthOrChallenge &&
            (firstErr instanceof TypeError ||
              (firstErr instanceof ApiError &&
                (firstErr.status === 408 || firstErr.status === 502 || firstErr.status === 503 || firstErr.status === 504)));
          if (!isRetryableTransient || jobsReqSeqRef.current !== reqSeq) throw firstErr;
          // Single quick retry absorbs dropped idle HTTP/2 sockets after PC sleep / tab wake / proxy hiccups
          await new Promise((r) => setTimeout(r, 450));
          if (jobsReqSeqRef.current !== reqSeq || ctrl?.signal.aborted) return false;
          res = await fetchOnce();
        }
        if (jobsReqSeqRef.current !== reqSeq) return false;

        const nowMs = Date.now();
        lastJobsFetchedAtRef.current = nowMs;
        setLastJobsFetchedAt(nowMs);
        setIsOnline(true);
        consecutivePollErrorsRef.current = 0;
        errorRetryAttemptRef.current = 0;
        setJobsSyncError(null);
        setJobs(res.jobs);
        setStats(res.stats);
        if (res.scopeCounts) {
          setScopeCounts(res.scopeCounts);
        } else if (roleRef.current !== 'owner') {
          setScopeCounts(null);
        }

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
        return true;
      } catch (err) {
        if (jobsReqSeqRef.current !== reqSeq) return false;
        if (err instanceof DOMException && err.name === 'AbortError' && ctrl?.signal.aborted) {
          return false;
        }
        if (err instanceof ApiError && err.isChallenge) {
          setVerifyNeeded(true);
        } else if (err instanceof ApiError && err.status === 401) {
          setAuthState('anon');
        } else {
          const msg = err instanceof Error ? err.message : 'Unable to reach Squash API';
          consecutivePollErrorsRef.current += 1;
          // Show red connection-lost state immediately on wake-up/manual failure, or after 2 consecutive poll blips
          if (!opts?.silent || opts?.wakeup || consecutivePollErrorsRef.current >= 2) {
            setJobsSyncError(msg);
          }
          if (!opts?.silent) {
            notify(msg, 'err');
          }
        }
        return false;
      } finally {
        if (jobsReqSeqRef.current === reqSeq) {
          jobsInFlightRef.current = false;
          if (jobsAbortRef.current === ctrl) jobsAbortRef.current = null;
          if (wakingDelayTimerRef.current) {
            clearTimeout(wakingDelayTimerRef.current);
            wakingDelayTimerRef.current = null;
          }
          setWakingSync(false);
          setJobsHydrated(true);
          if (!opts?.silent) setJobsLoading(false);
        }
      }
    },
    [statusFilter, jobScopeFilter, searchQuery, appSettings.browserNotifications, notify],
  );

  const loadBootstrap = useCallback(async () => {
    const jobsPromise = loadJobs({ silent: true, reconcile: true });
    try {
      const b = await api.bootstrap();
      const nextRole: UserRole = b.role === 'owner' ? 'owner' : 'shared';
      roleRef.current = nextRole;
      setRole(nextRole);
      setAppName(b.appName || 'Squash');
      setAppSettings(b.appSettings);
      setComposerState(b.composerState);
      if (b.ownerSettings) setOwnerSettings(b.ownerSettings);
      if (b.sharedComposerState) setSharedComposerState(b.sharedComposerState);
      setCustomPresets(b.customPresets);
      setAlbums(b.albums);
      setStats(b.stats);
      setBunkrHealth(b.bunkrHealth);
      setRepoInfo(b.repoInfo);
      setSeedboxHealth(b.seedboxHealth ?? null);
      setTelegramRecipients(b.telegramRecipients ?? []);
      setTelegramConfigured(Boolean(b.telegramConfigured));
      bootstrappedRef.current = true;
      setSyncStatus('synced');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthState('anon');
      } else if (err instanceof ApiError && err.isChallenge) {
        setVerifyNeeded(true);
      } else {
        setSyncStatus('error');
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
        if (s.role === 'owner' || s.role === 'shared') {
          roleRef.current = s.role;
          setRole(s.role);
        }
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
      void loadJobs({ silent: false, reconcile: false, fast: true, supersede: true });
    }, 350);
    return () => clearTimeout(t);
  }, [authState, statusFilter, jobScopeFilter, searchQuery, loadJobs]);

  const hasActiveRelay = jobs.some(
    (j) =>
      j.config?.telegramRelay &&
      (j.config.telegramRelay.status === 'queued' || j.config.telegramRelay.status === 'running'),
  );
  const hasActiveBunkrTransfer = jobs.some(
    (j) =>
      j.config?.bunkrTransfer &&
      (j.config.bunkrTransfer.status === 'queued' || j.config.bunkrTransfer.status === 'running'),
  );
  const hasLiveWork = stats.activeJobs > 0 || hasActiveRelay || hasActiveBunkrTransfer;

  const handleRetrySync = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (retryingSyncRef.current) return;
      retryingSyncRef.current = true;
      setRetryingSync(true);
      const hadError = Boolean(jobsSyncErrorRef.current || syncStatusRef.current === 'error' || !isOnline);
      try {
        if (!bootstrappedRef.current) {
          await loadBootstrap();
          if (bootstrappedRef.current && hadError && !opts?.silent) {
            notify('Reconnected — synced', 'ok');
          }
          return;
        }
        if (syncStatusRef.current === 'error') {
          setSyncStatus('saving');
          try {
            await api.saveComposerState(composerState);
            setSyncStatus('synced');
          } catch {
            setSyncStatus('error');
          }
        }
        // Phase 1: fast D1 snapshot proves API reachability & clears "api err" in ~150ms without waiting on Bunkr/Seedbox/GitHub
        const fastOk = await loadJobs({
          silent: true,
          fast: true,
          supersede: true,
        });
        if (fastOk) {
          if (hadError && !opts?.silent) {
            notify('Reconnected — API synced', 'ok');
          }
          // Phase 2: quietly reconcile live GitHub/Seedbox state in background
          void loadJobs({ silent: true, reconcile: 'force' });
        } else if (!opts?.silent) {
          notify(jobsSyncErrorRef.current || 'Still unable to reach Squash API', 'err');
        }
      } finally {
        retryingSyncRef.current = false;
        setRetryingSync(false);
      }
    },
    [composerState, isOnline, loadBootstrap, loadJobs, notify],
  );

  // Two-phase wake-up sync: fast D1 snapshot first so progress bars update immediately,
  // followed quietly by GitHub/Seedbox reconciliation when active jobs or relays exist.
  // Only show visual "syncing..." dimming when data is genuinely stale (>=60s) or after offline reconnect.
  const triggerWakeupSync = useCallback(
    async (opts?: { force?: boolean; showIndicator?: boolean }) => {
      if (authState !== 'authed' || verifyNeeded) return;
      const staleMs = Date.now() - lastJobsFetchedAtRef.current;
      if (hasLiveWork) {
        if (!opts?.force && staleMs < 15_000) return;
        const shouldShowSync = Boolean(opts?.showIndicator || staleMs >= 60_000);
        const ok = await loadJobs({ silent: true, fast: true, wakeup: shouldShowSync, supersede: true });
        if (ok && !document.hidden) {
          void loadJobs({ silent: true, reconcile: true });
        }
      } else if (opts?.force || staleMs >= 30_000) {
        // Silent check (no dimming) so Telegram-started jobs appear automatically
        void loadJobs({ silent: true, fast: true });
      }
    },
    [authState, verifyNeeded, hasLiveWork, loadJobs],
  );

  // Gentle 15-second live polling while jobs or in-place Telegram relays are active
  useEffect(() => {
    if (authState !== 'authed' || !hasLiveWork || verifyNeeded || !isOnline) return;
    const t = setInterval(() => {
      if (document.hidden) return;
      pollTickRef.current += 1;
      const shouldReconcile = pollTickRef.current % 4 === 0;
      void loadJobs({ silent: true, reconcile: shouldReconcile });
    }, 15_000);
    return () => clearInterval(t);
  }, [authState, hasLiveWork, verifyNeeded, isOnline, loadJobs]);

  // Listen for newer deployed frontend build IDs reported via X-Squash-Build header or /version.json
  useEffect(() => {
    const onNewBuild = (ev: Event) => {
      const nextBuild = String((ev as CustomEvent<{ buildId?: string }>).detail?.buildId || '').trim();
      const localBuild = getClientBuildId();
      if (!nextBuild || !localBuild || nextBuild === localBuild) return;
      try {
        if (window.sessionStorage.getItem(RELOADED_BUILD_KEY) === nextBuild) return;
      } catch {
        /* ignore */
      }
      setPendingUpdateBuild((prev) => (prev === nextBuild ? prev : nextBuild));
    };
    window.addEventListener(NEW_BUILD_EVENT, onNewBuild);
    return () => window.removeEventListener(NEW_BUILD_EVENT, onNewBuild);
  }, []);

  const canSafeAutoReload = useCallback((): boolean => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (!navigator.onLine) return false;
    // Never interrupt work on New Job (Composer) or Settings
    if (page !== 'jobs' && page !== 'vault') return false;
    // Never close an open PreviewLightbox, Modal, or overflow menu popover
    if (document.querySelector('dialog[open]')) return false;
    try {
      if (document.querySelector('[popover]:popover-open')) return false;
    } catch {
      /* ignore */
    }
    // Never wipe active search text, focused input, or bulk selections
    if (searchQuery.trim().length > 0) return false;
    const activeTag = document.activeElement?.tagName || '';
    if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return false;
    if (document.querySelector('.job-select-chk:checked')) return false;
    return true;
  }, [page, searchQuery]);

  const performVersionReload = useCallback(
    async (targetBuild: string, opts?: { manual?: boolean }) => {
      if (reloadingForUpdateRef.current) return;
      if (!navigator.onLine) return;
      if (!opts?.manual && !canSafeAutoReload()) return;
      try {
        if (!opts?.manual && window.sessionStorage.getItem(RELOADED_BUILD_KEY) === targetBuild) return;
      } catch {
        /* ignore */
      }
      reloadingForUpdateRef.current = true;
      try {
        // Verify edge actually serves the new index.html before reloading (prevents any stale-cache loop)
        if (!opts?.manual) {
          const r = await fetch(`/?_v=${encodeURIComponent(targetBuild)}`, { cache: 'no-store' });
          if (!r.ok) {
            reloadingForUpdateRef.current = false;
            return;
          }
          const html = await r.text();
          if (!html.includes(`content="${targetBuild}"`)) {
            reloadingForUpdateRef.current = false;
            return;
          }
        }
        try {
          window.sessionStorage.setItem(RELOADED_BUILD_KEY, targetBuild);
          window.sessionStorage.setItem(
            RESTORE_FILTER_KEY,
            JSON.stringify({ filter: statusFilter, at: Date.now() }),
          );
        } catch {
          /* ignore */
        }
        window.location.reload();
      } catch {
        reloadingForUpdateRef.current = false;
      }
    },
    [canSafeAutoReload, statusFilter],
  );

  // Auto-apply pending update after 5s of user idle when safely viewing Jobs or Vault
  useEffect(() => {
    if (!pendingUpdateBuild) return;
    if (page !== 'jobs' && page !== 'vault') return;

    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const armIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!document.hidden && pendingUpdateBuildRef.current === pendingUpdateBuild) {
          void performVersionReload(pendingUpdateBuild);
        }
      }, 5000);
    };

    armIdleTimer();
    const bump = () => armIdleTimer();
    window.addEventListener('pointerdown', bump, { passive: true });
    window.addEventListener('keydown', bump, { passive: true });
    window.addEventListener('wheel', bump, { passive: true });
    window.addEventListener('touchstart', bump, { passive: true });
    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      window.removeEventListener('pointerdown', bump);
      window.removeEventListener('keydown', bump);
      window.removeEventListener('wheel', bump);
      window.removeEventListener('touchstart', bump);
    };
  }, [pendingUpdateBuild, page, performVersionReload]);

  // Always-on tab visibility, window focus & browser online/offline listeners while authenticated
  useEffect(() => {
    if (authState !== 'authed') return;
    const retryErrorOnReturn = () => {
      if (document.hidden || verifyNeeded) return;
      if (!jobsSyncErrorRef.current && syncStatusRef.current !== 'error') return;
      const now = Date.now();
      if (now - lastErrorRetryAtRef.current < 2000) return;
      lastErrorRetryAtRef.current = now;
      void handleRetrySync({ silent: true });
    };
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
        return;
      }
      const hiddenDur = hiddenAtRef.current ? Date.now() - hiddenAtRef.current : 0;
      hiddenAtRef.current = null;
      // If a newer deploy is already known and user is safely on Jobs/Vault, update immediately on tab return!
      if (pendingUpdateBuildRef.current && canSafeAutoReload()) {
        void performVersionReload(pendingUpdateBuildRef.current);
        return;
      }
      // Fallback version check when returning after >=30s away (covers idle tabs with 0 active polls)
      if (hiddenDur >= 30_000 && getClientBuildId()) {
        void fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: { build?: string } | null) => {
            if (d?.build) {
              reportObservedBuildId(d.build);
              if (d.build !== getClientBuildId() && canSafeAutoReload()) {
                void performVersionReload(d.build);
              }
            }
          })
          .catch(() => {});
      }
      // Always auto-retry an active API/sync error on return, regardless of current tab or away duration
      if (jobsSyncErrorRef.current || syncStatusRef.current === 'error') {
        retryErrorOnReturn();
        return;
      }
      if (page === 'jobs') {
        void triggerWakeupSync({
          force: hiddenDur >= 15_000 && hasLiveWork,
          showIndicator: hiddenDur >= 60_000,
        });
      }
    };
    const onFocus = () => {
      // Switching back from another window/monitor does not fire visibilitychange; auto-recover active errors immediately
      retryErrorOnReturn();
    };
    const onOnline = () => {
      setIsOnline(true);
      if (jobsSyncErrorRef.current || syncStatusRef.current === 'error') {
        lastErrorRetryAtRef.current = Date.now();
        void handleRetrySync({ silent: true });
      } else {
        void triggerWakeupSync({ force: true, showIndicator: true });
      }
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [authState, page, hasLiveWork, verifyNeeded, handleRetrySync, triggerWakeupSync, canSafeAutoReload, performVersionReload]);

  // Self-healing backoff auto-retry whenever API/sync is in error state (even when 0 jobs are active!)
  useEffect(() => {
    if (authState !== 'authed' || verifyNeeded || !isOnline) return;
    if (!jobsSyncError && syncStatus !== 'error') return;
    const delays = [8_000, 15_000, 30_000, 60_000];
    const delay = delays[Math.min(errorRetryAttemptRef.current, delays.length - 1)];
    const t = setTimeout(() => {
      if (document.hidden) return;
      errorRetryAttemptRef.current += 1;
      void handleRetrySync({ silent: true });
    }, delay);
    return () => clearTimeout(t);
  }, [authState, verifyNeeded, isOnline, jobsSyncError, syncStatus, retryingSync, handleRetrySync]);

  // Trigger wake-up sync when switching into Jobs tab with stale data (e.g., returned on New Job then clicked Jobs)
  useEffect(() => {
    if (authState !== 'authed' || page !== 'jobs' || !jobsHydrated) return;
    if (skipNextTabWakeRef.current) {
      skipNextTabWakeRef.current = false;
      return;
    }
    void triggerWakeupSync();
  }, [authState, page, jobsHydrated, triggerWakeupSync]);

  // Clear arrival highlight 2.1s AFTER the newly created job card(s) actually mount in the list
  useEffect(() => {
    if (justAddedIds.size === 0) return;
    const anyMounted = jobs.some((j) => justAddedIds.has(j.id));
    if (!anyMounted) return;
    if (justAddedFallbackTimerRef.current) {
      clearTimeout(justAddedFallbackTimerRef.current);
      justAddedFallbackTimerRef.current = null;
    }
    if (justAddedClearTimerRef.current) clearTimeout(justAddedClearTimerRef.current);
    justAddedClearTimerRef.current = setTimeout(() => {
      setJustAddedIds(new Set());
      justAddedClearTimerRef.current = null;
    }, 2100);
  }, [jobs, justAddedIds]);

  const markJustAddedIds = useCallback((ids: string[]) => {
    const clean = ids.filter(Boolean);
    if (!clean.length) return;
    if (justAddedClearTimerRef.current) {
      clearTimeout(justAddedClearTimerRef.current);
      justAddedClearTimerRef.current = null;
    }
    if (justAddedFallbackTimerRef.current) clearTimeout(justAddedFallbackTimerRef.current);
    if (batchFlashTimerRef.current) clearTimeout(batchFlashTimerRef.current);
    setJustAddedIds(new Set(clean));
    setBatchFlash(true);
    batchFlashTimerRef.current = setTimeout(() => {
      setBatchFlash(false);
      batchFlashTimerRef.current = null;
    }, 1250);
    // Safety cap if network fails before the new jobs load
    justAddedFallbackTimerRef.current = setTimeout(() => {
      setJustAddedIds(new Set());
      justAddedFallbackTimerRef.current = null;
    }, 12_000);
  }, []);

  const handleJobsDispatched = useCallback(
    (jobIds: string[]) => {
      markJustAddedIds(jobIds);
      skipNextTabWakeRef.current = true;
      setComposerEditTarget('owner');
      setPage('jobs');
      setStatusFilter('all');
      setJobScopeFilter('all');
      window.scrollTo({ top: 0, behavior: 'instant' });
      void loadJobs({ silent: false, fast: true, supersede: true });
    },
    [markJustAddedIds, loadJobs],
  );

  useEffect(() => {
    if (page !== 'new') setComposerEditTarget('owner');
  }, [page]);

  useEffect(() => {
    return () => {
      if (wakingDelayTimerRef.current) clearTimeout(wakingDelayTimerRef.current);
      if (justAddedClearTimerRef.current) clearTimeout(justAddedClearTimerRef.current);
      if (justAddedFallbackTimerRef.current) clearTimeout(justAddedFallbackTimerRef.current);
      if (batchFlashTimerRef.current) clearTimeout(batchFlashTimerRef.current);
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      if (sharedSaveTimerRef.current) clearTimeout(sharedSaveTimerRef.current);
      if (jobsAbortRef.current) jobsAbortRef.current.abort();
    };
  }, []);

  const handleRecheckSeedboxTopbar = useCallback(async () => {
    if (recheckingSeedbox) return;
    setRecheckingSeedbox(true);
    try {
      const res = await api.seedboxStatus();
      if (res.health) {
        setSeedboxHealth(res.health);
        notify(
          res.health.ok
            ? `${res.health.label || 'Seedbox'} is online`
            : `${res.health.label || 'Seedbox'} unreachable (${res.health.error || 'offline'})`,
          res.health.ok ? 'ok' : 'warn',
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Seedbox check failed', 'err');
    } finally {
      setRecheckingSeedbox(false);
    }
  }, [recheckingSeedbox, notify]);

  const handleRecheckBunkr = useCallback(async () => {
    if (recheckingBunkr) return;
    setRecheckingBunkr(true);
    try {
      const res = await api.bunkrHealth();
      if (res.health) {
        setBunkrHealth(res.health);
        notify(
          res.health.ok ? 'Bunkr is online' : `Bunkr unavailable (${res.health.error || 'offline'})`,
          res.health.ok ? 'ok' : 'warn',
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Bunkr check failed', 'err');
    } finally {
      setRecheckingBunkr(false);
    }
  }, [recheckingBunkr, notify]);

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

  // Auto-save Shared/Friend composer state when Owner switches to Friend's Composer on New Job
  const handleSharedComposerDraftChange = useCallback((next: ComposerSavedState) => {
    setSharedComposerState(next);
    if (!bootstrappedRef.current) return;
    setSyncStatus('saving');
    if (sharedSaveTimerRef.current) clearTimeout(sharedSaveTimerRef.current);
    sharedSaveTimerRef.current = setTimeout(async () => {
      try {
        await api.saveSharedComposerState(next);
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
      if (roleRef.current === 'owner' && composerEditTarget === 'shared') {
        handleSharedComposerDraftChange({ ...sharedComposerState, presetId: res.preset.id });
      } else {
        handleComposerStateChange({ ...composerState, presetId: res.preset.id });
      }
      notify(`Saved preset "${name}" to Cloudflare`, 'ok');
    },
    [composerEditTarget, composerState, sharedComposerState, handleComposerStateChange, handleSharedComposerDraftChange, notify],
  );

  const handleDeletePreset = useCallback(
    async (id: string) => {
      await api.deletePreset(id);
      setCustomPresets((prev) => prev.filter((p) => p.id !== id));
      if (composerState.presetId === id) {
        handleComposerStateChange({ ...composerState, presetId: 'custom' });
      }
      if (roleRef.current === 'owner' && sharedComposerState.presetId === id) {
        handleSharedComposerDraftChange({ ...sharedComposerState, presetId: 'custom' });
      }
      notify('Custom preset deleted', 'info');
    },
    [composerState, sharedComposerState, handleComposerStateChange, handleSharedComposerDraftChange, notify],
  );

  const handleSaveSettings = useCallback(async (next: AppSettings) => {
    const res = await api.saveSettings(next);
    setAppSettings(res.settings);
    setStats((s) => ({ ...s, monthMinuteBudget: res.settings.monthlyMinuteBudget }));
  }, []);

  const handleSaveOwnerSettings = useCallback(async (next: OwnerWorkspaceSettings) => {
    const res = await api.saveOwnerSettings(next);
    setOwnerSettings(res.ownerSettings);
  }, []);

  const handleSaveSharedComposerState = useCallback(async (next: Partial<ComposerSavedState>) => {
    const res = await api.saveSharedComposerState(next);
    setSharedComposerState(res.state);
  }, []);

  const handleLogoutShared = useCallback(async () => {
    await api.logoutAll(false, 'shared');
    notify('Signed out all Shared account devices', 'ok');
  }, [notify]);

  const handleLoadIntoComposer = useCallback(
    (job: JobRecord) => {
      const cleanCfg: EncoderConfig = { ...job.config };
      delete cleanCfg.telegramRecipients;
      delete cleanCfg.telegramSentRecipients;
      delete cleanCfg.telegramDeliveredMsgs;
      delete cleanCfg.telegramRelay;
      delete cleanCfg.bunkrTransfer;
      delete cleanCfg.deferredRetry;
      delete cleanCfg.directRelay;
      delete cleanCfg.bunkrFileId;
      delete cleanCfg.skipEncodeRequested;
      delete cleanCfg.skipEncodeDelivery;
      delete cleanCfg.skipEncodeRecipients;
      delete cleanCfg.tgMeta;
      delete cleanCfg.sourceUrls;
      delete cleanCfg.sourceFileNames;
      delete cleanCfg.archivePassword;
      const tweakSource =
        Array.isArray(job.config?.sourceUrls) && job.config.sourceUrls.length > 1
          ? job.config.sourceUrls.join('\n')
          : job.source_url;
      setPrefillUrl(tweakSource);
      setComposerEditTarget('owner');
      handleComposerStateChange({
        ...composerState,
        presetId: job.preset_id,
        config: cleanCfg,
        settingsExpanded: true,
      });
      setPage('new');
      notify('Loaded job settings into New Job', 'info');
    },
    [composerState, handleComposerStateChange, notify],
  );

  const refreshTelegramRecipients = useCallback(async () => {
    try {
      const res = await api.telegramUsers();
      if (res.ok) {
        setTelegramRecipients(res.recipients || []);
        setTelegramConfigured(Boolean(res.configured));
      }
    } catch {
      /* ignore transient refresh failure */
    }
  }, []);

  const handleTelegramRecipientsChange = useCallback(
    (next: TelegramRecipientOption[], configured?: boolean) => {
      setTelegramRecipients(next);
      if (typeof configured === 'boolean') setTelegramConfigured(configured);
    },
    [],
  );

  const runnerCores = repoInfo && !repoInfo.isPrivate ? 4 : 2;
  const hasActiveSeedboxJob = jobs.some(
    (j) =>
      j.status !== 'completed' &&
      j.status !== 'failed' &&
      j.status !== 'cancelled' &&
      j.config?.torrentEngine === 'seedbox',
  );
  const apiDisconnected = !isOnline || Boolean(jobsSyncError) || syncStatus === 'error';
  const bunkrCritical = Boolean(bunkrHealth && !bunkrHealth.ok && !composerState.config.fallbackToRelease);
  const bunkrDegraded = Boolean(bunkrHealth && !bunkrHealth.ok && composerState.config.fallbackToRelease);
  const seedboxDegraded = Boolean(
    seedboxHealth?.configured && !seedboxHealth.ok && appSettings.seedboxEnabled !== false && hasActiveSeedboxJob,
  );

  const backdropTone: BackdropTone =
    apiDisconnected || bunkrCritical
      ? 'rose'
      : verifyNeeded || bunkrDegraded || seedboxDegraded
        ? 'amber'
        : 'emerald';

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
          <CylindricalBackdrop tone={backdropTone} />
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
            {role === 'owner' ? (
              <span className="badge purple" title="Owner session — private history & personal workspace enabled">
                owner
              </span>
            ) : null}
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
              onClick={() => setPage('jobs')}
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
            {pendingUpdateBuild ? (
              <button
                type="button"
                className="status-pill status-pill-btn status-pill-update"
                onClick={() => void performVersionReload(pendingUpdateBuild, { manual: true })}
                title="A newer version of Squash is live — click to reload now"
              >
                <RefreshCw size={10} /> update
              </button>
            ) : null}
            <button
              type="button"
              className={`status-pill status-pill-btn hide-sm${!retryingSync && (!isOnline || jobsSyncError || syncStatus === 'error') ? ' status-pill-err' : ''}`}
              disabled={retryingSync}
              onClick={() => void handleRetrySync()}
              title={
                retryingSync
                  ? 'Retrying connection to Squash API…'
                  : !isOnline
                    ? 'Browser is offline — click to retry connection'
                    : jobsSyncError
                      ? `API sync error: ${jobsSyncError} — click to retry`
                      : syncStatus === 'error'
                        ? 'Settings failed to save — click to retry'
                        : 'All GUI settings & presets auto-save to Cloudflare D1 (click to force sync)'
              }
            >
              {retryingSync ? (
                <>
                  <Loader2 size={11} className="spin" style={{ color: 'var(--cyan)' }} />
                  {!isOnline || jobsSyncError || syncStatus === 'error' ? 'retrying' : 'syncing'}
                </>
              ) : !isOnline ? (
                <>
                  <span className="dot err" /> offline
                </>
              ) : jobsSyncError ? (
                <>
                  <span className="dot err" /> api err
                </>
              ) : syncStatus === 'saving' ? (
                <>
                  <Loader2 size={11} className="spin" /> saving
                </>
              ) : syncStatus === 'error' ? (
                <>
                  <span className="dot err" /> sync err
                </>
              ) : wakingSync ? (
                <>
                  <Loader2 size={11} className="spin" style={{ color: 'var(--cyan)' }} /> syncing
                </>
              ) : (
                <>
                  <Cloud size={11} style={{ color: 'var(--accent)' }} />
                  <Check size={10} style={{ color: 'var(--accent)', marginLeft: -4 }} />
                  synced
                </>
              )}
            </button>

            <button
              type="button"
              className="status-pill status-pill-btn hide-md"
              disabled={recheckingBunkr}
              onClick={() => void handleRecheckBunkr()}
              title={
                bunkrHealth?.nodeUrl
                  ? `Bunkr node: ${bunkrHealth.nodeUrl} (click to re-check)`
                  : `${bunkrHealth?.error || 'Checking Bunkr'} (click to re-check)`
              }
            >
              {recheckingBunkr ? (
                <Loader2 size={10} className="spin" />
              ) : (
                <span className={`dot ${bunkrHealth?.ok ? 'ok' : bunkrHealth ? 'err' : 'warn'}`} />
              )}
              bunkr
            </button>

            {seedboxHealth?.ok || seedboxDegraded ? (
              <button
                type="button"
                className="status-pill status-pill-btn hide-md"
                disabled={recheckingSeedbox}
                onClick={() => void handleRecheckSeedboxTopbar()}
                title={
                  seedboxHealth?.ok
                    ? `${seedboxHealth.label || 'Seedbox'} · ${fmtBytes(seedboxHealth.freeDiskBytes ?? 0, 1)} free · ${(seedboxHealth.transport || 'ftps').toUpperCase()} (click to re-check)`
                    : `${seedboxHealth?.label || 'Seedbox'} offline: ${seedboxHealth?.error || 'unreachable'} (click to re-check)`
                }
              >
                {recheckingSeedbox ? (
                  <Loader2 size={10} className="spin" />
                ) : (
                  <span className={`dot ${seedboxHealth?.ok ? 'ok' : 'warn'}`} />
                )}
                {seedboxHealth?.ok
                  ? `seedbox · ${Math.round((seedboxHealth.freeDiskBytes ?? 0) / (1024 ** 3))}G`
                  : 'seedbox · offline'}
              </button>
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
        {page === 'new' ? (() => {
          const isEditingShared = role === 'owner' && composerEditTarget === 'shared';
          return (
          <ComposerView
            role={role}
            composerTarget={isEditingShared ? 'shared' : 'owner'}
            onComposerTargetChange={role === 'owner' ? setComposerEditTarget : undefined}
            ownerSettings={ownerSettings}
            state={isEditingShared ? sharedComposerState : composerState}
            onStateChange={isEditingShared ? handleSharedComposerDraftChange : handleComposerStateChange}
            appSettings={appSettings}
            customPresets={customPresets}
            onCreatePreset={handleCreatePreset}
            onDeletePreset={handleDeletePreset}
            albums={isEditingShared ? albums.filter((a) => !a.isPrivate) : albums}
            onRefreshAlbums={refreshAlbums}
            onAlbumCreated={handleAlbumCreated}
            bunkrHealth={bunkrHealth}
            seedboxHealth={seedboxHealth}
            onSeedboxHealthChange={setSeedboxHealth}
            telegramRecipients={telegramRecipients}
            telegramConfigured={telegramConfigured}
            onRefreshTelegramRecipients={refreshTelegramRecipients}
            onOpenSettings={() => setPage('settings')}
            runnerCores={runnerCores}
            isPrivateRepo={repoInfo?.isPrivate !== false}
            privateFallbackAvailable={repoInfo?.privateFallbackAvailable ?? (repoInfo?.isPrivate !== false)}
            prefillUrl={prefillUrl}
            onPrefillConsumed={() => setPrefillUrl(null)}
            onDispatched={handleJobsDispatched}
            notify={notify}
          />
          );
        })() : page === 'jobs' ? (
          <JobsView
            role={role}
            scopeFilter={jobScopeFilter}
            onScopeFilterChange={setJobScopeFilter}
            scopeCounts={scopeCounts}
            jobs={jobs}
            stats={stats}
            isPrivateRepo={repoInfo?.isPrivate !== false}
            albums={albums}
            onRefreshAlbums={refreshAlbums}
            onAlbumCreated={handleAlbumCreated}
            telegramRecipients={telegramRecipients}
            onRefreshTelegramRecipients={refreshTelegramRecipients}
            onOpenSettings={() => setPage('settings')}
            loading={jobsLoading}
            wakingSync={wakingSync}
            syncError={!isOnline ? 'Browser is offline' : jobsSyncError}
            lastSyncedAt={lastJobsFetchedAt}
            justAddedIds={justAddedIds}
            batchFlash={batchFlash}
            onMarkAddedIds={markJustAddedIds}
            initialLoading={!jobsHydrated}
            statsLoading={statsLoading}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            onRefresh={() => loadJobs({ silent: false, reconcile: 'force', supersede: true }).then(() => {})}
            onLoadIntoComposer={handleLoadIntoComposer}
            notify={notify}
          />
        ) : page === 'vault' ? (
          <VaultView
            role={role}
            albums={albums}
            onAlbumsChange={setAlbums}
            albumsLoading={!bootstrapHydrated}
            onRefreshAlbums={refreshAlbums}
            telegramRecipients={telegramRecipients}
            onRefreshTelegramRecipients={refreshTelegramRecipients}
            onOpenSettings={() => setPage('settings')}
            onSentToTelegram={handleJobsDispatched}
            notify={notify}
          />
        ) : (
          <SettingsView
            role={role}
            settings={appSettings}
            onSave={handleSaveSettings}
            ownerSettings={ownerSettings}
            onSaveOwnerSettings={handleSaveOwnerSettings}
            sharedComposerState={sharedComposerState}
            onSaveSharedComposerState={handleSaveSharedComposerState}
            onLogoutShared={handleLogoutShared}
            customPresets={customPresets}
            albums={albums}
            bunkrHealth={bunkrHealth}
            repoInfo={repoInfo}
            seedboxHealth={seedboxHealth}
            onSeedboxHealthChange={setSeedboxHealth}
            onTelegramRecipientsChange={handleTelegramRecipientsChange}
            onLogout={async () => {
              await api.logout();
              bootstrappedRef.current = false;
              roleRef.current = 'shared';
              setRole('shared');
              setComposerEditTarget('owner');
              setOwnerSettings(DEFAULT_OWNER_SETTINGS);
              setSharedComposerState(DEFAULT_COMPOSER_STATE);
              setJobScopeFilter('all');
              setScopeCounts(null);
              setBootstrapHydrated(false);
              setJobsHydrated(false);
              setAuthState('anon');
            }}
            onLogoutAll={async (inc) => {
              await api.logoutAll(inc);
              if (inc) {
                bootstrappedRef.current = false;
                roleRef.current = 'shared';
                setRole('shared');
                setOwnerSettings(DEFAULT_OWNER_SETTINGS);
                setSharedComposerState(DEFAULT_COMPOSER_STATE);
                setJobScopeFilter('all');
                setScopeCounts(null);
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

      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnounce}
      </div>

      <div
        ref={toastStackRef}
        {...({ popover: 'manual' } as Record<string, string>)}
        role="region"
        aria-label="Notifications"
        className={`toast-stack${toasts.length > 0 ? ' has-toasts' : ''}`}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast ${t.type}`}
            onMouseEnter={() => pauseToastTimer(t.id)}
            onMouseLeave={() => resumeToastTimer(t.id)}
            onFocus={() => pauseToastTimer(t.id)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                resumeToastTimer(t.id);
              }
            }}
          >
            <span className={`toast-ico ${t.type}`} aria-hidden="true">
              {t.type === 'ok' ? (
                <CheckCircle2 size={15} />
              ) : t.type === 'err' ? (
                <AlertCircle size={15} />
              ) : t.type === 'warn' ? (
                <AlertTriangle size={15} />
              ) : (
                <Info size={15} />
              )}
            </span>
            <span className="toast-msg" title={t.msg}>{t.msg}</span>
            <button
              type="button"
              className="toast-close"
              data-toast-close={t.id}
              aria-label="Dismiss notification"
              onClick={() => dismissToast(t.id, true)}
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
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
