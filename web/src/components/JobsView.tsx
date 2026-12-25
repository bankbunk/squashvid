import { useMemo, useState, type CSSProperties } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FolderOpen,
  FolderInput,
  CheckSquare,
  HardDrive,
  Loader2,
  Lock,
  PackageX,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
  Users,
  AlertTriangle,
  Sparkles,
  Clock,
  Expand,
  FastForward,
  X,
  Zap,
} from 'lucide-react';
import type {
  BunkrAlbum,
  DashboardStats,
  DeliveryMode,
  JobRecord,
  JobScopeFilter,
  JobStatus,
  TelegramRecipientOption,
  UserRole,
} from '@shared/types.ts';
import { api } from '../lib/api.ts';
import { copyToClipboard, fmtBytes, fmtClock, fmtDuration, fmtRelativeTime, fmtSourceDisplay, formatBunkrAlbumUrl, sourceLabel } from '../lib/format.ts';
import { Modal } from './Modal.tsx';
import {
  formatTelegramRecipientName,
  saveLastTelegramRecipients,
  TelegramRecipientChecklist,
  TelegramRecipientModal,
} from './TelegramRecipientModal.tsx';
import { PreviewLightbox } from './PreviewLightbox.tsx';
import { JobCardMenu, type CardMenuItem } from './JobCardMenu.tsx';
import { TruncatedTitle } from './TruncatedTitle.tsx';

type StageKey = 'seedbox' | 'queue' | 'check' | 'fetch' | 'probe' | 'encode' | 'upload';

interface StageDef {
  key: StageKey;
  label: string;
}

function getJobPipeline(job: JobRecord): {
  stages: StageDef[];
  activeIdx: number;
  activeKey: StageKey;
  partialEncode: boolean;
} {
  const isSeedboxJob =
    job.config?.torrentEngine === 'seedbox' &&
    (job.source_type === 'torrent' || job.source_type === 'magnet');
  const inEncodePhase =
    job.status === 'probing' || job.status === 'encoding' || job.status === 'splitting';
  const isNoEncode =
    !inEncodePhase &&
    Boolean(
      job.config?.torrentNoCompress ||
        job.config?.directRelay ||
        job.config?.skipEncodeRequested ||
        job.preset_id === 'direct-send',
    );

  const stages: StageDef[] = [];
  if (isSeedboxJob) stages.push({ key: 'seedbox', label: 'Seedbox' });
  stages.push({ key: 'queue', label: 'Queue' });
  stages.push({ key: 'check', label: 'Check' });
  stages.push({ key: 'fetch', label: 'Fetch' });
  if (!isNoEncode) {
    stages.push({ key: 'probe', label: 'Probe' });
    stages.push({ key: 'encode', label: 'Encode' });
  }
  stages.push({ key: 'upload', label: 'Upload' });

  if (job.status === 'completed') {
    return { stages, activeIdx: stages.length, activeKey: 'upload', partialEncode: false };
  }

  const lbl = job.stage_label || '';
  const isPreRunnerSeedboxDl =
    isSeedboxJob &&
    job.status === 'downloading' &&
    (!job.gh_run_id || Boolean(job.config?.seedboxDeferred)) &&
    !/Pulling from/i.test(lbl);

  let activeKey: StageKey = 'queue';
  if (isPreRunnerSeedboxDl) activeKey = 'seedbox';
  else if (job.status === 'queued') activeKey = 'queue';
  else if (job.status === 'preflight' || job.status === 'cleanup') activeKey = 'check';
  else if (job.status === 'downloading') activeKey = 'fetch';
  else if (job.status === 'probing') activeKey = 'probe';
  else if (job.status === 'encoding' || job.status === 'splitting') activeKey = 'encode';
  else if (job.status === 'uploading') activeKey = 'upload';

  const activeIdx = Math.max(0, stages.findIndex((s) => s.key === activeKey));
  const fileCount = Math.max(1, job.total_files_count || 1);
  const curFile = Math.max(1, job.current_file_index || 1);
  const partialEncode = activeKey === 'upload' && !isNoEncode && fileCount > 1 && curFile < fileCount;
  return { stages, activeIdx, activeKey, partialEncode };
}

function resolveStageProgress(
  job: JobRecord,
  activeKey: StageKey,
  fileCount: number,
): { pct: number | null; pctLabel: string | null; cleanLabel: string } {
  let raw = (job.stage_label || '').trim();
  if (fileCount <= 1) {
    raw = raw.replace(/\s+1\/1\b/g, '');
  }

  // Indeterminate / waiting / fast stages never display a fake composite percentage
  if (activeKey === 'queue' || activeKey === 'check' || activeKey === 'probe' || job.status === 'splitting') {
    return { pct: null, pctLabel: null, cleanLabel: raw };
  }

  let pct: number | null = null;
  let hasDecimal = false;
  let clean = raw;

  const mParen = raw.match(/\s*\((\d+(?:\.\d+)?)%\)/);
  if (mParen) {
    pct = Math.max(0, Math.min(100, Number(mParen[1])));
    hasDecimal = mParen[1].includes('.');
    clean = raw.replace(mParen[0], '').replace(/\s{2,}/g, ' ').trim();
  } else {
    const mInline = raw.match(/\b(Downloading|Stalled at|at)\s+(\d+(?:\.\d+)?)%/i);
    if (mInline) {
      pct = Math.max(0, Math.min(100, Number(mInline[2])));
      hasDecimal = mInline[2].includes('.');
      const kwLow = mInline[1].toLowerCase();
      const repl = kwLow === 'stalled at' ? 'Stalled' : kwLow === 'at' ? '' : mInline[1];
      clean = raw.replace(mInline[0], repl).replace(/\s{2,}/g, ' ').trim();
    } else if (activeKey === 'upload') {
      const mChunk = raw.match(/chunk\s+(\d+)\/(\d+)/i);
      if (mChunk) {
        const curC = Number(mChunk[1]);
        const totC = Math.max(1, Number(mChunk[2]));
        pct = Math.max(0, Math.min(99, Math.round(((curC - 0.5) / totC) * 100)));
      }
    }
  }

  clean = clean.replace(/\s*[·\-–]\s*$/, '').trim();
  const pctLabel = pct !== null ? `${hasDecimal ? pct.toFixed(1) : Math.round(pct)}%` : null;
  return { pct, pctLabel, cleanLabel: clean };
}

function isActiveStatus(s: JobStatus): boolean {
  return s !== 'completed' && s !== 'failed' && s !== 'cancelled';
}

function canInstantCopyJobFiles(job: JobRecord, fileId?: string): boolean {
  const stored = job.config?.telegramDeliveredMsgs;
  if (!Array.isArray(stored) || stored.length === 0) return false;
  const targets = fileId ? job.files.filter((f) => f.id === fileId) : job.files;
  if (targets.length === 0) return false;
  return targets.every((tf) => {
    const idx = job.files.findIndex((f) => f.id === tf.id);
    return stored.some(
      (m) =>
        m.fileIndex === idx ||
        (Boolean(tf.url) && m.fileUrl === tf.url) ||
        m.fileName === tf.file_name,
    );
  });
}

type SendTgTarget =
  | {
      kind: 'job';
      job: JobRecord;
      fileId?: string;
      fileName?: string;
      isActiveJob: boolean;
      isEditingActiveTg: boolean;
      canInstantCopy: boolean;
    }
  | { kind: 'bulk'; jobIds: string[] };

const SUPPORTS_SIBLING_INDEX =
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('animation-delay: calc(sibling-index() * 0.1s)');

const MAX_STAGGER_NEW_CARDS = 8;

interface JobsViewProps {
  role?: UserRole;
  scopeFilter?: JobScopeFilter;
  onScopeFilterChange?: (s: JobScopeFilter) => void;
  scopeCounts?: { all: number; private: number; shared: number } | null;
  jobs: JobRecord[];
  stats: DashboardStats;
  isPrivateRepo: boolean;
  albums: BunkrAlbum[];
  onRefreshAlbums: () => Promise<void>;
  onAlbumCreated?: (album: BunkrAlbum) => void;
  telegramRecipients?: TelegramRecipientOption[];
  onRefreshTelegramRecipients?: () => Promise<void>;
  onOpenSettings?: () => void;
  loading: boolean;
  wakingSync?: boolean;
  syncError?: string | null;
  lastSyncedAt?: number | null;
  justAddedIds?: Set<string>;
  batchFlash?: boolean;
  onMarkAddedIds?: (ids: string[]) => void;
  initialLoading?: boolean;
  statsLoading?: boolean;
  statusFilter: string;
  onStatusFilterChange: (s: string) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onRefresh: () => Promise<void>;
  onLoadIntoComposer: (job: JobRecord) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'warn' | 'info') => void;
}

export function JobsView({
  role = 'shared',
  scopeFilter = 'all',
  onScopeFilterChange,
  scopeCounts = null,
  jobs,
  stats,
  isPrivateRepo,
  albums,
  onRefreshAlbums,
  onAlbumCreated,
  telegramRecipients = [],
  onRefreshTelegramRecipients,
  onOpenSettings,
  loading,
  wakingSync = false,
  syncError = null,
  lastSyncedAt = null,
  justAddedIds,
  batchFlash = false,
  onMarkAddedIds,
  initialLoading = false,
  statsLoading = false,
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [albumTargetIds, setAlbumTargetIds] = useState<string[] | null>(null);
  const [albumMode, setAlbumMode] = useState<'none' | 'existing' | 'create_new'>('existing');
  const [albumId, setAlbumId] = useState('');
  const [newAlbumName, setNewAlbumName] = useState('');
  const [newAlbumPublic, setNewAlbumPublic] = useState(false);
  const [savingAlbum, setSavingAlbum] = useState(false);
  const [refreshingAlbums, setRefreshingAlbums] = useState(false);
  const [retryingFailed, setRetryingFailed] = useState(false);
  const [clearingFailed, setClearingFailed] = useState(false);
  const [previewState, setPreviewState] = useState<{ job: JobRecord; fileIndex?: number } | null>(null);
  const [expandedQueues, setExpandedQueues] = useState<Record<string, boolean>>({});
  const [loadedPreviews, setLoadedPreviews] = useState<Set<string>>(() => new Set());
  const [failedPreviews, setFailedPreviews] = useState<Set<string>>(() => new Set());
  const [expandedFileJobIds, setExpandedFileJobIds] = useState<Set<string>>(() => new Set());
  const [skipEncodeTarget, setSkipEncodeTarget] = useState<JobRecord | null>(null);
  const [skipEncodeDelivery, setSkipEncodeDelivery] = useState<DeliveryMode>('bunkr');
  const [skipEncodeRecipients, setSkipEncodeRecipients] = useState<string[]>([]);
  const [submittingSkipEncode, setSubmittingSkipEncode] = useState(false);
  const [retryRecipientJob, setRetryRecipientJob] = useState<JobRecord | null>(null);
  const [sendTgTarget, setSendTgTarget] = useState<SendTgTarget | null>(null);
  const [sendingTg, setSendingTg] = useState(false);
  const [renameTarget, setRenameTarget] = useState<JobRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [refreshingTgRecs, setRefreshingTgRecs] = useState(false);

  const recipientNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of telegramRecipients) m.set(r.id, formatTelegramRecipientName(r));
    return m;
  }, [telegramRecipients]);

  const visibleActiveJobs = useMemo(() => jobs.filter((j) => isActiveStatus(j.status)), [jobs]);
  const retryableFailedJobs = useMemo(() => {
    const activeOrDoneUrls = new Set(
      jobs.filter((j) => j.status !== 'failed' && j.status !== 'cancelled').map((j) => j.source_url),
    );
    const seen = new Set<string>();
    const out: JobRecord[] = [];
    for (const j of jobs) {
      if (j.status !== 'failed') continue;
      if (j.source_url && (activeOrDoneUrls.has(j.source_url) || seen.has(j.source_url))) continue;
      if (j.source_url) seen.add(j.source_url);
      out.push(j);
    }
    return out;
  }, [jobs]);
  const selectedActiveIds = useMemo(() => {
    const activeSet = new Set(visibleActiveJobs.map((j) => j.id));
    return Array.from(selectedIds).filter((id) => activeSet.has(id));
  }, [selectedIds, visibleActiveJobs]);

  function toggleSelectJob(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAllActive() {
    if (selectedActiveIds.length === visibleActiveJobs.length && visibleActiveJobs.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visibleActiveJobs.map((j) => j.id)));
    }
  }

  function openAlbumPicker(ids: string[], seedJob?: JobRecord) {
    setAlbumTargetIds(ids);
    if (seedJob) {
      if (seedJob.album_id) {
        setAlbumMode('existing');
        setAlbumId(String(seedJob.album_id));
      } else {
        setAlbumMode('none');
        setAlbumId(albums[0] ? String(albums[0].id) : '');
      }
    } else {
      setAlbumMode(albums.length > 0 ? 'existing' : 'create_new');
      setAlbumId(albums[0] ? String(albums[0].id) : '');
    }
    setNewAlbumName('');
    setNewAlbumPublic(false);
  }

  async function applyAlbumChange() {
    if (!albumTargetIds?.length) return;
    if (albumMode === 'existing' && !albumId) {
      notify('Choose an existing Bunkr album.', 'err');
      return;
    }
    if (albumMode === 'create_new' && !newAlbumName.trim()) {
      notify('Enter a name for the new Bunkr album.', 'err');
      return;
    }
    setSavingAlbum(true);
    try {
      const chosen = albums.find((a) => String(a.id) === String(albumId));
      const res = await api.updateJobsAlbum({
        jobIds: albumTargetIds,
        albumMode,
        albumId: albumMode === 'existing' ? albumId : undefined,
        albumName: albumMode === 'existing' ? chosen?.name : undefined,
        albumUrl: albumMode === 'existing' ? chosen?.url : undefined,
        newAlbumName: albumMode === 'create_new' ? newAlbumName.trim() : undefined,
        newAlbumPublic: albumMode === 'create_new' ? newAlbumPublic : undefined,
      });
      if (res.createdAlbum) {
        onAlbumCreated?.(res.createdAlbum);
        void onRefreshAlbums();
      }
      const destLabel = res.album?.name ? `"${res.album.name}"` : 'No Album';
      const n = res.updatedIds.length;
      if (n === 0) {
        notify('Selected job(s) already finished; no destination updated.', 'info');
      } else {
        const extra = res.uploadingIds.length
          ? ` (${res.uploadingIds.length} already uploading — applies to remaining files/parts)`
          : '';
        notify(`Updated Bunkr album for ${n} active job${n === 1 ? '' : 's'} → ${destLabel}${extra}`, 'ok');
      }
      if (albumTargetIds.length > 1) setSelectedIds(new Set());
      setAlbumTargetIds(null);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to update album destination', 'err');
    } finally {
      setSavingAlbum(false);
    }
  }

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
      const res = await api.cancelJob(id);
      const msg = res.cooperativeOnly
        ? 'Cancel requested — runner will stop on next check without stopping sibling jobs'
        : res.ghCancelled && res.seedboxCleaned
          ? 'Cancelled job, stopped GitHub runner, and removed Seedbox download'
          : res.ghCancelled
            ? 'Cancelled job and stopped GitHub runner'
            : res.seedboxCleaned
              ? 'Cancelled job and removed Seedbox download'
              : 'Job cancelled';
      notify(msg, 'info');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cancel failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  function openSkipEncodeModal(job: JobRecord) {
    const curDelivery: DeliveryMode =
      job.destination === 'telegram' || job.destination === 'both'
        ? job.destination
        : job.config?.delivery === 'telegram' || job.config?.delivery === 'both'
          ? job.config.delivery
          : 'bunkr';
    const knownIds = new Set(telegramRecipients.map((r) => r.id));
    const existingRecs =
      Array.isArray(job.config?.telegramRecipients) && job.config.telegramRecipients.length > 0
        ? job.config.telegramRecipients.filter((id) => knownIds.size === 0 || knownIds.has(id))
        : job.config?.tgMeta?.chatId
          ? [String(job.config.tgMeta.chatId)].filter((id) => knownIds.size === 0 || knownIds.has(id))
          : [];
    setSkipEncodeDelivery(curDelivery);
    setSkipEncodeRecipients(existingRecs);
    setSkipEncodeTarget(job);
  }

  async function confirmSkipEncode() {
    if (!skipEncodeTarget) return;
    const needsTg = skipEncodeDelivery === 'telegram' || skipEncodeDelivery === 'both';
    if (needsTg && skipEncodeRecipients.length === 0) {
      notify('Select at least one Telegram recipient.', 'err');
      return;
    }
    setSubmittingSkipEncode(true);
    try {
      if (needsTg) saveLastTelegramRecipients(skipEncodeRecipients);
      const res = await api.skipEncodeJob(
        skipEncodeTarget.id,
        skipEncodeDelivery,
        needsTg ? skipEncodeRecipients : undefined,
      );
      const destTxt =
        res.delivery === 'telegram'
          ? `Telegram (${skipEncodeRecipients.length})`
          : res.delivery === 'both'
            ? `Bunkr + Telegram (${skipEncodeRecipients.length})`
            : 'Bunkr';
      notify(
        res.status === 'encoding' || res.status === 'probing'
          ? `Stopping compression — runner will send raw to ${destTxt} on next heartbeat (~12s)`
          : `Will skip compression and send raw to ${destTxt} right after download`,
        'ok',
      );
      setSkipEncodeTarget(null);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not request raw upload', 'err');
    } finally {
      setSubmittingSkipEncode(false);
    }
  }

  async function handleRetryNow(jobId: string) {
    setBusyId(jobId);
    try {
      await api.retryJobNow(jobId);
      notify('Retrying job now — starting GitHub runner', 'ok');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Retry failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleTransferToBunkr(jobId: string) {
    setBusyId(jobId);
    try {
      await api.transferBunkrJob(jobId);
      notify('Started transfer from private GitHub Release to Bunkr', 'ok');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start Bunkr transfer', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetry(job: JobRecord, recipientIds?: string[]) {
    const wantsTg =
      job.destination === 'telegram' ||
      job.destination === 'both' ||
      job.config?.delivery === 'telegram' ||
      job.config?.delivery === 'both';
    const hasExplicitRecs =
      Boolean(recipientIds && recipientIds.length > 0) ||
      Boolean(Array.isArray(job.config?.telegramRecipients) && job.config.telegramRecipients.length > 0) ||
      Boolean(job.config?.tgMeta?.chatId);
    if (wantsTg && !hasExplicitRecs) {
      setRetryRecipientJob(job);
      return;
    }
    setBusyId(job.id);
    try {
      const res = await api.retryJob(
        job.id,
        recipientIds && recipientIds.length > 0 ? { config: { telegramRecipients: recipientIds } } : undefined,
      );
      notify(
        res.deferred
          ? 'Downloading on Seedbox — GitHub runner will auto-start at 100%'
          : 'Re-dispatched job to GitHub Actions',
        'ok',
      );
      if (res.jobId) onMarkAddedIds?.([res.jobId]);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Retry failed', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRetryAllFailed() {
    if (!retryableFailedJobs.length) return;
    setRetryingFailed(true);
    try {
      const res = await api.retryBatch(
        retryableFailedJobs.map((j) => j.id),
        true,
      );
      const skipNote = res.skipped > 0 ? ` (${res.skipped} already active/done skipped)` : '';
      notify(`Re-dispatched ${res.jobIds.length} failed job(s) in 1 batch${skipNote}`, 'ok');
      if (res.jobIds.length > 0) {
        onMarkAddedIds?.(res.jobIds);
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Batch retry failed', 'err');
    } finally {
      setRetryingFailed(false);
    }
  }

  async function handleClearFailed() {
    setClearingFailed(true);
    try {
      const res = await api.clearFailedJobs();
      notify(res.deleted > 0 ? `Removed ${res.deleted} failed/cancelled job(s)` : 'No failed jobs to clear', 'info');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not clear failed jobs', 'err');
    } finally {
      setClearingFailed(false);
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

  async function handleConfirmSendTg(recipientIds: string[]) {
    if (!sendTgTarget || recipientIds.length === 0) return;
    setSendingTg(true);
    try {
      if (sendTgTarget.kind === 'bulk') {
        const res = await api.bulkSendJobsToTelegram(sendTgTarget.jobIds, recipientIds);
        const n = res.updatedIds.length;
        if (n === 0) {
          notify('Selected job(s) already finished; no Telegram destination updated.', 'info');
        } else {
          const extra = res.uploadingIds.length
            ? ` (${res.uploadingIds.length} uploading — runner will send right after Bunkr finishes)`
            : '';
          notify(
            `Added Telegram delivery (${recipientIds.length} user${recipientIds.length === 1 ? '' : 's'}) to ${n} active job${n === 1 ? '' : 's'}${extra}`,
            'ok',
          );
        }
        setSelectedIds(new Set());
        setSendTgTarget(null);
        await onRefresh();
        return;
      }

      const { job, fileId, isActiveJob, isEditingActiveTg } = sendTgTarget;
      const res = await api.sendJobToTelegram(job.id, {
        recipients: recipientIds,
        ...(fileId ? { fileIds: [fileId] } : {}),
        ...(isActiveJob && isEditingActiveTg ? { replaceRecipients: true } : {}),
      });
      if (res.mode === 'instant') {
        const failedCnt = Object.keys(res.failedRecipients || {}).length;
        notify(
          failedCnt > 0
            ? `Sent instantly to ${res.deliveredCount || 0} Telegram user(s) (${failedCnt} failed)`
            : `Sent instantly to ${res.deliveredCount || recipientIds.length} Telegram user${(res.deliveredCount || recipientIds.length) === 1 ? '' : 's'}`,
          failedCnt > 0 ? 'warn' : 'ok',
        );
      } else if (res.mode === 'live_sync') {
        notify(
          isEditingActiveTg
            ? `Updated Telegram recipients (${res.recipients?.length || recipientIds.length}) — runner will sync before sending`
            : `Will also send to Telegram (${recipientIds.length} user${recipientIds.length === 1 ? '' : 's'}) automatically — zero extra runner`,
          'ok',
        );
      } else {
        notify(
          `Sending ${res.fileCount || 1} file${(res.fileCount || 1) === 1 ? '' : 's'} from Bunkr → Telegram (${recipientIds.length} user${recipientIds.length === 1 ? '' : 's'})`,
          'ok',
        );
      }
      setSendTgTarget(null);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to send to Telegram', 'err');
    } finally {
      setSendingTg(false);
    }
  }

  async function handleCancelRelay(jobId: string) {
    setBusyId(jobId);
    try {
      await api.cancelJobTelegramRelay(jobId);
      notify('Cancelled Telegram send', 'info');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not cancel Telegram send', 'err');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDismissRelay(jobId: string) {
    try {
      await api.dismissJobTelegramRelay(jobId);
      await onRefresh();
    } catch {
      /* ignore */
    }
  }

  function openRenameModal(job: JobRecord) {
    setRenameTarget(job);
    setRenameValue(job.config?.customName?.trim() || job.title || '');
  }

  async function confirmRename() {
    if (!renameTarget) return;
    const clean = renameValue.trim();
    if (!clean) {
      notify('Enter a filename first.', 'err');
      return;
    }
    setSavingRename(true);
    try {
      const res = await api.renameJob(renameTarget.id, clean);
      notify(
        res.status === 'uploading'
          ? `Renamed to "${res.title}" (already uploading — applies to remaining files/Telegram)`
          : `Renamed to "${res.title}" — runner will use this filename before upload`,
        'ok',
      );
      setRenameTarget(null);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rename failed', 'err');
    } finally {
      setSavingRename(false);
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

  async function handleToggleVisibility(job: JobRecord) {
    const nextVis = job.visibility === 'private' ? 'shared' : 'private';
    setBusyId(job.id);
    try {
      await api.setJobVisibility(job.id, nextVis);
      notify(
        nextVis === 'private'
          ? 'Moved job to Private (hidden from Shared account)'
          : 'Moved job to Shared (visible to both accounts)',
        'ok',
      );
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not change job visibility', 'err');
    } finally {
      setBusyId(null);
    }
  }

  const quotaPct = Math.min(100, (stats.monthMinutesUsed / Math.max(1, stats.monthMinuteBudget)) * 100);
  const quotaClass = quotaPct >= 85 ? 'rose' : quotaPct >= 65 ? 'amber' : '';

  return (
    <div className="stack-lg">
      {/* KPI Metrics Strip */}
      <div className="kpi-grid" aria-busy={statsLoading || undefined}>
        {statsLoading ? (
          <>
            <div className="kpi-card">
              <div className="skel-row"><div className="skel" style={{ width: 78, height: 10 }} /><div className="skel" style={{ width: 13, height: 13 }} /></div>
              <div className="skel" style={{ width: 118, height: 24, marginTop: 2 }} />
              <div className="skel" style={{ width: '82%', height: 11 }} />
            </div>
            <div className="kpi-card">
              <div className="skel-row"><div className="skel" style={{ width: 96, height: 10 }} /><div className="skel" style={{ width: 13, height: 13 }} /></div>
              <div className="skel" style={{ width: 38, height: 24, marginTop: 2 }} />
              <div className="skel" style={{ width: '66%', height: 11 }} />
            </div>
            <div className="kpi-card">
              <div className="skel-row"><div className="skel" style={{ width: 68, height: 10 }} /></div>
              <div className="skel" style={{ width: 48, height: 24, marginTop: 2 }} />
              <div className="skel" style={{ width: '60%', height: 11 }} />
            </div>
            <div className="kpi-card">
              <div className="skel-row"><div className="skel" style={{ width: 114, height: 10 }} /><div className="skel" style={{ width: 13, height: 13 }} /></div>
              <div className="skel" style={{ width: 128, height: 24, marginTop: 2 }} />
              <div className="skel" style={{ width: '74%', height: 11 }} />
            </div>
          </>
        ) : (
          <>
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

            <div className={batchFlash ? 'kpi-card is-batch-flash' : 'kpi-card'}>
              <div className="kpi-label">
                <span>Active Runners</span>
                <Activity
                  size={13}
                  style={{
                    color: syncError ? 'var(--rose)' : stats.activeJobs > 0 ? 'var(--cyan)' : 'var(--text-3)',
                  }}
                />
              </div>
              <div className="kpi-val" style={{ color: stats.activeJobs > 0 ? 'var(--cyan)' : 'var(--text-1)' }}>
                {stats.activeJobs}
              </div>
              <div className="kpi-sub" aria-live="polite">
                {syncError ? (
                  <button
                    type="button"
                    onClick={() => void onRefresh()}
                    title={`${syncError} — click to retry`}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--rose)',
                      font: 'inherit',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    Connection lost{lastSyncedAt ? ` · ${fmtRelativeTime(new Date(lastSyncedAt).toISOString())}` : ''} · retry
                  </button>
                ) : wakingSync ? (
                  <span style={{ color: 'var(--cyan)' }}>Updating progress…</span>
                ) : stats.activeJobs > 0 ? (
                  'Live polling every 15s'
                ) : (
                  'Idle · 0 min/s'
                )}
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
          </>
        )}
      </div>

      {/* Filter & Search Toolbar */}
      <div className="row-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="row-wrap" style={{ gap: 8 }}>
          <div className="segmented" role="group" aria-label="Filter jobs by status">
            {(
              [
                ['all', statsLoading ? 'All' : `All (${stats.totalJobs})`],
                ['active', statsLoading ? 'Active' : `Active (${stats.activeJobs})`],
                ['completed', statsLoading ? 'Completed' : `Completed (${stats.completedJobs})`],
                ['failed', statsLoading ? 'Failed' : `Failed (${stats.failedJobs})`],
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
          {role === 'owner' && onScopeFilterChange ? (
            <div className="segmented" role="group" aria-label="Filter jobs by visibility">
              {(
                [
                  ['all', 'All', scopeCounts?.all],
                  ['private', 'Private', scopeCounts?.private],
                  ['shared', 'Shared', scopeCounts?.shared],
                ] as const
              ).map(([key, lbl, cnt]) => (
                <button
                  key={key}
                  type="button"
                  className={`seg-btn ${key === 'private' ? 'purple' : key === 'shared' ? 'amber' : 'accent'} ${scopeFilter === key ? 'active' : ''}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  onClick={() => onScopeFilterChange(key)}
                >
                  {key === 'private' ? (
                    <Lock size={10} aria-hidden="true" />
                  ) : key === 'shared' ? (
                    <Users size={10} aria-hidden="true" />
                  ) : null}
                  {typeof cnt === 'number' && !statsLoading ? `${lbl} (${cnt})` : lbl}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="row" style={{ flex: '1 1 260px', maxWidth: 540, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 180px' }}>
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
            title={wakingSync ? 'Syncing latest progress…' : 'Refresh jobs'}
          >
            <RefreshCw size={13} className={loading || wakingSync ? 'spin' : ''} />
          </button>
          {retryableFailedJobs.length > 0 ? (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              style={{ height: 32, whiteSpace: 'nowrap' }}
              disabled={retryingFailed}
              onClick={() => void handleRetryAllFailed()}
              title="Re-run all failed jobs together in a single GitHub Actions batch"
            >
              {retryingFailed ? <Loader2 size={12} className="spin" /> : <RotateCcw size={12} />}
              Retry Failed ({retryableFailedJobs.length})
            </button>
          ) : null}
          {statusFilter === 'failed' && stats.failedJobs > 0 ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ height: 32, whiteSpace: 'nowrap' }}
              disabled={clearingFailed}
              onClick={() => void handleClearFailed()}
              title="Remove all failed/cancelled job cards from history"
            >
              {clearingFailed ? <Loader2 size={12} className="spin" /> : <Trash2 size={12} />}
              Clear Failed
            </button>
          ) : null}
          {visibleActiveJobs.length > 0 ? (
            <button
              type="button"
              className="btn btn-sm"
              style={{ height: 32, whiteSpace: 'nowrap' }}
              onClick={toggleSelectAllActive}
              title="Select active runners to bulk-change their Bunkr album destination"
            >
              <CheckSquare size={12} />
              {selectedActiveIds.length === visibleActiveJobs.length ? 'Clear' : `Select (${visibleActiveJobs.length})`}
            </button>
          ) : null}
        </div>
      </div>

      {/* Bulk Album Reassignment Bar */}
      {selectedActiveIds.length > 0 ? (
        <div className="bulk-bar">
          <div className="row-wrap" style={{ gap: 8 }}>
            <span className="badge cyan">{selectedActiveIds.length} active selected</span>
            <span style={{ fontSize: 12, color: 'var(--text-2)' }}>
              Update Bunkr album or add Telegram delivery before these runners finish
            </span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => openAlbumPicker(selectedActiveIds)}
            >
              <FolderInput size={13} aria-hidden="true" /> Change Album ({selectedActiveIds.length})
            </button>
            <button
              type="button"
              className="btn btn-sm btn-cyan"
              onClick={() => setSendTgTarget({ kind: 'bulk', jobIds: selectedActiveIds })}
            >
              <Send size={12} aria-hidden="true" /> + Send to TG ({selectedActiveIds.length})
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setSelectedIds(new Set())}
              aria-label="Clear selection"
            >
              <X size={13} /> Clear
            </button>
          </div>
        </div>
      ) : null}

      {/* Jobs List */}
      {initialLoading || (loading && jobs.length === 0) ? (
        <div className="stack-md" role="status" aria-busy="true" aria-label="Loading jobs">
          <span className="sr-only">Loading jobs…</span>
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="job-skel-card" aria-hidden="true">
              {idx !== 0 ? <div className="skel job-skel-thumb" /> : null}
              <div className="job-skel-main">
                <div className="skel-row">
                  <div className="skel-badges">
                    <div className="skel" style={{ width: 68, height: 18 }} />
                    <div className="skel" style={{ width: 52, height: 18 }} />
                    <div className="skel" style={{ width: 84, height: 18 }} />
                    <div className="skel" style={{ width: 70, height: 18 }} />
                  </div>
                  <div className="skel-badges">
                    <div className="skel" style={{ width: 54, height: 22 }} />
                    <div className="skel" style={{ width: 58, height: 22 }} />
                    <div className="skel" style={{ width: 52, height: 22 }} />
                  </div>
                </div>
                <div className="skel" style={{ width: idx === 1 ? '62%' : '50%', height: 16 }} />
                <div className="skel" style={{ width: idx === 2 ? '44%' : '36%', height: 11 }} />
                <div className="skel" style={{ width: '100%', height: 5 }} />
                <div className="skel-file">
                  <div className="skel" style={{ width: idx === 0 ? '42%' : '48%', height: 12 }} />
                  <div className="skel-badges">
                    <div className="skel" style={{ width: 48, height: 21 }} />
                    <div className="skel" style={{ width: 54, height: 21 }} />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="panel empty-state">
          <Activity size={24} style={{ opacity: 0.45 }} />
          <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--text-2)' }}>No matching jobs</div>
          <div style={{ fontSize: 12 }}>Submit a video URL or drop a .torrent in the New Job tab to get started.</div>
        </div>
      ) : (
        <div className="stack-md">
          {jobs.map((job, idx) => {
            const isJustAdded = Boolean(justAddedIds && justAddedIds.has(job.id));
            const isAnimatedEnter = isJustAdded && idx < MAX_STAGGER_NEW_CARDS;
            const active = isActiveStatus(job.status);
            const pipeline = getJobPipeline(job);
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
            const allLinks = job.files.map((f) => f.url).filter((u) => Boolean(u && /^https?:\/\//i.test(u)));
            const safeAlbumUrl = job.album_url ? formatBunkrAlbumUrl(job.album_url) : null;
            const primaryLink =
              job.status === 'completed'
                ? allLinks[0] || (safeAlbumUrl && /^https?:\/\//i.test(safeAlbumUrl) ? safeAlbumUrl : null)
                : null;
            const showPreview = Boolean(job.has_preview) && !failedPreviews.has(job.id);
            const thumbLoaded = loadedPreviews.has(job.id);
            const canSkipEncode =
              active &&
              ['queued', 'preflight', 'cleanup', 'downloading', 'probing', 'encoding'].includes(job.status) &&
              !job.config?.torrentNoCompress;
            const skipAlreadyRequested = Boolean(job.config?.skipEncodeRequested);

            const isSelected = active && selectedIds.has(job.id);
            const activeRelay = job.config?.telegramRelay || null;
            const relayBusy = Boolean(activeRelay && (activeRelay.status === 'queued' || activeRelay.status === 'running'));
            const bunkrTransfer =
              !active && job.status === 'completed' && job.release_tag && job.config?.bunkrTransfer && job.config.bunkrTransfer.status !== 'completed'
                ? job.config.bunkrTransfer
                : null;
            const bunkrTransferRunning = Boolean(
              bunkrTransfer && (bunkrTransfer.status === 'queued' || bunkrTransfer.status === 'running'),
            );
            const canInstantJob = !active && job.status === 'completed' && canInstantCopyJobFiles(job);
            const canSendCompletedTg = !active && job.status === 'completed' && (allLinks.length > 0 || canInstantJob);
            const activeWantsTg =
              active &&
              (job.destination === 'telegram' ||
                job.destination === 'both' ||
                job.config?.delivery === 'telegram' ||
                job.config?.delivery === 'both');
            const isTorrentSrc = job.source_type === 'torrent' || job.source_type === 'magnet';
            const routeName = isTorrentSrc
              ? job.output_info?.torrentRoute ||
                (job.config?.torrentEngine === 'seedbox' ? 'Seedbox' : job.config?.torrentWarp !== false ? 'WARP' : 'Direct')
              : '';
            const sourceText = routeName && routeName !== 'Direct' ? `${sourceLabel(job.source_type)} · ${routeName}` : sourceLabel(job.source_type);
            const isTgSource = job.source_type === 'telegram';
            const tgRecIds =
              Array.isArray(job.config?.telegramRecipients) && job.config.telegramRecipients.length > 0
                ? job.config.telegramRecipients
                : job.config?.tgMeta?.chatId
                  ? [String(job.config.tgMeta.chatId)]
                  : [];
            const tgRecNames = tgRecIds.map((rid) => recipientNameMap.get(rid) || rid);
            const tgRecSuffix =
              tgRecNames.length === 1
                ? ` · ${tgRecNames[0].slice(0, 18)}`
                : tgRecNames.length > 1
                  ? ` (${tgRecNames.length})`
                  : '';
            const destTitle =
              tgRecNames.length > 0 && (job.destination === 'telegram' || job.destination === 'both')
                ? `Telegram recipients: ${tgRecNames.join(', ')}`
                : undefined;
            const destText =
              job.destination === 'github_release'
                ? 'GitHub Release fallback'
                : job.destination === 'both'
                  ? `Bunkr + TG${tgRecSuffix}`
                  : job.destination === 'telegram'
                    ? tgRecNames.length > 0
                      ? `→ TG${tgRecSuffix}`
                      : !isTgSource
                        ? '→ Telegram'
                        : ''
                    : '';
            const fileCount = Math.max(1, job.total_files_count || 1);
            const infoH = job.input_info?.height || 0;
            const infoFps = job.input_info?.fps ? Math.round(job.input_info.fps) : 0;
            const metaParts = [
              fileCount > 1 ? `${fileCount} files` : '',
              job.input_info?.codec ? job.input_info.codec : '',
              infoH ? `${infoH}p${infoFps ? ` ${infoFps}fps` : ''}` : '',
              job.duration_sec ? `${fmtClock(job.duration_sec)}${fileCount > 1 ? ' total' : ''}` : '',
              job.input_size_bytes && job.status !== 'completed' ? fmtBytes(job.input_size_bytes) : '',
            ].filter(Boolean);
            const hasHttpSource = /^https?:\/\//i.test(job.source_url || '');
            const copyableSource = Boolean(job.source_url && /^(https?:|magnet:)/i.test(job.source_url));
            const showSourceLine = hasHttpSource && job.status !== 'completed';
            const isSeedboxStage = /^Giga-Rapid:/i.test(job.stage_label || '');
            const deferredRetry = active && !job.gh_run_id && job.config?.deferredRetry?.active ? job.config.deferredRetry : null;
            const deferredRemMs = deferredRetry ? Date.parse(deferredRetry.nextCheckAt) - Date.now() : 0;
            const deferredWaitTxt =
              deferredRetry && Number.isFinite(deferredRemMs)
                ? deferredRemMs <= 15_000
                  ? 'checking soon'
                  : `next in ${Math.ceil(deferredRemMs / 60_000)}m`
                : 'next in 5m';
            const stageProg = resolveStageProgress(job, pipeline.activeKey, fileCount);
            const stageText = deferredRetry
              ? `Source offline${deferredRetry.cdnHost ? ` (${deferredRetry.cdnHost})` : ''} · check ${deferredRetry.attempt}/${deferredRetry.maxAttempts} · ${deferredWaitTxt} · 0 runner min`
              : stageProg.cleanLabel || (job.stage_label || '');
            const speedText = (job.speed_text || '').replace(isSeedboxStage ? /\s*·\s*Giga-Rapid\s*$/i : /$^/, '');
            const etaClock =
              job.eta_sec && job.eta_sec > 0
                ? new Date(Date.now() + job.eta_sec * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
                : '';
            const estBaseBytes =
              job.probe_est?.inputBytes && job.probe_est.inputBytes > 0
                ? job.probe_est.inputBytes
                : fileCount === 1 && job.input_size_bytes && job.input_size_bytes > 0
                  ? job.input_size_bytes
                  : null;
            const estPct =
              job.probe_est && estBaseBytes && job.probe_est.estSizeBytes > 0
                ? Math.round((1 - job.probe_est.estSizeBytes / estBaseBytes) * 100)
                : null;
            const previewCount = Array.isArray(job.preview_items) ? job.preview_items.length : job.has_preview ? 1 : 0;
            const previewIdxSet = new Set((job.preview_items || []).map((p) => p.fileIndex));
            const queuedNames =
              Array.isArray(job.config?.torrentSelectedNames) && job.config.torrentSelectedNames.length > 1
                ? job.config.torrentSelectedNames
                : [];
            const staleMin =
              active && !deferredRetry && !(job.config?.seedboxDeferred && !job.gh_run_id) && job.updated_at
                ? Math.floor((Date.now() - Date.parse(job.updated_at)) / 60_000)
                : 0;

            const isWaitingJob = Boolean(deferredRetry);

            return (
              <article
                key={job.id}
                style={
                  isAnimatedEnter && !SUPPORTS_SIBLING_INDEX
                    ? ({ '--sibling-index': idx + 1 } as CSSProperties)
                    : undefined
                }
                className={`job-card ${
                  active
                    ? isWaitingJob
                      ? 'is-active is-waiting'
                      : 'is-active'
                    : job.status === 'completed'
                      ? 'is-completed'
                      : job.status === 'failed'
                        ? 'is-failed'
                        : 'is-cancelled'
                }${isSelected ? ' is-selected' : ''}${
                  isAnimatedEnter ? ' is-new-enter' : isJustAdded ? ' is-new-highlight' : ''
                }`}
              >
                <div className={`job-card-shell ${showPreview ? 'has-preview' : ''}`}>
                  {showPreview ? (() => {
                    const thumbSrc = job.preview_thumb_url || api.jobPreviewUrl(job.id, 'thumb');
                    const frameCnt = job.preview_frames || 12;
                    return (
                    <button
                      type="button"
                      className={`job-thumb-btn ${thumbLoaded ? 'is-loaded' : ''}`}
                      onClick={() => setPreviewState({ job })}
                      aria-label={`Open ${frameCnt}-frame collage preview for ${job.title}`}
                      title={
                        previewCount > 1
                          ? `Click to inspect ${previewCount} video collages`
                          : `Click to inspect full HD ${frameCnt}-frame collage`
                      }
                    >
                      <img
                        src={thumbSrc}
                        alt={`Preview frames for ${job.title}`}
                        width={208}
                        height={117}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className={`job-thumb-img ${thumbLoaded ? 'is-loaded' : ''}`}
                        onLoad={() =>
                          setLoadedPreviews((prev) => {
                            if (prev.has(job.id)) return prev;
                            const next = new Set(prev);
                            next.add(job.id);
                            return next;
                          })
                        }
                        onError={() =>
                          setFailedPreviews((prev) => {
                            if (prev.has(job.id)) return prev;
                            const next = new Set(prev);
                            next.add(job.id);
                            return next;
                          })
                        }
                      />
                    </button>
                    );
                  })() : null}

                  <div className="job-card-main">
                {/* Top Bar: Badges (left) + Compact Primary Actions & Overflow Menu (right) */}
                {(() => {
                  const menuItems: CardMenuItem[] = [];
                  if (active) {
                    menuItems.push({
                      kind: 'button',
                      key: 'tg',
                      label: activeWantsTg ? 'Edit Telegram Recipients' : 'Send to Telegram',
                      icon: <Send size={12} />,
                      disabled: isBusy,
                      onClick: () =>
                        setSendTgTarget({
                          kind: 'job',
                          job,
                          isActiveJob: true,
                          isEditingActiveTg: activeWantsTg,
                          canInstantCopy: false,
                        }),
                    });
                    if (canSkipEncode) {
                      menuItems.push({
                        kind: 'button',
                        key: 'raw',
                        label: skipAlreadyRequested ? 'Sending Raw…' : 'Send Raw (Skip Encode)',
                        icon: <FastForward size={12} />,
                        disabled: isBusy || skipAlreadyRequested,
                        onClick: () => openSkipEncodeModal(job),
                      });
                    }
                    if (fileCount <= 1) {
                      menuItems.push({
                        kind: 'button',
                        key: 'rename',
                        label: 'Rename Output',
                        icon: <Pencil size={12} />,
                        disabled: isBusy,
                        onClick: () => openRenameModal(job),
                      });
                    }
                    if (job.gh_run_url && !job.log_purged) {
                      menuItems.push({
                        kind: 'link',
                        key: 'run',
                        label: 'View Runner Log',
                        href: job.gh_run_url,
                        icon: <ExternalLink size={12} />,
                      });
                    }
                    if (hasHttpSource) {
                      menuItems.push({
                        kind: 'link',
                        key: 'open-src',
                        label: 'Open Source',
                        href: job.source_url,
                        icon: <ExternalLink size={12} />,
                      });
                    }
                    if (copyableSource) {
                      menuItems.push({
                        kind: 'button',
                        key: 'copy-src',
                        label: 'Copy Source URL',
                        icon: <Copy size={12} />,
                        onClick: () => void doCopy(`src-${job.id}`, job.source_url, 'Copied source URL'),
                      });
                    }
                    if (role === 'owner') {
                      const isPriv = job.visibility === 'private';
                      menuItems.push({
                        kind: 'button',
                        key: 'visibility',
                        label: isPriv ? 'Move to Shared' : 'Make Private',
                        icon: isPriv ? <Users size={12} /> : <Lock size={12} />,
                        disabled: isBusy,
                        onClick: () => void handleToggleVisibility(job),
                      });
                    }
                  } else if (job.status === 'completed') {
                    if (canSendCompletedTg) {
                      menuItems.push({
                        kind: 'button',
                        key: 'tg',
                        label: relayBusy ? 'Sending to Telegram…' : 'Send to Telegram',
                        hint: canInstantJob && !relayBusy ? 'instant' : undefined,
                        icon: relayBusy ? (
                          <Loader2 size={12} className="spin" />
                        ) : canInstantJob ? (
                          <Zap size={12} />
                        ) : (
                          <Send size={12} />
                        ),
                        disabled: isBusy || relayBusy,
                        onClick: () =>
                          setSendTgTarget({
                            kind: 'job',
                            job,
                            isActiveJob: false,
                            isEditingActiveTg: false,
                            canInstantCopy: canInstantJob,
                          }),
                      });
                    }
                    menuItems.push({
                      kind: 'button',
                      key: 'retry',
                      label: 'Retry',
                      icon: <RotateCcw size={12} />,
                      disabled: isBusy,
                      onClick: () => void handleRetry(job),
                    });
                    menuItems.push({
                      kind: 'button',
                      key: 'tweak',
                      label: 'Tweak & Re-run',
                      icon: <SlidersHorizontal size={12} />,
                      onClick: () => onLoadIntoComposer(job),
                    });
                    if (job.gh_run_url && !job.log_purged) {
                      menuItems.push({
                        kind: 'link',
                        key: 'run',
                        label: 'View Runner Log',
                        href: job.gh_run_url,
                        icon: <ExternalLink size={12} />,
                      });
                    }
                    if (hasHttpSource) {
                      menuItems.push({
                        kind: 'link',
                        key: 'open-src',
                        label: 'Open Source',
                        href: job.source_url,
                        icon: <ExternalLink size={12} />,
                      });
                    }
                    if (copyableSource) {
                      menuItems.push({
                        kind: 'button',
                        key: 'copy-src',
                        label: 'Copy Source URL',
                        icon: <Copy size={12} />,
                        onClick: () => void doCopy(`src-${job.id}`, job.source_url, 'Copied source URL'),
                      });
                    }
                    if (role === 'owner') {
                      const isPriv = job.visibility === 'private';
                      menuItems.push({
                        kind: 'button',
                        key: 'visibility',
                        label: isPriv ? 'Move to Shared' : 'Make Private',
                        icon: isPriv ? <Users size={12} /> : <Lock size={12} />,
                        disabled: isBusy,
                        onClick: () => void handleToggleVisibility(job),
                      });
                    }
                    menuItems.push({ kind: 'sep', key: 'sep-del' });
                    if (job.release_tag) {
                      menuItems.push({
                        kind: 'button',
                        key: 'del-rel',
                        label: 'Delete Release Asset',
                        icon: <PackageX size={12} />,
                        danger: true,
                        disabled: isBusy,
                        onClick: () => void handleDeleteReleaseOnly(job),
                      });
                    }
                    menuItems.push({
                      kind: 'button',
                      key: 'delete',
                      label: 'Delete from History',
                      icon: <Trash2 size={12} />,
                      danger: true,
                      disabled: isBusy,
                      onClick: () => void handleDelete(job, Boolean(job.release_tag)),
                    });
                  } else {
                    // Failed / Cancelled
                    menuItems.push({
                      kind: 'button',
                      key: 'tweak',
                      label: 'Tweak & Re-run',
                      icon: <SlidersHorizontal size={12} />,
                      onClick: () => onLoadIntoComposer(job),
                    });
                    if (hasHttpSource) {
                      menuItems.push({
                        kind: 'link',
                        key: 'open-src',
                        label: 'Open Source',
                        href: job.source_url,
                        icon: <ExternalLink size={12} />,
                      });
                    }
                    if (copyableSource) {
                      menuItems.push({
                        kind: 'button',
                        key: 'copy-src',
                        label: 'Copy Source URL',
                        icon: <Copy size={12} />,
                        onClick: () => void doCopy(`src-${job.id}`, job.source_url, 'Copied source URL'),
                      });
                    }
                    if (role === 'owner') {
                      const isPriv = job.visibility === 'private';
                      menuItems.push({
                        kind: 'button',
                        key: 'visibility',
                        label: isPriv ? 'Move to Shared' : 'Make Private',
                        icon: isPriv ? <Users size={12} /> : <Lock size={12} />,
                        disabled: isBusy,
                        onClick: () => void handleToggleVisibility(job),
                      });
                    }
                    menuItems.push({ kind: 'sep', key: 'sep-del' });
                    if (job.release_tag) {
                      menuItems.push({
                        kind: 'button',
                        key: 'del-rel',
                        label: 'Delete Release Asset',
                        icon: <PackageX size={12} />,
                        danger: true,
                        disabled: isBusy,
                        onClick: () => void handleDeleteReleaseOnly(job),
                      });
                    }
                    menuItems.push({
                      kind: 'button',
                      key: 'delete',
                      label: 'Delete from History',
                      icon: <Trash2 size={12} />,
                      danger: true,
                      disabled: isBusy,
                      onClick: () => void handleDelete(job, Boolean(job.release_tag)),
                    });
                  }

                  return (
                    <div className="job-card-head">
                      <div className="job-card-topbar">
                        <div className="row-wrap" style={{ gap: 6, minWidth: 0, flex: 1 }}>
                          {active ? (
                            <input
                              type="checkbox"
                              className="job-select-chk"
                              checked={isSelected}
                              onChange={() => toggleSelectJob(job.id)}
                              aria-label={`Select runner ${job.title}`}
                              title="Select runner for bulk album change"
                            />
                          ) : null}
                          {active ? (
                            deferredRetry ? (
                              <span className="badge amber">waiting</span>
                            ) : (
                              <span className="badge cyan">
                                <span className="dot live" /> {job.status}
                              </span>
                            )
                          ) : job.status === 'completed' ? (
                            <span className="badge green">completed</span>
                          ) : job.status === 'failed' ? (
                            <span className="badge rose">failed</span>
                          ) : (
                            <span className="badge">cancelled</span>
                          )}
                          {role === 'owner' && job.visibility === 'private' ? (
                            <span className="badge purple" title="Private to Owner — hidden from Shared account">
                              <Lock size={9} aria-hidden="true" /> private
                            </span>
                          ) : null}
                          <span
                            className="badge"
                            title={
                              routeName
                                ? `Torrent route: ${routeName === 'Seedbox' ? 'Seedbox (unmetered exempt pull)' : routeName === 'WARP' ? 'Cloudflare WARP (isolated inside runner)' : routeName}`
                                : undefined
                            }
                          >
                            {sourceText}
                          </span>
                          {job.config?.torrentNoCompress ? (
                            <>
                              <span className="badge amber" title="Direct Leech: uploaded raw without FFmpeg compression">Direct Leech</span>
                              {job.config?.torrentPackZip ? (
                                <span className="badge" title="Packed preserving folder tree into stored split .zip parts">Split .zip</span>
                              ) : null}
                            </>
                          ) : job.config?.directRelay ? (
                            <span className="badge cyan" title="Sent directly without FFmpeg compression">Direct Send</span>
                          ) : skipAlreadyRequested && active ? (
                            <span className="badge amber" title="Compression will be skipped and the raw file uploaded directly">Sending Raw</span>
                          ) : null}

                          {active && job.config?.seedboxDeferred && !job.gh_run_id ? (
                            <span
                              className="badge"
                              title="Downloading on Seedbox first — 0 GitHub Actions runners used until selected files reach 100%"
                            >
                              Runner auto-starts at 100%
                            </span>
                          ) : null}
                          {deferredRetry ? (
                            <span
                              className="badge amber"
                              title={`Auto-checking source without using GitHub Actions runners (${deferredRetry.attempt}/${deferredRetry.maxAttempts}, ${deferredWaitTxt}). Last error: ${deferredRetry.lastError}`}
                            >
                              <Clock size={10} /> auto-retry {deferredRetry.attempt}/{deferredRetry.maxAttempts}
                            </span>
                          ) : null}
                          {typeof job.output_info?.torrentUploadedBytes === 'number' && job.output_info.torrentUploadedBytes > 0 ? (() => {
                            const upB = job.output_info.torrentUploadedBytes;
                            const ratio = typeof job.output_info.torrentRatio === 'number' ? job.output_info.torrentRatio : 0;
                            const seedSec = typeof job.output_info.torrentSeedingSec === 'number' ? job.output_info.torrentSeedingSec : 0;
                            const seedNote = seedSec > 0 ? ` · seeded ${fmtDuration(seedSec)} during encode` : '';
                            return (
                              <span
                                className={`badge ${upB > 0 ? 'green' : ''}`}
                                title={
                                  upB > 0
                                    ? `Uploaded ${fmtBytes(upB)} back to swarm (ratio ${ratio.toFixed(2)}×${seedNote})`
                                    : `0 B requested by peers while seeding${seedNote}`
                                }
                              >
                                ↑ {upB > 0 ? `${fmtBytes(upB)} seeded · ${ratio.toFixed(2)}×` : '0 B seeded'}
                              </span>
                            );
                          })() : null}
                          {!job.config?.torrentNoCompress && !job.config?.directRelay ? (
                            <span className="badge" title={job.runner_cores ? `${job.preset_name} · ${job.runner_cores}-core runner` : job.preset_name}>
                              {job.preset_name}
                            </span>
                          ) : null}
                          {job.disk_cleaned ? (
                            <span className="badge amber">
                              <HardDrive size={10} /> disk cleaned
                            </span>
                          ) : null}
                          {destText ? (
                            <span className={`badge ${job.destination === 'github_release' ? 'amber' : 'cyan'}`} title={destTitle}>
                              {destText}
                            </span>
                          ) : null}
                          <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                            {fmtRelativeTime(job.created_at)}
                            {job.gh_duration_sec ? ` · ran ${fmtDuration(job.gh_duration_sec)}` : ''}
                          </span>
                        </div>

                        {/* Compact Top-Right Controls */}
                        <div className="job-card-actions">
                          {active ? (
                            safeAlbumUrl ? (
                              <div className="btn-split" role="group" aria-label="Album">
                                <a
                                  href={safeAlbumUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn btn-xs"
                                  title={`Open ${job.album_name || 'album'} on Bunkr`}
                                >
                                  <FolderOpen size={11} />
                                  {job.album_name || (job.album_id ? `Album #${job.album_id}` : 'Album')}
                                </a>
                                <button
                                  type="button"
                                  className="btn btn-xs"
                                  disabled={isBusy}
                                  onClick={() => openAlbumPicker([job.id], job)}
                                  title="Change Bunkr album destination for this running job"
                                  aria-label="Change album"
                                >
                                  <FolderInput size={11} />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-xs"
                                disabled={isBusy}
                                onClick={() => openAlbumPicker([job.id], job)}
                                title="Change Bunkr album destination for this running job"
                              >
                                <FolderInput size={11} />
                                {job.album_name || (job.album_id ? `Album #${job.album_id}` : 'Set Album')}
                              </button>
                            )
                          ) : safeAlbumUrl ? (
                            <a href={safeAlbumUrl} target="_blank" rel="noreferrer" className="btn btn-xs" title={`Open ${job.album_name || 'album'} on Bunkr`}>
                              <FolderOpen size={11} />
                              {job.album_name || 'Album'}
                            </a>
                          ) : null}

                          {active ? (
                            <>
                              {deferredRetry ? (
                                <button
                                  type="button"
                                  className="btn btn-xs btn-amber"
                                  disabled={isBusy}
                                  onClick={() => void handleRetryNow(job.id)}
                                  title="Skip countdown and dispatch a GitHub runner immediately"
                                >
                                  {isBusy ? <Loader2 size={11} className="spin" aria-hidden="true" /> : <RotateCcw size={11} aria-hidden="true" />}
                                  Retry Now
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="btn btn-xs btn-danger"
                                disabled={isBusy}
                                onClick={() => void handleCancel(job.id)}
                              >
                                {isBusy ? <Loader2 size={11} className="spin" aria-hidden="true" /> : <Square size={10} aria-hidden="true" />}
                                Cancel
                              </button>
                            </>
                          ) : job.status === 'completed' ? (
                            <>
                              {bunkrTransfer && !bunkrTransferRunning ? (
                                <button
                                  type="button"
                                  className="btn btn-xs btn-amber"
                                  disabled={isBusy}
                                  onClick={() => void handleTransferToBunkr(job.id)}
                                  title="Transfer from private GitHub Release to Bunkr now and remove the temporary Release"
                                >
                                  {isBusy ? <Loader2 size={11} className="spin" aria-hidden="true" /> : <Upload size={11} aria-hidden="true" />}
                                  Transfer to Bunkr
                                </button>
                              ) : null}
                              {allLinks.length === 1 ? (
                                <a
                                  href={allLinks[0]}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn btn-xs btn-primary"
                                  title={job.destination === 'github_release' ? 'Open private GitHub Release asset' : 'Open video on Bunkr'}
                                >
                                  Open <ExternalLink size={10} />
                                </a>
                              ) : allLinks.length > 1 ? (
                                <button
                                  type="button"
                                  className="btn btn-xs"
                                  onClick={() => void doCopy(`all-${job.id}`, allLinks.join('\n'), `Copied ${allLinks.length} links`)}
                                  title="Copy all output links"
                                >
                                  {copiedKey === `all-${job.id}` ? <Check size={11} /> : <Copy size={11} />}
                                  Copy All ({allLinks.length})
                                </button>
                              ) : null}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                className="btn btn-xs btn-primary"
                                disabled={isBusy}
                                onClick={() => void handleRetry(job)}
                                title="Re-run with same settings"
                              >
                                {isBusy ? <Loader2 size={11} className="spin" aria-hidden="true" /> : <RotateCcw size={11} aria-hidden="true" />}
                                Retry
                              </button>
                              {job.gh_run_url && !job.log_purged ? (
                                <a href={job.gh_run_url} target="_blank" rel="noreferrer" className="btn btn-xs" title="Open GitHub Actions run">
                                  Run <ExternalLink size={10} />
                                </a>
                              ) : null}
                            </>
                          )}

                          <JobCardMenu label={`More actions for ${job.title}`} items={menuItems} />
                        </div>
                      </div>

                      {/* Full-Width Single-Line Title (preserves extension, custom tooltip only when truncated) */}
                      <TruncatedTitle
                        title={job.title}
                        href={primaryLink}
                        linkAriaLabel={primaryLink ? `${job.title} — ${allLinks[0] ? 'Open video on Bunkr' : 'Open Bunkr album'}` : undefined}
                        trailing={
                          primaryLink ? (
                            <ExternalLink size={12} className="job-title-ext" aria-hidden="true" />
                          ) : active && fileCount <= 1 ? (
                            <button
                              type="button"
                              className="job-title-rename"
                              disabled={isBusy}
                              aria-label={`Rename ${job.title}`}
                              title="Rename output filename before upload"
                              onClick={() => openRenameModal(job)}
                            >
                              <Pencil size={12} aria-hidden="true" />
                            </button>
                          ) : null
                        }
                      />

                      {metaParts.length > 0 ? (
                        <div className="job-meta mono" title={`Source: ${fmtSourceDisplay(job.source_url)}`}>
                          {metaParts.join(' · ')}
                        </div>
                      ) : null}
                      {showSourceLine ? (
                        <div className="job-url" title={fmtSourceDisplay(job.source_url)}>{fmtSourceDisplay(job.source_url)}</div>
                      ) : null}
                    </div>
                  );
                })()}

                {/* Live Active Pipeline Progress */}
                {active ? (
                  <div className="stack-sm">
                    <div
                      className={`stage-steps${deferredRetry ? ' is-standby' : ''}`}
                      style={{ '--stage-cols': pipeline.stages.length } as CSSProperties}
                    >
                      {pipeline.stages.map((st, idx) => {
                        const isActiveSeg = idx === pipeline.activeIdx;
                        const isPartialSeg = pipeline.partialEncode && st.key === 'encode';
                        const isDoneSeg = idx < pipeline.activeIdx && !isPartialSeg;
                        const segState = isDoneSeg
                          ? 'done'
                          : isPartialSeg
                            ? 'partial'
                            : isActiveSeg
                              ? stageProg.pct !== null
                                ? 'active is-det'
                                : 'active is-indet'
                              : '';
                        return (
                          <div key={st.key} className="stage-step">
                            <div className={`stage-seg ${segState}`.trim()}>
                              {isActiveSeg && stageProg.pct !== null ? (
                                <span
                                  className="stage-seg-fill"
                                  style={{ width: `${Math.max(stageProg.pct > 0 ? 4 : 0, stageProg.pct)}%` }}
                                />
                              ) : null}
                            </div>
                            <span
                              className={`stage-lbl ${isDoneSeg ? 'done' : isActiveSeg || isPartialSeg ? 'active' : ''}`.trim()}
                            >
                              {st.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    {deferredRetry ? (
                      <div className="standby-bar" role="status" aria-label={stageText} />
                    ) : (
                      <progress
                        className={`stage-progress${wakingSync ? ' job-live-syncing' : ''}`}
                        max={100}
                        value={stageProg.pct !== null ? Math.max(stageProg.pct > 0 ? 1 : 0, stageProg.pct) : undefined}
                        aria-label={
                          stageProg.pctLabel
                            ? `${stageText || pipeline.stages[pipeline.activeIdx]?.label || 'Job'} — ${stageProg.pctLabel}`
                            : stageText || pipeline.stages[pipeline.activeIdx]?.label || 'Job in progress'
                        }
                      />
                    )}
                    <div
                      className={wakingSync && !deferredRetry ? 'row-between mono job-live-syncing' : 'row-between mono'}
                      style={{ fontSize: 11.5, color: 'var(--text-2)', flexWrap: 'wrap', gap: 8 }}
                    >
                      <span>
                        {stageProg.pctLabel ? (
                          <>
                            <strong style={{ color: 'var(--cyan)' }}>{stageProg.pctLabel}</strong>
                            {stageText ? ` · ${stageText}` : ''}
                          </>
                        ) : (
                          stageText
                        )}
                        {wakingSync && !deferredRetry ? (
                          <span style={{ color: 'var(--cyan)', marginLeft: 8 }}>· syncing…</span>
                        ) : staleMin >= 3 ? (
                          <span style={{ color: '#fbbf24', marginLeft: 8 }} title="No heartbeat received recently — click Refresh to sync with GitHub Actions">
                            · updated {staleMin}m ago
                          </span>
                        ) : null}
                      </span>
                      <span className="row" style={{ gap: 10 }}>
{speedText ? <span>{speedText}</span> : null}
{job.eta_sec !== null && job.eta_sec !== undefined && job.eta_sec > 0 ? (
  <span title={etaClock ? `Expected finish ~${etaClock}` : undefined}>
    ETA {fmtDuration(job.eta_sec)}{etaClock ? ` · ~${etaClock}` : ''}
  </span>
) : null}
                      </span>
                    </div>
                    {job.probe_est && (job.probe_est.estTimeSec > 0 || job.probe_est.estSizeBytes > 0) ? (
                      <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {fileCount > 1
                          ? `File ${job.probe_est.fileIndex || job.current_file_index || 1}/${fileCount} ${job.probe_est.isLive ? 'live est.' : 'est.'} ~${fmtBytes(job.probe_est.estSizeBytes)}`
                          : `${job.probe_est.isLive ? 'Live est.' : 'Est. output'} ~${fmtBytes(job.probe_est.estSizeBytes)}`}
                        {estPct !== null && estPct > 0 ? ` (−${estPct}%)` : ''}
                        {job.probe_est.isLive && job.probe_est.writtenBytes && job.probe_est.writtenBytes > 0
                          ? ` · ${fmtBytes(job.probe_est.writtenBytes)} written`
                          : ''}
                        {job.probe_est.isLive && job.probe_est.liveBitrateKbps && job.probe_est.liveBitrateKbps > 0
                          ? ` · ~${job.probe_est.liveBitrateKbps}k`
                          : ''}
                        {job.probe_est.estTimeSec > 0
                          ? ` · ${job.probe_est.isLive ? 'total' : 'encode'} ~${fmtDuration(job.probe_est.estTimeSec)}`
                          : ''}
                        {job.probe_est.adjustedPreset ? ` · auto-preset → ${job.probe_est.adjustedPreset}` : ''}
                      </div>
                    ) : null}
                    {queuedNames.length > 1 ? (() => {
                      const defaultOpen = queuedNames.length <= 5;
                      const isOpen = expandedQueues[job.id] ?? defaultOpen;
                      const curIdx = Math.max(0, job.current_file_index || 0);
                      return (
                        <div className="job-queue-wrap">
                          <button
                            type="button"
                            className="job-queue-toggle mono"
                            onClick={() =>
                              setExpandedQueues((prev) => ({ ...prev, [job.id]: !isOpen }))
                            }
                          >
                            {isOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                            {queuedNames.length} files in runner
                            {previewCount > 1 ? ` · ${previewCount} previews` : ''}
                          </button>
                          {isOpen ? (
                            <div className="job-queue-list">
                              {queuedNames.map((fname, qi) => {
                                const fNum = qi + 1;
                                const stMark =
                                  curIdx > 0 && fNum < curIdx
                                    ? 'done'
                                    : curIdx > 0 && fNum === curIdx
                                      ? 'active'
                                      : 'pending';
                                const hasItemPrev = previewIdxSet.has(fNum);
                                return (
                                  <div key={`${job.id}:q:${fNum}`} className={`job-queue-row is-${stMark}`}>
                                    <span className="job-queue-dot mono" aria-hidden="true">
                                      {stMark === 'done' ? '✓' : stMark === 'active' ? '▶' : '○'}
                                    </span>
                                    <span className="job-queue-name mono" title={fname}>
                                      {fname}
                                    </span>
                                    {hasItemPrev ? (
                                      <button
                                        type="button"
                                        className="btn btn-xs"
                                        style={{ padding: '1px 6px', height: 20, fontSize: 10.5 }}
                                        onClick={() => setPreviewState({ job, fileIndex: fNum })}
                                        title={`Inspect preview for ${fname}`}
                                      >
                                        <Expand size={9} /> Preview
                                      </button>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      );
                    })() : null}
                  </div>
                ) : null}

                {/* Completed Size Reduction & Stream Comparison */}
                {job.status === 'completed' && job.input_size_bytes && job.output_size_bytes ? (() => {
                  const isExpanded = savedPct !== null && savedPct < 0;
                  const hasSavedSlice = !isExpanded && outRatioPct < 99.5;
                  const stripTitle =
                    savedPct !== null && savedPct > 0 && savedBytes !== null
                      ? `Kept ${outRatioPct.toFixed(1)}% · Saved ${savedPct.toFixed(1)}% (${fmtBytes(savedBytes, 2)} freed)`
                      : `Output is ${outRatioPct.toFixed(1)}% of original size`;
                  return (
                  <div className="stack-sm">
                    <div className="row-between mono" style={{ fontSize: 12, flexWrap: 'wrap', gap: 8 }}>
                      <span>
                        <span style={{ color: 'var(--text-2)' }}>{fmtBytes(job.input_size_bytes, 2)}</span>
                        {' → '}
                        <strong style={{ color: isExpanded ? 'var(--amber)' : 'var(--accent-bright)' }}>
                          {fmtBytes(job.output_size_bytes, 2)}
                        </strong>
                        {savedPct !== null ? (
                          <span style={{ color: isExpanded ? 'var(--amber)' : 'var(--accent-bright)', marginLeft: 8 }}>
                            ({savedPct >= 0 ? `−${savedPct.toFixed(1)}%` : `+${Math.abs(savedPct).toFixed(1)}%`})
                          </span>
                        ) : null}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {job.output_info?.codec
                          ? `→ ${job.output_info.codec} ${job.output_info.height || ''}p @ ${job.output_info.bitrateKbps || '?'}k`
                          : ''}
                      </span>
                    </div>
                    <div className={`ratio-strip${isExpanded ? ' is-warn' : ''}`} title={stripTitle} aria-hidden="true">
                      <div
                        className={`ratio-kept${isExpanded ? ' is-warn' : ''}`}
                        style={{ width: `${hasSavedSlice ? outRatioPct : 100}%` }}
                      />
                      {hasSavedSlice ? (
                        <>
                          <div className="ratio-cut" />
                          <div className="ratio-saved" />
                        </>
                      ) : null}
                    </div>
                  </div>
                  );
                })() : null}

                {/* Automatic Private GitHub Release -> Bunkr Transfer Banner */}
                {bunkrTransfer ? (() => {
                  const btRunning = bunkrTransfer.status === 'queued' || bunkrTransfer.status === 'running';
                  const btRawLbl = (bunkrTransfer.stageLabel || 'Waiting for Bunkr…').trim();
                  const btPctMatch = btRawLbl.match(/\s*\((\d+(?:\.\d+)?)%\)/);
                  const btStagePct =
                    bunkrTransfer.status === 'running'
                      ? btPctMatch
                        ? Math.max(0, Math.min(100, Number(btPctMatch[1])))
                        : bunkrTransfer.progressPct > 0
                          ? Math.min(100, bunkrTransfer.progressPct)
                          : null
                      : null;
                  const btCleanLbl = btPctMatch
                    ? btRawLbl.replace(btPctMatch[0], '').replace(/\s{2,}/g, ' ').trim()
                    : btRawLbl;
                  const btRemMs = bunkrTransfer.nextCheckAt ? Date.parse(bunkrTransfer.nextCheckAt) - Date.now() : NaN;
                  const btNextTxt =
                    bunkrTransfer.status === 'waiting' && Number.isFinite(btRemMs)
                      ? btRemMs <= 15_000
                        ? 'checking soon'
                        : `next check in ${Math.ceil(btRemMs / 60_000)}m`
                      : null;
                  return (
                    <div
                      className={`relay-banner${bunkrTransfer.status === 'failed' ? ' is-failed' : ''}`}
                      role={bunkrTransfer.status === 'failed' ? 'alert' : 'status'}
                    >
                      <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <div className="row-wrap mono" style={{ gap: 6, fontSize: 11.5, color: 'var(--text-2)' }}>
                          {btRunning ? (
                            <Loader2 size={12} className="spin" style={{ color: 'var(--cyan)' }} aria-hidden="true" />
                          ) : bunkrTransfer.status === 'failed' ? (
                            <AlertTriangle size={12} style={{ color: '#f87171' }} aria-hidden="true" />
                          ) : (
                            <Clock size={12} style={{ color: 'var(--amber)' }} aria-hidden="true" />
                          )}
                          {btStagePct !== null ? (
                            <strong style={{ color: 'var(--cyan)' }}>{Math.round(btStagePct)}%</strong>
                          ) : null}
                          <span style={{ color: 'var(--text-1)', fontWeight: 500 }}>{btCleanLbl}</span>
                          {btNextTxt ? <span>· {btNextTxt} · 0 runner min</span> : null}
                          {btRunning && bunkrTransfer.speedText ? <span>· {bunkrTransfer.speedText}</span> : null}
                          {btRunning && bunkrTransfer.etaSec && bunkrTransfer.etaSec > 0 ? (
                            <span>· ETA {fmtDuration(bunkrTransfer.etaSec)}</span>
                          ) : null}
                        </div>
                        <div className="row" style={{ gap: 5 }}>
                          {btRunning && bunkrTransfer.ghRunUrl ? (
                            <a href={bunkrTransfer.ghRunUrl} target="_blank" rel="noreferrer" className="btn btn-xs">
                              Run <ExternalLink size={10} aria-hidden="true" />
                            </a>
                          ) : null}
                        </div>
                      </div>
                      {btRunning ? (
                        <progress
                          className="relay-progress"
                          max={100}
                          value={btStagePct !== null ? Math.max(btStagePct > 0 ? 1 : 0, btStagePct) : undefined}
                          aria-label={`Transferring ${job.title} to Bunkr`}
                        />
                      ) : bunkrTransfer.error && bunkrTransfer.status === 'failed' ? (
                        <div className="mono" style={{ fontSize: 11, color: '#fca5a5', wordBreak: 'break-word' }}>
                          {bunkrTransfer.error}
                        </div>
                      ) : null}
                    </div>
                  );
                })() : null}

                {/* In-Place Telegram Relay Progress Banner (for Completed Jobs) */}
                {!active && activeRelay ? (() => {
                  const relNames = (activeRelay.recipients || []).map((rid) => recipientNameMap.get(rid) || rid);
                  const relTargetTxt =
                    relNames.length === 1
                      ? relNames[0]
                      : relNames.length > 1
                        ? `${relNames.length} users`
                        : 'Telegram';
                  const isRunning = activeRelay.status === 'queued' || activeRelay.status === 'running';
                  const relRawLbl = (activeRelay.stageLabel || 'Sending to Telegram…').trim();
                  const relPctMatch = relRawLbl.match(/\s*\((\d+(?:\.\d+)?)%\)/);
                  const relStagePct =
                    activeRelay.status === 'running' && relPctMatch
                      ? Math.max(0, Math.min(100, Number(relPctMatch[1])))
                      : null;
                  const relCleanLbl = relPctMatch
                    ? relRawLbl.replace(relPctMatch[0], '').replace(/\s{2,}/g, ' ').trim()
                    : relRawLbl;
                  return (
                    <div
                      className={`relay-banner${activeRelay.status === 'failed' ? ' is-failed' : activeRelay.status === 'completed' ? ' is-done' : ''}`}
                      role={activeRelay.status === 'failed' ? 'alert' : 'status'}
                    >
                      <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                        <div className="row-wrap mono" style={{ gap: 6, fontSize: 11.5, color: 'var(--text-2)' }}>
                          {isRunning ? (
                            <Loader2 size={12} className="spin" style={{ color: 'var(--cyan)' }} aria-hidden="true" />
                          ) : activeRelay.status === 'completed' ? (
                            <Check size={12} style={{ color: 'var(--accent-bright)' }} aria-hidden="true" />
                          ) : (
                            <AlertTriangle size={12} style={{ color: '#f87171' }} aria-hidden="true" />
                          )}
                          {relStagePct !== null ? (
                            <strong style={{ color: 'var(--cyan)' }}>{Math.round(relStagePct)}%</strong>
                          ) : null}
                          <span style={{ color: 'var(--text-1)', fontWeight: 500 }}>
                            {relCleanLbl}
                          </span>
                          <span title={relNames.join(', ')}>→ {relTargetTxt}</span>
                          {isRunning && activeRelay.speedText ? <span>· {activeRelay.speedText}</span> : null}
                          {isRunning && activeRelay.etaSec && activeRelay.etaSec > 0 ? (
                            <span>· ETA {fmtDuration(activeRelay.etaSec)}</span>
                          ) : null}
                        </div>
                        <div className="row" style={{ gap: 5 }}>
                          {activeRelay.ghRunUrl ? (
                            <a href={activeRelay.ghRunUrl} target="_blank" rel="noreferrer" className="btn btn-xs">
                              Run <ExternalLink size={10} aria-hidden="true" />
                            </a>
                          ) : null}
                          {isRunning ? (
                            <button
                              type="button"
                              className="btn btn-xs btn-danger"
                              disabled={isBusy}
                              onClick={() => void handleCancelRelay(job.id)}
                            >
                              Cancel
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost"
                              aria-label="Dismiss Telegram send status"
                              onClick={() => void handleDismissRelay(job.id)}
                            >
                              <X size={11} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                      {isRunning ? (
                        <progress
                          className="relay-progress"
                          max={100}
                          value={relStagePct !== null ? Math.max(relStagePct > 0 ? 1 : 0, relStagePct) : undefined}
                          aria-label={`Sending ${job.title} to Telegram`}
                        />
                      ) : activeRelay.error ? (
                        <div className="mono" style={{ fontSize: 11, color: '#fca5a5', wordBreak: 'break-word' }}>
                          {activeRelay.error}
                        </div>
                      ) : null}
                    </div>
                  );
                })() : null}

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

                {/* Output Files (collapsed cleanly when > 4 files so multi-file packs never stretch the list) */}
                {job.files.length > 1 || (job.files.length === 1 && !/^https?:\/\//i.test(job.files[0].url)) ? (() => {
                  const hasManyFiles = job.files.length > 4;
                  const isFilesExpanded = expandedFileJobIds.has(job.id);
                  const visibleFiles = hasManyFiles && !isFilesExpanded ? job.files.slice(0, 3) : job.files;
                  return (
                    <div className="stack-sm">
                      <div className={hasManyFiles && isFilesExpanded ? 'out-files-scroll stack-sm' : 'stack-sm'}>
                        {visibleFiles.map((f, fIdx) => {
                          const matchedPrev =
                            (job.preview_items || []).find(
                              (p) =>
                                (p.fileName &&
                                  (p.fileName === f.original_name || p.fileName === f.file_name)) ||
                                p.fileIndex === fIdx + 1,
                            ) || null;
                          return (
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
                              {matchedPrev && previewCount > 1 ? (
                                <button
                                  type="button"
                                  className="btn btn-xs"
                                  onClick={() => setPreviewState({ job, fileIndex: matchedPrev.fileIndex })}
                                  title={`Inspect ${matchedPrev.frames || job.preview_frames || 16}-frame preview for ${f.file_name}`}
                                >
                                  <Expand size={10} aria-hidden="true" /> Preview
                                </button>
                              ) : null}
                              {job.status === 'completed' &&
                              (/^https?:\/\//i.test(f.url) || canInstantCopyJobFiles(job, f.id)) ? (
                                <button
                                  type="button"
                                  className="btn btn-xs"
                                  disabled={isBusy || relayBusy}
                                  aria-label={`Send to Telegram: ${f.file_name}`}
                                  title={
                                    canInstantCopyJobFiles(job, f.id)
                                      ? 'Send this file to Telegram instantly'
                                      : 'Send this file from Bunkr to Telegram'
                                  }
                                  onClick={() =>
                                    setSendTgTarget({
                                      kind: 'job',
                                      job,
                                      fileId: f.id,
                                      fileName: f.file_name,
                                      isActiveJob: false,
                                      isEditingActiveTg: false,
                                      canInstantCopy: canInstantCopyJobFiles(job, f.id),
                                    })
                                  }
                                >
                                  {canInstantCopyJobFiles(job, f.id) ? (
                                    <Zap size={10} aria-hidden="true" />
                                  ) : (
                                    <Send size={10} aria-hidden="true" />
                                  )}
                                </button>
                              ) : null}
                              {/^https?:\/\//i.test(f.url) ? (
                                <>
                                  <a href={f.url} target="_blank" rel="noreferrer" className="btn btn-xs btn-primary">
                                    Open <ExternalLink size={10} aria-hidden="true" />
                                  </a>
                                </>
                              ) : (
                                <span className="badge cyan">Sent in Telegram</span>
                              )}
                            </div>
                          </div>
                          );
                        })}
                      </div>
                      {hasManyFiles ? (
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost out-files-toggle"
                          onClick={() =>
                            setExpandedFileJobIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(job.id)) next.delete(job.id);
                              else next.add(job.id);
                              return next;
                            })
                          }
                        >
                          {isFilesExpanded ? (
                            <>
                              <ChevronUp size={12} /> Collapse ({job.files.length} files)
                            </>
                          ) : (
                            <>
                              <ChevronDown size={12} /> Show all {job.files.length} files (+{job.files.length - 3} more)
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                  );
                })() : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Single / Bulk Active Job Album Modal */}
      <Modal
        open={Boolean(albumTargetIds && albumTargetIds.length > 0)}
        onClose={() => { if (!savingAlbum) setAlbumTargetIds(null); }}
        title={
          albumTargetIds && albumTargetIds.length > 1
            ? `Change Bunkr Album (${albumTargetIds.length} runners)`
            : 'Change Bunkr Album Destination'
        }
        footer={
          <>
            <button type="button" className="btn" disabled={savingAlbum} onClick={() => setAlbumTargetIds(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={savingAlbum || (albumMode === 'existing' && !albumId) || (albumMode === 'create_new' && !newAlbumName.trim())}
              onClick={() => void applyAlbumChange()}
            >
              {savingAlbum ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
              {savingAlbum ? 'Saving…' : 'Apply Destination'}
            </button>
          </>
        }
      >
        <div className="stack-md">
          <div className="row-between">
            <div className="segmented">
              {(
                [
                  ['none', 'No Album'],
                  ['existing', 'Existing'],
                  ['create_new', 'New Album'],
                ] as const
              ).map(([m, lbl]) => (
                <button
                  key={m}
                  type="button"
                  className={`seg-btn accent ${albumMode === m ? 'active' : ''}`}
                  onClick={() => setAlbumMode(m)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              disabled={refreshingAlbums}
              onClick={async () => {
                setRefreshingAlbums(true);
                try { await onRefreshAlbums(); } finally { setRefreshingAlbums(false); }
              }}
            >
              <RefreshCw size={11} className={refreshingAlbums ? 'spin' : ''} /> Refresh
            </button>
          </div>

          {albumMode === 'existing' ? (
            <div className="field">
              <label htmlFor="job-album-select" className="field-label">Target Bunkr Album</label>
              <select
                id="job-album-select"
                className="select"
                value={albumId}
                onChange={(e) => setAlbumId(e.target.value)}
              >
                <option value="">Select album…</option>
                {albums.map((a) => (
                  <option key={a.id} value={String(a.id)}>
                    {a.isPrivate ? '🔒 ' : ''}{a.name} ({a.uploads ?? 0} files)
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {albumMode === 'create_new' ? (
            <div className="stack-sm">
              <div className="field">
                <label htmlFor="job-album-new-name" className="field-label">New Album Name</label>
                <input
                  id="job-album-new-name"
                  type="text"
                  className="input"
                  placeholder="e.g. Favorites"
                  value={newAlbumName}
                  autoFocus
                  onChange={(e) => setNewAlbumName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && newAlbumName.trim() && !savingAlbum) {
                      e.preventDefault();
                      void applyAlbumChange();
                    }
                  }}
                />
              </div>
              <label className="check-row" style={{ fontSize: 12 }}>
                <input
                  type="checkbox"
                  checked={newAlbumPublic}
                  onChange={(e) => setNewAlbumPublic(e.target.checked)}
                />
                <span>List publicly on bunkr-albums.io (leave off for unlisted link)</span>
              </label>
            </div>
          ) : null}

          <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
            Runners automatically re-check their assigned album right before uploading to Bunkr (takes effect on all queued, downloading, probing, and encoding jobs started on this version).
          </div>
        </div>
      </Modal>

      {/* Mid-Encode Send Raw Confirmation Modal */}
      <Modal
        open={Boolean(skipEncodeTarget)}
        onClose={() => { if (!submittingSkipEncode) setSkipEncodeTarget(null); }}
        title="Send Raw Without Compression?"
        footer={
          <>
            <button
              type="button"
              className="btn"
              autoFocus
              disabled={submittingSkipEncode}
              onClick={() => setSkipEncodeTarget(null)}
            >
              Keep Encoding
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={
                submittingSkipEncode ||
                ((skipEncodeDelivery === 'telegram' || skipEncodeDelivery === 'both') && skipEncodeRecipients.length === 0)
              }
              onClick={() => void confirmSkipEncode()}
            >
              {submittingSkipEncode ? <Loader2 size={13} className="spin" /> : <FastForward size={13} />}
              {submittingSkipEncode ? 'Requesting…' : 'Send Raw Now'}
            </button>
          </>
        }
      >
        {skipEncodeTarget ? (
          <div className="stack-md">
            <div style={{ fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.5 }}>
              {skipEncodeTarget.status === 'encoding' || skipEncodeTarget.status === 'probing'
                ? 'Stops FFmpeg on the next heartbeat (~12s) and uploads the untouched downloaded file immediately.'
                : 'Skips FFmpeg compression and uploads the untouched file as soon as downloading finishes.'}
            </div>
            <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-1)', padding: '7px 10px', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', wordBreak: 'break-word' }}>
              {skipEncodeTarget.title}
              {skipEncodeTarget.input_size_bytes ? ` · ${fmtBytes(skipEncodeTarget.input_size_bytes)}` : ''}
            </div>
            <div className="field">
              <span className="field-label">Raw Delivery Destination</span>
              <div className="segmented">
                {(
                  [
                    ['bunkr', 'Bunkr'],
                    ['telegram', 'Telegram DM'],
                    ['both', 'Bunkr + Telegram'],
                  ] as const
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`seg-btn accent ${skipEncodeDelivery === mode ? 'active' : ''}`}
                    onClick={() => setSkipEncodeDelivery(mode)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            {skipEncodeDelivery === 'telegram' || skipEncodeDelivery === 'both' ? (
              <div className="field">
                <span className="field-label">Telegram Recipients</span>
                <TelegramRecipientChecklist
                  recipients={telegramRecipients}
                  selectedIds={skipEncodeRecipients}
                  onChange={setSkipEncodeRecipients}
                  originSenderIds={skipEncodeTarget.config?.tgMeta?.chatId ? [String(skipEncodeTarget.config.tgMeta.chatId)] : undefined}
                  disabled={submittingSkipEncode}
                  onOpenSettings={
                    onOpenSettings
                      ? () => {
                          setSkipEncodeTarget(null);
                          onOpenSettings();
                        }
                      : undefined
                  }
                />
              </div>
            ) : null}
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
              Files over ~1,950 MB are automatically packed into stored split <code className="mono">.zip</code> parts so extraction produces a single untouched video file.
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Retry Legacy Telegram Job Recipient Picker */}
      <TelegramRecipientModal
        open={Boolean(retryRecipientJob)}
        delivery={
          retryRecipientJob?.destination === 'both' || retryRecipientJob?.config?.delivery === 'both'
            ? 'both'
            : 'telegram'
        }
        summaryText={retryRecipientJob?.title}
        confirmVerb="Retry & Send"
        recipients={telegramRecipients}
        submitting={Boolean(retryRecipientJob && busyId === retryRecipientJob.id)}
        refreshing={refreshingTgRecs}
        onRefreshRecipients={
          onRefreshTelegramRecipients
            ? () => {
                setRefreshingTgRecs(true);
                void onRefreshTelegramRecipients().finally(() => setRefreshingTgRecs(false));
              }
            : undefined
        }
        onOpenSettings={onOpenSettings}
        onClose={() => setRetryRecipientJob(null)}
        onConfirm={(ids) => {
          const target = retryRecipientJob;
          setRetryRecipientJob(null);
          if (target) void handleRetry(target, ids);
        }}
      />

      {/* Universal Send to Telegram Modal (Active Live Sync, Bulk Active, Instant Copy, & Bunkr Relay) */}
      <TelegramRecipientModal
        open={Boolean(sendTgTarget)}
        delivery={
          sendTgTarget?.kind === 'job' &&
          sendTgTarget.isActiveJob &&
          sendTgTarget.job.destination === 'telegram'
            ? 'telegram'
            : sendTgTarget?.kind === 'bulk' || (sendTgTarget?.kind === 'job' && sendTgTarget.isActiveJob)
              ? 'both'
              : 'telegram'
        }
        titleOverride={
          sendTgTarget?.kind === 'bulk'
            ? `Add Telegram Delivery (${sendTgTarget.jobIds.length} active runners)`
            : sendTgTarget?.kind === 'job' && sendTgTarget.isActiveJob
              ? sendTgTarget.isEditingActiveTg
                ? 'Edit Active Telegram Recipients'
                : 'Also Send Running Job to Telegram'
              : sendTgTarget?.kind === 'job' && sendTgTarget.canInstantCopy
                ? 'Send to Telegram (Instant Copy)'
                : 'Send to Telegram'
        }
        noteText={
          sendTgTarget?.kind === 'bulk'
            ? 'Adds Telegram delivery to all selected active runners — synced live right before & after Bunkr upload (zero extra runners).'
            : sendTgTarget?.kind === 'job' && sendTgTarget.isActiveJob
              ? sendTgTarget.isEditingActiveTg
                ? 'Update who receives this job once the runner finishes — synced live before Telegram upload begins.'
                : 'Runner automatically syncs this before and right after Bunkr upload finishes, sending the finished file straight from disk with a 12-frame sheet.'
              : sendTgTarget?.kind === 'job' && sendTgTarget.canInstantCopy
                ? 'Instant zero-runner copy — sends the video + 12-frame contact sheet immediately with no forwarded header.'
                : 'Fetches directly from Bunkr with zero re-encoding, attaches a 12-frame contact sheet, and updates this card in place.'
        }
        summaryText={
          sendTgTarget?.kind === 'bulk'
            ? `${sendTgTarget.jobIds.length} active runners`
            : sendTgTarget?.kind === 'job'
              ? sendTgTarget.fileName || sendTgTarget.job.title
              : undefined
        }
        confirmVerb={
          sendTgTarget?.kind === 'bulk'
            ? 'Apply'
            : sendTgTarget?.kind === 'job' && sendTgTarget.isActiveJob
              ? sendTgTarget.isEditingActiveTg
                ? 'Save Recipients'
                : 'Add Telegram'
              : sendTgTarget?.kind === 'job' && sendTgTarget.canInstantCopy
                ? 'Send Now'
                : 'Send'
        }
        recipients={telegramRecipients}
        originSenderIds={
          sendTgTarget?.kind === 'job' && sendTgTarget.job.config?.tgMeta?.chatId
            ? [String(sendTgTarget.job.config.tgMeta.chatId)]
            : undefined
        }
        sentRecipientIds={
          sendTgTarget?.kind === 'job' && !sendTgTarget.isActiveJob && !sendTgTarget.fileId
            ? Array.isArray(sendTgTarget.job.config?.telegramSentRecipients) &&
              sendTgTarget.job.config.telegramSentRecipients.length > 0
              ? sendTgTarget.job.config.telegramSentRecipients
              : sendTgTarget.job.destination === 'telegram' || sendTgTarget.job.destination === 'both'
                ? sendTgTarget.job.config?.telegramRecipients || []
                : undefined
            : undefined
        }
        initialSelectedIds={
          sendTgTarget?.kind === 'job' && sendTgTarget.isActiveJob && sendTgTarget.isEditingActiveTg
            ? sendTgTarget.job.config?.telegramRecipients || []
            : undefined
        }
        submitting={sendingTg}
        refreshing={refreshingTgRecs}
        onRefreshRecipients={
          onRefreshTelegramRecipients
            ? () => {
                setRefreshingTgRecs(true);
                void onRefreshTelegramRecipients().finally(() => setRefreshingTgRecs(false));
              }
            : undefined
        }
        onOpenSettings={onOpenSettings}
        onClose={() => setSendTgTarget(null)}
        onConfirm={(ids) => void handleConfirmSendTg(ids)}
      />

      {/* Active Job Mid-Task Rename Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => {
          if (!savingRename) setRenameTarget(null);
        }}
        title="Rename Output File"
        footer={
          <>
            <button type="button" className="btn" disabled={savingRename} onClick={() => setRenameTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={savingRename || !renameValue.trim()}
              onClick={() => void confirmRename()}
            >
              {savingRename ? <Loader2 size={13} className="spin" aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
              {savingRename ? 'Saving…' : 'Save Name'}
            </button>
          </>
        }
      >
        <div className="stack-md">
          <div className="field">
            <label htmlFor="job-rename-input" className="field-label">New Filename</label>
            <input
              id="job-rename-input"
              type="text"
              className="input"
              value={renameValue}
              maxLength={180}
              autoFocus
              aria-describedby="job-rename-hint"
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && renameValue.trim() && !savingRename) {
                  e.preventDefault();
                  void confirmRename();
                }
              }}
            />
          </div>
          <p id="job-rename-hint" style={{ fontSize: 11.5, color: 'var(--text-3)', margin: 0, lineHeight: 1.45 }}>
            Synced live right before uploading to Bunkr and Telegram. Container extensions (<code>.mp4</code>, <code>.mkv</code>, <code>.zip</code>) and split-part numbers are preserved automatically.
          </p>
        </div>
      </Modal>

      {/* Full HD Video Collage Lightbox Viewer */}
      <PreviewLightbox
        job={previewState?.job ?? null}
        initialFileIndex={previewState?.fileIndex ?? null}
        primaryLink={
          previewState?.job && previewState.job.status === 'completed'
            ? previewState.job.files.map((f) => f.url).find((u) => Boolean(u && /^https?:\/\//i.test(u))) ||
              (previewState.job.album_url && /^https?:\/\//i.test(previewState.job.album_url) ? previewState.job.album_url : null)
            : null
        }
        onClose={() => setPreviewState(null)}
      />
    </div>
  );
}
