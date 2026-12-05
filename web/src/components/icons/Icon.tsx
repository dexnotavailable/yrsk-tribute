/*
  One icon component for the whole site, so every button draws from the same set.

      <Icon name="arrow-right" />            16px, follows the text colour
      <Icon name="check" size={20} />

  The names below are a contract: screens import them by name. The drawings
  themselves may be redrawn at any time without touching the screens.
  All icons sit on a 16 x 16 grid and draw with `currentColor`.
*/
import type { ReactNode, SVGProps } from 'react';

export const ICON_NAMES = [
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
] as const;

export type IconName = (typeof ICON_NAMES)[number];

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/* First-pass drawings. Replace freely; keep the names. */
const DRAWINGS: Record<IconName, ReactNode> = {
  'arrow-right': <path {...line} d="M3 8h10M9 4l4 4-4 4" />,
  'arrow-left': <path {...line} d="M13 8H3M7 4 3 8l4 4" />,
  'chevron-left': <path {...line} d="M10 3 5 8l5 5" />,
  'chevron-right': <path {...line} d="m6 3 5 5-5 5" />,
  'chevron-down': <path {...line} d="m3 6 5 5 5-5" />,
  check: <path {...line} d="m3 8.5 3.2 3.2L13 5" />,
  close: <path {...line} d="m4 4 8 8M12 4l-8 8" />,
  mail: <path {...line} d="M2 4h12v8H2zM2 4.5l6 4.5 6-4.5" />,
  copy: <path {...line} d="M6 6h7v7H6zM3 10V3h7" />,
  link: <path {...line} d="M7 9a3 3 0 0 0 4.2 0l1.6-1.6a3 3 0 0 0-4.2-4.2L8 3.8M9 7a3 3 0 0 0-4.2 0L3.200 8.600a3 3 0 0 0 4.200 4.200L8 12.200" />,
  share: <path {...line} d="M8 10V2M5 5l3-3 3 3M3 9v4h10V9" />,
  sparkle: <path {...line} d="M8 2v4M8 10v4M2 8h4M10 8h4" />,
  ticket: <path {...line} d="M2 5h12v2a1 1 0 0 0 0 2v2H2V9a1 1 0 0 0 0-2zM10 5v6" />,
  note: <path {...line} d="M6 12V3l7-1v9M6 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM13 11a2 2 0 1 1-4 0 2 2 0 0 1 4 0z" />,
  pin: <path {...line} d="M8 14s4.500-4 4.500-7.500a4.500 4.500 0 0 0-9 0C3.500 10 8 14 8 14zM8 8a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3z" />,
  calendar: <path {...line} d="M2.500 4h11v9h-11zM2.500 7h11M5.500 2.500v3M10.500 2.500v3" />,
  user: <path {...line} d="M8 8a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM3 13.500c.600-2.300 2.500-3.500 5-3.500s4.400 1.200 5 3.500" />,
  lock: <path {...line} d="M4 7.500h8v6H4zM5.500 7.500V5a2.500 2.500 0 0 1 5 0v2.500" />,
  discord: <path {...line} d="M5 4.500C6 4 7 3.800 8 3.800s2 .200 3 .700c1.500 2 2 4 2 6.500-1 .800-2 1.200-3 1.200l-.700-1.200M5 4.500C3.500 6.500 3 8.500 3 11c1 .800 2 1.200 3 1.200l.700-1.200M6.300 9h.010M9.700 9h.010" />,
};

type Props = Omit<SVGProps<SVGSVGElement>, 'name'> & {
  name: IconName;
  /** Width and height in px. Default 16. */
  size?: number;
};

export function Icon({ name, size = 16, className, ...rest }: Props) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={['icon', `icon--${name}`, className].filter(Boolean).join(' ')}
      {...rest}
    >
      {DRAWINGS[name]}
    </svg>
  );
}
