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
    case 'stats':
      return 'THỐNG KÊ';
    case 'buyer':
      return 'KHÁN GIẢ';
    default:
      return String(role).toUpperCase();
  }
}

export function staffRoleHelp(role: Role): { en: string; vi: string } {
  switch (role) {
    case 'admin':
      return {
        en: 'Full organizer access: HQ, emergency banner, links, survey, bank finance, orders, door check-in, and accounts/tickets.',
        vi: 'Toàn quyền Ban Tổ Chức: Tổng quan, banner khẩn cấp, link share, khảo sát, tài chính, đơn hàng, soát vé và quản lý tài khoản/vé.',
      };
    case 'marketing':
      return {
        en: 'Marketing access: HQ summary, share link tracker (02 Links), and Wave 2 survey analytics (03 Survey). Finance, orders, and accounts stay locked.',
        vi: 'Quyền Marketing: xem Tổng quan, quản lý link share (02 Link Share) và thống kê khảo sát (03 Khảo sát). Tài chính, đơn hàng và tài khoản được khóa.',
      };
    case 'door':
      return {
        en: 'Show-day volunteer access: QR ticket scanner and dead-phone attendee lookup at the venue gate only.',
        vi: 'Quyền Tình nguyện viên soát vé: chỉ mở máy quét QR và tra cứu khán giả tại cổng sự kiện.',
      };
    case 'stats':
      return {
        en: 'Read-only stats role used for lightweight reporting (cannot open the interactive /staff ops console).',
        vi: 'Quyền xem số liệu chỉ đọc cho báo cáo nhẹ (không truy cập được bảng vận hành /staff).',
      };
    case 'buyer':
    default:
      return {
        en: 'Standard fan / ticket buyer account. Has no access to /staff until an Admin promotes it in 06 Accounts.',
        vi: 'Tài khoản khán giả / người mua vé thông thường. Không vào được /staff trừ khi Admin cấp quyền tại mục 06 Tài khoản.',
      };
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
