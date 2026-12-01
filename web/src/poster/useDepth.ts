/*
  Depth: the three poster layers shift by different amounts so the character
  really stands inside the word (docs/design.md, "Motion").

  - With a mouse: opposite to the pointer, up to 4 / 8 / 12 px (gentle).
  - On a phone: the tilt of the phone, but only where the browser gives it
    without asking (Android). We never call requestPermission(): no pop-up on
    this site. Otherwise a gentle shift as the poster scrolls away.
  - Less motion: everything stays still.

  All motion values; nothing goes through React state per frame.
*/
import { useEffect, type RefObject } from 'react';
import { useMotionValue, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react';
import { spring } from '../motion/springs';

/** Most a layer moves with the pointer or the tilt, px. */
const AMOUNT = { back: 4, mascot: 8, front: 12 } as const;
/** Degrees of phone tilt that give the full shift. */
const TILT_RANGE = 18;
/** Scroll fallback: how many times AMOUNT a layer travels over one screen of scrolling. */
const SCROLL_FACTOR = 3;

export type Layer = keyof typeof AMOUNT;
export type DepthValues = Record<Layer, { x: MotionValue<number>; y: MotionValue<number> }>;

const clamp = (value: number) => Math.max(-1, Math.min(1, value));

export function useDepth(area: RefObject<HTMLElement | null>, enabled: boolean): DepthValues {
  const nx = useMotionValue(0);
  const ny = useMotionValue(0);
  const sx = useSpring(nx, spring.follow);
  const sy = useSpring(ny, spring.follow);
  /** 1 when the scroll fallback is in use, else 0. */
  const scrollWeight = useMotionValue(0);
  const { scrollY } = useScroll();

  useEffect(() => {
    nx.set(0);
    ny.set(0);
    scrollWeight.set(0);
    if (!enabled) return;
    const element = area.current;
    if (!element) return;

    const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (finePointer) {
      const move = (event: PointerEvent) => {
        const box = element.getBoundingClientRect();
        nx.set(clamp(((event.clientX - box.left) / box.width) * 2 - 1));
        ny.set(clamp(((event.clientY - box.top) / box.height) * 2 - 1));
      };
      const leave = () => {
        nx.set(0);
        ny.set(0);
      };
      element.addEventListener('pointermove', move);
      element.addEventListener('pointerleave', leave);
      return () => {
        element.removeEventListener('pointermove', move);
        element.removeEventListener('pointerleave', leave);
      };
    }

    // A phone. Tilt only where it needs no permission prompt.
    const Orientation = typeof DeviceOrientationEvent === 'undefined' ? null : DeviceOrientationEvent;
    const asksPermission =
      Orientation !== null && typeof (Orientation as unknown as { requestPermission?: unknown }).requestPermission === 'function';
    if (!Orientation || asksPermission) {
      scrollWeight.set(1);
      return;
    }
    let rest: { beta: number; gamma: number } | null = null;
    const onTilt = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      if (!rest) rest = { beta: event.beta, gamma: event.gamma };
      nx.set(clamp((event.gamma - rest.gamma) / TILT_RANGE));
      ny.set(clamp((event.beta - rest.beta) / TILT_RANGE));
    };
    window.addEventListener('deviceorientation', onTilt);
    // No real readings soon: this phone gives none, so use the scroll instead.
    const fallback = window.setTimeout(() => {
      if (!rest) {
        window.removeEventListener('deviceorientation', onTilt);
        scrollWeight.set(1);
      }
    }, 1200);
    return () => {
      window.clearTimeout(fallback);
      window.removeEventListener('deviceorientation', onTilt);
    };
  }, [area, enabled, nx, ny, scrollWeight]);

  const layer = (amount: number) => ({
    x: useTransform(sx, (value) => -value * amount),
    y: useTransform([sy, scrollY, scrollWeight], ([value, scrolled, weight]) => {
      const screen = typeof window === 'undefined' ? 800 : window.innerHeight;
      const shift = (weight as number) * -Math.min(1, (scrolled as number) / screen) * amount * SCROLL_FACTOR;
      return -(value as number) * amount + shift;
    }),
  });

  // Called in a fixed order on every render, so the hook rules hold.
  return {
    back: layer(AMOUNT.back),
    mascot: layer(AMOUNT.mascot),
    front: layer(AMOUNT.front),
  };
}
