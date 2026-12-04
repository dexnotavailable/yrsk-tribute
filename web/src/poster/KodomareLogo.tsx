/*
  The band's wide Kodomare logo in its original plum and brick, for the
  poster, right under the title (direction of 2 Dec 2026: "the brand is read").
  The shapes and colours come from src/assets/kodomareLogoWide.ts, generated
  from art/brand/kodomare-logo-wide.svg. Never a font.
*/
import { KODOMARE_WIDE_PIECES, KODOMARE_WIDE_VIEWBOX } from '../assets/kodomareLogoWide';

const { x, y, width, height } = KODOMARE_WIDE_VIEWBOX;

/** Dark-ground brand palette matching bot/assets/kodomare-logo-wide-dark.png (transparent background). */
const DARK_FILLS: Record<string, string> = {
  '#483650': '#f6f3ea',
  '#A14A51': '#d66870',
};

export function KodomareLogo({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <svg
      className={className}
      viewBox={`${x} ${y} ${width} ${height}`}
      role="img"
      aria-label="Kodomare"
      focusable="false"
    >
      {KODOMARE_WIDE_PIECES.map((piece) => (
        <path
          key={piece.id}
          d={piece.d}
          fill={onDark ? (DARK_FILLS[piece.fill] ?? '#f6f3ea') : piece.fill}
          fillRule="evenodd"
        />
      ))}
    </svg>
  );
}
