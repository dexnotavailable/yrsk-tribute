/*
  The opening. FOUNDATION STUB: the props are the contract; the Opening
  builder replaces the insides. See web/README.md, "The opening".
*/
import { useEffect } from 'react';

export type OpeningProps = {
  /** 'first': the full sequence, waits for a click. 'returning': a short flash of the logo, then straight in. */
  mode: 'first' | 'returning';
  /** True once fonts, the mascot and the music have loaded. "Continue" is inactive until then. */
  ready: boolean;
  /**
   * First visit: the visitor clicked to continue. Returning: the logo flash ended.
   * `point` is where they clicked, in viewport pixels, or null when there was no click.
   * The page underneath starts assembling when this fires.
   */
  onContinue: (point: { x: number; y: number } | null) => void;
  /** The overlay has completely left and can be removed. */
  onGone: () => void;
};

export function Opening({ ready, onContinue, onGone }: OpeningProps) {
  useEffect(() => {
    if (!ready) return;
    onContinue(null);
    onGone();
  }, [ready, onContinue, onGone]);
  return null;
}
