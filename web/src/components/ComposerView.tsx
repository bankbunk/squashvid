import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import {
  Zap,
  Search,
  Upload,
  Archive,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FolderPlus,
  BookmarkPlus,
  Trash2,
  ExternalLink,
  Loader2,
  Lock,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  XCircle,
  RefreshCw,
  HardDrive,
  FileVideo,
  Radar,
  Pencil,
  Check,
  X,
  RotateCcw,
  Send,
  Users,
} from 'lucide-react';
import {
  BUILTIN_PRESETS,
  chooseDefaultTorrentPackMode,
  estimateEncodeMinutes,
  estimateOutputSizeBytes,
  MAX_PARALLEL_RUNNERS,
  packFilesIntoRunners,
} from '@shared/presets.ts';
import { groupSplitArchiveItems } from '@shared/split-archives.ts';
import type {
  AppSettings,
  BunkrAlbum,
  ComposerSavedState,
  EncoderConfig,
  InspectedFileItem,
  JobVisibility,
  OwnerWorkspaceSettings,
  PreflightItemResult,
  PresetDefinition,
  SeedboxCleanupPolicy,
  DeliveryMode,
  SeedboxHealth,
  SeedboxMatchInfo,
  SeedboxTorrentSummary,
  SourceType,
  TelegramInboxItem,
  TelegramRecipientOption,
  TorrentDownloadEngine,
  TorrentTrackerTier,
  UserRole,
} from '@shared/types.ts';
import { api, type BunkrHealth, type InspectionResponse } from '../lib/api.ts';
import { compressIndices, fmtBytes, fmtDuration, formatBunkrAlbumUrl, sourceLabel, summarizeConfig } from '../lib/format.ts';
import { EncoderTabs } from './EncoderTabs.tsx';
import { Modal } from './Modal.tsx';
import { SeedboxPicker } from './SeedboxPicker.tsx';
import { TelegramRecipientModal } from './TelegramRecipientModal.tsx';
import { TorrentFileBrowser } from './TorrentFileBrowser.tsx';
import type { TorrentPackMode } from '@shared/types.ts';

interface LocalTorrentEntry {
  id: string;
  title: string;
  sourceUrl: string;
  totalSizeBytes: number;
  infoHash?: string | null;
  alreadyDoneCount?: number;
  isPrivate?: boolean;
  trackerTier?: TorrentTrackerTier;
  trackerLabel?: string | null;
  trackerCount?: number;
  isV2Only?: boolean;
  fromSeedbox?: boolean;
  seedboxMatch?: SeedboxMatchInfo | null;
  files: InspectedFileItem[];
  selectedIds: Set<string>;
  noCompress: boolean;
  bundleNonVideo: boolean;
  packZip: boolean;
  packZipManual?: boolean;
  packMode: TorrentPackMode;
  packModeManual?: boolean;
  engine?: TorrentDownloadEngine;
  engineManual?: boolean;
  cleanup?: SeedboxCleanupPolicy;
  cleanupManual?: boolean;
  ratioLimit?: number | null;
}

interface UrlTorrentOpts {
  noCompress: boolean;
  bundleNonVideo: boolean;
  packZip: boolean;
  packZipManual?: boolean;
  packMode: TorrentPackMode;
  packModeManual?: boolean;
  engine?: TorrentDownloadEngine;
  engineManual?: boolean;
  cleanup?: SeedboxCleanupPolicy;
  cleanupManual?: boolean;
  ratioLimit?: number | null;
}

// Only the 4 FFmpeg encoding tabs define an Encoding Preset.
// Delivery & Auth fields (destination, WARP, overLimitPolicy, cookies, referer, etc.)
// are strictly independent so changing them never deselects a preset and switching presets never wipes them.
const PRESET_ENCODING_KEYS: ReadonlyArray<keyof EncoderConfig> = [
  'videoCodec',
  'bitDepth',
  'rateControl',
  'crf',
  'bitrateKbps',
  'twoPass',
  'targetSizeMb',
  'encoderPreset',
  'aqDarkBias',
  'av1FilmGrain',
  'encoderProfile',
  'encoderLevel',
  'container',
  'faststart',
  'extraVideoArgs',
  'maxResolution',
  'maxFps',
  'fpsMode',
  'denoise',
  'deinterlace',
  'trimStart',
  'trimEnd',
  'audioCodec',
  'audioBitrateKbps',
  'audioCopyIfSmaller',
  'audioSampleRate',
  'audioNormalize',
  'keepSubtitles',
  'embedYtdlpSubs',
  'keepChapters',
  'keepMetadata',
  'sponsorBlock',
];
const PRESET_ENCODING_KEY_SET = new Set<string>(PRESET_ENCODING_KEYS);

function encodingMatchesPreset(cfg: EncoderConfig, presetCfg: EncoderConfig): boolean {
  for (const k of PRESET_ENCODING_KEYS) {
    const a = cfg[k];
    const b = presetCfg[k];
    if (k === 'av1FilmGrain') {
      if ((Number(a) || 0) !== (Number(b) || 0)) return false;
      continue;
    }
    if (a !== b) return false;
  }
  return true;
}

function isDiscFolderTorrent(files: InspectedFileItem[]): boolean {
  return files.some((f) => /(?:^|\/)(?:VIDEO_TS|BDMV)(?:\/|$)/i.test(f.path || f.relPath || ''));
}

interface ComposerViewProps {
  role?: UserRole;
  composerTarget?: 'owner' | 'shared';
  onComposerTargetChange?: (t: 'owner' | 'shared') => void;
  ownerSettings?: OwnerWorkspaceSettings;
  state: ComposerSavedState;
  onStateChange: (next: ComposerSavedState) => void;
  appSettings: AppSettings;
  customPresets: PresetDefinition[];
  onCreatePreset: (name: string, desc: string, cfg: EncoderConfig) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
  albums: BunkrAlbum[];
  onRefreshAlbums: () => Promise<void>;
  onAlbumCreated?: (album: BunkrAlbum) => void;
  bunkrHealth: BunkrHealth | null;
  seedboxHealth?: SeedboxHealth | null;
  onSeedboxHealthChange?: (h: SeedboxHealth) => void;
  telegramRecipients?: TelegramRecipientOption[];
  telegramConfigured?: boolean;
  onRefreshTelegramRecipients?: () => Promise<void>;
  onOpenSettings?: () => void;
  runnerCores: number;
  isPrivateRepo?: boolean;
  privateFallbackAvailable?: boolean;
  prefillUrl?: string | null;
  onPrefillConsumed?: () => void;
  onDispatched: (jobIds: string[]) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'warn' | 'info') => void;
}

export function ComposerView({
  role = 'shared',
  composerTarget = 'owner',
  onComposerTargetChange,
  ownerSettings,
  state,
  onStateChange,
  appSettings,
  customPresets,
  onCreatePreset,
  onDeletePreset,
  albums,
  onRefreshAlbums,
  onAlbumCreated,
  bunkrHealth,
  seedboxHealth,
  onSeedboxHealthChange,
  telegramRecipients = [],
  telegramConfigured = false,
  onRefreshTelegramRecipients,
  onOpenSettings,
  runnerCores,
  isPrivateRepo = false,
  privateFallbackAvailable = true,
  prefillUrl,
  onPrefillConsumed,
  onDispatched,
  notify,
}: ComposerViewProps) {
  const [urlsText, setUrlsText] = useState('');
  const [cookies, setCookies] = useState('');
  const [archivePassword, setArchivePassword] = useState('');
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const [preflightProgress, setPreflightProgress] = useState<{ done: number; total: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [preflights, setPreflights] = useState<Array<PreflightItemResult & { inspectionId?: string }>>([]);
  const [overrideErrors, setOverrideErrors] = useState<Record<string, boolean>>({});
  const [selectedByUrl, setSelectedByUrl] = useState<Record<string, Set<string>>>({});
  const [customNameByUrl, setCustomNameByUrl] = useState<Record<string, string>>({});
  const [customFileNames, setCustomFileNames] = useState<Record<string, Record<string, string>>>({});
  const [editingNameKey, setEditingNameKey] = useState<string | null>(null);
  const [remoteInspections, setRemoteInspections] = useState<Record<string, InspectionResponse>>({});
  const [recheckingSeedbox, setRecheckingSeedbox] = useState(false);
  const [tgPicker, setTgPicker] = useState<
    | { kind: 'dispatch'; delivery: DeliveryMode }
    | { kind: 'inbox'; delivery: DeliveryMode; itemIds?: string[]; originSenderIds: string[] }
    | null
  >(null);
  const [refreshingTgRecs, setRefreshingTgRecs] = useState(false);

  async function handleRecheckSeedbox() {
    if (recheckingSeedbox) return;
    setRecheckingSeedbox(true);
    try {
      const res = await api.seedboxStatus();
      if (res.health) {
        onSeedboxHealthChange?.(res.health);
        notify(
          res.health.ok
            ? `${res.health.label || 'Seedbox'} is back online`
            : `${res.health.label || 'Seedbox'} still unreachable (${res.health.error || 'offline'})`,
          res.health.ok ? 'ok' : 'warn',
        );
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not reach Seedbox', 'err');
    } finally {
      setRecheckingSeedbox(false);
    }
  }
  const [urlTorrentOpts, setUrlTorrentOpts] = useState<Record<string, UrlTorrentOpts>>({});
  const [ungroupedSplitKeys, setUngroupedSplitKeys] = useState<Record<string, boolean>>({});
  const [expandedSplitCards, setExpandedSplitCards] = useState<Record<string, boolean>>({});
  const [localTorrents, setLocalTorrents] = useState<LocalTorrentEntry[]>([]);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetDesc, setNewPresetDesc] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);
  const [refreshingAlbums, setRefreshingAlbums] = useState(false);
  const [lastCheckedKey, setLastCheckedKey] = useState('');
  const [tgInbox, setTgInbox] = useState<TelegramInboxItem[]>([]);
  const [tgLoading, setTgLoading] = useState(false);
  const [tgStarting, setTgStarting] = useState(false);
  const [tgEditId, setTgEditId] = useState<string | null>(null);
  const [tgEditDraft, setTgEditDraft] = useState('');
  const isEditingShared = role === 'owner' && composerTarget === 'shared';
  const defaultVis: JobVisibility =
    role === 'owner'
      ? isEditingShared
        ? 'shared'
        : ownerSettings?.defaultDispatchVisibility || 'private'
      : 'shared';
  const [dispatchVisibility, setDispatchVisibility] = useState<JobVisibility>(defaultVis);
  const visTouchedRef = useRef(false);
  const presetDetailsRef = useRef<HTMLDetailsElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoInspectedMagnetsRef = useRef<Set<string>>(new Set());
  const preflightRunIdRef = useRef(0);

  useEffect(() => {
    visTouchedRef.current = false;
    setDispatchVisibility(defaultVis);
  }, [composerTarget, defaultVis]);

  async function refreshTgInbox(silent = true) {
    if (!silent) setTgLoading(true);
    try {
      const res = await api.telegramInbox();
      if (res.ok) setTgInbox(res.items || []);
    } catch {
      if (!silent) notify('Could not refresh Telegram Inbox', 'err');
    } finally {
      if (!silent) setTgLoading(false);
    }
  }

  useEffect(() => {
    void refreshTgInbox(true);
  }, []);

  async function handleRefreshTgRecs() {
    if (!onRefreshTelegramRecipients || refreshingTgRecs) return;
    setRefreshingTgRecs(true);
    try {
      await onRefreshTelegramRecipients();
    } finally {
      setRefreshingTgRecs(false);
    }
  }

  function handleStartTgInbox(itemIds?: string[]) {
    if (!tgInbox.length || tgStarting) return;
    const effDelivery: DeliveryMode = state.config.delivery || 'bunkr';
    if (effDelivery !== 'telegram' && state.albumMode === 'create_new' && !state.newAlbumName.trim()) {
      notify('Enter a name for the new Bunkr album first', 'err');
      return;
    }
    if (effDelivery === 'telegram' || effDelivery === 'both') {
      const targetItems = itemIds?.length ? tgInbox.filter((it) => itemIds.includes(it.id)) : tgInbox;
      const originSenderIds = Array.from(new Set(targetItems.map((it) => String(it.chat_id || '').trim()).filter(Boolean)));
      if (!telegramRecipients.length && onRefreshTelegramRecipients) {
        void handleRefreshTgRecs();
      }
      setTgPicker({ kind: 'inbox', delivery: effDelivery, itemIds, originSenderIds });
      return;
    }
    void executeStartTgInbox(itemIds, effDelivery);
  }

  async function executeStartTgInbox(itemIds?: string[], deliveryOverride?: DeliveryMode, recipientIds?: string[]) {
    if (!tgInbox.length || tgStarting) return;
    const effDelivery: DeliveryMode = deliveryOverride || state.config.delivery || 'bunkr';
    if (effDelivery !== 'telegram' && state.albumMode === 'create_new' && !state.newAlbumName.trim()) {
      notify('Enter a name for the new Bunkr album first', 'err');
      return;
    }
    setTgStarting(true);
    try {
      const selAlbum = albums.find((a) => String(a.id) === String(state.albumId));
      const allPre = [...BUILTIN_PRESETS, ...customPresets];
      const preObj = allPre.find((p) => p.id === state.presetId);
      const inboxConfig: EncoderConfig = {
        ...state.config,
        delivery: effDelivery,
        ...(effDelivery === 'telegram' || effDelivery === 'both'
          ? { telegramRecipients: recipientIds }
          : { telegramRecipients: undefined }),
      };
      const res = await api.telegramStartInbox({
        itemIds,
        presetId: state.presetId || 'custom',
        presetName: preObj?.name || 'Custom',
        config: inboxConfig,
        albumMode: state.albumMode,
        albumId: state.albumMode === 'existing' ? state.albumId : undefined,
        albumName: state.albumMode === 'existing' ? selAlbum?.name : undefined,
        albumUrl: state.albumMode === 'existing' ? selAlbum?.url : undefined,
        newAlbumName: state.albumMode === 'create_new' ? state.newAlbumName.trim() : undefined,
        newAlbumPublic: state.newAlbumPublic,
        maxParallel: Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(state.maxParallel || MAX_PARALLEL_RUNNERS))),
        cookies: cookies.trim() || undefined,
        visibility: role === 'owner' ? dispatchVisibility : 'shared',
      });
      if (res.createdAlbum) onAlbumCreated?.(res.createdAlbum);
      if (state.albumMode === 'create_new' && res.album?.id) {
        onStateChange({
          ...state,
          albumMode: 'existing',
          albumId: String(res.album.id),
          newAlbumName: '',
        });
      }
      visTouchedRef.current = false;
      setDispatchVisibility(defaultVis);
      await refreshTgInbox(true);
      notify(`Started ${res.jobIds.length} Telegram inbox job${res.jobIds.length === 1 ? '' : 's'}!`, 'ok');
      onDispatched(res.jobIds);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to start Telegram inbox', 'err');
    } finally {
      setTgStarting(false);
    }
  }

  async function handleSaveTgRename(id: string) {
    const cleanStem = tgEditDraft.trim() ? defaultStemForRename(tgEditDraft) : '';
    try {
      await api.telegramRenameItem(id, cleanStem);
      setTgInbox((prev) =>
        prev.map((it) => (it.id === id ? { ...it, custom_name: cleanStem || null } : it)),
      );
      setTgEditId(null);
      setTgEditDraft('');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rename failed', 'err');
    }
  }

  async function handleRemoveTgItem(id: string) {
    try {
      await api.telegramRemoveItem(id);
      setTgInbox((prev) => prev.filter((it) => it.id !== id));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Remove failed', 'err');
    }
  }

  async function handleClearTgInbox() {
    if (tgInbox.length > 1 && !window.confirm(`Clear all ${tgInbox.length} queued Telegram inbox items?`)) return;
    try {
      await api.telegramClearInbox();
      setTgInbox([]);
      notify('Cleared Telegram inbox', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to clear inbox', 'err');
    }
  }

  const { parsedUrls, droppedUrlCount } = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of urlsText.split(/\r?\n/)) {
      const t = raw.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      list.push(t);
    }
    const maxBatch = 200;
    return {
      parsedUrls: list.slice(0, maxBatch),
      droppedUrlCount: Math.max(0, list.length - maxBatch),
    };
  }, [urlsText]);

  useEffect(() => {
    if (!prefillUrl) return;
    const raw = prefillUrl.trim();
    if (raw.toLowerCase().startsWith('seedbox://')) {
      const m = raw.match(/^seedbox:\/\/([a-f0-9]{32,64})/i);
      onPrefillConsumed?.();
      if (m && seedboxHealth?.ok) {
        const hash = m[1].toLowerCase();
        void api
          .seedboxTorrentFiles(hash)
          .then((res) => {
            handleLoadFromSeedbox({
              torrent: res.torrent,
              files: res.files,
              alreadyDoneCount: res.already_done_count,
            });
          })
          .catch(() => {
            notify('Torrent is no longer on Seedbox — paste its .torrent or magnet to re-download', 'info');
          });
      } else {
        notify('Seedbox is unavailable for this torrent — paste its .torrent or magnet instead', 'info');
      }
      return;
    }
    setUrlsText(prefillUrl);
    onPrefillConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillUrl, onPrefillConsumed]);

  // Smart auto-preflight after URL list changes (free Cloudflare Worker check!)
  useEffect(() => {
    if (!parsedUrls.length) {
      preflightRunIdRef.current += 1;
      setChecking(false);
      setPreflightProgress(null);
      setPreflights([]);
      setUngroupedSplitKeys({});
      setExpandedSplitCards({});
      setLastCheckedKey('');
      autoInspectedMagnetsRef.current.clear();
      return;
    }
    const key = parsedUrls.join('\n') + '|' + state.config.sourceOverride;
    if (key === lastCheckedKey) return;
    const timer = setTimeout(() => {
      void runPreflight(parsedUrls, true);
    }, 1100);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedUrls, state.config.sourceOverride]);

  // Poll any active remote inspections (magnet DHT / yt-dlp playlist)
  useEffect(() => {
    const pending = Object.entries(remoteInspections).filter(
      ([, v]) => Boolean(v.id) && (v.status === 'queued' || v.status === 'running'),
    );
    if (!pending.length) return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      for (const [url, insp] of pending) {
        try {
          const res = await api.getInspection(insp.id);
          const next = res.inspection;
          setRemoteInspections((prev) => ({ ...prev, [url]: next }));
          if (next.status === 'ready') {
            applyReadyInspection(url, next);
            const doneNote = next.already_done_count ? ` · ${next.already_done_count} already done` : '';
            notify(`Inspected "${next.title}" · ${next.files.length} file(s)${doneNote}`, 'ok');
          } else if (next.status === 'failed') {
            notify(next.error_message || 'Remote inspect failed', 'err');
          }
        } catch {
          // keep polling
        }
      }
    }, 4500);
    return () => clearInterval(timer);
  }, [remoteInspections, notify]);

  const seedboxOk = Boolean(seedboxHealth?.ok);
  const seedboxLabel = seedboxHealth?.label || 'Seedbox';
  const seedboxSafeFree = seedboxOk ? (seedboxHealth?.effectiveFreeBytes ?? seedboxHealth?.freeDiskBytes ?? 0) : 0;

  function chooseInitialTorrentSelection(files: InspectedFileItem[]): Set<string> {
    const hasProg = files.some((f) => typeof f.progress === 'number');
    let base = files;
    if (hasProg) {
      const onBox = files.filter(
        (f) =>
          typeof f.progress === 'number' &&
          (f.progress >= 0.999 || (typeof f.seedboxPriority === 'number' ? f.seedboxPriority > 0 : f.progress > 0)),
      );
      if (onBox.length > 0 && onBox.length < files.length) {
        base = onBox;
      }
    }
    const splitRes = groupSplitArchiveItems(
      base,
      (f) => f.path || f.relPath || f.name,
      (f) => f.sizeBytes,
    );
    const completeSplitFiles = new Set<InspectedFileItem>();
    for (const sg of splitRes.groups) {
      if (sg.complete) {
        for (const sf of sg.items) completeSplitFiles.add(sf);
      }
    }
    const vidsOrSplits = base.filter((f) => f.isVideo || completeSplitFiles.has(f));
    const pool = vidsOrSplits.length ? vidsOrSplits : base;
    const fresh = pool.filter((f) => f.history?.status !== 'completed' && f.history?.status !== 'active');
    return new Set(fresh.map((f) => f.id));
  }

  function calcExtraSeedboxBytes(
    files: InspectedFileItem[] | undefined,
    sel: Set<string> | undefined,
    onBox: boolean,
    fallbackTotal: number,
  ): { totalRemainingBytes: number; newDiskBytes: number } {
    if (files && sel) {
      if (!onBox) {
        const tot = files.filter((f) => sel.has(f.id)).reduce((a, f) => a + (f.sizeBytes || 0), 0);
        return { totalRemainingBytes: tot, newDiskBytes: tot };
      }
      const hasProg = files.some((f) => typeof f.progress === 'number');
      if (!hasProg) return { totalRemainingBytes: 0, newDiskBytes: 0 };
      let totalRemainingBytes = 0;
      let newDiskBytes = 0;
      for (const f of files) {
        if (!sel.has(f.id)) continue;
        const sz = f.sizeBytes || 0;
        const prog = Math.max(0, Math.min(1, typeof f.progress === 'number' ? f.progress : 0));
        if (prog >= 0.999) continue;
        const rem = Math.round(sz * (1 - prog));
        totalRemainingBytes += rem;
        // Files already priority>0 are already deducted inside qBittorrent's amount_left / effectiveFreeBytes
        if ((f.seedboxPriority ?? 0) === 0) {
          newDiskBytes += rem;
        }
      }
      return { totalRemainingBytes, newDiskBytes };
    }
    const fallback = onBox ? 0 : Math.max(0, fallbackTotal || 0);
    return { totalRemainingBytes: fallback, newDiskBytes: fallback };
  }

  function applyReadyInspection(url: string, next: InspectionResponse) {
    const freshSet = chooseInitialTorrentSelection(next.files);
    setSelectedByUrl((prev) => ({ ...prev, [url]: freshSet }));
    setUrlTorrentOpts((prev) => {
      const cur = prev[url];
      if (cur?.packModeManual) return prev;
      const nextPack = chooseDefaultTorrentPackMode(next.files, freshSet, {
        noCompress: cur?.noCompress,
        isPrivate: Boolean(next.is_private),
        useSeedbox: cur?.engine ? cur.engine === 'seedbox' : seedboxOk,
        isPublicRepo: !isPrivateRepo,
      });
      return {
        ...prev,
        [url]: {
          noCompress: cur?.noCompress ?? false,
          bundleNonVideo: cur?.bundleNonVideo ?? false,
          packZip: cur?.packZip ?? isDiscFolderTorrent(next.files),
          packZipManual: cur?.packZipManual,
          packMode: nextPack,
          engine: cur?.engine,
          engineManual: cur?.engineManual,
          cleanup: cur?.cleanup,
          cleanupManual: cur?.cleanupManual,
        },
      };
    });
  }

  function handleLoadFromSeedbox(payload: {
    torrent: SeedboxTorrentSummary;
    files: InspectedFileItem[];
    alreadyDoneCount: number;
  }) {
    const { torrent, files, alreadyDoneCount } = payload;
    const id = `sb_${torrent.hash}`;
    const initialSel = chooseInitialTorrentSelection(files);
    const onBoxCnt = files.filter(
      (f) =>
        typeof f.progress === 'number' &&
        (f.progress >= 0.999 || (typeof f.seedboxPriority === 'number' ? f.seedboxPriority > 0 : f.progress > 0)),
    ).length;
    const isPartial = onBoxCnt > 0 && onBoxCnt < files.length;
    const defaultPack = chooseDefaultTorrentPackMode(files, initialSel, {
      isPrivate: Boolean(torrent.isPrivate),
      noCompress: false,
      useSeedbox: true,
      isPublicRepo: !isPrivateRepo,
    });
    const sbMatch: SeedboxMatchInfo = {
      hash: torrent.hash,
      name: torrent.name,
      progress: torrent.progress,
      state: torrent.state,
      sizeBytes: torrent.sizeBytes,
      isPrivate: torrent.isPrivate,
      isSquashOwned: torrent.isSquashOwned,
    };
    setLocalTorrents((prev) => {
      if (prev.some((x) => x.infoHash === torrent.hash || x.id === id)) return prev;
      return [
        ...prev,
        {
          id,
          title: torrent.name,
          sourceUrl: `seedbox://${torrent.hash}/${encodeURIComponent(torrent.name)}`,
          totalSizeBytes: torrent.totalSizeBytes || torrent.sizeBytes || 0,
          infoHash: torrent.hash,
          alreadyDoneCount,
          isPrivate: torrent.isPrivate,
          trackerTier: torrent.trackerTier || (torrent.isPrivate ? 'private' : 'public'),
          trackerLabel: torrent.trackerLabel ?? null,
          fromSeedbox: true,
          seedboxMatch: sbMatch,
          files,
          selectedIds: initialSel,
          noCompress: false,
          bundleNonVideo: false,
          packZip: isDiscFolderTorrent(files),
          packMode: defaultPack,
          engine: 'seedbox',
          engineManual: true,
          cleanup: 'keep_seeding',
          cleanupManual: true,
        },
      ];
    });
    const partNote = isPartial ? `${onBoxCnt} on box / ${files.length} total` : `${files.length} files`;
    const doneSuffix = alreadyDoneCount > 0 ? ` · ${alreadyDoneCount} already done` : '';
    notify(`Loaded "${torrent.name}" from ${seedboxLabel} (${partNote}${doneSuffix})`, 'ok');
  }

  // Auto-inspect pasted magnets via Giga-Rapid (0 GitHub Actions runs, 0 B downloaded) whenever Seedbox is online!
  useEffect(() => {
    if (!seedboxOk) return;
    for (const pf of preflights) {
      if (pf.sourceType !== 'magnet' || pf.status === 'error' || !pf.needsRemoteInspect) continue;
      if (remoteInspections[pf.normalizedUrl] || autoInspectedMagnetsRef.current.has(pf.normalizedUrl)) continue;
      autoInspectedMagnetsRef.current.add(pf.normalizedUrl);
      void triggerRemoteInspect(pf.normalizedUrl, 'magnet', true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preflights, seedboxOk]);

  const allPresets = useMemo(() => [...BUILTIN_PRESETS, ...customPresets], [customPresets]);
  const activePreset = useMemo(() => allPresets.find((p) => p.id === state.presetId), [allPresets, state.presetId]);

  function updateConfig(patch: Partial<EncoderConfig>) {
    const nextConfig: EncoderConfig = { ...state.config, ...patch };
    const touchesEncoding = Object.keys(patch).some((k) => PRESET_ENCODING_KEY_SET.has(k));
    if (!touchesEncoding) {
      onStateChange({
        ...state,
        config: nextConfig,
      });
      return;
    }
    const matched = allPresets.find((p) => encodingMatchesPreset(nextConfig, p.config));
    onStateChange({
      ...state,
      presetId: matched ? matched.id : 'custom',
      config: nextConfig,
    });
  }

  function applyPreset(p: PresetDefinition) {
    const nextConfig: EncoderConfig = { ...state.config };
    for (const k of PRESET_ENCODING_KEYS) {
      (nextConfig as unknown as Record<string, unknown>)[k] = p.config[k];
    }
    onStateChange({
      ...state,
      presetId: p.id,
      config: nextConfig,
    });
  }

  async function runPreflight(urls = parsedUrls, silent = false) {
    if (!urls.length) return;
    const runId = ++preflightRunIdRef.current;
    const CHUNK_SIZE = 10;
    const isLarge = urls.length > CHUNK_SIZE;
    setChecking(true);
    setPreflightProgress(isLarge ? { done: 0, total: urls.length } : null);
    setLastCheckedKey(urls.join('\n') + '|' + state.config.sourceOverride);
    if (isLarge) {
      // Keep any already-checked items that are still in the URL list while new chunks stream in
      const urlSet = new Set(urls);
      setPreflights((prev) => prev.filter((p) => urlSet.has(p.url) || urlSet.has(p.normalizedUrl)));
    }

    const accumulated: Array<PreflightItemResult & { inspectionId?: string }> = [];
    let failedChunks = 0;

    try {
      for (let offset = 0; offset < urls.length; offset += CHUNK_SIZE) {
        if (preflightRunIdRef.current !== runId) return;
        const slice = urls.slice(offset, offset + CHUNK_SIZE);
        try {
          const res = await api.preflight({
            urls: slice,
            referer: state.config.referer || undefined,
            userAgent: state.config.userAgent || undefined,
            cookie: cookies && !cookies.includes('\t') ? cookies : undefined,
            sourceOverride: state.config.sourceOverride,
            skipHealthCheck: offset > 0,
          });
          if (preflightRunIdRef.current !== runId) return;
          accumulated.push(...res.items);
          setPreflights([...accumulated]);
          // Pre-select video files automatically for any parsed torrent/Gofile/Pixeldrain/Bunkr album
          setSelectedByUrl((prev) => {
            const next = { ...prev };
            for (const it of res.items) {
              if (it.files?.length && !next[it.normalizedUrl]) {
                next[it.normalizedUrl] = chooseInitialTorrentSelection(it.files);
              }
            }
            return next;
          });
        } catch (chunkErr) {
          failedChunks += 1;
          if (!isLarge) throw chunkErr;
        }
        if (isLarge && preflightRunIdRef.current === runId) {
          setPreflightProgress({ done: Math.min(urls.length, offset + slice.length), total: urls.length });
        }
      }
      if (preflightRunIdRef.current !== runId) return;
      if (!silent) {
        const okCount = accumulated.filter((i) => i.status === 'ready').length;
        const warnNote = failedChunks > 0 ? ` (${failedChunks} batch error${failedChunks === 1 ? '' : 's'})` : '';
        notify(`Checked ${accumulated.length} link(s): ${okCount} verified ready${warnNote}`, failedChunks > 0 ? 'warn' : 'info');
      }
    } catch (err) {
      if (preflightRunIdRef.current === runId && !silent) {
        notify(err instanceof Error ? err.message : 'Pre-flight check failed', 'err');
      }
    } finally {
      if (preflightRunIdRef.current === runId) {
        setChecking(false);
        setPreflightProgress(null);
      }
    }
  }

  async function handleTorrentFiles(fileList: FileList | File[] | null) {
    if (!fileList?.length) return;
    for (const file of Array.from(fileList)) {
      if (!file.name.toLowerCase().endsWith('.torrent') && file.type !== 'application/x-bittorrent') {
        notify(`Skipped "${file.name}" — only .torrent files can be added here`, 'err');
        continue;
      }
      try {
        const res = await api.uploadTorrentFile(file);
        const insp = res.inspection;
        const initialSel = chooseInitialTorrentSelection(insp.files);
        const isPriv = Boolean(insp.is_private);
        const defaultPack = chooseDefaultTorrentPackMode(insp.files, initialSel, {
          isPrivate: isPriv,
          noCompress: false,
          useSeedbox: seedboxOk,
          isPublicRepo: !isPrivateRepo,
        });
        const doneCount = insp.already_done_count ?? insp.files.filter((f) => f.history?.status === 'completed').length;
        setLocalTorrents((prev) => [
          ...prev,
          {
            id: insp.id,
            title: insp.title,
            sourceUrl: insp.source_url,
            totalSizeBytes: insp.total_size_bytes || 0,
            infoHash: insp.info_hash ?? null,
            alreadyDoneCount: doneCount,
            isPrivate: isPriv,
            trackerTier: insp.tracker_tier || (isPriv ? 'private' : 'public'),
            trackerLabel: insp.tracker_label ?? null,
            trackerCount: insp.tracker_count,
            isV2Only: Boolean(insp.is_v2_only),
            seedboxMatch: insp.seedbox_match ?? null,
            files: insp.files,
            selectedIds: initialSel,
            noCompress: false,
            bundleNonVideo: false,
            packZip: isDiscFolderTorrent(insp.files),
            packMode: defaultPack,
            cleanup: isPriv ? appSettings.seedboxDefaultPrivateCleanup : appSettings.seedboxDefaultPublicCleanup,
          },
        ]);
        const doneSuffix = doneCount > 0 ? ` · ${doneCount} already done` : '';
        const sbNote = insp.seedbox_match ? ` · On ${seedboxLabel}` : '';
        notify(
          `Loaded "${insp.title}" (${insp.files.length} ${insp.files.length === 1 ? 'file' : 'files'}${doneSuffix}${sbNote})`,
          'ok',
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not parse .torrent file', 'err');
      }
    }
  }

  async function triggerRemoteInspect(url: string, sourceType: SourceType, silentStart = false) {
    const viaSb = seedboxOk && sourceType === 'magnet';
    // Show immediate live spinner while Giga-Rapid resolves magnet metadata (~3-8s, 0 Actions runs)
    setRemoteInspections((prev) => ({
      ...prev,
      [url]: {
        id: '',
        source_url: url,
        source_type: sourceType,
        title: viaSb ? `Fetching file list on ${seedboxLabel}…` : 'Resolving metadata…',
        status: 'running',
        files: [],
      },
    }));
    try {
      const res = await api.startRemoteInspect({
        url,
        sourceType,
        referer: state.config.referer || undefined,
        userAgent: state.config.userAgent || undefined,
        cookies: cookies.trim() || undefined,
      });
      if (res.status === 'ready' && res.inspection) {
        setRemoteInspections((prev) => ({ ...prev, [url]: res.inspection! }));
        applyReadyInspection(url, res.inspection);
        const doneNote = res.inspection.already_done_count ? ` · ${res.inspection.already_done_count} already done` : '';
        notify(`Loaded "${res.inspection.title}" via ${seedboxLabel} · ${res.inspection.files.length} file(s)${doneNote}`, 'ok');
        return;
      }
      setRemoteInspections((prev) => ({
        ...prev,
        [url]: {
          id: res.id,
          source_url: url,
          source_type: sourceType,
          title: res.via === 'seedbox' ? `Fetching file list on ${seedboxLabel}…` : 'Resolving metadata…',
          status: res.status === 'running' ? 'running' : 'queued',
          files: [],
        },
      }));
      if (!silentStart) {
        notify(
          res.via === 'seedbox'
            ? `Fetching magnet metadata via ${seedboxLabel}…`
            : 'Remote inspect started (~20–60s)',
          'info',
        );
      }
    } catch (err) {
      setRemoteInspections((prev) => {
        const next = { ...prev };
        delete next[url];
        return next;
      });
      if (!silentStart) {
        notify(err instanceof Error ? err.message : 'Failed to inspect metadata', 'err');
      }
    }
  }

  function extractPastedTorrents(dt: DataTransfer | null): File[] {
    if (!dt) return [];
    const out: File[] = [];
    const seen = new Set<string>();
    const pushIfTorrent = (f: File | null) => {
      if (!f) return;
      const isTor = f.name.toLowerCase().endsWith('.torrent') || f.type === 'application/x-bittorrent';
      const key = `${f.name}:${f.size}:${f.lastModified}`;
      if (isTor && !seen.has(key)) {
        seen.add(key);
        out.push(f);
      }
    };
    if (dt.files?.length) {
      for (const f of Array.from(dt.files)) pushIfTorrent(f);
    }
    if (dt.items?.length) {
      for (const item of Array.from(dt.items)) {
        if (item.kind === 'file') pushIfTorrent(item.getAsFile());
      }
    }
    return out;
  }

  function handleTextareaPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const pastedTorrents = extractPastedTorrents(e.clipboardData);
    if (pastedTorrents.length > 0) {
      e.preventDefault();
      void handleTorrentFiles(pastedTorrents);
    }
  }

  // Also allow Ctrl+V pasting a copied .torrent file anywhere on the Compose view
  useEffect(() => {
    const onGlobalPaste = (e: globalThis.ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.id === 'source-urls') return; // handled by textarea onPaste
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      const pastedTorrents = extractPastedTorrents(e.clipboardData);
      if (pastedTorrents.length > 0) {
        e.preventDefault();
        void handleTorrentFiles(pastedTorrents);
      }
    };
    window.addEventListener('paste', onGlobalPaste);
    return () => window.removeEventListener('paste', onGlobalPaste);
  });

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleTorrentFiles(e.dataTransfer.files);
    }
  }

  function updateLocalTorrent(tid: string, patch: Partial<LocalTorrentEntry>) {
    setLocalTorrents((prev) => prev.map((t) => (t.id === tid ? { ...t, ...patch } : t)));
  }

  function getUrlTorrentOpts(url: string): UrlTorrentOpts {
    const defMode: TorrentPackMode = seedboxOk || !isPrivateRepo ? 'parallel' : 'balanced';
    return urlTorrentOpts[url] || { noCompress: false, bundleNonVideo: false, packZip: false, packMode: defMode };
  }

  function updateUrlTorrentOpts(url: string, patch: Partial<UrlTorrentOpts>) {
    const defMode: TorrentPackMode = seedboxOk || !isPrivateRepo ? 'parallel' : 'balanced';
    setUrlTorrentOpts((prev) => ({
      ...prev,
      [url]: { ...(prev[url] || { noCompress: false, bundleNonVideo: false, packZip: false, packMode: defMode }), ...patch },
    }));
  }

  function setFileCustomName(scopeKey: string, fileId: string, rawVal: string) {
    setCustomFileNames((prev) => {
      const cur = { ...(prev[scopeKey] || {}) };
      if (rawVal) {
        cur[fileId] = rawVal;
      } else {
        delete cur[fileId];
      }
      if (Object.keys(cur).length === 0) {
        const next = { ...prev };
        delete next[scopeKey];
        return next;
      }
      return { ...prev, [scopeKey]: cur };
    });
  }

  function resetScopeFileNames(scopeKey: string) {
    setCustomFileNames((prev) => {
      if (!prev[scopeKey]) return prev;
      const next = { ...prev };
      delete next[scopeKey];
      return next;
    });
  }

  function defaultStemForRename(name: string): string {
    const trimmed = name.trim();
    const dot = trimmed.lastIndexOf('.');
    if (dot > 0) {
      const ext = trimmed.slice(dot).toLowerCase();
      if (/^\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mts|mpg|mpeg|m4a|opus|ogg|flac|mp3|wav|aac|zip|7z|rar)$/.test(ext)) {
        return trimmed.slice(0, dot);
      }
    }
    return trimmed;
  }

  function extractKnownExt(name: string): string {
    const trimmed = name.trim();
    const dot = trimmed.lastIndexOf('.');
    if (dot > 0) {
      const ext = trimmed.slice(dot).toLowerCase();
      if (/^\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mts|mpg|mpeg|m4a|opus|ogg|flac|mp3|wav|aac|zip|7z|rar|jpg|jpeg|png|webp)$/.test(ext)) {
        return ext;
      }
    }
    return '';
  }

  // Cumulative Seedbox space allocation across all queued torrents (prevents overcommitting 125 GiB disk!)
  const seedboxDecisions = useMemo(() => {
    const out: Record<
      string,
      {
        engine: TorrentDownloadEngine;
        reason: string | null;
        cleanup: SeedboxCleanupPolicy;
        extraDownloadBytes: number;
        spaceError: string | null;
      }
    > = {};
    let freeRemaining = seedboxSafeFree;
    const pfMap = new Map(preflights.map((p) => [p.normalizedUrl, p]));

    for (const url of parsedUrls) {
      const pf = pfMap.get(url);
      const rem = remoteInspections[url];
      const baseType: SourceType = pf?.sourceType || rem?.source_type || 'auto';
      if (baseType !== 'torrent' && baseType !== 'magnet') continue;
      const uo = urlTorrentOpts[url];
      const files = rem?.status === 'ready' ? rem.files : pf?.files;
      const sel = selectedByUrl[url];
      const onBox = Boolean(rem?.seedbox_match || pf?.seedboxMatch);
      const { totalRemainingBytes, newDiskBytes } = calcExtraSeedboxBytes(
        files,
        sel,
        onBox,
        pf?.sizeBytes ?? rem?.total_size_bytes ?? 0,
      );
      const isPriv = Boolean(rem?.is_private || pf?.isPrivate);
      const defaultClean: SeedboxCleanupPolicy = onBox
        ? 'keep_seeding'
        : isPriv
          ? appSettings.seedboxDefaultPrivateCleanup
          : appSettings.seedboxDefaultPublicCleanup;
      const cleanup = uo?.cleanupManual && uo.cleanup ? uo.cleanup : defaultClean;

      if (!seedboxOk) {
        out[`url::${url}`] = { engine: 'runner', reason: null, cleanup, extraDownloadBytes: 0, spaceError: null };
        continue;
      }
      if (uo?.engineManual && uo.engine) {
        const spaceErr =
          uo.engine === 'seedbox' && newDiskBytes > freeRemaining
            ? `Needs +${fmtBytes(newDiskBytes, 1)} new download, exceeding ${seedboxLabel}'s ${fmtBytes(freeRemaining, 1)} safe free space.`
            : null;
        if (uo.engine === 'seedbox' && newDiskBytes > 0 && !spaceErr) freeRemaining = Math.max(0, freeRemaining - newDiskBytes);
        out[`url::${url}`] = {
          engine: uo.engine,
          reason: null,
          cleanup,
          extraDownloadBytes: totalRemainingBytes,
          spaceError: spaceErr,
        };
        continue;
      }
      if (newDiskBytes <= 0 || newDiskBytes <= freeRemaining) {
        if (newDiskBytes > 0) freeRemaining = Math.max(0, freeRemaining - newDiskBytes);
        out[`url::${url}`] = {
          engine: 'seedbox',
          reason: null,
          cleanup,
          extraDownloadBytes: totalRemainingBytes,
          spaceError: null,
        };
      } else {
        out[`url::${url}`] = {
          engine: 'runner',
          reason: `Needs +${fmtBytes(newDiskBytes, 1)} > ${fmtBytes(freeRemaining, 1)} free`,
          cleanup,
          extraDownloadBytes: totalRemainingBytes,
          spaceError: null,
        };
      }
    }

    for (const lt of localTorrents) {
      const onBox = Boolean(lt.fromSeedbox || lt.seedboxMatch);
      const { totalRemainingBytes, newDiskBytes } = calcExtraSeedboxBytes(lt.files, lt.selectedIds, onBox, lt.totalSizeBytes);
      const defaultClean: SeedboxCleanupPolicy = onBox
        ? 'keep_seeding'
        : lt.isPrivate
          ? appSettings.seedboxDefaultPrivateCleanup
          : appSettings.seedboxDefaultPublicCleanup;
      const cleanup = lt.cleanupManual && lt.cleanup ? lt.cleanup : defaultClean;

      if (lt.fromSeedbox) {
        const spaceErr =
          newDiskBytes > freeRemaining
            ? `Selected non-downloaded files need +${fmtBytes(newDiskBytes, 1)}, exceeding ${seedboxLabel}'s ${fmtBytes(freeRemaining, 1)} safe free space — deselect un-downloaded files.`
            : null;
        if (newDiskBytes > 0 && !spaceErr) freeRemaining = Math.max(0, freeRemaining - newDiskBytes);
        out[`lt::${lt.id}`] = {
          engine: 'seedbox',
          reason: null,
          cleanup: 'keep_seeding',
          extraDownloadBytes: totalRemainingBytes,
          spaceError: spaceErr,
        };
        continue;
      }
      if (!seedboxOk) {
        out[`lt::${lt.id}`] = { engine: 'runner', reason: null, cleanup, extraDownloadBytes: 0, spaceError: null };
        continue;
      }
      if (lt.engineManual && lt.engine) {
        const spaceErr =
          lt.engine === 'seedbox' && newDiskBytes > freeRemaining
            ? `Needs +${fmtBytes(newDiskBytes, 1)} new download, exceeding ${seedboxLabel}'s ${fmtBytes(freeRemaining, 1)} safe free space — deselect files or switch to Runner.`
            : null;
        if (lt.engine === 'seedbox' && newDiskBytes > 0 && !spaceErr) freeRemaining = Math.max(0, freeRemaining - newDiskBytes);
        out[`lt::${lt.id}`] = {
          engine: lt.engine,
          reason: null,
          cleanup,
          extraDownloadBytes: totalRemainingBytes,
          spaceError: spaceErr,
        };
        continue;
      }
      if (newDiskBytes <= 0 || newDiskBytes <= freeRemaining) {
        if (newDiskBytes > 0) freeRemaining = Math.max(0, freeRemaining - newDiskBytes);
        out[`lt::${lt.id}`] = {
          engine: 'seedbox',
          reason: null,
          cleanup,
          extraDownloadBytes: totalRemainingBytes,
          spaceError: null,
        };
      } else {
        out[`lt::${lt.id}`] = {
          engine: 'runner',
          reason: `Needs +${fmtBytes(newDiskBytes, 1)} > ${fmtBytes(freeRemaining, 1)} free`,
          cleanup,
          extraDownloadBytes: totalRemainingBytes,
          spaceError: null,
        };
      }
    }
    return out;
  }, [
    parsedUrls,
    preflights,
    remoteInspections,
    urlTorrentOpts,
    selectedByUrl,
    localTorrents,
    seedboxOk,
    seedboxLabel,
    seedboxSafeFree,
    appSettings.seedboxDefaultPrivateCleanup,
    appSettings.seedboxDefaultPublicCleanup,
  ]);

  const loadedSeedboxHashes = useMemo(() => {
    const s = new Set<string>();
    for (const lt of localTorrents) {
      if (lt.infoHash) s.add(lt.infoHash.toLowerCase());
      if (lt.seedboxMatch?.hash) s.add(lt.seedboxMatch.hash.toLowerCase());
    }
    return s;
  }, [localTorrents]);

  const pastedSplitAnalysis = useMemo(() => {
    const candidates = preflights.filter((pf) => {
      const rem = remoteInspections[pf.normalizedUrl];
      const pickerFiles = rem?.status === 'ready' ? rem.files : pf.files;
      return !(pickerFiles && pickerFiles.length > 0) && pf.status !== 'error' && Boolean(pf.filename);
    });
    const raw = groupSplitArchiveItems(
      candidates,
      (pf) => pf.filename || '',
      (pf) => pf.sizeBytes,
    );
    const activeGroups = raw.groups.filter((g) => !ungroupedSplitKeys[g.key]);
    const urlToActiveGroup = new Map<string, (typeof activeGroups)[number]>();
    for (const g of activeGroups) {
      for (const it of g.items) urlToActiveGroup.set(it.normalizedUrl, g);
    }
    const urlToUngroupedGroup = new Map<string, (typeof raw.groups)[number]>();
    for (const g of raw.groups) {
      if (ungroupedSplitKeys[g.key]) {
        for (const it of g.items) urlToUngroupedGroup.set(it.normalizedUrl, g);
      }
    }
    const orphanByUrl = new Map<string, { formatLabel: string; displayName: string; partLabel: string; warning: string }>();
    for (const [pf, info] of raw.orphans.entries()) {
      orphanByUrl.set(pf.normalizedUrl, info);
    }
    return { activeGroups, urlToActiveGroup, urlToUngroupedGroup, orphanByUrl };
  }, [preflights, remoteInspections, ungroupedSplitKeys]);

  // Build final dispatch items
  const dispatchItems = useMemo(() => {
    const out: Array<{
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
      torrentEngine?: TorrentDownloadEngine;
      seedboxHash?: string;
      seedboxCleanup?: SeedboxCleanupPolicy;
      seedboxRatioLimit?: number | null;
      seedboxSelectedPaths?: string[];
      torrentIsPrivate?: boolean;
      torrentTrackerTier?: TorrentTrackerTier;
    }> = [];

    const pfMap = new Map(preflights.map((p) => [p.normalizedUrl, p]));
    const handledSplitGroups = new Set<string>();

    for (const url of parsedUrls) {
      const splitGrp = pastedSplitAnalysis.urlToActiveGroup.get(url);
      if (splitGrp) {
        if (handledSplitGroups.has(splitGrp.key)) continue;
        handledSplitGroups.add(splitGrp.key);
        const estArchiveBytes = splitGrp.totalBytes ? splitGrp.totalBytes * 2.4 : 0;
        const exceedsSplitDisk = estArchiveBytes > 56 * 1024 ** 3;
        if ((!splitGrp.complete || exceedsSplitDisk) && !overrideErrors[splitGrp.key]) {
          continue;
        }
        const splitRename = (customNameByUrl[`split::${splitGrp.key}`] || '').trim();
        out.push({
          url: splitGrp.items[0].normalizedUrl,
          sourceUrls: splitGrp.items.map((p) => p.normalizedUrl),
          sourceFileNames: splitGrp.items.map((p) => p.filename || ''),
          title: splitRename || splitGrp.displayName,
          sourceType: 'archive',
          knownSizeBytes: splitGrp.totalBytes,
          customName: splitRename || undefined,
        });
        continue;
      }

      const pf = pfMap.get(url);
      const rem = remoteInspections[url];
      const baseType: SourceType = pf?.sourceType || rem?.source_type || 'auto';
      const isTorUrl = baseType === 'torrent' || baseType === 'magnet';
      const uOpts = urlTorrentOpts[url] || { noCompress: false, bundleNonVideo: false, packZip: false, packMode: 'balanced' as TorrentPackMode };
      const sbDec = seedboxDecisions[`url::${url}`];
      const effEngine: TorrentDownloadEngine = isTorUrl && sbDec ? sbDec.engine : 'runner';
      const effCleanup: SeedboxCleanupPolicy = sbDec?.cleanup || 'keep_seeding';
      const isPrivUrl = Boolean(rem?.is_private || pf?.isPrivate);
      const urlTier: TorrentTrackerTier =
        rem?.tracker_tier || pf?.trackerTier || (isPrivUrl ? 'private' : 'public');

      if (pf?.status === 'error' && !overrideErrors[url]) {
        const files = rem?.files || pf.files;
        const sel = selectedByUrl[url];
        if (files?.length && sel?.size) {
          const { maxSingleFileBytes } = packFilesIntoRunners(files, sel, undefined, {
            mode: isTorUrl ? uOpts.packMode : 'parallel',
            noCompress: isTorUrl ? uOpts.noCompress : false,
            packAllZip: isTorUrl ? uOpts.noCompress && uOpts.packZip : false,
            oneVideoPerRunner: !isTorUrl || !isPrivateRepo,
          });
          if (maxSingleFileBytes > 55 * 1024 ** 3 && effEngine !== 'seedbox') continue;
        } else {
          continue;
        }
      }
      const files = rem?.status === 'ready' ? rem.files : pf?.files;
      const sel = selectedByUrl[url];
      const baseTitle = (rem?.status === 'ready' ? rem.title : pf?.filename) || 'Video';
      const inspId = rem?.status === 'ready' ? rem.id : pf?.inspectionId;
      const scopedRenames = customFileNames[url] || {};
      const infoHash = rem?.info_hash || pf?.infoHash || rem?.seedbox_match?.hash || pf?.seedboxMatch?.hash || undefined;

      if (files?.length && sel) {
        if (sel.size === 0) continue;
        const { groups } = packFilesIntoRunners(files, sel, undefined, {
          mode: isTorUrl ? uOpts.packMode : 'parallel',
          noCompress: isTorUrl ? uOpts.noCompress : false,
          packAllZip: isTorUrl ? uOpts.noCompress && uOpts.packZip : false,
          oneVideoPerRunner: !isTorUrl || !isPrivateRepo,
        });
        for (const grp of groups) {
          const selNames = grp.files.map((gf) => gf.name);
          const selPaths = grp.files.map((gf) => gf.path || gf.relPath || gf.name);
          const torMeta = isTorUrl
            ? {
                torrentInfoHash: infoHash,
                torrentSelectedNames: selNames,
                torrentNoCompress: uOpts.noCompress,
                torrentBundleNonVideo: uOpts.bundleNonVideo,
                torrentPackZip: uOpts.noCompress && uOpts.packZip,
                torrentEngine: effEngine,
                ...(effEngine === 'seedbox'
                  ? {
                      seedboxHash: infoHash,
                      seedboxCleanup: effCleanup,
                      seedboxRatioLimit: uOpts.ratioLimit ?? null,
                      seedboxSelectedPaths: selPaths,
                      torrentIsPrivate: isPrivUrl,
                      torrentTrackerTier: urlTier,
                    }
                  : {}),
              }
            : {};
          if (grp.splitArchive) {
            const headFile = grp.files[0];
            const splitRenamed = (scopedRenames[headFile.id] || '').trim();
            const allHaveDirect = grp.files.every((gf) => Boolean(gf.directUrl));
            if (allHaveDirect) {
              out.push({
                url: headFile.directUrl!,
                sourceUrls: grp.files.map((gf) => gf.directUrl!),
                sourceFileNames: grp.files.map((gf) => gf.name),
                title: splitRenamed || grp.splitArchive.displayName,
                sourceType: 'archive',
                knownSizeBytes: grp.totalBytes,
                customName: splitRenamed || undefined,
              });
            } else {
              out.push({
                url,
                title: splitRenamed || grp.splitArchive.displayName,
                sourceType: baseType,
                selectedFiles: grp.files.length < files.length ? compressIndices(grp.files.map((f) => f.id)) : 'all',
                inspectionId: inspId,
                knownSizeBytes: grp.totalBytes,
                customName: splitRenamed || undefined,
                ...torMeta,
              });
            }
          } else if (grp.files.length === 1) {
            const f = grp.files[0];
            const renamed = (scopedRenames[f.id] || '').trim();
            if (f.directUrl) {
              out.push({
                url: f.directUrl,
                title: renamed || f.name,
                sourceType: baseType,
                knownSizeBytes: f.sizeBytes ?? null,
                customName: renamed || undefined,
              });
            } else {
              out.push({
                url,
                title: renamed || f.name,
                sourceType: baseType,
                selectedFiles: files.length === 1 ? undefined : f.id,
                inspectionId: inspId,
                knownSizeBytes: f.sizeBytes ?? null,
                customName: renamed || undefined,
                ...torMeta,
              });
            }
          } else {
            const grpRenames: Record<string, string> = {};
            for (const gf of grp.files) {
              const rn = (scopedRenames[gf.id] || '').trim();
              if (rn) {
                grpRenames[gf.name] = rn;
                if (gf.path && gf.path !== gf.name) grpRenames[gf.path] = rn;
              }
            }
            const firstLabel = (scopedRenames[grp.files[0].id] || '').trim() || grp.files[0].name;
            const label =
              grp.files.length >= 4
                ? `${baseTitle} (${grp.files.length} files)`
                : `${firstLabel} (+${grp.files.length - 1} more)`;
            out.push({
              url,
              title: label,
              sourceType: baseType,
              selectedFiles: grp.files.length < files.length ? compressIndices(grp.files.map((f) => f.id)) : 'all',
              inspectionId: inspId,
              knownSizeBytes: grp.totalBytes,
              fileNames: Object.keys(grpRenames).length > 0 ? grpRenames : undefined,
              ...torMeta,
            });
          }
        }
        continue;
      }

      const singleRename = (customNameByUrl[url] || '').trim();
      out.push({
        url,
        title: singleRename || baseTitle,
        sourceType: baseType,
        inspectionId: inspId,
        knownSizeBytes: pf?.sizeBytes ?? rem?.total_size_bytes ?? null,
        customName: singleRename || undefined,
        ...(isTorUrl
          ? {
              torrentInfoHash: infoHash,
              torrentEngine: effEngine,
              ...(effEngine === 'seedbox'
                ? {
                    seedboxHash: infoHash,
                    seedboxCleanup: effCleanup,
                    seedboxRatioLimit: uOpts.ratioLimit ?? null,
                    torrentIsPrivate: isPrivUrl,
                    torrentTrackerTier: urlTier,
                  }
                : {}),
            }
          : {}),
      });
    }

    for (const lt of localTorrents) {
      if (lt.selectedIds.size === 0) continue;
      const ltRenames = customFileNames[lt.id] || {};
      const sbDec = seedboxDecisions[`lt::${lt.id}`];
      const effEngine: TorrentDownloadEngine = lt.fromSeedbox ? 'seedbox' : (sbDec?.engine || 'runner');
      const effCleanup: SeedboxCleanupPolicy = sbDec?.cleanup || 'keep_seeding';
      const { groups } = packFilesIntoRunners(lt.files, lt.selectedIds, undefined, {
        mode: lt.packMode,
        noCompress: lt.noCompress,
        packAllZip: lt.noCompress && lt.packZip,
        oneVideoPerRunner: !isPrivateRepo,
      });
      for (const grp of groups) {
        const selNames = grp.files.map((gf) => gf.name);
        const selPaths = grp.files.map((gf) => gf.path || gf.relPath || gf.name);
        const torMeta = {
          torrentInfoHash: lt.infoHash || undefined,
          torrentSelectedNames: selNames,
          torrentNoCompress: lt.noCompress,
          torrentBundleNonVideo: lt.bundleNonVideo,
          torrentPackZip: lt.noCompress && lt.packZip,
          torrentEngine: effEngine,
          ...(effEngine === 'seedbox'
            ? {
                seedboxHash: lt.infoHash || lt.seedboxMatch?.hash || undefined,
                seedboxCleanup: effCleanup,
                seedboxRatioLimit: lt.ratioLimit ?? null,
                seedboxSelectedPaths: selPaths,
                torrentIsPrivate: Boolean(lt.isPrivate),
                torrentTrackerTier: lt.trackerTier || (lt.isPrivate ? 'private' : 'public'),
              }
            : {}),
        };
        if (grp.splitArchive) {
          const headFile = grp.files[0];
          const splitRenamed = (ltRenames[headFile.id] || '').trim();
          out.push({
            url: lt.sourceUrl,
            title: splitRenamed || grp.splitArchive.displayName,
            sourceType: 'torrent',
            selectedFiles: grp.files.length < lt.files.length ? compressIndices(grp.files.map((f) => f.id)) : 'all',
            inspectionId: lt.fromSeedbox ? undefined : lt.id,
            knownSizeBytes: grp.totalBytes ?? lt.totalSizeBytes,
            customName: splitRenamed || undefined,
            ...torMeta,
          });
        } else if (grp.files.length === 1) {
          const f = grp.files[0];
          const renamed = (ltRenames[f.id] || '').trim();
          out.push({
            url: lt.sourceUrl,
            title: renamed || f.name,
            sourceType: 'torrent',
            selectedFiles: lt.files.length > 1 ? f.id : 'all',
            inspectionId: lt.fromSeedbox ? undefined : lt.id,
            knownSizeBytes: grp.totalBytes ?? lt.totalSizeBytes,
            customName: renamed || undefined,
            ...torMeta,
          });
        } else {
          const grpRenames: Record<string, string> = {};
          for (const gf of grp.files) {
            const rn = (ltRenames[gf.id] || '').trim();
            if (rn) {
              grpRenames[gf.name] = rn;
              if (gf.path && gf.path !== gf.name) grpRenames[gf.path] = rn;
            }
          }
          const firstLabel = (ltRenames[grp.files[0].id] || '').trim() || grp.files[0].name;
          const label =
            grp.files.length >= 4
              ? `${lt.title} (${grp.files.length} files)`
              : `${firstLabel} (+${grp.files.length - 1} more)`;
          out.push({
            url: lt.sourceUrl,
            title: label,
            sourceType: 'torrent',
            selectedFiles: grp.files.length < lt.files.length ? compressIndices(grp.files.map((f) => f.id)) : 'all',
            inspectionId: lt.fromSeedbox ? undefined : lt.id,
            knownSizeBytes: grp.totalBytes ?? lt.totalSizeBytes,
            fileNames: Object.keys(grpRenames).length > 0 ? grpRenames : undefined,
            ...torMeta,
          });
        }
      }
    }
    return out;
  }, [parsedUrls, preflights, pastedSplitAnalysis, overrideErrors, remoteInspections, urlTorrentOpts, selectedByUrl, localTorrents, customNameByUrl, customFileNames, seedboxDecisions, isPrivateRepo]);

  function handleRequestDispatch(deliveryOverride?: DeliveryMode) {
    const effDelivery: DeliveryMode = deliveryOverride || state.config.delivery || 'bunkr';
    if (!dispatchItems.length) {
      notify('Add at least one valid URL or .torrent file (with ≥1 selected file).', 'err');
      return;
    }
    const sbErrEntry = Object.values(seedboxDecisions).find((d) => d.engine === 'seedbox' && d.spaceError);
    if (sbErrEntry?.spaceError) {
      notify(sbErrEntry.spaceError, 'err');
      return;
    }
    if (effDelivery !== 'telegram' && state.albumMode === 'create_new' && !state.newAlbumName.trim()) {
      notify('Enter a name for the new Bunkr album.', 'err');
      return;
    }
    if (effDelivery === 'telegram' || effDelivery === 'both') {
      if (!telegramRecipients.length && onRefreshTelegramRecipients) {
        void handleRefreshTgRecs();
      }
      setTgPicker({ kind: 'dispatch', delivery: effDelivery });
      return;
    }
    void handleDispatch('bunkr');
  }

  async function handleDispatch(deliveryOverride?: DeliveryMode, recipientIds?: string[]) {
    const effDelivery: DeliveryMode = deliveryOverride || state.config.delivery || 'bunkr';
    const dispatchConfig: EncoderConfig = {
      ...state.config,
      delivery: effDelivery,
      ...(effDelivery === 'telegram' || effDelivery === 'both'
        ? { telegramRecipients: recipientIds }
        : { telegramRecipients: undefined }),
    };
    if (!dispatchItems.length) {
      notify('Add at least one valid URL or .torrent file (with ≥1 selected file).', 'err');
      return;
    }
    const sbErrEntry = Object.values(seedboxDecisions).find((d) => d.engine === 'seedbox' && d.spaceError);
    if (sbErrEntry?.spaceError) {
      notify(sbErrEntry.spaceError, 'err');
      return;
    }
    if (effDelivery !== 'telegram' && state.albumMode === 'create_new' && !state.newAlbumName.trim()) {
      notify('Enter a name for the new Bunkr album.', 'err');
      return;
    }
    if ((effDelivery === 'telegram' || effDelivery === 'both') && (!recipientIds || recipientIds.length === 0)) {
      setTgPicker({ kind: 'dispatch', delivery: effDelivery });
      return;
    }
    setSubmitting(true);
    try {
      const chosenAlbum = albums.find((a) => String(a.id) === String(state.albumId));
      const res = await api.createJobs({
        items: dispatchItems,
        presetId: state.presetId,
        presetName: activePreset?.name || 'Custom',
        config: dispatchConfig,
        cookies: cookies.trim() || undefined,
        archivePassword: archivePassword.trim() || undefined,
        albumMode: state.albumMode,
        albumId: chosenAlbum ? String(chosenAlbum.id) : state.albumId || undefined,
        albumName: chosenAlbum?.name,
        albumUrl: chosenAlbum?.url,
        newAlbumName: state.newAlbumName.trim() || undefined,
        newAlbumPublic: state.newAlbumPublic,
        maxParallel: Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(state.maxParallel || MAX_PARALLEL_RUNNERS))),
        visibility: role === 'owner' ? dispatchVisibility : 'shared',
      });
      if (res.createdAlbum) {
        onAlbumCreated?.(res.createdAlbum);
      } else if (state.albumMode === 'create_new' && res.album?.id) {
        onAlbumCreated?.({
          id: Number(res.album.id) || 0,
          name: res.album.name || state.newAlbumName.trim(),
          identifier: '',
          url: res.album.url || 'https://dash.bunkr.cr/dashboard',
          public: state.newAlbumPublic,
          isPrivate: role === 'owner' && dispatchVisibility === 'private',
          uploads: 0,
          size: 0,
        });
      }
      if (res.album) void onRefreshAlbums();
      if (state.albumMode === 'create_new' && res.album?.id) {
        onStateChange({
          ...state,
          albumMode: 'existing',
          albumId: String(res.album.id),
          newAlbumName: '',
        });
      }
      visTouchedRef.current = false;
      setDispatchVisibility(defaultVis);
      setUrlsText('');
      setPreflights([]);
      setLocalTorrents([]);
      setRemoteInspections({});
      setUrlTorrentOpts({});
      setSelectedByUrl({});
      setCustomNameByUrl({});
      setCustomFileNames({});
      setEditingNameKey(null);
      setOverrideErrors({});
      setUngroupedSplitKeys({});
      setExpandedSplitCards({});
      setCookies('');
      setArchivePassword('');
      if (res.warnings?.length) {
        notify(res.warnings[0], 'warn');
      }
      const defCnt = Number(res.deferredCount || 0);
      const immCnt = Math.max(0, res.jobIds.length - defCnt);
      if (defCnt > 0 && immCnt === 0) {
        notify(
          `Downloading ${defCnt} job${defCnt === 1 ? '' : 's'} on ${seedboxLabel} — GitHub runner will auto-start at 100%`,
          'ok',
        );
      } else if (defCnt > 0) {
        notify(
          `Started ${immCnt} runner${immCnt === 1 ? '' : 's'} · ${defCnt} downloading on ${seedboxLabel} first`,
          'ok',
        );
      } else {
        notify(`Dispatched ${res.jobIds.length} compression job${res.jobIds.length === 1 ? '' : 's'}!`, 'ok');
      }
      onDispatched(res.jobIds);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to dispatch job', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  function handleTextareaKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !submitting && dispatchItems.length > 0) {
      e.preventDefault();
      handleRequestDispatch(state.config.delivery || 'bunkr');
    }
  }

  async function handleSaveCustomPreset() {
    if (!newPresetName.trim()) return;
    setSavingPreset(true);
    try {
      await onCreatePreset(newPresetName.trim(), newPresetDesc.trim(), state.config);
      setSaveModalOpen(false);
      setNewPresetName('');
      setNewPresetDesc('');
    } finally {
      setSavingPreset(false);
    }
  }

  // Live 1-hour estimator readout (or actual known duration if HLS/inspect returned one)
  const knownDur = preflights.find((p) => p.durationSec && p.durationSec > 0)?.durationSec || 3600;
  const estLabelUnit = preflights.some((p) => p.durationSec && p.durationSec > 0) ? fmtDuration(knownDur) : '1 hr';
  const estBytes = estimateOutputSizeBytes(state.config, knownDur);
  const estMins = estimateEncodeMinutes(state.config, knownDur, runnerCores);
  const fitsBunkr = estBytes <= 1_950_000_000;

  return (
    <div className="stack-lg">
      {role === 'owner' && onComposerTargetChange ? (
        <div className={`owner-profile-bar${isEditingShared ? ' is-shared' : ''}`}>
          <div className="row-wrap" style={{ gap: 10 }}>
            <span className="dispatch-label mono">Editing Settings For</span>
            <div className="segmented" role="group" aria-label="Composer profile target">
              <button
                type="button"
                className={`seg-btn purple ${!isEditingShared ? 'active' : ''}`}
                aria-pressed={!isEditingShared}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={() => onComposerTargetChange('owner')}
              >
                <Lock size={11} aria-hidden="true" />
                My Composer
              </button>
              <button
                type="button"
                className={`seg-btn amber ${isEditingShared ? 'active' : ''}`}
                aria-pressed={isEditingShared}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={() => {
                  onComposerTargetChange('shared');
                  requestAnimationFrame(() => {
                    if (presetDetailsRef.current) presetDetailsRef.current.open = true;
                  });
                }}
              >
                <Users size={11} aria-hidden="true" />
                Friend&apos;s Composer (Shared)
              </button>
            </div>
          </div>
          {isEditingShared ? (
            <div className="row-wrap" style={{ gap: 8 }}>
              <span className="mono" style={{ fontSize: 11.5, color: '#fcd34d' }}>
                Changes to Preset, Encoder, Bunkr Album &amp; Parallel Runners auto-save to Shared
              </span>
              <button
                type="button"
                className="btn btn-xs"
                onClick={() => onComposerTargetChange('owner')}
              >
                Back to Mine
              </button>
            </div>
          ) : (
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
              Changes stay separate from Shared · private albums unlocked
            </span>
          )}
        </div>
      ) : null}

      {bunkrHealth && !bunkrHealth.ok ? (
        <div className="alert warn">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            <strong>Bunkr check warning:</strong> {bunkrHealth.error || 'Unavailable'}.{' '}
            {!privateFallbackAvailable
              ? 'No private fallback repo is configured — Bunkr uploads will fail if Bunkr stays offline.'
              : state.config.fallbackToRelease
                ? 'Private GitHub Release fallback is ON — finished encodes will be saved privately and auto-transferred to Bunkr once it recovers.'
                : 'Enable private GitHub Release fallback under Delivery if you want to dispatch anyway.'}
          </span>
        </div>
      ) : null}

      {seedboxHealth?.configured && !seedboxHealth.ok && appSettings.seedboxEnabled !== false && (localTorrents.length > 0 || parsedUrls.some((u) => u.toLowerCase().startsWith('magnet:') || u.toLowerCase().endsWith('.torrent'))) ? (
        <div className="alert warn" style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
            <span>
              <strong>{seedboxLabel} check failed:</strong> {seedboxHealth.error || 'Temporarily unreachable'}. Re-check before starting so your torrent uses {seedboxLabel} instead of GitHub Runner.
            </span>
          </span>
          <button
            type="button"
            className="btn btn-xs"
            disabled={recheckingSeedbox}
            onClick={() => void handleRecheckSeedbox()}
          >
            <RefreshCw size={11} className={recheckingSeedbox ? 'spin' : ''} />
            {recheckingSeedbox ? 'Checking…' : `Re-check ${seedboxLabel}`}
          </button>
        </div>
      ) : null}
      {tgInbox.length > 0 ? (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">
              <Send size={14} />
              Telegram Bot Inbox
              <span className="badge cyan">{tgInbox.length} queued</span>
              {role === 'owner' ? (
                <span className={`badge ${dispatchVisibility === 'private' ? 'purple' : 'amber'}`}>
                  {dispatchVisibility === 'private' ? <Lock size={9} aria-hidden="true" /> : <Users size={9} aria-hidden="true" />}
                  {dispatchVisibility === 'private' ? 'Private' : 'Shared'}
                </span>
              ) : null}
              {tgInbox.length > 1 ? (() => {
                const savedCap = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(state.maxParallel || MAX_PARALLEL_RUNNERS)));
                const effRunners = Math.min(savedCap, tgInbox.length);
                const isCappedBelowMax = savedCap < Math.min(MAX_PARALLEL_RUNNERS, tgInbox.length);
                return (
                  <span
                    className={`badge ${isCappedBelowMax ? 'amber' : 'muted'}`}
                    style={{ cursor: 'pointer' }}
                    title={`Will launch up to ${effRunners} parallel runners (saved cap: ${savedCap}/${MAX_PARALLEL_RUNNERS}). Click to adjust Parallel Runners below.`}
                    onClick={() => document.getElementById('max-parallel')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  >
                    {effRunners}× runners
                  </span>
                );
              })() : null}
            </h2>
            <div className="row-wrap" style={{ gap: 6 }}>
              <button
                type="button"
                className="btn btn-xs"
                disabled={tgLoading || tgStarting}
                onClick={() => void refreshTgInbox(false)}
                title="Refresh items forwarded to your Telegram bot"
              >
                <RefreshCw size={11} className={tgLoading ? 'spin' : ''} /> Refresh
              </button>
              <button
                type="button"
                className="btn btn-xs"
                disabled={tgStarting}
                onClick={() => void handleClearTgInbox()}
              >
                <Trash2 size={11} /> Clear
              </button>
              <button
                type="button"
                className="btn btn-xs btn-primary"
                disabled={tgStarting}
                onClick={() => void handleStartTgInbox()}
                title={`Dispatch all queued Telegram items using the preset, encoder tabs, Bunkr album & Parallel Runners cap (${Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(state.maxParallel || MAX_PARALLEL_RUNNERS)))}×) selected below`}
              >
                {tgStarting ? <Loader2 size={11} className="spin" /> : <Zap size={11} />}
                Start {tgInbox.length} with below settings
              </button>
            </div>
          </div>
          <div className="panel-body stack-sm">
            {tgInbox.map((it) => {
              const isEd = tgEditId === it.id;
              const origExt = extractKnownExt(it.title);
              const stemPlaceholder = defaultStemForRename(it.title);
              return (
                <div key={it.id} className="pf-item" style={{ padding: '7px 10px' }}>
                  <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="row-wrap" style={{ gap: 5 }}>
                        <span className="badge">{sourceLabel(it.source_type)}</span>
                        {it.sender_label ? <span className="badge cyan">{it.sender_label}</span> : null}
                        {it.size_bytes ? <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)' }}>{fmtBytes(it.size_bytes)}</span> : null}
                        {it.duration_sec ? <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>{fmtDuration(it.duration_sec)}</span> : null}
                        {it.is_duplicate ? <span className="badge amber">duplicate</span> : null}
                      </div>
                      {isEd ? (
                        <div className="row" style={{ gap: 5, marginTop: 4 }}>
                          <input
                            type="text"
                            className="input mono"
                            style={{ height: 26, fontSize: 11.5, flex: 1 }}
                            value={tgEditDraft}
                            placeholder={stemPlaceholder}
                            aria-label={`Rename ${it.title}`}
                            autoFocus
                            onChange={(e) => setTgEditDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveTgRename(it.id);
                              if (e.key === 'Escape') setTgEditId(null);
                            }}
                          />
                          {origExt ? (
                            <span
                              className="badge"
                              style={{ flexShrink: 0 }}
                              title="File extension stays locked while renaming the filename stem"
                            >
                              {origExt}
                            </span>
                          ) : null}
                          <button type="button" className="btn btn-xs btn-primary" onClick={() => void handleSaveTgRename(it.id)}>
                            <Check size={11} />
                          </button>
                          <button type="button" className="btn btn-xs" onClick={() => setTgEditId(null)}>
                            <X size={11} />
                          </button>
                        </div>
                      ) : (
                        <div className="mono" style={{ fontSize: 12, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={it.title}>
                          {it.custom_name ? (
                            <>
                              <strong>{defaultStemForRename(it.custom_name)}</strong>{' '}
                              <span style={{ color: 'var(--text-3)', fontSize: 11 }}>({it.title})</span>
                            </>
                          ) : (
                            it.title
                          )}
                        </div>
                      )}
                    </div>
                    {!isEd ? (
                      <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                        <button
                          type="button"
                          className="btn btn-xs"
                          title="Rename output file (stem only — extension stays locked)"
                          onClick={() => {
                            setTgEditId(it.id);
                            setTgEditDraft(it.custom_name ? defaultStemForRename(it.custom_name) : stemPlaceholder);
                          }}
                        >
                          <Pencil size={10} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs"
                          disabled={tgStarting}
                          title="Start this item only"
                          onClick={() => void handleStartTgInbox([it.id])}
                        >
                          <Zap size={10} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-xs btn-ghost"
                          title="Remove from inbox"
                          onClick={() => void handleRemoveTgItem(it.id)}
                        >
                          <X size={11} />
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
              Uses your preset, encoder settings, destination ({state.config.delivery || 'bunkr'}), and Bunkr album below — or tap Start right inside Telegram.
            </div>
          </div>
        </section>
      ) : null}

      {/* 0b. FROM SEEDBOX PICKER (strictly hidden whenever Seedbox is unconfigured or offline) */}
      {seedboxOk && seedboxHealth ? (
        <>
          {seedboxHealth.cycleQuotaBytes &&
          typeof seedboxHealth.cycleUpBytes === 'number' &&
          seedboxHealth.cycleUpBytes / seedboxHealth.cycleQuotaBytes >= 0.88 ? (
            <div className="alert warn" style={{ padding: '8px 12px', fontSize: 12 }}>
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <strong>{seedboxLabel} monthly upload at {Math.round((seedboxHealth.cycleUpBytes / seedboxHealth.cycleQuotaBytes) * 100)}%</strong>{' '}
                ({fmtBytes(seedboxHealth.cycleUpBytes, 1)} / {fmtBytes(seedboxHealth.cycleQuotaBytes, 0)}).
                Public torrents use No-Seed + upload caps automatically; lower seeding ratios or pause heavy seeds to avoid throttling.
              </span>
            </div>
          ) : null}
          <SeedboxPicker
            health={seedboxHealth}
            loadedHashes={loadedSeedboxHashes}
            onHealthUpdate={onSeedboxHealthChange}
            onLoadTorrent={handleLoadFromSeedbox}
            notify={notify}
          />
        </>
      ) : null}

      {/* 1. SOURCE INPUT & PRE-FLIGHT PANEL */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            <FileVideo size={14} />
            Sources
            {parsedUrls.length + localTorrents.length > 0 ? (
              <span className="badge green">{parsedUrls.length + localTorrents.length} queued</span>
            ) : null}
          </h2>
          <div className="row" style={{ gap: 6 }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".torrent"
              multiple
              hidden
              onChange={(e) => {
                void handleTorrentFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => fileInputRef.current?.click()}
              title="Parsed instantly with 0 GitHub Actions minutes"
            >
              <Upload size={13} />
              Load .torrent
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={!parsedUrls.length || checking}
              onClick={() => void runPreflight(parsedUrls, false)}
              title="Run free Cloudflare edge pre-flight check"
            >
              {checking ? <Loader2 size={13} className="spin" /> : <Search size={13} />}
              {checking
                ? preflightProgress
                  ? `Checking ${preflightProgress.done}/${preflightProgress.total}…`
                  : 'Checking…'
                : 'Check Links'}
            </button>
          </div>
        </div>

        <div className="panel-body stack-md">
          <div
            className={`dropzone-wrap ${dragging ? 'dragging' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <label htmlFor="source-urls" className="sr-only">Source URLs or Magnet URIs</label>
            <textarea
              id="source-urls"
              className="textarea url-box"
              placeholder={
                'Paste 1 or multiple URLs (one per line) — or Ctrl+V / drop a .torrent file here\n' +
                'Supports: Direct links · yt-dlp · HLS .m3u8 · Pixeldrain · Gofile · GDrive · Dropbox · MediaFire · MEGA · Bunkr · .zip/.7z/.rar · magnet:?'
              }
              value={urlsText}
              onChange={(e) => setUrlsText(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              onPaste={handleTextareaPaste}
              spellCheck={false}
            />
            {dragging ? <div className="dropzone-overlay">Drop .torrent file to parse instantly (0 Actions min)</div> : null}
          </div>

          {droppedUrlCount > 0 ? (
            <div className="alert warn" style={{ padding: '7px 10px', fontSize: 12 }}>
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span>
                Maximum 200 unique links per batch — {droppedUrlCount} extra line{droppedUrlCount === 1 ? '' : 's'} will wait for your next batch.
              </span>
            </div>
          ) : null}

          {/* Batch preflight progress / summary for large lists */}
          {preflightProgress || preflights.length > 10 ? (() => {
            const readyCnt = preflights.filter((p) => p.status === 'ready').length;
            const errCnt = preflights.filter((p) => p.status === 'error').length;
            const totalSize = preflights.reduce((a, p) => a + (p.sizeBytes || 0), 0);
            return (
              <div
                className="stack-xs"
                aria-live="polite"
                style={{
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-2)',
                }}
              >
                <div className="row-between" style={{ gap: 8, flexWrap: 'wrap', fontSize: 12 }}>
                  <span className="mono" style={{ color: 'var(--text-1)' }}>
                    {preflightProgress
                      ? `Checking links ${preflightProgress.done} / ${preflightProgress.total}…`
                      : `Checked ${preflights.length} links`}
                  </span>
                  <span className="row-wrap mono" style={{ gap: 8, fontSize: 11.5 }}>
                    <span style={{ color: 'var(--accent)' }}>{readyCnt} ready</span>
                    {errCnt > 0 ? <span style={{ color: 'var(--rose)' }}>{errCnt} failed</span> : null}
                    {totalSize > 0 ? <span style={{ color: 'var(--text-2)' }}>{fmtBytes(totalSize)} total</span> : null}
                  </span>
                </div>
                {preflightProgress ? (
                  <progress
                    className="relay-progress"
                    value={preflightProgress.done}
                    max={Math.max(1, preflightProgress.total)}
                    aria-label="Checking links progress"
                  />
                ) : null}
              </div>
            );
          })() : null}

          {/* Pre-flight status cards */}
          {preflights.length > 0 ? (
            <div
              className="stack-sm"
              style={preflights.length > 12 ? { maxHeight: 460, overflowY: 'auto', paddingRight: 4 } : undefined}
            >
              {(() => {
                const renderedSplitKeys = new Set<string>();
                return preflights.map((pf) => {
                const splitGrp = pastedSplitAnalysis.urlToActiveGroup.get(pf.normalizedUrl);
                if (splitGrp) {
                  if (renderedSplitKeys.has(splitGrp.key)) return null;
                  renderedSplitKeys.add(splitGrp.key);
                  const splitNameKey = `split::${splitGrp.key}`;
                  const splitRename = (customNameByUrl[splitNameKey] || '').trim();
                  const isEdSplit = editingNameKey === `url::${splitNameKey}`;
                  const isExpSplit = Boolean(expandedSplitCards[splitGrp.key]);
                  const estReqBytes = splitGrp.totalBytes ? splitGrp.totalBytes * 2.4 : 0;
                  const splitNeedsCleanup = estReqBytes > 14 * 1024 ** 3;
                  const splitExceedsDisk = estReqBytes > 56 * 1024 ** 3;
                  const splitCardStatus = splitExceedsDisk ? 'error' : splitGrp.complete ? 'ready' : 'unverified';
                  return (
                    <div key={splitNameKey} className={`pf-item ${splitCardStatus}`}>
                      <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                        <div className="row-wrap" style={{ minWidth: 0, flex: 1 }}>
                          {splitCardStatus === 'ready' ? (
                            <CheckCircle2 size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                          ) : splitCardStatus === 'error' ? (
                            <XCircle size={14} style={{ color: 'var(--rose)', flexShrink: 0 }} />
                          ) : (
                            <AlertTriangle size={14} style={{ color: 'var(--amber)', flexShrink: 0 }} />
                          )}
                          <span className="badge cyan">
                            <Archive size={10} /> {splitGrp.formatLabel} · {splitGrp.items.length} parts
                          </span>
                          {isEdSplit ? (
                            <div className="row" style={{ gap: 4, flex: '1 1 220px', maxWidth: 440 }}>
                              <input
                                type="text"
                                className="input mono file-rename-input"
                                aria-label="Custom output filename for split archive"
                                placeholder={splitGrp.displayName}
                                value={customNameByUrl[splitNameKey] ?? ''}
                                autoFocus
                                onChange={(e) =>
                                  setCustomNameByUrl((prev) => ({ ...prev, [splitNameKey]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === 'Escape') {
                                    e.preventDefault();
                                    const cur = (customNameByUrl[splitNameKey] || '').trim();
                                    if (cur) setCustomNameByUrl((prev) => ({ ...prev, [splitNameKey]: defaultStemForRename(cur) }));
                                    setEditingNameKey(null);
                                  }
                                }}
                                onBlur={() => {
                                  const cur = (customNameByUrl[splitNameKey] || '').trim();
                                  if (cur) setCustomNameByUrl((prev) => ({ ...prev, [splitNameKey]: defaultStemForRename(cur) }));
                                  setEditingNameKey(null);
                                }}
                              />
                              <button
                                type="button"
                                className="btn btn-xs btn-ghost file-rename-btn"
                                title="Done renaming"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => setEditingNameKey(null)}
                              >
                                <Check size={11} />
                              </button>
                            </div>
                          ) : (
                            <>
                              <span
                                className="mono"
                                style={{
                                  fontSize: 12,
                                  fontWeight: 600,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  maxWidth: 420,
                                  color: splitRename ? 'var(--accent-bright)' : undefined,
                                }}
                                title={splitRename ? `Renamed: ${splitRename} (original: ${splitGrp.displayName})` : splitGrp.displayName}
                              >
                                {splitRename || splitGrp.displayName}
                              </span>
                              {splitRename ? <span className="badge green">renamed</span> : null}
                            </>
                          )}
                          {splitGrp.totalBytes ? <span className="badge cyan">{fmtBytes(splitGrp.totalBytes)}</span> : null}
                          {splitNeedsCleanup && !splitExceedsDisk ? (
                            <span className="badge amber" title="Runner will auto-free ~45 GB before downloading & extracting">
                              <HardDrive size={10} /> auto-cleanup
                            </span>
                          ) : null}
                        </div>

                        <div className="row" style={{ gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            aria-expanded={isExpSplit}
                            onClick={() =>
                              setExpandedSplitCards((prev) => ({ ...prev, [splitGrp.key]: !prev[splitGrp.key] }))
                            }
                          >
                            {isExpSplit ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                            {isExpSplit ? 'Hide parts' : `${splitGrp.items.length} parts`}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            title="Rename final compressed video"
                            onClick={() => {
                              if (!customNameByUrl[splitNameKey]) {
                                setCustomNameByUrl((prev) => ({ ...prev, [splitNameKey]: splitGrp.displayName }));
                              }
                              setEditingNameKey(`url::${splitNameKey}`);
                            }}
                          >
                            <Pencil size={11} /> Rename
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            title="Split back into separate links"
                            onClick={() =>
                              setUngroupedSplitKeys((prev) => ({ ...prev, [splitGrp.key]: true }))
                            }
                          >
                            Ungroup
                          </button>
                          {!splitGrp.complete || splitExceedsDisk ? (
                            <label className="check-row" style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                              <input
                                type="checkbox"
                                checked={Boolean(overrideErrors[splitGrp.key])}
                                onChange={(e) =>
                                  setOverrideErrors((prev) => ({ ...prev, [splitGrp.key]: e.target.checked }))
                                }
                              />
                              <span>Dispatch anyway</span>
                            </label>
                          ) : null}
                        </div>
                      </div>

                      <div style={{ fontSize: 11.5, color: splitGrp.complete && !splitExceedsDisk ? 'var(--text-2)' : 'var(--amber)' }}>
                        {splitExceedsDisk
                          ? 'Combined archive + extracted output exceeds ~56 GB runner SSD cap.'
                          : splitGrp.warning
                            ? splitGrp.warning
                            : `Auto-grouped ${splitGrp.items.length} volumes → 1 runner will fetch all parts, extract, and compress the video.`}
                      </div>

                      {(() => {
                        const splitDup = splitGrp.items.find((p) => p.duplicateJob)?.duplicateJob;
                        if (!splitDup) return null;
                        return (
                          <div className="alert warn" style={{ padding: '6px 9px', fontSize: 11.5 }}>
                            <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                            <span style={{ flex: 1 }}>
                              Already compressed with <strong>{splitDup.presetName}</strong>.
                            </span>
                            {splitDup.albumUrl || splitDup.firstUrl ? (
                              <a
                                href={formatBunkrAlbumUrl(splitDup.albumUrl || splitDup.firstUrl)}
                                target="_blank"
                                rel="noreferrer"
                                className="btn btn-xs"
                              >
                                Open existing <ExternalLink size={10} />
                              </a>
                            ) : null}
                          </div>
                        );
                      })()}

                      {isExpSplit ? (
                        <div className="stack-xs" style={{ marginTop: 4, paddingLeft: 10, borderLeft: '2px solid rgba(56,189,248,0.25)' }}>
                          {splitGrp.items.map((partPf, pIdx) => (
                            <div key={partPf.normalizedUrl} className="row-between mono" style={{ fontSize: 11, color: 'var(--text-2)', gap: 8 }}>
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={partPf.filename || partPf.normalizedUrl}>
                                {pIdx + 1}. {partPf.filename || partPf.normalizedUrl}
                              </span>
                              {partPf.sizeBytes ? (
                                <span style={{ color: 'var(--text-3)', flexShrink: 0 }}>{fmtBytes(partPf.sizeBytes)}</span>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                }

                const rem = remoteInspections[pf.normalizedUrl];
                const pickerFiles = rem?.status === 'ready' ? rem.files : pf.files;
                const selSet = selectedByUrl[pf.normalizedUrl];
                const orphanSplit = pastedSplitAnalysis.orphanByUrl.get(pf.normalizedUrl);
                const ungroupedSplit = pastedSplitAnalysis.urlToUngroupedGroup.get(pf.normalizedUrl);
                const isInspecting = Boolean(rem && (rem.status === 'queued' || rem.status === 'running'));
                const effectiveStatus =
                  rem?.status === 'ready' ? 'ready' : rem?.status === 'failed' ? 'error' : pf.status;

                return (
                  <div key={pf.normalizedUrl} className={`pf-item ${effectiveStatus}`}>
                    <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <div className="row-wrap" style={{ minWidth: 0, flex: 1 }}>
                        {effectiveStatus === 'ready' ? (
                          <CheckCircle2 size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        ) : effectiveStatus === 'error' ? (
                          <XCircle size={14} style={{ color: 'var(--rose)', flexShrink: 0 }} />
                        ) : isInspecting ? (
                          <Loader2 size={14} className="spin" style={{ color: 'var(--cyan)', flexShrink: 0 }} />
                        ) : (
                          <HelpCircle size={14} style={{ color: 'var(--amber)', flexShrink: 0 }} />
                        )}
                        <span className="badge">{sourceLabel(pf.sourceType)}</span>
                        {(pf.sourceType === 'torrent' || pf.sourceType === 'magnet') ? (() => {
                          const tTier = rem?.tracker_tier || pf.trackerTier || (rem?.is_private || pf.isPrivate ? 'private' : 'public');
                          const tLbl = rem?.tracker_label ?? pf.trackerLabel ?? null;
                          const sbD = seedboxDecisions[`url::${pf.normalizedUrl}`];
                          const onB = Boolean(rem?.seedbox_match || pf.seedboxMatch);
                          if (tTier === 'registered') {
                            return (
                              <span className="badge amber" title={`Passkey-registered tracker${tLbl ? ` (${tLbl})` : ''}: ratio protected`}>
                                {tLbl ? `Registered (${tLbl})` : 'Registered'} · Ratio counts
                              </span>
                            );
                          }
                          if (tTier === 'private') {
                            return (
                              <span className="badge amber" title="Private tracker: ratio protected">
                                {tLbl ? `Private (${tLbl})` : 'Private'} · Ratio counts
                              </span>
                            );
                          }
                          if (seedboxOk && sbD?.engine === 'seedbox' && !onB) {
                            return (
                              <span className="badge green" title="Public tracker: uploads auto-capped during DL and stops seeding at 100%">
                                Public · No-Seed
                              </span>
                            );
                          }
                          return null;
                        })() : null}
                        {!(pickerFiles && pickerFiles.length > 0) && editingNameKey === `url::${pf.normalizedUrl}` ? (
                          <div className="row" style={{ gap: 4, flex: '1 1 220px', maxWidth: 440 }}>
                            <input
                              type="text"
                              className="input mono file-rename-input"
                              aria-label="Custom output filename"
                              placeholder={defaultStemForRename(pf.filename || 'video')}
                              value={customNameByUrl[pf.normalizedUrl] ?? ''}
                              autoFocus
                              onChange={(e) =>
                                setCustomNameByUrl((prev) => ({ ...prev, [pf.normalizedUrl]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === 'Escape') {
                                  e.preventDefault();
                                  const cur = (customNameByUrl[pf.normalizedUrl] || '').trim();
                                  if (cur) setCustomNameByUrl((prev) => ({ ...prev, [pf.normalizedUrl]: defaultStemForRename(cur) }));
                                  setEditingNameKey(null);
                                }
                              }}
                              onBlur={() => {
                                const cur = (customNameByUrl[pf.normalizedUrl] || '').trim();
                                if (cur) setCustomNameByUrl((prev) => ({ ...prev, [pf.normalizedUrl]: defaultStemForRename(cur) }));
                                setEditingNameKey(null);
                              }}
                            />
                            {extractKnownExt(pf.filename || '') ? (
                              <span className="badge" style={{ flexShrink: 0 }} title="File extension stays locked while renaming">
                                {extractKnownExt(pf.filename || '')}
                              </span>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-xs btn-ghost file-rename-btn"
                              title="Done renaming"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => setEditingNameKey(null)}
                            >
                              <Check size={11} />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span
                              className="mono"
                              style={{
                                fontSize: 12,
                                fontWeight: 600,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                maxWidth: 420,
                                color: !(pickerFiles && pickerFiles.length > 0) && customNameByUrl[pf.normalizedUrl]?.trim()
                                  ? 'var(--accent-bright)'
                                  : undefined,
                              }}
                              title={
                                !(pickerFiles && pickerFiles.length > 0) && customNameByUrl[pf.normalizedUrl]?.trim()
                                  ? `Renamed: ${defaultStemForRename(customNameByUrl[pf.normalizedUrl])} (original: ${pf.filename || pf.normalizedUrl})`
                                  : pf.filename || pf.normalizedUrl
                              }
                            >
                              {!(pickerFiles && pickerFiles.length > 0) && customNameByUrl[pf.normalizedUrl]?.trim()
                                ? defaultStemForRename(customNameByUrl[pf.normalizedUrl])
                                : rem?.status === 'ready'
                                  ? rem.title
                                  : pf.filename || pf.normalizedUrl}
                            </span>
                            {!(pickerFiles && pickerFiles.length > 0) && customNameByUrl[pf.normalizedUrl]?.trim() ? (
                              <span className="badge green">renamed</span>
                            ) : null}
                          </>
                        )}
                        {pf.sizeBytes ? <span className="badge cyan">{fmtBytes(pf.sizeBytes)}</span> : null}
                        {pf.durationSec ? <span className="badge">{fmtDuration(pf.durationSec)}</span> : null}
                        {pf.needsDiskCleanup ? (
                          <span className="badge amber" title="Runner will auto-free ~45 GB before downloading">
                            <HardDrive size={10} /> auto-cleanup
                          </span>
                        ) : null}
                      </div>

                      <div className="row" style={{ gap: 6 }}>
                        {!(pickerFiles && pickerFiles.length > 0) && (pf.status !== 'error' || overrideErrors[pf.normalizedUrl]) ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              title="Rename output file"
                              onClick={() => {
                                if (!customNameByUrl[pf.normalizedUrl] && pf.filename) {
                                  setCustomNameByUrl((prev) => ({
                                    ...prev,
                                    [pf.normalizedUrl]: defaultStemForRename(pf.filename || ''),
                                  }));
                                }
                                setEditingNameKey(`url::${pf.normalizedUrl}`);
                              }}
                            >
                              <Pencil size={11} /> Rename
                            </button>
                            {customNameByUrl[pf.normalizedUrl]?.trim() ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                title="Reset to original filename"
                                onClick={() =>
                                  setCustomNameByUrl((prev) => {
                                    const next = { ...prev };
                                    delete next[pf.normalizedUrl];
                                    return next;
                                  })
                                }
                              >
                                <RotateCcw size={10} />
                              </button>
                            ) : null}
                          </>
                        ) : null}
                        {pf.needsRemoteInspect && rem?.status !== 'ready' ? (() => {
                          const useSbInspect = seedboxOk && pf.sourceType === 'magnet';
                          return (
                            <button
                              type="button"
                              className="btn btn-xs"
                              disabled={Boolean(isInspecting)}
                              onClick={() => void triggerRemoteInspect(pf.normalizedUrl, pf.sourceType)}
                              title={
                                useSbInspect
                                  ? `Fetch magnet file list via ${seedboxLabel}`
                                  : 'Inspect remote file list before downloading'
                              }
                            >
                              {isInspecting ? <Loader2 size={11} className="spin" /> : <Radar size={11} />}
                              {isInspecting
                                ? useSbInspect
                                  ? `Inspecting (${seedboxLabel})…`
                                  : 'Inspecting…'
                                : useSbInspect
                                  ? `Inspect (${seedboxLabel})`
                                  : 'Remote Inspect'}
                            </button>
                          );
                        })() : null}
                        {pf.status === 'error' ? (
                          <label className="check-row" style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(overrideErrors[pf.normalizedUrl])}
                              onChange={(e) =>
                                setOverrideErrors((prev) => ({ ...prev, [pf.normalizedUrl]: e.target.checked }))
                              }
                            />
                            <span>Dispatch anyway</span>
                          </label>
                        ) : null}
                      </div>
                    </div>

                    <div style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                      {pf.sourceType === 'magnet' && seedboxOk
                        ? rem?.status === 'ready'
                          ? `Loaded ${rem.files.length} file${rem.files.length === 1 ? '' : 's'} via ${seedboxLabel}.`
                          : isInspecting
                            ? `Fetching file list on ${seedboxLabel}…`
                            : `Valid magnet — inspect via ${seedboxLabel} or dispatch directly.`
                        : pf.message}
                    </div>

                    {ungroupedSplit ? (
                      <div className="row-between" style={{ fontSize: 11.5, color: 'var(--text-3)', gap: 8 }}>
                        <span>Part of {ungroupedSplit.formatLabel} ({ungroupedSplit.items.length} parts, ungrouped)</span>
                        <button
                          type="button"
                          className="btn btn-xs"
                          onClick={() =>
                            setUngroupedSplitKeys((prev) => {
                              const next = { ...prev };
                              delete next[ungroupedSplit.key];
                              return next;
                            })
                          }
                        >
                          <Archive size={10} /> Re-group ({ungroupedSplit.items.length} parts)
                        </button>
                      </div>
                    ) : null}

                    {orphanSplit ? (
                      <div className="alert warn" style={{ padding: '6px 9px', fontSize: 11.5 }}>
                        <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span>{orphanSplit.warning}</span>
                      </div>
                    ) : null}

                    {pf.duplicateJob ? (
                      <div className="alert warn" style={{ padding: '6px 9px', fontSize: 11.5 }}>
                        <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span style={{ flex: 1 }}>
                          Already compressed with <strong>{pf.duplicateJob.presetName}</strong>.
                        </span>
                        {pf.duplicateJob.albumUrl || pf.duplicateJob.firstUrl ? (
                          <a
                            href={formatBunkrAlbumUrl(pf.duplicateJob.albumUrl || pf.duplicateJob.firstUrl)}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-xs"
                          >
                            Open existing <ExternalLink size={10} />
                          </a>
                        ) : null}
                      </div>
                    ) : null}

                    {rem?.status === 'failed' ? (
                      <div className="alert err" style={{ padding: '6px 9px', fontSize: 11.5 }}>
                        <span>Remote inspect failed: {rem.error_message}</span>
                      </div>
                    ) : null}

                    {pickerFiles && pickerFiles.length > 0 ? (() => {
                      const isTorPf = pf.sourceType === 'torrent' || pf.sourceType === 'magnet' || rem?.source_type === 'torrent' || rem?.source_type === 'magnet';
                      const uo = getUrlTorrentOpts(pf.normalizedUrl);
                      const sbDec = seedboxDecisions[`url::${pf.normalizedUrl}`];
                      const onBox = Boolean(rem?.seedbox_match || pf.seedboxMatch);
                      return (
                        <TorrentFileBrowser
                          scopeKey={pf.normalizedUrl}
                          rootTitle={rem?.status === 'ready' ? rem.title : pf.filename || 'Files'}
                          files={pickerFiles}
                          selectedIds={selSet || new Set()}
                          onSelectedIdsChange={(next) => {
                            setSelectedByUrl((prev) => ({ ...prev, [pf.normalizedUrl]: next }));
                            if (isTorPf && !uo.packModeManual) {
                              const autoPack = chooseDefaultTorrentPackMode(pickerFiles, next, {
                                noCompress: uo.noCompress,
                                isPrivate: Boolean(rem?.is_private || pf.isPrivate),
                                useSeedbox: (sbDec?.engine || (seedboxOk ? 'seedbox' : 'runner')) === 'seedbox',
                                isPublicRepo: !isPrivateRepo,
                              });
                              if (autoPack !== uo.packMode) {
                                updateUrlTorrentOpts(pf.normalizedUrl, { packMode: autoPack });
                              }
                            }
                          }}
                          customNames={customFileNames[pf.normalizedUrl] || {}}
                          onSetCustomName={(fid, val) => setFileCustomName(pf.normalizedUrl, fid, val)}
                          onResetNames={() => resetScopeFileNames(pf.normalizedUrl)}
                          editingNameKey={editingNameKey}
                          onEditingNameKeyChange={setEditingNameKey}
                          showTorrentControls={isTorPf}
                          isPublicRepo={!isPrivateRepo}
                          isPrivate={Boolean(rem?.is_private || pf.isPrivate)}
                          trackerTier={rem?.tracker_tier || pf.trackerTier || (rem?.is_private || pf.isPrivate ? 'private' : 'public')}
                          trackerLabel={rem?.tracker_label ?? pf.trackerLabel ?? null}
                          noCompress={uo.noCompress}
                          onNoCompressChange={(v) =>
                            updateUrlTorrentOpts(pf.normalizedUrl, {
                              noCompress: v,
                              ...(v && !uo.packZipManual && isDiscFolderTorrent(pickerFiles) ? { packZip: true } : {}),
                              ...(!uo.packModeManual || (v && uo.packMode === 'parallel')
                                ? {
                                    packMode: chooseDefaultTorrentPackMode(pickerFiles, selSet || new Set(), {
                                      noCompress: v,
                                      isPrivate: Boolean(rem?.is_private || pf.isPrivate),
                                      useSeedbox: (sbDec?.engine || (seedboxOk ? 'seedbox' : 'runner')) === 'seedbox',
                                      isPublicRepo: !isPrivateRepo,
                                    }),
                                  }
                                : {}),
                            })
                          }
                          bundleNonVideo={uo.bundleNonVideo}
                          onBundleNonVideoChange={(v) => updateUrlTorrentOpts(pf.normalizedUrl, { bundleNonVideo: v })}
                          packZip={uo.packZip}
                          onPackZipChange={(v) => updateUrlTorrentOpts(pf.normalizedUrl, { packZip: v, packZipManual: true })}
                          packMode={uo.packMode}
                          onPackModeChange={(m) => updateUrlTorrentOpts(pf.normalizedUrl, { packMode: m, packModeManual: true })}
                          seedboxAvailable={seedboxOk && isTorPf}
                          seedboxLabel={seedboxLabel}
                          alreadyOnSeedbox={onBox}
                          seedboxReason={sbDec?.reason ?? null}
                          seedboxExtraDownloadBytes={sbDec?.extraDownloadBytes ?? 0}
                          seedboxSpaceError={sbDec?.spaceError ?? null}
                          downloadEngine={sbDec?.engine || 'runner'}
                          onDownloadEngineChange={(e) => updateUrlTorrentOpts(pf.normalizedUrl, { engine: e, engineManual: true })}
                          seedboxCleanup={sbDec?.cleanup || 'keep_seeding'}
                          onSeedboxCleanupChange={(c) => updateUrlTorrentOpts(pf.normalizedUrl, { cleanup: c, cleanupManual: true })}
                          seedboxRatioLimit={uo.ratioLimit ?? null}
                          onSeedboxRatioLimitChange={(r) => updateUrlTorrentOpts(pf.normalizedUrl, { ratioLimit: r })}
                          defaultPrivateRatio={appSettings.seedboxPrivateMaxRatio}
                        />
                      );
                    })() : null}
                  </div>
                );
              });
              })()}
            </div>
          ) : null}

          {/* Locally dropped .torrent files & Seedbox-picked torrents */}
          {localTorrents.map((lt) => {
            const selBytes = lt.files.filter((f) => lt.selectedIds.has(f.id)).reduce((a, b) => a + (b.sizeBytes || 0), 0);
            const doneCnt = lt.alreadyDoneCount ?? lt.files.filter((f) => f.history?.status === 'completed').length;
            const onBoxCnt = lt.files.filter(
              (f) =>
                typeof f.progress === 'number' &&
                (f.progress >= 0.999 || (typeof f.seedboxPriority === 'number' ? f.seedboxPriority > 0 : f.progress > 0)),
            ).length;
            const isPartialOnBox = onBoxCnt > 0 && onBoxCnt < lt.files.length;
            const sbDec = seedboxDecisions[`lt::${lt.id}`];
            const onBox = Boolean(lt.fromSeedbox || lt.seedboxMatch);
            return (
              <div key={lt.id} className="pf-item ready">
                <div className="row-between">
                  <div className="row-wrap">
                    <CheckCircle2 size={14} style={{ color: 'var(--accent)' }} />
                    <span className="badge green">{lt.fromSeedbox ? `Seedbox (${seedboxLabel})` : 'Local .torrent'}</span>
                    {isPartialOnBox ? (
                      <span className="badge cyan" title={`Partial torrent: ${onBoxCnt} of ${lt.files.length} files are downloaded on ${seedboxLabel}`}>
                        {onBoxCnt} / {lt.files.length} on box
                      </span>
                    ) : !lt.fromSeedbox && lt.seedboxMatch && seedboxOk ? (
                      <span className="badge green" title={`Already on ${seedboxLabel} (${Math.round(lt.seedboxMatch.progress * 100)}%)`}>
                        On {seedboxLabel} ({Math.round(lt.seedboxMatch.progress * 100)}%)
                      </span>
                    ) : null}
                    {lt.trackerTier === 'registered' ? (
                      <span
                        className="badge amber"
                        title={`Passkey-registered tracker${lt.trackerLabel ? ` (${lt.trackerLabel})` : ''}: treated as ratio-tracked (normal upload speed, Keep Seeding default).`}
                      >
                        {lt.trackerLabel ? `Registered (${lt.trackerLabel})` : 'Registered'} · Ratio counts
                      </span>
                    ) : lt.isPrivate || lt.trackerTier === 'private' ? (
                      <span
                        className="badge amber"
                        title="Private tracker torrent: DHT/PEX/public trackers are disabled automatically and ratio is protected."
                      >
                        {lt.trackerLabel ? `Private (${lt.trackerLabel})` : 'Private'} · Ratio counts
                      </span>
                    ) : seedboxOk && sbDec?.engine === 'seedbox' && !onBox ? (
                      <span
                        className="badge green"
                        title="Public tracker: uploads auto-capped during download, seeding stops immediately at 100%, and files auto-delete after upload."
                      >
                        Public · No-Seed
                      </span>
                    ) : null}
                    {lt.isV2Only ? (
                      <span
                        className="badge rose"
                        title="BitTorrent v2-only torrent without v1 fallback — use a hybrid or v1 .torrent if download fails."
                      >
                        BT v2-only
                      </span>
                    ) : null}
                    {doneCnt > 0 ? (
                      <span className="badge green" title="Matched via canonical torrent info_hash against completed jobs">
                        {doneCnt} already done
                      </span>
                    ) : null}
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{lt.title}</span>
                    {lt.selectedIds.size > 0 ? (
                      <span className="badge cyan">
                        {selBytes > 0 ? `${fmtBytes(selBytes)} selected` : `${lt.selectedIds.size} selected`}
                      </span>
                    ) : (
                      <span className="badge">0 selected</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => {
                      setLocalTorrents((prev) => prev.filter((x) => x.id !== lt.id));
                      resetScopeFileNames(lt.id);
                    }}
                    aria-label="Remove torrent"
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                </div>
                <TorrentFileBrowser
                  scopeKey={lt.id}
                  rootTitle={lt.title}
                  files={lt.files}
                  selectedIds={lt.selectedIds}
                  onSelectedIdsChange={(next) =>
                    updateLocalTorrent(lt.id, {
                      selectedIds: next,
                      ...(!lt.packModeManual
                        ? {
                            packMode: chooseDefaultTorrentPackMode(lt.files, next, {
                              noCompress: lt.noCompress,
                              isPrivate: Boolean(lt.isPrivate),
                              useSeedbox: Boolean(lt.fromSeedbox || (sbDec?.engine || (seedboxOk ? 'seedbox' : 'runner')) === 'seedbox'),
                              isPublicRepo: !isPrivateRepo,
                            }),
                          }
                        : {}),
                    })
                  }
                  customNames={customFileNames[lt.id] || {}}
                  onSetCustomName={(fid, val) => setFileCustomName(lt.id, fid, val)}
                  onResetNames={() => resetScopeFileNames(lt.id)}
                  editingNameKey={editingNameKey}
                  onEditingNameKeyChange={setEditingNameKey}
                  showTorrentControls
                  isPublicRepo={!isPrivateRepo}
                  isPrivate={Boolean(lt.isPrivate)}
                  trackerTier={lt.trackerTier || (lt.isPrivate ? 'private' : 'public')}
                  trackerLabel={lt.trackerLabel ?? null}
                  noCompress={lt.noCompress}
                  onNoCompressChange={(v) =>
                    updateLocalTorrent(lt.id, {
                      noCompress: v,
                      ...(v && !lt.packZipManual && isDiscFolderTorrent(lt.files) ? { packZip: true } : {}),
                      ...(!lt.packModeManual || (v && lt.packMode === 'parallel')
                        ? {
                            packMode: chooseDefaultTorrentPackMode(lt.files, lt.selectedIds, {
                              noCompress: v,
                              isPrivate: Boolean(lt.isPrivate),
                              useSeedbox: Boolean(lt.fromSeedbox || (sbDec?.engine || (seedboxOk ? 'seedbox' : 'runner')) === 'seedbox'),
                              isPublicRepo: !isPrivateRepo,
                            }),
                          }
                        : {}),
                    })
                  }
                  bundleNonVideo={lt.bundleNonVideo}
                  onBundleNonVideoChange={(v) => updateLocalTorrent(lt.id, { bundleNonVideo: v })}
                  packZip={lt.packZip}
                  onPackZipChange={(v) => updateLocalTorrent(lt.id, { packZip: v, packZipManual: true })}
                  packMode={lt.packMode}
                  onPackModeChange={(m) => updateLocalTorrent(lt.id, { packMode: m, packModeManual: true })}
                  seedboxAvailable={seedboxOk}
                  seedboxLabel={seedboxLabel}
                  seedboxLocked={Boolean(lt.fromSeedbox)}
                  alreadyOnSeedbox={onBox}
                  seedboxReason={sbDec?.reason ?? null}
                  seedboxExtraDownloadBytes={sbDec?.extraDownloadBytes ?? 0}
                  seedboxSpaceError={sbDec?.spaceError ?? null}
                  downloadEngine={sbDec?.engine || 'runner'}
                  onDownloadEngineChange={(e) => updateLocalTorrent(lt.id, { engine: e, engineManual: true })}
                  seedboxCleanup={sbDec?.cleanup || 'keep_seeding'}
                  onSeedboxCleanupChange={(c) => updateLocalTorrent(lt.id, { cleanup: c, cleanupManual: true })}
                  seedboxRatioLimit={lt.ratioLimit ?? null}
                  onSeedboxRatioLimitChange={(r) => updateLocalTorrent(lt.id, { ratioLimit: r })}
                  defaultPrivateRatio={appSettings.seedboxPrivateMaxRatio}
                />
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. COMPACT PRESETS & SETTINGS (collapsed into a clean status bar when all sources are Direct Leech) */}
      {(() => {
        const allDirectLeech = dispatchItems.length > 0 && dispatchItems.every((it) => it.torrentNoCompress);
        if (allDirectLeech) {
          return (
            <section className="panel">
              <div className="panel-head" style={{ borderBottom: state.settingsExpanded ? undefined : 'none', flexWrap: 'wrap' }}>
                <h2 className="panel-title">
                  Encoding Preset
                  <span className="badge amber">Skipped · Direct Leech (Raw)</span>
                </h2>
                <div className="row-wrap" style={{ gap: 8 }}>
                  <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                    Original files upload untouched
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    aria-expanded={state.settingsExpanded}
                    onClick={() =>
                      onStateChange({
                        ...state,
                        activeSettingsTab: 'delivery',
                        settingsExpanded: !state.settingsExpanded,
                      })
                    }
                  >
                    {state.settingsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    Delivery &amp; Auth
                  </button>
                </div>
              </div>
              {state.settingsExpanded ? (
                <EncoderTabs
                  activeTab="delivery"
                  onTabChange={(tab) => onStateChange({ ...state, activeSettingsTab: tab })}
                  config={state.config}
                  onChange={updateConfig}
                  cookies={cookies}
                  onCookiesChange={setCookies}
                  archivePassword={archivePassword}
                  onArchivePasswordChange={setArchivePassword}
                />
              ) : null}
            </section>
          );
        }
        return (
          <details ref={presetDetailsRef} className="panel preset-disclosure">
            <summary className="panel-head preset-summary">
              <div className="row-wrap" style={{ gap: 8, minWidth: 0, flex: 1 }}>
                <span className="panel-title">
                  Encoding Preset
                  <span className="badge green">{activePreset?.name || 'Custom'}</span>
                </span>
                <span className="mono preset-summary-meta hide-sm">
                  {summarizeConfig(state.config)} ·{' '}
                  <span style={{ color: fitsBunkr ? 'var(--accent-bright)' : '#fbbf24' }}>
                    {fitsBunkr ? 'Fits Bunkr ✓' : 'Auto-split / cap'}
                  </span>
                </span>
              </div>
              <span className="preset-summary-toggle mono">
                <ChevronDown size={13} className="preset-summary-chev" aria-hidden="true" />
                <span>Customize</span>
              </span>
            </summary>

            <div className="panel-body stack-md" style={{ gap: 10 }}>
              <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                <div className="preset-strip" role="group" aria-label="Encoding presets">
                  {allPresets.map((p) => {
                    const selected = state.presetId === p.id;
                    const tipId = `preset-tip-${p.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
                    return (
                      <span key={p.id} className="preset-pill-wrap">
                        <button
                          type="button"
                          className={`preset-pill ${selected ? 'selected' : ''}`}
                          aria-pressed={selected}
                          aria-describedby={tipId}
                          {...({ interestfor: tipId } as Record<string, string>)}
                          onClick={() => applyPreset(p)}
                        >
                          <span className="preset-pill-dot" aria-hidden="true" />
                          <span>{p.name}</span>
                          {p.id === 'asmr-av1-essential' ? (
                            <span className="preset-pill-est">CRF 46</span>
                          ) : p.id === 'asmr-ultra-av1' ? (
                            <span className="preset-pill-est">CRF 50</span>
                          ) : null}
                        </button>
                        {!p.builtIn ? (
                          <button
                            type="button"
                            className="preset-pill-del"
                            title="Delete custom preset"
                            aria-label={`Delete preset ${p.name}`}
                            onClick={() => void onDeletePreset(p.id)}
                          >
                            <X size={11} />
                          </button>
                        ) : null}
                        <div
                          id={tipId}
                          role="tooltip"
                          className="preset-tooltip"
                          {...({ popover: 'hint' } as Record<string, string>)}
                        >
                          <div className="preset-tip-head">
                            <span>{p.name}</span>
                            <span className="badge green">{p.badge}</span>
                          </div>
                          <div className="preset-tip-desc">{p.description}</div>
                          <div className="preset-tip-meta">
                            {p.estLabel} · {summarizeConfig(p.config)}
                          </div>
                        </div>
                      </span>
                    );
                  })}
                </div>
                <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setNewPresetName(activePreset && !activePreset.builtIn ? activePreset.name : '');
                      setSaveModalOpen(true);
                    }}
                  >
                    <BookmarkPlus size={13} />
                    Save Preset
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    aria-expanded={state.settingsExpanded}
                    onClick={() => onStateChange({ ...state, settingsExpanded: !state.settingsExpanded })}
                  >
                    {state.settingsExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                    {state.settingsExpanded ? 'Hide Settings' : 'All Settings'}
                  </button>
                </div>
              </div>

              {/* Live Pipeline Summary, Quick Speed Dropdown & Instant Size/Time Estimator */}
              <div className="pipeline-strip">
                <span style={{ color: 'var(--text-1)' }}>{summarizeConfig(state.config)}</span>
                <div className="row-wrap" style={{ gap: 8 }}>
                  {state.config.videoCodec !== 'none' && state.config.videoCodec !== 'copy' ? (
                    <>
                      <label className="row" style={{ gap: 5, fontSize: 11, color: 'var(--text-2)' }}>
                        <span>Speed:</span>
                        {state.config.videoCodec === 'libsvtav1' ? (
                          <select
                            aria-label="Encoder speed preset"
                            className="select mono"
                            style={{ height: 23, padding: '0 6px', fontSize: 11, width: 'auto' }}
                            value={state.config.encoderPreset}
                            onChange={(e) => updateConfig({ encoderPreset: e.target.value })}
                          >
                            {[12, 10, 8, 7, 6, 5, 4, 3, 2].map((n) => (
                              <option key={n} value={String(n)}>
                                P{n}{n === 6 ? ' (default)' : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            aria-label="Encoder speed preset"
                            className="select mono"
                            style={{ height: 23, padding: '0 6px', fontSize: 11, width: 'auto' }}
                            value={state.config.encoderPreset}
                            onChange={(e) => updateConfig({ encoderPreset: e.target.value })}
                          >
                            {(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'slower', 'veryslow'] as const).map((p) => (
                              <option key={p} value={p}>
                                {p}{p === 'medium' ? ' (default)' : ''}
                              </option>
                            ))}
                          </select>
                        )}
                      </label>
                      <span>·</span>
                    </>
                  ) : null}
                  <span title="Estimated compressed size for duration">
                    Est ({estLabelUnit}):{' '}
                    <strong style={{ color: fitsBunkr ? 'var(--accent-bright)' : '#fbbf24' }}>
                      {fmtBytes(estBytes, 0)}
                    </strong>
                  </span>
                  <span>·</span>
                  <span title={`Rough encode time on ${runnerCores}-vCPU GitHub runner`}>
                    ~{estMins} min ({runnerCores}c)
                  </span>
                  <span>·</span>
                  <span style={{ color: fitsBunkr ? 'var(--accent-bright)' : '#fbbf24' }}>
                    {fitsBunkr ? 'Fits Bunkr ✓' : 'Auto-split / cap'}
                  </span>
                </div>
              </div>
            </div>

            {state.settingsExpanded ? (
              <EncoderTabs
                activeTab={state.activeSettingsTab}
                onTabChange={(tab) => onStateChange({ ...state, activeSettingsTab: tab })}
                config={state.config}
                onChange={updateConfig}
                cookies={cookies}
                onCookiesChange={setCookies}
                archivePassword={archivePassword}
                onArchivePasswordChange={setArchivePassword}
              />
            ) : null}
          </details>
        );
      })()}

      {/* 3. DESTINATION & DISPATCH BAR */}
      {(() => {
        const allLeech = dispatchItems.length > 0 && dispatchItems.every((it) => it.torrentNoCompress);
        const chosenAlbum = albums.find((a) => String(a.id) === String(state.albumId));
        const albumSummary =
          state.albumMode === 'none'
            ? 'No Album'
            : state.albumMode === 'existing'
              ? chosenAlbum?.name || 'No album selected'
              : state.albumMode === 'create_new'
                ? state.newAlbumName.trim()
                  ? `New: ${state.newAlbumName.trim()}`
                  : 'New Album'
                : 'Auto Batch Album';
        const actionLabel = allLeech
          ? dispatchItems.length > 1
            ? `Leech ${dispatchItems.length} Batches`
            : 'Direct Leech'
          : dispatchItems.length > 1
            ? `${dispatchItems.length} Runners`
            : dispatchItems.length === 1
              ? '1 Runner'
              : 'No Sources';
        const defDelivery: DeliveryMode = state.config.delivery || 'bunkr';
        const btnDisabled = submitting || dispatchItems.length === 0;
        const bunkrCtaText = allLeech
          ? dispatchItems.length > 1
            ? `Leech ${dispatchItems.length} · Bunkr`
            : 'Leech · Bunkr'
          : dispatchItems.length > 1
            ? `Start ${dispatchItems.length} · Bunkr`
            : 'Start · Bunkr';
        return (
          <section className="panel dispatch-panel">
            <div className="dispatch-config-row">
              <div className="dispatch-album-group">
                <span className="dispatch-label mono">Bunkr Album</span>
                <div className="dispatch-album-controls">
                  <div className="segmented" role="group" aria-label="Bunkr album mode">
                    {(
                      [
                        ['none', 'No Album'],
                        ['existing', 'Existing'],
                        ['create_new', 'New Album'],
                        ['auto_per_batch', 'Auto Batch'],
                      ] as const
                    ).map(([mode, lbl]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`seg-btn accent ${state.albumMode === mode ? 'active' : ''}`}
                        onClick={() => onStateChange({ ...state, albumMode: mode })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {state.albumMode === 'existing' ? (
                    <div className="dispatch-album-picker">
                      <select
                        aria-label="Choose existing Bunkr album"
                        className="select dispatch-album-select"
                        value={state.albumId}
                        onChange={(e) => onStateChange({ ...state, albumId: e.target.value })}
                      >
                        <option value="">Select album…</option>
                        {albums.map((a) => (
                          <option key={a.id} value={String(a.id)}>
                            {a.isPrivate ? '🔒 ' : ''}{a.name} ({a.uploads ?? 0} files)
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-icon dispatch-refresh-btn"
                        disabled={refreshingAlbums}
                        aria-label="Refresh Bunkr albums"
                        title="Refresh Bunkr albums"
                        onClick={async () => {
                          setRefreshingAlbums(true);
                          try { await onRefreshAlbums(); } finally { setRefreshingAlbums(false); }
                        }}
                      >
                        <RefreshCw size={13} className={refreshingAlbums ? 'spin' : ''} />
                      </button>
                    </div>
                  ) : null}

                  {state.albumMode === 'create_new' ? (
                    <div className="dispatch-album-picker">
                      <input
                        type="text"
                        className="input dispatch-album-select"
                        aria-label="New album name"
                        placeholder="New album name…"
                        value={state.newAlbumName}
                        onChange={(e) => onStateChange({ ...state, newAlbumName: e.target.value })}
                      />
                      <label
                        className="check-row"
                        style={{ whiteSpace: 'nowrap', fontSize: 12 }}
                        title="Enable Public Listing on bunkr-albums.io (leave off for an unlisted accessible link)"
                      >
                        <input
                          type="checkbox"
                          checked={state.newAlbumPublic}
                          onChange={(e) => onStateChange({ ...state, newAlbumPublic: e.target.checked })}
                        />
                        <span>Public</span>
                      </label>
                    </div>
                  ) : null}

                  {state.albumMode === 'auto_per_batch' ? (
                    <span className="dispatch-hint">
                      <FolderPlus size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
                      {role === 'owner' && dispatchVisibility === 'private'
                        ? 'Fresh private album named after first video'
                        : 'Fresh album named after first video'}
                    </span>
                  ) : null}
                </div>
              </div>

              {role === 'owner' ? (
                <div className="dispatch-vis-group">
                  <span className="dispatch-label mono">History</span>
                  <div className="segmented" role="group" aria-label="Job visibility">
                    <button
                      type="button"
                      className={`seg-btn purple ${dispatchVisibility === 'private' ? 'active' : ''}`}
                      aria-pressed={dispatchVisibility === 'private'}
                      title="Private to Owner — hidden from Shared account history, Vault, and logs"
                      onClick={() => {
                        visTouchedRef.current = true;
                        setDispatchVisibility('private');
                      }}
                    >
                      <Lock size={11} aria-hidden="true" />
                      Private
                    </button>
                    <button
                      type="button"
                      className={`seg-btn amber ${dispatchVisibility === 'shared' ? 'active' : ''}`}
                      aria-pressed={dispatchVisibility === 'shared'}
                      title="Shared — visible to both Owner and Shared accounts"
                      onClick={() => {
                        visTouchedRef.current = true;
                        setDispatchVisibility('shared');
                      }}
                    >
                      <Users size={11} aria-hidden="true" />
                      Shared
                    </button>
                  </div>
                </div>
              ) : null}

              {dispatchItems.length > 1 || tgInbox.length > 1 ? (() => {
                const savedCap = Math.max(1, Math.min(MAX_PARALLEL_RUNNERS, Math.round(state.maxParallel || MAX_PARALLEL_RUNNERS)));
                const batchCount = dispatchItems.length > 1 ? dispatchItems.length : tgInbox.length;
                const effectiveRunners = Math.min(savedCap, batchCount);
                return (
                  <div
                    className="dispatch-parallel-group"
                    title={`Max concurrent Linux runners: ${savedCap}× (this batch of ${batchCount} uses ${effectiveRunners} runner${effectiveRunners === 1 ? '' : 's'} · GitHub Free limit: ${MAX_PARALLEL_RUNNERS})`}
                  >
                    <label htmlFor="max-parallel" className="field-label">
                      <span>Parallel Runners</span>
                      <span className="mono" style={{ color: 'var(--accent-bright)' }}>
                        {savedCap}×
                        {effectiveRunners < savedCap ? (
                          <span style={{ color: 'var(--text-3)', fontWeight: 400 }}> ({effectiveRunners})</span>
                        ) : null}
                      </span>
                    </label>
                    <input
                      id="max-parallel"
                      type="range"
                      min={1}
                      max={MAX_PARALLEL_RUNNERS}
                      value={savedCap}
                      onChange={(e) => onStateChange({ ...state, maxParallel: Number(e.target.value) })}
                    />
                  </div>
                );
              })() : null}
            </div>

            <div className="dispatch-action-bar">
              <div className="dispatch-summary mono">
                {dispatchItems.length > 0 ? (
                  <>
                    {role === 'owner' ? (
                      <span className={`badge ${dispatchVisibility === 'private' ? 'purple' : 'amber'}`}>
                        {dispatchVisibility === 'private' ? <Lock size={9} aria-hidden="true" /> : <Users size={9} aria-hidden="true" />}
                        {dispatchVisibility === 'private' ? 'Private' : 'Shared'}
                      </span>
                    ) : null}
                    <strong style={{ color: 'var(--text-1)' }}>{submitting ? 'Dispatching…' : actionLabel}</strong>
                    <span className="dispatch-sep" aria-hidden="true">·</span>
                    <span>{albumSummary}</span>
                    <span className="dispatch-sep hide-sm" aria-hidden="true">·</span>
                    <span className="hide-sm" style={{ color: 'var(--text-3)' }}>
                      {allLeech ? 'Raw (No Encode)' : activePreset?.name || 'Custom'}
                    </span>
                  </>
                ) : (
                  <span style={{ color: 'var(--text-3)' }}>Add a URL or .torrent above to start</span>
                )}
              </div>

              <div className="dispatch-actions" role="group" aria-label="Start job and choose delivery destination">
                <button
                  type="button"
                  className="btn dispatch-btn"
                  disabled={btnDisabled}
                  onClick={() => handleRequestDispatch('telegram')}
                  title={`Send to Telegram only (no Bunkr upload)${defDelivery === 'telegram' ? ' · Ctrl+Enter default' : ''}${!telegramConfigured && !telegramRecipients.length ? ' — configure Telegram in Settings first' : ''}`}
                >
                  {submitting ? <Loader2 size={14} className="spin" /> : <Send size={13} style={{ color: 'var(--cyan)' }} />}
                  Telegram
                  {!submitting && dispatchItems.length > 0 && defDelivery === 'telegram' ? (
                    <span className="kbd hide-sm">Ctrl↵</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className="btn btn-cyan dispatch-btn"
                  disabled={btnDisabled}
                  onClick={() => handleRequestDispatch('both')}
                  title={`Upload to Bunkr & send to Telegram recipient(s)${defDelivery === 'both' ? ' · Ctrl+Enter default' : ''}${!telegramConfigured && !telegramRecipients.length ? ' — configure Telegram in Settings first' : ''}`}
                >
                  {submitting ? <Loader2 size={14} className="spin" /> : <Zap size={14} />}
                  Bunkr + Telegram
                  {!submitting && dispatchItems.length > 0 && defDelivery === 'both' ? (
                    <span className="kbd hide-sm">Ctrl↵</span>
                  ) : null}
                </button>
                <button
                  type="button"
                  className="btn btn-primary dispatch-btn"
                  disabled={btnDisabled}
                  onClick={() => handleRequestDispatch('bunkr')}
                  title={`Upload to Bunkr only${defDelivery === 'bunkr' ? ' · Ctrl+Enter default' : ''}`}
                >
                  {submitting ? <Loader2 size={14} className="spin" /> : <Zap size={14} />}
                  {bunkrCtaText}
                  {!submitting && dispatchItems.length > 0 && defDelivery === 'bunkr' ? (
                    <span className="kbd hide-sm">Ctrl↵</span>
                  ) : null}
                </button>
              </div>
            </div>
          </section>
        );
      })()}

      {/* TELEGRAM RECIPIENT PICKER DIALOG */}
      <TelegramRecipientModal
        open={Boolean(tgPicker)}
        delivery={tgPicker?.delivery || 'telegram'}
        summaryText={
          tgPicker?.kind === 'inbox'
            ? `${tgPicker.itemIds?.length || tgInbox.length} Telegram inbox item${(tgPicker.itemIds?.length || tgInbox.length) === 1 ? '' : 's'}`
            : `${dispatchItems.length} ${dispatchItems.length === 1 ? 'job' : 'jobs'}`
        }
        confirmVerb="Start & Send"
        recipients={telegramRecipients}
        originSenderIds={tgPicker?.kind === 'inbox' ? tgPicker.originSenderIds : undefined}
        submitting={submitting || tgStarting}
        refreshing={refreshingTgRecs}
        onRefreshRecipients={onRefreshTelegramRecipients ? () => void handleRefreshTgRecs() : undefined}
        onOpenSettings={onOpenSettings}
        onClose={() => setTgPicker(null)}
        onConfirm={(recipientIds) => {
          const cur = tgPicker;
          setTgPicker(null);
          if (!cur) return;
          if (cur.kind === 'inbox') {
            void executeStartTgInbox(cur.itemIds, cur.delivery, recipientIds);
          } else {
            void handleDispatch(cur.delivery, recipientIds);
          }
        }}
      />

      {/* SAVE CUSTOM PRESET DIALOG */}
      <Modal
        open={saveModalOpen}
        title="Save Custom Preset (Cloud Synced)"
        onClose={() => setSaveModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setSaveModalOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!newPresetName.trim() || savingPreset}
              onClick={() => void handleSaveCustomPreset()}
            >
              {savingPreset ? <Loader2 size={14} className="spin" /> : <BookmarkPlus size={14} />}
              Save Preset
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="preset-name-in" className="field-label">Preset Name</label>
          <input
            id="preset-name-in"
            type="text"
            className="input"
            placeholder="e.g. Ear Cleaning 700k"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
            maxLength={60}
          />
        </div>
        <div className="field">
          <label htmlFor="preset-desc-in" className="field-label">Description (optional)</label>
          <input
            id="preset-desc-in"
            type="text"
            className="input"
            placeholder="Quick note about when to use this preset"
            value={newPresetDesc}
            onChange={(e) => setNewPresetDesc(e.target.value)}
            maxLength={200}
          />
        </div>
        <div className="pipeline-strip" style={{ fontSize: 11 }}>
          {summarizeConfig(state.config)}
        </div>
      </Modal>
    </div>
  );
}
