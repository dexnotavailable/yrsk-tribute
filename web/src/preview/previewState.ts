/*
  PREVIEW ONLY. Knobs for looking at states that real data cannot show yet:
  guest cards flipped, the seats bar part-full, and the art panel's choices
  (the language switch's variants). Removed at go-live together with the
  preview panel.
*/
import { useSyncExternalStore } from 'react';

/** The language switch's corners. Square is the approved look. */
export type SwitchCorners = 'square' | 'rounded';
/** 'auto': framed on white, solid on dark (approved). Or one look everywhere. */
export type SwitchLook = 'auto' | 'framed' | 'solid';

export type PreviewState = {
  /** Show the guest band cards face up, as they will look on their reveal day. */
  revealGuests: boolean;
  /** 0 to 1. How full to draw the seats bar. 0 is the truth today: sales are not open. */
  hallFillSample: number;
  switchCorners: SwitchCorners;
  switchLook: SwitchLook;
};

/** The art panel's choices last for the browser tab, so a reload keeps them. */
const ART_KEY = 'yrsk.preview.art.v1';

function readArt(): Pick<PreviewState, 'switchCorners' | 'switchLook'> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ART_KEY) ?? '{}') as Partial<PreviewState>;
    return {
      switchCorners: saved.switchCorners === 'rounded' ? 'rounded' : 'square',
      switchLook: saved.switchLook === 'framed' || saved.switchLook === 'solid' ? saved.switchLook : 'auto',
    };
  } catch {
    return { switchCorners: 'square', switchLook: 'auto' };
  }
}

/** The switch reads these from <html> (LangSwitch.css), so the opening and the header both follow. */
function applyArt(state: PreviewState): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (state.switchCorners === 'square') delete root.dataset.lsCorners;
  else root.dataset.lsCorners = state.switchCorners;
  if (state.switchLook === 'auto') delete root.dataset.lsLook;
  else root.dataset.lsLook = state.switchLook;
}

let current: PreviewState = { revealGuests: false, hallFillSample: 0, ...readArt() };
applyArt(current);
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getPreview(): PreviewState {
  return current;
}

export function usePreview(): PreviewState {
  return useSyncExternalStore(subscribe, getPreview, getPreview);
}

export function setPreview(patch: Partial<PreviewState>): void {
  current = { ...current, ...patch };
  if ('switchCorners' in patch || 'switchLook' in patch) {
    applyArt(current);
    try {
      sessionStorage.setItem(ART_KEY, JSON.stringify({ switchCorners: current.switchCorners, switchLook: current.switchLook }));
    } catch {
      // Storage refused: the choice lasts until the next reload.
    }
  }
  listeners.forEach((listener) => listener());
}
