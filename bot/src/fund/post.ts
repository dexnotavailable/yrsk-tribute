// Builds a complete SePay fund ("sao kê") post: crisp 2x PNG widget + short companion text.
import { fmtVnd } from '../copy.ts';
import { renderPng } from '../kpi/render.ts';
import type { Lang } from '../settings.ts';
import type { DataKind } from '../sources/types.ts';
import type { FundSnapshot } from './types.ts';
import { buildFundWidgetSvg, cleanNote, displayAccountTitle } from './widget.ts';

export interface FundPost {
  snapshot: FundSnapshot;
  text: string;
  svg: string;
  png: Buffer;
}

function truncateNote(note: string, maxChars = 90): string {
  const s = cleanNote(note);
  const chars = [...s];
  if (chars.length <= maxChars) return s;
  return `${chars.slice(0, maxChars - 1).join('').trimEnd()}…`;
}

export function formatFundMessage(snap: FundSnapshot, lang: Lang): string {
  const title = displayAccountTitle(snap.accountLabel, lang);
  const bal = fmtVnd(snap.balanceVnd, lang);
  const totalIn = fmtVnd(Math.abs(snap.totalInVnd), lang);
  const totalOut = fmtVnd(Math.abs(snap.totalOutVnd), lang);

  if (snap.latestTx) {
    const tx = snap.latestTx;
    const signed = fmtVnd(tx.direction === 'out' ? -Math.abs(tx.amountVnd) : Math.abs(tx.amountVnd), lang, true);
    const note = truncateNote(tx.note);
    if (lang === 'vi') {
      return [
        `**${signed}** · ${title}`,
        note,
        `Số dư hiện tại: **${bal}** · Thu ${totalIn} · Chi ${totalOut} · ${snap.txCount} giao dịch`,
      ].join('\n');
    }
    return [
      `**${signed}** · ${title}`,
      note,
      `Balance: **${bal}** · In ${totalIn} · Out ${totalOut} · ${snap.txCount} entries`,
    ].join('\n');
  }

  const targetPart =
    snap.targetVnd && snap.targetVnd > 0
      ? lang === 'vi'
        ? `Mục tiêu ${fmtVnd(snap.targetVnd, lang)} (${Math.round((snap.balanceVnd / snap.targetVnd) * 100)}%)`
        : `Target ${fmtVnd(snap.targetVnd, lang)} (${Math.round((snap.balanceVnd / snap.targetVnd) * 100)}%)`
      : null;

  if (lang === 'vi') {
    return [
      `**Sao kê ${title} · Số dư ${bal}**`,
      [`Tổng thu ${totalIn}`, `Tổng chi ${totalOut}`, targetPart, `${snap.txCount} giao dịch`].filter(Boolean).join(' · '),
    ].join('\n');
  }
  return [
    `**${title} Statement · Balance ${bal}**`,
    [`Total in ${totalIn}`, `Total out ${totalOut}`, targetPart, `${snap.txCount} entries`].filter(Boolean).join(' · '),
  ].join('\n');
}

export function buildFundPost(snap: FundSnapshot, lang: Lang, kind: DataKind = 'real'): FundPost {
  const svg = buildFundWidgetSvg(snap, lang, kind);
  const text = formatFundMessage(snap, lang);
  return {
    snapshot: snap,
    text,
    svg,
    png: renderPng(svg, 2),
  };
}
