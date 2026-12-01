/*
  The white bars that jump with the music (docs/design.md, "Music and the bars").

  One bar per letter of the upright pair of title rows (the upside-down copy
  has none). A bar only moves when a note lands: its level rises toward the
  hit's strength in about 70 ms, then falls back exponentially (time constant
  about 0.35 s). Calm: at most 0.3 em above the letter. One requestAnimationFrame loop drives every
  bar, writing `transform` straight to the elements; React never re-renders
  per frame. The loop runs only while a bar is above rest.

  Preview helpers:
    ?bars=demo   every bar held at 60%, to inspect where each one sits
    ?bars=pulse  a slow walk of fake hits, one bar every 200 ms
*/
import { useEffect } from 'react';
import { getBandCount, onHit, type Hit } from '../audio/music';

/** How far a bar rises above the letter at full strength, em. */
export const BAR_RISE = 0.3;
const RISE_S = 0.07;
const FALL_TAU_S = 0.35;
const REST = 0.004;

export type BarMode = 'music' | 'demo' | 'pulse';

export function barModeFromUrl(): BarMode {
  const value = new URLSearchParams(location.search).get('bars');
  return value === 'demo' || value === 'pulse' ? value : 'music';
}

type Bar = {
  elements: Set<HTMLElement>;
  /** 0..1, how far up the bar is (1 = BAR_RISE above the ink). */
  level: number;
  /** Where the current jump is heading, and when it started. */
  goal: number;
  since: number;
  /** Fraction of the bar's height that is tucked inside the letter. */
  tucked: number;
};

const bars: Bar[] = [];
let frame = 0;
let last = 0;

function bar(index: number): Bar {
  let entry = bars[index];
  if (!entry) {
    entry = { elements: new Set(), level: 0, goal: 0, since: 0, tucked: 0 };
    bars[index] = entry;
  }
  return entry;
}

function write(entry: Bar): void {
  // At rest the bar is flat (scaleY 0). Moving, the visible part above the
  // ink is exactly level × BAR_RISE; the tucked part stays hidden in the stroke.
  const scale = entry.level <= REST ? 0 : entry.tucked + (1 - entry.tucked) * entry.level;
  const value = `scaleY(${scale.toFixed(4)})`;
  entry.elements.forEach((element) => {
    element.style.transform = value;
  });
}

function tick(now: number): void {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  let moving = false;
  for (const entry of bars) {
    if (!entry) continue;
    if (entry.goal > 0) {
      // Up fast: close most of the gap within RISE_S.
      entry.level += (entry.goal - entry.level) * (1 - Math.exp(-dt / (RISE_S / 3)));
      if (now - entry.since >= RISE_S * 1000 || entry.level >= entry.goal - 0.01) {
        entry.level = Math.max(entry.level, entry.goal * 0.97);
        entry.goal = 0;
      }
    } else if (entry.level > REST) {
      // Down slow.
      entry.level *= Math.exp(-dt / FALL_TAU_S);
    } else {
      entry.level = 0;
    }
    write(entry);
    if (entry.goal > 0 || entry.level > 0) moving = true;
  }
  frame = moving ? requestAnimationFrame(tick) : 0;
}

function kick(): void {
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

/** A note landed on bar `index`. */
function hitBar(index: number, strength: number): void {
  const entry = bars[index];
  if (!entry) return;
  if (strength <= entry.level) return;
  entry.goal = strength;
  entry.since = performance.now();
  kick();
}

/**
 * Hands a bar element to the engine. `tucked` is the part of its height that
 * hides inside the letter. Returns the function that takes it back.
 */
export function registerBar(index: number, element: HTMLElement, tucked: number): () => void {
  const entry = bar(index);
  entry.tucked = tucked;
  entry.elements.add(element);
  write(entry);
  return () => {
    entry.elements.delete(element);
  };
}

function holdAll(level: number): void {
  for (const entry of bars) {
    if (!entry) continue;
    entry.level = level;
    entry.goal = 0;
    write(entry);
  }
}

/**
 * Runs the bars while `active` (the poster is on screen and motion is allowed).
 * `count` is the number of letters.
 */
export function useMusicBars(active: boolean, count: number, mode: BarMode, ready: boolean): void {
  useEffect(() => {
    if (!ready) return;
    if (mode === 'demo') {
      holdAll(0.6);
      return () => holdAll(0);
    }
    if (!active) return;

    if (mode === 'pulse') {
      let step = 0;
      const timer = window.setInterval(() => {
        hitBar(step % count, 0.55 + 0.45 * ((step * 7) % 5) / 4);
        step += 1;
      }, 200);
      return () => window.clearInterval(timer);
    }

    const stop = onHit((hit: Hit) => {
      const bands = Math.max(1, getBandCount());
      const index = Math.min(count - 1, Math.floor((hit.band * count) / bands));
      hitBar(index, Math.min(1, hit.strength));
    });
    return stop;
  }, [active, count, mode, ready]);

  // Leaving or pausing: everything falls back to rest.
  useEffect(() => {
    if (active || mode === 'demo') return;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    holdAll(0);
  }, [active, mode]);
}
