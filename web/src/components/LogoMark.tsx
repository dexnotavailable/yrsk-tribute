/*
  The band's official 2027 Kodomare mark, used in headers and top bars.
  Switches between the dark-ground website variant ('paper') and the
  original light-ground variant ('ink').
*/
import './LogoMark.css';

type Props = {
  tone?: 'paper' | 'ink';
  /** What a screen reader says. Omit when the mark sits inside a labelled link. */
  label?: string;
  className?: string;
};

export function LogoMark({ tone = 'ink', label, className }: Props) {
  const onDark = tone === 'paper';
  const src = onDark ? '/brand/kodomare-logo-website.webp' : '/brand/kodomare-logo-light.webp';
  const width = 1200;
  const height = onDark ? 479 : 468;

  return (
    <img
      src={src}
      alt={label ?? ''}
      aria-hidden={label ? undefined : true}
      width={width}
      height={height}
      decoding="async"
      draggable={false}
      className={['logo-mark', `logo-mark--${tone}`, className].filter(Boolean).join(' ')}
    />
  );
}
