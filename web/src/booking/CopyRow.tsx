/*
  One row of the receipt that a person may have to type into their banking
  app: the label on top, the value under it, and a small text button on the
  panel's right edge that copies it ("Chép", then "Đã chép").

  - A value of null shows a dash and no button.
  - After a successful copy the button says "copied" for 1.5 s, and a polite
    live region says so too.
  - If the browser refuses, the button never claims success: the value is
    selected instead, so it can be copied by hand.
  - Values start on the panel's left edge and buttons end on its right edge,
    the same edges as the receipt's table above.
*/
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useT } from '../i18n';
import './CopyRow.css';

type Props = {
  label: string;
  /** What is shown. */
  value: ReactNode;
  /** What goes onto the clipboard. null: nothing to copy (shows a dash). */
  copy: string | null;
  /** No copy button (the bank name). */
  plain?: boolean;
  /** The transfer note: the one emphasised row. */
  important?: boolean;
};

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function selectText(el: HTMLElement | null): void {
  if (!el) return;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function CopyRow({ label, value, copy, plain = false, important = false }: Props) {
  const t = useT();
  const valueRef = useRef<HTMLSpanElement>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  const empty = copy === null && !plain;
  const canCopy = !plain && copy !== null;

  const onCopy = async () => {
    if (copy === null) return;
    const ok = await writeClipboard(copy);
    if (!ok) {
      setCopied(false);
      selectText(valueRef.current);
      return;
    }
    setCopied(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className={['copyrow', important ? 'copyrow--important' : ''].filter(Boolean).join(' ')}>
      <span className="copyrow__label">{label}</span>
      <span ref={valueRef} className="copyrow__value">
        {empty ? '–' : value}
      </span>
      <span className="copyrow__action">
        {canCopy ? (
          <button
            type="button"
            className="copyrow__btn"
            aria-label={t('pay.copy.what', { what: label })}
            data-copied={copied || undefined}
            onClick={() => void onCopy()}
          >
            <span className="copyrow__btn-text" data-shown={!copied}>
              {t('pay.copy')}
            </span>
            <span className="copyrow__btn-text" data-shown={copied} aria-hidden="true">
              {t('pay.copied')}
            </span>
          </button>
        ) : null}
      </span>
      <span className="sr-only" aria-live="polite">
        {copied ? `${label}: ${t('pay.copied')}` : ''}
      </span>
    </div>
  );
}
