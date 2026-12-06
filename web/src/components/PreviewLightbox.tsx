import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ExternalLink, Loader2, Maximize2, Minimize2, X } from 'lucide-react';
import type { JobRecord } from '@shared/types.ts';
import { api } from '../lib/api.ts';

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

interface PreviewLightboxProps {
  job: JobRecord | null;
  primaryLink?: string | null;
  onClose: () => void;
}

export function PreviewLightbox({ job, primaryLink, onClose }: PreviewLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [fullLoaded, setFullLoaded] = useState(false);
  const [fullError, setFullError] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  const fullUrl = job ? api.jobPreviewUrl(job.id, 'full') : '';
  const thumbUrl = job ? api.jobPreviewUrl(job.id, 'thumb') : '';

  useEffect(() => {
    setFullLoaded(false);
    setFullError(false);
    setZoomed(false);
  }, [job?.id]);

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
    if (job && !dialog.open) {
      dialog.removeAttribute('data-closing');
      dialog.showModal();
    } else if (!job && dialog.open) {
      void closeAnimated();
    }
  }, [job, closeAnimated]);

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
      {job ? (
        <>
          <div className="lightbox-head">
            <div style={{ minWidth: 0, flex: 1 }}>
              <h1 id={titleId} className="lightbox-title" title={job.title}>
                {job.title}
              </h1>
              <div className="lightbox-sub mono">
                12-frame contact sheet · click image to {zoomed ? 'fit' : 'zoom 100%'}
              </div>
            </div>
            <div className="row" style={{ gap: 6, flexShrink: 0 }}>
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
              {primaryLink ? (
                <a
                  href={primaryLink}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-xs btn-primary"
                  title="Open Bunkr video"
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
                key={job.id}
                src={fullUrl}
                alt={`Video frame collage for ${job.title}`}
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
