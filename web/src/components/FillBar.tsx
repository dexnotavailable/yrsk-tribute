/*
  The fill bar: a thin, flat Haze track with an Ink fill from the left,
  square ends. Marks are hairline Ink ticks across the bar, each with its
  label beneath, the label's left edge on its tick. A mark the fill has
  reached turns from half Ink to full Ink.

  The fill glides in as one piece (a transform, so it stays smooth on a cheap
  phone) when the bar first comes into view, and follows any later change
  from where it is. Visitors who asked for less motion see it already there.

  THEME 3 (Dex, 1 Dec 2026): no outline, no shadow, no slanted cut, no tags.
  `short` on a mark is still accepted and is no longer drawn.
*/
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { animate, m, useInView, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from 'motion/react';
import { spring } from '../motion/springs';
import './FillBar.css';

export type FillMark = {
  /** 0 to 1 along the bar. */
  at: number;
  label: ReactNode;
  /** No longer drawn since theme 3. Kept so callers compile. */
  short?: ReactNode;
  note: ReactNode;
};

type Props = {
  /** 0 to 1: how much of the bar to draw. */
  value: number;
  marks?: FillMark[];
  /** Honest values for screen readers. */
  label: string;
  valueNow: number;
  valueMax?: number;
  valueText: string;
  className?: string;
};

export function FillBar({ value, marks = [], label, valueNow, valueMax, valueText, className }: Props) {
  const lessMotion = useReducedMotion() ?? false;
  const root = useRef<HTMLDivElement>(null);
  const seen = useInView(root, { once: true, amount: 0.6 });
  const progress = useMotionValue(0);
  const [reached, setReached] = useState<boolean[]>(() => marks.map(() => false));

  const target = Math.min(1, Math.max(0, value));
  useEffect(() => {
    if (lessMotion) {
      progress.jump(target);
      setReached(marks.map((mark) => target >= mark.at - 0.001));
      return;
    }
    if (!seen) return;
    const controls = animate(progress, target, spring.slide);
    return () => controls.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, target, lessMotion]);

  // A mark is reached the moment the moving edge passes it, not before.
  useMotionValueEvent(progress, 'change', (p) => {
    setReached((old) => {
      const next = marks.map((mark) => p >= mark.at - 0.001);
      return next.length === old.length && next.every((v, i) => v === old[i]) ? old : next;
    });
  });

  const x = useTransform(progress, (p) => `${(p - 1) * 100}%`);

  /** Each label may run as far as the next tick (or the end of the bar). */
  const room = (i: number) => (marks[i + 1]?.at ?? 1) - marks[i]!.at;

  return (
    <div ref={root} className={['fillbar', className].filter(Boolean).join(' ')}>
      <div className="fillbar__bar">
        <div
          className="fillbar__track"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuenow={valueNow}
          aria-valuemax={valueMax}
          aria-valuetext={valueText}
        >
          <m.div className="fillbar__fill" style={{ x }} />
        </div>
        {marks.map((mark, i) => (
          <span
            key={i}
            className={reached[i] ? 'fillbar__tick is-reached' : 'fillbar__tick'}
            style={{ left: `${mark.at * 100}%` }}
            aria-hidden="true"
          />
        ))}
      </div>

      {marks.length ? (
        <>
          {/* What you see: each label under its tick. Read out from the list below instead. */}
          <div className="fillbar__labels" aria-hidden="true">
            {marks.map((mark, i) => (
              <div
                key={i}
                className={reached[i] ? 'fillbar__label is-reached' : 'fillbar__label'}
                style={{ '--at': mark.at, '--room': room(i) } as CSSProperties}
              >
                <span className="fillbar__label-name">{mark.label}</span>
                <span className="fillbar__label-note">{mark.note}</span>
              </div>
            ))}
          </div>
          {/* The same marks as a list: read out everywhere, shown as rows on narrow screens. */}
          <ol className="fillbar__list">
            {marks.map((mark, i) => (
              <li key={i} className={reached[i] ? 'fillbar__row is-reached' : 'fillbar__row'}>
                <span className="fillbar__row-name">{mark.label}</span>
                <span className="fillbar__row-note">{mark.note}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}
    </div>
  );
}
