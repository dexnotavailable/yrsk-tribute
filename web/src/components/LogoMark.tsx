/*
  The band's mark, the WIDE Kodomare logo, in one colour. Used in the header.
  The brand colours (plum and brick) belong to the opening screen; on the site
  the mark is Paper on Night or Ink on Sky and Paper (docs/design.md, "The band's mark").

  The shapes come from src/assets/kodomareLogoWide.ts, which is generated from
  art/brand/kodomare-logo-wide.svg (each <path id="blobN" fill d> becomes a
  piece, and the viewBox is fitted to the ink).
*/
import { KODOMARE_WIDE_PIECES, KODOMARE_WIDE_VIEWBOX } from '../assets/kodomareLogoWide';
import './LogoMark.css';

type Props = {
  tone?: 'paper' | 'ink';
  /** What a screen reader says. Omit when the mark sits inside a labelled link. */
  label?: string;
  className?: string;
};

const { x, y, width, height } = KODOMARE_WIDE_VIEWBOX;

export function LogoMark({ tone = 'ink', label, className }: Props) {
  return (
    <svg
      className={['logo-mark', `logo-mark--${tone}`, className].filter(Boolean).join(' ')}
      viewBox={`${x} ${y} ${width} ${height}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {KODOMARE_WIDE_PIECES.map((piece) => (
        <path key={piece.id} d={piece.d} fillRule="evenodd" />
      ))}
    </svg>
  );
}
