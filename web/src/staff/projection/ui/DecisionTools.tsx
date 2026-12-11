/*
  Decision tools powered by common random numbers (paired runs on the exact
  same simulated people):
    - Tornado chart ("What moves the needle")
    - Best Setup Decision Lab (4 show dates x 2 venues + price ladder shifts)
*/
import { useState } from 'react';
import type { StaffLang } from '../../i18n';
import { DATE_LABEL, fmtPct, fmtSignedM, pickBi } from '../i18n';
import type { LeverResult, SetupResult } from '../model/optimize';
import type { DraftConfig, ShowDateId, VenueId } from '../model/types';

type Props = {
  lang: StaffLang;
  cfg: DraftConfig;
  levers: readonly LeverResult[];
  setups: readonly SetupResult[];
  busy: boolean;
  progress: string | null;
  onRun: () => void;
  onApplySetup: (venue: VenueId, showDate: ShowDateId, priceShiftK: number) => void;
};

export function DecisionTools({ lang, cfg, levers, setups, busy, progress, onRun, onApplySetup }: Props) {
  const vi = lang === 'vi';
  const [metric, setMetric] = useState<'tickets' | 'contrib'>('tickets');
  const maxAbs = Math.max(
    1,
    ...levers.map((l) => Math.abs(metric === 'tickets' ? l.dTickets : l.dContributionVnd)),
  );
  const sortedLevers = [...levers].sort(
    (a, b) =>
      Math.abs(metric === 'tickets' ? b.dTickets : b.dContributionVnd) -
      Math.abs(metric === 'tickets' ? a.dTickets : a.dContributionVnd),
  );

  return (
    <div className="prj-wrap">
      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'ĐÒN BẨY NÀO TÁC ĐỘNG MẠNH NHẤT (TORNADO)' : 'WHAT MOVES THE NEEDLE (TORNADO)'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'So sánh từng thay đổi trên cùng một tập người và cùng lượt tung xúc xắc (giảm nhiễu ngẫu nhiên).'
                : 'Each lever is tested on the exact same crowd and coin flips (common random numbers) so differences come from the lever itself.'}
            </p>
          </div>
          <div className="prj-group">
            <div className="prj-seg">
              <button type="button" className={`prj-seg__btn ${metric === 'tickets' ? 'prj-seg__btn--active' : ''}`} onClick={() => setMetric('tickets')}>
                {vi ? 'Vé' : 'Tickets'}
              </button>
              <button type="button" className={`prj-seg__btn ${metric === 'contrib' ? 'prj-seg__btn--active' : ''}`} onClick={() => setMetric('contrib')}>
                {vi ? 'Số dư (VND)' : 'Contribution'}
              </button>
            </div>
            <button type="button" className="prj-btn-xs prj-btn-xs--primary" disabled={busy} onClick={onRun}>
              {busy ? (progress ?? (vi ? 'Đang chạy…' : 'Running…')) : vi ? 'Chạy lại phân tích' : 'Run sensitivity + grid'}
            </button>
          </div>
        </div>

        {sortedLevers.length === 0 ? (
          <p className="prj-note">
            {vi
              ? 'Bấm "Chạy lại phân tích" để so sánh 11 đòn bẩy marketing / giá vé / ngày diễn.'
              : 'Click "Run sensitivity + grid" to compare all 11 marketing, pricing, venue, and date levers.'}
          </p>
        ) : (
          <div className="prj-tornado">
            {sortedLevers.map((l) => {
              const val = metric === 'tickets' ? l.dTickets : l.dContributionVnd;
              const halfPct = (Math.abs(val) / maxAbs) * 48;
              const pos = val >= 0;
              return (
                <div key={l.id} className="prj-tornado__row">
                  <span>{pickBi(lang, l.label)}</span>
                  <div className="prj-tornado__track">
                    <div className="prj-tornado__zero" />
                    <div
                      className="prj-tornado__bar"
                      style={{
                        left: pos ? '50%' : `${50 - halfPct}%`,
                        width: `${Math.max(val === 0 ? 0 : 1, halfPct)}%`,
                        background: pos ? 'var(--px-emerald)' : 'var(--px-crimson)',
                      }}
                    />
                  </div>
                  <span className="px-mono" style={{ textAlign: 'right', fontSize: 11.5, color: pos ? 'var(--px-emerald)' : 'var(--px-crimson)' }}>
                    {metric === 'tickets' ? `${val > 0 ? '+' : ''}${Math.round(val)} ${vi ? 'vé' : 'tix'}` : fmtSignedM(val)}{' '}
                    <span style={{ color: 'var(--px-text-muted)', fontSize: 10 }}>({Math.round(l.winShare * 100)}%)</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'SO SÁNH CẤU HÌNH: NGÀY × ĐỊA ĐIỂM × GIÁ' : 'BEST SETUP LAB: DATE × VENUE × PRICE'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Hàng nổi bật là cấu hình hiện tại. Bấm "Thử" để nạp ngay vào mô phỏng.'
                : 'The highlighted row matches your active controls. Click "Load" to switch the tile view to that setup.'}
            </p>
          </div>
        </div>

        {setups.length === 0 ? (
          <p className="prj-note">{vi ? 'Chưa có dữ liệu bảng so sánh.' : 'Run the analysis above to populate the comparison table.'}</p>
        ) : (
          <div className="prj-table-wrap">
            <table className="prj-table">
              <thead>
                <tr>
                  <th>{vi ? 'Địa điểm' : 'Venue'}</th>
                  <th>{vi ? 'Ngày diễn' : 'Date'}</th>
                  <th className="num">{vi ? 'Chỉnh giá' : 'Price shift'}</th>
                  <th className="num">{vi ? 'Vé P50 (P10–P90)' : 'Tickets P50 (P10–P90)'}</th>
                  <th className="num">{vi ? 'Số dư P50' : 'Contrib P50'}</th>
                  <th className="num">{vi ? 'Lãi ròng P50' : 'Net P50'}</th>
                  <th className="num">{vi ? 'Tỷ lệ hòa vốn' : 'Break-even'}</th>
                  <th className="num">{vi ? 'Cháy vé' : 'Sold-out'}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {setups.map((s, idx) => {
                  const isCurrent = s.venue === cfg.venue && s.showDate === cfg.showDate && s.priceShiftK === 0;
                  return (
                    <tr key={idx} className={isCurrent ? 'prj-row-active' : undefined}>
                      <td>{cfg.venues[s.venue].label}</td>
                      <td>{pickBi(lang, DATE_LABEL[s.showDate] ?? { en: s.showDate, vi: s.showDate })}</td>
                      <td className="num">{s.priceShiftK === 0 ? '0k' : `${s.priceShiftK > 0 ? '+' : ''}${s.priceShiftK}k`}</td>
                      <td className="num">
                        <strong>{Math.round(s.tickets.p50)}</strong>{' '}
                        <span style={{ color: 'var(--px-text-muted)', fontSize: 10.5 }}>
                          ({Math.round(s.tickets.p10)}–{Math.round(s.tickets.p90)})
                        </span>
                      </td>
                      <td className="num">{fmtSignedM(s.contributionVnd.p50)}</td>
                      <td className="num" style={{ color: s.netVnd === null ? 'var(--px-text-muted)' : s.netVnd.p50 >= 0 ? 'var(--px-emerald)' : 'var(--px-crimson)' }}>
                        {s.netVnd === null ? '—' : fmtSignedM(s.netVnd.p50)}
                      </td>
                      <td className="num" style={{ color: s.breakEvenOdds === null ? 'var(--px-text-muted)' : 'var(--px-text)' }}>
                        {s.breakEvenOdds === null ? '—' : fmtPct(s.breakEvenOdds)}
                      </td>
                      <td className="num">{fmtPct(s.soldOutShare)}</td>
                      <td className="num">
                        <button type="button" className="prj-btn-xs" onClick={() => onApplySetup(s.venue, s.showDate, s.priceShiftK)}>
                          {vi ? 'Thử' : 'Load'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
