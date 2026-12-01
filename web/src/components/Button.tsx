/*
  The button: a thick paper tab with a hard shadow. Pressing drops it onto
  its shadow; letting go springs it back. A busy button cannot be pressed twice.
*/
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'wouter';
import './Button.css';

type Common = {
  children: ReactNode;
  /** 'marker' is the one main action on a screen. */
  tone?: 'marker' | 'paper' | 'ink';
  size?: 'lg' | 'md' | 'sm';
  /** A very small turn, so it looks placed by hand. Degrees. */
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
  const { children, tone = 'paper', size = 'md', tilt = 0, className } = props;
  const classes = ['btn', `btn--${tone}`, `btn--${size}`, className].filter(Boolean).join(' ');
  const style = tilt ? { rotate: `${tilt}deg` } : undefined;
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
