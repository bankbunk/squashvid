import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Folder,
  ImagePlus,
  Maximize2,
  Minimize2,
  Pencil,
  RotateCcw,
  Search,
  WrapText,
  X,
} from 'lucide-react';
import { packFilesIntoRunners } from '@shared/presets.ts';
import { groupSplitArchiveItems, type SplitArchiveGroup } from '@shared/split-archives.ts';
import type {
  InspectedFileItem,
  SeedboxCleanupPolicy,
  TorrentDownloadEngine,
  TorrentPackMode,
  TorrentTrackerTier,
} from '@shared/types.ts';
import { fmtBytes, fmtDuration, formatBunkrAlbumUrl } from '../lib/format.ts';

type TypeFilter = 'all' | 'on_box' | 'videos' | 'other' | 'undownloaded';
type SortMode = 'default' | 'seedbox' | 'name' | 'size_desc' | 'size_asc';

function isFileReadyOnBox(f: InspectedFileItem): boolean {
  return typeof f.progress === 'number' && f.progress >= 0.999;
}

function isFileActiveOnBox(f: InspectedFileItem): boolean {
  if (typeof f.progress !== 'number') return false;
  return f.progress >= 0.999 || (typeof f.seedboxPriority === 'number' ? f.seedboxPriority > 0 : f.progress > 0);
}

export interface TorrentFileBrowserProps {
  scopeKey: string;
  rootTitle: string;
  files: InspectedFileItem[];
  selectedIds: Set<string>;
  onSelectedIdsChange: (next: Set<string>) => void;
  customNames: Record<string, string>;
  onSetCustomName: (fileId: string, val: string) => void;
  onResetNames: () => void;
  editingNameKey: string | null;
  onEditingNameKeyChange: (key: string | null) => void;
  showTorrentControls?: boolean;
  isPublicRepo?: boolean;
  isPrivate?: boolean;
  trackerTier?: TorrentTrackerTier;
  trackerLabel?: string | null;
  noCompress?: boolean;
  onNoCompressChange?: (v: boolean) => void;
  bundleNonVideo?: boolean;
  onBundleNonVideoChange?: (v: boolean) => void;
  packZip?: boolean;
  onPackZipChange?: (v: boolean) => void;
  packMode?: TorrentPackMode;
  onPackModeChange?: (m: TorrentPackMode) => void;
  seedboxAvailable?: boolean;
  seedboxLabel?: string;
  seedboxLocked?: boolean;
  alreadyOnSeedbox?: boolean;
  seedboxReason?: string | null;
  seedboxExtraDownloadBytes?: number;
  seedboxSpaceError?: string | null;
  downloadEngine?: TorrentDownloadEngine;
  onDownloadEngineChange?: (e: TorrentDownloadEngine) => void;
  seedboxCleanup?: SeedboxCleanupPolicy;
  onSeedboxCleanupChange?: (c: SeedboxCleanupPolicy) => void;
  seedboxRatioLimit?: number | null;
  onSeedboxRatioLimitChange?: (r: number | null) => void;
  defaultPrivateRatio?: number;
}

function defaultStemForRename(name: string): string {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot > 0) {
    const ext = trimmed.slice(dot).toLowerCase();
    if (/^\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts|mts|mpg|mpeg|m4a|opus|ogg|flac|mp3|wav|aac|zip|7z|rar|jpg|jpeg|png|webp)$/.test(ext)) {
      return trimmed.slice(0, dot);
    }
  }
  return trimmed;
}

function getCleanRelPath(file: InspectedFileItem, rootTitle: string): string {
  if (file.relPath) return file.relPath;
  const raw = file.path || file.name;
  const prefix = `${rootTitle}/`;
  if (rootTitle && raw.startsWith(prefix)) return raw.slice(prefix.length);
  const idx = raw.indexOf('/');
  // If path starts with a long single top-level directory matching rootTitle loosely, strip it
  if (idx > 0 && rootTitle && raw.slice(0, idx).toLowerCase() === rootTitle.toLowerCase()) {
    return raw.slice(idx + 1);
  }
  return raw;
}

function getFolderOf(rel: string): string {
  const slash = rel.lastIndexOf('/');
  return slash > 0 ? rel.slice(0, slash) : '';
}

function normalizeStem(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.(jpg|jpeg|png|webp|bmp|gif|srt|ass|vtt|sub|nfo)$/i, '')
    .replace(/\.(mp4|m4v|mkv|webm|mov|avi|wmv|flv|ts|m2ts)$/i, '')
    .trim();
}

export function TorrentFileBrowser({
  scopeKey,
  rootTitle,
  files,
  selectedIds,
  onSelectedIdsChange,
  customNames,
  onSetCustomName,
  onResetNames,
  editingNameKey,
  onEditingNameKeyChange,
  showTorrentControls = false,
  isPublicRepo = false,
  isPrivate = false,
  trackerTier,
  trackerLabel = null,
  noCompress = false,
  onNoCompressChange,
  bundleNonVideo = false,
  onBundleNonVideoChange,
  packZip = false,
  onPackZipChange,
  packMode = 'balanced',
  onPackModeChange,
  seedboxAvailable = false,
  seedboxLabel = 'Seedbox',
  seedboxLocked = false,
  alreadyOnSeedbox = false,
  seedboxReason = null,
  seedboxExtraDownloadBytes = 0,
  seedboxSpaceError = null,
  downloadEngine = 'runner',
  onDownloadEngineChange,
  seedboxCleanup = 'keep_seeding',
  onSeedboxCleanupChange,
  seedboxRatioLimit = null,
  onSeedboxRatioLimitChange,
  defaultPrivateRatio = 1,
}: TorrentFileBrowserProps) {
  const splitAnalysis = useMemo(
    () =>
      groupSplitArchiveItems(
        files,
        (f) => f.path || f.relPath || f.name,
        (f) => f.sizeBytes,
      ),
    [files],
  );

  const initialView = useMemo(() => {
    const hasProg = files.some((f) => typeof f.progress === 'number');
    const activeOnBox = hasProg ? files.filter(isFileActiveOnBox) : [];
    const isPartialOnBox = hasProg && activeOnBox.length > 0 && activeOnBox.length < files.length;
    const unprocessedOnBox = activeOnBox.filter(
      (f) => f.history?.status !== 'completed' && f.history?.status !== 'active',
    ).length;
    const vidCnt = files.filter((f) => f.isVideo || splitAnalysis.itemToGroup.has(f)).length;
    const otherCnt = files.length - vidCnt;
    let defaultTab: TypeFilter = 'all';
    if (isPartialOnBox && unprocessedOnBox > 0) {
      defaultTab = 'on_box';
    } else if (!noCompress && vidCnt > 0 && otherCnt > 0) {
      defaultTab = 'videos';
    }
    return {
      defaultTab,
      defaultSort: (isPartialOnBox ? 'seedbox' : 'default') as SortMode,
    };
  }, [files, noCompress, splitAnalysis]);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(() => initialView.defaultTab);
  const [sortMode, setSortMode] = useState<SortMode>(() => initialView.defaultSort);
  const [expanded, setExpanded] = useState(false);
  const [wrapNames, setWrapNames] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [expandedSplits, setExpandedSplits] = useState<Record<string, boolean>>({});
  const lastClickedIdRef = useRef<string | null>(null);

  const counts = useMemo(() => {
    let videos = 0;
    let other = 0;
    let done = 0;
    let running = 0;
    let selNonVideo = 0;
    let selBytes = 0;
    let totalBytes = 0;
    let hasSeedboxProg = false;
    let onBoxReady = 0;
    let onBoxActive = 0;
    for (const f of files) {
      totalBytes += f.sizeBytes || 0;
      const inSplit = splitAnalysis.itemToGroup.has(f);
      if (f.isVideo || inSplit) videos++;
      else other++;
      if (f.history?.status === 'completed') done++;
      else if (f.history?.status === 'active') running++;
      if (typeof f.progress === 'number') {
        hasSeedboxProg = true;
        if (isFileReadyOnBox(f)) onBoxReady++;
        if (isFileActiveOnBox(f)) onBoxActive++;
      }
      if (selectedIds.has(f.id)) {
        selBytes += f.sizeBytes || 0;
        if (!f.isVideo && !inSplit) selNonVideo++;
      }
    }
    return {
      videos,
      other,
      done,
      running,
      undownloaded: files.length - done,
      selNonVideo,
      selBytes,
      totalBytes,
      hasSeedboxProg,
      onBoxReady,
      onBoxActive,
      isPartialOnBox: hasSeedboxProg && onBoxActive > 0 && onBoxActive < files.length,
    };
  }, [files, selectedIds, splitAnalysis]);

  const enriched = useMemo(() => {
    return files.map((f, origIdx) => {
      const rel = getCleanRelPath(f, rootTitle);
      const folder = getFolderOf(rel);
      const baseName = rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel;
      return { file: f, origIdx, rel, folder, baseName };
    });
  }, [files, rootTitle]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const filtered = enriched.filter(({ file, rel }) => {
      const inSplit = splitAnalysis.itemToGroup.has(file);
      if (typeFilter === 'on_box' && !isFileActiveOnBox(file)) return false;
      if (typeFilter === 'videos' && !file.isVideo && !inSplit) return false;
      if (typeFilter === 'other' && (file.isVideo || inSplit)) return false;
      if (typeFilter === 'undownloaded' && file.history?.status === 'completed') return false;
      if (tokens.length > 0) {
        const sg = splitAnalysis.itemToGroup.get(file);
        const hay = `${rel} ${file.name}${sg ? ` ${sg.displayName} ${sg.formatLabel}` : ''}`.toLowerCase();
        for (const t of tokens) {
          if (!hay.includes(t)) return false;
        }
      }
      return true;
    });

    if (sortMode === 'seedbox') {
      const rank = (f: InspectedFileItem) => (isFileReadyOnBox(f) ? 0 : isFileActiveOnBox(f) ? 1 : 2);
      return [...filtered].sort((a, b) => {
        const ra = rank(a.file);
        const rb = rank(b.file);
        if (ra !== rb) return ra - rb;
        return a.origIdx - b.origIdx;
      });
    }
    if (sortMode === 'name') {
      return [...filtered].sort((a, b) => a.baseName.localeCompare(b.baseName, undefined, { numeric: true, sensitivity: 'base' }));
    }
    if (sortMode === 'size_desc') {
      return [...filtered].sort((a, b) => (b.file.sizeBytes || 0) - (a.file.sizeBytes || 0));
    }
    if (sortMode === 'size_asc') {
      return [...filtered].sort((a, b) => (a.file.sizeBytes || 0) - (b.file.sizeBytes || 0));
    }
    return filtered;
  }, [enriched, search, typeFilter, sortMode]);

  // Group by folder when there are 2+ distinct folders (e.g. Root videos + SCR - 2022 screenshots)
  const folderGroups = useMemo(() => {
    const map = new Map<string, typeof visibleItems>();
    for (const item of visibleItems) {
      const list = map.get(item.folder) || [];
      list.push(item);
      map.set(item.folder, list);
    }
    // Put video-heavy / root folder first so videos are immediately front-and-center!
    const entries = Array.from(map.entries()).sort((a, b) => {
      const aVids = a[1].filter((x) => x.file.isVideo).length;
      const bVids = b[1].filter((x) => x.file.isVideo).length;
      if (aVids !== bVids) return bVids - aVids;
      return a[0].localeCompare(b[0]);
    });
    return entries.map(([folder, items]) => ({
      folder,
      label: folder || 'Root / Main Files',
      items,
      totalBytes: items.reduce((acc, x) => acc + (x.file.sizeBytes || 0), 0),
    }));
  }, [visibleItems]);

  const useFolders = folderGroups.length > 1;

  // Flat ordered visible IDs matching exact display order (for Shift+Click range selection)
  const orderedVisibleIds = useMemo(() => {
    const out: string[] = [];
    for (const g of folderGroups) {
      if (useFolders && collapsedFolders[g.folder]) continue;
      for (const it of g.items) out.push(it.file.id);
    }
    return out;
  }, [folderGroups, useFolders, collapsedFolders]);

  // Detect matching companion non-video files (e.g. *.mp4.jpg in SCR - 2022/) for currently selected videos
  const matchingCompanionIds = useMemo(() => {
    if (counts.other === 0 || counts.videos === 0) return [];
    const selVidStems = new Set<string>();
    for (const f of files) {
      if (f.isVideo && selectedIds.has(f.id)) {
        const st = normalizeStem(f.name);
        if (st.length >= 4) selVidStems.add(st);
      }
    }
    if (selVidStems.size === 0) return [];
    const ids: string[] = [];
    for (const f of files) {
      if (f.isVideo || selectedIds.has(f.id)) continue;
      if (selVidStems.has(normalizeStem(f.name))) ids.push(f.id);
    }
    return ids;
  }, [files, selectedIds, counts.other, counts.videos]);

  const packed = useMemo(
    () =>
      packFilesIntoRunners(files, selectedIds, undefined, {
        mode: showTorrentControls ? packMode : 'parallel',
        noCompress: showTorrentControls ? noCompress : false,
        packAllZip: showTorrentControls ? noCompress && packZip : false,
        oneVideoPerRunner: !showTorrentControls || Boolean(isPublicRepo),
      }),
    [files, selectedIds, showTorrentControls, packMode, noCompress, packZip, isPublicRepo],
  );

  const renamedCount = useMemo(
    () => Object.values(customNames).filter((v) => v.trim()).length,
    [customNames],
  );

  function toggleSingle(id: string) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    lastClickedIdRef.current = id;
    onSelectedIdsChange(next);
  }

  function selectRangeTo(targetId: string) {
    const anchor = lastClickedIdRef.current;
    if (!anchor) {
      toggleSingle(targetId);
      return;
    }
    const aIdx = orderedVisibleIds.indexOf(anchor);
    const bIdx = orderedVisibleIds.indexOf(targetId);
    if (aIdx === -1 || bIdx === -1) {
      toggleSingle(targetId);
      return;
    }
    const lo = Math.min(aIdx, bIdx);
    const hi = Math.max(aIdx, bIdx);
    const shouldCheck = !selectedIds.has(targetId);
    const next = new Set(selectedIds);
    for (let i = lo; i <= hi; i++) {
      if (shouldCheck) next.add(orderedVisibleIds[i]);
      else next.delete(orderedVisibleIds[i]);
    }
    lastClickedIdRef.current = targetId;
    onSelectedIdsChange(next);
  }

  function handleRowActivate(id: string, shiftKey: boolean) {
    if (shiftKey) selectRangeTo(id);
    else toggleSingle(id);
  }

  function toggleFolderSelection(folderItems: typeof visibleItems) {
    const allSel = folderItems.every((x) => selectedIds.has(x.file.id));
    const next = new Set(selectedIds);
    for (const x of folderItems) {
      if (allSel) next.delete(x.file.id);
      else next.add(x.file.id);
    }
    onSelectedIdsChange(next);
  }

  function applyQuickSelect(mode: 'on_box' | 'undownloaded' | 'videos' | 'all' | 'none') {
    if (mode === 'none') {
      onSelectedIdsChange(new Set());
      return;
    }
    if (mode === 'all') {
      const next = new Set<string>();
      for (const x of visibleItems) {
        const sg = splitAnalysis.itemToGroup.get(x.file);
        if (sg) {
          for (const sf of sg.items) next.add(sf.id);
        } else {
          next.add(x.file.id);
        }
      }
      onSelectedIdsChange(next);
      return;
    }
    if (mode === 'on_box') {
      const activeBox = files.filter(isFileActiveOnBox);
      const boxVids = activeBox.filter((f) => f.isVideo);
      const pool = boxVids.length ? boxVids : activeBox;
      const fresh = pool.filter((f) => f.history?.status !== 'completed' && f.history?.status !== 'active');
      onSelectedIdsChange(new Set((fresh.length ? fresh : pool).map((f) => f.id)));
      return;
    }
    if (mode === 'videos') {
      const base = typeFilter === 'on_box' ? files.filter(isFileActiveOnBox) : files;
      onSelectedIdsChange(
        new Set(base.filter((f) => f.isVideo || splitAnalysis.itemToGroup.has(f)).map((f) => f.id)),
      );
      return;
    }
    // not-yet-compressed videos (scoped to on-box files when viewing On Box tab)
    const base = typeFilter === 'on_box' ? files.filter(isFileActiveOnBox) : files;
    const vidOrSplit = base.filter((f) => f.isVideo || splitAnalysis.itemToGroup.has(f));
    const pool = vidOrSplit.length ? vidOrSplit : base;
    onSelectedIdsChange(
      new Set(pool.filter((f) => f.history?.status !== 'completed' && f.history?.status !== 'active').map((f) => f.id)),
    );
  }

  function toggleSplitGroupSelection(grp: SplitArchiveGroup<InspectedFileItem>) {
    const allSel = grp.items.every((f) => selectedIds.has(f.id));
    const next = new Set(selectedIds);
    for (const f of grp.items) {
      if (allSel) next.delete(f.id);
      else next.add(f.id);
    }
    onSelectedIdsChange(next);
  }

  function renderSplitGroupRow(grp: SplitArchiveGroup<InspectedFileItem>) {
    const headFile = grp.items[0];
    const rowKey = `file::${scopeKey}::${headFile.id}`;
    const isEd = editingNameKey === rowKey;
    const customVal = (customNames[headFile.id] || '').trim();
    const selCount = grp.items.filter((f) => selectedIds.has(f.id)).length;
    const allChecked = selCount === grp.items.length && grp.items.length > 0;
    const someChecked = selCount > 0 && !allChecked;
    const isOpen = Boolean(expandedSplits[grp.key]);
    const displayText = customVal ? defaultStemForRename(customVal) : grp.displayName;

    return (
      <div key={`split::${grp.key}`}>
        <div
          className={`file-picker-row${allChecked || someChecked ? ' is-checked' : ''}`}
          onClick={() => {
            if (isEd) return;
            toggleSplitGroupSelection(grp);
          }}
        >
          <input
            type="checkbox"
            checked={allChecked}
            ref={(el) => {
              if (el) el.indeterminate = someChecked;
            }}
            onChange={() => toggleSplitGroupSelection(grp)}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${grp.formatLabel} ${grp.displayName} (${grp.items.length} parts)`}
          />
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            style={{ padding: '0 3px', height: 20, minWidth: 20 }}
            onClick={(e) => {
              e.stopPropagation();
              setExpandedSplits((prev) => ({ ...prev, [grp.key]: !prev[grp.key] }));
            }}
            aria-expanded={isOpen}
            aria-label={isOpen ? `Hide ${grp.items.length} parts` : `Show ${grp.items.length} parts`}
            title={isOpen ? 'Hide volume parts' : 'Show volume parts'}
          >
            {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <Archive size={13} style={{ color: grp.complete ? 'var(--cyan)' : 'var(--amber)', flexShrink: 0 }} />
          {isEd ? (
            <div className="row" style={{ flex: 1, minWidth: 0, gap: 4 }} onClick={(e) => e.stopPropagation()}>
              <input
                type="text"
                className="input mono file-rename-input"
                aria-label={`Rename output video for ${grp.displayName}`}
                placeholder={grp.displayName}
                value={customNames[headFile.id] ?? ''}
                autoFocus
                onChange={(e) => onSetCustomName(headFile.id, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === 'Escape') {
                    e.preventDefault();
                    const cur = (customNames[headFile.id] || '').trim();
                    if (cur) onSetCustomName(headFile.id, defaultStemForRename(cur));
                    onEditingNameKeyChange(null);
                  }
                }}
                onBlur={() => {
                  const cur = (customNames[headFile.id] || '').trim();
                  if (cur) onSetCustomName(headFile.id, defaultStemForRename(cur));
                  onEditingNameKeyChange(null);
                }}
              />
              <button
                type="button"
                className="btn btn-ghost btn-xs file-rename-btn"
                title="Done"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onEditingNameKeyChange(null)}
              >
                <Check size={11} />
              </button>
            </div>
          ) : (
            <span
              className="file-picker-name"
              style={{ color: customVal ? 'var(--accent-bright)' : undefined }}
              title={
                grp.warning
                  ? `${grp.displayName} — ${grp.warning}`
                  : `${grp.displayName} (${grp.formatLabel} · ${grp.items.length} parts → 1 runner)`
              }
            >
              {displayText}
            </span>
          )}
          {!isEd ? (
            <div className="row" style={{ gap: 4, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn btn-ghost btn-xs file-rename-btn"
                title="Rename final compressed video"
                onClick={() => {
                  if (!customNames[headFile.id]) {
                    onSetCustomName(headFile.id, grp.displayName);
                  }
                  onEditingNameKeyChange(rowKey);
                }}
              >
                <Pencil size={10} />
              </button>
              <span className="badge cyan">
                {grp.formatLabel} · {grp.items.length} parts
              </span>
              {!grp.complete ? (
                <span className="badge amber" title={grp.warning || 'Missing split volume part'}>
                  Missing {grp.missingLabels.slice(0, 2).join(', ')}
                </span>
              ) : null}
              {grp.totalBytes ? (
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)', minWidth: 58, textAlign: 'right' }}>
                  {fmtBytes(grp.totalBytes)}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        {isOpen ? (
          <div style={{ paddingLeft: 22, borderLeft: '2px solid rgba(56,189,248,0.22)', marginLeft: 14 }}>
            {grp.items.map((partFile) => (
              <div
                key={`part::${partFile.id}`}
                className="file-picker-row"
                style={{ opacity: 0.85, fontSize: 11, cursor: 'default' }}
              >
                <span className="file-picker-name" title={partFile.name}>
                  {partFile.name}
                </span>
                {partFile.sizeBytes ? (
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-3)' }}>
                    {fmtBytes(partFile.sizeBytes)}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    );
  }

  function renderItemsWithSplitGroups(items: typeof visibleItems) {
    const seenSplit = new Set<string>();
    const nodes: ReactNode[] = [];
    for (const it of items) {
      const sg = splitAnalysis.itemToGroup.get(it.file);
      if (sg) {
        if (seenSplit.has(sg.key)) continue;
        seenSplit.add(sg.key);
        nodes.push(renderSplitGroupRow(sg));
      } else {
        nodes.push(renderFileRow(it));
      }
    }
    return nodes;
  }

  function addMatchingCompanions() {
    if (!matchingCompanionIds.length) return;
    const next = new Set(selectedIds);
    for (const id of matchingCompanionIds) next.add(id);
    onSelectedIdsChange(next);
  }

  function renderFileRow(item: (typeof visibleItems)[number]) {
    const { file: f, baseName, rel } = item;
    const rowKey = `file::${scopeKey}::${f.id}`;
    const isEd = editingNameKey === rowKey;
    const customVal = (customNames[f.id] || '').trim();
    const isChecked = selectedIds.has(f.id);
    const lockedExt = f.ext || '';
    const cleanStem = customVal ? defaultStemForRename(customVal) : '';
    const displayText = cleanStem || (useFolders ? baseName : rel);
    const hist = f.history;

    return (
      <div
        key={f.id}
        className={`file-picker-row${isChecked ? ' is-checked' : ''}${hist?.status === 'completed' ? ' is-done' : ''}`}
        onClick={(e) => {
          if (isEd) return;
          handleRowActivate(f.id, e.shiftKey);
        }}
      >
        <input
          type="checkbox"
          checked={isChecked}
          onChange={() => toggleSingle(f.id)}
          onClick={(e) => {
            e.stopPropagation();
            if (e.shiftKey) {
              e.preventDefault();
              selectRangeTo(f.id);
            }
          }}
          aria-label={`Select ${baseName}`}
        />
        {isEd ? (
          <div className="row" style={{ flex: 1, minWidth: 0, gap: 4 }} onClick={(e) => e.stopPropagation()}>
            <input
              type="text"
              className="input mono file-rename-input"
              aria-label={`Rename ${baseName}`}
              placeholder={defaultStemForRename(baseName)}
              value={customNames[f.id] ?? ''}
              autoFocus
              onChange={(e) => onSetCustomName(f.id, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault();
                  const cur = (customNames[f.id] || '').trim();
                  if (cur) onSetCustomName(f.id, defaultStemForRename(cur));
                  onEditingNameKeyChange(null);
                }
              }}
              onBlur={() => {
                const cur = (customNames[f.id] || '').trim();
                if (cur) onSetCustomName(f.id, defaultStemForRename(cur));
                onEditingNameKeyChange(null);
              }}
            />
            {lockedExt ? (
              <span
                className="badge"
                style={{ flexShrink: 0 }}
                title="Original file extension stays locked while renaming"
              >
                {lockedExt}
              </span>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-xs file-rename-btn"
              title="Done"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onEditingNameKeyChange(null)}
            >
              <Check size={11} />
            </button>
          </div>
        ) : (
          <span
            className="file-picker-name"
            style={{ color: customVal ? 'var(--accent-bright)' : undefined }}
            title={customVal ? `Output: ${customVal} (original: ${rel})` : rel}
          >
            {displayText}
            {customVal ? (
              <span style={{ color: 'var(--text-3)', marginLeft: 6, fontSize: 10.5 }}>(was {baseName})</span>
            ) : null}
          </span>
        )}
        {!isEd ? (
          <div className="row" style={{ gap: 4, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
            {hist?.status === 'completed' ? (
              hist.url || hist.albumUrl ? (
                <a
                  href={formatBunkrAlbumUrl(hist.url || hist.albumUrl) || '#'}
                  target="_blank"
                  rel="noreferrer"
                  className="badge green"
                  style={{ textDecoration: 'none' }}
                  title="Already downloaded from this torrent — click to open on Bunkr"
                >
                  Done <ExternalLink size={9} />
                </a>
              ) : (
                <span className="badge green" title="Already downloaded from this torrent">Done</span>
              )
            ) : hist?.status === 'active' ? (
              <span className="badge cyan" title="Currently queued or running">Running</span>
            ) : hist?.status === 'failed' ? (
              <span className="badge rose" title="Previous attempt failed">Failed</span>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-xs file-rename-btn"
              title="Rename output file"
              aria-label={`Rename ${baseName}`}
              onClick={() => {
                if (!customNames[f.id]) {
                  onSetCustomName(f.id, defaultStemForRename(baseName));
                }
                onEditingNameKeyChange(rowKey);
              }}
            >
              <Pencil size={10} />
            </button>
            {customVal ? (
              <button
                type="button"
                className="btn btn-ghost btn-xs file-rename-btn"
                title="Revert filename"
                aria-label={`Revert ${baseName}`}
                onClick={() => onSetCustomName(f.id, '')}
              >
                <X size={10} />
              </button>
            ) : null}
          </div>
        ) : null}
        {counts.hasSeedboxProg ? (
          isFileReadyOnBox(f) ? (
            <span className="badge green" title={`Already 100% downloaded on ${seedboxLabel} — 0 B torrent download, instant pull`}>
              on box
            </span>
          ) : isFileActiveOnBox(f) ? (
            <span className="badge cyan" title={`Currently downloading on ${seedboxLabel}`}>
              DL {Math.round((f.progress || 0) * 100)}%
            </span>
          ) : (
            <span className="badge" style={{ opacity: 0.6 }} title={`Not downloaded on ${seedboxLabel} yet — checking this will download it onto your Seedbox first`}>
              not on box
            </span>
          )
        ) : null}
        {f.isVideo ? <span className="badge green">vid</span> : <span className="badge">{f.ext || 'file'}</span>}
        {f.resolution ? <span className="badge">{f.resolution}</span> : null}
        {f.durationSec ? <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>{fmtDuration(f.durationSec)}</span> : null}
        <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)', minWidth: 66, textAlign: 'right' }}>
          {fmtBytes(f.sizeBytes)}
        </span>
      </div>
    );
  }

  return (
    <div className="file-picker-box">
      {/* 1. Torrent Mode, Smart Runner Packing & Non-Video Options */}
      {showTorrentControls ? (
        <div className="torrent-opts-bar">
          <div className="torrent-opt-grp">
            <span className="torrent-opt-lbl">Mode</span>
            <div className="segmented">
              <button
                type="button"
                className={`seg-btn accent ${!noCompress ? 'active' : ''}`}
                style={{ padding: '3px 8px', fontSize: 11 }}
                onClick={() => onNoCompressChange?.(false)}
                title="Compress selected videos with your encoding preset (selected non-video files upload as-is)"
              >
                Compress
              </button>
              <button
                type="button"
                className={`seg-btn accent ${noCompress ? 'active' : ''}`}
                style={{ padding: '3px 8px', fontSize: 11 }}
                onClick={() => onNoCompressChange?.(true)}
                title="Direct Leech: skip FFmpeg encoding and upload raw torrent files straight to Bunkr/Telegram (packs files >1,950 MB into stored split .zip parts)"
              >
                Direct Leech (Raw)
              </button>
            </div>
          </div>

          <div className="torrent-opt-grp">
            <span className="torrent-opt-lbl">Runners</span>
            {noCompress && packZip && selectedIds.size > 1 ? (
              <span
                className={`badge ${packed.groups.length === 1 ? 'green' : 'cyan'}`}
                title={
                  packed.groups.length === 1
                    ? 'All selected files stay on 1 runner so they pack together into one stored split .zip preserving folder structure'
                    : 'Pack exceeds ~22 GB runner SSD budget, so files are split across runners in ~12 GB archives'
                }
              >
                {packed.groups.length === 1
                  ? '1 Runner · single archive'
                  : `${packed.groups.length} Runners · ~12 GB archives`}
              </span>
            ) : (
              <div className="segmented">
                {!noCompress ? (
                  <button
                    type="button"
                    className={`seg-btn accent ${packMode === 'parallel' ? 'active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 11 }}
                    onClick={() => onPackModeChange?.('parallel')}
                    title={
                      isPublicRepo
                        ? '1/Video (recommended): 1 dedicated runner per video for max parallel speed, full 5h budget, and individual previews'
                        : '1/Video (recommended): 1 dedicated runner per >=200 MB video for full 5h budget, max quality, and individual previews'
                    }
                  >
                    1/Video
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`seg-btn accent ${packMode === 'balanced' ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onPackModeChange?.('balanced')}
                  title="Balanced Batches: packs up to 2 big videos / 6 GB per runner (24 GB for Direct Leech)"
                >
                  Balanced
                </button>
                <button
                  type="button"
                  className={`seg-btn accent ${packMode === 'streaming' ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onPackModeChange?.('streaming')}
                  title="1 Runner: downloads in a single pass when <=18 GB raw (<=12 GB compress), or streams wave-by-wave automatically for larger packs (1 WARP IP)"
                >
                  1 Runner
                </button>
              </div>
            )}
            {isPrivate && packed.groups.length > 1 && !(seedboxAvailable && downloadEngine === 'seedbox') ? (
              <span
                className="badge amber"
                title="Private trackers can flag simultaneous downloads from multiple IPs on one passkey — switch to 1 Runner if your tracker enforces 1 IP."
              >
                multi-IP risk
              </span>
            ) : null}
          </div>

          {seedboxAvailable ? (
            <div className="torrent-opt-grp">
              <span className="torrent-opt-lbl">Download</span>
              {seedboxLocked ? (
                <span className="badge green" title={`Pulls files directly from ${seedboxLabel} (exempt from bandwidth quota)`}>
                  {seedboxLabel}
                </span>
              ) : (
                <div className="segmented">
                  <button
                    type="button"
                    className={`seg-btn accent ${downloadEngine === 'seedbox' ? 'active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 11 }}
                    onClick={() => onDownloadEngineChange?.('seedbox')}
                    title={`Download on ${seedboxLabel} (10 Gbps connectable, 1 static IP, unmetered pull to Squash)`}
                  >
                    {seedboxLabel}
                  </button>
                  <button
                    type="button"
                    className={`seg-btn accent ${downloadEngine === 'runner' ? 'active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 11 }}
                    onClick={() => onDownloadEngineChange?.('runner')}
                    title="Download directly inside GitHub Actions runner via Cloudflare WARP"
                  >
                    Runner
                  </button>
                </div>
              )}
              {seedboxReason && downloadEngine === 'runner' ? (
                <span className="badge amber" title={seedboxReason}>
                  {seedboxReason}
                </span>
              ) : null}
              {downloadEngine === 'seedbox' && alreadyOnSeedbox && selectedIds.size > 0 ? (
                seedboxExtraDownloadBytes > 0 ? (
                  <span
                    className={`badge ${seedboxSpaceError ? 'rose' : 'amber'}`}
                    title={
                      seedboxSpaceError ||
                      `Includes un-downloaded files — ${seedboxLabel} will download ${fmtBytes(seedboxExtraDownloadBytes, 1)} before Squash pulls them`
                    }
                  >
                    +{fmtBytes(seedboxExtraDownloadBytes, 1)} will DL
                  </span>
                ) : (
                  <span
                    className="badge green"
                    title={`All selected files are already 100% on ${seedboxLabel} — zero torrent download, instant unmetered pull`}
                  >
                    0 B DL · instant pull
                  </span>
                )
              ) : null}
            </div>
          ) : null}

          {seedboxAvailable && downloadEngine === 'seedbox' && !alreadyOnSeedbox && onSeedboxCleanupChange ? (
            <div className="torrent-opt-grp">
              <span className="torrent-opt-lbl">After</span>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn accent ${seedboxCleanup === 'delete_after' ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onSeedboxCleanupChange('delete_after')}
                  title="Automatically delete torrent and files from Seedbox once all batch uploads succeed"
                >
                  Delete
                </button>
                <button
                  type="button"
                  className={`seg-btn accent ${seedboxCleanup === 'keep_seeding' ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onSeedboxCleanupChange('keep_seeding')}
                  title={
                    (trackerTier === 'public' || (!trackerTier && !isPrivate))
                      ? 'Keep the files on Seedbox after the job. Public torrents are stopped automatically at 100% (no upload, no bandwidth); delete them later whenever you want'
                      : 'Keep seeding on Seedbox to build tracker ratio (respects qBittorrent ratio limits)'
                  }
                >
                  {(trackerTier === 'public' || (!trackerTier && !isPrivate)) ? 'Keep (stopped)' : 'Keep Seeding'}
                </button>
              </div>
              {(trackerTier === 'public' || (!trackerTier && !isPrivate)) ? (
                <span
                  className="badge green"
                  title="Public tracker: upload speed auto-capped during download and seeding stops immediately at 100% (0× ratio)"
                >
                  No-Seed · 0×
                </span>
              ) : null}
            </div>
          ) : null}

          {seedboxAvailable &&
          downloadEngine === 'seedbox' &&
          !alreadyOnSeedbox &&
          (isPrivate || trackerTier === 'private' || trackerTier === 'registered') &&
          seedboxCleanup === 'keep_seeding' &&
          onSeedboxRatioLimitChange ? (
            <div className="torrent-opt-grp">
              <span className="torrent-opt-lbl" title={trackerLabel ? `Ratio cap for ${trackerLabel}` : 'Seeding ratio cap'}>
                Ratio
              </span>
              <div className="segmented">
                {(
                  [
                    { label: defaultPrivateRatio > 0 ? `Def (${defaultPrivateRatio}×)` : 'Def', val: null },
                    { label: '1×', val: 1 },
                    { label: '2×', val: 2 },
                    { label: '4×', val: 4 },
                    { label: '∞', val: -1 },
                  ] as Array<{ label: string; val: number | null }>
                ).map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`seg-btn accent ${seedboxRatioLimit === opt.val ? 'active' : ''}`}
                    style={{ padding: '3px 7px', fontSize: 11 }}
                    onClick={() => onSeedboxRatioLimitChange(opt.val)}
                    title={
                      opt.val === null
                        ? `Use default Private Max Ratio from Settings (${defaultPrivateRatio > 0 ? `${defaultPrivateRatio}×` : 'qBt default'})`
                        : opt.val === -1
                          ? 'No ratio cap (seed until manually stopped)'
                          : `Stop seeding automatically at ${opt.val}× ratio`
                    }
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {noCompress && selectedIds.size > 1 && onPackZipChange ? (
            <div className="torrent-opt-grp">
              <span className="torrent-opt-lbl">
                <Archive size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
                Output
              </span>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn accent ${!packZip ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onPackZipChange(false)}
                  title="Upload each selected file individually (duplicate folder basenames are auto-prefixed)"
                >
                  Loose Files
                </button>
                <button
                  type="button"
                  className={`seg-btn accent ${packZip ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onPackZipChange(true)}
                  title="Pack all selected files preserving exact folder structure (ideal for DVD VIDEO_TS / Blu-ray / multi-disc packs) into stored split .zip parts"
                >
                  Split .zip
                </button>
              </div>
            </div>
          ) : null}

          {counts.selNonVideo > 0 && !(noCompress && packZip) ? (
            <div className="torrent-opt-grp">
              <span className="torrent-opt-lbl">
                <Archive size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
                {counts.selNonVideo} Non-Video
              </span>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn accent ${!bundleNonVideo ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onBundleNonVideoChange?.(false)}
                  title="Upload each selected image/doc/extra individually into your Bunkr album"
                >
                  Individual
                </button>
                <button
                  type="button"
                  className={`seg-btn accent ${bundleNonVideo ? 'active' : ''}`}
                  style={{ padding: '3px 8px', fontSize: 11 }}
                  onClick={() => onBundleNonVideoChange?.(true)}
                  title="Pack selected non-video files into one tidy .zip archive before uploading"
                >
                  1 .zip Bundle
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 2. Search, Filter Chips, Sort, Expand & Wrap */}
      {files.length > 5 || counts.isPartialOnBox ? (
        <div className="file-picker-controls">
          <div className="file-picker-search">
            <Search
              size={12}
              style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)', pointerEvents: 'none' }}
            />
            <input
              type="search"
              className="input"
              aria-label="Filter files in torrent"
              placeholder="Filter files (Shift+Click for range)…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="row-wrap" style={{ gap: 5 }}>
            <div className="segmented">
              {counts.isPartialOnBox ? (
                <button
                  type="button"
                  className={`seg-btn accent ${typeFilter === 'on_box' ? 'active' : ''}`}
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  onClick={() => setTypeFilter('on_box')}
                  title={`Show only files already downloaded or downloading on ${seedboxLabel}`}
                >
                  On Box ({counts.onBoxActive})
                </button>
              ) : null}
              <button
                type="button"
                className={`seg-btn ${typeFilter === 'all' ? 'active' : ''}`}
                style={{ padding: '2px 7px', fontSize: 11 }}
                onClick={() => setTypeFilter('all')}
              >
                All ({files.length})
              </button>
              {counts.videos > 0 ? (
                <button
                  type="button"
                  className={`seg-btn ${typeFilter === 'videos' ? 'active' : ''}`}
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  onClick={() => setTypeFilter('videos')}
                >
                  Videos ({counts.videos})
                </button>
              ) : null}
              {counts.other > 0 ? (
                <button
                  type="button"
                  className={`seg-btn ${typeFilter === 'other' ? 'active' : ''}`}
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  onClick={() => setTypeFilter('other')}
                >
                  Other ({counts.other})
                </button>
              ) : null}
              {counts.done > 0 ? (
                <button
                  type="button"
                  className={`seg-btn accent ${typeFilter === 'undownloaded' ? 'active' : ''}`}
                  style={{ padding: '2px 7px', fontSize: 11 }}
                  onClick={() => setTypeFilter('undownloaded')}
                >
                  New ({counts.undownloaded})
                </button>
              ) : null}
            </div>

            <select
              aria-label="Sort files"
              className="select"
              style={{ height: 26, padding: '0 6px', fontSize: 11, width: 'auto' }}
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
            >
              {counts.hasSeedboxProg ? <option value="seedbox">On Box first</option> : null}
              <option value="default">Default order</option>
              <option value="name">Name A–Z</option>
              <option value="size_desc">Largest first</option>
              <option value="size_asc">Smallest first</option>
            </select>

            <button
              type="button"
              className={`btn btn-xs ${wrapNames ? 'btn-primary' : ''}`}
              onClick={() => setWrapNames((w) => !w)}
              title="Toggle wrapping full filenames onto multiple lines"
            >
              <WrapText size={11} />
            </button>
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => setExpanded((e) => !e)}
              title={expanded ? 'Compact list height' : 'Expand list height'}
            >
              {expanded ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
            </button>
          </div>
        </div>
      ) : null}

      {/* 3. Selection Summary & Quick Actions Bar */}
      <div className="file-picker-bar">
        <span className="mono" style={{ color: 'var(--text-2)' }}>
          {selectedIds.size} / {files.length} selected
          {counts.selBytes > 0 ? ` · ${fmtBytes(counts.selBytes)}` : ` · Total ${fmtBytes(counts.totalBytes)}`}
          {packed.groups.length > 0 ? (() => {
            const waveThreshold = noCompress && packZip
              ? 22 * 1024 ** 3
              : noCompress
                ? 18 * 1024 ** 3
                : 12 * 1024 ** 3;
            const note =
              showTorrentControls && noCompress && packZip && selectedIds.size > 1
                ? ' (split .zip)'
                : showTorrentControls && packed.groups.length === 1 && selectedIds.size > 1
                  ? counts.selBytes > waveThreshold
                    ? ' (wave streaming)'
                    : ' (single pass)'
                  : '';
            return (
              <span style={{ color: 'var(--accent-bright)' }}>
                {` → ${packed.groups.length} runner${packed.groups.length === 1 ? '' : 's'}${note}`}
              </span>
            );
          })() : null}
          {counts.done > 0 ? (
            <span style={{ color: 'var(--accent)' }}>{` · ${counts.done} already done`}</span>
          ) : null}
          {renamedCount > 0 ? <span style={{ color: 'var(--cyan)' }}>{` · ${renamedCount} renamed`}</span> : null}
        </span>

        <div className="row-wrap" style={{ gap: 4 }}>
          {renamedCount > 0 ? (
            <button type="button" className="btn btn-xs btn-ghost" onClick={onResetNames}>
              <RotateCcw size={10} /> Reset names
            </button>
          ) : null}
          {matchingCompanionIds.length > 0 ? (
            <button
              type="button"
              className="btn btn-xs"
              onClick={addMatchingCompanions}
              title="Also select matching screenshot/companion files for your currently selected videos"
            >
              <ImagePlus size={11} /> +{matchingCompanionIds.length} matching
            </button>
          ) : null}
          {counts.isPartialOnBox ? (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => applyQuickSelect('on_box')}
              title={`Select only fresh files already downloaded on ${seedboxLabel}`}
            >
              On Box
            </button>
          ) : null}
          {counts.done > 0 ? (
            <button
              type="button"
              className="btn btn-xs"
              onClick={() => applyQuickSelect('undownloaded')}
              title="Select only videos not yet compressed in Squash"
            >
              Not Done
            </button>
          ) : null}
          {counts.videos > 0 && counts.other > 0 ? (
            <button type="button" className="btn btn-xs" onClick={() => applyQuickSelect('videos')}>
              Videos
            </button>
          ) : null}
          <button type="button" className="btn btn-xs" onClick={() => applyQuickSelect('all')}>
            {search.trim() || typeFilter !== 'all' ? 'All Shown' : 'All'}
          </button>
          <button type="button" className="btn btn-xs" onClick={() => applyQuickSelect('none')}>
            None
          </button>
        </div>
      </div>

      {seedboxSpaceError ? (
        <div
          className="alert err"
          style={{ borderRadius: 0, borderLeft: 'none', borderRight: 'none', borderTop: 'none', padding: '6px 10px', fontSize: 11.5 }}
        >
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{seedboxSpaceError}</span>
        </div>
      ) : null}

      {packed.streamingWarning ? (
        <div
          className="alert warn"
          style={{ borderRadius: 0, borderLeft: 'none', borderRight: 'none', borderTop: 'none', padding: '6px 10px', fontSize: 11.5 }}
        >
          <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{packed.streamingWarning}</span>
        </div>
      ) : null}

      {/* 4. Folder-Grouped / Flat File Rows */}
      <div className={`file-picker-list${expanded ? ' expanded' : ''}${wrapNames ? ' wrap-names' : ''}`}>
        {visibleItems.length === 0 ? (
          <div style={{ padding: '18px 12px', textAlign: 'center', fontSize: 12, color: 'var(--text-3)' }}>
            No files match your filter.
          </div>
        ) : useFolders ? (
          folderGroups.map((grp) => {
            const isCollapsed = Boolean(collapsedFolders[grp.folder]);
            const selInFolder = grp.items.filter((x) => selectedIds.has(x.file.id)).length;
            const allInFolder = selInFolder === grp.items.length && grp.items.length > 0;
            const someInFolder = selInFolder > 0 && !allInFolder;
            return (
              <div key={grp.folder || '__root'}>
                <div
                  className="file-folder-head"
                  onClick={() => setCollapsedFolders((prev) => ({ ...prev, [grp.folder]: !prev[grp.folder] }))}
                >
                  <div className="row" style={{ gap: 7, minWidth: 0 }}>
                    <input
                      type="checkbox"
                      checked={allInFolder}
                      ref={(el) => {
                        if (el) el.indeterminate = someInFolder;
                      }}
                      onChange={() => toggleFolderSelection(grp.items)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Select all files in ${grp.label}`}
                    />
                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    <Folder size={13} style={{ color: 'var(--cyan)', flexShrink: 0 }} />
                    <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {grp.label}
                    </span>
                    <span className="badge">{selInFolder}/{grp.items.length}</span>
                  </div>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>{fmtBytes(grp.totalBytes)}</span>
                </div>
                {!isCollapsed ? renderItemsWithSplitGroups(grp.items) : null}
              </div>
            );
          })
        ) : (
          renderItemsWithSplitGroups(visibleItems)
        )}
      </div>
    </div>
  );
}
