/*
  DepthStage: shows one screen at a time and moves between them by camera travel (see depth.ts).

  Give it a `screenKey` and the screen's content. When the key changes, the old screen stays
  mounted (frozen as it last was, inert, out of the flow, right where it was on screen) while it
  flies past or recedes, and the new one arrives in the same place, so both are on screen together
  and nothing jumps when the old one finally unmounts. The new screen's controls work at once.
  Changing the key back mid-flight brings the leaving screen back from wherever it is.

  The old screen starts flying in the very commit of the tap; the new screen mounts once that
  first frame of flight has been painted (two animation frames later). Mounting a screen is the expensive part (on a slow phone it can take a couple of hundred
  ms), and by then the flight is already running on the compositor, so the first frame of
  movement is cheap and nothing waits.

  `direction` says which way the camera moves for this change: 1 forward (push in), -1 back.
  The focal point is the control the visitor just tapped on a forward change, otherwise the centre.
*/
import { useCallback, useLayoutEffect, useReducer, useRef, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { useReducedMotion } from 'motion/react';
import { arrive, focalFrom, leave, prepareLeave, prime, splitFrom, takeCarried, type Direction, type Point, type Strength } from './depth';
import './DepthStage.css';

type Entry = { key: string; node: ReactNode; leaving: boolean; ready: boolean };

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
  /** Always travel toward the centre of the screen, whatever was tapped (a new place). */
  centred?: boolean;
  /** Pieces leaving upward pass under the stage's top edge (it is clipped there). */
  clipTop?: boolean;
};

const TAPPABLE = 'button, a, [role="radio"], [role="checkbox"], label';

type Pending = { key: string; direction: Direction; focal: Point; split?: number; topLine?: number };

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
  centred = false,
  clipTop = false,
}: Props) {
  const reduced = useReducedMotion() ?? false;
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const root = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, HTMLDivElement>());
  const shownKey = useRef<string | null>(null);
  const tap = useRef<{ x: number; y: number; at: number } | null>(null);
  const pending = useRef<Pending | null>(null);

  // Which screens are on stage: the current one, plus any still leaving (kept as they last were).
  const entries = useRef<Entry[] | null>(null);
  if (entries.current === null) {
    entries.current = [{ key: screenKey, node: children, leaving: false, ready: true }];
  } else {
    const list = entries.current;
    const next = list.map((e) =>
      e.key === screenKey ? { ...e, node: children, leaving: false } : e.leaving ? e : { ...e, leaving: true },
    );
    // A new screen is mounted one frame after the change (see above).
    if (!list.some((e) => e.key === screenKey)) next.push({ key: screenKey, node: children, leaving: false, ready: false });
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

  const arriveNow = useCallback(
    (p: Pending) => {
      const el = nodes.current.get(p.key);
      if (!el) return;
      // Anything carried (data-depth-carry) leaves the old screen now and flies from there.
      const leaving = (entries.current ?? [])
        .filter((e) => e.leaving)
        .map((e) => nodes.current.get(e.key))
        .filter((n): n is HTMLDivElement => Boolean(n));
      const carry = reduced ? undefined : takeCarried(leaving, el);
      arrive(el, { direction: p.direction, focal: p.focal, split: p.split, topLine: p.topLine, strength, reduced, swingDelay, carry });
    },
    [strength, reduced, swingDelay],
  );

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

    const focal = focalFrom(tap.current, direction, centred);
    // Centred (a new place): only the top band goes up, everything else goes down and out the
    // bottom, so nothing big passes over the top of the screen, where the new place's heading
    // is arriving.
    const split = centred ? vh * 0.3 : splitFrom(tap.current, direction);
    tap.current = null;
    const old = nodes.current.get(prev);
    const scroll = scrollToTop ? window.scrollY : 0;
    const topLine = clipTop && root.current ? root.current.getBoundingClientRect().top + scroll : undefined;

    // Leaving first: out of the flow before the new screen is measured. The new screen is
    // hidden for that moment so the old one is measured at the size it had on screen.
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
    if (prep) leave(prep, { direction, focal, split, topLine, strength, reduced }, () => remove(prev));

    const next: Pending = { key: screenKey, direction, focal, split, topLine };
    const entry = entries.current?.find((e) => e.key === screenKey);
    if (entry && !entry.ready) {
      // Mount it next frame; it arrives from its first painted frame.
      pending.current = next;
      // Two frames: the first rAF runs before the frame that shows the flight starting, so
      // mounting there would hold that frame back. The second runs once it has been painted.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const e = entries.current?.find((x) => x.key === next.key);
          if (!e || e.ready || e.leaving) return;
          entries.current = (entries.current ?? []).map((x) => (x.key === next.key ? { ...x, ready: true } : x));
          rerender();
        }),
      );
    } else {
      pending.current = null;
      arriveNow(next);
    }
    // Only the props at the moment of the change matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screenKey]);

  // The deferred screen has just mounted: it arrives now, before its first paint.
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p) return;
    const e = entries.current?.find((x) => x.key === p.key);
    if (!e || !e.ready || e.leaving) return;
    pending.current = null;
    arriveNow(p);
  });

  // The screen at rest whose control the pointer is on (this stage's own, not a nested one's).
  const screenOf = (target: Element | null): HTMLDivElement | null => {
    const host = target?.closest?.('.depth-screen');
    if (!host || host.parentElement !== root.current || host.hasAttribute('data-leaving')) return null;
    return host as HTMLDivElement;
  };
  const primeFor = (target: Element | null) => {
    if (!target?.closest?.(TAPPABLE)) return;
    const s = screenOf(target);
    if (s) prime(s, strength === 'step');
  };
  const onPointerOver = (event: PointerEvent) => primeFor(event.target as Element | null);

  // A screen still arriving takes no pointer (see depth.ts), so a tap on it lands on the stage:
  // pass it on to the control under the finger, so its controls still work at once.
  const onClick = (event: MouseEvent) => {
    if (event.target !== root.current) return;
    const arriving = Array.from(root.current.children).filter(
      (n): n is HTMLElement => n instanceof HTMLElement && n.hasAttribute('data-depth-arriving'),
    );
    for (const screen of arriving) {
      const hits = Array.from(screen.querySelectorAll<HTMLElement>(`${TAPPABLE}, input, textarea, select`)).filter((el) => {
        const r = el.getBoundingClientRect();
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
      });
      const hit = hits[hits.length - 1];
      if (!hit) continue;
      if (hit.matches('input, textarea, select')) hit.focus();
      else hit.click();
      return;
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    primeFor(event.target as Element | null);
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
      ref={root}
      className={['depth-stage', `depth-stage--${layout}`, className].filter(Boolean).join(' ')}
      data-clip-top={clipTop || undefined}
      onPointerDownCapture={onPointerDown}
      onPointerOver={onPointerOver}
      onClick={onClick}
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
          {e.ready ? e.node : null}
        </div>
      ))}
    </div>
  );
}
