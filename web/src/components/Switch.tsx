/*
  The on/off switch, shaped like the ones on an iPhone: a pill with a round
  knob that slides. Used for language and for music, large on the opening
  screen and small in the header.

  How it is drawn (flat, no shadow at all, theme 3):
  - The track is two stacked colour layers; flipping crossfades their opacity.
  - The knob is white with a thin Ink outline, nothing else.
    While pressed it stretches toward the middle, like iOS. The stretch is
    built from two round caps and a middle strip, so only transforms move:
    the right cap slides out and the strip scales to fill the gap. Each of the
    two layers (outline, fill) is one group, so overlaps never show.
*/
import { useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { m, useReducedMotion } from 'motion/react';
import { spring } from '../motion/springs';
import './Switch.css';

export type SwitchProps = {
  /** false = knob on the left, true = knob on the right. */
  checked: boolean;
  onChange: (next: boolean) => void;
  /** What a screen reader says, e.g. "Nhạc". */
  label: string;
  size?: 'md' | 'sm';
  /** Track colour with the knob on the left / on the right. Any CSS colour. */
  offColor?: string;
  onColor?: string;
  /** Small marks drawn outside the track, left and right (a flag, a speaker). */
  before?: ReactNode;
  after?: ReactNode;
  className?: string;
};

/** Pixels. Must match --w, --h, --k and --pad in Switch.css. */
const GEOMETRY = {
  md: { travel: 60 - 30 - 2 * 3, stretch: 6 },
  sm: { travel: 44 - 22 - 2 * 2, stretch: 5 },
} as const;

const OFF_DEFAULT = '#cfcbd3';
const ON_DEFAULT = 'var(--plum)';
const LAYERS = ['ring', 'fill'] as const;

export function Switch({ checked, onChange, label, size = 'md', offColor, onColor, before, after, className }: SwitchProps) {
  const lessMotion = useReducedMotion() ?? false;
  const [pressed, setPressed] = useState(false);
  const { travel, stretch } = GEOMETRY[size];

  // Pressed with the knob on the right: it grows leftward, toward the middle.
  const stretchNow = pressed ? stretch : 0;
  const knobX = (checked ? travel : 0) - (checked ? stretchNow : 0);
  const move = lessMotion ? { duration: 0 } : spring.snappy;
  const fade = lessMotion ? { duration: 0.12 } : spring.calm;

  const stop = (event: MouseEvent) => event.stopPropagation();
  const pick = (side: boolean) => (event: MouseEvent) => {
    event.stopPropagation();
    if (side !== checked) onChange(side);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === ' ' && !event.repeat) setPressed(true);
  };
  const onKeyUp = (event: KeyboardEvent) => {
    if (event.key === ' ') setPressed(false);
  };

  return (
    <span className={['switch', `switch--${size}`, className].filter(Boolean).join(' ')} data-checked={checked}>
      {before ? (
        <span className="switch__mark switch__mark--before" data-active={!checked} aria-hidden="true" onClick={pick(false)}>
          {before}
        </span>
      ) : null}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className="switch__track"
        data-pressed={pressed}
        onClick={(event) => {
          stop(event);
          onChange(!checked);
        }}
        onPointerDown={(event) => {
          if (event.button === 0) setPressed(true);
        }}
        onPointerUp={() => setPressed(false)}
        onPointerLeave={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        onBlur={() => setPressed(false)}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      >
        <span className="switch__fill" style={{ background: offColor ?? OFF_DEFAULT }} />
        <m.span
          className="switch__fill"
          style={{ background: onColor ?? ON_DEFAULT }}
          initial={false}
          animate={{ opacity: checked ? 1 : 0 }}
          transition={fade}
        />
        <m.span className="switch__knob" initial={false} animate={{ x: knobX }} transition={move}>
          {LAYERS.map((layer) => (
            <span key={layer} className={`switch__layer switch__layer--${layer}`}>
              <span className="switch__cap" />
              <m.span className="switch__mid" initial={false} animate={{ scaleX: stretchNow ? 1 : 0 }} transition={move} />
              <m.span className="switch__cap" initial={false} animate={{ x: stretchNow }} transition={move} />
            </span>
          ))}
        </m.span>
      </button>
      {after ? (
        <span className="switch__mark switch__mark--after" data-active={checked} aria-hidden="true" onClick={pick(true)}>
          {after}
        </span>
      ) : null}
    </span>
  );
}
