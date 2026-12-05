/*
  DepthStage: shows one screen at a time and moves between them by camera travel (see depth.ts).

  Give it a `screenKey` and the screen's content. When the key changes, the old screen stays
  mounted (frozen as it last was, inert, out of the flow, right where it was on screen) while it
  flies past or recedes, and the new one arrives in the same place, so both are on screen together
  and nothing jumps when the old one finally unmounts. The new screen's controls work at once.
  Changing the key back mid-flight brings the leaving screen back from wherever it is.

  `direction` says which way the camera moves for this change: 1 forward (push in), -1 back.
  The focal point is the control the visitor just tapped on a forward change, otherwise the centre.
*/
import { useCallback, useLayoutEffect, useReducer, useRef, type PointerEvent, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { arrive, focalFrom, leave, prepareLeave, type Direction, type Strength } from './depth';
import './DepthStage.css';

type Entry = { key: string; node: ReactNode; leaving: boolean };

type Props = {
  screenKey: string;
  direction: Direction;
  children: ReactNode;
  /** 'screen' for whole screens, 'step' for question to question (lower strength, shorter). */
  strength?: Strength;
  /** 'flex': screens are flex columns that fill the stage (pages); 'block': plain blocks. */
  layout?: 'flex' | 'block';
  className?: string;
  /** The first screen arrives from depth too (a page opened directly). */
  initialEnter?: boolean;
  /** Bring the window to the top as a change starts (whole screens). */
  scrollToTop?: boolean;
  /** Delay before a logo marked data-depth-swing comes back in, seconds. */
  swingDelay?: number;
};

const TAPPABLE = 'button, a, [role="radio"], [role="checkbox"], label';

export function DepthStage({
  screenKey,
  direction,
  children,
  strength = 'screen',
  layout = 'block',
  className,
  initialEnter = false,
  scrollToTop = false,
  swingDelay,
}: Props) {
  const reduced = useReducedMotion() ?? false;
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const nodes = useRef(new Map<string, HTMLDivElement>());
  const shownKey = useRef<string | null>(null);
  const tap = useRef<{ x: number; y: number; at: number } | null>(null);

  // Which screens are on stage: the current one, plus any still leaving (kept as they last were).
  const entries = useRef<Entry[] | null>(null);
  if (entries.current === null) {
    entries.current = [{ key: screenKey, node: children, leaving: false }];
  } else {
    const list = entries.current;
    const next = list.map((e) =>
      e.key === screenKey ? { key: e.key, node: children, leaving: false } : e.leaving ? e : { ...e, leaving: true },
    );
    if (!list.some((e) => e.key === screenKey)) next.push({ key: screenKey, node: children, leaving: false });
    entries.current = next;
  }

  const remove = useCallback((key: string) => {
    const list = entries.current;
    if (!list) return;
    const next = list.filter((e) => !(e.key === key && e.leaving));
    if (next.length !== list.length) {
      entries.current = next;
      rerender();
    }
  }, []);

  useLayoutEffect(() => {
    const prev = shownKey.current;
    shownKey.current = screenKey;
    const current = nodes.current.get(screenKey);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (prev === null) {
      if (initialEnter && current) {
        arrive(current, { direction: 1, focal: { x: vw / 2, y: vh / 2 }, strength, reduced });
      }
      return;
    }
    if (prev === screenKey) return;

    const focal = focalFrom(tap.current, direction);
    tap.current = null;
    const old = nodes.current.get(prev);
    const scroll = scrollToTop ? window.scrollY : 0;

    // Leaving first: out of the flow before the new screen is measured. The new screen is
    // hidden for that moment so the old one is measured at the size it had on screen (in a flex
    // stage the two would otherwise share the height).
    let prep = null;
    if (old) {
      const display = current?.style.display ?? '';
      if (current) current.style.display = 'none';
      prep = prepareLeave(old, scroll);
      if (current) current.style.display = display;
    }
    if (scroll > 0) window.scrollTo({ top: 0, behavior: 'instant' });
    // Forward the old screen flies past in front; back, the returning one comes in over it.
    if (old) old.style.zIndex = direction > 0 ? '2' : '1';
    if (current) current.style.zIndex = direction > 0 ? '1' : '2';
    if (prep) leave(prep, { direction, focal, strength, reduced }, () => remove(prev));
    if (current) arrive(current, { direction, focal, strength, reduced, swingDelay });
    // Only the props at the moment of the change matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKey]);

  const onPointerDown = (event: PointerEvent) => {
    const target = (event.target as Element | null)?.closest?.(TAPPABLE);
    if (target) {
      const r = target.getBoundingClientRect();
      tap.current = { x: r.left + r.width / 2, y: r.top + r.height / 2, at: performance.now() };
    } else {
      tap.current = { x: event.clientX, y: event.clientY, at: performance.now() };
    }
  };

  return (
    <div
      className={['depth-stage', `depth-stage--${layout}`, className].filter(Boolean).join(' ')}
      onPointerDownCapture={onPointerDown}
    >
      {entries.current.map((e) => (
        <div
          key={e.key}
          className="depth-screen"
          data-leaving={e.leaving || undefined}
          inert={e.leaving}
          aria-hidden={e.leaving || undefined}
          ref={(el) => {
            if (el) nodes.current.set(e.key, el);
            else nodes.current.delete(e.key);
          }}
        >
          {e.node}
        </div>
      ))}
    </div>
  );
}
