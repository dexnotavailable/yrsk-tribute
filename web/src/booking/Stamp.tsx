/*
  The "paid" mark (theme 3): a straight Leaf-green rectangle drawn with two
  hairlines (a double frame) around the words, in Inter 600. Leaf is for this
  mark only.

  `show`: turns true once. The mark fades in and settles from 1.06 to its
  size on `spring.land`, and stays. Until then it holds its place, unseen.
  With less motion it is simply there. Without `show` it is always shown.
*/
import { useEffect, useRef } from 'react';
import { animate, m, useMotionValue, useReducedMotion } from 'motion/react';
import { spring } from '../motion/springs';
import './Stamp.css';

type Props = {
  label: string;
  /** Turns true once: the mark arrives. Until then it is not shown. */
  show?: boolean;
  className?: string;
};

export function Stamp({ label, show, className }: Props) {
  const lessMotion = useReducedMotion() ?? false;
  const hidden = show === false && !lessMotion;
  const scale = useMotionValue(hidden ? 1.06 : 1);
  const opacity = useMotionValue(hidden ? 0 : 1);

  const arrived = useRef(false);
  useEffect(() => {
    if (!show || arrived.current) return;
    arrived.current = true;
    if (lessMotion) {
      scale.jump(1);
      opacity.jump(1);
      return;
    }
    // Once started it runs to the end (no cleanup), so a remount in development cannot cut it short.
    animate(opacity, 1, spring.calm);
    animate(scale, 1, spring.land);
  }, [show, lessMotion, scale, opacity]);

  return (
    <m.span
      className={['stamp', className].filter(Boolean).join(' ')}
      style={{ scale, opacity }}
      role="img"
      aria-label={label}
    >
      <span className="stamp__word" aria-hidden="true">
        {label}
      </span>
    </m.span>
  );
}
