/*
  Smooth wheel scrolling on computers (Lenis). Phones keep their own native
  scrolling, which is already fluid. Off for people who asked for less motion.

  The setting is light on purpose: a short catch-up, so the page still feels
  directly attached to the wheel. Part of this crowd plays rhythm games and
  notices input lag.
*/
import { useEffect } from 'react';
import Lenis from 'lenis';

let instance: Lenis | null = null;

/** Scroll to a section. Uses the smooth scroller when it is running. */
export function scrollToId(id: string): void {
  const target = document.getElementById(id);
  if (!target) return;
  const lessMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (instance && !lessMotion) {
    instance.scrollTo(target, { duration: 1.1, easing: (t) => 1 - Math.pow(1 - t, 4) });
  } else {
    target.scrollIntoView({ behavior: lessMotion ? 'auto' : 'smooth', block: 'start' });
  }
}

export function useSmoothScroll(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
    const lessMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!finePointer || lessMotion) return;

    const lenis = new Lenis({ lerp: 0.14, wheelMultiplier: 1, anchors: true, autoRaf: true });
    instance = lenis;
    return () => {
      lenis.destroy();
      if (instance === lenis) instance = null;
    };
  }, [enabled]);
}
