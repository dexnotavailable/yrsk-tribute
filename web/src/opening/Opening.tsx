/*
  The opening: the white screen a visitor sees first (docs/design.md, "The opening").

  First visit, in order:
  1. Take over from the boot screen in index.html: the same loading line in
     the same spot, then #boot is removed, so nothing jumps.
  2. The logo's letters fade in one by one, each rising about 10 px. No turn,
     no bounce (theme 3: tranquil).
  3. The language and music switches fade in under it, on the same centre line.
  4. Once the page is ready, the loading line turns into "tap / click to
     continue" and breathes slowly. It is the only thing moving.
  5. A click anywhere (except the switches), Enter or Space continues: the
     letters fade and rise quickly and the Sky grows from the click point.

  Returning visitor: the logo appears whole, holds a moment, then leaves the
  same way with the Sky growing from the centre.
*/
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { m, useReducedMotion, type Variants } from 'motion/react';
import { KODOMARE_LETTERS, KODOMARE_VIEWBOX } from '../assets/kodomareLogo';
import { Switch } from '../components/Switch';
import { FlagUK } from '../components/icons/FlagUK';
import { FlagVN } from '../components/icons/FlagVN';
import { SpeakerOff, SpeakerOn } from '../components/icons/Speaker';
import { useT } from '../i18n';
import { setLang, setMusic, usePrefs } from '../state/prefs';
import { loadMusic } from '../audio/music';
import { ease, stagger } from '../motion/springs';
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
const LOGO_START = 0.18;
const SWITCHES_START = LOGO_START + KODOMARE_LETTERS.length * stagger.letters + 0.3;
const SWITCH_GAP = 0.08;
/** The switches have landed: the continue line may appear from here. */
const ARRIVED_AT = SWITCHES_START + SWITCH_GAP + 0.45;
/** Returning visitor: the logo pops in, then holds about half a second. */
const RETURNING_HOLD = 0.7;
const LESS_MOTION_HOLD = 0.4;

/* Leaving. */
const DISC_DELAY = 0.06;
const DISC_DURATION = 0.55;
/** onGone fires here at the latest. The disc is drawn a little too big, so it covers sooner. */
const GONE_AT = 0.6;
const LESS_MOTION_FADE = 0.15;

/** The site's ease-out curve, typed as the cubic bezier motion expects. */
const OUT = [...ease.out] as [number, number, number, number];

/** How far each letter rises as it fades in, px. */
const RISE = 10;
const LETTER_IN = 0.6;

const arrive: Variants = {
  hidden: { opacity: 0, y: RISE },
  rest: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { duration: LETTER_IN, ease: OUT, delay: LOGO_START + i * stagger.letters },
  }),
};

const depart: Variants = {
  stay: { opacity: 1, y: 0 },
  gone: (i: number) => ({
    opacity: 0,
    y: -12,
    transition: { duration: 0.2, ease: OUT, delay: i * 0.015 },
  }),
};

/** The switches: a fade and a short rise. */
const switchIn = (delay: number) => ({ duration: 0.5, ease: OUT, delay });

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
  const prefs = usePrefs();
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
      timers.current.push(window.setTimeout(finish, (lessMotion ? LESS_MOTION_FADE : GONE_AT) * 1000));
    },
    [onContinue, finish, lessMotion],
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

  // Enter or Space continues, unless a switch has focus. Tab stays inside the dialog.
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
      if (target?.closest('[role="switch"]')) return;
      // The continue button handles its own keys (its click arrives with detail 0).
      if (target && target === continueRef.current) return;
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

  // The Sky disc: big enough to reach the farthest corner, a little more so it covers early.
  let disc: { left: number; top: number; size: number } | null = null;
  if (leaving && !lessMotion) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const r = Math.hypot(Math.max(leaving.x, w - leaving.x), Math.max(leaving.y, h - leaving.y)) * 1.05;
    disc = { left: leaving.x - r, top: leaving.y - r, size: r * 2 };
  }

  const langIsVi = prefs.lang === 'vi';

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
      onClick={onOverlayClick}
      initial={false}
      animate={{ opacity: leaving && lessMotion ? 0 : 1 }}
      transition={{ duration: LESS_MOTION_FADE, ease: OUT }}
    >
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
                className="opening__letter-toss"
                custom={i}
                variants={arrive}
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
          <div className="opening__switches">
            <m.div
              className="opening__switch-row"
              initial={lessMotion ? false : { opacity: 0, y: 8 }}
              animate={leaving ? { opacity: 0, y: 0, transition: quietFade } : { opacity: 1, y: 0 }}
              transition={switchIn(SWITCHES_START)}
            >
              <Switch
                className="opening__switch opening__switch--lang"
                checked={langIsVi}
                onChange={(next) => setLang(next ? 'vi' : 'en')}
                label={`${t('opening.lang')}: ${t(langIsVi ? 'opening.lang.vi' : 'opening.lang.en')}`}
                offColor="var(--lang-en)"
                onColor="var(--lang-vi)"
                before={
                  <span className="opening__lang opening__lang--en">
                    <FlagUK />
                    <span lang="en">{t('opening.lang.en')}</span>
                  </span>
                }
                after={
                  <span className="opening__lang opening__lang--vi">
                    <span lang="vi">{t('opening.lang.vi')}</span>
                    <FlagVN />
                  </span>
                }
              />
            </m.div>
            <m.div
              className="opening__switch-row"
              initial={lessMotion ? false : { opacity: 0, y: 8 }}
              animate={leaving ? { opacity: 0, y: 0, transition: quietFade } : { opacity: 1, y: 0 }}
              transition={switchIn(SWITCHES_START + SWITCH_GAP)}
            >
              <Switch
                className="opening__switch opening__switch--music"
                checked={prefs.music}
                onChange={(next) => {
                  setMusic(next);
                  if (next) void loadMusic();
                }}
                label={t('opening.music')}
                before={<SpeakerOff />}
                after={<SpeakerOn />}
              />
            </m.div>
          </div>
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
            transition={leaving ? quietFade : { duration: 0.18, ease: OUT, delay: 0.06 }}
          >
            <m.span
              className="opening__continue-words"
              initial={false}
              animate={lessMotion || leaving ? { opacity: 1 } : { opacity: [1, 0.5, 1] }}
              transition={
                lessMotion || leaving
                  ? { duration: 0 }
                  : { duration: 1.8, ease: 'easeInOut', repeat: Infinity, delay: 0.5 }
              }
            >
              {t(touch ? 'opening.continue.tap' : 'opening.continue.click')}
            </m.span>
          </m.button>
        ) : null}
      </div>

      {disc ? (
        <m.div
          className="opening__disc"
          aria-hidden="true"
          style={{ left: disc.left, top: disc.top, width: disc.size, height: disc.size }}
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ duration: DISC_DURATION, ease: OUT, delay: DISC_DELAY }}
          onAnimationComplete={finish}
        />
      ) : null}
    </m.div>
  );
}
