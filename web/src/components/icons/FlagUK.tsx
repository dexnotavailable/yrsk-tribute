/*
  A small British flag for the language switch. Simplified so it still reads
  at 22 px: blue ground, white diagonals, a red cross edged in white.
  Colours are the language switch's own (tokens.css: --lang-en, --lang-vi).
*/
import { useId } from 'react';

export function FlagUK({ size = 22 }: { size?: number }) {
  const clip = useId();
  return (
    <svg width={size} height={(size * 2) / 3} viewBox="0 0 30 20" aria-hidden="true" focusable="false">
      <clipPath id={clip}>
        <rect width="30" height="20" rx="3" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="30" height="20" style={{ fill: 'var(--lang-en)' }} />
        <path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="4" />
        <rect x="0" y="7" width="30" height="6" fill="#fff" />
        <rect x="12" y="0" width="6" height="20" fill="#fff" />
        <rect x="0" y="8.4" width="30" height="3.2" style={{ fill: 'var(--lang-vi)' }} />
        <rect x="13.4" y="0" width="3.2" height="20" style={{ fill: 'var(--lang-vi)' }} />
      </g>
    </svg>
  );
}
