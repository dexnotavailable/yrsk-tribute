/*
  When each layer of the top of the page arrives. The poster and the header
  both read from here, so they stay in step.

  Direction of 2 Dec 2026: tranquil and short. The picture fades in, the
  masthead rises a few pixels and fades, the character settles softly, then
  the band's logo, the date line and the button last. Everything eases out;
  nothing springs. About 2.3 s in all for a first visit.

  All times are seconds after `play` turns true. The first `wait` is the
  opening's reveal, still uncovering the poster.
*/
import { ease } from '../motion/springs';

export type Arrival = 'full' | 'quick' | 'none';

export type Choreography = {
  /** Nothing moves before this: the opening's reveal is still uncovering the poster. */
  wait: number;
  /** The background picture fades in. */
  sky: number;
  /** The masthead (both lines) rises and fades in. */
  title: number;
  /** The character settles. */
  mascot: number;
  /** The Kodomare logo. */
  logo: number;
  /** The date line. */
  date: number;
  /** The booking button, last. */
  button: number;
  /** The quiet "Xem vé" link under the button. */
  link: number;
  /** The header's bar and controls (read by SiteHeader). */
  bars: number;
  /** The header's text (read by SiteHeader). */
  text: number;
  /** Durations are multiplied by this (shorter in the quick version). */
  speed: number;
};

const FULL: Choreography = {
  wait: 0.45,
  sky: 0,
  title: 0.25,
  mascot: 0.45,
  logo: 0.75,
  date: 0.95,
  button: 1.15,
  link: 1.3,
  bars: 0.75,
  text: 0.95,
  speed: 1,
};

/** The same order squeezed into about 0.8 s, for a returning visitor. */
const QUICK: Choreography = {
  wait: 0.25,
  sky: 0,
  title: 0.06,
  mascot: 0.12,
  logo: 0.2,
  date: 0.26,
  button: 0.32,
  link: 0.36,
  bars: 0.2,
  text: 0.26,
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
