/*
  Shared team forecast-vs-actual snapshot log backed by Supabase
  `projection_snapshots`. Both Admin and Marketing may save snapshots
  (10/hour server rate limit); only Admin may delete snapshots.
*/
import { useState } from 'react';
import type { ProjectionSnapshotRow } from '../../../api';
import type { StaffLang } from '../../i18n';
import { scoreSnapshot, type ActualDay } from '../calib/accuracy';
import { fmtPct } from '../i18n';

type Props = {
  lang: StaffLang;
  snapshots: readonly ProjectionSnapshotRow[];
  actualByDay: readonly ActualDay[];
  isAdmin: boolean;
  saving: boolean;
  onSave: (label: string) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
};

const VERDICT_META = {
  no_sales_yet: { cls: 'prj-tag--muted', en: 'NO SALES YET', vi: 'CHƯA BÁN' },
  on_track: { cls: 'prj-tag--DATA', en: 'ON TRACK', vi: 'ĐÚNG NHỊP' },
  running_hot: { cls: 'prj-tag--BENCHMARK', en: 'RUNNING HOT', vi: 'VƯỢT DỰ BÁO' },
  running_cold: { cls: 'prj-tag--crimson', en: 'RUNNING COLD', vi: 'THẤP HƠN DỰ BÁO' },
} as const;

export function SnapshotLog({ lang, snapshots, actualByDay, isAdmin, saving, onSave, onDelete }: Props) {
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
              ? 'Lưu lại dải P10/P50/P90 hôm nay để khi mở bán có thể chấm sai số MAPE và tỷ lệ thực tế rơi trong dải 80%.'
              : 'Freeze today’s P10/P50/P90 curve so live sales automatically score median error (MAPE) and 80% band coverage.'}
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
                <th className="num">MAPE</th>
                <th className="num">{vi ? 'Trong dải 80%' : '80% cov.'}</th>
                <th>{vi ? 'Lưu bởi' : 'Saved by'}</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {snapshots.map((s) => {
                const p = s.payload as { launchDate?: string; p10?: number[]; p50?: number[]; p90?: number[]; venue?: string; showDate?: string };
                const p10 = Array.isArray(p.p10) ? p.p10 : [];
                const p50 = Array.isArray(p.p50) ? p.p50 : [];
                const p90 = Array.isArray(p.p90) ? p.p90 : [];
                const score = scoreSnapshot({ createdAt: s.createdAt, launchDate: p.launchDate ?? '2027-01-09', p10, p50, p90 }, actualByDay);
                const vm = VERDICT_META[score.verdict];
                const last = Math.max(0, p50.length - 1);
                return (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.label}</strong>
                      <div style={{ fontSize: 10.5, color: 'var(--px-text-muted)' }}>
                        {p.venue ?? '—'} · {p.showDate ?? '—'} · seed {s.seed}
                      </div>
                    </td>
                    <td className="px-mono" style={{ fontSize: 11 }}>
                      {s.scenario} / {s.priorPreset.replace('_', ' ')}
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
                    <td><span className={`prj-tag ${vm.cls}`}>{vi ? vm.vi : vm.en}</span></td>
                    <td className="num">{score.mape === null ? '—' : fmtPct(score.mape, 1)}</td>
                    <td className="num">{score.coverage80 === null ? '—' : fmtPct(score.coverage80)}</td>
                    <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                      {s.createdByLabel ?? 'staff'}
                      <div style={{ fontSize: 10, color: 'var(--px-text-muted)' }}>{s.createdAt.slice(0, 10)}</div>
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
