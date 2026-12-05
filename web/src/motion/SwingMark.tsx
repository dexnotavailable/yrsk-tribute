/*
  The small Kodomare mark in a page header, arriving and leaving by the logo whip (depth.ts):
  it comes in from beyond the left edge carrying a speed stretch and settles with a small squash,
  and leaves off the left edge stretching. Inside AnimatePresence it stays mounted until it has
  left; brought back mid-way, it turns round from wherever it is.
  Less motion: a short plain fade.
*/
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { usePresence, useReducedMotion } from 'motion/react';
import { swingIn, swingOut } from './depth';
import { dur } from './springs';

type Props = {
  children: ReactNode;
  className?: string;
  /** Seconds before it comes in (the other logo leaves first). */
  delay?: number;
  /** False: simply there on first paint (no entrance). */
  enter?: boolean;
};

export function SwingMark({ children, className, delay = 0, enter = true }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;
  const [isPresent, safeToRemove] = usePresence();
  const anims = useRef<Animation[]>([]);
  /** The presence last acted on (a repeated effect run, as in StrictMode, changes nothing). */
  const handled = useRef<boolean | null>(null);
  const delayRef = useRef(delay);
  delayRef.current = delay;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || handled.current === isPresent) return;
    const first = handled.current === null;
    handled.current = isPresent;
    if (first && !enter && isPresent) return;

    // Where it is right now, if it was mid-way.
    let from: { transform: string; opacity: number } | null = null;
    if (anims.current.length > 0) {
      const cs = getComputedStyle(el);
      from = { transform: cs.transform, opacity: Number(cs.opacity) };
      anims.current.forEach((a) => a.cancel());
      anims.current = [];
    }

    if (isPresent) {
      if (reduced) {
        anims.current = [
          el.animate([{ opacity: from?.opacity ?? 0 }, { opacity: 1 }], { duration: dur.fade * 1000, fill: 'both' }),
        ];
      } else {
        anims.current = swingIn(el, { delay: from ? 0 : delayRef.current, from });
      }
      const mine = anims.current;
      void Promise.all(mine.map((a) => a.finished)).then(
        () => {
          if (anims.current === mine) {
            mine.forEach((a) => a.cancel());
            anims.current = [];
          }
        },
        () => {},
      );
    } else {
      const a = reduced
        ? el.animate([{ opacity: from?.opacity ?? 1 }, { opacity: 0 }], { duration: dur.exit * 1000, fill: 'both' })
        : swingOut(el, { from });
      anims.current = [a];
      a.finished.then(
        () => safeToRemove?.(),
        () => {},
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPresent]);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
