// Every word the bot puts on a chart or in a post, in Vietnamese and English.
// The jokes and insults are not here: they live in bot/copy/insults.txt for the team to write.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Status } from './kpi/compute.ts';
import type { Lang } from './settings.ts';
import { pad2, vnParts } from './time.ts';

const MINUS = '−';

export function fmtInt(n: number, lang: Lang): string {
  const s = Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'vi' ? '.' : ',');
  return n < 0 ? `${MINUS}${s}` : s;
}

export function fmtDecimal(n: number, lang: Lang): string {
  const s = (Math.round(n * 10) / 10).toFixed(1);
  return lang === 'vi' ? s.replace('.', ',') : s;
}

export function fmtVnd(n: number, lang: Lang, signed = false): string {
  const sign = n < 0 ? MINUS : signed && n > 0 ? '+' : '';
  return `${sign}${fmtInt(Math.abs(n), lang)}đ`;
}

/** 50000000 -> "50tr" / "50M" */
export function fmtMillions(n: number, lang: Lang): string {
  const m = Math.round(n / 100_000) / 10;
  const s = Number.isInteger(m) ? String(m) : fmtDecimal(m, lang);
  return lang === 'vi' ? `${s}tr` : `${s}M`;
}

export function fmtDayMonth(t: number): string {
  const p = vnParts(new Date(t));
  return `${p.day}/${p.month}`;
}

const WEEKDAYS = {
  vi: ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};

export function fmtStamp(d: Date, lang: Lang): string {
  const p = vnParts(d);
  return `${pad2(p.hour)}:${pad2(p.minute)} · ${WEEKDAYS[lang][p.weekday]} ${p.day}/${p.month}/${p.year}`;
}

interface Words {
  kicker: (showDate: string) => string;
  status: Record<Status, string>;
  vsTarget: (k: { vsTarget: number; targetNow: number; status: Status }) => string;
  legendSold: string;
  legendTarget: string;
  legendPace: string;
  fullHall: string;
  breakEven: (n: number) => string;
  breakEvenReached: (date: string) => string;
  breakEvenOutOfReach: string;
  today: string;
  soldDot: string;
  showDay: string;
  ticketsLeft: string;
  daysLeft: string;
  perDayNeeded: string;
  perDayUnit: string;
  perDaySub: (need: number, recent: string) => string;
  todayTitle: string;
  todayUnit: string;
  todayQuota: (q: number) => string;
  todaySoldHours: (sold: number, hours: number) => string;
  todayDone: string;
  postHeadline: (n: number) => string;
  profitTitle: string;
  profitTag: string;
  lossTag: string;
  stillToBreakEven: (n: number) => string;
  pastBreakEven: (date: string) => string;
  cannotBreakEven: string;
  updated: (stamp: string) => string;
  costNote: (m: string) => string;
  sample: string;
  preview: string;
  postLine: (k: PostNumbers) => string;
  salePing: (n: number, left: number) => string;
  saleRollup: (count: number, from: number, to: number, left: number) => string;
}

export interface PostNumbers {
  sold: number;
  capacity: number;
  left: number;
  daysLeft: number;
  perDayNeeded: number;
  vsTarget: number;
  status: Status;
  profit: string;
  profitPositive: boolean;
}

export const WORDS: Record<Lang, Words> = {
  vi: {
    kicker: (d) => `VÉ BÁN · YORUSHIKA TRIBUTE · SHOW ${d}`,
    status: {
      notOpen: 'CHƯA MỞ BÁN',
      ahead: 'VƯỢT MỤC TIÊU',
      onTrack: 'ĐÚNG TIẾN ĐỘ',
      behind: 'CHẬM TIẾN ĐỘ',
      badlyBehind: 'TỤT XA MỤC TIÊU',
      over: 'ĐÃ DIỄN',
    },
    vsTarget: ({ vsTarget, targetNow, status }) =>
      status === 'notOpen' || status === 'over'
        ? ''
        : vsTarget > 0
          ? `hơn mục tiêu ${vsTarget} vé`
          : vsTarget < 0
            ? `thiếu ${-vsTarget} vé so với mục tiêu`
            : `đúng mục tiêu hôm nay: ${targetNow} vé`,
    legendSold: 'đã bán',
    legendTarget: 'mục tiêu',
    legendPace: 'nhịp cần từ hôm nay',
    fullHall: 'kín rạp',
    breakEven: (n) => `hòa vốn · ${n} vé`,
    breakEvenReached: (d) => `hòa vốn ngày ${d}`,
    breakEvenOutOfReach: 'hòa vốn: quá sức chứa',
    today: 'hôm nay',
    soldDot: 'vé',
    showDay: 'SHOW',
    ticketsLeft: 'VÉ CÒN LẠI',
    daysLeft: 'NGÀY CÒN LẠI',
    perDayNeeded: 'CẦN BÁN MỖI NGÀY',
    perDayUnit: 'vé/ngày',
    perDaySub: (need, recent) => `cần ${need} vé/ngày · 7 ngày qua: ${recent}`,
    todayTitle: 'VÉ CÒN PHẢI BÁN HÔM NAY',
    todayUnit: 'vé',
    todayQuota: (q) => `chỉ tiêu hôm nay: ${q} vé`,
    todaySoldHours: (n, h) => `đã bán ${n} · hết ngày sau ${h} tiếng`,
    todayDone: 'đủ chỉ tiêu hôm nay',
    postHeadline: (n) => `**VÉ CÒN PHẢI BÁN HÔM NAY: ${n}**`,
    profitTitle: 'LÃI / LỖ TẠM TÍNH',
    profitTag: 'LÃI',
    lossTag: 'LỖ',
    stillToBreakEven: (n) => `còn ${n} vé nữa để hòa vốn`,
    pastBreakEven: (d) => `đã hòa vốn từ ngày ${d}`,
    cannotBreakEven: 'bán kín rạp vẫn chưa hòa vốn',
    updated: (s) => `Cập nhật ${s}`,
    costNote: (m) => `chi phí tạm tính ${m}`,
    sample: 'DỮ LIỆU MẪU · KHÔNG PHẢI SỐ THẬT',
    preview: 'DỮ LIỆU THỬ · CHƯA BÁN THẬT',
    postLine: (k) =>
      [
        `**Vé ${k.sold}/${k.capacity}**`,
        k.vsTarget < 0 ? `thiếu ${-k.vsTarget} vé so với mục tiêu` : k.vsTarget > 0 ? `hơn mục tiêu ${k.vsTarget} vé` : null,
        `còn ${k.left} vé`,
        `${k.daysLeft} ngày`,
        `cần ${k.perDayNeeded} vé/ngày`,
        `${k.profitPositive ? 'lãi' : 'lỗ'} ${k.profit}`,
      ]
        .filter(Boolean)
        .join(' · '),
    salePing: (n, left) => `vé #${n} — còn ${left}`,
    saleRollup: (count, from, to, left) => `đêm qua: ${count} vé (#${from}–#${to}) — còn ${left}`,
  },
  en: {
    kicker: (d) => `TICKETS · YORUSHIKA TRIBUTE · SHOW ${d}`,
    status: {
      notOpen: 'NOT ON SALE YET',
      ahead: 'AHEAD OF TARGET',
      onTrack: 'ON TRACK',
      behind: 'BEHIND',
      badlyBehind: 'FAR BEHIND',
      over: 'SHOW DONE',
    },
    vsTarget: ({ vsTarget, targetNow, status }) =>
      status === 'notOpen' || status === 'over'
        ? ''
        : vsTarget > 0
          ? `${vsTarget} tickets ahead of target`
          : vsTarget < 0
            ? `${-vsTarget} tickets short of target`
            : `exactly on today's target: ${targetNow}`,
    legendSold: 'sold',
    legendTarget: 'target',
    legendPace: 'pace needed from today',
    fullHall: 'full hall',
    breakEven: (n) => `break-even · ${n}`,
    breakEvenReached: (d) => `broke even on ${d}`,
    breakEvenOutOfReach: 'break-even: beyond capacity',
    today: 'today',
    soldDot: 'sold',
    showDay: 'SHOW',
    ticketsLeft: 'TICKETS LEFT',
    daysLeft: 'DAYS LEFT',
    perDayNeeded: 'NEEDED PER DAY',
    perDayUnit: 'a day',
    perDaySub: (need, recent) => `${need} a day needed · last 7 days: ${recent}`,
    todayTitle: 'TICKETS LEFT TO SELL TODAY',
    todayUnit: 'tickets',
    todayQuota: (q) => `today's quota: ${q}`,
    todaySoldHours: (n, h) => `${n} sold · ${h} hours until midnight`,
    todayDone: "today's quota is done",
    postHeadline: (n) => `**TICKETS LEFT TO SELL TODAY: ${n}**`,
    profitTitle: 'PROFIT / LOSS SO FAR',
    profitTag: 'PROFIT',
    lossTag: 'LOSS',
    stillToBreakEven: (n) => `${n} more tickets to break even`,
    pastBreakEven: (d) => `broke even on ${d}`,
    cannotBreakEven: 'a full hall still does not break even',
    updated: (s) => `Updated ${s}`,
    costNote: (m) => `cost assumed ${m}`,
    sample: 'SAMPLE DATA · NOT REAL NUMBERS',
    preview: 'TEST DATA · NOT REAL SALES',
    postLine: (k) =>
      [
        `**Tickets ${k.sold}/${k.capacity}**`,
        k.vsTarget < 0 ? `${-k.vsTarget} short of target` : k.vsTarget > 0 ? `${k.vsTarget} ahead of target` : null,
        `${k.left} left`,
        `${k.daysLeft} days`,
        `${k.perDayNeeded} a day needed`,
        `${k.profitPositive ? 'profit' : 'loss'} ${k.profit}`,
      ]
        .filter(Boolean)
        .join(' · '),
    salePing: (n, left) => `ticket #${n} — ${left} left`,
    saleRollup: (count, from, to, left) => `overnight: ${count} tickets (#${from}–#${to}) — ${left} left`,
  },
};

// ---- The team's lines: bot/copy/insults.txt ----------------------------------------------

export const INSULTS_PATH = fileURLToPath(new URL('../copy/insults.txt', import.meta.url));
export const COPY_NEEDED = '[copy needed]';

/** Sections in insults.txt, keyed by the name in its "=== name ===" heading. */
export function readInsults(path = INSULTS_PATH): Map<string, string[]> {
  const sections = new Map<string, string[]>();
  let current: string | null = null;
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const head = /^===\s*([a-z-]+)\s*===$/.exec(line);
    if (head) {
      current = head[1]!;
      sections.set(current, sections.get(current) ?? []);
      continue;
    }
    if (current) sections.get(current)!.push(line);
  }
  return sections;
}

export const STATUS_SECTION: Record<Status, string> = {
  notOpen: 'not-open',
  ahead: 'ahead',
  onTrack: 'on-track',
  behind: 'behind',
  badlyBehind: 'badly-behind',
  over: 'over',
};

/**
 * One line from a section, with {placeholders} filled in. `forPreview` keeps "[copy needed]"
 * so the gap is visible in the outbox; a real post skips those lines (and posts no line at all
 * if nothing real is written yet).
 */
export function pickLine(
  section: string,
  values: Record<string, string | number>,
  forPreview: boolean,
  rand: () => number = Math.random,
): string | null {
  const lines = readInsults().get(section) ?? [];
  const usable = forPreview ? lines : lines.filter((l) => l !== COPY_NEEDED);
  if (usable.length === 0) return forPreview ? COPY_NEEDED : null;
  const line = usable[Math.floor(rand() * usable.length)]!;
  return line.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));
}
