/*
  The band's wide Kodomare logo in its original plum and brick, for the
  poster, right under the title (direction of 2 Dec 2026: "the brand is read").
  The shapes and colours come from src/assets/kodomareLogoWide.ts, generated
  from art/brand/kodomare-logo-wide.svg. Never a font.
*/
import { KODOMARE_WIDE_PIECES, KODOMARE_WIDE_VIEWBOX } from '../assets/kodomareLogoWide';

const { x, y, width, height } = KODOMARE_WIDE_VIEWBOX;

export function KodomareLogo({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox={`${x} ${y} ${width} ${height}`}
      role="img"
      aria-label="Kodomare"
      focusable="false"
    >
      {KODOMARE_WIDE_PIECES.map((piece) => (
        <path key={piece.id} d={piece.d} fill={piece.fill} fillRule="evenodd" />
      ))}
    </svg>
  );
}
