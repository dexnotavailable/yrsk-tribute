// Draws the ticket KPI post as an SVG string. Dark, and built to put pressure on the team:
// the headline is how many tickets still have to go TODAY, with a box per ticket of today's
// quota and the hours left before midnight. Every number on it is real; nothing is faked.
// Colours and type come from docs/design.md: Night ground, Paper text, Sky for the plan,
// Alarm red for the warnings, Leaf when ahead, Marker for "now".
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fmtDayMonth, fmtDecimal, fmtInt, fmtMillions, fmtStamp, fmtVnd, WORDS } from '../copy.ts';
import { targetAt, type Plan } from '../plan.ts';
import type { Lang } from '../settings.ts';
import type { Kpi, Status } from './compute.ts';
import { esc, measure, type FontSpec } from './render.ts';

export const W = 1200;
export const H = 750;

const C = {
  night: '#0B1437',
  paper: '#F6F3EA',
  white: '#FFFFFF',
  sky: '#4A90D9',
  deep: '#2E62B0',
  marker: '#E4F54A',
  leaf: '#1F8F4E',
  alarm: '#D8342B',
};

const STATUS_COLOR: Record<Status, string> = {
  notOpen: C.deep,
  ahead: C.leaf,
  onTrack: C.deep,
  behind: C.alarm,
  badlyBehind: C.alarm,
  over: C.deep,
};

const DISPLAY = 'Bricolage Grotesque';
const TEXT = 'Be Vietnam Pro';

// Plot box
const PX0 = 104;
const PX1 = 752;
const PY0 = 380;
const PY1 = 640;
// Right column
const RX = 812;
const RX1 = 1156;
// Right edge of the headline block
const HEAD_X1 = 772;

const LOGO = `data:image/png;base64,${readFileSync(
  fileURLToPath(new URL('../../assets/kodomare-logo-wide-dark.png', import.meta.url)),
).toString('base64')}`;
const LOGO_RATIO = 520 / 166;

const r = (n: number) => Math.round(n * 10) / 10;

function t(x: number, y: number, s: string, f: FontSpec, attrs = ''): string {
  return (
    `<text x="${r(x)}" y="${r(y)}" font-family="${f.family}" font-weight="${f.weight}" font-size="${f.size}"` +
    (f.letterSpacing ? ` letter-spacing="${f.letterSpacing}"` : '') +
    ` ${attrs}>${esc(s)}</text>`
  );
}

const F = {
  kicker: { family: TEXT, weight: 600, size: 17, letterSpacing: 2.4 },
  title: { family: DISPLAY, weight: 800, size: 30, letterSpacing: 0.6 },
  hero: { family: DISPLAY, weight: 800, size: 184 },
  heroUnit: { family: TEXT, weight: 700, size: 34 },
  stack: { family: TEXT, weight: 600, size: 24 },
  stackSub: { family: TEXT, weight: 500, size: 21 },
  tag: { family: DISPLAY, weight: 800, size: 28, letterSpacing: 0.5 },
  detail: { family: TEXT, weight: 600, size: 22 },
  legend: { family: TEXT, weight: 500, size: 19 },
  axis: { family: TEXT, weight: 500, size: 19 },
  axisBold: { family: TEXT, weight: 700, size: 19 },
  note: { family: TEXT, weight: 600, size: 19 },
  dotUnit: { family: TEXT, weight: 600, size: 20 },
  label: { family: TEXT, weight: 600, size: 17, letterSpacing: 1.8 },
  big: { family: DISPLAY, weight: 800, size: 72 },
  sub: { family: TEXT, weight: 500, size: 19 },
  money: { family: DISPLAY, weight: 800, size: 42 },
  chip: { family: TEXT, weight: 700, size: 17, letterSpacing: 1 },
  footer: { family: TEXT, weight: 500, size: 17 },
} satisfies Record<string, FontSpec>;

const paper = (o: number) => `fill="${C.paper}" fill-opacity="${o}"`;

export function buildChartSvg(plan: Plan, k: Kpi, lang: Lang): string {
  const w = WORDS[lang];
  const color = STATUS_COLOR[k.status];
  const paceColor = k.status === 'onTrack' ? C.paper : color;
  const open = k.openAt;
  const doors = k.doorsAt;
  const yMax = k.capacity;
  const xs = (time: number) => PX0 + ((time - open) / (doors - open)) * (PX1 - PX0);
  const ys = (tickets: number) => PY1 - (Math.min(tickets, yMax) / yMax) * (PY1 - PY0);
  const nowT = Math.min(Math.max(k.now.getTime(), open), doors);
  const nowX = xs(nowT);
  const live = k.status !== 'notOpen';
  const behindish = k.status === 'behind' || k.status === 'badlyBehind';
  const { quota, soldToday, leftToday, hoursLeft } = k.today;
  const owing = leftToday > 0;
  const out: string[] = [];

  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<defs><radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">` +
      `<stop offset="0" stop-color="${C.alarm}" stop-opacity="${behindish ? 0.42 : 0.3}"/>` +
      `<stop offset="1" stop-color="${C.alarm}" stop-opacity="0"/></radialGradient></defs>`,
    `<rect width="${W}" height="${H}" fill="${C.night}"/>`,
  );
  if (behindish) out.push(`<rect width="${W}" height="${k.status === 'badlyBehind' ? 14 : 8}" fill="${C.alarm}"/>`);

  // ---- The headline: tickets still to sell today ----
  const heroText = fmtInt(leftToday, lang);
  const heroW = measure(heroText, F.hero);
  if (owing && live) out.push(`<ellipse cx="${r(44 + heroW / 2)}" cy="196" rx="${r(heroW / 2 + 150)}" ry="150" fill="url(#glow)"/>`);
  out.push(t(44, 54, w.kicker(fmtShowDate(doors)), F.kicker, paper(0.55)));
  out.push(t(44, 100, w.todayTitle, F.title, `fill="${C.paper}"`));
  out.push(t(38, 268, heroText, F.hero, `fill="${owing ? C.alarm : C.leaf}"`));
  out.push(t(44 + heroW + 18, 268, w.todayUnit, F.heroUnit, `fill="${C.paper}"`));

  // Beside it: today's quota as a row of tickets, filled as they sell.
  const sx = Math.max(44 + heroW + 18 + measure(w.todayUnit, F.heroUnit) + 44, 330);
  const avail = HEAD_X1 - sx;
  out.push(t(sx, 168, owing || !live ? w.todayQuota(quota) : w.todayDone, F.stack, paper(0.92)));
  if (live && quota > 0) {
    const filled = Math.min(soldToday, quota);
    if (quota <= 30) {
      const gap = quota > 15 ? 4 : 7;
      const bw = Math.min(30, (avail - gap * (quota - 1)) / quota);
      for (let i = 0; i < quota; i++) {
        const x = sx + i * (bw + gap);
        out.push(
          i < filled
            ? `<rect x="${r(x)}" y="190" width="${r(bw)}" height="40" fill="${C.paper}"/>`
            : `<rect x="${r(x + 1.25)}" y="191.25" width="${r(bw - 2.5)}" height="37.5" fill="${C.alarm}" fill-opacity="0.18" stroke="${C.alarm}" stroke-width="2.5"/>`,
        );
      }
    } else {
      const fw = (avail * filled) / quota;
      out.push(
        `<rect x="${r(sx + 1.25)}" y="191.25" width="${r(avail - 2.5)}" height="37.5" fill="${C.alarm}" fill-opacity="0.18" stroke="${C.alarm}" stroke-width="2.5"/>`,
        filled > 0 ? `<rect x="${r(sx)}" y="190" width="${r(fw)}" height="40" fill="${C.paper}"/>` : '',
      );
    }
  }
  out.push(t(sx, 266, w.todaySoldHours(soldToday, hoursLeft), F.stackSub, paper(0.7)));

  // ---- Top right: the logo, and where we stand against the plan ----
  const logoH = 46;
  out.push(`<image href="${LOGO}" x="${r(RX1 - logoH * LOGO_RATIO)}" y="32" width="${r(logoH * LOGO_RATIO)}" height="${logoH}"/>`);
  const tagText = w.status[k.status];
  const tagW = measure(tagText, F.tag) + 36;
  const tagX = RX1 - tagW - 5;
  out.push(
    `<rect x="${r(tagX + 5)}" y="113" width="${r(tagW)}" height="52" fill="${C.paper}" fill-opacity="0.22"/>`,
    `<rect x="${r(tagX)}" y="108" width="${r(tagW)}" height="52" fill="${color}" stroke="${C.paper}" stroke-width="2"/>`,
    t(tagX + 18, 146, tagText, F.tag, `fill="${C.white}"`),
  );
  const detail = w.vsTarget(k);
  if (detail) out.push(t(RX1, 202, detail, F.detail, `text-anchor="end" ${paper(0.88)}`));

  out.push(`<line x1="44" y1="300" x2="${RX1}" y2="300" stroke="${C.paper}" stroke-opacity="0.12" stroke-width="1.5"/>`);

  // ---- Legend ----
  let lx = PX0;
  const ly = 340;
  const legendItem = (swatch: string, label: string) => {
    out.push(swatch.replace(/X0/g, String(lx)).replace(/X1/g, String(lx + 30)));
    out.push(t(lx + 40, ly + 6, label, F.legend, paper(0.8)));
    lx += 40 + measure(label, F.legend) + 30;
  };
  legendItem(`<line x1="X0" y1="${ly}" x2="X1" y2="${ly}" stroke="${C.white}" stroke-width="5" stroke-linecap="round"/>`, w.legendSold);
  legendItem(`<line x1="X0" y1="${ly}" x2="X1" y2="${ly}" stroke="${C.sky}" stroke-width="3.5" stroke-linecap="round"/>`, w.legendTarget);
  if (live && k.status !== 'over') {
    legendItem(
      `<line x1="X0" y1="${ly}" x2="X1" y2="${ly}" stroke="${paceColor}" stroke-width="5" stroke-linecap="round" stroke-dasharray="0.5 9"/>`,
      w.legendPace,
    );
  }

  // ---- Grid and axes ----
  for (const v of [100, 200, 300].filter((v) => v < yMax)) {
    out.push(`<line x1="${PX0}" y1="${r(ys(v))}" x2="${PX1}" y2="${r(ys(v))}" stroke="${C.paper}" stroke-opacity="0.1" stroke-width="1.5"/>`);
  }
  for (const v of [0, 100, 200, 300, yMax].filter((v, i, a) => v <= yMax && a.indexOf(v) === i)) {
    out.push(t(PX0 - 14, ys(v) + 6, fmtInt(v, lang), v === yMax ? F.axisBold : F.axis, `text-anchor="end" ${paper(v === yMax ? 0.9 : 0.5)}`));
  }
  out.push(
    `<line x1="${PX0}" y1="${PY0}" x2="${PX1}" y2="${PY0}" stroke="${C.paper}" stroke-opacity="0.8" stroke-width="2"/>`,
    t(PX1, PY0 - 10, w.fullHall, F.note, `text-anchor="end" ${paper(0.75)}`),
    `<line x1="${PX0}" y1="${PY1}" x2="${PX1}" y2="${PY1}" stroke="${C.paper}" stroke-opacity="0.9" stroke-width="2.5"/>`,
  );

  // x labels: opening, every two weeks, the show; "today" wins any clash.
  const marks: { x: number; label: string; bold?: boolean; anchor: string }[] = [];
  const twoWeeks = 14 * 86_400_000;
  marks.push({ x: xs(open), label: fmtDayMonth(open), anchor: 'start' });
  for (let tm = open + twoWeeks; tm < doors - 7 * 86_400_000; tm += twoWeeks) {
    marks.push({ x: xs(tm), label: fmtDayMonth(tm), anchor: 'middle' });
  }
  const showLabel = `${fmtDayMonth(doors)} ${w.showDay}`;
  const showLeft = PX1 - measure(showLabel, F.axisBold) - 24;
  marks.push({ x: PX1, label: showLabel, bold: true, anchor: 'end' });
  const todayLabel = `${fmtDayMonth(nowT)} · ${w.today}`;
  const todayW = measure(todayLabel, F.axisBold);
  for (const m of marks) {
    const half = measure(m.label, F.axis) / 2;
    const clash =
      (live && !m.bold && Math.abs(m.x - nowX) < todayW / 2 + half + 16) || (!m.bold && m.x + half > showLeft);
    out.push(`<line x1="${r(m.x)}" y1="${PY1}" x2="${r(m.x)}" y2="${PY1 + 8}" stroke="${C.paper}" stroke-opacity="0.9" stroke-width="2"/>`);
    if (!clash) out.push(t(m.x, PY1 + 34, m.label, m.bold ? F.axisBold : F.axis, `text-anchor="${m.anchor}" ${paper(m.bold ? 0.92 : 0.55)}`));
  }

  // ---- Where the labels go, decided together so they never sit on each other ----
  const be = k.breakEven;
  const beY = be.tickets !== null && be.tickets <= yMax ? ys(be.tickets) : null;
  const dotY = ys(k.sold);
  const tgtY = ys(k.targetNow);
  // Not ahead: the sold number goes right-below the dot, into the empty future (the plan and the
  // pace line both climb away above it). Ahead: left-above, because the plan runs below the dot.
  const dotRightBelow = k.status !== 'ahead';
  let dotBase = dotRightBelow ? dotY + 44 : dotY - 20;
  if (live && !dotRightBelow && beY !== null && beY > dotBase - 40 && beY < dotBase + 10) dotBase = beY - 12;
  const beBelow = live && !dotRightBelow && beY !== null && Math.abs(beY - 10 - dotBase) < 44;

  if (beY !== null) {
    out.push(`<line x1="${PX0}" y1="${r(beY)}" x2="${PX1}" y2="${r(beY)}" stroke="${C.paper}" stroke-opacity="0.6" stroke-width="2" stroke-dasharray="9 7"/>`);
  }

  // ---- Target line (the plan) ----
  const targetPts = plan.target.map((p) => [xs(Date.parse(p.at)), ys(p.sold)] as const);
  out.push(`<polyline points="${targetPts.map(([x, y]) => `${r(x)},${r(y)}`).join(' ')}" fill="none" stroke="${C.sky}" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>`);

  if (live) {
    const series = k.soldSeries;
    const fwd = series.map((p) => `${r(xs(p.t))},${r(ys(p.sold))}`);
    const back = [...series].reverse().map((p) => `${r(xs(p.t))},${r(ys(targetAt(plan, p.t)))}`);
    out.push(`<polygon points="${[...fwd, ...back].join(' ')}" fill="${color}" fill-opacity="${k.status === 'onTrack' ? 0.18 : 0.26}"/>`);

    out.push(`<line x1="${r(nowX)}" y1="${PY0}" x2="${r(nowX)}" y2="${PY1}" stroke="${C.paper}" stroke-opacity="0.25" stroke-width="1.5"/>`);
    out.push(t(nowX, PY1 + 34, todayLabel, F.axisBold, `text-anchor="middle" fill="${C.paper}"`));

    if (k.status !== 'over') {
      out.push(`<line x1="${r(nowX)}" y1="${r(dotY)}" x2="${PX1}" y2="${PY0}" stroke="${paceColor}" stroke-width="5" stroke-linecap="round" stroke-dasharray="0.5 11"/>`);
    }
    out.push(`<polyline points="${fwd.join(' ')}" fill="none" stroke="${C.white}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`);

    if (Math.abs(tgtY - dotY) > 30) {
      const above = tgtY < dotY;
      const tl = `${w.legendTarget} ${fmtInt(k.targetNow, lang)}`;
      const tlW = measure(tl, F.note);
      const tlX = above ? nowX - 14 - tlW : nowX + 14;
      const tlBase = above ? tgtY - 14 : tgtY + 30;
      out.push(
        `<circle cx="${r(nowX)}" cy="${r(tgtY)}" r="6.5" fill="${C.night}" stroke="${C.sky}" stroke-width="3.5"/>`,
        `<rect x="${r(tlX - 6)}" y="${r(tlBase - 19)}" width="${r(tlW + 12)}" height="25" fill="${C.night}"/>`,
        t(tlX, tlBase, tl, F.note, paper(0.8)),
      );
    }

    out.push(`<circle cx="${r(nowX)}" cy="${r(dotY)}" r="11" fill="${C.marker}" stroke="${C.night}" stroke-width="3.5"/>`);
    const num = fmtInt(k.sold, lang);
    if (dotRightBelow) {
      out.push(
        `<text x="${r(nowX + 20)}" y="${r(dotBase)}" fill="${C.paper}">` +
          `<tspan font-family="${DISPLAY}" font-weight="800" font-size="38">${esc(num)}</tspan>` +
          `<tspan font-family="${TEXT}" font-weight="600" font-size="20" dx="8">${esc(w.soldDot)}</tspan></text>`,
      );
    } else {
      const unitW = measure(w.soldDot, F.dotUnit);
      out.push(
        `<text x="${r(nowX - 20 - unitW - 8)}" y="${r(dotBase)}" text-anchor="end" font-family="${DISPLAY}" font-weight="800" font-size="38" fill="${C.paper}">${esc(num)}</text>`,
        t(nowX - 20, dotBase, w.soldDot, F.dotUnit, `text-anchor="end" fill="${C.paper}"`),
      );
    }
  }

  // Break-even label, on a patch of the ground colour so lines never run through the words
  if (beY !== null) {
    const label = be.reached && be.reachedOn ? w.breakEvenReached(fmtDateKey(be.reachedOn)) : w.breakEven(be.tickets!);
    const lw = measure(label, F.note);
    const base = beBelow ? beY + 25 : beY - 10;
    out.push(
      `<rect x="${PX0 + 6}" y="${r(base - 20)}" width="${r(lw + 16)}" height="26" fill="${C.night}"/>`,
      t(PX0 + 14, base, label, F.note, paper(0.88)),
    );
  } else if (be.tickets === null) {
    out.push(t(PX0 + 14, PY0 + 28, w.breakEvenOutOfReach, F.note, `fill="${C.alarm}"`));
  }

  // ---- Right column: the numbers behind today's figure ----
  const lab = (x: number, y: number, s: string) => t(x, y, s, F.label, paper(0.6));
  const rule = (y: number) => `<line x1="${RX}" y1="${y}" x2="${RX1}" y2="${y}" stroke="${C.paper}" stroke-opacity="0.14" stroke-width="1.5"/>`;

  out.push(lab(RX, 366, w.ticketsLeft), lab(RX + 186, 366, w.daysLeft));
  out.push(t(RX - 3, 440, fmtInt(k.left, lang), F.big, `fill="${C.paper}"`));
  out.push(t(RX + 183, 440, fmtInt(k.daysLeft, lang), F.big, `fill="${C.paper}"`));
  out.push(t(RX, 476, w.perDaySub(k.perDayNeeded, fmtDecimal(k.perDayRecent, lang)), F.sub, paper(0.72)));
  out.push(rule(504));

  out.push(lab(RX, 542, w.profitTitle));
  const gain = k.profitVnd >= 0;
  const chipText = gain ? w.profitTag : w.lossTag;
  const chipW = measure(chipText, F.chip) + 22;
  out.push(
    `<rect x="${RX}" y="560" width="${r(chipW)}" height="32" fill="${gain ? C.leaf : C.alarm}" stroke="${C.paper}" stroke-width="1.5"/>`,
    t(RX + 11, 582, chipText, F.chip, `fill="${C.white}"`),
    t(RX + chipW + 14, 593, fmtVnd(k.profitVnd, lang, true), F.money, `fill="${C.paper}"`),
  );
  const beLine =
    be.reached && be.reachedOn
      ? w.pastBreakEven(fmtDateKey(be.reachedOn))
      : be.tickets === null
        ? w.cannotBreakEven
        : w.stillToBreakEven(be.stillNeeded);
  out.push(t(RX, 630, beLine, F.sub, paper(0.72)));

  // ---- Footer ----
  out.push(t(44, 726, `${w.updated(fmtStamp(k.now, lang))} · ${w.costNote(fmtMillions(k.totalCostVnd, lang))}`, F.footer, paper(0.5)));
  const chip = k.kind === 'fixture' ? w.sample : k.kind === 'preview' ? w.preview : null;
  if (chip) {
    const cw = measure(chip, F.chip) + 24;
    out.push(
      `<rect x="${r(RX1 - cw)}" y="702" width="${r(cw)}" height="32" fill="${C.marker}"/>`,
      t(RX1 - cw + 12, 724, chip, F.chip, `fill="${C.night}"`),
    );
  }

  out.push('</svg>');
  return out.join('\n');
}

function fmtShowDate(t: number): string {
  const d = new Date(t + 7 * 3600_000);
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()}`;
}

/** "2027-03-06" -> "6/3" */
function fmtDateKey(key: string): string {
  const [, m, d] = key.split('-');
  return `${Number(d)}/${Number(m)}`;
}
