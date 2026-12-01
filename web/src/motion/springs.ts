/*
  How things move. One small set of springs, used everywhere, so the whole
  site feels like it is made of the same stuff.

  Where the numbers come from (web/README.md, "What good motion feels like"):
  - Bounce stays in the "cute, not toy" band: damping ratio about 0.6 to 0.8.
  - Light things bounce more than heavy things.
  - Frequent actions finish well under 300 ms. Rare moments may take longer.
  - Things arrive from scale 0.9 or more, never from nothing.
  - Leaving is quicker than arriving and never eases in.
*/
import type { Transition } from 'motion/react';

export const spring = {
  /** Small light things arriving: logo letters, tags, stickers. */
  pop: { type: 'spring', visualDuration: 0.36, bounce: 0.42 },
  /** Something with weight landing: the mascot, a card settling. */
  land: { type: 'spring', visualDuration: 0.5, bounce: 0.3 },
  /** Big things travelling: title lines, the cinema bars, the booking strip. */
  slide: { type: 'spring', visualDuration: 0.6, bounce: 0.12 },
  /** Things under a finger: switches, presses, toggles. */
  snappy: { type: 'spring', visualDuration: 0.22, bounce: 0.25 },
  /** Fades and colour. Never overshoots. */
  calm: { type: 'spring', visualDuration: 0.3, bounce: 0 },
  /** Following the pointer or the tilt of the phone. Soft, no bounce. */
  follow: { type: 'spring', stiffness: 60, damping: 18, mass: 1 },
} as const satisfies Record<string, Transition>;

/** Curves for the few things that are not springs. */
export const ease = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const;

/** Seconds. */
export const dur = {
  press: 0.11,
  exit: 0.18,
  fade: 0.2,
} as const;

/** Seconds between neighbours when a group arrives one by one. */
export const stagger = {
  letters: 0.055,
  items: 0.05,
} as const;
