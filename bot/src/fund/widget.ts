// Clean, editorial dark-slate SVG renderer for SePay fund ("sao kê") updates in #finance.
// Rendered at 2x scale by resvg using only shipped fonts (Bricolage Grotesque + Be Vietnam Pro).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fmtInt, fmtStamp, fmtVnd } from '../copy.ts';
import { esc, measure, type FontSpec } from '../kpi/render.ts';
import type { Lang } from '../settings.ts';
import type { DataKind } from '../sources/types.ts';
import { pad2, vnParts } from '../time.ts';
import type { FundCategory, FundSnapshot } from './types.ts';

export const FUND_W = 1040;
const PAD = 44;
const X0 = PAD;
const X1 = FUND_W - PAD;
const CW = X1 - X0; // 952

const C = {
  bg: '#0D1117',
  surface: '#131922',
  surfaceSubtle: '#171F2B',
  track: '#1F2937',
  ink: '#F5F3EE',
  inkSoft: '#E2E5EB',
  muted: '#9AA5B4',
  dim: '#6B7789',
  in: '#34D399',
  out: '#F87171',
  info: '#60A5FA',
  amberBg: '#262014',
  amberStroke: '#C99B3B',
  amberText: '#E9C46A',
};

const CAT_STYLE: Record<FundCategory, { fg: string; bg: string; stroke: string }> = {
  fund: { fg: '#93C5FD', bg: '#162436', stroke: '#2B4A70' },
  ticket: { fg: '#6EE7B7', bg: '#122A24', stroke: '#23594A' },
  expense: { fg: '#FCA5A5', bg: '#2E1A1E', stroke: '#633039' },
  other: { fg: '#CBD5E1', bg: '#1E2530', stroke: '#374252' },
};

const DISPLAY = 'Bricolage Grotesque';
const TEXT = 'Be Vietnam Pro';

const LOGO = `data:image/png;base64,${readFileSync(
  fileURLToPath(new URL('../../assets/kodomare-logo-wide-dark.png', import.meta.url)),
).toString('base64')}`;
const LOGO_RATIO = 520 / 166;

const F = {
  kicker: { family: TEXT, weight: 600, size: 13.5, letterSpacing: 2.1 },
  account: { family: TEXT, weight: 600, size: 20 },
  label: { family: TEXT, weight: 600, size: 12.5, letterSpacing: 1.7 },
  heroNum: { family: DISPLAY, weight: 700, size: 58 },
  heroUnit: { family: TEXT, weight: 600, size: 28 },
  delta: { family: TEXT, weight: 700, size: 21 },
  deltaMeta: { family: TEXT, weight: 500, size: 14 },
  latestNote: { family: TEXT, weight: 500, size: 16.5 },
  metricVal: { family: TEXT, weight: 700, size: 23 },
  metricSub: { family: TEXT, weight: 500, size: 14 },
  progLabel: { family: TEXT, weight: 500, size: 14.5 },
  progBold: { family: TEXT, weight: 700, size: 14.5 },
  sectionRight: { family: TEXT, weight: 500, size: 13.5 },
  rowTime: { family: TEXT, weight: 500, size: 14 },
  catChip: { family: TEXT, weight: 600, size: 12.5 },
  rowNote: { family: TEXT, weight: 500, size: 15.5 },
  rowAmt: { family: TEXT, weight: 700, size: 16 },
  empty: { family: TEXT, weight: 500, size: 15 },
  footer: { family: TEXT, weight: 500, size: 13.5 },
  badge: { family: TEXT, weight: 700, size: 12, letterSpacing: 1.2 },
} satisfies Record<string, FontSpec>;

interface FundWords {
  kickerUpdate: string;
  kickerSummary: string;
  balance: string;
  totalIn: string;
  totalOut: string;
  txTotal: string;
  txUnit: (n: number) => string;
  latestInAt: (t: string) => string;
  latestOutAt: (t: string) => string;
  target: (v: string) => string;
  targetReached: string;
  targetRemaining: (pct: number, rem: string) => string;
  targetPill: (pct: number) => string;
  targetPillReached: string;
  recentTitle: string;
  recentCount: (shown: number, total: number) => string;
  emptyRecent: string;
  synced: (stamp: string) => string;
  notSynced: string;
  defaultTitle: string;
  sample: string;
  preview: string;
  cats: Record<FundCategory, string>;
}

const COPY: Record<Lang, FundWords> = {
  vi: {
    kickerUpdate: 'BIẾN ĐỘNG QUỸ · SEPAY',
    kickerSummary: 'SAO KÊ QUỸ · SEPAY',
    balance: 'SỐ DƯ HIỆN TẠI',
    totalIn: 'TỔNG THU',
    totalOut: 'TỔNG CHI',
    txTotal: 'GIAO DỊCH',
    txUnit: (n) => `${n} giao dịch`,
    latestInAt: (t) => `Nhận lúc ${t}`,
    latestOutAt: (t) => `Chi lúc ${t}`,
    target: (v) => `Mục tiêu quỹ · ${v}`,
    targetReached: '100% · Đã đạt mục tiêu',
    targetRemaining: (pct, rem) => `${pct}% · còn thiếu ${rem}`,
    targetPill: (pct) => `${pct}% mục tiêu`,
    targetPillReached: 'Đạt mục tiêu',
    recentTitle: 'GIAO DỊCH GẦN ĐÂY',
    recentCount: (shown, total) => (total > shown ? `${shown} gần nhất / ${total} giao dịch` : `${total} giao dịch`),
    emptyRecent: 'Chưa có giao dịch nào được ghi nhận.',
    synced: (s) => `Đồng bộ SePay · ${s}`,
    notSynced: 'Chưa đồng bộ SePay',
    defaultTitle: 'Quỹ sự kiện',
    sample: 'DỮ LIỆU MẪU',
    preview: 'DỮ LIỆU THỬ',
    cats: { fund: 'Quỹ', ticket: 'Vé', expense: 'Chi', other: 'Khác' },
  },
  en: {
    kickerUpdate: 'FUND UPDATE · SEPAY',
    kickerSummary: 'FUND STATEMENT · SEPAY',
    balance: 'CURRENT BALANCE',
    totalIn: 'TOTAL IN',
    totalOut: 'TOTAL OUT',
    txTotal: 'TRANSACTIONS',
    txUnit: (n) => `${n} ${n === 1 ? 'entry' : 'entries'}`,
    latestInAt: (t) => `Received ${t}`,
    latestOutAt: (t) => `Spent ${t}`,
    target: (v) => `Fund target · ${v}`,
    targetReached: '100% · Target reached',
    targetRemaining: (pct, rem) => `${pct}% · ${rem} to go`,
    targetPill: (pct) => `${pct}% of target`,
    targetPillReached: 'Target reached',
    recentTitle: 'RECENT TRANSACTIONS',
    recentCount: (shown, total) => (total > shown ? `Latest ${shown} of ${total}` : `${total} total`),
    emptyRecent: 'No transactions recorded yet.',
    synced: (s) => `Synced via SePay · ${s}`,
    notSynced: 'Not synced yet',
    defaultTitle: 'Event Funds',
    sample: 'SAMPLE DATA',
    preview: 'PREVIEW DATA',
    cats: { fund: 'Fund', ticket: 'Ticket', expense: 'Expense', other: 'Other' },
  },
};

const BANK_SEGMENT = /(?:vpbank|vietcombank|techcombank|mbbank|acb|bidv|vietinbank|tpbank|sacombank|agribank|\.{3}\d{3,}|…\d{3,})/i;

/** Keeps the header a clean general event-fund title, stripping any bank name or account digits. */
export function displayAccountTitle(accountLabel: string | null | undefined, lang: Lang): string {
  const parts = (accountLabel ?? '')
    .split(/\s*[·|]\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !BANK_SEGMENT.test(p));
  const clean = parts.join(' · ');
  if (!clean) return COPY[lang].defaultTitle;
  if (lang === 'en' && clean.toLowerCase() === 'quỹ sự kiện') return COPY.en.defaultTitle;
  return clean;
}

const r = (n: number) => Math.round(n * 10) / 10;

export function cleanNote(note: string): string {
  const s = note.replace(/\s+/g, ' ').trim();
  return s || '—';
}

/** Pixel-exact truncation measured with resvg's real font shaping. */
export function fitText(text: string, font: FontSpec, maxWidth: number): string {
  const s = cleanNote(text);
  if (maxWidth <= 0) return '';
  if (measure(s, font) <= maxWidth) return s;
  const ell = '…';
  const chars = [...s];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${chars.slice(0, mid).join('').trimEnd()}${ell}`;
    if (measure(candidate, font) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo <= 0 ? ell : `${chars.slice(0, lo).join('').trimEnd()}${ell}`;
}

export function fmtShortVnTime(iso: string | null | undefined): string {
  if (!iso || !iso.trim()) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const p = vnParts(d);
  return `${pad2(p.hour)}:${pad2(p.minute)} · ${p.day}/${p.month}`;
}

function txt(x: number, y: number, s: string, f: FontSpec, attrs = ''): string {
  return (
    `<text x="${r(x)}" y="${r(y)}" font-family="${f.family}" font-weight="${f.weight}" font-size="${f.size}"` +
    (f.letterSpacing ? ` letter-spacing="${f.letterSpacing}"` : '') +
    ` ${attrs}>${esc(s)}</text>`
  );
}

function signedAmount(direction: 'in' | 'out', amountVnd: number, lang: Lang): string {
  const v = Math.abs(Math.round(amountVnd));
  return fmtVnd(direction === 'out' ? -v : v, lang, true);
}

function drawCatPill(x: number, y: number, w: number, h: number, cat: FundCategory, label: string): string {
  const st = CAT_STYLE[cat];
  return (
    `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="6" fill="${st.bg}" stroke="${st.stroke}" stroke-width="1"/>` +
    txt(x + w / 2, y + h / 2 + 4.5, label, F.catChip, `text-anchor="middle" fill="${st.fg}"`)
  );
}

function drawArrowIcon(x: number, y: number, direction: 'in' | 'out', color: string): string {
  // Clean 14x14 diagonal arrow (in = down-left/up-right inflow, out = down-right outflow)
  if (direction === 'in') {
    return (
      `<path d="M ${r(x + 2)} ${r(y + 11)} L ${r(x + 11)} ${r(y + 2)} M ${r(x + 4.5)} ${r(y + 2)} L ${r(x + 11)} ${r(y + 2)} L ${r(x + 11)} ${r(y + 8.5)}" ` +
      `fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
    );
  }
  return (
    `<path d="M ${r(x + 2)} ${r(y + 2)} L ${r(x + 11)} ${r(y + 11)} M ${r(x + 11)} ${r(y + 4.5)} L ${r(x + 11)} ${r(y + 11)} L ${r(x + 4.5)} ${r(y + 11)}" ` +
    `fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`
  );
}

export function buildFundWidgetSvg(snap: FundSnapshot, lang: Lang, kind: DataKind = 'real'): string {
  const w = COPY[lang];
  const latest = snap.latestTx;
  const accent = latest ? (latest.direction === 'in' ? C.in : C.out) : C.info;
  const rows = snap.recent.slice(0, 6);

  // Vertical layout computed from content so there is never dead space or clipping.
  const heroY = 108;
  const heroH = latest ? 186 : 124;
  const summaryY = heroY + heroH + 16;
  const hasTarget = snap.targetVnd !== null && snap.targetVnd > 0;
  const summaryH = hasTarget ? 166 : 96;
  const ledgerTitleY = summaryY + summaryH + 34;
  const tableY = ledgerTitleY + 14;
  const rowH = 54;
  const tableH = rows.length > 0 ? rows.length * rowH + 12 : 76;
  const footerY = tableY + tableH + 36;
  const H = footerY + 26;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${FUND_W}" height="${H}" viewBox="0 0 ${FUND_W} ${H}">`,
    `<defs>`,
    `<radialGradient id="sheen" cx="0.18" cy="0.06" r="0.65">` +
      `<stop offset="0" stop-color="${accent}" stop-opacity="0.09"/>` +
      `<stop offset="1" stop-color="${accent}" stop-opacity="0"/>` +
      `</radialGradient>`,
    `</defs>`,
    `<rect width="${FUND_W}" height="${H}" fill="${C.bg}"/>`,
    `<rect width="${FUND_W}" height="${Math.min(H, 460)}" fill="url(#sheen)"/>`,
    `<rect width="${FUND_W}" height="4" fill="${accent}"/>`,
  );

  // ---- Header ----
  out.push(
    `<circle cx="${X0 + 5}" cy="46" r="4.5" fill="${accent}"/>`,
    txt(X0 + 18, 51, latest ? w.kickerUpdate : w.kickerSummary, F.kicker, `fill="${C.muted}"`),
  );
  const logoH = 34;
  const logoW = logoH * LOGO_RATIO;
  const headerTitle = displayAccountTitle(snap.accountLabel, lang);
  out.push(
    txt(X0, 82, fitText(headerTitle, F.account, CW - logoW - 28), F.account, `fill="${C.ink}"`),
    `<image href="${LOGO}" x="${r(X1 - logoW)}" y="44" width="${r(logoW)}" height="${logoH}" opacity="0.88"/>`,
  );

  // ---- Hero Balance Card ----
  const ix0 = X0 + 28;
  const ix1 = X1 - 28;
  out.push(
    `<rect x="${X0}" y="${heroY}" width="${CW}" height="${heroH}" rx="16" fill="${C.surface}" stroke="${C.ink}" stroke-opacity="0.09" stroke-width="1"/>`,
    txt(ix0, heroY + 34, w.balance, F.label, `fill="${C.muted}"`),
  );

  const balText = fmtInt(snap.balanceVnd, lang);
  const balW = measure(balText, F.heroNum);
  out.push(
    txt(ix0 - 2, heroY + 96, balText, F.heroNum, `fill="${C.ink}"`),
    txt(ix0 + balW + 8, heroY + 96, 'đ', F.heroUnit, `fill="${C.muted}"`),
  );

  if (latest) {
    const deltaColor = latest.direction === 'in' ? C.in : C.out;
    const deltaStr = signedAmount(latest.direction, latest.amountVnd, lang);
    const deltaW = measure(deltaStr, F.delta);
    const pillW = deltaW + 52;
    const pillH = 44;
    const pillX = ix1 - pillW;
    const pillY = heroY + 46;
    out.push(
      `<rect x="${r(pillX)}" y="${r(pillY)}" width="${r(pillW)}" height="${pillH}" rx="22" fill="${deltaColor}" fill-opacity="0.12" stroke="${deltaColor}" stroke-opacity="0.34" stroke-width="1.2"/>`,
      drawArrowIcon(pillX + 16, pillY + 15.5, latest.direction, deltaColor),
      txt(pillX + 36, pillY + 29.5, deltaStr, F.delta, `fill="${deltaColor}"`),
    );
    const metaTime = fmtShortVnTime(latest.bankTime);
    const metaLabel = latest.direction === 'in' ? w.latestInAt(metaTime) : w.latestOutAt(metaTime);
    out.push(txt(ix1, pillY + pillH + 20, metaLabel, F.deltaMeta, `text-anchor="end" fill="${C.muted}"`));

    // Latest transaction callout strip
    const divY = heroY + 124;
    const catLabel = w.cats[latest.category];
    const catW = Math.max(58, measure(catLabel, F.catChip) + 22);
    out.push(
      `<line x1="${ix0}" y1="${divY}" x2="${ix1}" y2="${divY}" stroke="${C.ink}" stroke-opacity="0.08" stroke-width="1"/>`,
      drawCatPill(ix0, divY + 19, catW, 26, latest.category, catLabel),
      txt(
        ix0 + catW + 14,
        divY + 38,
        fitText(latest.note, F.latestNote, ix1 - (ix0 + catW + 14)),
        F.latestNote,
        `fill="${C.inkSoft}"`,
      ),
    );
  } else {
    const reached = hasTarget && snap.targetVnd !== null && snap.balanceVnd >= snap.targetVnd;
    const pct = hasTarget && snap.targetVnd ? Math.max(0, Math.round((snap.balanceVnd / snap.targetVnd) * 100)) : null;
    const pillLabel =
      pct !== null ? (reached ? w.targetPillReached : w.targetPill(pct)) : w.txUnit(snap.txCount);
    const pillTone = pct !== null ? (reached ? C.in : C.info) : C.inkSoft;
    const pillW = measure(pillLabel, F.deltaMeta) + 34;
    const pillH = 38;
    const pillX = ix1 - pillW;
    const pillY = heroY + 55;
    out.push(
      `<rect x="${r(pillX)}" y="${r(pillY)}" width="${r(pillW)}" height="${pillH}" rx="19" fill="${pct !== null ? pillTone : C.surfaceSubtle}" fill-opacity="${pct !== null ? '0.12' : '1'}" stroke="${pillTone}" stroke-opacity="${pct !== null ? '0.34' : '0.16'}" stroke-width="1.1"/>`,
      txt(pillX + pillW / 2, pillY + 24, pillLabel, F.deltaMeta, `text-anchor="middle" fill="${pillTone}"`),
    );
  }

  // ---- Summary Strip (In / Out / Count + Optional Target Progress) ----
  out.push(
    `<rect x="${X0}" y="${summaryY}" width="${CW}" height="${summaryH}" rx="14" fill="${C.surface}" stroke="${C.ink}" stroke-opacity="0.08" stroke-width="1"/>`,
  );
  const colW = CW / 3;
  const cols = [
    {
      dot: C.in,
      label: w.totalIn,
      val: fmtVnd(Math.abs(snap.totalInVnd), lang, snap.totalInVnd > 0),
      valColor: snap.totalInVnd > 0 ? C.in : C.inkSoft,
    },
    {
      dot: C.out,
      label: w.totalOut,
      val: snap.totalOutVnd > 0 ? fmtVnd(-Math.abs(snap.totalOutVnd), lang, true) : fmtVnd(0, lang, false),
      valColor: snap.totalOutVnd > 0 ? C.out : C.muted,
    },
    {
      dot: C.info,
      label: w.txTotal,
      val: w.txUnit(snap.txCount),
      valColor: C.ink,
    },
  ];
  cols.forEach((col, i) => {
    const cx = X0 + i * colW;
    if (i > 0) {
      out.push(
        `<line x1="${r(cx)}" y1="${summaryY + 20}" x2="${r(cx)}" y2="${summaryY + 76}" stroke="${C.ink}" stroke-opacity="0.08" stroke-width="1"/>`,
      );
    }
    const tx = cx + 26;
    out.push(
      `<circle cx="${r(tx + 4)}" cy="${summaryY + 29}" r="3.5" fill="${col.dot}"/>`,
      txt(tx + 15, summaryY + 33.5, col.label, F.label, `fill="${C.muted}"`),
      txt(tx, summaryY + 70, col.val, F.metricVal, `fill="${col.valColor}"`),
    );
  });

  if (hasTarget && snap.targetVnd) {
    const divY = summaryY + 94;
    const ratio = Math.max(0, Math.min(1, snap.balanceVnd / snap.targetVnd));
    const pct = Math.max(0, Math.round((snap.balanceVnd / snap.targetVnd) * 100));
    const reached = snap.balanceVnd >= snap.targetVnd;
    const rem = Math.max(0, snap.targetVnd - snap.balanceVnd);
    const barColor = reached ? C.in : C.info;
    const barX = ix0;
    const barW = ix1 - ix0;
    const barY = summaryY + 136;
    const fillW = ratio <= 0 ? 0 : Math.max(8, barW * ratio);

    out.push(
      `<line x1="${ix0}" y1="${divY}" x2="${ix1}" y2="${divY}" stroke="${C.ink}" stroke-opacity="0.08" stroke-width="1"/>`,
      txt(ix0, summaryY + 122, w.target(fmtVnd(snap.targetVnd, lang)), F.progLabel, `fill="${C.muted}"`),
      txt(
        ix1,
        summaryY + 122,
        reached ? w.targetReached : w.targetRemaining(pct, fmtVnd(rem, lang)),
        reached ? F.progBold : F.progLabel,
        `text-anchor="end" fill="${reached ? C.in : C.inkSoft}"`,
      ),
      `<rect x="${barX}" y="${barY}" width="${barW}" height="8" rx="4" fill="${C.track}"/>`,
      fillW > 0 ? `<rect x="${barX}" y="${barY}" width="${r(fillW)}" height="8" rx="4" fill="${barColor}"/>` : '',
    );
  }

  // ---- Recent Ledger Table ----
  out.push(
    txt(X0 + 4, ledgerTitleY, w.recentTitle, F.label, `fill="${C.muted}"`),
    txt(X1 - 4, ledgerTitleY, w.recentCount(rows.length, snap.txCount), F.sectionRight, `text-anchor="end" fill="${C.dim}"`),
    `<rect x="${X0}" y="${tableY}" width="${CW}" height="${tableH}" rx="14" fill="${C.surface}" stroke="${C.ink}" stroke-opacity="0.08" stroke-width="1"/>`,
  );

  if (rows.length === 0) {
    out.push(txt(FUND_W / 2, tableY + 44, w.emptyRecent, F.empty, `text-anchor="middle" fill="${C.muted}"`));
  } else {
    const catPillW = lang === 'vi' ? 58 : 74;
    const timeX = X0 + 24;
    const catX = X0 + 144;
    const noteX = catX + catPillW + 16;
    const amtX = X1 - 24;

    rows.forEach((tx, i) => {
      const ry = tableY + 6 + i * rowH;
      const isLatest = latest !== null && tx.id === latest.id;
      const txColor = tx.direction === 'in' ? C.in : C.out;

      if (i > 0) {
        out.push(
          `<line x1="${X0 + 20}" y1="${ry}" x2="${X1 - 20}" y2="${ry}" stroke="${C.ink}" stroke-opacity="0.06" stroke-width="1"/>`,
        );
      }
      if (isLatest) {
        out.push(
          `<rect x="${X0 + 1}" y="${ry + 1}" width="${CW - 2}" height="${rowH - 2}" rx="8" fill="${txColor}" fill-opacity="0.06"/>`,
          `<rect x="${X0 + 1}" y="${ry + 10}" width="3.5" height="${rowH - 20}" rx="1.75" fill="${txColor}" fill-opacity="0.9"/>`,
        );
      }

      const amtStr = signedAmount(tx.direction, tx.amountVnd, lang);
      const amtW = measure(amtStr, F.rowAmt);
      const noteMaxW = amtX - amtW - 24 - noteX;
      const baseY = ry + 32.5;

      out.push(
        txt(timeX, baseY, fmtShortVnTime(tx.bankTime), F.rowTime, `fill="${isLatest ? C.inkSoft : C.muted}"`),
        drawCatPill(catX, ry + 15, catPillW, 24, tx.category, w.cats[tx.category]),
        txt(noteX, baseY, fitText(tx.note, F.rowNote, noteMaxW), F.rowNote, `fill="${isLatest ? C.ink : C.inkSoft}"`),
        txt(amtX, baseY, amtStr, F.rowAmt, `text-anchor="end" fill="${txColor}"`),
      );
    });
  }

  // ---- Footer ----
  let footerLeft: string;
  if (!snap.lastSyncedAt || !snap.lastSyncedAt.trim()) {
    footerLeft = w.notSynced;
  } else {
    const syncedDate = new Date(snap.lastSyncedAt);
    footerLeft = w.synced(Number.isNaN(syncedDate.getTime()) ? snap.lastSyncedAt : fmtStamp(syncedDate, lang));
  }
  out.push(txt(X0 + 4, footerY, footerLeft, F.footer, `fill="${C.dim}"`));

  const badgeText = kind === 'fixture' ? w.sample : kind === 'preview' ? w.preview : null;
  if (badgeText) {
    const bw = measure(badgeText, F.badge) + 22;
    const bx = X1 - bw;
    out.push(
      `<rect x="${r(bx)}" y="${footerY - 19}" width="${r(bw)}" height="26" rx="6" fill="${C.amberBg}" stroke="${C.amberStroke}" stroke-opacity="0.5" stroke-width="1"/>`,
      txt(bx + bw / 2, footerY - 2, badgeText, F.badge, `text-anchor="middle" fill="${C.amberText}"`),
    );
  } else {
    out.push(txt(X1 - 4, footerY, snap.currency, F.footer, `text-anchor="end" fill="${C.dim}"`));
  }

  out.push('</svg>');
  return out.join('\n');
}
