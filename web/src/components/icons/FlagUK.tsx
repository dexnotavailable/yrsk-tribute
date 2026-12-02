/*
  The British flag, simplified so it still reads at the language switch's knob
  size (35 x 24): blue ground, white diagonals with a thin red line, a white
  cross with a red cross on it. Colours are tokens.css --lang-en and --lang-vi.
*/
import { useId } from 'react';

export function FlagUK({ width = 35, height = 24 }: { width?: number; height?: number }) {
  const clip = useId();
  return (
    <svg width={width} height={height} viewBox="0 0 35 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <clipPath id={clip}>
        <rect width="35" height="24" />
      </clipPath>
      <g clipPath={`url(#${clip})`}>
        <rect width="35" height="24" style={{ fill: 'var(--lang-en)' }} />
        <path d="M0 0L35 24M35 0L0 24" stroke="#fff" strokeWidth="4.8" />
        <path d="M0 0L35 24M35 0L0 24" strokeWidth="1.6" style={{ stroke: 'var(--lang-vi)' }} />
        <rect x="0" y="8.4" width="35" height="7.2" fill="#fff" />
        <rect x="13.9" y="0" width="7.2" height="24" fill="#fff" />
        <rect x="0" y="9.9" width="35" height="4.2" style={{ fill: 'var(--lang-vi)' }} />
        <rect x="15.4" y="0" width="4.2" height="24" style={{ fill: 'var(--lang-vi)' }} />
      </g>
    </svg>
  );
}
