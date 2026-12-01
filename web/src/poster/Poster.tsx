/*
  The poster top. FOUNDATION STUB: the props are the contract; the Poster
  builder replaces the insides. See web/README.md, "The poster top".
*/
export type PosterProps = {
  /**
   * 'full': first visit, the layers assemble one by one.
   * 'quick': a returning visitor, a short version of the same.
   * 'none': everything is simply there (direct links, less motion).
   */
  arrival: 'full' | 'quick' | 'none';
  /** Layers wait, hidden, until this turns true. Ignored when arrival is 'none'. */
  play: boolean;
  /** The last layer (the booking button) has landed. */
  onArrived?: () => void;
};

export function Poster(_props: PosterProps) {
  return <section id="poster" style={{ minHeight: '100svh', background: 'var(--sky)' }} />;
}
