/*
  Small helpers every booking step uses, so money and seats read the same
  everywhere.
*/
import type { LocalText } from '../api';
import type { Lang } from '../state/prefs';

const vnd = new Intl.NumberFormat('vi-VN');

/** 550000 becomes "550.000đ". Prices are in đồng in both languages. */
export function formatVnd(amount: number): string {
  return `${vnd.format(amount)}đ`;
}

/** Text from the server comes in both languages. */
export function pick(text: LocalText, lang: Lang): string {
  return text[lang] || text.vi;
}

/** "14:59": minutes and seconds left, never below zero. */
export function formatCountdown(msLeft: number): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
