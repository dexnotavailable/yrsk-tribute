/*
  When each layer of the top of the page arrives. The poster and the header
  both read from here, so they stay in step (docs/design.md, "The opening",
  step 6: Sky, back letters, character, front letters, small lines, bars, button).

  Theme 3: tranquil. Everything fades while gliding a short way and settles;
  nothing springs. About 2.2 s in all for a first visit.

  All times are seconds after `play` turns true. The first `wait` is the
  sky-coloured disc that covers the screen as the opening leaves.
*/
import { ease } from '../motion/springs';

export type Arrival = 'full' | 'quick' | 'none';

export type Choreography = {
  /** Nothing moves before this: the opening's disc still covers the screen. */
  wait: number;
  back: number;
  mascot: number;
  front: number;
  /** The first small line of text; the others follow `textStep` apart. */
  text: number;
  textStep: number;
  /** Wide screens: the two cinema bars (and the header's contents with the top one). */
  bars: number;
  button: number;
  link: number;
  /** Durations are multiplied by this (shorter in the quick version). */
  speed: number;
};

const FULL: Choreography = {
  wait: 0.45,
  back: 0,
  mascot: 0.2,
  front: 0.35,
  text: 0.6,
  textStep: 0.06,
  bars: 0.75,
  button: 1.05,
  link: 1.15,
  speed: 1,
};

/** The same order squeezed into about 0.7 s, for a returning visitor. */
const QUICK: Choreography = {
  wait: 0.25,
  back: 0,
  mascot: 0.04,
  front: 0.08,
  text: 0.14,
  textStep: 0.02,
  bars: 0.18,
  button: 0.26,
  link: 0.3,
  speed: 0.5,
};

export function choreography(arrival: Arrival): Choreography {
  return arrival === 'quick' ? QUICK : FULL;
}

const OUT = [...ease.out] as [number, number, number, number];

/** A glide: eases out, no overshoot, starting after `delay`. For position and opacity alike. */
export function glideAt(delay: number, c: Choreography, seconds = 0.8) {
  return { duration: seconds * c.speed, ease: OUT, delay: c.wait + delay };
}

/** A plain fade. */
export function fadeAt(delay: number, c: Choreography, seconds = 0.6) {
  return { duration: seconds * c.speed, ease: OUT, delay: c.wait + delay };
}

/** The visitor clicked or pressed a key during the arrival: jump to the end. */
export function onSkip(skip: () => void): () => void {
  const handler = () => skip();
  window.addEventListener('pointerdown', handler, { capture: true });
  window.addEventListener('keydown', handler, { capture: true });
  return () => {
    window.removeEventListener('pointerdown', handler, { capture: true });
    window.removeEventListener('keydown', handler, { capture: true });
  };
}
