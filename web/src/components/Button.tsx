/*
  The button: a flat, square block (see Button.css). 'marker' / 'ink' is the
  heavy black main action, 'paper' the 2 px outlined secondary. A busy button
  cannot be pressed twice.
*/
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'wouter';
import './Button.css';

type Common = {
  children: ReactNode;
  /** 'marker' is the one main action on a screen. */
  tone?: 'marker' | 'paper' | 'ink';
  size?: 'lg' | 'md' | 'sm';
  /** No longer used: nothing on the site is tilted (theme 3). Kept so old callers still compile. */
  tilt?: number;
  className?: string;
  'data-layer'?: string;
};

type AsButton = Common & {
  href?: undefined;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** True while the action is running: looks pressed and ignores more presses. */
  busy?: boolean;
  disabled?: boolean;
  type?: 'button' | 'submit';
};

type AsLink = Common & {
  /** An address inside the site (starts with "/") or a full link. */
  href: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
};

export type ButtonProps = AsButton | AsLink;

export function Button(props: ButtonProps) {
  const { children, tone = 'paper', size = 'md', className } = props;
  const classes = ['btn', `btn--${tone}`, `btn--${size}`, className].filter(Boolean).join(' ');
  const style = undefined;
  const face = <span className="btn__face">{children}</span>;

  if (props.href !== undefined) {
    const internal = props.href.startsWith('/');
    if (internal) {
      return (
        <Link href={props.href} className={classes} style={style} onClick={props.onClick} data-layer={props['data-layer']}>
          {face}
        </Link>
      );
    }
    return (
      <a href={props.href} className={classes} style={style} onClick={props.onClick} data-layer={props['data-layer']}>
        {face}
      </a>
    );
  }

  const { busy = false, disabled = false, type = 'button', onClick } = props;
  return (
    <button
      type={type}
      className={classes}
      style={style}
      disabled={disabled}
      aria-busy={busy || undefined}
      data-layer={props['data-layer']}
      onClick={(event) => {
        if (busy) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {face}
    </button>
  );
}
