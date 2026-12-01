/*
  The music, and the list of moments where notes land.

  How it stays light (docs/design.md, "Music and the bars"):
  - The track is streamed by an ordinary <audio> element. Nothing is decoded
    into memory, and the sound itself is never analysed while the page runs.
  - The moments where notes land were worked out ahead of time
    (web/scripts/find-hits.py) and saved as a small list. While the music plays
    we only walk down that list in step with the clock.
  - The walk stops when the music is off, the tab is hidden, the visitor asked
    for less motion, or nobody is listening for hits.

  Browsers refuse to start sound before a person has touched the page, so
  `unlock()` must be called from inside a click or key press. The opening's
  "click to continue" does that.
*/
import { useSyncExternalStore } from 'react';
import { getPrefs, setMusic } from '../state/prefs';

/** One note landing: which of the bands (low pitch to high) and how hard, 0 to 1. */
export type Hit = { band: number; strength: number };
export type HitListener = (hit: Hit) => void;

type HitsFile = {
  version: number;
  duration: number;
  bands: number;
  /** [seconds from the start, strength 0..1, band] */
  hits: [number, number, number][];
};

export type MusicStatus =
  | 'idle' // nothing loaded yet
  | 'loading'
  | 'ready' // loaded, waiting for a touch or switched off
  | 'playing'
  | 'missing'; // no track on this machine (the placeholder files are not in git)

const TRACK_URL = '/placeholders/audio/music-placeholder.m4a';
const HITS_URL = '/placeholders/audio/music-placeholder.hits.json';

/** How loud the music plays at most. It sits under the page, it is not the show. */
const VOLUME = 0.7;
const FADE_IN_S = 1.2;
const FADE_OUT_S = 0.35;
/** Fire each hit slightly early so the picture lands with the sound, as osu! does. */
const LEAD_S = 0.045;
/** Weaker hits than this are skipped. Tune by ear; the list keeps every strength. */
const MIN_STRENGTH = 0.4;

let status: MusicStatus = 'idle';
let audio: HTMLAudioElement | null = null;
let hits: HitsFile | null = null;
let bands = 12;
let context: AudioContext | null = null;
let gain: GainNode | null = null;
let unlocked = false;
let loadPromise: Promise<void> | null = null;

const statusListeners = new Set<() => void>();
const hitListeners = new Set<HitListener>();

let frame = 0;
let cursor = 0;
let lastTime = 0;

function setStatus(next: MusicStatus): void {
  if (next === status) return;
  status = next;
  statusListeners.forEach((listener) => listener());
}

function prefersLessMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Start fetching the track and its list. Safe to call more than once. */
export function loadMusic(): Promise<void> {
  if (loadPromise) return loadPromise;
  setStatus('loading');

  const element = new Audio();
  element.preload = 'auto';
  element.loop = true;
  element.crossOrigin = 'anonymous';
  element.src = TRACK_URL;
  audio = element;

  const trackReady = new Promise<void>((resolve, reject) => {
    element.addEventListener('canplay', () => resolve(), { once: true });
    element.addEventListener('error', () => reject(new Error('track missing')), { once: true });
  });

  const hitsReady = fetch(HITS_URL)
    .then((response) => {
      if (!response.ok) throw new Error('hit list missing');
      return response.json() as Promise<HitsFile>;
    })
    .then((file) => {
      hits = file;
      bands = file.bands;
    })
    .catch(() => {
      // A track with no list still plays; the bars simply stay at rest.
      hits = null;
    });

  loadPromise = Promise.all([trackReady, hitsReady]).then(
    () => {
      setStatus('ready');
      if (unlocked && getPrefs().music) void start();
    },
    () => {
      audio = null;
      setStatus('missing');
    },
  );

  element.addEventListener('playing', () => {
    setStatus('playing');
    syncWalk();
  });
  element.addEventListener('pause', () => {
    if (status === 'playing') setStatus('ready');
    syncWalk();
  });

  return loadPromise;
}

function ensureGraph(): void {
  if (context || !audio) return;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  try {
    context = new Ctor();
    const source = context.createMediaElementSource(audio);
    gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(context.destination);
  } catch {
    // No Web Audio: the track still plays, just without fades.
    context = null;
    gain = null;
  }
}

function fadeTo(level: number, seconds: number): void {
  if (!context || !gain) {
    // iOS ignores `volume`, which is why the gain node is the normal path.
    if (audio) audio.volume = level;
    return;
  }
  const now = context.currentTime;
  gain.gain.cancelScheduledValues(now);
  gain.gain.setValueAtTime(gain.gain.value, now);
  gain.gain.linearRampToValueAtTime(level, now + seconds);
}

async function start(): Promise<void> {
  if (!audio || status === 'missing') return;
  ensureGraph();
  try {
    if (context && context.state === 'suspended') await context.resume();
    await audio.play();
    fadeTo(VOLUME, FADE_IN_S);
  } catch {
    // The browser still wants a touch. The next one will try again.
    unlocked = false;
  }
}

function stop(): void {
  if (!audio) return;
  fadeTo(0, FADE_OUT_S);
  const element = audio;
  window.setTimeout(() => {
    if (!getPrefs().music || document.hidden) element.pause();
  }, FADE_OUT_S * 1000 + 30);
}

/**
 * Call from inside a click, tap or key press. From then on the browser lets
 * us play. Starts the music if the visitor left it on.
 */
export function unlockMusic(): void {
  unlocked = true;
  if (getPrefs().music) {
    void loadMusic().then(() => {
      if (getPrefs().music) void start();
    });
  }
}

/** The music switch. Remembers the choice and starts or stops the track. */
export function setMusicOn(on: boolean): void {
  setMusic(on);
  if (on) {
    unlocked = true; // flipping the switch is itself a touch
    void loadMusic().then(() => {
      if (getPrefs().music) void start();
    });
  } else {
    stop();
  }
}

/** Listen for notes landing. Returns the function that stops listening. */
export function onHit(listener: HitListener): () => void {
  hitListeners.add(listener);
  syncWalk();
  return () => {
    hitListeners.delete(listener);
    syncWalk();
  };
}

/** How many bands the current list uses (bars on the poster match this). */
export function getBandCount(): number {
  return bands;
}

// --- Walking the list in step with the clock ---------------------------------

function shouldWalk(): boolean {
  return (
    status === 'playing' &&
    hits !== null &&
    hitListeners.size > 0 &&
    !document.hidden &&
    !prefersLessMotion()
  );
}

function seekCursor(time: number): void {
  if (!hits) return;
  // First hit at or after `time`.
  let low = 0;
  let high = hits.hits.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((hits.hits[mid] as [number, number, number])[0] < time) low = mid + 1;
    else high = mid;
  }
  cursor = low;
}

function walk(): void {
  frame = 0;
  if (!shouldWalk() || !audio || !hits) return;

  const time = audio.currentTime + LEAD_S;
  // The track looped, or someone jumped around in it.
  if (time < lastTime - 0.05 || time > lastTime + 1) seekCursor(time - 0.02);
  lastTime = time;

  const list = hits.hits;
  while (cursor < list.length) {
    const entry = list[cursor] as [number, number, number];
    if (entry[0] > time) break;
    cursor += 1;
    if (entry[1] < MIN_STRENGTH) continue;
    const hit: Hit = { band: entry[2], strength: entry[1] };
    hitListeners.forEach((listener) => listener(hit));
  }

  frame = requestAnimationFrame(walk);
}

function syncWalk(): void {
  if (shouldWalk()) {
    if (!frame && audio) {
      lastTime = audio.currentTime + LEAD_S;
      seekCursor(lastTime);
      frame = requestAnimationFrame(walk);
    }
  } else if (frame) {
    cancelAnimationFrame(frame);
    frame = 0;
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!audio) return;
    if (document.hidden) {
      // A hidden tab makes no sound and does no work.
      if (!audio.paused) {
        fadeTo(0, 0.15);
        audio.pause();
      }
    } else if (unlocked && getPrefs().music && status !== 'missing') {
      void start();
    }
    syncWalk();
  });
  if (typeof matchMedia === 'function') {
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', syncWalk);
  }
}

// --- For React ---------------------------------------------------------------

function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function getMusicStatus(): MusicStatus {
  return status;
}

export function useMusicStatus(): MusicStatus {
  return useSyncExternalStore(subscribeStatus, getMusicStatus, getMusicStatus);
}
