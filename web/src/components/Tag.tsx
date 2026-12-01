/*
  The tag: a small, straight label in a hairline box. Used for a seat under
  the pointer and for the chips in the booking summary.

  THEME 3 (Dex, 1 Dec 2026): no paper cut, no punched hole, no string, no
  swing. The old props (`tilt`, `seed`, `string`, `pin`, `wake`, `wakeDelay`,
  `wakePush`, `swingOnTouch`) are still accepted so older callers compile,
  but they do nothing. `shape="pennant"` is now the same box, a little tighter.
*/
import type { CSSProperties, ReactNode } from 'react';
import './Tag.css';

type Props = {
  children: ReactNode;
  tone?: 'paper' | 'haze' | 'marker';
  /** A dashed frame: something not printed yet. */
  dashed?: boolean;
  /** 'pennant' is the same straight box with tighter padding. */
  shape?: 'tag' | 'pennant';
  /** No-op since theme 3. */
  tilt?: number;
  /** No-op since theme 3. */
  seed?: number;
  /** No-op since theme 3. */
  string?: number;
  /** No-op since theme 3. */
  pin?: boolean;
  /** No-op since theme 3. */
  wake?: boolean;
  /** No-op since theme 3. */
  wakeDelay?: number;
  /** No-op since theme 3. */
  wakePush?: number;
  /** No-op since theme 3. */
  swingOnTouch?: boolean;
  className?: string;
  style?: CSSProperties;
};

export function Tag({ children, tone = 'paper', dashed = false, shape = 'tag', className, style }: Props) {
  const classes = ['tag', `tag--${shape}`, `tag--${tone}`, dashed ? 'tag--dashed' : '', className].filter(Boolean).join(' ');
  return (
    <span className={classes} style={style}>
      <span className="tag__content">{children}</span>
    </span>
  );
}
