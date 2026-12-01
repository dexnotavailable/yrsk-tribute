/*
  The visitor's remembered choices: language, music on or off, and whether
  they have already seen the opening. Kept in the browser, nothing is sent.
*/
import { useSyncExternalStore } from 'react';

export type Lang = 'vi' | 'en';

export type Prefs = {
  lang: Lang;
  music: boolean;
  seenOpening: boolean;
};

const KEY = 'yrsk.prefs.v1';
const DEFAULTS: Prefs = { lang: 'vi', music: true, seenOpening: false };

function read(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw) as Partial<Prefs>;
    return {
      lang: saved.lang === 'en' ? 'en' : 'vi',
      music: typeof saved.music === 'boolean' ? saved.music : DEFAULTS.music,
      seenOpening: saved.seenOpening === true,
    };
  } catch {
    return DEFAULTS;
  }
}

let current: Prefs = read();
const listeners = new Set<() => void>();

function write(next: Prefs): void {
  current = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private browsing can refuse storage. The choice then lasts for this visit only.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Another tab changed a choice: follow it.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    current = read();
    listeners.forEach((listener) => listener());
  });
}

export function getPrefs(): Prefs {
  return current;
}

export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, getPrefs, getPrefs);
}

export function setLang(lang: Lang): void {
  if (lang !== current.lang) write({ ...current, lang });
}

export function setMusic(music: boolean): void {
  if (music !== current.music) write({ ...current, music });
}

export function markOpeningSeen(): void {
  if (!current.seenOpening) write({ ...current, seenOpening: true });
}

/** Preview tool: makes the next load behave like a first visit. */
export function forgetOpening(): void {
  write({ ...current, seenOpening: false });
}
