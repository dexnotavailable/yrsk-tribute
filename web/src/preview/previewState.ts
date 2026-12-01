/*
  PREVIEW ONLY. Knobs for looking at states that real data cannot show yet:
  guest cards flipped, the seats bar part-full. Removed at go-live together
  with the preview panel.
*/
import { useSyncExternalStore } from 'react';

export type PreviewState = {
  /** Show the guest band cards face up, as they will look on their reveal day. */
  revealGuests: boolean;
  /** 0 to 1. How full to draw the seats bar. 0 is the truth today: sales are not open. */
  hallFillSample: number;
};

let current: PreviewState = { revealGuests: false, hallFillSample: 0 };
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
  listeners.forEach((listener) => listener());
}
