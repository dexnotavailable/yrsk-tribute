/*
  The on/off switch, shaped like the ones on an iPhone: a pill with a round
  knob that slides. Used for language and for music, large on the opening
  screen and small in the header.

  FOUNDATION STUB: the props are the contract other parts build against.
  The Opening builder owns this file and replaces the insides.
*/
import type { ReactNode } from 'react';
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

export function Switch({ checked, onChange, label, size = 'md', offColor, onColor, before, after, className }: SwitchProps) {
  return (
    <span className={['switch', `switch--${size}`, className].filter(Boolean).join(' ')} data-checked={checked}>
      {before ? <span className="switch__mark" data-active={!checked} aria-hidden="true">{before}</span> : null}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className="switch__track"
        style={{ background: checked ? onColor : offColor }}
        onClick={(event) => {
          event.stopPropagation();
          onChange(!checked);
        }}
      >
        <span className="switch__knob" />
      </button>
      {after ? <span className="switch__mark" data-active={checked} aria-hidden="true">{after}</span> : null}
    </span>
  );
}
