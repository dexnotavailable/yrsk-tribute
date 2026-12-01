/* A small Vietnamese flag for the language switch: red ground, yellow star. */
export function FlagVN({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 2) / 3} viewBox="0 0 30 20" aria-hidden="true" focusable="false">
      <rect width="30" height="20" rx="3" style={{ fill: 'var(--lang-vi)' }} />
      <path
        d="M15 3.6L16.5 8.1L21.3 8.1L17.4 10.9L18.9 15.4L15 12.6L11.1 15.4L12.6 10.9L8.7 8.1L13.5 8.1Z"
        style={{ fill: 'var(--lang-vi-star)' }}
      />
    </svg>
  );
}
