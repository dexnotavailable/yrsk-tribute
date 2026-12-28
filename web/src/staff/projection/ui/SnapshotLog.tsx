/*
  Shared team forecast-vs-actual snapshot log backed by Supabase
  `projection_snapshots`. Both Admin and Marketing may save snapshots
  (10/hour server rate limit); only Admin may delete snapshots.
*/
import { useState } from 'react';
import type { ProjectionReceipts, ProjectionSnapshotRow } from '../../../api';
import type { StaffLang } from '../../i18n';
import { scoreSnapshot } from '../calib/accuracy';
import { matchedHistory } from '../calib/receipts';
import { fmtM, fmtPct, vietnamToday } from '../i18n';

type Props = {
  lang: StaffLang;
  snapshots: readonly ProjectionSnapshotRow[];
  receipts: ProjectionReceipts | null;
  asOfDate: string;
  isAdmin: boolean;
  saving: boolean;
  onSave: (label: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
};

const VERDICT_META = {
  no_sales_yet: { cls: 'prj-tag--muted', en: 'NOT SCORED', vi: 'CHƯA ĐỐI CHIẾU' },
  on_track: { cls: 'prj-tag--DATA', en: 'ON TRACK', vi: 'ĐÚNG NHỊP' },
  running_hot: { cls: 'prj-tag--BENCHMARK', en: 'RUNNING HOT', vi: 'VƯỢT DỰ BÁO' },
  running_cold: { cls: 'prj-tag--crimson', en: 'RUNNING COLD', vi: 'THẤP HƠN DỰ BÁO' },
} as const;

export function SnapshotLog({ lang, snapshots, receipts, asOfDate, isAdmin, saving, onSave, onDelete }: Props) {
  const vi = lang === 'vi';
  const [label, setLabel] = useState('');

  const submit = async () => {
    const clean = label.trim();
    if (!clean) return;
    await onSave(clean);
    setLabel('');
  };

  return (
    <section className="prj-panel">
      <div className="prj-panel__head">
        <div>
          <div className="prj-panel__title">{vi ? 'LƯU MỐC DỰ BÁO & ĐỐI CHIẾU THỰC TẾ' : 'FORECAST SNAPSHOTS & ACCURACY TRACKER'}</div>
          <p className="prj-note" style={{ marginTop: 2 }}>
            {vi
              ? 'Chỉ đối chiếu những ngày đã kết thúc sau ngày lưu mốc (giờ Việt Nam). MAPE là sai số trung bình của dự báo giữa, bỏ qua ngày có giá trị thực bằng 0. Tiền vé cần dữ liệu thanh toán đã khớp.'
              : 'Only full Vietnam days after the snapshot count. MAPE measures the median’s average percentage error, skipping zero actuals. Cash scores require matched payments.'}
          </p>
        </div>
        <div className="prj-group">
          <input
            type="text"
            className="prj-text-in"
            style={{ width: 220 }}
            maxLength={80}
            placeholder={vi ? 'VD: Trước mở bán Early Bird…' : 'e.g. Pre-launch Hub baseline…'}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void submit()}
          />
          <button type="button" className="prj-btn-xs prj-btn-xs--emerald" disabled={saving || !label.trim()} onClick={() => void submit()}>
            {saving ? (vi ? 'Đang lưu…' : 'Saving…') : vi ? 'Lưu mốc' : 'Save snapshot'}
          </button>
        </div>
      </div>

      {snapshots.length === 0 ? (
        <p className="prj-note">
          {vi ? 'Chưa có mốc dự báo nào được lưu.' : 'No saved snapshots yet. Save one before opening sales to benchmark accuracy.'}
        </p>
      ) : (
        <div className="prj-table-wrap">
          <table className="prj-table">
            <thead>
              <tr>
                <th>{vi ? 'Tên mốc' : 'Label'}</th>
                <th>{vi ? 'Kịch bản' : 'Scenario'}</th>
                <th className="num">{vi ? 'P50 cuối (P10–P90)' : 'Final P50 (P10–P90)'}</th>
                <th>{vi ? 'Đối chiếu' : 'Verdict'}</th>
                <th className="num">{vi ? 'Vé: MAPE' : 'Tickets: MAPE'}</th>
                <th className="num">{vi ? 'Vé: trong dải' : 'Tickets: inside band'}</th>
                <th className="num">{vi ? 'Tiền vé: MAPE' : 'Cash: MAPE'}</th>
                <th className="num">{vi ? 'Tiền vé: trong dải' : 'Cash: inside band'}</th>
                <th>{vi ? 'Lưu bởi' : 'Saved by'}</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => {
                const p = s.payload as {
                  savedAt?: string;
                  launchDate?: string;
                  p10?: number[];
                  p50?: number[];
                  p90?: number[];
                  cashP10?: number[];
                  cashP50?: number[];
                  cashP90?: number[];
                  venue?: string;
                  showDate?: string;
                  spread?: string;
                  lowestBalanceP10?: number | null;
                  shortOdds?: number | null;
                };
                const nums = (x: unknown): number[] => (Array.isArray(x) ? x.filter((v): v is number => typeof v === 'number') : []);
                const p10 = nums(p.p10);
                const p50 = nums(p.p50);
                const p90 = nums(p.p90);
                const hasCash = Array.isArray(p.cashP50) && p.cashP50.length > 0;
                // A snapshot is scored on its own calendar: sales day N of the forecast is N days after the launch date it was frozen with.
                const snapLaunch = typeof p.launchDate === 'string' ? p.launchDate : '';
                const savedAt = p.savedAt && Number.isFinite(Date.parse(p.savedAt)) ? p.savedAt : s.createdAt;
                const { actual } = matchedHistory(receipts, snapLaunch, asOfDate, p50.length - 1);
                const score = scoreSnapshot(
                  {
                    createdAt: savedAt,
                    launchDate: snapLaunch,
                    p10,
                    p50,
                    p90,
                    ...(hasCash ? { cashP10: nums(p.cashP10), cashP50: nums(p.cashP50), cashP90: nums(p.cashP90) } : {}),
                  },
                  actual,
                );
                const cashFinal = hasCash ? nums(p.cashP50)[nums(p.cashP50).length - 1] : undefined;
                const extras: string[] = [];
                if (cashFinal !== undefined) extras.push(`${vi ? 'tiền vé P50' : 'ticket cash P50'} ${fmtM(cashFinal)}`);
                if (typeof p.lowestBalanceP10 === 'number') extras.push(`${vi ? 'số dư thấp nhất P10' : 'lowest balance P10'} ${fmtM(p.lowestBalanceP10)}`);
                if (typeof p.shortOdds === 'number') extras.push(`${vi ? 'âm quỹ' : 'runs short'} ${fmtPct(p.shortOdds)}`);
                const vm = VERDICT_META[score.verdict];
                const last = Math.max(0, p50.length - 1);
                return (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.label}</strong>
                      <div style={{ fontSize: 10.5, color: 'var(--px-text-muted)' }}>
                        {p.venue ?? '—'}, {p.showDate ?? '—'}, seed {s.seed}
                      </div>
                      {extras.length > 0 && <div style={{ fontSize: 10.5, color: 'var(--px-text-muted)' }}>{extras.join(', ')}</div>}
                    </td>
                    <td className="px-mono" style={{ fontSize: 11 }}>
                      {p.spread === 'range' ? (vi ? 'mọi giả định cùng đổi' : 'all guesses varied') : s.scenario} / {s.priorPreset.replace('_', ' ')}
                    </td>
                    <td className="num">
                      {p50.length > 0 ? (
                        <>
                          <strong>{Math.round(p50[last] ?? 0)}</strong>{' '}
                          <span style={{ color: 'var(--px-text-muted)', fontSize: 10.5 }}>
                            ({Math.round(p10[last] ?? 0)}–{Math.round(p90[last] ?? 0)})
                          </span>
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <span className={`prj-tag ${vm.cls}`}>{vi ? vm.vi : vm.en}</span>
                      {score.daysCompared > 0 && <div className="prj-note">{score.daysCompared} {vi ? 'ngày' : score.daysCompared === 1 ? 'day' : 'days'}</div>}
                    </td>
                    <td className="num">{score.mape === null ? '—' : fmtPct(score.mape, 1)}</td>
                    <td className="num">{score.coverage80 === null ? '—' : fmtPct(score.coverage80)}</td>
                    <td className="num">{score.cashMape === null ? '—' : fmtPct(score.cashMape, 1)}</td>
                    <td className="num">{score.cashCoverage80 === null ? '—' : fmtPct(score.cashCoverage80)}</td>
                    <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                      {s.createdByLabel ?? 'staff'}
                      <div style={{ fontSize: 10, color: 'var(--px-text-muted)' }}>{vietnamToday(Date.parse(savedAt))}</div>
                    </td>
                    {isAdmin && (
                      <td className="num">
                        <button type="button" className="prj-btn-xs prj-btn-xs--crimson" onClick={() => void onDelete(s.id)}>
                          {vi ? 'Xóa' : 'Del'}
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
