/*
  The Vietnamese flag, drawn at the language switch's knob size (35 x 24):
  red ground, yellow five-pointed star. Square corners: the switch rounds them
  when the rounded variant is chosen. Colours are tokens.css --lang-vi and
  --lang-vi-star.
*/
export function FlagVN({ width = 35, height = 24 }: { width?: number; height?: number }) {
  return (
    <svg width={width} height={height} viewBox="0 0 35 24" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <rect width="35" height="24" style={{ fill: 'var(--lang-vi)' }} />
      <path
        d="M17.5 4.8L19.12 9.78L24.35 9.78L20.12 12.85L21.73 17.82L17.5 14.75L13.27 17.82L14.88 12.85L10.65 9.78L15.88 9.78Z"
        style={{ fill: 'var(--lang-vi-star)' }}
      />
    </svg>
  );
}
