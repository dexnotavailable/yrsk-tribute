/*
  Self-calibration panel (Bayesian conjugate updates with honesty badges:
  unobserved / early / calibrated), k >= 5 suppressed survey-to-order tables,
  and full tagged knobs inspector (DATA / BENCHMARK / ASSUMPTION).
*/
import { useMemo, useState } from 'react';
import type { ProjectionInputs } from '../../../api';
import type { StaffLang } from '../../i18n';
import { farmPosterior, farmScale, halfLifeFromDrop, intentPosteriors, velocityUpdate, type Honesty } from '../calib/posterior';
import { fmtPct } from '../i18n';
import { KNOBS, knobValue } from '../model/priors';
import type { DraftConfig, KnobDef, KnobId, McSummary, Params, PriorPreset, Scenario, SourceTag } from '../model/types';

type Props = {
  lang: StaffLang;
  inputs: ProjectionInputs | null;
  usingFallback: boolean;
  cfg: DraftConfig;
  scenario: Scenario;
  preset: PriorPreset;
  params: Params;
  mc: McSummary;
  onUpdateCfg: (updater: (draft: DraftConfig) => DraftConfig) => void;
};

function honestyClass(h: Honesty): string {
  if (h === 'calibrated') return 'prj-tag--DATA';
  if (h === 'early') return 'prj-tag--ASSUMPTION';
  return 'prj-tag--muted';
}

function honestyLabel(h: Honesty, n: number, vi: boolean): string {
  if (h === 'calibrated') return vi ? `ĐÃ HIỆU CHỈNH (n=${n})` : `CALIBRATED (n=${n})`;
  if (h === 'early') return vi ? `SỚM (n=${n})` : `EARLY (n=${n})`;
  return vi ? 'CHƯA CÓ DỮ LIỆU (n=0)' : 'UNOBSERVED (n=0)';
}

function fmtKnob(val: number, unit: KnobDef['unit']): string {
  if (unit === 'count') return Math.round(val).toLocaleString('en-US');
  if (unit === 'share') return `${(val * 100).toFixed(1)}%`;
  if (unit === 'days') return `${val.toFixed(2)} d`;
  if (unit === 'k') return `${Math.round(val)}k`;
  if (unit === 'pp') return `${val.toFixed(1)} pp`;
  return `${val.toFixed(2)}×`;
}

export function CalibrationPanel({ lang, inputs, usingFallback, cfg, scenario, preset, params, mc, onUpdateCfg }: Props) {
  const vi = lang === 'vi';
  const [filterTag, setFilterTag] = useState<'ALL' | SourceTag>('ALL');
  const [query, setQuery] = useState('');

  const refPost = useMemo(() => {
    const clean = inputs?.referrals.cleanDistinctIpCredits ?? 26;
    const total = inputs?.referrals.totalCredits ?? 43;
    return { post: farmPosterior(clean, total), scale: farmScale(clean, total), clean, total };
  }, [inputs]);

  const obsHalfLife = useMemo(() => {
    if (!inputs) return null;
    return halfLifeFromDrop(inputs.survey.first24hCount, inputs.survey.next24hCount, 24);
  }, [inputs]);

  const salesOpen = (inputs?.orders.paidTickets ?? 0) > 0;
  const intentPost = useMemo(() => {
    const rows = (inputs?.surveyToOrder.byIntent ?? []).map((r) => ({
      bucket: r.bucket,
      surveyedClean: r.surveyedClean ?? 0,
      paidBuyers: r.paidBuyers,
      suppressed: r.suppressed,
    }));
    return intentPosteriors(
      rows,
      {
        first_week: params.pFirstWeek,
        closer_to_date: params.pCloser,
        depends: params.pDepends,
        just_looking: params.pJustLooking,
      },
      salesOpen,
    );
  }, [inputs, params, salesOpen]);

  const velPost = useMemo(() => {
    const obs = inputs?.orders.paidTickets ?? 0;
    const days = inputs?.orders.byDay.length ?? 0;
    const exp = days > 0 ? (mc.curve.p50[Math.min(mc.curve.p50.length - 1, days - 1)] ?? 0) : 0;
    return velocityUpdate(12, obs, exp, days);
  }, [inputs, mc]);

  const visibleKnobs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return KNOBS.filter((k) => {
      if (filterTag !== 'ALL' && k.tag !== filterTag) return false;
      if (!q) return true;
      return k.label.toLowerCase().includes(q) || k.basis.toLowerCase().includes(q) || k.id.toLowerCase().includes(q);
    });
  }, [filterTag, query]);

  const overrideCount = Object.keys(cfg.knobOverrides).length;

  const setKnob = (id: KnobId, val: number) => {
    onUpdateCfg((p) => ({ ...p, knobOverrides: { ...p.knobOverrides, [id]: val } }));
  };

  const clearKnob = (id: KnobId) => {
    onUpdateCfg((p) => {
      const next = { ...p.knobOverrides };
      delete next[id];
      return { ...p, knobOverrides: next };
    });
  };

  return (
    <div className="prj-wrap">
      {usingFallback && (
        <div className="prj-banner">
          <span>
            {vi
              ? 'Chưa đọc được RPC staff_projection_inputs() từ server (đang dùng phân phối tổng hợp dự phòng Đợt 2). Kiểm tra migration 20261211000000_projection_simulator.sql.'
              : 'Could not reach staff_projection_inputs() — running on built-in Wave 2 fallback proportions until the database migration is live.'}
          </span>
        </div>
      )}

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'TỰ HIỆU CHỈNH BAYES (TRƯỚC → SAU DỮ LIỆU)' : 'LIVE CALIBRATION (PRIOR → POSTERIOR)'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Chưa mở bán vé thì mô hình không tự tụt về 0; mỗi dòng ghi rõ số quan sát thật đứng sau.'
                : 'Before ticket launch, zero paid orders stay marked unobserved instead of crushing priors. Every readout shows its real sample size.'}
            </p>
          </div>
          {inputs && (
            <span className="prj-tag prj-tag--DATA">
              W2: {inputs.survey.total} ({inputs.survey.hanoiClean} HN clean · Neff {inputs.survey.kishNeffHanoi.toFixed(0)})
            </span>
          )}
        </div>

        <div className="prj-table-wrap">
          <table className="prj-table">
            <thead>
              <tr>
                <th>{vi ? 'Tín hiệu' : 'Signal'}</th>
                <th>{vi ? 'Nhãn' : 'Source'}</th>
                <th className="num">{vi ? 'Ban đầu' : 'Prior'}</th>
                <th className="num">{vi ? 'Hậu nghiệm' : 'Posterior'}</th>
                <th>{vi ? 'Độ chín' : 'Status'}</th>
                <th>{vi ? 'Ghi chú' : 'Basis'}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{vi ? 'Tỷ lệ referral sạch, khác IP' : 'Clean distinct-IP referral share'}</td>
                <td><span className="prj-tag prj-tag--DATA">DATA</span></td>
                <td className="num">60.0%</td>
                <td className="num">
                  <strong>{fmtPct(refPost.post.mean, 1)}</strong> ({fmtPct(refPost.post.lo)}–{fmtPct(refPost.post.hi)})
                </td>
                <td><span className={`prj-tag ${honestyClass(refPost.post.status)}`}>{honestyLabel(refPost.post.status, refPost.total, vi)}</span></td>
                <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                  {refPost.clean}/{refPost.total} clean (scale {refPost.scale.toFixed(2)}× vs Beta(3,2))
                </td>
              </tr>
              <tr>
                <td>{vi ? 'Chu kỳ bán rã bài đăng MXH' : 'Observed social post half-life'}</td>
                <td><span className="prj-tag prj-tag--DATA">DATA</span></td>
                <td className="num">{params.halfLifeSocial.toFixed(2)} d</td>
                <td className="num">{obsHalfLife !== null ? `${obsHalfLife.toFixed(2)} d` : '—'}</td>
                <td>
                  <span className={`prj-tag ${inputs && inputs.survey.first24hCount >= 30 ? 'prj-tag--DATA' : 'prj-tag--muted'}`}>
                    {inputs ? `${inputs.survey.first24hCount} → ${inputs.survey.next24hCount}` : '—'}
                  </span>
                </td>
                <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                  {vi ? 'Số bài 24h đầu so với 24h kế tiếp' : 'First 24h vs next 24h submissions'}
                </td>
              </tr>
              <tr>
                <td>{vi ? 'Tốc độ bán vé thực tế / dự báo' : 'Sales pace multiplier (Gamma)'}</td>
                <td><span className="prj-tag prj-tag--ASSUMPTION">ASSUMPTION</span></td>
                <td className="num">1.00×</td>
                <td className="num">{velPost.mean.toFixed(2)}×</td>
                <td><span className={`prj-tag ${honestyClass(velPost.status)}`}>{honestyLabel(velPost.status, inputs?.orders.paidTickets ?? 0, vi)}</span></td>
                <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                  {salesOpen ? `${inputs?.orders.paidTickets} paid / ${inputs?.orders.byDay.length} days` : vi ? 'Chờ ngày mở bán vé' : 'Awaiting first paid order'}
                </td>
              </tr>
              {(['first_week', 'closer_to_date', 'depends', 'just_looking'] as const).map((bucket) => {
                const bp = intentPost[bucket];
                return (
                  <tr key={bucket}>
                    <td className="px-mono" style={{ fontSize: 11.5 }}>intent:{bucket}</td>
                    <td><span className="prj-tag prj-tag--ASSUMPTION">ASSUMPTION</span></td>
                    <td className="num">
                      {fmtPct(
                        bucket === 'first_week'
                          ? params.pFirstWeek
                          : bucket === 'closer_to_date'
                            ? params.pCloser
                            : bucket === 'depends'
                              ? params.pDepends
                              : params.pJustLooking,
                        1,
                      )}
                    </td>
                    <td className="num">{bp ? fmtPct(bp.mean, 1) : '—'}</td>
                    <td>
                      <span className={`prj-tag ${bp ? honestyClass(bp.status) : 'prj-tag--muted'}`}>
                        {bp ? honestyLabel(bp.status, bp.n, vi) : '—'}
                      </span>
                    </td>
                    <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                      {bp?.skipped === 'suppressed'
                        ? vi
                          ? 'Ẩn vì <5 người (chống lộ danh tính)'
                          : 'Skipped (<5 cell suppressed)'
                        : bp?.skipped === 'not_on_sale'
                          ? vi
                            ? 'Chưa mở bán — giữ nguyên prior'
                            : 'Not on sale yet — prior kept'
                          : `${bp?.n ?? 0} surveyed linked`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {inputs && (
        <div className="prj-two-col">
          {[
            { title: vi ? 'KHẢO SÁT → ĐƠN HÀNG (THEO Ý ĐỊNH)' : 'SURVEY → PAID BUYERS (BY INTENT)', rows: inputs.surveyToOrder.byIntent, sup: inputs.surveyToOrder.suppressedIntentPaidTotal },
            { title: vi ? 'KHẢO SÁT → ĐƠN HÀNG (THEO KHU VỰC)' : 'SURVEY → PAID BUYERS (BY AREA)', rows: inputs.surveyToOrder.byArea, sup: inputs.surveyToOrder.suppressedAreaPaidTotal },
          ].map((tbl) => (
            <section key={tbl.title} className="prj-panel">
              <div className="prj-panel__head">
                <span className="prj-panel__title">{tbl.title}</span>
                <span className="prj-tag prj-tag--muted">k ≥ {inputs.surveyToOrder.minCellSize}</span>
              </div>
              <table className="prj-table">
                <thead>
                  <tr>
                    <th>{vi ? 'Nhóm' : 'Bucket'}</th>
                    <th className="num">{vi ? 'Khảo sát sạch' : 'Clean surveyed'}</th>
                    <th className="num">{vi ? 'Đã mua vé' : 'Paid buyers'}</th>
                  </tr>
                </thead>
                <tbody>
                  {tbl.rows.map((r) => (
                    <tr key={r.bucket}>
                      <td className="px-mono" style={{ fontSize: 11.5 }}>{r.bucket}</td>
                      <td className="num">{r.surveyedClean === null ? '<5 suppressed' : r.surveyedClean}</td>
                      <td className="num" style={{ color: r.suppressed ? 'var(--px-amber)' : 'var(--px-text)' }}>
                        {r.paidBuyers === null ? '<5 suppressed' : r.paidBuyers}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {tbl.sup !== null && tbl.sup > 0 && (
                <p className="prj-note" style={{ fontSize: 11 }}>
                  {vi ? `Tổng người mua thuộc các ô bị ẩn: ${tbl.sup}` : `Combined paid buyers in suppressed cells: ${tbl.sup}`}
                </p>
              )}
            </section>
          ))}
        </div>
      )}

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? `TẤT CẢ THAM SỐ (${KNOBS.length} KNOBS)` : `ALL MODEL PARAMETERS (${KNOBS.length} KNOBS)`}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Mọi con số đều gắn nhãn nguồn: DATA (số đo của mình), BENCHMARK (tham chiếu ngoài), ASSUMPTION (giả định).'
                : 'Every input carries a source tag: DATA (our own numbers), BENCHMARK (outside reference), or ASSUMPTION (editable guess).'}
            </p>
          </div>
          <div className="prj-group">
            <div className="prj-seg">
              {(['ALL', 'DATA', 'BENCHMARK', 'ASSUMPTION'] as const).map((t) => (
                <button key={t} type="button" className={`prj-seg__btn ${filterTag === t ? 'prj-seg__btn--active' : ''}`} onClick={() => setFilterTag(t)}>
                  {t}
                </button>
              ))}
            </div>
            <input
              type="search"
              className="prj-text-in"
              style={{ width: 168 }}
              placeholder={vi ? 'Tìm tham số…' : 'Filter knobs…'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {overrideCount > 0 && (
              <button type="button" className="prj-btn-xs prj-btn-xs--crimson" onClick={() => onUpdateCfg((p) => ({ ...p, knobOverrides: {} }))}>
                {vi ? `Đặt lại ${overrideCount} mục` : `Reset ${overrideCount} edits`}
              </button>
            )}
          </div>
        </div>

        <div className="prj-knob-list">
          {visibleKnobs.map((def) => {
            const baseVal = knobValue(def, scenario, preset);
            const curVal = params[def.id];
            const edited = cfg.knobOverrides[def.id] !== undefined;
            const step = def.unit === 'count' ? 100 : def.unit === 'k' ? 5 : def.unit === 'pp' ? 0.5 : def.unit === 'days' ? 0.05 : 0.01;
            return (
              <div key={def.id} className={`prj-knob-card ${edited ? 'prj-knob-card--edited' : ''}`} title={def.basis}>
                <div className="prj-group" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                  <span style={{ fontSize: 12, fontWeight: 600 }}>{def.label}</span>
                  <span className={`prj-tag prj-tag--${def.tag}`}>{def.tag}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--px-text-muted)' }}>{def.basis}</div>
                <div className="prj-group" style={{ justifyContent: 'space-between', marginTop: 2 }}>
                  <span className="px-mono" style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                    {fmtKnob(curVal, def.unit)}
                    {edited ? ` (${vi ? 'gốc' : 'base'} ${fmtKnob(baseVal, def.unit)})` : ''}
                  </span>
                  <div className="prj-group">
                    <input
                      type="number"
                      step={step}
                      min={0}
                      className="prj-num-in prj-num-in--sm"
                      style={{ width: 78 }}
                      value={Number(curVal.toFixed(4))}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n >= 0) setKnob(def.id, n);
                      }}
                    />
                    {edited && (
                      <button type="button" className="prj-btn-xs" onClick={() => clearKnob(def.id)}>
                        ↺
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
