/*
  A labelled text box: the label above in the plain voice, a paper-cut input,
  an optional hint under it, and the error in Coral when there is one.
  The error and the hint are tied to the input for screen readers.
*/
import { useId, type InputHTMLAttributes, type Ref } from 'react';
import './Field.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className'> & {
  label: string;
  hint?: string;
  /** The message to show, or nothing when the field is fine. */
  error?: string | null;
  ref?: Ref<HTMLInputElement>;
};

export function Field({ label, hint, error, ref, ...input }: Props) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  // The error replaces the hint while it shows: one line under the box, never two.
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className={error ? 'field field--error' : 'field'}>
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <input
        {...input}
        ref={ref}
        id={id}
        className="field__input"
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {error ? (
        <p className="field__error" id={errorId}>
          {error}
        </p>
      ) : null}
      {hint && !error ? (
        <p className="field__hint" id={hintId}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}
