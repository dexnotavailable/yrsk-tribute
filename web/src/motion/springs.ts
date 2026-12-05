/*
  How things move. One small set of springs, used everywhere, so the whole
  site feels like it is made of the same stuff.

  THEME 3 (Dex, 1 Dec 2026): tranquil. Movement is still fluid, meaning it
  can be interrupted and carries on from where it is, but it no longer
  bounces. Things glide in and settle. Nothing wobbles, swings or thumps.

  Polish round (Dex, 5 Dec 2026): "jussst a little slow, not too snappy, like
  deliberate". Everything was eased back by roughly 10-20% and the curves lost
  their sudden start. The one exception to "no bounce" is `hero`: the band's
  logo letters land with a little give.

  These values match the CSS names in styles/tokens.css (--t-enter = dur.enter,
  --t-stagger = stagger.items, --ease-settle = ease.settle). Change both together.

  Where the numbers come from (web/README.md, "What good motion feels like"):
  - Frequent actions finish around 300 ms. Rare moments may take longer.
  - Things arrive from 0.96 of their size or more, with a short rise, never from nothing.
  - Leaving is quicker than arriving and never eases in.
*/
import type { Transition } from 'motion/react';

export const spring = {
  /** Small things arriving: chips, a picked seat. A breath of overshoot, no more. */
  pop: { type: 'spring', visualDuration: 0.48, bounce: 0.12 },
  /** Something with weight settling: the character, a card. */
  land: { type: 'spring', visualDuration: 0.66, bounce: 0.06 },
  /** Big things travelling: title lines, the cinema bars, the booking strip. */
  slide: { type: 'spring', visualDuration: 0.8, bounce: 0 },
  /** Things under a finger: switches, presses, toggles. Stays quick: it answers a touch. */
  snappy: { type: 'spring', visualDuration: 0.28, bounce: 0.08 },
  /** Micro-interactions and icon pops: firm, no slop, a touch softer than before. */
  tactile: { type: 'spring', stiffness: 320, damping: 30, mass: 0.9 },
  /** Smooth damped glide for the survey progress hairline. */
  progress: { type: 'spring', stiffness: 170, damping: 26 },
  /** One thing arriving on a screen, at the site's deliberate pace. */
  settle: { type: 'spring', visualDuration: 0.6, bounce: 0 },
  /** A hero moment: a logo letter landing. The one place with a visible bounce (2-3 px at the signature size). */
  hero: { type: 'spring', visualDuration: 0.7, bounce: 0.4 },
  /** A control answering the pointer: a small lift or pop on hover. */
  hover: { type: 'spring', visualDuration: 0.3, bounce: 0.14 },
  /** Fades and colour. Never overshoots. */
  calm: { type: 'spring', visualDuration: 0.42, bounce: 0 },
  /** Following the pointer or the tilt of the phone. Soft, no bounce. */
  follow: { type: 'spring', stiffness: 50, damping: 20, mass: 1 },
} as const satisfies Record<string, Transition>;

/** Curves for the few things that are not springs. */
export const ease = {
  out: [0.22, 1, 0.36, 1],
  inOut: [0.65, 0, 0.35, 1],
  /** Things arriving and coming to rest. Matches --ease-settle. */
  settle: [0.25, 1, 0.5, 1],
  /** Camera travel: gentle start, cruise, long soft settle. Matches --ease-camera. */
  camera: [0.55, 0, 0.15, 1],
  /** Pieces flying past the lens: gentle start, then they keep going. Matches --ease-camera-past. */
  cameraPast: [0.2, 0.05, 0.5, 1],
  /** Pieces coming back in from beyond the edges: on screen at once, long soft settle. */
  cameraReturn: [0.3, 0.55, 0.15, 1],
  /** A screen falling away behind the returning one: it shrinks early, then drifts. Matches --ease-camera-recede. */
  cameraRecede: [0.25, 0.5, 0.35, 1],
  /** The logo arriving fast and braking. */
  swingIn: [0.2, 0.7, 0.35, 1],
} as const;

/** Seconds. */
export const dur = {
  /** A finger going down. Matches --t-press. */
  press: 0.12,
  /** Leaving a screen. Matches --t-exit. */
  exit: 0.24,
  fade: 0.28,
  /** A control answering the pointer. Matches --t-hover. */
  hover: 0.26,
  /** One thing arriving, when it is not a spring. Matches --t-enter. */
  enter: 0.56,
  /** A hero moment, when it is not a spring. Matches --t-enter-slow. */
  enterSlow: 1,
  /** A whole-screen change by camera travel. Matches --t-camera. */
  camera: 0.84,
  /** Question to question, the same travel at lower strength. Matches --t-camera-step. */
  cameraStep: 0.52,
  /** The logo whipping off the left edge. Matches --t-swing-out. */
  swingOut: 0.5,
  /** The logo coming back in and settling. Matches --t-swing-in. */
  swingIn: 0.64,
  /** The second logo starts this long after the first (once the title has cleared that corner). Matches --t-swing-handoff. */
  swingHandoff: 0.42,
} as const;

/** Seconds between neighbours when a group arrives one by one. */
export const stagger = {
  /** The logo's glyphs. */
  letters: 0.11,
  /** A list or a column of things. Matches --t-stagger. */
  items: 0.09,
} as const;
