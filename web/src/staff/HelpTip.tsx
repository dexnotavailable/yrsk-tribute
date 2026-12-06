/*
  Accessible, collision-safe bilingual tooltip primitives for `/staff/*`.
  - Portals into `document.body` with `position: fixed` so it is never clipped
    by `overflow: hidden` panels or horizontally scrollable tables.
  - Auto-flips above/below viewport edges and clamps horizontally with 12px padding.
  - Opens on mouse hover, keyboard focus (Tab / Escape), and mobile tap/click.
  - Coordinates globally so at most one tooltip is open at a time.
*/
import './helptip.css';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useStaffCopy } from './i18n';

const VIEWPORT_MARGIN = 12;
const TRIGGER_GAP = 9;
const HOVER_CLOSE_DELAY_MS = 110;

let activeTipCloser: (() => void) | null = null;

type Placement = {
  top: number;
  left: number;
  arrowLeft: number;
  side: 'top' | 'bottom';
  ready: boolean;
};

const INITIAL_PLACEMENT: Placement = {
  top: -9999,
  left: -9999,
  arrowLeft: 24,
  side: 'top',
  ready: false,
};

function computePlacement(triggerRect: DOMRect, popRect: DOMRect): Placement {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;

  const popWidth = Math.min(popRect.width, Math.max(120, vw - VIEWPORT_MARGIN * 2));
  const popHeight = popRect.height;

  const spaceAbove = triggerRect.top - VIEWPORT_MARGIN;
  const spaceBelow = vh - triggerRect.bottom - VIEWPORT_MARGIN;

  let side: 'top' | 'bottom';
  if (spaceAbove >= popHeight + TRIGGER_GAP) {
    side = 'top';
  } else if (spaceBelow >= popHeight + TRIGGER_GAP) {
    side = 'bottom';
  } else {
    side = spaceBelow >= spaceAbove ? 'bottom' : 'top';
  }

  let top =
    side === 'top'
      ? triggerRect.top - popHeight - TRIGGER_GAP
      : triggerRect.bottom + TRIGGER_GAP;

  top = Math.max(VIEWPORT_MARGIN, Math.min(vh - popHeight - VIEWPORT_MARGIN, top));

  const triggerCenterX = triggerRect.left + triggerRect.width / 2;
  const idealLeft = triggerCenterX - popWidth / 2;
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - popWidth - VIEWPORT_MARGIN);
  const left = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, idealLeft));

  const arrowLeft = Math.max(14, Math.min(popWidth - 14, triggerCenterX - left));

  return {
    top: Math.round(top),
    left: Math.round(left),
    arrowLeft: Math.round(arrowLeft),
    side,
    ready: true,
  };
}

function useTooltipController(contentKey: string) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [placement, setPlacement] = useState<Placement>(INITIAL_PLACEMENT);

  const triggerRef = useRef<HTMLElement | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeNow = useCallback(() => {
    clearCloseTimer();
    setOpen(false);
    setPinned(false);
  }, [clearCloseTimer]);

  const openTip = useCallback(
    (pin = false) => {
      clearCloseTimer();
      if (activeTipCloser && activeTipCloser !== closeNow) {
        activeTipCloser();
      }
      activeTipCloser = closeNow;
      setOpen(true);
      if (pin) setPinned(true);
    },
    [clearCloseTimer, closeNow],
  );

  const scheduleHoverClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setPinned((isPinned) => {
        if (!isPinned) {
          setOpen(false);
        }
        return isPinned;
      });
    }, HOVER_CLOSE_DELAY_MS);
  }, [clearCloseTimer]);

  useEffect(() => {
    return () => {
      clearCloseTimer();
      if (activeTipCloser === closeNow) {
        activeTipCloser = null;
      }
    };
  }, [clearCloseTimer, closeNow]);

  useEffect(() => {
    if (!open && activeTipCloser === closeNow) {
      activeTipCloser = null;
    }
  }, [open, closeNow]);

  const reposition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const popEl = popRef.current;
    if (!triggerEl || !popEl) return;
    const tRect = triggerEl.getBoundingClientRect();
    const pRect = popEl.getBoundingClientRect();
    if (tRect.width === 0 && tRect.height === 0) return;
    setPlacement(computePlacement(tRect, pRect));
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPlacement(INITIAL_PLACEMENT);
      return;
    }
    reposition();
  }, [open, reposition, contentKey]);

  useEffect(() => {
    if (!open) return;

    const handleScrollOrResize = () => reposition();

    const handleOutsidePointer = (e: globalThis.PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || popRef.current?.contains(target)) {
        return;
      }
      closeNow();
    };

    const handleEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeNow();
      }
    };

    window.addEventListener('scroll', handleScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    document.addEventListener('pointerdown', handleOutsidePointer, true);
    window.addEventListener('keydown', handleEscape, true);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      document.removeEventListener('pointerdown', handleOutsidePointer, true);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [open, reposition, closeNow]);

  return {
    open,
    pinned,
    setPinned,
    placement,
    triggerRef,
    popRef,
    lastPointerTypeRef,
    clearCloseTimer,
    openTip,
    closeNow,
    scheduleHoverClose,
  };
}

type PopoverPortalProps = {
  id: string;
  open: boolean;
  title?: string;
  body: string;
  placement: Placement;
  popRef: React.MutableRefObject<HTMLDivElement | null>;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
};

function PopoverPortal({
  id,
  open,
  title,
  body,
  placement,
  popRef,
  onMouseEnter,
  onMouseLeave,
}: PopoverPortalProps) {
  if (!open || typeof document === 'undefined') return null;

  const style: CSSProperties & { '--px-tip-arrow'?: string } = {
    top: `${placement.top}px`,
    left: `${placement.left}px`,
    '--px-tip-arrow': `${placement.arrowLeft}px`,
  };

  return createPortal(
    <div
      ref={popRef}
      id={id}
      role="tooltip"
      className="px-tip-pop"
      data-side={placement.side}
      data-ready={placement.ready ? 'true' : 'false'}
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={(e) => e.stopPropagation()}
    >
      {title && <span className="px-tip-pop__title">{title}</span>}
      <span className="px-tip-pop__body">{body}</span>
    </div>,
    document.body,
  );
}

export type HelpTipProps = {
  /** Plain-language English explanation. */
  en: string;
  /** Plain-language Vietnamese explanation. */
  vi: string;
  /** Optional short tooltip header (EN). */
  titleEn?: string;
  /** Optional short tooltip header (VI). */
  titleVi?: string;
  /** Wrapped term, label, column header, badge, or button. */
  children?: ReactNode;
  /**
   * - `inline` (default): Dotted-underline hover/focus/tap text trigger.
   * - `wrap`: Wraps a native `<button>`, `<label>`, or pill without blocking click or nesting buttons; shows on hover/focus.
   * - `cue`: Renders a standalone quiet `?` micro-button trigger (ideal beside action buttons, filters, or checkboxes for mobile tap).
   */
  mode?: 'inline' | 'wrap' | 'cue';
  /** Show subtle dotted underline on `inline` mode (default: true). */
  underline?: boolean;
  /** Show tiny muted `?` micro-cue beside `inline` children (default: false). */
  cue?: boolean;
  /** Extra CSS class on trigger wrapper. */
  className?: string;
  /** Accessible label override (recommended for `mode="cue"`). */
  ariaLabel?: string;
};

export function HelpTip({
  en,
  vi,
  titleEn,
  titleVi,
  children,
  mode = 'inline',
  underline = true,
  cue = false,
  className,
  ariaLabel,
}: HelpTipProps) {
  const tx = useStaffCopy();
  const tipId = useId();
  const body = tx(en, vi);
  const title = titleEn && titleVi ? tx(titleEn, titleVi) : titleEn ?? titleVi;
  const ctrl = useTooltipController(`${title ?? ''}::${body}`);

  const handlePointerDown = (e: PointerEvent<HTMLElement>) => {
    ctrl.lastPointerTypeRef.current = e.pointerType || 'mouse';
  };

  const handlePointerEnter = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') return;
    ctrl.lastPointerTypeRef.current = 'mouse';
    ctrl.openTip(false);
  };

  const handlePointerLeave = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') return;
    ctrl.scheduleHoverClose();
  };

  const handleFocus = () => {
    if (ctrl.lastPointerTypeRef.current === 'touch') return;
    ctrl.openTip(false);
  };

  const handleBlur = () => {
    ctrl.closeNow();
  };

  const handleInteractiveClick = (e: MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (ctrl.open && (ctrl.pinned || ctrl.lastPointerTypeRef.current === 'touch')) {
      ctrl.closeNow();
    } else {
      ctrl.openTip(true);
    }
  };

  const handleInteractiveKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    ctrl.lastPointerTypeRef.current = 'keyboard';
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      if (ctrl.open && ctrl.pinned) {
        ctrl.closeNow();
      } else {
        ctrl.openTip(true);
      }
    } else if (e.key === 'Escape' && ctrl.open) {
      e.preventDefault();
      e.stopPropagation();
      ctrl.closeNow();
    }
  };

  const portal = (
    <PopoverPortal
      id={tipId}
      open={ctrl.open}
      title={title}
      body={body}
      placement={ctrl.placement}
      popRef={ctrl.popRef}
      onMouseEnter={ctrl.clearCloseTimer}
      onMouseLeave={ctrl.scheduleHoverClose}
    />
  );

  if (mode === 'cue') {
    return (
      <>
        <button
          ref={(el) => {
            ctrl.triggerRef.current = el;
          }}
          type="button"
          className={`px-tip-cue${className ? ` ${className}` : ''}`}
          aria-label={ariaLabel ?? tx('More info', 'Xem giải thích')}
          aria-expanded={ctrl.open}
          aria-describedby={ctrl.open ? tipId : undefined}
          data-open={ctrl.open ? 'true' : 'false'}
          onPointerDown={handlePointerDown}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onClick={handleInteractiveClick}
          onKeyDown={handleInteractiveKeyDown}
        >
          ?
        </button>
        {portal}
      </>
    );
  }

  if (mode === 'wrap') {
    return (
      <>
        <span
          ref={(el) => {
            ctrl.triggerRef.current = el;
          }}
          className={`px-tip-wrap${className ? ` ${className}` : ''}`}
          aria-describedby={ctrl.open ? tipId : undefined}
          onPointerDown={handlePointerDown}
          onPointerEnter={handlePointerEnter}
          onPointerLeave={handlePointerLeave}
          onFocus={handleFocus}
          onBlur={handleBlur}
        >
          {children}
        </span>
        {portal}
      </>
    );
  }

  return (
    <>
      <span
        ref={(el) => {
          ctrl.triggerRef.current = el;
        }}
        role="button"
        tabIndex={0}
        className={`px-tip${underline ? ' px-tip--underline' : ''}${className ? ` ${className}` : ''}`}
        aria-label={ariaLabel}
        aria-expanded={ctrl.open}
        aria-describedby={ctrl.open ? tipId : undefined}
        data-open={ctrl.open ? 'true' : 'false'}
        onPointerDown={handlePointerDown}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onClick={handleInteractiveClick}
        onKeyDown={handleInteractiveKeyDown}
      >
        <span className="px-tip__label">{children}</span>
        {cue && (
          <span className="px-tip__cue" aria-hidden="true">
            ?
          </span>
        )}
      </span>
      {portal}
    </>
  );
}
