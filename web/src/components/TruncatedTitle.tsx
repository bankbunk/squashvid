import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';

const KNOWN_EXT_RE =
  /^(.*?)(\.(?:part\d+\.(?:rar|zip|7z)|tar\.(?:gz|bz2|xz)|mp4|mkv|mov|avi|wmv|flv|webm|m4v|ts|m2ts|mts|mpg|mpeg|vob|ogv|3gp|mp3|m4a|flac|ogg|opus|wav|aac|zip|rar|7z|z\d{2}|r\d{2}|0\d{2}))$/i;

function splitFilenameExt(title: string): { stem: string; ext: string } {
  const m = KNOWN_EXT_RE.exec(title);
  if (m && m[1].trim().length >= 2) {
    return { stem: m[1], ext: m[2] };
  }
  return { stem: title, ext: '' };
}

interface TooltipCoords {
  left: number;
  top: number;
  maxWidth: number;
  above: boolean;
}

interface TruncatedTitleProps {
  title: string;
  href?: string | null;
  linkAriaLabel?: string;
  trailing?: ReactNode;
}

/**
 * Single-line title that truncates cleanly with ellipsis while preserving the file extension (e.g. ".mp4"),
 * and reveals the full title in a crisp custom tooltip ONLY when text actually overflows.
 */
export function TruncatedTitle({ title, href, linkAriaLabel, trailing }: TruncatedTitleProps) {
  const tipId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const stemRef = useRef<HTMLSpanElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [tipPos, setTipPos] = useState<TooltipCoords | null>(null);

  const { stem, ext } = splitFilenameExt(title);

  const cancelTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const hideNow = useCallback(() => {
    cancelTimers();
    setTipPos(null);
  }, [cancelTimers]);

  const scheduleHide = useCallback(() => {
    cancelTimers();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setTipPos(null);
    }, 110);
  }, [cancelTimers]);

  const showIfTruncated = useCallback(
    (delayMs: number) => {
      const stemEl = stemRef.current;
      const wrapEl = wrapRef.current;
      if (!stemEl || !wrapEl) return;
      // Only show tooltip when the filename stem actually overflows its container
      if (stemEl.scrollWidth <= stemEl.clientWidth + 1) return;

      cancelTimers();
      const openNow = () => {
        openTimerRef.current = null;
        if (!wrapRef.current || !stemRef.current) return;
        if (stemRef.current.scrollWidth <= stemRef.current.clientWidth + 1) return;
        const r = wrapRef.current.getBoundingClientRect();
        const above = r.top > 76;
        const pad = 12;
        const left = Math.max(pad, Math.min(window.innerWidth - 240 - pad, r.left));
        const maxWidth = Math.max(220, Math.min(680, window.innerWidth - left - pad));
        const top = above ? r.top - 7 : r.bottom + 7;
        setTipPos({ left, top, maxWidth, above });
      };

      if (delayMs <= 0) openNow();
      else openTimerRef.current = window.setTimeout(openNow, delayMs);
    },
    [cancelTimers]
  );

  // WCAG 1.4.13: dismissible on Escape without moving pointer/focus, and dismiss on scroll
  useEffect(() => {
    if (!tipPos) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideNow();
    };
    const onScroll = () => hideNow();
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [tipPos, hideNow]);

  useEffect(() => cancelTimers, [cancelTimers]);

  const content = (
    <>
      <span ref={stemRef} className="job-title-stem">
        {stem}
      </span>
      {ext ? <span className="job-title-ext-name">{ext}</span> : null}
    </>
  );

  return (
    <div
      ref={wrapRef}
      className="job-title-line"
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') showIfTruncated(180);
      }}
      onPointerLeave={scheduleHide}
    >
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="job-title job-title-link job-title-inline"
          aria-label={linkAriaLabel || title}
          aria-describedby={tipPos ? tipId : undefined}
          onFocus={() => showIfTruncated(0)}
          onBlur={hideNow}
        >
          {content}
          {trailing}
        </a>
      ) : (
        <div
          className="job-title job-title-inline"
          aria-describedby={tipPos ? tipId : undefined}
        >
          {content}
          {trailing}
        </div>
      )}

      {tipPos ? (
        <div
          id={tipId}
          role="tooltip"
          className={`job-title-tooltip${tipPos.above ? ' is-above' : ''}`}
          style={{ left: `${tipPos.left}px`, top: `${tipPos.top}px`, maxWidth: `${tipPos.maxWidth}px` }}
          onPointerEnter={cancelTimers}
          onPointerLeave={scheduleHide}
        >
          {title}
        </div>
      ) : null}
    </div>
  );
}
