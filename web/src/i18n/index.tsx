/*
  Two languages, Vietnamese first. `useT()` gives a function that looks a line
  up in the current language and fills in {named} gaps.
*/
import { useCallback, useEffect } from 'react';
import { usePrefs, type Lang } from '../state/prefs';
import { vi, type MessageKey } from './vi';
import { en } from './en';

const tables: Record<Lang, Record<MessageKey, string>> = { vi, en };

export type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

export function translate(lang: Lang, key: MessageKey, values?: Record<string, string | number>): string {
  const line = tables[lang][key] ?? vi[key];
  if (!values) return line;
  return line.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

export function useLang(): Lang {
  return usePrefs().lang;
}

export function useT(): Translate {
  const lang = useLang();
  return useCallback<Translate>((key, values) => translate(lang, key, values), [lang]);
}

/** Keeps <html lang> in step with the chosen language. Mount once. */
export function useDocumentLang(): void {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
}

/** "Chủ nhật, 11 tháng 4" / "Sunday 11 April". */
export function formatShowDate(lang: Lang, isoDate: string): string {
  const date = new Date(`${isoDate}T12:00:00+07:00`);
  if (lang === 'vi') {
    const weekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(date);
    const day = date.getUTCDate();
    const month = date.getUTCMonth() + 1;
    // Sentence case: "Chủ nhật", not "Chủ Nhật".
    const tidy = weekday.charAt(0).toUpperCase() + weekday.slice(1).toLowerCase();
    return `${tidy}, ${day} tháng ${month}`;
  }
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(date);
}

/** Text that is wrapped in [square brackets] is still waiting for a person to supply it. */
export function isPending(text: string): boolean {
  return /^\[.*\]$/.test(text.trim());
}

export type { MessageKey };
