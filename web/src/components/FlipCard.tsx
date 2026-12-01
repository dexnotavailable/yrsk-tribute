/*
  A square card with two sides. Face down it shows `down`; face up it turns
  over its vertical axis, calmly and in place, and shows `up`.

  THEME 3 (Dex, 1 Dec 2026): flat and straight. No lift, no shadow, no hover
  wobble, no resting angle. `tilt` is still accepted and does nothing.
  Turning back in the middle of a turn reverses from where it is.
  Visitors who asked for less motion see the side change with no turn.
*/
import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { animate, m, useMotionValue, useReducedMotion } from 'motion/react';
import { spring } from '../motion/springs';
import './FlipCard.css';

type Props = {
  faceUp: boolean;
  /** The side shown face down (the card back). */
  down: ReactNode;
  /** The side shown face up. */
  up: ReactNode;
  /** No-op since theme 3. */
  tilt?: number;
  className?: string;
  style?: CSSProperties;
};

export function FlipCard({ faceUp, down, up, className, style }: Props) {
  const lessMotion = useReducedMotion() ?? false;
  const turn = useMotionValue(faceUp ? 180 : 0);

  useEffect(() => {
    const target = faceUp ? 180 : 0;
    if (lessMotion) {
      turn.jump(target);
      return;
    }
    const controls = animate(turn, target, spring.slide);
    return () => controls.stop();
  }, [faceUp, lessMotion, turn]);

  return (
    <div className={['flip', className].filter(Boolean).join(' ')} style={style}>
      <m.div className="flip__card" style={{ rotateY: turn }}>
        <div className="flip__side flip__side--down" aria-hidden={faceUp} inert={faceUp}>
          {down}
        </div>
        <div className="flip__side flip__side--up" aria-hidden={!faceUp} inert={!faceUp}>
          {up}
        </div>
      </m.div>
    </div>
  );
}
