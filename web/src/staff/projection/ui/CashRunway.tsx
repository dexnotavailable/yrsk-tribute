/*
  Cash runway. The show is paid for out of ticket money as it lands, on top of
  a small float, so the question here is "is there enough in the account on
  the day each bill is due", not "does the show break even".

  Top: the balance by day (float + money in - bills paid) across the simulated
  worlds, with a marker on every payment date. Then the readouts and one row
  per payment. The float and the bills are typed in here and saved only with
  the private team draft.
*/
import { useEffect, useRef, useState } from 'react';
import type { StaffLang } from '../../i18n';
import type { Nowcast } from '../calib/nowcast';
import { fmtM, fmtPct, fmtVndFull, slotLabel } from '../i18n';
import { lockDayOf, resolveDay, shortDate } from '../model/calendar';
import { BUDGET_BILL_ID, PRINT_BILL_ID } from '../model/cashflow';
import { newBill } from '../model/priors';
import type { Bill, BillOutlook, DraftConfig, McSummary, VenueId } from '../model/types';
import { cashEntered } from './cashInputs';
import { DateSpecInput } from './DateSpecInput';

type Props = {
  lang: StaffLang;
  /** The draft as it is being edited. */
  cfg: DraftConfig;
  /** The last finished batch and the draft it ran on. null until the first batch lands. */
  mc: McSummary | null;
  mcCfg: DraftConfig | null;
  busy: boolean;
  nowcast: Nowcast | null;
  /** Today's sales day (negative before sales open). */
  today: number;
  /** Bumped by the page to open the editor (from the KPI strip). */
  openSignal: number;
  onUpdateCfg: (updater: (draft: DraftConfig) => DraftConfig) => void;
};

const MAX_BILLS = 40;
const MAX_K = 9_999_999;
const MONO = 'Cascadia Mono, Consolas, monospace';

const isoShort = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Thousand-dong field value: blank for 0 so the placeholder shows. */
const kValue = (vnd: number) => (vnd > 0 ? String(vnd / 1000) : '');

function parseK(raw: string): number | null {
  const t = raw.trim();
  if (t === '') return 0;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(Math.min(MAX_K, n) * 1000);
}

function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const f = raw / pow;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
}

function partLabel(p: BillOutlook, vi: boolean): string {
  if (p.refund) return vi ? 'hoàn tiền ngoại lệ' : 'exceptional refund';
  if (p.part === 'print') return vi ? 'tiền in (mô hình tự tính)' : 'print run (sized by the model)';
  if (p.part === 'deposit') return vi ? 'trả trước' : 'paid up front';
  return vi ? 'phần còn lại' : 'balance';
}

function billName(p: BillOutlook, vi: boolean): string {
  if (p.billId === PRINT_BILL_ID) return vi ? 'Merch, gói VIP, quà theo vé' : 'Merch, VIP packs, gift cards';
  if (p.billId === BUDGET_BILL_ID) return vi ? 'Ngân sách cũ (một con số)' : 'Older single budget figure';
  return p.label || (vi ? '(chưa đặt tên)' : '(no name)');
}

/* ------------------------------------------------------------------ chart */

type ChartProps = {
  vi: boolean;
  mc: McSummary;
  launchIso: string;
  nowcast: Nowcast | null;
  today: number;
  groups: readonly { slot: number; n: number; worst: number }[];
};

function RunwayChart({ vi, mc, launchIso, nowcast, today, groups }: ChartProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (typeof w === 'number') setWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const showDay = Math.max(1, mc.salesDays - 1);
  const W = Math.max(280, width);
  const narrow = W < 520;
  const H = narrow ? 252 : 292;
  const padL = narrow ? 46 : 56;
  const padR = 10;
  const padT = 46;
  const padB = 40;
  const gut = narrow ? 24 : 36;
  const plotH = H - padT - padB;
  const innerW = W - padL - padR - gut * 2;

  const float = mc.runway.floatVnd;
  const pre = float + mc.preLaunchNetVnd;
  const at = (band: readonly number[], slot: number) => (slot < 0 ? pre : float + (band[Math.min(slot, band.length - 1)] ?? 0));
  const slots: number[] = [];
  for (let s = -1; s <= showDay + 1; s++) slots.push(s);

  const reread = nowcast && nowcast.status === 'ok' && nowcast.netCashCurve.p50.length > 0 ? nowcast : null;
  const rereadAt = (slot: number) => float + (reread?.netCashCurve.p50[Math.min(slot, (reread?.netCashCurve.p50.length ?? 1) - 1)] ?? 0);

  let lo = Math.min(0, pre);
  let hi = Math.max(0, pre);
  for (const s of slots) {
    lo = Math.min(lo, at(mc.netCashCurve.p10, s));
    hi = Math.max(hi, at(mc.netCashCurve.p90, s));
    if (reread && s >= reread.day) {
      lo = Math.min(lo, rereadAt(s));
      hi = Math.max(hi, rereadAt(s));
    }
  }
  const span = Math.max(1_000_000, hi - lo);
  const yMin = lo < 0 ? lo - span * 0.08 : 0;
  const yMax = hi + span * 0.08;
  const xOf = (slot: number) =>
    slot < 0 ? padL + gut * 0.5 : slot > showDay ? W - padR - gut * 0.5 : padL + gut + (slot / showDay) * innerW;
  const yOf = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const line = (band: readonly number[]) => slots.map((s, k) => `${k === 0 ? 'M' : 'L'}${xOf(s).toFixed(1)},${yOf(at(band, s)).toFixed(1)}`).join(' ');
  const area =
    slots.map((s, k) => `${k === 0 ? 'M' : 'L'}${xOf(s).toFixed(1)},${yOf(at(mc.netCashCurve.p90, s)).toFixed(1)}`).join(' ') +
    ' ' +
    [...slots].reverse().map((s) => `L${xOf(s).toFixed(1)},${yOf(at(mc.netCashCurve.p10, s)).toFixed(1)}`).join(' ') +
    ' Z';
  const rereadPath = reread
    ? slots
        .filter((s) => s >= reread.day)
        .map((s, k) => `${k === 0 ? 'M' : 'L'}${xOf(s).toFixed(1)},${yOf(rereadAt(s)).toFixed(1)}`)
        .join(' ')
    : '';

  const step = niceStep((yMax - yMin) / (narrow ? 4 : 5));
  const yTicks: number[] = [];
  for (let v = Math.ceil(yMin / step) * step; v <= yMax; v += step) yTicks.push(v);
  const dayTicks = narrow ? [0, Math.round(showDay / 2), showDay] : [0, Math.round(showDay * 0.25), Math.round(showDay * 0.5), Math.round(showDay * 0.75), showDay];

  // Payment markers: one per payment date, staggered over three rows so close dates stay readable.
  const rowEnd = [-Infinity, -Infinity, -Infinity];
  const placed = groups.map((g) => {
    const x = xOf(g.slot);
    let row = rowEnd.findIndex((end) => x - end >= 16);
    if (row < 0) row = -1;
    else rowEnd[row] = x;
    return { ...g, x, row };
  });

  const slotAt = (clientX: number, rect: DOMRect): number => {
    const x = ((clientX - rect.left) / rect.width) * W;
    if (x < padL + gut) return -1;
    if (x > W - padR - gut) return showDay + 1;
    return Math.max(0, Math.min(showDay, Math.round(((x - padL - gut) / innerW) * showDay)));
  };

  const shown = hover ?? mc.runway.lowestDay;
  const shownQ = { p10: at(mc.netCashCurve.p10, shown), p50: at(mc.netCashCurve.p50, shown), p90: at(mc.netCashCurve.p90, shown) };
  const zeroY = yOf(0);
  const todayOn = today >= 0 && today <= showDay;

  return (
    <div className="prj-runway-chart">
      <p className="prj-note prj-runway-chart__read" aria-live="off">
        <span>
          {vi ? 'Số dư cuối ngày' : 'Closing balance'} <strong>{slotLabel(shown, showDay, launchIso, vi)}</strong>
          {shown >= 0 && shown <= showDay ? (vi ? ' (sau khi thu tiền)' : ' (after receipts)') : ''}:
        </span>{' '}
        <strong className="px-mono" style={{ color: shownQ.p50 < 0 ? 'var(--px-crimson)' : 'var(--px-sky)' }}>{fmtM(shownQ.p50)}</strong>{' '}
        <span className="px-mono prj-dim">
          (P10 {fmtM(shownQ.p10)}, P90 {fmtM(shownQ.p90)})
        </span>
      </p>
      <div ref={wrapRef} className="prj-runway-chart__wrap" style={{ height: H }}>
        {width > 0 && (
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            role="img"
            aria-label={
              vi
                ? `Số dư theo ngày. Thấp nhất P10 ${fmtM(mc.runway.lowestBalance.p10)}, P50 ${fmtM(mc.runway.lowestBalance.p50)}. Khả năng âm quỹ ${fmtPct(mc.runway.shortOdds)}.`
                : `Balance by day. Lowest point P10 ${fmtM(mc.runway.lowestBalance.p10)}, P50 ${fmtM(mc.runway.lowestBalance.p50)}. Chance of running short ${fmtPct(mc.runway.shortOdds)}.`
            }
            onPointerMove={(ev) => setHover(slotAt(ev.clientX, ev.currentTarget.getBoundingClientRect()))}
            onPointerDown={(ev) => setHover(slotAt(ev.clientX, ev.currentTarget.getBoundingClientRect()))}
            onPointerLeave={() => setHover(null)}
          >
            {yMin < 0 && <rect x={padL} y={zeroY} width={W - padL - padR} height={Math.max(0, padT + plotH - zeroY)} fill="rgba(255,92,119,0.07)" />}

            {yTicks.map((v) => (
              <g key={v}>
                <line x1={padL} x2={W - padR} y1={yOf(v)} y2={yOf(v)} stroke={v === 0 ? '#ff5c77' : '#262b36'} strokeWidth={v === 0 ? 1.4 : 1} strokeDasharray={v === 0 ? '6 4' : undefined} />
                <text x={padL - 6} y={yOf(v) + 3.5} textAnchor="end" fill={v === 0 ? '#ff5c77' : '#848b9b'} fontSize="10" fontFamily={MONO}>
                  {v === 0 ? '0' : fmtM(v)}
                </text>
              </g>
            ))}

            <line x1={padL + gut} x2={padL + gut} y1={padT} y2={padT + plotH} stroke="#3a4050" strokeWidth="1" />
            <line x1={W - padR - gut} x2={W - padR - gut} y1={padT} y2={padT + plotH} stroke="#3a4050" strokeWidth="1" />

            {dayTicks.map((d, i) => (
              <text
                key={d}
                x={xOf(d)}
                y={H - padB + 14}
                textAnchor={i === 0 ? 'start' : i === dayTicks.length - 1 ? 'end' : 'middle'}
                fill="#848b9b"
                fontSize="10"
                fontFamily={MONO}
              >
                {shortDate(d, launchIso)}
              </text>
            ))}
            <text x={padL + 1} y={H - 8} fill="#848b9b" fontSize="10" fontFamily={MONO}>
              {vi ? '◂ trước mở bán' : '◂ before sales'}
            </text>
            <text x={W - padR - 1} y={H - 8} textAnchor="end" fill="#848b9b" fontSize="10" fontFamily={MONO}>
              {vi ? 'sau show ▸' : 'after the show ▸'}
            </text>

            {placed.map((g) => {
              const color = g.worst < 0.5 ? '#ff5c77' : g.worst < 0.9 ? '#ffd166' : '#c9ced9';
              const boxY = 4 + Math.max(0, g.row) * 14;
              return (
                <g key={g.n}>
                  <line x1={g.x} x2={g.x} y1={g.row < 0 ? padT - 4 : boxY + 12} y2={padT + plotH} stroke={color} strokeOpacity="0.5" strokeDasharray="2 3" />
                  {g.row >= 0 && (
                    <>
                      <rect x={g.x - 7} y={boxY} width="14" height="12" fill="#14161b" stroke={color} strokeWidth="1" />
                      <text x={g.x} y={boxY + 9} textAnchor="middle" fill={color} fontSize="9" fontFamily={MONO} fontWeight="700">
                        {g.n}
                      </text>
                    </>
                  )}
                </g>
              );
            })}

            <path d={area} fill="rgba(125,211,252,0.15)" />
            <path d={line(mc.netCashCurve.p90)} fill="none" stroke="#7dd3fc" strokeOpacity="0.5" strokeDasharray="3 3" strokeWidth="1.2" />
            <path d={line(mc.netCashCurve.p10)} fill="none" stroke="#7dd3fc" strokeOpacity="0.5" strokeDasharray="3 3" strokeWidth="1.2" />
            <path d={line(mc.netCashCurve.p50)} fill="none" stroke="#7dd3fc" strokeWidth="2.3" />
            {rereadPath && <path d={rereadPath} fill="none" stroke="#ffd166" strokeWidth="2" strokeDasharray="5 3" />}

            {todayOn && (
              <g>
                <line x1={xOf(today)} x2={xOf(today)} y1={padT} y2={padT + plotH} stroke="#ffd166" strokeWidth="1" />
                <text x={xOf(today) + (today > showDay * 0.8 ? -4 : 4)} y={padT + plotH - 5} textAnchor={today > showDay * 0.8 ? 'end' : 'start'} fill="#ffd166" fontSize="9.5" fontFamily={MONO} fontWeight="700">
                  {vi ? 'hôm nay' : 'today'}
                </text>
              </g>
            )}

            {hover !== null && (
              <g>
                <line x1={xOf(hover)} x2={xOf(hover)} y1={padT} y2={padT + plotH} stroke="#f4f5f7" strokeWidth="1" strokeOpacity="0.7" />
                <rect x={xOf(hover) - 3} y={yOf(shownQ.p50) - 3} width="6" height="6" fill="#7dd3fc" stroke="#111318" strokeWidth="1" />
              </g>
            )}
          </svg>
        )}
      </div>
      <div className="prj-runway-legend">
        <span>
          <i className="prj-runway-legend__band" />
          {vi ? 'P10 đến P90, đường đậm là P50' : 'P10 to P90, solid line is P50'}
        </span>
        <span>
          <i className="prj-runway-legend__zero" />
          {vi ? 'hết tiền' : 'out of cash'}
        </span>
        <span>
          <i className="prj-runway-legend__mark">1</i>
          {vi ? 'ngày phải trả (xem bảng dưới)' : 'a payment date (see the list below)'}
        </span>
        {rereadPath && (
          <span>
            <i className="prj-runway-legend__reread" />
            {vi ? 'P50 đọc lại theo số bán thật' : 'P50 re-read from real sales'}
          </span>
        )}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- section */

export function CashRunway({ lang, cfg, mc, mcCfg, busy, nowcast, today, openSignal, onUpdateCfg }: Props) {
  const vi = lang === 'vi';
  const [open, setOpen] = useState<boolean | null>(null);
  const [seenSignal, setSeenSignal] = useState(openSignal);
  if (seenSignal !== openSignal) {
    setSeenSignal(openSignal);
    setOpen(true);
  }

  const entered = cashEntered(cfg);
  const ranOn = mcCfg ? cashEntered(mcCfg) : null;
  const isOpen = open ?? !entered.anyCost;
  const venue = cfg.venues[cfg.venue];
  const showDay = mc ? Math.max(1, mc.salesDays - 1) : 0;
  const launchIso = mcCfg?.launchDate ?? cfg.launchDate;

  // Editing keeps the editor open: without this it would fold away the moment the first amount is typed.
  const edit = (updater: (draft: DraftConfig) => DraftConfig) => {
    if (open === null) setOpen(true);
    onUpdateCfg(updater);
  };
  const patchBill = (id: string, fn: (b: Bill) => Bill) =>
    edit((p) => ({ ...p, cash: { ...p.cash, bills: p.cash.bills.map((b) => (b.id === id ? fn(b) : b)) } }));

  // One marker per payment date; rows in the list carry the same number.
  const payments = mc?.runway.payments ?? [];
  const groups: { slot: number; n: number; worst: number }[] = [];
  const groupOf: number[] = [];
  payments.forEach((p) => {
    let g = groups.find((x) => x.slot === p.day);
    if (!g) {
      g = { slot: p.day, n: groups.length + 1, worst: 1 };
      groups.push(g);
    }
    g.worst = Math.min(g.worst, p.coveredShare);
    groupOf.push(g.n);
  });

  const billsVnd = payments.filter((p) => p.part !== 'print' && !p.refund).reduce((s, p) => s + p.amountVnd, 0);
  const refundsVnd = payments.filter(payment => payment.refund).reduce((total, payment) => total + payment.amountVnd, 0);
  const printVnd = payments.filter((p) => p.part === 'print').reduce((s, p) => s + p.amountVnd, 0);
  const dueBeforeLaunch = mc ? -mc.preLaunchNetVnd : 0;
  const showFindings = mc !== null && ranOn !== null && ranOn.anyCost && entered.anyCost;
  const lockDay = lockDayOf(cfg);

  return (
    <section className="prj-panel" id="prj-cash-runway">
      <div className="prj-panel__head">
        <div>
          <div className="prj-panel__title">{vi ? 'DÒNG TIỀN: CÓ ĐỦ TIỀN VÀO NGÀY PHẢI TRẢ KHÔNG' : 'CASH RUNWAY: IS THE MONEY THERE WHEN EACH BILL IS DUE'}</div>
          <p className="prj-note" style={{ marginTop: 2 }}>
            {vi
              ? 'Trả hóa đơn và hoàn tiền đầu ngày, trước khi thu tiền vé, đặt trước và bán tại quầy. Điểm thấp nhất tính ngay sau khi trả. Biểu đồ thể hiện số dư cuối ngày, có thể đã hết thiếu hụt.'
              : 'Bills and refunds come first, before same-day ticket, pre-order or booth receipts. The low point is measured just after payment. The chart shows closing balances, which can hide an earlier shortfall.'}
          </p>
        </div>
        <div className="prj-group">
          {busy && <span className="prj-tag prj-tag--muted">{vi ? 'ĐANG TÍNH LẠI' : 'RECALCULATING'}</span>}
          <button type="button" className="prj-btn-xs prj-btn-xs--primary" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
            {isOpen ? (vi ? 'Ẩn phần nhập' : 'Hide the inputs') : vi ? 'Sửa quỹ và hóa đơn' : 'Edit float and bills'}
          </button>
        </div>
      </div>

      {!entered.anyCost && (
        <div className="prj-banner prj-banner--sky">
          <span>
            {vi
              ? `Chưa nhập chi phí cho ${venue.label}. Nhập quỹ trước khoản chi đầu tiên, tiền cọc, số còn lại và ngày đến hạn. Chưa thể kết luận đủ tiền hay hòa vốn.`
              : `No cost bills for ${venue.label}. Enter cash before the first payment, deposits, balances and due dates. Funding and break-even are unknown.`}
          </span>
        </div>
      )}

      {entered.anyCost && !showFindings && (
        <p className="prj-note">{vi ? 'Đang chạy lại các thế giới với hóa đơn vừa nhập…' : 'Running the worlds again with the bills you entered…'}</p>
      )}

      {showFindings && mc && (
        <>
          <div className="prj-banner">
            <span>
              {ranOn.scoped
                ? vi ? 'Chỉ tính các khoản đã nhập. Kiểm tra hợp đồng, tiền cọc và thời hạn trả với địa điểm.' : 'Entered costs only. Verify venue terms, deposit and due dates.'
                : vi ? 'Thiếu hóa đơn riêng cho địa điểm. Số dư tạm tính chưa đủ để kết luận hòa vốn.' : 'No venue-specific bill. These partial balances cannot establish break-even.'}
              {ranOn.legacyIgnored && (vi ? ' Đã bỏ qua ngân sách cũ để tránh tính hai lần.' : ' Legacy budget excluded to avoid double counting.')}
            </span>
          </div>
          {!mc.runway.floatEntered && (
            <div className="prj-banner">
              <span>
                {vi
                  ? 'Chưa nhập quỹ ban đầu: đang tính là 0 ₫. Mọi số dư dưới đây chỉ là tiền về trừ hóa đơn.'
                  : 'Float not entered: counted as 0 ₫. Every balance below is money in minus bills only.'}
              </span>
            </div>
          )}

          <div className="prj-stat-row">
            <div className="prj-stat">
              <span className="prj-stat__k">{vi ? 'Khả năng số dư xuống dưới 0' : 'Chance the balance dips below zero'}</span>
              <span className="prj-stat__v" style={{ color: mc.runway.shortOdds >= 0.1 ? 'var(--px-crimson)' : 'var(--px-text)' }}>{fmtPct(mc.runway.shortOdds)}</span>
              <span className="prj-stat__s">{vi ? `trong ${mc.runs} thế giới` : `of ${mc.runs} worlds`}</span>
            </div>
            <div className="prj-stat">
              <span className="prj-stat__k">{vi ? 'Thấp nhất trước khi thu' : 'Low before receipts'}</span>
              <span className="prj-stat__v" style={{ color: mc.runway.lowestBalance.p50 < 0 ? 'var(--px-crimson)' : 'var(--px-text)' }}>{fmtM(mc.runway.lowestBalance.p50)}</span>
              <span className="prj-stat__s">
                P10 {fmtM(mc.runway.lowestBalance.p10)}, P90 {fmtM(mc.runway.lowestBalance.p90)}
              </span>
              <span className="prj-stat__s">
                {vi ? 'thường rơi vào' : 'most often'} {slotLabel(mc.runway.lowestDay, showDay, launchIso, vi)}
              </span>
            </div>
            <div className="prj-stat">
              <span className="prj-stat__k">{vi ? 'Hết ngày trước mở bán' : 'Close before launch day'}</span>
              <span className="prj-stat__v" style={{ color: mc.runway.floatVnd - dueBeforeLaunch < 0 ? 'var(--px-crimson)' : 'var(--px-text)' }}>{fmtM(mc.runway.floatVnd - dueBeforeLaunch)}</span>
              <span className="prj-stat__s">
                {vi ? `quỹ ${fmtM(mc.runway.floatVnd)} trừ ${fmtM(dueBeforeLaunch)} đến hạn trước mở bán` : `float ${fmtM(mc.runway.floatVnd)} minus ${fmtM(dueBeforeLaunch)} due before sales open`}
              </span>
            </div>
            <div className="prj-stat">
              <span className="prj-stat__k">{vi ? 'Sau các khoản đã nhập' : 'After scheduled payments'}</span>
              <span className="prj-stat__v" style={{ color: mc.runway.endBalance.p50 < 0 ? 'var(--px-crimson)' : 'var(--px-emerald)' }}>{fmtM(mc.runway.endBalance.p50)}</span>
              <span className="prj-stat__s">
                P10 {fmtM(mc.runway.endBalance.p10)}, P90 {fmtM(mc.runway.endBalance.p90)}
              </span>
              <span className="prj-stat__s">
                {vi ? `hóa đơn ${fmtM(billsVnd)}` : `bills ${fmtM(billsVnd)}`}
                {refundsVnd > 0 && (vi ? `, hoàn ${fmtM(refundsVnd)}` : `, refunds ${fmtM(refundsVnd)}`)}
                {printVnd > 0 ? (vi ? `, tiền in P50 ${fmtM(printVnd)}` : `, print run P50 ${fmtM(printVnd)}`) : ''}
              </span>
            </div>
          </div>

          <RunwayChart vi={vi} mc={mc} launchIso={launchIso} nowcast={nowcast} today={today} groups={groups} />

          <div className="prj-pay" role="table" aria-label={vi ? 'Từng khoản phải trả' : 'Each payment'}>
            <div className="prj-pay__row prj-pay__row--head" role="row">
              <span role="columnheader">#</span>
              <span role="columnheader">{vi ? 'Ngày' : 'Date'}</span>
              <span role="columnheader">{vi ? 'Khoản' : 'What'}</span>
              <span role="columnheader" className="num">{vi ? 'Số tiền' : 'Amount'}</span>
              <span role="columnheader" className="num">{vi ? 'Tiền có ngay trước đó (P10 / P50 / P90)' : 'Cash just before (P10 / P50 / P90)'}</span>
              <span role="columnheader" className="num">{vi ? 'Đủ trả' : 'Covered'}</span>
            </div>
            {payments.map((p, k) => (
              <div key={`${p.billId}:${p.part}`} className="prj-pay__row" role="row">
                <span role="cell" className="prj-pay__n">{groupOf[k]}</span>
                <span role="cell" className="prj-pay__date px-mono">
                  {isoShort(p.iso)}
                  {p.day < 0 && <em>{vi ? 'trước mở bán' : 'before sales'}</em>}
                  {p.day > showDay && <em>{vi ? 'sau show' : 'after show'}</em>}
                </span>
                <span role="cell" className="prj-pay__what">
                  <strong>{billName(p, vi)}</strong>
                  <em>{partLabel(p, vi)}</em>
                </span>
                <span role="cell" className="prj-pay__amt px-mono">
                  {p.part === 'print' ? `P50 ${fmtM(p.amountVnd)}` : fmtVndFull(p.amountVnd)}
                </span>
                <span role="cell" className="prj-pay__before px-mono">
                  <em>{vi ? 'tiền có trước đó' : 'cash before'}</em>
                  <span style={{ color: p.cashBefore.p10 < p.amountVnd ? 'var(--px-amber)' : undefined }}>{fmtM(p.cashBefore.p10)}</span>
                  {' / '}
                  <strong>{fmtM(p.cashBefore.p50)}</strong>
                  {' / '}
                  {fmtM(p.cashBefore.p90)}
                </span>
                <span
                  role="cell"
                  className="prj-pay__cov px-mono"
                  style={{ color: p.coveredShare < 0.5 ? 'var(--px-crimson)' : p.coveredShare < 0.9 ? 'var(--px-amber)' : 'var(--px-emerald)' }}
                >
                  <em>{vi ? 'đủ trả' : 'covered'}</em>
                  {fmtPct(p.coveredShare)}
                </span>
              </div>
            ))}
          </div>
          <p className="prj-note" style={{ fontSize: 11.5 }}>
            {vi
              ? '"Đủ trả" là tỷ lệ thế giới mà số dư ngay trước đó không nhỏ hơn khoản phải trả. Các khoản cùng ngày được trả theo thứ tự trong danh sách.'
              : '"Covered" is the share of worlds where the balance just before is at least the amount. Payments on the same day are paid in the order listed.'}
          </p>
        </>
      )}

      {isOpen && (
        <div className="prj-cash-edit">
          <div className="prj-form-grid">
            <div className="prj-field">
              <label htmlFor="prj-float">{vi ? 'Quỹ trước khoản chi đầu tiên (nghìn ₫)' : 'Float before the first payment (thousand ₫)'}</label>
              <input
                id="prj-float"
                type="number"
                className="prj-num-in"
                style={{ width: '100%' }}
                min={0}
                max={MAX_K}
                step={100}
                inputMode="decimal"
                placeholder={vi ? 'chưa nhập' : 'not entered'}
                value={cfg.cash.floatVnd === null ? '' : String(cfg.cash.floatVnd / 1000)}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (raw === '') edit((p) => ({ ...p, cash: { ...p.cash, floatVnd: null } }));
                  else {
                    const v = parseK(raw);
                    if (v !== null) edit((p) => ({ ...p, cash: { ...p.cash, floatVnd: v } }));
                  }
                }}
              />
              <span className="prj-echo">{cfg.cash.floatVnd === null ? (vi ? 'chưa nhập' : 'not entered') : `= ${fmtVndFull(cfg.cash.floatVnd)}`}</span>
            </div>
            <p className="prj-note prj-cash-edit__private">
              {vi
                ? 'Quỹ và hóa đơn chỉ nằm trên trình duyệt này cho tới khi Admin bấm "Lưu nháp đội". Chúng được lưu trong bản nháp riêng của đội, không bao giờ vào repo công khai.'
                : 'The float and the bills stay in this browser until an Admin clicks "Save draft". They are saved in the team’s private draft, never in the public repo.'}
            </p>
          </div>

          <p className="prj-note">
            {vi
              ? 'Mặc định không hoàn tiền. Đánh dấu “Hoàn tiền” cho khoản ngoại lệ theo ngày: chỉ trừ tiền một lần, không tự hủy vé. Không nhập lại khoản đã trừ khỏi quỹ ban đầu.'
              : 'No routine refunds. Mark an exceptional payment as a refund to deduct cash once on its due date, without cancelling seats. Omit payments already deducted from the opening float.'}
          </p>
          <div className="prj-bills">
            {cfg.cash.bills.map((b) => {
              const counted = b.enabled && b.amountVnd > 0 && (b.venue === 'any' || b.venue === cfg.venue);
              // What is actually scheduled: the up-front part can never be more than the bill.
              const upFront = Math.min(b.amountVnd, Math.max(0, b.depositVnd));
              const rest = Math.max(0, b.amountVnd - upFront);
              const overDeposit = b.amountVnd > 0 && b.depositVnd > b.amountVnd;
              return (
                <div key={b.id} className={`prj-bill ${b.enabled ? '' : 'prj-bill--off'}`}>
                  <div className="prj-bill__head">
                    <label className="prj-bill__on">
                      <input type="checkbox" checked={b.enabled} onChange={(e) => patchBill(b.id, (x) => ({ ...x, enabled: e.target.checked }))} />
                      <span>{vi ? 'Tính' : 'On'}</span>
                    </label>
                    <input
                      type="text"
                      className="prj-text-in prj-bill__name"
                      maxLength={80}
                      aria-label={vi ? 'Tên hóa đơn' : 'Bill name'}
                      placeholder={vi ? 'Tên khoản, vd: đặt cọc địa điểm' : 'What it is, e.g. venue deposit'}
                      value={b.label}
                      onChange={(e) => patchBill(b.id, (x) => ({ ...x, label: e.target.value }))}
                    />
                    <button
                      type="button"
                      className="prj-btn-xs prj-btn-xs--crimson"
                      onClick={() => edit((p) => ({ ...p, cash: { ...p.cash, bills: p.cash.bills.filter((x) => x.id !== b.id) } }))}
                    >
                      {vi ? 'Xóa' : 'Remove'}
                    </button>
                  </div>

                  <label className="prj-check">
                    <input type="checkbox" checked={b.refund ?? false} onChange={event => patchBill(b.id, bill => ({ ...bill, refund: event.target.checked }))} />
                    {vi ? 'Hoàn tiền' : 'Refund'}
                  </label>
                  <div className="prj-bill__grid">
                    <div className="prj-field">
                      <label>{vi ? 'Tổng tiền (nghìn ₫)' : 'Full amount (thousand ₫)'}</label>
                      <input
                        type="number"
                        className="prj-num-in"
                        style={{ width: '100%' }}
                        min={0}
                        max={MAX_K}
                        step={50}
                        inputMode="decimal"
                        placeholder="0"
                        aria-label={`${vi ? 'Tổng tiền, nghìn đồng' : 'Full amount, thousand dong'}: ${b.label}`}
                        value={kValue(b.amountVnd)}
                        onChange={(e) => {
                          const v = parseK(e.target.value);
                          if (v === null) return;
                          patchBill(b.id, (x) => ({ ...x, amountVnd: v }));
                        }}
                      />
                      <span className="prj-echo">= {fmtVndFull(b.amountVnd)}</span>
                    </div>
                    <div className="prj-field">
                      <label>
                        <span>{vi ? 'Trả trước (nghìn ₫)' : 'Paid up front (thousand ₫)'}</span>
                        <button type="button" className="prj-btn-xs prj-btn-xs--tiny" onClick={() => patchBill(b.id, (x) => ({ ...x, depositVnd: Math.round(x.amountVnd / 2) }))}>
                          {vi ? 'Một nửa' : 'Half'}
                        </button>
                      </label>
                      <input
                        type="number"
                        className="prj-num-in"
                        style={{ width: '100%' }}
                        min={0}
                        max={MAX_K}
                        step={50}
                        inputMode="decimal"
                        placeholder="0"
                        aria-label={`${vi ? 'Trả trước, nghìn đồng' : 'Paid up front, thousand dong'}: ${b.label}`}
                        value={kValue(b.depositVnd)}
                        onChange={(e) => {
                          const v = parseK(e.target.value);
                          if (v !== null) patchBill(b.id, (x) => ({ ...x, depositVnd: v }));
                        }}
                      />
                      <span className="prj-echo">= {fmtVndFull(b.depositVnd)}</span>
                    </div>
                    <div className="prj-field">
                      <label>{vi ? 'Ngày trả trước' : 'Up-front due'}</label>
                      <DateSpecInput value={b.depositDue} cfg={cfg} vi={vi} ariaLabel={`${vi ? 'Ngày trả trước' : 'Up-front due date'}: ${b.label}`} onCommit={(next) => patchBill(b.id, (x) => ({ ...x, depositDue: next }))} />
                    </div>
                    <div className="prj-field">
                      <label>{vi ? 'Ngày trả phần còn lại' : 'Balance due'}</label>
                      <DateSpecInput value={b.balanceDue} cfg={cfg} vi={vi} ariaLabel={`${vi ? 'Ngày trả phần còn lại' : 'Balance due date'}: ${b.label}`} onCommit={(next) => patchBill(b.id, (x) => ({ ...x, balanceDue: next }))} />
                    </div>
                    <div className="prj-field">
                      <label>{vi ? 'Áp dụng cho địa điểm' : 'Counts for venue'}</label>
                      <select className="prj-select" aria-label={`${vi ? 'Áp dụng cho địa điểm' : 'Counts for venue'}: ${b.label}`} value={b.venue} onChange={(e) => patchBill(b.id, (x) => ({ ...x, venue: e.target.value as VenueId | 'any' }))}>
                        <option value="any">{vi ? 'Mọi địa điểm' : 'Any venue'}</option>
                        <option value="hub">{cfg.venues.hub.label}</option>
                        <option value="dai_nam">{cfg.venues.dai_nam.label}</option>
                      </select>
                    </div>
                    <div className="prj-field">
                      <label>{vi ? 'Nguồn con số' : 'Where the number comes from'}</label>
                      <input
                        type="text"
                        className="prj-text-in"
                        maxLength={160}
                        aria-label={`${vi ? 'Nguồn con số' : 'Where the number comes from'}: ${b.label}`}
                        placeholder={vi ? 'vd: báo giá, dòng trong sheet, ước tính' : 'e.g. quote, sheet row, guess'}
                        value={b.source}
                        onChange={(e) => patchBill(b.id, (x) => ({ ...x, source: e.target.value }))}
                      />
                    </div>
                  </div>

                  <p className="prj-bill__sum">
                    {!counted
                      ? !b.enabled
                        ? vi
                          ? 'Đang tắt: không tính vào dòng tiền.'
                          : 'Switched off: not counted.'
                        : b.amountVnd <= 0
                          ? vi
                            ? 'Chưa có số tiền: chưa tính.'
                            : 'No amount yet: not counted.'
                          : vi
                            ? `Không tính: địa điểm đang chọn là ${venue.label}.`
                            : `Not counted: the selected venue is ${venue.label}.`
                      : vi
                        ? `${upFront > 0 ? `Trả trước ${fmtM(upFront)} ngày ${shortDate(resolveDay(b.depositDue, cfg), cfg.launchDate)}` : 'Không trả trước'}${rest > 0 ? `, còn lại ${fmtM(rest)} ngày ${shortDate(resolveDay(b.balanceDue, cfg), cfg.launchDate)}` : ''}.${overDeposit ? ' Phần trả trước đang lớn hơn tổng tiền: chỉ tính bằng tổng tiền.' : ''}`
                        : `${upFront > 0 ? `Up front ${fmtM(upFront)} on ${shortDate(resolveDay(b.depositDue, cfg), cfg.launchDate)}` : 'Nothing up front'}${rest > 0 ? `, balance ${fmtM(rest)} on ${shortDate(resolveDay(b.balanceDue, cfg), cfg.launchDate)}` : ''}.${overDeposit ? ' The up-front part is more than the full amount: counted as the full amount.' : ''}`}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="prj-group">
            <button
              type="button"
              className="prj-btn-xs prj-btn-xs--emerald"
              disabled={cfg.cash.bills.length >= MAX_BILLS}
              onClick={() =>
                edit((p) => ({
                  ...p,
                  cash: {
                    ...p.cash,
                    bills: [...p.cash.bills, newBill(`bill_${Date.now().toString(36)}${p.cash.bills.length}`, vi ? `Khoản ${p.cash.bills.length + 1}` : `Bill ${p.cash.bills.length + 1}`)],
                  },
                }))
              }
            >
              {vi ? 'Thêm hóa đơn' : 'Add a bill'}
            </button>
            <span className="prj-note" style={{ fontSize: 11.5 }}>
              {cfg.cash.bills.length >= MAX_BILLS
                ? vi
                  ? `Tối đa ${MAX_BILLS} hóa đơn.`
                  : `At most ${MAX_BILLS} bills.`
                : vi
                  ? 'Ngày: nhập ngày lịch dạng 2027-03-15, hoặc tương đối: launch+14 (14 ngày sau mở bán), show-7 (7 ngày trước show), show+3 (3 ngày sau show).'
                  : 'Dates: a calendar day like 2027-03-15, or relative: launch+14 (14 days after sales open), show-7 (7 days before the show), show+3 (3 days after).'}
            </span>
          </div>

          <label className="prj-check">
            <input type="checkbox" checked={cfg.cash.autoPrintBill} onChange={(e) => edit((p) => ({ ...p, cash: { ...p.cash, autoPrintBill: e.target.checked } }))} />
            <span>
              <strong>{vi ? 'Tự tính tiền in như một hóa đơn' : 'Count the model’s own print run as a bill'}</strong>{' '}
              {vi
                ? `Trả ngày chốt in ${shortDate(lockDay, cfg.launchDate)} theo lượng merch, gói VIP và quà mỗi kịch bản. Tắt nếu hóa đơn hoặc ngân sách đã gồm tiền in.`
                : `Pay on print lock day ${shortDate(lockDay, cfg.launchDate)} based on simulated merch, VIP packs and gifts. Turn off if your bills or budget already include printing.`}
            </span>
          </label>

          {venue.fixedBudgetVnd !== null && venue.fixedBudgetVnd > 0 && (
            <p className="prj-note prj-budget-row">
              <span>
                {vi ? 'Ngân sách cũ' : 'Legacy budget'}: {fmtVndFull(venue.fixedBudgetVnd)}.{' '}
                {entered.legacyIgnored
                  ? vi ? 'Không cộng vào hóa đơn theo ngày.' : 'Excluded in favor of dated bills.'
                  : vi ? 'Tạm tính trả đầu ngày diễn.' : 'Assumed due at the start of show day.'}
              </span>
              <span className="prj-dim">{vi ? 'Sửa hoặc xóa trong tab "Giá vé".' : 'Change or clear it in the "Draft prices" tab.'}</span>
            </p>
          )}

        </div>
      )}
    </section>
  );
}
