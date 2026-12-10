import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Loader2, Maximize2, Minimize2, X } from 'lucide-react';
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
  const titleId = useId();
  const [fullLoaded, setFullLoaded] = useState(false);
  const [fullError, setFullError] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [activePos, setActivePos] = useState(0);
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

  useEffect(() => {
    setFullLoaded(false);
    setFullError(false);
    setZoomed(false);
  }, [job?.id, customPreview?.fullUrl, currentFileIdx]);

  useEffect(() => {
    if (!isOpen || gallery.length <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setActivePos((p) => (p - 1 + gallery.length) % gallery.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setActivePos((p) => (p + 1) % gallery.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, gallery.length]);

  const closeAnimated = useCallback(async () => {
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
  }, []);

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
      onClose();
    };

    const handleCancel = (event: Event) => {
      if (!supportsTopLayerExit()) {
        event.preventDefault();
        void closeAnimated();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('cancel', handleCancel);

    // Light-dismiss fallback where native <dialog closedby="any"> is unsupported (e.g. Safari)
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
  }, [onClose, closeAnimated]);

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
              <div className="lightbox-sub mono">
                {gallery.length > 1
                  ? `Video ${activePos + 1} of ${gallery.length} · ${activeFrames}-frame contact sheet · ←/→ to switch`
                  : `${activeFrames}-frame contact sheet · click image to ${zoomed ? 'fit' : 'zoom 100%'}`}
              </div>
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
              <button
                type="button"
                className={`btn btn-xs ${zoomed ? 'btn-primary' : ''}`}
                onClick={() => setZoomed((z) => !z)}
                disabled={!fullLoaded}
                title={zoomed ? 'Fit collage to screen' : 'View at native 100% resolution'}
              >
                {zoomed ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
                {zoomed ? 'Fit' : '100%'}
              </button>
              <a
                href={fullUrl}
                target="_blank"
                rel="noreferrer"
                className="btn btn-xs"
                title="Open full-resolution collage image in a new tab"
              >
                New Tab <ExternalLink size={10} />
              </a>
              {resolvedOpenLink ? (
                <a
                  href={resolvedOpenLink}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-xs btn-primary"
                  title="Open on Bunkr"
                >
                  Open Video <ExternalLink size={10} />
                </a>
              ) : null}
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

          <div className={`lightbox-stage ${zoomed ? 'is-zoomed' : ''}`}>
            {!fullLoaded && !fullError ? (
              <div className="lightbox-loading">
                <img
                  src={thumbUrl}
                  alt=""
                  aria-hidden="true"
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
                <a href={fullUrl} target="_blank" rel="noreferrer" className="btn btn-xs">
                  Try opening directly <ExternalLink size={10} />
                </a>
              </div>
            ) : (
              <img
                key={`${job?.id || customPreview?.fullUrl || 'p'}:${currentFileIdx ?? 0}`}
                src={fullUrl}
                alt={`Video frame collage for ${activeTitle}`}
                decoding="async"
                className={`lightbox-img ${fullLoaded ? 'is-ready' : ''} ${zoomed ? 'is-zoomed' : ''}`}
                onLoad={() => setFullLoaded(true)}
                onError={() => setFullError(true)}
                onClick={() => {
                  if (fullLoaded) setZoomed((z) => !z);
                }}
              />
            )}
          </div>
        </>
      ) : null}
    </dialog>
  );
}
