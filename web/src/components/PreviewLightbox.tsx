import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ExternalLink, Loader2, MoreVertical, X } from 'lucide-react';
import type { JobRecord } from '@shared/types.ts';
import { api } from '../lib/api.ts';
import { formatBunkrAlbumUrl } from '../lib/format.ts';

let cachedDisplayTransitionSupport: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedDisplayTransitionSupport !== undefined) return cachedDisplayTransitionSupport;
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedDisplayTransitionSupport = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedDisplayTransitionSupport;
}

function supportsTopLayerExit(): boolean {
  return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

type HoverMode = 'inplace' | 'click';

interface LightboxPrefs {
  hoverMode: HoverMode;
  hoverScale: number;
}

const PREFS_KEY = 'squash_lightbox_prefs_v1';
const DEFAULT_PREFS: LightboxPrefs = { hoverMode: 'inplace', hoverScale: 1.2 };

function loadLightboxPrefs(): LightboxPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<LightboxPrefs>;
    const hoverMode: HoverMode = parsed.hoverMode === 'click' ? 'click' : 'inplace';
    const scaleNum = Number(parsed.hoverScale);
    const hoverScale =
      Number.isFinite(scaleNum) && scaleNum >= 1.0 && scaleNum <= 1.6
        ? Math.round(scaleNum * 20) / 20
        : DEFAULT_PREFS.hoverScale;
    return { hoverMode, hoverScale };
  } catch {
    return DEFAULT_PREFS;
  }
}

function saveLightboxPrefs(prefs: LightboxPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface GridCell {
  index: number;
  col: number;
  row: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ContactGrid {
  nw: number;
  nh: number;
  cols: number;
  rows: number;
  margin: number;
  pad: number;
  tileW: number;
  tileH: number;
  cells: GridCell[];
}

const KNOWN_GRIDS = [
  { w: 1708, h: 732, cols: 4, rows: 3, margin: 8, pad: 4 },
  { w: 2268, h: 1288, cols: 4, rows: 4, margin: 8, pad: 4 },
  { w: 2076, h: 1836, cols: 6, rows: 3, margin: 8, pad: 4 },
  { w: 1708, h: 1708, cols: 4, rows: 4, margin: 8, pad: 4 },
];

function buildContactGrid(nw: number, nh: number, cols: number, rows: number, margin: number, pad: number): ContactGrid {
  const tileW = (nw - margin * 2 - pad * (cols - 1)) / cols;
  const tileH = (nh - margin * 2 - pad * (rows - 1)) / rows;
  const cells: GridCell[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      cells.push({
        index: r * cols + c,
        col: c,
        row: r,
        x: margin + c * (tileW + pad),
        y: margin + r * (tileH + pad),
        w: tileW,
        h: tileH,
      });
    }
  }
  return { nw, nh, cols, rows, margin, pad, tileW, tileH, cells };
}

function detectContactGrid(nw: number, nh: number, hintFrames?: number | null): ContactGrid | null {
  if (!nw || !nh || nw < 200 || nh < 120) return null;
  for (const g of KNOWN_GRIDS) {
    if (Math.abs(nw - g.w) <= 6 && Math.abs(nh - g.h) <= 6) {
      return buildContactGrid(nw, nh, g.cols, g.rows, g.margin, g.pad);
    }
  }
  let cols = 4;
  let rows = 4;
  if (hintFrames === 12) {
    cols = 4;
    rows = 3;
  } else if (hintFrames === 18) {
    cols = 6;
    rows = 3;
  } else if (hintFrames === 16) {
    cols = 4;
    rows = 4;
  } else if (nw / nh > 2.0) {
    cols = 4;
    rows = 3;
  }
  return buildContactGrid(nw, nh, cols, rows, 8, 4);
}

interface ReticleBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LoupeBox {
  left: number;
  top: number;
  boxW: number;
  boxH: number;
  imgW: number;
  imgH: number;
  tx: number;
  ty: number;
}

interface FocusLayout {
  boxW: number;
  boxH: number;
  imgW: number;
  imgH: number;
  tx: number;
  ty: number;
}

export interface CustomLightboxPreview {
  title: string;
  thumbUrl: string;
  fullUrl: string;
  frames?: number | null;
  openUrl?: string | null;
}

interface PreviewLightboxProps {
  job?: JobRecord | null;
  customPreview?: CustomLightboxPreview | null;
  initialFileIndex?: number | null;
  primaryLink?: string | null;
  onClose: () => void;
}

export function PreviewLightbox({
  job = null,
  customPreview = null,
  initialFileIndex = null,
  primaryLink,
  onClose,
}: PreviewLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const [prefs, setPrefs] = useState<LightboxPrefs>(() => loadLightboxPrefs());
  const [menuOpen, setMenuOpen] = useState(false);
  const [fullLoaded, setFullLoaded] = useState(false);
  const [fullError, setFullError] = useState(false);
  const [activePos, setActivePos] = useState(0);
  const [grid, setGrid] = useState<ContactGrid | null>(null);
  const [reticle, setReticle] = useState<ReticleBox | null>(null);
  const [loupe, setLoupe] = useState<LoupeBox | null>(null);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const hoverTimerRef = useRef<number | null>(null);
  const hoverActiveRef = useRef(false);
  const hoveredCellRef = useRef<GridCell | null>(null);
  const menuOpenRef = useRef(false);
  const focusIndexRef = useRef<number | null>(null);

  menuOpenRef.current = menuOpen;
  focusIndexRef.current = focusIndex;

  const isOpen = Boolean(job || customPreview);

  const gallery = useMemo(() => {
    if (customPreview) {
      return [
        {
          fileIndex: 0,
          fileName: customPreview.title,
          thumbUrl: customPreview.thumbUrl,
          fullUrl: customPreview.fullUrl,
          frames: customPreview.frames ?? 16,
        },
      ];
    }
    if (!job) return [];
    if (Array.isArray(job.preview_items) && job.preview_items.length > 0) {
      return job.preview_items;
    }
    return [
      {
        fileIndex: 0,
        fileName: job.title,
        thumbUrl: job.preview_thumb_url || null,
        fullUrl: job.preview_full_url || null,
        frames: job.preview_frames ?? 12,
      },
    ];
  }, [job, customPreview]);

  useEffect(() => {
    if (!isOpen) {
      setActivePos(0);
      return;
    }
    if (initialFileIndex && gallery.length > 1) {
      const found = gallery.findIndex((g) => g.fileIndex === initialFileIndex);
      setActivePos(found >= 0 ? found : 0);
    } else {
      setActivePos(0);
    }
  }, [job?.id, customPreview?.fullUrl, isOpen, initialFileIndex, gallery]);

  const currentItem = gallery[activePos] || gallery[0] || null;
  const currentFileIdx = currentItem && currentItem.fileIndex >= 1 ? currentItem.fileIndex : undefined;
  const fullUrl =
    currentItem?.fullUrl ||
    (job ? (currentFileIdx ? api.jobPreviewUrl(job.id, 'full', currentFileIdx) : job.preview_full_url || api.jobPreviewUrl(job.id, 'full')) : '');
  const thumbUrl =
    currentItem?.thumbUrl ||
    (job ? (currentFileIdx ? api.jobPreviewUrl(job.id, 'thumb', currentFileIdx) : job.preview_thumb_url || api.jobPreviewUrl(job.id, 'thumb')) : '');
  const activeTitle =
    customPreview?.title || (gallery.length > 1 && currentItem?.fileName ? currentItem.fileName : job?.title || '');
  const activeFrames = currentItem?.frames || job?.preview_frames || 16;
  const resolvedOpenLink = formatBunkrAlbumUrl(customPreview?.openUrl || primaryLink || null);
  const isAlbumLink = Boolean(resolvedOpenLink && /\/a\/[^/?#]+/i.test(resolvedOpenLink));

  const clearHover = useCallback(() => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    hoverActiveRef.current = false;
    hoveredCellRef.current = null;
    setReticle(null);
    setLoupe(null);
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<LightboxPrefs>) => {
      setPrefs((prev) => {
        const next: LightboxPrefs = {
          hoverMode: patch.hoverMode ?? prev.hoverMode,
          hoverScale: patch.hoverScale ?? prev.hoverScale,
        };
        saveLightboxPrefs(next);
        return next;
      });
      clearHover();
    },
    [clearHover]
  );

  useEffect(() => {
    setFullLoaded(false);
    setFullError(false);
    setGrid(null);
    setFocusIndex(null);
    setMenuOpen(false);
    clearHover();
  }, [job?.id, customPreview?.fullUrl, currentFileIdx, clearHover]);

  // Handle cached instant-load images where onLoad may have already completed
  useEffect(() => {
    if (!isOpen || !fullUrl) return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setFullLoaded(true);
      setGrid(detectContactGrid(el.naturalWidth, el.naturalHeight, activeFrames));
    }
  }, [isOpen, fullUrl, activeFrames]);

  // Track stage size for responsive Single-Frame Focus fitting
  useEffect(() => {
    if (!isOpen) return;
    const stage = stageRef.current;
    if (!stage) return;
    const sync = () => {
      const r = stage.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setStageSize({ w: r.width, h: r.height });
    };
    sync();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', sync);
      return () => window.removeEventListener('resize', sync);
    }
    const ro = new ResizeObserver(sync);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [isOpen]);

  // Close 3-dot settings menu on outside pointerdown
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [menuOpen]);

  // Keyboard navigation (frame scrubbing in Focus mode, video switching in Grid mode)
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (menuOpenRef.current) {
          e.preventDefault();
          e.stopPropagation();
          setMenuOpen(false);
          return;
        }
        if (focusIndexRef.current !== null) {
          e.preventDefault();
          e.stopPropagation();
          setFocusIndex(null);
          return;
        }
        return;
      }

      if (focusIndexRef.current !== null && grid) {
        if (e.shiftKey && gallery.length > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          setActivePos((p) => (e.key === 'ArrowLeft' ? (p - 1 + gallery.length) % gallery.length : (p + 1) % gallery.length));
          return;
        }
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setFocusIndex((idx) => (idx === null ? null : (idx - 1 + grid.cells.length) % grid.cells.length));
          return;
        }
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          setFocusIndex((idx) => (idx === null ? null : (idx + 1) % grid.cells.length));
          return;
        }
        return;
      }

      if (gallery.length > 1) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          setActivePos((p) => (p - 1 + gallery.length) % gallery.length);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          setActivePos((p) => (p + 1) % gallery.length);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, gallery.length, grid]);

  const closeAnimated = useCallback(async () => {
    clearHover();
    setMenuOpen(false);
    setFocusIndex(null);
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const anims = typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : [];
      if (anims.length > 0) {
        await Promise.race([
          Promise.allSettled(anims.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
      dialog.removeAttribute('data-closing');
    }
    if (dialog.open) dialog.close();
  }, [clearHover]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.removeAttribute('data-closing');
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      void closeAnimated();
    }
  }, [isOpen, closeAnimated]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.removeAttribute('data-closing');
      dialog.returnValue = '';
      clearHover();
      setMenuOpen(false);
      setFocusIndex(null);
      onClose();
    };

    const handleCancel = (event: Event) => {
      // Layered Esc: close 3-dot menu first, then Single-Frame Focus, before closing dialog
      if (menuOpenRef.current) {
        event.preventDefault();
        setMenuOpen(false);
        return;
      }
      if (focusIndexRef.current !== null) {
        event.preventDefault();
        setFocusIndex(null);
        return;
      }
      if (!supportsTopLayerExit()) {
        event.preventDefault();
        void closeAnimated();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        pressedOutside = false;
        void closeAnimated();
      }
    };

    if (!supportsClosedBy) {
      dialog.addEventListener('pointerdown', handlePointerDown);
      dialog.addEventListener('pointerup', handlePointerUp);
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('cancel', handleCancel);
      if (!supportsClosedBy) {
        dialog.removeEventListener('pointerdown', handlePointerDown);
        dialog.removeEventListener('pointerup', handlePointerUp);
      }
    };
  }, [onClose, closeAnimated, clearHover]);

  const hitTestCell = useCallback(
    (clientX: number, clientY: number): { cell: GridCell; imgRect: DOMRect } | null => {
      if (!grid || !imgRef.current) return null;
      const imgRect = imgRef.current.getBoundingClientRect();
      if (imgRect.width <= 0 || imgRect.height <= 0) return null;
      const relX = (clientX - imgRect.left) / imgRect.width;
      const relY = (clientY - imgRect.top) / imgRect.height;
      if (relX < 0 || relX > 1 || relY < 0 || relY > 1) return null;
      const nx = relX * grid.nw;
      const ny = relY * grid.nh;
      if (
        nx < grid.margin - 2 ||
        nx > grid.nw - grid.margin + 2 ||
        ny < grid.margin - 2 ||
        ny > grid.nh - grid.margin + 2
      ) {
        return null;
      }
      const col = Math.max(0, Math.min(grid.cols - 1, Math.floor((nx - grid.margin) / (grid.tileW + grid.pad))));
      const row = Math.max(0, Math.min(grid.rows - 1, Math.floor((ny - grid.margin) / (grid.tileH + grid.pad))));
      return { cell: grid.cells[row * grid.cols + col], imgRect };
    },
    [grid]
  );

  const computeInPlaceLoupe = useCallback(
    (cell: GridCell, imgRect: DOMRect): LoupeBox | null => {
      if (!grid || !stageRef.current) return null;
      const stageRect = stageRef.current.getBoundingClientRect();
      if (stageRect.width <= 0 || stageRect.height <= 0) return null;

      const padEdge = 10;
      const maxW = Math.max(180, Math.min(stageRect.width - padEdge * 2, 820));
      const maxH = Math.max(140, Math.min(stageRect.height - padEdge * 2, 700));

      // 1px inset eliminates sub-pixel dark gutter slivers under fractional DPI scaling
      const inset = 1;
      const cw = cell.w - inset * 2;
      const ch = cell.h - inset * 2;
      const cx = cell.x + inset;
      const cy = cell.y + inset;

      const screenCellW = cell.w * (imgRect.width / grid.nw);
      const targetW = Math.max(cw * prefs.hoverScale, screenCellW * 1.42);
      const scale = Math.min(targetW / cw, maxW / cw, maxH / ch);

      const boxW = Math.round(cw * scale);
      const boxH = Math.round(ch * scale);

      const sx = imgRect.width / grid.nw;
      const sy = imgRect.height / grid.nh;
      const tileCenterX = imgRect.left - stageRect.left + (cell.x + cell.w / 2) * sx;
      const tileCenterY = imgRect.top - stageRect.top + (cell.y + cell.h / 2) * sy;

      const left = Math.round(Math.max(padEdge, Math.min(stageRect.width - boxW - padEdge, tileCenterX - boxW / 2)));
      const top = Math.round(Math.max(padEdge, Math.min(stageRect.height - boxH - padEdge, tileCenterY - boxH / 2)));

      return {
        left,
        top,
        boxW,
        boxH,
        imgW: grid.nw * scale,
        imgH: grid.nh * scale,
        tx: -cx * scale,
        ty: -cy * scale,
      };
    },
    [grid, prefs.hoverScale]
  );

  const handleSheetPointerMove = useCallback(
    (e: React.PointerEvent<HTMLImageElement>) => {
      if (e.pointerType !== 'mouse' || !fullLoaded || !grid || focusIndex !== null || menuOpen) return;
      const hit = hitTestCell(e.clientX, e.clientY);
      if (!hit) {
        clearHover();
        return;
      }
      const { cell, imgRect } = hit;
      hoveredCellRef.current = cell;

      if (prefs.hoverMode === 'click') {
        const sx = imgRect.width / grid.nw;
        const sy = imgRect.height / grid.nh;
        setLoupe(null);
        setReticle({
          x: cell.x * sx,
          y: cell.y * sy,
          w: cell.w * sx,
          h: cell.h * sy,
        });
        return;
      }

      // Tile-Snap In-Place mode: no border reticle on the grid; pop out ONLY that exact tile in place
      setReticle(null);
      if (hoverActiveRef.current) {
        setLoupe(computeInPlaceLoupe(cell, imgRect));
      } else if (hoverTimerRef.current === null) {
        const snapRect = imgRect;
        hoverTimerRef.current = window.setTimeout(() => {
          hoverTimerRef.current = null;
          const activeCell = hoveredCellRef.current;
          if (activeCell && focusIndexRef.current === null && !menuOpenRef.current) {
            hoverActiveRef.current = true;
            setLoupe(computeInPlaceLoupe(activeCell, snapRect));
          }
        }, 75);
      }
    },
    [fullLoaded, grid, focusIndex, menuOpen, hitTestCell, clearHover, prefs.hoverMode, computeInPlaceLoupe]
  );

  const handleSheetClick = useCallback(
    (e: React.MouseEvent<HTMLImageElement>) => {
      if (!fullLoaded || !grid || menuOpen) return;
      const hit = hitTestCell(e.clientX, e.clientY);
      if (!hit) return;
      clearHover();
      setFocusIndex(hit.cell.index);
    },
    [fullLoaded, grid, menuOpen, hitTestCell, clearHover]
  );

  // Single-Frame Focus layout (fit cleanly centered inside stage above the minimal scrubber bar)
  const focusLayout: FocusLayout | null = useMemo(() => {
    if (focusIndex === null || !grid) return null;
    const cell = grid.cells[focusIndex];
    if (!cell) return null;
    const inset = 1;
    const cw = cell.w - inset * 2;
    const ch = cell.h - inset * 2;
    const cx = cell.x + inset;
    const cy = cell.y + inset;

    const sw = stageSize.w || (typeof window !== 'undefined' ? Math.min(window.innerWidth - 48, 1280) : 960);
    const sh = stageSize.h || (typeof window !== 'undefined' ? window.innerHeight - 120 : 620);
    const availW = Math.max(200, sw - 40);
    const availH = Math.max(160, sh - 78);
    const scale = Math.min(availW / cw, availH / ch);
    return {
      boxW: Math.round(cw * scale),
      boxH: Math.round(ch * scale),
      imgW: grid.nw * scale,
      imgH: grid.nh * scale,
      tx: -cx * scale,
      ty: -cy * scale,
    };
  }, [focusIndex, grid, stageSize]);

  const stepFocus = useCallback(
    (delta: number) => {
      if (!grid) return;
      setFocusIndex((idx) => (idx === null ? null : (idx + delta + grid.cells.length) % grid.cells.length));
    },
    [grid]
  );

  const handleFocusWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (focusIndex === null || !grid) return;
      e.preventDefault();
      if (Math.abs(e.deltaY) < 4) return;
      stepFocus(e.deltaY > 0 ? 1 : -1);
    },
    [focusIndex, grid, stepFocus]
  );

  const subInfo = useMemo(() => {
    const gridLabel = grid ? `${grid.cols}×${grid.rows}` : null;
    const frameCount = grid ? grid.cells.length : activeFrames;
    const dimLabel = grid ? `${grid.nw}×${grid.nh}` : null;
    const parts: string[] = [];
    if (gallery.length > 1) parts.push(`Video ${activePos + 1} of ${gallery.length}`);
    if (gridLabel) parts.push(gridLabel);
    parts.push(`${frameCount} frames`);
    if (dimLabel) parts.push(dimLabel);
    return parts.join(' · ');
  }, [grid, activeFrames, gallery.length, activePos]);

  return (
    <dialog
      ref={dialogRef}
      className="lightbox-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {isOpen ? (
        <>
          <div className="lightbox-head">
            <div style={{ minWidth: 0, flex: 1 }}>
              <h1 id={titleId} className="lightbox-title" title={activeTitle}>
                {activeTitle}
              </h1>
              <div className="lightbox-sub mono">{subInfo}</div>
            </div>

            <div className="row" style={{ gap: 6, flexShrink: 0 }}>
              {gallery.length > 1 ? (
                <div className="lightbox-nav">
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => setActivePos((p) => (p - 1 + gallery.length) % gallery.length)}
                    aria-label="Previous video preview"
                    title="Previous video (←)"
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-2)', padding: '0 4px' }}>
                    {activePos + 1}/{gallery.length}
                  </span>
                  <button
                    type="button"
                    className="btn btn-xs"
                    onClick={() => setActivePos((p) => (p + 1) % gallery.length)}
                    aria-label="Next video preview"
                    title="Next video (→)"
                  >
                    <ChevronRight size={12} />
                  </button>
                </div>
              ) : null}

              {resolvedOpenLink ? (
                <a
                  href={resolvedOpenLink}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-xs btn-primary"
                  title="Open on Bunkr"
                >
                  {isAlbumLink ? 'Open Album' : 'Open Video'} <ExternalLink size={10} />
                </a>
              ) : null}

              <div ref={menuWrapRef} className="lightbox-menu-wrap">
                <button
                  type="button"
                  className={`btn btn-ghost btn-icon ${menuOpen ? 'is-active' : ''}`}
                  aria-label="Viewer settings"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  title="Hover & zoom settings"
                  onClick={() => {
                    clearHover();
                    setMenuOpen((o) => !o);
                  }}
                >
                  <MoreVertical size={15} />
                </button>

                {menuOpen ? (
                  <div className="lightbox-menu" role="menu" aria-label="Preview viewer settings">
                    <div className="lightbox-menu-label mono">Hover Mode</div>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={prefs.hoverMode === 'inplace'}
                      className={`lightbox-menu-item ${prefs.hoverMode === 'inplace' ? 'is-selected' : ''}`}
                      onClick={() => updatePrefs({ hoverMode: 'inplace' })}
                    >
                      <span>Tile-Snap In-Place</span>
                      {prefs.hoverMode === 'inplace' ? <Check size={13} /> : null}
                    </button>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={prefs.hoverMode === 'click'}
                      className={`lightbox-menu-item ${prefs.hoverMode === 'click' ? 'is-selected' : ''}`}
                      onClick={() => updatePrefs({ hoverMode: 'click' })}
                    >
                      <span>Click Focus Only</span>
                      {prefs.hoverMode === 'click' ? <Check size={13} /> : null}
                    </button>

                    <div className="lightbox-menu-sep" />

                    <div className={`lightbox-menu-slider ${prefs.hoverMode === 'click' ? 'is-disabled' : ''}`}>
                      <div className="row-between" style={{ marginBottom: 6 }}>
                        <span className="lightbox-menu-label mono" style={{ margin: 0 }}>
                          Hover Size
                        </span>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--accent-bright)' }}>
                          {prefs.hoverScale.toFixed(2)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={100}
                        max={160}
                        step={5}
                        disabled={prefs.hoverMode === 'click'}
                        value={Math.round(prefs.hoverScale * 100)}
                        onChange={(e) => updatePrefs({ hoverScale: Number(e.target.value) / 100 })}
                        aria-label="Hover preview size"
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                className="btn btn-ghost btn-icon"
                autoFocus
                onClick={() => void closeAnimated()}
                aria-label="Close preview"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div
            ref={stageRef}
            className="lightbox-stage"
            onDragStart={(e) => e.preventDefault()}
          >
            {!fullLoaded && !fullError ? (
              <div className="lightbox-loading">
                <img
                  src={thumbUrl}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="lightbox-placeholder"
                />
                <div className="lightbox-spinner">
                  <Loader2 size={18} className="spin" />
                  <span className="mono">Loading full HD collage…</span>
                </div>
              </div>
            ) : null}

            {fullError ? (
              <div className="empty-state" style={{ padding: 36 }}>
                <div style={{ fontSize: 13, color: 'var(--text-2)' }}>Preview image unavailable or expired</div>
              </div>
            ) : (
              <div className="lightbox-sheet-wrap">
                <img
                  ref={imgRef}
                  key={`${job?.id || customPreview?.fullUrl || 'p'}:${currentFileIdx ?? 0}`}
                  src={fullUrl}
                  alt={`Video frame collage for ${activeTitle}`}
                  decoding="async"
                  draggable={false}
                  className={`lightbox-img ${fullLoaded ? 'is-ready' : ''}`}
                  onLoad={(e) => {
                    const el = e.currentTarget;
                    setFullLoaded(true);
                    setGrid(detectContactGrid(el.naturalWidth, el.naturalHeight, activeFrames));
                  }}
                  onError={() => setFullError(true)}
                  onPointerMove={handleSheetPointerMove}
                  onPointerLeave={clearHover}
                  onClick={handleSheetClick}
                />

                {/* Crisp snapped tile border ONLY in Click Focus Only mode */}
                {prefs.hoverMode === 'click' && reticle && focusIndex === null ? (
                  <div
                    className="lightbox-reticle"
                    aria-hidden="true"
                    style={{
                      width: `${reticle.w}px`,
                      height: `${reticle.h}px`,
                      transform: `translate3d(${reticle.x}px, ${reticle.y}px, 0)`,
                    }}
                  />
                ) : null}
              </div>
            )}

            {/* Tile-Snap In-Place floating single-frame preview */}
            {prefs.hoverMode === 'inplace' && loupe && fullLoaded && focusIndex === null ? (
              <div
                className="lightbox-loupe"
                aria-hidden="true"
                style={{
                  width: `${loupe.boxW}px`,
                  height: `${loupe.boxH}px`,
                  transform: `translate3d(${loupe.left}px, ${loupe.top}px, 0)`,
                }}
              >
                <img
                  src={fullUrl}
                  alt=""
                  draggable={false}
                  className="lightbox-loupe-img"
                  style={{
                    width: `${loupe.imgW}px`,
                    height: `${loupe.imgH}px`,
                    transform: `translate3d(${loupe.tx}px, ${loupe.ty}px, 0)`,
                  }}
                />
              </div>
            ) : null}

            {/* Single-Frame Focus overlay (clicking frame or backdrop returns to grid; ←/→ or wheel scrubs) */}
            {focusIndex !== null && focusLayout && grid ? (
              <div
                className="lightbox-focus"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setFocusIndex(null);
                }}
                onWheel={handleFocusWheel}
              >
                <div
                  className="lightbox-focus-frame"
                  role="button"
                  tabIndex={0}
                  aria-label={`Frame ${focusIndex + 1} of ${grid.cells.length}, click to return to contact sheet`}
                  title="Click to return to grid"
                  style={{ width: `${focusLayout.boxW}px`, height: `${focusLayout.boxH}px` }}
                  onClick={() => setFocusIndex(null)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setFocusIndex(null);
                    }
                  }}
                >
                  <img
                    src={fullUrl}
                    alt={`Frame ${focusIndex + 1} of ${grid.cells.length}`}
                    draggable={false}
                    className="lightbox-focus-img"
                    style={{
                      width: `${focusLayout.imgW}px`,
                      height: `${focusLayout.imgH}px`,
                      transform: `translate3d(${focusLayout.tx}px, ${focusLayout.ty}px, 0)`,
                    }}
                  />
                </div>

                <div className="lightbox-focus-bar" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className="lightbox-focus-nav"
                    onClick={() => stepFocus(-1)}
                    aria-label="Previous frame"
                    title="Previous frame (←)"
                  >
                    <ChevronLeft size={15} />
                  </button>

                  <div className="lightbox-focus-center">
                    <span className="lightbox-focus-label mono">
                      Frame {focusIndex + 1} / {grid.cells.length}
                    </span>
                    <div className="lightbox-focus-ticks" role="tablist" aria-label="Select frame">
                      {grid.cells.map((c) => (
                        <button
                          key={c.index}
                          type="button"
                          role="tab"
                          aria-selected={c.index === focusIndex}
                          aria-label={`Frame ${c.index + 1}`}
                          title={`Frame ${c.index + 1}`}
                          className={`lightbox-focus-tick ${c.index === focusIndex ? 'is-active' : ''}`}
                          onClick={() => setFocusIndex(c.index)}
                        />
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    className="lightbox-focus-nav"
                    onClick={() => stepFocus(1)}
                    aria-label="Next frame"
                    title="Next frame (→)"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </dialog>
  );
}
