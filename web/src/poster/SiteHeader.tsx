/*
  The strip at the top of every page: the band's mark, the small language and
  music switches, and log in. On wide screens it is the top cinema bar.
  FOUNDATION STUB: the Poster builder replaces the insides.
*/
export type SiteHeaderProps = {
  /**
   * 'full' | 'quick': arrives as part of the page assembling, once `play` is true.
   * 'none': simply there.
   */
  arrival: 'full' | 'quick' | 'none';
  play: boolean;
  /** 'poster': sitting over the Sky poster on the home page. 'page': on a plain Paper page. */
  variant?: 'poster' | 'page';
};

export function SiteHeader(_props: SiteHeaderProps) {
  return null;
}
