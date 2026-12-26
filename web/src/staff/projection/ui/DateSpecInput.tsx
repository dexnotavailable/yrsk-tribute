/*
  One date field that takes a calendar day (YYYY-MM-DD) or a relative day
  (launch+N, show-N, show+N). It commits only a value the engine can read,
  shows the day it resolves to, and goes back to the last good value on blur.
*/
import { useState } from 'react';
import { resolveDay, shortDate } from '../model/calendar';
import type { DraftConfig } from '../model/types';
import { isDateSpec } from './cashInputs';

type Props = {
  value: string;
  cfg: DraftConfig;
  ariaLabel: string;
  vi: boolean;
  disabled?: boolean;
  onCommit: (next: string) => void;
};

export function DateSpecInput({ value, cfg, ariaLabel, vi, disabled, onCommit }: Props) {
  const [text, setText] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    // The saved value changed from outside (import, reset, another field): follow it.
    setSeen(value);
    setText(value);
  }
  const ok = isDateSpec(text);
  return (
    <span className="prj-datespec">
      <input
        type="text"
        className={`prj-text-in prj-datespec__in ${ok ? '' : 'prj-text-in--bad'}`}
        value={text}
        aria-label={ariaLabel}
        aria-invalid={!ok}
        spellCheck={false}
        autoComplete="off"
        maxLength={12}
        disabled={disabled}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          const clean = next.trim();
          if (isDateSpec(clean) && clean !== value) {
            setSeen(clean);
            onCommit(clean);
          }
        }}
        onBlur={() => {
          if (!isDateSpec(text)) setText(value);
          else if (text !== text.trim()) setText(text.trim());
        }}
      />
      <span className={`prj-datespec__out ${ok ? '' : 'prj-datespec__out--bad'}`}>
        {ok ? shortDate(resolveDay(text, cfg), cfg.launchDate) : vi ? 'sai dạng ngày' : 'not a date'}
      </span>
    </span>
  );
}
