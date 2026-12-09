/*
  The band's official 2027 Kodomare logo (コドマレ / KODOMARE), drawn by hiwaeri.
  Uses the dedicated dark-ground website variant on #0A0A0A surfaces and the
  original navy/coral variant on light surfaces. Never a font.
*/
export function KodomareLogo({ className, onDark = false }: { className?: string; onDark?: boolean }) {
  const src = onDark ? '/brand/kodomare-logo-website.webp' : '/brand/kodomare-logo-light.webp';
  const width = 1200;
  const height = onDark ? 479 : 468;

  return (
    <img
      src={src}
      alt="Kodomare"
      width={width}
      height={height}
      decoding="async"
      draggable={false}
      className={className}
    />
  );
}
