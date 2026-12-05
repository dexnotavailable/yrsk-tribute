/*
  One icon component for the whole site, so every button draws from the same set.

      <Icon name="arrow-right" />            16px, follows the text colour
      <Icon name="check" size={20} />

  The names below are a contract: screens import them by name. The drawings
  may be redrawn at any time without touching the screens.

  How the set is drawn (polish round, 5 Dec 2026). Original drawings for this
  site; the three brand glyphs (discord, facebook, google) follow each brand's
  own published mark, reduced to one colour.
  - Grid: 16 x 16. Live area 2..14, so every icon keeps 2 px of air and sits
    level with 14-16 px text. Box shapes put their stroke centres on .75 /
    .25 so the outer edge lands on a whole pixel (2 and 14).
  - Stroke: 1.5 at 16 px (about the stem of Be Vietnam Pro 500 at 15 px),
    scaling with the size (1.875 at 20 px).
  - Caps butt, joins mitred: flat ends and sharp corners, the same square,
    straight cut as the rest of the page. Round only where the thing itself is
    round (clock, pin, user, link).
  - Solid fills only for small dots, note heads, the sparkle and brand glyphs.
  - Every icon is decorative to screen readers (aria-hidden); the control it
    sits in carries the name.
*/
import { useId, type ReactNode, type SVGProps } from 'react';

export const ICON_NAMES = [
  // The first-pass contract (keep every one of these).
  'arrow-right',
  'arrow-left',
  'chevron-left',
  'chevron-right',
  'chevron-down',
  'check',
  'close',
  'mail',
  'copy',
  'link',
  'share',
  'sparkle',
  'ticket',
  'note',
  'pin',
  'calendar',
  'user',
  'lock',
  'discord',
  // Added in the polish round.
  'chevron-up',
  'arrow-up-right',
  'external',
  'plus',
  'minus',
  'checkbox',
  'checkbox-on',
  'radio',
  'radio-on',
  'clock',
  'gift',
  'percent',
  'info',
  'warning',
  'alert',
  'globe',
  'facebook',
  'google',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

/** Solid parts (dots, note heads, glyphs) switch the stroke off. */
const solid = { fill: 'currentColor', stroke: 'none' } as const;

/* Drawings. A function receives a unique id for the few that need a mask. */
const DRAWINGS: Record<IconName, ReactNode | ((id: string) => ReactNode)> = {
  'arrow-right': <path d="M2 7.75h10.5M8.5 3.75l4 4-4 4" />,
  'arrow-left': <path d="M14 7.75H3.5M7.5 3.75l-4 4 4 4" />,
  'arrow-up-right': <path d="M4.5 11.5l6.75-6.75M5.25 4.75h6v6" />,
  'chevron-left': <path d="M10.5 3.75l-4 4 4 4" />,
  'chevron-right': <path d="M5.5 3.75l4 4-4 4" />,
  'chevron-down': <path d="M4 5.75l4 4 4-4" />,
  'chevron-up': <path d="M4 10.25l4-4 4 4" />,
  check: <path d="M2.75 7.75l3.5 3.5 7-7" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  plus: <path d="M8 2.75v10.5M2.75 8h10.5" />,
  minus: <path d="M2.75 8h10.5" />,

  mail: <path d="M2.75 3.75h10.5v8.5H2.75zM3 4.25L8 8.5l5-4.25" />,
  copy: <path d="M4.75 4.75h8.5v8.5h-8.5zM4.75 11.25h-2v-8.5h8.5v2" />,
  link: (
    <g transform="rotate(-45 8 8)">
      <rect x="1.25" y="5.5" width="7.25" height="5" rx="2.5" />
      <rect x="7.5" y="5.5" width="7.25" height="5" rx="2.5" />
    </g>
  ),
  share: <path d="M5.25 6.25h-2.5v7h10.5v-7h-2.5M8 10V2.75M5.25 5.5L8 2.75l2.75 2.75" />,
  external: <path d="M7 2.75H2.75v10.5h10.5V9M8 8l5.25-5.25M9 2.75h4.25V7" />,

  sparkle: <path {...solid} d="M8 1.5c.45 3.6 2.9 6.05 6.5 6.5-3.6.45-6.05 2.9-6.5 6.5-.45-3.6-2.9-6.05-6.5-6.5 3.6-.45 6.05-2.9 6.5-6.5z" />,
  ticket: (
    <>
      <path d="M2.75 4.25h10.5V6.5a1.5 1.5 0 0 0 0 3v2.25H2.75V9.5a1.5 1.5 0 0 0 0-3z" />
      <path d="M10 5.75v1.5M10 8.75v1.5" />
    </>
  ),
  note: (
    <>
      <path d="M5.75 12V3.75l7.5-1.5v8.25" />
      <ellipse {...solid} cx="3.9" cy="12" rx="2.1" ry="1.65" transform="rotate(-18 3.9 12)" />
      <ellipse {...solid} cx="11.4" cy="10.5" rx="2.1" ry="1.65" transform="rotate(-18 11.4 10.5)" />
    </>
  ),
  pin: (
    <>
      <path d="M8 14.25L4.4 9.6a4.75 4.75 0 1 1 7.2 0z" />
      <circle cx="8" cy="6.5" r="1.5" />
    </>
  ),
  calendar: <path d="M2.75 3.75h10.5v9.5H2.75zM2.75 6.75h10.5M5.25 2v3.25M10.75 2v3.25" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 4.75V8h2.75" />
    </>
  ),
  user: (
    <>
      <circle cx="8" cy="5.25" r="2.75" />
      <path d="M2.75 13.75c.4-2.4 2.3-3.75 5.25-3.75s4.85 1.35 5.25 3.75" />
    </>
  ),
  lock: <path d="M3.25 7.25h9.5v6.5h-9.5zM5.25 7.25V5a2.75 2.75 0 0 1 5.5 0v2.25M8 9.5v2" />,

  gift: (
    <>
      <path d="M2.75 6.25h10.5v2.5H2.75zM3.75 8.75v4.5h8.5v-4.5M8 6.25v7" />
      <path d="M8 6.25c-1.6 0-3.25-.6-3.25-1.9 0-1.05 1.2-1.6 2.15-.85C7.55 4 8 5 8 6.25c0-1.25.45-2.25 1.1-2.75.95-.75 2.15-.2 2.15.85 0 1.3-1.65 1.9-3.25 1.9z" />
    </>
  ),
  percent: (
    <>
      <path d="M12.25 3.75l-8.5 8.5" />
      <circle cx="4.75" cy="4.75" r="1.6" />
      <circle cx="11.25" cy="11.25" r="1.6" />
    </>
  ),

  checkbox: <path d="M2.75 2.75h10.5v10.5H2.75z" />,
  'checkbox-on': (id) => (
    <>
      <mask id={id}>
        <rect width="16" height="16" fill="#fff" />
        <path d="M4.5 8l2.25 2.25L11.5 5.5" stroke="#000" strokeWidth="1.5" fill="none" />
      </mask>
      <rect {...solid} x="2" y="2" width="12" height="12" mask={`url(#${id})`} />
    </>
  ),
  radio: <circle cx="8" cy="8" r="5.75" />,
  'radio-on': (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <circle {...solid} cx="8" cy="8" r="2.75" />
    </>
  ),

  info: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 7v4" />
      <circle {...solid} cx="8" cy="5" r=".9" />
    </>
  ),
  warning: (
    <>
      <path d="M8 2.5l5.9 10.75H2.1z" strokeLinejoin="round" />
      <path d="M8 6.5v3.25" />
      <circle {...solid} cx="8" cy="11.3" r=".85" />
    </>
  ),
  alert: (
    <>
      <path d="M5.5 2.25h5l3.25 3.25v5l-3.25 3.25h-5L2.25 10.5v-5z" />
      <path d="M8 5v3.75" />
      <circle {...solid} cx="8" cy="10.9" r=".9" />
    </>
  ),
  globe: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M2.25 8h11.5M8 2.25c-1.6 1.6-2.4 3.5-2.4 5.75s.8 4.15 2.4 5.75c1.6-1.6 2.4-3.5 2.4-5.75S9.6 3.85 8 2.25z" />
    </>
  ),

  /* Brand glyphs, one colour. Each is the brand's own mark scaled into the 2..14 area. */
  discord: (
    <path
      {...solid}
      transform="translate(1.75 3.25) scale(0.0983)"
      d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15zM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69z"
    />
  ),
  facebook: (
    <path
      {...solid}
      transform="translate(2 2) scale(0.01172)"
      d="M1024 512C1024 229.23 794.77 0 512 0S0 229.23 0 512c0 255.55 187.23 467.37 432 505.78V660H302V512h130V399.2C432 270.88 508.44 200 625.39 200 681.41 200 740 210 740 210v126h-64.56c-63.6 0-83.44 39.47-83.44 79.96V512h142l-22.7 148H592v357.78C836.77 979.37 1024 767.55 1024 512z"
    />
  ),
  google: <path d="M12.06 3.94A5.75 5.75 0 1 0 13.75 8H8.25" />,
};

type Props = Omit<SVGProps<SVGSVGElement>, 'name'> & {
  name: IconName;
  /** Width and height in px. Default 16. */
  size?: number;
};

export function Icon({ name, size = 16, className, ...rest }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, ''); // safe inside url(#...)
  const drawing = DRAWINGS[name];
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="butt"
      strokeLinejoin="miter"
      strokeMiterlimit={10}
      aria-hidden="true"
      focusable="false"
      className={['icon', `icon--${name}`, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {typeof drawing === 'function' ? drawing(`icon-${id}`) : drawing}
    </svg>
  );
}
