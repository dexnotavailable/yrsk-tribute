/*
  Small helpers for words that may still be gaps.
  A line wholly in [square brackets] is waiting for a person to write it.
*/
import { Fragment, type ReactNode } from 'react';
import { isPending } from '../i18n';

/** Shows a line, marked as a gap when it is still [pending]. */
export function Words({ text }: { text: string }) {
  return isPending(text) ? <span className="copy-needed">{text}</span> : <>{text}</>;
}

/**
 * Fills {named} slots in a raw line with pieces of page, so a gap such as
 * "[sức chứa]" can sit inside a sentence and still be marked.
 */
export function fillSlots(line: string, slots: Record<string, ReactNode>): ReactNode {
  const parts = line.split(/\{(\w+)\}/);
  return parts.map((part, i) =>
    i % 2 === 1 ? <Fragment key={i}>{part in slots ? slots[part] : `{${part}}`}</Fragment> : <Fragment key={i}>{part}</Fragment>,
  );
}

/** A slot value: plain text, or a marked gap. */
export function slot(text: string): ReactNode {
  return <Words text={text} />;
}
