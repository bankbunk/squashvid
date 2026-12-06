import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import {
  Zap,
  Search,
  Upload,
  ChevronDown,
  ChevronUp,
  FolderPlus,
  BookmarkPlus,
  Trash2,
  ExternalLink,
  Loader2,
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
  Shield,
} from 'lucide-react';
import {
  BUILTIN_PRESETS,
  estimateEncodeMinutes,
  estimateOutputSizeBytes,
  MAX_PARALLEL_RUNNERS,
  packFilesIntoRunners,
} from '@shared/presets.ts';
import type {
  BunkrAlbum,
  ComposerSavedState,
  EncoderConfig,
  InspectedFileItem,
  PreflightItemResult,
  PresetDefinition,
  SourceType,
  TelegramInboxItem,
} from '@shared/types.ts';
import { api, type BunkrHealth, type InspectionResponse } from '../lib/api.ts';
import { compressIndices, fmtBytes, fmtDuration, sourceLabel, summarizeConfig } from '../lib/format.ts';
import { EncoderTabs } from './EncoderTabs.tsx';
import { Modal } from './Modal.tsx';

interface LocalTorrentEntry {
  id: string;
  title: string;
  sourceUrl: string;
  totalSizeBytes: number;
  isPrivate?: boolean;
  trackerCount?: number;
  isV2Only?: boolean;
  files: InspectedFileItem[];
  selectedIds: Set<string>;
}

interface ComposerViewProps {
  state: ComposerSavedState;
  onStateChange: (next: ComposerSavedState) => void;
  customPresets: PresetDefinition[];
  onCreatePreset: (name: string, desc: string, cfg: EncoderConfig) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
  albums: BunkrAlbum[];
  onRefreshAlbums: () => Promise<void>;
  onAlbumCreated?: (album: BunkrAlbum) => void;
  bunkrHealth: BunkrHealth | null;
  runnerCores: number;
  prefillUrl?: string | null;
  onPrefillConsumed?: () => void;
  onDispatched: (count: number) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'info') => void;
}

export function ComposerView({
  state,
  onStateChange,
  customPresets,
  onCreatePreset,
  onDeletePreset,
  albums,
  onRefreshAlbums,
  onAlbumCreated,
  bunkrHealth,
  runnerCores,
  prefillUrl,
  onPrefillConsumed,
  onDispatched,
  notify,
}: ComposerViewProps) {
  const [urlsText, setUrlsText] = useState('');
  const [cookies, setCookies] = useState('');
  const [dragging, setDragging] = useState(false);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [preflights, setPreflights] = useState<Array<PreflightItemResult & { inspectionId?: string }>>([]);
  const [overrideErrors, setOverrideErrors] = useState<Record<string, boolean>>({});
  const [selectedByUrl, setSelectedByUrl] = useState<Record<string, Set<string>>>({});
  const [customNameByUrl, setCustomNameByUrl] = useState<Record<string, string>>({});
  const [customFileNames, setCustomFileNames] = useState<Record<string, Record<string, string>>>({});
  const [editingNameKey, setEditingNameKey] = useState<string | null>(null);
  const [remoteInspections, setRemoteInspections] = useState<Record<string, InspectionResponse>>({});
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
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  async function handleStartTgInbox(itemIds?: string[]) {
    if (!tgInbox.length || tgStarting) return;
    if (state.config.delivery !== 'telegram' && state.albumMode === 'create_new' && !state.newAlbumName.trim()) {
      notify('Enter a name for the new Bunkr album first', 'err');
      return;
    }
    setTgStarting(true);
    try {
      const selAlbum = albums.find((a) => String(a.id) === String(state.albumId));
      const allPre = [...BUILTIN_PRESETS, ...customPresets];
      const preObj = allPre.find((p) => p.id === state.presetId);
      const res = await api.telegramStartInbox({
        itemIds,
        presetId: state.presetId || 'custom',
        presetName: preObj?.name || 'Custom',
        config: state.config,
        albumMode: state.albumMode,
        albumId: state.albumMode === 'existing' ? state.albumId : undefined,
        albumName: state.albumMode === 'existing' ? selAlbum?.name : undefined,
        albumUrl: state.albumMode === 'existing' ? selAlbum?.url : undefined,
        newAlbumName: state.albumMode === 'create_new' ? state.newAlbumName.trim() : undefined,
        newAlbumPublic: state.newAlbumPublic,
        maxParallel: state.maxParallel,
        cookies: cookies.trim() || undefined,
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
      await refreshTgInbox(true);
      notify(`Started ${res.jobIds.length} Telegram inbox job${res.jobIds.length === 1 ? '' : 's'}!`, 'ok');
      onDispatched(res.jobIds.length);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to start Telegram inbox', 'err');
    } finally {
      setTgStarting(false);
    }
  }

  async function handleSaveTgRename(id: string) {
    try {
      await api.telegramRenameItem(id, tgEditDraft);
      setTgInbox((prev) =>
        prev.map((it) => (it.id === id ? { ...it, custom_name: tgEditDraft.trim() || null } : it)),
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

  const parsedUrls = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of urlsText.split(/\r?\n/)) {
      const t = raw.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      list.push(t);
    }
    return list.slice(0, 25);
  }, [urlsText]);

  useEffect(() => {
    if (prefillUrl) {
      setUrlsText(prefillUrl);
      onPrefillConsumed?.();
    }
  }, [prefillUrl, onPrefillConsumed]);

  // Smart auto-preflight 750ms after URL list changes (free Cloudflare Worker check!)
  useEffect(() => {
    if (!parsedUrls.length) {
      setPreflights([]);
      setLastCheckedKey('');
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
      ([, v]) => v.status === 'queued' || v.status === 'running',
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
            const vids = next.files.filter((f) => f.isVideo);
            const defaults = vids.length ? vids : next.files;
            setSelectedByUrl((prev) => ({ ...prev, [url]: new Set(defaults.map((f) => f.id)) }));
            notify(`Inspected "${next.title}" · ${next.files.length} file(s)`, 'ok');
          } else if (next.status === 'failed') {
            notify(next.error_message || 'Remote inspect failed', 'err');
          }
        } catch {
          // keep polling
        }
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [remoteInspections, notify]);

  const allPresets = useMemo(() => [...BUILTIN_PRESETS, ...customPresets], [customPresets]);
  const activePreset = useMemo(() => allPresets.find((p) => p.id === state.presetId), [allPresets, state.presetId]);

  function updateConfig(patch: Partial<EncoderConfig>) {
    onStateChange({
      ...state,
      presetId: 'custom',
      config: { ...state.config, ...patch },
    });
  }

  function applyPreset(p: PresetDefinition) {
    onStateChange({
      ...state,
      presetId: p.id,
      config: {
        ...p.config,
        // Preserve per-session delivery preferences the user set
        referer: state.config.referer,
        userAgent: state.config.userAgent,
        customName: state.config.customName,
        fallbackToRelease: state.config.fallbackToRelease,
        neverInflate: state.config.neverInflate,
        autoFitTimeout: state.config.autoFitTimeout,
        overLimitPolicy: state.config.overLimitPolicy,
        torrentWarp: state.config.torrentWarp,
      },
    });
  }

  async function runPreflight(urls = parsedUrls, silent = false) {
    if (!urls.length) return;
    setChecking(true);
    setLastCheckedKey(urls.join('\n') + '|' + state.config.sourceOverride);
    try {
      const res = await api.preflight({
        urls,
        referer: state.config.referer || undefined,
        userAgent: state.config.userAgent || undefined,
        cookie: cookies && !cookies.includes('\t') ? cookies : undefined,
        sourceOverride: state.config.sourceOverride,
      });
      setPreflights(res.items);
      // Pre-select video files automatically for any parsed torrent/Gofile/Pixeldrain album
      setSelectedByUrl((prev) => {
        const next = { ...prev };
        for (const it of res.items) {
          if (it.files?.length && !next[it.normalizedUrl]) {
            const vids = it.files.filter((f) => f.isVideo);
            next[it.normalizedUrl] = new Set((vids.length ? vids : it.files).map((f) => f.id));
          }
        }
        return next;
      });
      if (!silent) {
        const okCount = res.items.filter((i) => i.status === 'ready').length;
        notify(`Checked ${res.items.length} link(s): ${okCount} verified ready`, 'info');
      }
    } catch (err) {
      if (!silent) notify(err instanceof Error ? err.message : 'Pre-flight check failed', 'err');
    } finally {
      setChecking(false);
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
        const vids = insp.files.filter((f) => f.isVideo);
        const initialSel = new Set((vids.length ? vids : insp.files).map((f) => f.id));
        setLocalTorrents((prev) => [
          ...prev,
          {
            id: insp.id,
            title: insp.title,
            sourceUrl: insp.source_url,
            totalSizeBytes: insp.total_size_bytes || 0,
            isPrivate: Boolean(insp.is_private),
            trackerCount: insp.tracker_count,
            isV2Only: Boolean(insp.is_v2_only),
            files: insp.files,
            selectedIds: initialSel,
          },
        ]);
        notify(`Parsed "${insp.title}" (${insp.files.length} files) · 0 Actions min used`, 'ok');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not parse .torrent file', 'err');
      }
    }
  }

  async function triggerRemoteInspect(url: string, sourceType: SourceType) {
    try {
      const res = await api.startRemoteInspect({
        url,
        sourceType,
        referer: state.config.referer || undefined,
        userAgent: state.config.userAgent || undefined,
        cookies: cookies.trim() || undefined,
      });
      setRemoteInspections((prev) => ({
        ...prev,
        [url]: { id: res.id, source_url: url, source_type: sourceType, title: 'Resolving metadata…', status: 'queued', files: [] },
      }));
      notify('Remote inspect started (~20–60s, exits immediately — 0 idle min)', 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to launch remote inspect', 'err');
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

  function toggleUrlFile(url: string, id: string) {
    setSelectedByUrl((prev) => {
      const cur = new Set(prev[url] || []);
      if (cur.has(id)) cur.delete(id);
      else cur.add(id);
      return { ...prev, [url]: cur };
    });
  }

  function setUrlFileSelection(url: string, files: InspectedFileItem[], mode: 'all' | 'videos' | 'none') {
    const next =
      mode === 'none'
        ? new Set<string>()
        : mode === 'videos'
          ? new Set(files.filter((f) => f.isVideo).map((f) => f.id))
          : new Set(files.map((f) => f.id));
    setSelectedByUrl((prev) => ({ ...prev, [url]: next }));
  }

  function setLocalTorrentSelection(tid: string, mode: 'all' | 'videos' | 'none') {
    setLocalTorrents((prev) =>
      prev.map((t) => {
        if (t.id !== tid) return t;
        const sel =
          mode === 'none'
            ? new Set<string>()
            : mode === 'videos'
              ? new Set(t.files.filter((f) => f.isVideo).map((f) => f.id))
              : new Set(t.files.map((f) => f.id));
        return { ...t, selectedIds: sel };
      }),
    );
  }

  function toggleLocalTorrentFile(tid: string, fid: string) {
    setLocalTorrents((prev) =>
      prev.map((t) => {
        if (t.id !== tid) return t;
        const sel = new Set(t.selectedIds);
        if (sel.has(fid)) sel.delete(fid);
        else sel.add(fid);
        return { ...t, selectedIds: sel };
      }),
    );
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

  function formatOutputPreview(custom: string, fallbackExt: string): string {
    const stem = defaultStemForRename(custom);
    return `${stem}.${fallbackExt}`;
  }

  // Build final dispatch items
  const dispatchItems = useMemo(() => {
    const out: Array<{
      url: string;
      title?: string;
      sourceType?: SourceType;
      selectedFiles?: string;
      inspectionId?: string;
      knownSizeBytes?: number | null;
      customName?: string;
      fileNames?: Record<string, string>;
    }> = [];

    const pfMap = new Map(preflights.map((p) => [p.normalizedUrl, p]));

    for (const url of parsedUrls) {
      const pf = pfMap.get(url);
      if (pf?.status === 'error' && !overrideErrors[url]) {
        // Allow torrent whose total > 58GB if user picked a smaller subset!
        const files = remoteInspections[url]?.files || pf.files;
        const sel = selectedByUrl[url];
        if (files?.length && sel?.size) {
          const { groups: checkGroups } = packFilesIntoRunners(files, sel);
          if (checkGroups.some((g) => (g.totalBytes || 0) > 58 * 1024 ** 3)) continue;
        } else {
          continue;
        }
      }
      const rem = remoteInspections[url];
      const files = rem?.status === 'ready' ? rem.files : pf?.files;
      const sel = selectedByUrl[url];
      const baseTitle = (rem?.status === 'ready' ? rem.title : pf?.filename) || 'Video';
      const baseType: SourceType = pf?.sourceType || rem?.source_type || 'auto';
      const inspId = rem?.status === 'ready' ? rem.id : pf?.inspectionId;
      const scopedRenames = customFileNames[url] || {};

      if (files?.length && sel) {
        if (sel.size === 0) continue;
        const { groups } = packFilesIntoRunners(files, sel);
        for (const grp of groups) {
          if (grp.files.length === 1) {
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
              grp.groupedSmallCount === grp.files.length
                ? `${baseTitle} (${grp.files.length} small files)`
                : `${firstLabel} (+${grp.files.length - 1} small)`;
            out.push({
              url,
              title: label,
              sourceType: baseType,
              selectedFiles: grp.files.length < files.length ? compressIndices(grp.files.map((f) => f.id)) : 'all',
              inspectionId: inspId,
              knownSizeBytes: grp.totalBytes,
              fileNames: Object.keys(grpRenames).length > 0 ? grpRenames : undefined,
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
      });
    }

    for (const lt of localTorrents) {
      if (lt.selectedIds.size === 0) continue;
      const ltRenames = customFileNames[lt.id] || {};
      const { groups } = packFilesIntoRunners(lt.files, lt.selectedIds);
      for (const grp of groups) {
        if (grp.files.length === 1) {
          const f = grp.files[0];
          const renamed = (ltRenames[f.id] || '').trim();
          out.push({
            url: lt.sourceUrl,
            title: renamed || f.name,
            sourceType: 'torrent',
            selectedFiles: lt.files.length > 1 ? f.id : 'all',
            inspectionId: lt.id,
            knownSizeBytes: grp.totalBytes ?? lt.totalSizeBytes,
            customName: renamed || undefined,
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
            grp.groupedSmallCount === grp.files.length
              ? `${lt.title} (${grp.files.length} small files)`
              : `${firstLabel} (+${grp.files.length - 1} small)`;
          out.push({
            url: lt.sourceUrl,
            title: label,
            sourceType: 'torrent',
            selectedFiles: grp.files.length < lt.files.length ? compressIndices(grp.files.map((f) => f.id)) : 'all',
            inspectionId: lt.id,
            knownSizeBytes: grp.totalBytes ?? lt.totalSizeBytes,
            fileNames: Object.keys(grpRenames).length > 0 ? grpRenames : undefined,
          });
        }
      }
    }
    return out;
  }, [parsedUrls, preflights, overrideErrors, remoteInspections, selectedByUrl, localTorrents, customNameByUrl, customFileNames]);

  async function handleDispatch() {
    if (!dispatchItems.length) {
      notify('Add at least one valid URL or .torrent file (with ≥1 selected file).', 'err');
      return;
    }
    if (state.albumMode === 'create_new' && !state.newAlbumName.trim()) {
      notify('Enter a name for the new Bunkr album.', 'err');
      return;
    }
    setSubmitting(true);
    try {
      const chosenAlbum = albums.find((a) => String(a.id) === String(state.albumId));
      const res = await api.createJobs({
        items: dispatchItems,
        presetId: state.presetId,
        presetName: activePreset?.name || 'Custom',
        config: state.config,
        cookies: cookies.trim() || undefined,
        albumMode: state.albumMode,
        albumId: chosenAlbum ? String(chosenAlbum.id) : state.albumId || undefined,
        albumName: chosenAlbum?.name,
        albumUrl: chosenAlbum?.url,
        newAlbumName: state.newAlbumName.trim() || undefined,
        newAlbumPublic: state.newAlbumPublic,
        maxParallel: state.maxParallel,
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
      setUrlsText('');
      setPreflights([]);
      setLocalTorrents([]);
      setRemoteInspections({});
      setSelectedByUrl({});
      setCustomNameByUrl({});
      setCustomFileNames({});
      setEditingNameKey(null);
      setOverrideErrors({});
      setCookies('');
      notify(`Dispatched ${res.jobIds.length} compression job${res.jobIds.length === 1 ? '' : 's'}!`, 'ok');
      onDispatched(res.jobIds.length);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to dispatch job', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  function handleTextareaKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !submitting && dispatchItems.length > 0) {
      e.preventDefault();
      void handleDispatch();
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
  const hasTorrentSource =
    localTorrents.length > 0 ||
    state.config.sourceOverride === 'torrent' ||
    state.config.sourceOverride === 'magnet' ||
    parsedUrls.some((u) => /^magnet:/i.test(u) || /\.torrent(\?|$)/i.test(u)) ||
    preflights.some((p) => p.sourceType === 'torrent' || p.sourceType === 'magnet');
  const torrentWarpOn = state.config.torrentWarp !== false;

  return (
    <div className="stack-lg">
      {bunkrHealth && !bunkrHealth.ok ? (
        <div className="alert warn">
          <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            <strong>Bunkr check warning:</strong> {bunkrHealth.error || 'Unavailable'}.{' '}
            {state.config.fallbackToRelease
              ? 'Private GitHub Release fallback is ON — finished encodes will still be saved safely.'
              : 'Enable private GitHub Release fallback under Delivery if you want to dispatch anyway.'}
          </span>
        </div>
      ) : null}

      {/* 0. TELEGRAM BOT INBOX (shown when files/links are forwarded to @squashvidbot) */}
      {tgInbox.length > 0 ? (
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">
              <Send size={14} />
              Telegram Bot Inbox
              <span className="badge cyan">{tgInbox.length} queued</span>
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
                title="Dispatch all queued Telegram items using the preset, encoder tabs & Bunkr album selected below"
              >
                {tgStarting ? <Loader2 size={11} className="spin" /> : <Zap size={11} />}
                Start {tgInbox.length} with below settings
              </button>
            </div>
          </div>
          <div className="panel-body stack-sm">
            {tgInbox.map((it) => {
              const isEd = tgEditId === it.id;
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
                            placeholder={it.title}
                            autoFocus
                            onChange={(e) => setTgEditDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveTgRename(it.id);
                              if (e.key === 'Escape') setTgEditId(null);
                            }}
                          />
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
                              <strong>{it.custom_name}</strong>{' '}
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
                          title="Rename output file"
                          onClick={() => {
                            setTgEditId(it.id);
                            setTgEditDraft(it.custom_name || '');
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
              {checking ? 'Checking…' : 'Check Links'}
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

          {/* Pre-flight status cards */}
          {preflights.length > 0 ? (
            <div className="stack-sm">
              {preflights.map((pf) => {
                const rem = remoteInspections[pf.normalizedUrl];
                const pickerFiles = rem?.status === 'ready' ? rem.files : pf.files;
                const selSet = selectedByUrl[pf.normalizedUrl];
                const selBytes = pickerFiles && selSet
                  ? pickerFiles.filter((f) => selSet.has(f.id)).reduce((a, b) => a + (b.sizeBytes || 0), 0)
                  : 0;
                const isInspecting = rem && (rem.status === 'queued' || rem.status === 'running');

                return (
                  <div key={pf.normalizedUrl} className={`pf-item ${pf.status}`}>
                    <div className="row-between" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <div className="row-wrap" style={{ minWidth: 0, flex: 1 }}>
                        {pf.status === 'ready' ? (
                          <CheckCircle2 size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                        ) : pf.status === 'error' ? (
                          <XCircle size={14} style={{ color: 'var(--rose)', flexShrink: 0 }} />
                        ) : (
                          <HelpCircle size={14} style={{ color: 'var(--amber)', flexShrink: 0 }} />
                        )}
                        <span className="badge">{sourceLabel(pf.sourceType)}</span>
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
                                  setEditingNameKey(null);
                                }
                              }}
                              onBlur={() => setEditingNameKey(null)}
                            />
                            <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                              .{state.config.container}
                            </span>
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
                                  ? `Output: ${formatOutputPreview(customNameByUrl[pf.normalizedUrl], state.config.container)} (original: ${pf.filename || pf.normalizedUrl})`
                                  : pf.filename || pf.normalizedUrl
                              }
                            >
                              {!(pickerFiles && pickerFiles.length > 0) && customNameByUrl[pf.normalizedUrl]?.trim()
                                ? formatOutputPreview(customNameByUrl[pf.normalizedUrl], state.config.container)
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
                        {pf.needsRemoteInspect && rem?.status !== 'ready' ? (
                          <button
                            type="button"
                            className="btn btn-xs"
                            disabled={Boolean(isInspecting)}
                            onClick={() => void triggerRemoteInspect(pf.normalizedUrl, pf.sourceType)}
                            title="Runs short inspect job (~30s) then exits with 0 idle minutes"
                          >
                            {isInspecting ? <Loader2 size={11} className="spin" /> : <Radar size={11} />}
                            {isInspecting ? 'Inspecting…' : 'Remote Inspect'}
                          </button>
                        ) : null}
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

                    <div style={{ fontSize: 11.5, color: 'var(--text-2)' }}>{pf.message}</div>

                    {pf.duplicateJob ? (
                      <div className="alert warn" style={{ padding: '6px 9px', fontSize: 11.5 }}>
                        <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
                        <span style={{ flex: 1 }}>
                          Already compressed with <strong>{pf.duplicateJob.presetName}</strong>.
                        </span>
                        {pf.duplicateJob.albumUrl || pf.duplicateJob.firstUrl ? (
                          <a
                            href={pf.duplicateJob.albumUrl || pf.duplicateJob.firstUrl}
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
                      const packed = selSet ? packFilesIntoRunners(pickerFiles, selSet) : { groups: [], smallGroupedTotal: 0 };
                      const scopeMap = customFileNames[pf.normalizedUrl] || {};
                      const renamedCount = Object.values(scopeMap).filter((v) => v.trim()).length;
                      return (
                      <div className="file-picker-box">
                        <div className="file-picker-bar">
                          <span className="mono" style={{ color: 'var(--text-2)' }}>
                            {selSet?.size ?? 0} / {pickerFiles.length} selected
                            {selBytes > 0 ? ` · ${fmtBytes(selBytes)}` : ''}
                            {packed.groups.length > 0 ? (
                              <span style={{ color: 'var(--accent-bright)' }}>
                                {` → ${packed.groups.length} runner${packed.groups.length === 1 ? '' : 's'}`}
                                {packed.smallGroupedTotal > 0 ? ` (${packed.smallGroupedTotal} <200MB grouped)` : ''}
                              </span>
                            ) : null}
                            {renamedCount > 0 ? (
                              <span style={{ color: 'var(--cyan)' }}>{` · ${renamedCount} renamed`}</span>
                            ) : null}
                          </span>
                          <div className="row" style={{ gap: 4 }}>
                            {renamedCount > 0 ? (
                              <button type="button" className="btn btn-xs btn-ghost" onClick={() => resetScopeFileNames(pf.normalizedUrl)}>
                                <RotateCcw size={10} /> Reset names
                              </button>
                            ) : null}
                            <button type="button" className="btn btn-xs" onClick={() => setUrlFileSelection(pf.normalizedUrl, pickerFiles, 'videos')}>
                              Videos only
                            </button>
                            <button type="button" className="btn btn-xs" onClick={() => setUrlFileSelection(pf.normalizedUrl, pickerFiles, 'all')}>
                              All
                            </button>
                            <button type="button" className="btn btn-xs" onClick={() => setUrlFileSelection(pf.normalizedUrl, pickerFiles, 'none')}>
                              None
                            </button>
                          </div>
                        </div>
                        <div className="file-picker-list">
                          {pickerFiles.map((f) => {
                            const rowKey = `file::${pf.normalizedUrl}::${f.id}`;
                            const isEd = editingNameKey === rowKey;
                            const customVal = (scopeMap[f.id] || '').trim();
                            return (
                              <div key={f.id} className="file-picker-row">
                                <input
                                  type="checkbox"
                                  checked={Boolean(selSet?.has(f.id))}
                                  onChange={() => toggleUrlFile(pf.normalizedUrl, f.id)}
                                  aria-label={`Select ${f.name}`}
                                />
                                {isEd ? (
                                  <div className="row" style={{ flex: 1, minWidth: 0, gap: 4 }}>
                                    <input
                                      type="text"
                                      className="input mono file-rename-input"
                                      aria-label={`Rename ${f.name}`}
                                      placeholder={defaultStemForRename(f.name)}
                                      value={scopeMap[f.id] ?? ''}
                                      autoFocus
                                      onChange={(e) => setFileCustomName(pf.normalizedUrl, f.id, e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === 'Escape') {
                                          e.preventDefault();
                                          setEditingNameKey(null);
                                        }
                                      }}
                                      onBlur={() => setEditingNameKey(null)}
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs file-rename-btn"
                                      title="Done"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => setEditingNameKey(null)}
                                    >
                                      <Check size={11} />
                                    </button>
                                  </div>
                                ) : (
                                  <span
                                    className="file-picker-name"
                                    style={{ color: customVal ? 'var(--accent-bright)' : undefined }}
                                    title={customVal ? `Output: ${customVal} (original: ${f.path})` : f.path}
                                    onClick={() => toggleUrlFile(pf.normalizedUrl, f.id)}
                                  >
                                    {customVal || f.path}
                                    {customVal ? (
                                      <span style={{ color: 'var(--text-3)', marginLeft: 6, fontSize: 10.5 }}>
                                        (was {f.name})
                                      </span>
                                    ) : null}
                                  </span>
                                )}
                                {!isEd ? (
                                  <>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-xs file-rename-btn"
                                      title="Rename output file"
                                      aria-label={`Rename ${f.name}`}
                                      onClick={() => {
                                        if (!scopeMap[f.id]) {
                                          setFileCustomName(pf.normalizedUrl, f.id, defaultStemForRename(f.name));
                                        }
                                        setEditingNameKey(rowKey);
                                      }}
                                    >
                                      <Pencil size={10} />
                                    </button>
                                    {customVal ? (
                                      <button
                                        type="button"
                                        className="btn btn-ghost btn-xs file-rename-btn"
                                        title="Revert filename"
                                        aria-label={`Revert ${f.name}`}
                                        onClick={() => setFileCustomName(pf.normalizedUrl, f.id, '')}
                                      >
                                        <X size={10} />
                                      </button>
                                    ) : null}
                                  </>
                                ) : null}
                                {f.isVideo ? <span className="badge green">vid</span> : <span className="badge">{f.ext || 'file'}</span>}
                                {f.resolution ? <span className="badge">{f.resolution}</span> : null}
                                {f.durationSec ? <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>{fmtDuration(f.durationSec)}</span> : null}
                                <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)', minWidth: 66, textAlign: 'right' }}>
                                  {fmtBytes(f.sizeBytes)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                      );
                    })() : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* Locally dropped .torrent files */}
          {localTorrents.map((lt) => {
            const selBytes = lt.files.filter((f) => lt.selectedIds.has(f.id)).reduce((a, b) => a + (b.sizeBytes || 0), 0);
            const ltPacked = packFilesIntoRunners(lt.files, lt.selectedIds);
            const ltScope = customFileNames[lt.id] || {};
            const ltRenamedCount = Object.values(ltScope).filter((v) => v.trim()).length;
            return (
              <div key={lt.id} className="pf-item ready">
                <div className="row-between">
                  <div className="row-wrap">
                    <CheckCircle2 size={14} style={{ color: 'var(--accent)' }} />
                    <span className="badge green">Local .torrent</span>
                    {lt.isPrivate ? (
                      <span
                        className="badge amber"
                        title="Private tracker torrent: DHT/PEX/public trackers are disabled automatically and the runner seeds during encode to help your ratio (downloads still count toward your tracker ratio)."
                      >
                        Private · Ratio counts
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
                    <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{lt.title}</span>
                    <span className="badge cyan">{fmtBytes(selBytes)} selected</span>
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
                <div className="file-picker-box">
                  <div className="file-picker-bar">
                    <span className="mono" style={{ color: 'var(--text-2)' }}>
                      {lt.selectedIds.size} / {lt.files.length} selected · Total {fmtBytes(lt.totalSizeBytes)}
                      {ltPacked.groups.length > 0 ? (
                        <span style={{ color: 'var(--accent-bright)' }}>
                          {` → ${ltPacked.groups.length} runner${ltPacked.groups.length === 1 ? '' : 's'}`}
                          {ltPacked.smallGroupedTotal > 0 ? ` (${ltPacked.smallGroupedTotal} <200MB grouped)` : ''}
                        </span>
                      ) : null}
                      {ltRenamedCount > 0 ? (
                        <span style={{ color: 'var(--cyan)' }}>{` · ${ltRenamedCount} renamed`}</span>
                      ) : null}
                    </span>
                    <div className="row" style={{ gap: 4 }}>
                      {ltRenamedCount > 0 ? (
                        <button type="button" className="btn btn-xs btn-ghost" onClick={() => resetScopeFileNames(lt.id)}>
                          <RotateCcw size={10} /> Reset names
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-xs" onClick={() => setLocalTorrentSelection(lt.id, 'videos')}>Videos only</button>
                      <button type="button" className="btn btn-xs" onClick={() => setLocalTorrentSelection(lt.id, 'all')}>All</button>
                      <button type="button" className="btn btn-xs" onClick={() => setLocalTorrentSelection(lt.id, 'none')}>None</button>
                    </div>
                  </div>
                  <div className="file-picker-list">
                    {lt.files.map((f) => {
                      const rowKey = `file::${lt.id}::${f.id}`;
                      const isEd = editingNameKey === rowKey;
                      const customVal = (ltScope[f.id] || '').trim();
                      return (
                        <div key={f.id} className="file-picker-row">
                          <input
                            type="checkbox"
                            checked={lt.selectedIds.has(f.id)}
                            onChange={() => toggleLocalTorrentFile(lt.id, f.id)}
                            aria-label={`Select ${f.name}`}
                          />
                          {isEd ? (
                            <div className="row" style={{ flex: 1, minWidth: 0, gap: 4 }}>
                              <input
                                type="text"
                                className="input mono file-rename-input"
                                aria-label={`Rename ${f.name}`}
                                placeholder={defaultStemForRename(f.name)}
                                value={ltScope[f.id] ?? ''}
                                autoFocus
                                onChange={(e) => setFileCustomName(lt.id, f.id, e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === 'Escape') {
                                    e.preventDefault();
                                    setEditingNameKey(null);
                                  }
                                }}
                                onBlur={() => setEditingNameKey(null)}
                              />
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs file-rename-btn"
                                title="Done"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => setEditingNameKey(null)}
                              >
                                <Check size={11} />
                              </button>
                            </div>
                          ) : (
                            <span
                              className="file-picker-name"
                              style={{ color: customVal ? 'var(--accent-bright)' : undefined }}
                              title={customVal ? `Output: ${customVal} (original: ${f.path})` : f.path}
                              onClick={() => toggleLocalTorrentFile(lt.id, f.id)}
                            >
                              {customVal || f.path}
                              {customVal ? (
                                <span style={{ color: 'var(--text-3)', marginLeft: 6, fontSize: 10.5 }}>
                                  (was {f.name})
                                </span>
                              ) : null}
                            </span>
                          )}
                          {!isEd ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs file-rename-btn"
                                title="Rename output file"
                                aria-label={`Rename ${f.name}`}
                                onClick={() => {
                                  if (!ltScope[f.id]) {
                                    setFileCustomName(lt.id, f.id, defaultStemForRename(f.name));
                                  }
                                  setEditingNameKey(rowKey);
                                }}
                              >
                                <Pencil size={10} />
                              </button>
                              {customVal ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs file-rename-btn"
                                  title="Revert filename"
                                  aria-label={`Revert ${f.name}`}
                                  onClick={() => setFileCustomName(lt.id, f.id, '')}
                                >
                                  <X size={10} />
                                </button>
                              ) : null}
                            </>
                          ) : null}
                          {f.isVideo ? <span className="badge green">vid</span> : <span className="badge">{f.ext || 'file'}</span>}
                          <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)', minWidth: 66, textAlign: 'right' }}>
                            {fmtBytes(f.sizeBytes)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Contextual Cloudflare WARP toggle — shown only for torrent / magnet sources */}
          {hasTorrentSource ? (
            <div className={`warp-bar ${torrentWarpOn ? 'is-on' : ''}`}>
              <label htmlFor="torrent-warp-switch" className="warp-bar-label">
                <div className="row" style={{ gap: 9, minWidth: 0, flex: 1 }}>
                  <Shield
                    size={15}
                    style={{ color: torrentWarpOn ? 'var(--accent-bright)' : 'var(--text-3)', flexShrink: 0 }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-1)' }}>
                        Cloudflare WARP Tunnel
                      </span>
                      <span className={`badge ${torrentWarpOn ? 'green' : ''}`}>
                        {torrentWarpOn ? 'WARP ON' : 'Direct Azure'}
                      </span>
                    </div>
                    <span className="check-sub">
                      {torrentWarpOn
                        ? 'Routes torrent traffic via isolated Free WARP (TCP+UDP) inside the runner — never touches your VPS'
                        : 'Direct GitHub Actions Azure network (best for fast public swarms without datacenter IP blocks)'}
                    </span>
                  </div>
                </div>
                <input
                  id="torrent-warp-switch"
                  type="checkbox"
                  {...({ switch: '' } as Record<string, string>)}
                  checked={torrentWarpOn}
                  onChange={(e) =>
                    onStateChange({
                      ...state,
                      config: { ...state.config, torrentWarp: e.target.checked },
                    })
                  }
                />
              </label>
            </div>
          ) : null}
        </div>
      </section>

      {/* 2. PRESETS & HANDBRAKE-GRADE SETTINGS */}
      <section className="panel">
        <div className="panel-head">
          <h2 className="panel-title">
            Encoding Preset
            <span className="badge green">{activePreset?.name || 'Custom'}</span>
          </h2>
          <div className="row" style={{ gap: 6 }}>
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

        <div className="panel-body stack-md">
          <div className="preset-grid">
            {allPresets.map((p) => {
              const selected = state.presetId === p.id;
              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  className={`preset-card ${selected ? 'selected' : ''}`}
                  title={p.description}
                  onClick={() => applyPreset(p)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      applyPreset(p);
                    }
                  }}
                >
                  <div className="preset-name">
                    <span style={{ paddingRight: p.builtIn ? 0 : 18 }}>{p.name}</span>
                  </div>
                  <div className="row-between" style={{ gap: 6 }}>
                    <span className={`badge ${p.id === 'asmr-smart-crf' ? 'green' : p.id === 'asmr-950k-match' ? 'cyan' : ''}`}>
                      {p.badge}
                    </span>
                    <span className="preset-est">{p.estLabel}</span>
                  </div>
                  {!p.builtIn ? (
                    <button
                      type="button"
                      className="preset-del"
                      title="Delete custom preset"
                      aria-label={`Delete preset ${p.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeletePreset(p.id);
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  ) : null}
                </div>
              );
            })}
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
          />
        ) : null}
      </section>

      {/* 3. DESTINATION & DISPATCH BAR */}
      <section className="panel">
        <div className="panel-body stack-md">
          <div className="row-between" style={{ flexWrap: 'wrap', gap: 14 }}>
            <div className="stack-sm" style={{ flex: '1 1 420px' }}>
              <div className="field-label">
                <span>Bunkr Album Destination</span>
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
              <div className="row-wrap">
                <div className="segmented">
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
                  <select
                    aria-label="Choose existing Bunkr album"
                    className="select"
                    style={{ width: 'auto', minWidth: 210, flex: '1 1 210px' }}
                    value={state.albumId}
                    onChange={(e) => onStateChange({ ...state, albumId: e.target.value })}
                  >
                    <option value="">Select album…</option>
                    {albums.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {a.name} ({a.uploads ?? 0} files)
                      </option>
                    ))}
                  </select>
                ) : null}

                {state.albumMode === 'create_new' ? (
                  <div className="row" style={{ flex: '1 1 240px' }}>
                    <input
                      type="text"
                      className="input"
                      aria-label="New album name"
                      placeholder="New album name…"
                      value={state.newAlbumName}
                      onChange={(e) => onStateChange({ ...state, newAlbumName: e.target.value })}
                    />
                    <label className="check-row" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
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
                  <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>
                    <FolderPlus size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                    Creates a fresh private album named after the first video
                  </span>
                ) : null}
              </div>
            </div>

            {dispatchItems.length > 1 ? (() => {
              const sliderMax = Math.min(MAX_PARALLEL_RUNNERS, Math.max(2, dispatchItems.length));
              const activeParallel = Math.max(1, Math.min(state.maxParallel, sliderMax));
              return (
                <div
                  className="field"
                  style={{ width: 170 }}
                  title={`Up to ${MAX_PARALLEL_RUNNERS} concurrent Linux runners (GitHub Free limit)${state.maxParallel > sliderMax ? ` · Saved cap: ${state.maxParallel}×` : ''}`}
                >
                  <label htmlFor="max-parallel" className="field-label">
                    Parallel Runners
                    <span className="mono" style={{ color: 'var(--accent-bright)' }}>
                      {activeParallel}×
                      {sliderMax < MAX_PARALLEL_RUNNERS && state.maxParallel > sliderMax ? (
                        <span style={{ color: 'var(--text-3)', fontWeight: 400 }}> / {state.maxParallel}</span>
                      ) : null}
                    </span>
                  </label>
                  <input
                    id="max-parallel"
                    type="range"
                    min={1}
                    max={sliderMax}
                    value={activeParallel}
                    onChange={(e) => onStateChange({ ...state, maxParallel: Number(e.target.value) })}
                  />
                </div>
              );
            })() : null}

            <button
              type="button"
              className="btn btn-primary btn-lg"
              style={{ minWidth: 215 }}
              disabled={submitting || dispatchItems.length === 0}
              onClick={() => void handleDispatch()}
            >
              {submitting ? <Loader2 size={16} className="spin" /> : <Zap size={16} />}
              {submitting
                ? 'Dispatching…'
                : dispatchItems.length > 1
                  ? `Compress ${dispatchItems.length} Videos`
                  : 'Start Compression'}
              {!submitting && dispatchItems.length > 0 ? <span className="kbd hide-sm">Ctrl↵</span> : null}
            </button>
          </div>
        </div>
      </section>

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
