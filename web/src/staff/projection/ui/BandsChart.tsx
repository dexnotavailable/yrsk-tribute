/*
  P10 / P50 / P90 cumulative fan chart (tickets or gross ticket cash vs budget),
  overlaid with the replayed medoid world, live actual sales curve, key milestone
  lines (VIP launch, late price step, merch lock), and clickable day cursor.
*/
import { useState } from 'react';
import type { StaffLang } from '../../i18n';
import { fmtInt, fmtM } from '../i18n';
import { shortDate, type Calendar } from '../model/calendar';
import type { DraftConfig, McSummary, WorldSummary } from '../model/types';

type Props = {
  lang: StaffLang;
  mc: McSummary;
  medoid: WorldSummary;
  cal: Calendar;
  cfg: DraftConfig;
  currentDay: number;
  onSelectDay: (day: number) => void;
  actualByDay: readonly { day: number; cumTickets: number }[];
};

export function BandsChart({ lang, mc, medoid, cal, cfg, currentDay, onSelectDay, actualByDay }: Props) {
  const vi = lang === 'vi';
  const [mode, setMode] = useState<'tickets' | 'cash'>('tickets');
  const days = Math.max(2, mc.salesDays);
  const last = days - 1;
  const W = 760;
  const H = 228;
  const padL = 52;
  const padR = 24;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const series = mode === 'tickets' ? mc.curve : mc.cashCurve;
  const medSeries = mode === 'tickets' ? medoid.cumTickets : medoid.cumCashVnd;
  const refLine = mode === 'tickets' ? medoid.sellableCap : cfg.venues[cfg.venue].fixedBudgetVnd;

  const rawMax = Math.max(
    1,
    series.p90[last] ?? 0,
    medSeries[last] ?? 0,
    refLine ?? 0,
    mode === 'tickets' ? (actualByDay[actualByDay.length - 1]?.cumTickets ?? 0) : 0,
  );
  const yMax = rawMax * 1.12;
  const xOf = (d: number) => padL + (d / Math.max(1, last)) * plotW;
  const yOf = (v: number) => padT + plotH - (Math.max(0, v) / yMax) * plotH;

  const linePath = (arr: readonly number[]) =>
    arr.map((v, d) => `${d === 0 ? 'M' : 'L'}${xOf(d).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

  const areaPath = (() => {
    if (series.p90.length === 0) return '';
    const top = series.p90.map((v, d) => `${d === 0 ? 'M' : 'L'}${xOf(d).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');
    const bot = [...series.p10]
      .reverse()
      .map((v, k) => `L${xOf(series.p10.length - 1 - k).toFixed(1)},${yOf(v).toFixed(1)}`)
      .join(' ');
    return `${top} ${bot} Z`;
  })();

  const actualPath =
    mode === 'tickets' && actualByDay.length > 0
      ? actualByDay
          .filter((pt) => pt.day >= 0 && pt.day <= last)
          .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${xOf(pt.day).toFixed(1)},${yOf(pt.cumTickets).toFixed(1)}`)
          .join(' ')
      : '';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({ v: yMax * t, y: yOf(yMax * t) }));
  const xTicks = [0, Math.round(last * 0.25), Math.round(last * 0.5), Math.round(last * 0.75), last];

  const markers = [
    { d: cal.vipDay, label: 'VIP', color: '#ffd166' },
    { d: cal.lateDay, label: 'LATE', color: '#b388ff' },
    { d: cal.lockDay, label: 'LOCK', color: '#ff8a5b' },
  ].filter((m) => m.d > 0 && m.d < last);

  const cur = Math.max(0, Math.min(last, currentDay));
  const curP10 = series.p10[cur] ?? 0;
  const curP50 = series.p50[cur] ?? 0;
  const curP90 = series.p90[cur] ?? 0;

  return (
    <section className="prj-panel">
      <div className="prj-panel__head">
        <div>
          <div className="prj-panel__title">
            {mode === 'tickets'
              ? vi
                ? 'ĐƯỜNG TÍCH LŨY VÉ (P10 / P50 / P90)'
                : 'CUMULATIVE TICKETS (P10 / P50 / P90)'
              : vi
                ? 'DÒNG TIỀN VÉ TÍCH LŨY (VND)'
                : 'CUMULATIVE TICKET CASH (VND)'}
          </div>
          <p className="prj-note" style={{ marginTop: 2 }}>
            {shortDate(cur, cfg.launchDate)} ({cur >= cal.showDay ? 'SHOW' : `D+${cur}`}):{' '}
            <strong className="px-mono" style={{ color: 'var(--px-sky)' }}>
              {mode === 'tickets' ? fmtInt(curP50) : fmtM(curP50)}
            </strong>{' '}
            <span className="px-mono" style={{ color: 'var(--px-text-muted)', fontSize: 11 }}>
              (P10 {mode === 'tickets' ? fmtInt(curP10) : fmtM(curP10)} · P90 {mode === 'tickets' ? fmtInt(curP90) : fmtM(curP90)})
            </span>
          </p>
        </div>
        <div className="prj-seg">
          <button type="button" className={`prj-seg__btn ${mode === 'tickets' ? 'prj-seg__btn--active' : ''}`} onClick={() => setMode('tickets')}>
            {vi ? 'Số vé' : 'Tickets'}
          </button>
          <button type="button" className={`prj-seg__btn ${mode === 'cash' ? 'prj-seg__btn--active' : ''}`} onClick={() => setMode('cash')}>
            {vi ? 'Tiền vé' : 'Cash'}
          </button>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="prj-chart-svg"
        role="img"
        aria-label={vi ? 'Biểu đồ dải dự báo theo ngày' : 'Forecast percentile band chart'}
        style={{ cursor: 'crosshair' }}
        onClick={(ev) => {
          const rect = ev.currentTarget.getBoundingClientRect();
          const sx = ((ev.clientX - rect.left) / rect.width) * W;
          const d = Math.round(((sx - padL) / plotW) * last);
          if (Number.isFinite(d)) onSelectDay(Math.max(0, Math.min(last, d)));
        }}
      >
        {yTicks.map((t, i) => (
          <g key={i}>
            <line x1={padL} x2={W - padR} y1={t.y} y2={t.y} stroke="#262b36" strokeWidth="1" />
            <text x={padL - 6} y={t.y + 3.5} textAnchor="end" fill="#848b9b" fontSize="10" fontFamily="Cascadia Mono, monospace">
              {mode === 'tickets' ? Math.round(t.v) : fmtM(t.v)}
            </text>
          </g>
        ))}

        {xTicks.map((d, i) => (
          <text
            key={i}
            x={xOf(d)}
            y={H - 10}
            textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
            fill="#848b9b"
            fontSize="10"
            fontFamily="Cascadia Mono, monospace"
          >
            {d === last ? `${shortDate(d, cfg.launchDate)} ★` : shortDate(d, cfg.launchDate)}
          </text>
        ))}

        {markers.map((m) => (
          <g key={m.label}>
            <line x1={xOf(m.d)} x2={xOf(m.d)} y1={padT} y2={H - padB} stroke={m.color} strokeOpacity="0.45" strokeDasharray="3 3" />
            <text x={xOf(m.d) + 3} y={padT + 9} fill={m.color} fontSize="9" fontFamily="Cascadia Mono, monospace" fontWeight="700">
              {m.label}
            </text>
          </g>
        ))}

        {refLine !== null && (
          <g>
            <line
              x1={padL}
              x2={W - padR}
              y1={yOf(refLine)}
              y2={yOf(refLine)}
              stroke={mode === 'tickets' ? '#ff5c77' : '#ffd166'}
              strokeWidth="1.25"
              strokeDasharray="6 4"
            />
            <text
              x={W - padR - 4}
              y={yOf(refLine) - 4}
              textAnchor="end"
              fill={mode === 'tickets' ? '#ff5c77' : '#ffd166'}
              fontSize="9.5"
              fontFamily="Cascadia Mono, monospace"
              fontWeight="700"
            >
              {mode === 'tickets' ? `CAP ${refLine}` : `BUDGET ${fmtM(refLine)}`}
            </text>
          </g>
        )}

        <path d={areaPath} fill={mode === 'tickets' ? 'rgba(92,200,255,0.16)' : 'rgba(52,232,158,0.16)'} />
        <path d={linePath(series.p90)} fill="none" stroke={mode === 'tickets' ? '#5cc8ff' : '#34e89e'} strokeOpacity="0.45" strokeDasharray="3 3" strokeWidth="1.2" />
        <path d={linePath(series.p10)} fill="none" stroke={mode === 'tickets' ? '#5cc8ff' : '#34e89e'} strokeOpacity="0.45" strokeDasharray="3 3" strokeWidth="1.2" />
        <path d={linePath(medSeries)} fill="none" stroke="#f4f5f7" strokeOpacity="0.45" strokeWidth="1" />
        <path d={linePath(series.p50)} fill="none" stroke={mode === 'tickets' ? '#5cc8ff' : '#34e89e'} strokeWidth="2.4" />
        {actualPath && <path d={actualPath} fill="none" stroke="#ffd166" strokeWidth="2.4" />}

        <line x1={xOf(cur)} x2={xOf(cur)} y1={padT} y2={H - padB} stroke="#f4f5f7" strokeWidth="1.5" strokeOpacity="0.8" />
        <circle cx={xOf(cur)} cy={yOf(curP50)} r="4" fill={mode === 'tickets' ? '#5cc8ff' : '#34e89e'} stroke="#111318" strokeWidth="1.5" />
      </svg>

      <div className="prj-swatches" style={{ fontSize: 11, color: 'var(--px-text-muted)' }}>
        <span>{vi ? 'Nhấp biểu đồ để nhảy tới ngày tương ứng.' : 'Click chart to move the day scrubber.'}</span>
        {mode === 'cash' && cfg.venues[cfg.venue].fixedBudgetVnd === null && (
          <span className="prj-tag prj-tag--muted">
            {vi ? 'Chưa nhập ngân sách cố định — ẩn đường hòa vốn' : 'No fixed budget entered — break-even line hidden'}
          </span>
        )}
      </div>
    </section>
  );
}
