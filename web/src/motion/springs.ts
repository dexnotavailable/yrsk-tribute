/*
  How things move. One small set of springs, used everywhere, so the whole
  site feels like it is made of the same stuff.

  THEME 3 (Dex, 1 Dec 2026): tranquil. Movement is still fluid, meaning it
  can be interrupted and carries on from where it is, but it no longer
  bounces. Things glide in and settle. Nothing wobbles, swings or thumps.

  Where the numbers come from (web/README.md, "What good motion feels like"):
  - Frequent actions finish well under 300 ms. Rare moments may take longer.
  - Things arrive from 0.96 of their size or more, with a short rise, never from nothing.
  - Leaving is quicker than arriving and never eases in.
*/
import type { Transition } from 'motion/react';

export const spring = {
  /** Small things arriving: logo letters, chips, a picked seat. A breath of overshoot, no more. */
  pop: { type: 'spring', visualDuration: 0.42, bounce: 0.12 },
  /** Something with weight settling: the character, a card. */
  land: { type: 'spring', visualDuration: 0.6, bounce: 0.06 },
  /** Big things travelling: title lines, the cinema bars, the booking strip. */
  slide: { type: 'spring', visualDuration: 0.7, bounce: 0 },
  /** Things under a finger: switches, presses, toggles. */
  snappy: { type: 'spring', visualDuration: 0.24, bounce: 0.1 },
  /** Crisp, zero-slop tactile spring for micro-interactions and icon pops. */
  tactile: { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 },
  /** Smooth damped glide for top survey progress hairline. */
  progress: { type: 'spring', stiffness: 280, damping: 30 },
  /** One thing arriving on a screen, at the site's deliberate pace (polish round, 5 Dec 2026). */
  settle: { type: 'spring', visualDuration: 0.55, bounce: 0 },
  /** A hero moment: a logo letter, the title. A little bounce is allowed here. */
  hero: { type: 'spring', visualDuration: 0.7, bounce: 0.22 },
  /** A control answering the pointer: a small lift or pop on hover. */
  hover: { type: 'spring', visualDuration: 0.22, bounce: 0.18 },
  /** Fades and colour. Never overshoots. */
  calm: { type: 'spring', visualDuration: 0.35, bounce: 0 },
  /** Following the pointer or the tilt of the phone. Soft, no bounce. */
  follow: { type: 'spring', stiffness: 50, damping: 20, mass: 1 },
} as const satisfies Record<string, Transition>;

/** Curves for the few things that are not springs. */
export const ease = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
} as const;

/** Seconds. */
export const dur = {
  press: 0.11,
  exit: 0.2,
  fade: 0.25,
  /** One thing arriving, when it is not a spring. Matches --t-enter. */
  enter: 0.52,
} as const;

/** Seconds between neighbours when a group arrives one by one. */
export const stagger = {
  letters: 0.07,
  items: 0.06,
} as const;
