/*
  Bilingual EN / VI state and pixel-styled switcher exclusively for `/staff`.
  Stored separately from public site preferences (`yrsk.staff.lang.v1`) so
  staff members can toggle console language freely without changing the public
  teaser language they are previewing.
*/
import { useCallback, useSyncExternalStore } from 'react';
import type { Role } from '../api';
import { FlagUK } from '../components/icons/FlagUK';
import { FlagVN } from '../components/icons/FlagVN';

export type StaffLang = 'en' | 'vi';

const STORAGE_KEY = 'yrsk.staff.lang.v1';

function readStoredLang(): StaffLang {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === 'vi' ? 'vi' : 'en';
  } catch {
    return 'en';
  }
}

let currentLang: StaffLang = typeof window !== 'undefined' ? readStoredLang() : 'en';
const listeners = new Set<() => void>();

export function getStaffLang(): StaffLang {
  return currentLang;
}

export function setStaffLang(next: StaffLang): void {
  if (next === currentLang) return;
  currentLang = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Private browsing can refuse storage; keep choice in memory for this session.
  }
  listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return;
    currentLang = readStoredLang();
    listeners.forEach((fn) => fn());
  });
}

export function useStaffLang(): StaffLang {
  return useSyncExternalStore(subscribe, getStaffLang, getStaffLang);
}

/** Ergonomic inline EN/VI picker for staff console components. */
export function useStaffCopy(): (en: string, vi: string) => string {
  const lang = useStaffLang();
  return useCallback((en: string, vi: string) => (lang === 'vi' ? vi : en), [lang]);
}

export function staffLocale(lang: StaffLang): string {
  return lang === 'vi' ? 'vi-VN' : 'en-GB';
}

export function staffRoleLabel(role: Role, lang: StaffLang): string {
  if (lang === 'en') return role.toUpperCase();
  switch (role) {
    case 'admin':
      return 'ADMIN';
    case 'marketing':
      return 'MARKETING';
    case 'door':
      return 'SOÁT VÉ';
    case 'buyer':
      return 'KHÁN GIẢ';
    default:
      return String(role).toUpperCase();
  }
}

export function StaffLangSwitch() {
  const lang = useStaffLang();
  return (
    <div
      className="px-lang-switcher"
      role="group"
      aria-label={lang === 'vi' ? 'Chuyển ngôn ngữ giao diện Staff' : 'Switch staff console language'}
    >
      <button
        type="button"
        className={`px-lang-switcher__btn ${lang === 'vi' ? 'px-lang-switcher__btn--active' : ''}`}
        aria-pressed={lang === 'vi'}
        onClick={() => setStaffLang('vi')}
        title="Tiếng Việt"
      >
        <span className="px-lang-switcher__flag" aria-hidden="true">
          <FlagVN />
        </span>
        <span>VN</span>
      </button>
      <button
        type="button"
        className={`px-lang-switcher__btn ${lang === 'en' ? 'px-lang-switcher__btn--active' : ''}`}
        aria-pressed={lang === 'en'}
        onClick={() => setStaffLang('en')}
        title="English"
      >
        <span className="px-lang-switcher__flag" aria-hidden="true">
          <FlagUK />
        </span>
        <span>EN</span>
      </button>
    </div>
  );
}
