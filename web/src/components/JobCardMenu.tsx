import { useEffect, useId, useRef, useState } from 'react';
import { MoreVertical } from 'lucide-react';
import type { ReactNode } from 'react';

export interface CardMenuCommandItem {
  kind: 'button';
  key: string;
  label: string;
  icon?: ReactNode;
  hint?: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export interface CardMenuLinkItem {
  kind: 'link';
  key: string;
  label: string;
  href: string;
  icon?: ReactNode;
  hint?: string;
}

export interface CardMenuSeparatorItem {
  kind: 'sep';
  key: string;
}

export type CardMenuItem = CardMenuCommandItem | CardMenuLinkItem | CardMenuSeparatorItem;

interface JobCardMenuProps {
  label: string;
  items: CardMenuItem[];
}

const SUPPORTS_INVOKERS =
  typeof HTMLButtonElement !== 'undefined' && 'commandForElement' in HTMLButtonElement.prototype;
const SUPPORTS_FOCUSGROUP =
  typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
const SUPPORTS_ANCHOR_AREA =
  typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('position-area', 'block-end'));

export function JobCardMenu({ label, items }: JobCardMenuProps) {
  const uid = useId().replace(/:/g, '');
  const triggerId = `jcm-btn-${uid}`;
  const menuId = `jcm-pop-${uid}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const enterOnOpenRef = useRef(false);
  const pointerDownRef = useRef(false);
  const [expanded, setExpanded] = useState(false);

  // Sync aria-expanded, focus entry on keyboard open, and JS fallback positioning when CSS anchor positioning is absent
  useEffect(() => {
    const pop = popoverRef.current;
    const trigger = triggerRef.current;
    const group = groupRef.current;
    if (!pop || !trigger || !group) return;

    const getFocusableItems = () =>
      Array.from(group.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]'));

    const positionFallback = () => {
      if (SUPPORTS_ANCHOR_AREA) return;
      const tr = trigger.getBoundingClientRect();
      const pr = pop.getBoundingClientRect();
      const gap = 5;
      const pad = 10;
      const pw = pr.width || 204;
      const ph = pr.height || 180;

      // Right-align to trigger, flip upward if overflowing bottom of viewport
      let left = tr.right - pw;
      if (left < pad) left = tr.left;
      left = Math.max(pad, Math.min(window.innerWidth - pw - pad, left));

      let top = tr.bottom + gap;
      if (top + ph > window.innerHeight - pad && tr.top - ph - gap >= pad) {
        top = tr.top - ph - gap;
      }
      top = Math.max(pad, Math.min(window.innerHeight - ph - pad, top));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    };

    const onToggle = (ev: Event) => {
      const open = (ev as ToggleEvent).newState === 'open' || pop.matches(':popover-open');
      setExpanded(open);
      if (open) {
        positionFallback();
        if (enterOnOpenRef.current) {
          enterOnOpenRef.current = false;
          const first = getFocusableItems()[0];
          first?.focus({ preventScroll: true });
        }
      } else {
        enterOnOpenRef.current = false;
      }
    };

    // Fallback roving keyboard navigation when native focusgroup is unsupported (Firefox/Safari)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        try {
          pop.hidePopover();
        } catch {
          // ignore
        }
        return;
      }
      if (SUPPORTS_FOCUSGROUP) return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const list = getFocusableItems();
      if (!list.length) return;
      const cur = list.indexOf(document.activeElement as HTMLElement);
      let nextIdx = 0;
      if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = list.length - 1;
      else if (cur < 0) nextIdx = e.key === 'ArrowUp' ? list.length - 1 : 0;
      else nextIdx = (cur + (e.key === 'ArrowUp' ? -1 : 1) + list.length) % list.length;
      e.preventDefault();
      e.stopImmediatePropagation();
      list[nextIdx]?.focus({ preventScroll: true });
    };

    pop.addEventListener('toggle', onToggle);
    group.addEventListener('keydown', onKeyDown, true);
    return () => {
      pop.removeEventListener('toggle', onToggle);
      group.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  if (items.length === 0) return null;

  const hideMenu = () => {
    try {
      popoverRef.current?.hidePopover();
    } catch {
      // ignore if already closed
    }
  };

  const invokerAttrs = SUPPORTS_INVOKERS
    ? ({ commandfor: menuId, command: 'toggle-popover' } as Record<string, string>)
    : ({ popovertarget: menuId } as Record<string, string>);

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={`btn btn-xs btn-icon-xs job-menu-trigger${expanded ? ' is-open' : ''}`}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={expanded}
        title="More actions"
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onClick={() => {
          enterOnOpenRef.current = !pointerDownRef.current;
          pointerDownRef.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            const pop = popoverRef.current;
            if (!pop) return;
            if (pop.matches(':popover-open')) {
              const first = groupRef.current?.querySelector<HTMLElement>('button:not([disabled]), a[href]');
              first?.focus({ preventScroll: true });
            } else {
              enterOnOpenRef.current = true;
              triggerRef.current?.click();
            }
          }
        }}
        {...invokerAttrs}
      >
        <MoreVertical size={12} aria-hidden="true" />
      </button>

      {/* Immediately after trigger so browsers add no implicit aria-details */}
      <div
        ref={popoverRef}
        id={menuId}
        className="job-card-menu-pop"
        {...({ popover: 'auto' } as Record<string, string>)}
      >
        <div
          ref={groupRef}
          className="job-card-menu-list"
          aria-labelledby={triggerId}
          {...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
          role={SUPPORTS_FOCUSGROUP ? undefined : 'menu'}
        >
          {items.map((item) => {
            if (item.kind === 'sep') {
              return <hr key={item.key} className="job-card-menu-sep" aria-hidden="true" />;
            }
            if (item.kind === 'link') {
              return (
                <a
                  key={item.key}
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  className="job-card-menu-item"
                  role={SUPPORTS_FOCUSGROUP ? undefined : 'menuitem'}
                  onClick={hideMenu}
                >
                  <span className="job-card-menu-ico" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span className="job-card-menu-lbl">{item.label}</span>
                  {item.hint ? (
                    <span className="job-card-menu-hint mono" aria-hidden="true">
                      {item.hint}
                    </span>
                  ) : null}
                </a>
              );
            }
            return (
              <button
                key={item.key}
                type="button"
                disabled={item.disabled}
                className={`job-card-menu-item${item.danger ? ' is-danger' : ''}`}
                role={SUPPORTS_FOCUSGROUP ? undefined : 'menuitem'}
                onClick={() => {
                  hideMenu();
                  item.onClick();
                }}
              >
                <span className="job-card-menu-ico" aria-hidden="true">
                  {item.icon}
                </span>
                <span className="job-card-menu-lbl">{item.label}</span>
                {item.hint ? (
                  <span className="job-card-menu-hint mono" aria-hidden="true">
                    {item.hint}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
