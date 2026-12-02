/*
  The opening: the white screen a visitor sees first
  (web/README.md, "The direction (2 Dec 2026)", Opening).

  First visit, in order:
  1. Take over from the boot screen in index.html: the same loading line in
     the same spot, then #boot is removed, so nothing jumps.
  2. The logo's original letters pop up one by one with a small bounce, each
     from about 0.6 of its size and a short drop, 0.12 s apart: about 2 s in all.
  3. The language switch, with "Ngôn ngữ / Language" above it, fades and rises
     in under the logo.
  4. One beat later, once the page is ready, the loading line turns into
     "tap / click to continue", which breathes slowly while it waits.
  The sound button sits in the top-right corner from the start, on. Here it
  only records the choice: the music starts with the continue click.
  5. A click anywhere (except the controls), Enter or Space continues: the
     letters fade and lift quickly and the page is revealed through a circle
     growing from the click point.

  Returning visitor: the logo appears whole, holds a moment, then leaves the
  same way with the circle growing from the centre.
*/
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { animate, m, useMotionValue, useReducedMotion, useTransform, type Variants } from 'motion/react';
import { KODOMARE_LETTERS, KODOMARE_VIEWBOX } from '../assets/kodomareLogo';
import { LangSwitch } from '../components/LangSwitch';
import { SpeakerButton } from '../components/SpeakerButton';
import { useT } from '../i18n';
import { ease } from '../motion/springs';
import './Opening.css';

export type OpeningProps = {
  /** 'first': the full sequence, waits for a click. 'returning': a short flash of the logo, then straight in. */
  mode: 'first' | 'returning';
  /** True once fonts, the mascot and the music have loaded. "Continue" is inactive until then. */
  ready: boolean;
  /**
   * First visit: the visitor clicked to continue. Returning: the logo flash ended.
   * `point` is where they clicked, in viewport pixels, or null when there was no click.
   * The page underneath starts assembling when this fires.
   */
  onContinue: (point: { x: number; y: number } | null) => void;
  /** The overlay has completely left and can be removed. */
  onGone: () => void;
};

type Point = { x: number; y: number };

/* Timing, in seconds, measured from the moment the opening mounts. */
const LOGO_START = 0.3;
/** Between one letter's pop and the next: far enough apart that each pop is seen. */
const LETTER_GAP = 0.12;
/** Each letter: a bouncy spring from 0.6 of its size and a short drop. */
const POP = { type: 'spring', visualDuration: 0.5, bounce: 0.45 } as const;
const POP_FROM = { opacity: 0, scale: 0.6, y: -14 };
const LAST_LETTER_AT = LOGO_START + (KODOMARE_LETTERS.length - 1) * LETTER_GAP;
/** The language switch comes in as the last letter settles. */
const SWITCH_AT = LAST_LETTER_AT + 0.5;
const SWITCH_IN = 0.5;
/** One beat after the switch has landed, "continue" may appear. */
const ARRIVED_AT = SWITCH_AT + SWITCH_IN + 0.35;
/** Returning visitor: the logo appears, then holds about half a second. */
const RETURNING_HOLD = 0.7;
const LESS_MOTION_HOLD = 0.4;

/* Leaving. */
const REVEAL_DELAY = 0.04;
const REVEAL_S = 0.6;
/** onGone fires here at the latest, even where animation frames barely run (a background tab). */
const GONE_FALLBACK = REVEAL_DELAY + REVEAL_S + 0.25;
const LESS_MOTION_FADE = 0.15;

/** The site's ease-out curve, typed as the cubic bezier motion expects. */
const OUT = [...ease.out] as [number, number, number, number];
/** The reveal: starts gently from the point, finishes briskly at the corners. */
const REVEAL_EASE: [number, number, number, number] = [0.45, 0, 0.2, 1];

const pop: Variants = {
  hidden: POP_FROM,
  rest: (i: number) => {
    const delay = LOGO_START + i * LETTER_GAP;
    return {
      opacity: 1,
      scale: 1,
      y: 0,
      transition: { ...POP, delay, opacity: { duration: 0.14, ease: 'easeOut', delay } },
    };
  },
};

const depart: Variants = {
  stay: { opacity: 1, y: 0 },
  gone: (i: number) => ({
    opacity: 0,
    y: -12,
    transition: { duration: 0.2, ease: OUT, delay: i * 0.015 },
  }),
};

/** Same string and timing as the boot screen in index.html. */
const STRING_VALUES =
  'M2 7 Q36 7 70 7;M2 7 Q36 -3 70 7;M2 7 Q36 14 70 7;M2 7 Q36 2 70 7;M2 7 Q36 10 70 7;M2 7 Q36 6 70 7;M2 7 Q36 7 70 7';

function pct(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

function isTouchScreen(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;
}

export function Opening({ mode, ready, onContinue, onGone }: OpeningProps) {
  const t = useT();
  const lessMotion = useReducedMotion() ?? false;
  const first = mode === 'first';

  const overlayRef = useRef<HTMLDivElement>(null);
  const stringRef = useRef<SVGSVGElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const leftRef = useRef(false);
  const goneRef = useRef(false);
  const timers = useRef<number[]>([]);

  const [touch] = useState(isTouchScreen);
  const [arrived, setArrived] = useState(false);
  const [held, setHeld] = useState(false);
  const [leaving, setLeaving] = useState<Point | null>(null);

  // The reveal: a hole in the white, growing from the click point. Drawn as a
  // radial mask with a hard edge, so the circle is crisp.
  const radius = useMotionValue(0);
  const originRef = useRef<Point | null>(null);
  const mask = useTransform(radius, (r) => {
    const o = originRef.current;
    return o ? `radial-gradient(circle at ${o.x}px ${o.y}px, transparent ${r}px, #000 ${r + 0.75}px)` : 'none';
  });

  // 1. Take over from the boot screen: same line, same spot, same moment in the pluck.
  useLayoutEffect(() => {
    const boot = document.getElementById('boot');
    if (!boot) return;
    const bootString = boot.querySelector('svg');
    try {
      if (bootString && stringRef.current) stringRef.current.setCurrentTime(bootString.getCurrentTime());
    } catch {
      // An old browser without SMIL timing: the string simply starts its swing again.
    }
    boot.remove();
  }, []);

  // Timers that drive the sequence.
  useEffect(() => {
    const ids: number[] = [];
    if (first) ids.push(window.setTimeout(() => setArrived(true), lessMotion ? 0 : ARRIVED_AT * 1000));
    else ids.push(window.setTimeout(() => setHeld(true), (lessMotion ? LESS_MOTION_HOLD : RETURNING_HOLD) * 1000));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [first, lessMotion]);

  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);

  // Keep focus inside the dialog: the page underneath is not reachable yet.
  useEffect(() => {
    overlayRef.current?.focus({ preventScroll: true });
  }, []);

  const finish = useCallback(() => {
    if (goneRef.current) return;
    goneRef.current = true;
    onGone();
  }, [onGone]);

  const leave = useCallback(
    (point: Point | null) => {
      if (leftRef.current) return;
      leftRef.current = true;
      onContinue(point);
      const origin = point ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
      setLeaving(origin);
      if (lessMotion) {
        timers.current.push(window.setTimeout(finish, LESS_MOTION_FADE * 1000));
        return;
      }
      // Big enough to reach the farthest corner.
      const w = window.innerWidth;
      const h = window.innerHeight;
      const far = Math.hypot(Math.max(origin.x, w - origin.x), Math.max(origin.y, h - origin.y)) + 2;
      originRef.current = origin;
      animate(radius, far, { duration: REVEAL_S, ease: REVEAL_EASE, delay: REVEAL_DELAY, onComplete: finish });
      timers.current.push(window.setTimeout(finish, GONE_FALLBACK * 1000));
    },
    [onContinue, finish, lessMotion, radius],
  );

  const canContinue = first && ready && arrived && !leaving;

  // Returning visitor: leave once the hold is over and the page is ready.
  useEffect(() => {
    if (!first && held && ready) leave(null);
  }, [first, held, ready, leave]);

  const buttonCentre = (): Point => {
    const box = continueRef.current?.getBoundingClientRect();
    return box ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  };

  const onOverlayClick = (event: MouseEvent) => {
    if (!canContinue) return;
    // detail 0: the continue button was pressed with a key.
    leave(event.detail === 0 ? buttonCentre() : { x: event.clientX, y: event.clientY });
  };

  // Enter or Space continues, unless a control has focus. Tab stays inside the dialog.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === 'Tab') {
        const overlay = overlayRef.current;
        if (!overlay) return;
        const stops = Array.from(overlay.querySelectorAll<HTMLElement>('button:not([disabled])'));
        if (!stops.length) {
          event.preventDefault();
          return;
        }
        const firstStop = stops[0] as HTMLElement;
        const lastStop = stops[stops.length - 1] as HTMLElement;
        const inside = target ? stops.includes(target) : false;
        if (event.shiftKey && (!inside || target === firstStop)) {
          event.preventDefault();
          lastStop.focus();
        } else if (!event.shiftKey && (!inside || target === lastStop)) {
          event.preventDefault();
          firstStop.focus();
        }
        return;
      }
      if (event.key !== 'Enter' && event.key !== ' ') return;
      // Buttons handle their own keys: the switch and the speaker toggle, and
      // the continue button's click arrives with detail 0.
      if (target?.closest('button')) return;
      if (!overlayRef.current) return;
      event.preventDefault();
      if (canContinue) leave(buttonCentre());
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canContinue, leave]);

  const vb = KODOMARE_VIEWBOX;
  const showContinue = canContinue || (first && !!leaving);
  const quietFade = { duration: 0.15, ease: OUT };

  return (
    <m.div
      ref={overlayRef}
      className="opening"
      role="dialog"
      aria-modal="true"
      aria-label="Kodomare"
      tabIndex={-1}
      data-mode={mode}
      data-ready={canContinue}
      data-leaving={leaving !== null}
      onClick={onOverlayClick}
      style={{ maskImage: mask }}
      initial={false}
      animate={{ opacity: leaving && lessMotion ? 0 : 1 }}
      transition={{ duration: LESS_MOTION_FADE, ease: OUT }}
    >
      {first ? (
        <m.div
          className="opening__corner"
          initial={lessMotion ? false : { opacity: 0 }}
          animate={{ opacity: leaving ? 0 : 1 }}
          transition={leaving ? quietFade : { duration: 0.4, ease: OUT, delay: 0.15 }}
        >
          <SpeakerButton deferStart />
        </m.div>
      ) : null}

      <div className="opening__stage">
        <m.div
          className="opening__logo"
          role="img"
          aria-label="Kodomare"
          initial={first || lessMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: OUT }}
        >
          {KODOMARE_LETTERS.map((letter, i) => (
            <m.div
              key={letter.id}
              className="opening__letter"
              aria-hidden="true"
              style={{
                left: pct(letter.bbox.x - vb.x, vb.width),
                top: pct(letter.bbox.y - vb.y, vb.height),
                width: pct(letter.bbox.width, vb.width),
                height: pct(letter.bbox.height, vb.height),
              }}
              custom={i}
              variants={depart}
              initial={false}
              animate={leaving && !lessMotion ? 'gone' : 'stay'}
            >
              <m.div
                className="opening__letter-pop"
                custom={i}
                variants={pop}
                initial={first && !lessMotion ? 'hidden' : false}
                animate="rest"
              >
                <svg viewBox={`${letter.bbox.x} ${letter.bbox.y} ${letter.bbox.width} ${letter.bbox.height}`} focusable="false">
                  <path d={letter.d} fill={letter.fill} />
                </svg>
              </m.div>
            </m.div>
          ))}
        </m.div>

        {first ? (
          <m.div
            className="opening__lang"
            initial={lessMotion ? false : { opacity: 0, y: 10 }}
            animate={leaving ? { opacity: 0, y: 0, transition: quietFade } : { opacity: 1, y: 0 }}
            transition={{ duration: SWITCH_IN, ease: OUT, delay: SWITCH_AT }}
          >
            <LangSwitch showLabel />
          </m.div>
        ) : null}
      </div>

      <div className="opening__line">
        {/* Faded by plain CSS, not by the animation engine: this line must be gone
            for certain once "continue" shows, even if the page was opened in a
            background tab, where animation frames barely run. */}
        <div
          className="opening__loading"
          role="status"
          aria-hidden={showContinue || (!first && ready)}
          data-hidden={showContinue || (!first && ready) || leaving !== null}
        >
          <svg ref={stringRef} viewBox="0 0 72 14" aria-hidden="true" focusable="false">
            <path d="M2 7 Q36 7 70 7">
              {lessMotion ? null : (
                <animate
                  attributeName="d"
                  dur="1.5s"
                  repeatCount="indefinite"
                  calcMode="spline"
                  keyTimes="0;0.08;0.2;0.34;0.5;0.68;1"
                  keySplines="0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1"
                  values={STRING_VALUES}
                />
              )}
            </path>
          </svg>
          <span>{t('boot.loading')}</span>
        </div>

        {showContinue ? (
          <m.button
            ref={continueRef}
            type="button"
            className="opening__continue"
            initial={lessMotion ? false : { opacity: 0 }}
            animate={{ opacity: leaving ? 0 : 1 }}
            transition={leaving ? quietFade : { duration: 0.3, ease: OUT, delay: 0.06 }}
          >
            <m.span
              className="opening__continue-words"
              initial={false}
              animate={lessMotion || leaving ? { opacity: 1 } : { opacity: [1, 0.45, 1] }}
              transition={
                lessMotion || leaving
                  ? { duration: 0 }
                  : { duration: 2.6, ease: 'easeInOut', repeat: Infinity, delay: 0.8 }
              }
            >
              {t(touch ? 'opening.continue.tap' : 'opening.continue.click')}
            </m.span>
          </m.button>
        ) : null}
      </div>
    </m.div>
  );
}
