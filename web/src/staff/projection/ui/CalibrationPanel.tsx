/*
  Calibration panel: what the live data says about a few guesses (with an
  honesty badge: unobserved / early / calibrated), how the friend and referral
  strengths landed on this crowd, the k >= 5 suppressed survey-to-order tables,
  every editable guess with its source tag (DATA / BENCHMARK / ASSUMPTION),
  and the fixed numbers that are not sliders. Survey answer -> ticket is
  compared like for like in the Reality check tab.
*/
import { useMemo, useState } from 'react';
import type { ProjectionInputs } from '../../../api';
import type { StaffLang } from '../../i18n';
import type { ActualPoint } from '../calib/nowcast';
import { farmPosterior, farmScale, halfLifeFromDrop, velocityUpdate, type Honesty } from '../calib/posterior';
import { fmtKnob, fmtPct } from '../i18n';
import { FIXED_ASSUMPTIONS, KNOBS, knobValue } from '../model/priors';
import type { DraftConfig, KnobId, McSummary, Params, PriorPreset, Scenario, SourceTag } from '../model/types';

type Props = {
  lang: StaffLang;
  inputs: ProjectionInputs | null;
  usingFallback: boolean;
  cfg: DraftConfig;
  scenario: Scenario;
  preset: PriorPreset;
  params: Params;
  mc: McSummary;
  /** Sales have opened and at least one paid ticket is on record. */
  salesOpen: boolean;
  lastFinished?: ActualPoint;
  onOpenReality: () => void;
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

export function CalibrationPanel({ lang, inputs, usingFallback, cfg, scenario, preset, params, mc, salesOpen, lastFinished, onOpenReality, onUpdateCfg }: Props) {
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

  const velPost = useMemo(() => {
    const obs = lastFinished?.cumTickets ?? 0;
    const days = lastFinished ? lastFinished.day + 1 : 0;
    const exp = days > 0 ? (mc.curve.p50[Math.min(mc.curve.p50.length - 1, days - 1)] ?? 0) : 0;
    return velocityUpdate(12, obs, exp, days);
  }, [lastFinished, mc]);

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
                <td className="num">{lastFinished ? `${velPost.mean.toFixed(2)}×` : '—'}</td>
                <td><span className={`prj-tag ${honestyClass(velPost.status)}`}>{honestyLabel(velPost.status, lastFinished?.cumTickets ?? 0, vi)}</span></td>
                <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                  {lastFinished
                    ? vi ? `${lastFinished.cumTickets} vé / ${lastFinished.day + 1} ngày đã hết` : `${lastFinished.cumTickets} tickets / ${lastFinished.day + 1} full days`
                    : vi ? 'Chờ dữ liệu trọn ngày' : 'Awaiting completed-day data'}
                </td>
              </tr>
              <tr>
                <td>{vi ? 'Câu trả lời khảo sát → vé' : 'Survey answer → ticket'}</td>
                <td><span className="prj-tag prj-tag--ASSUMPTION">ASSUMPTION</span></td>
                <td className="num" colSpan={2}>
                  {fmtPct(params.pFirstWeek)} / {fmtPct(params.pCloser)} / {fmtPct(params.pDepends)} / {fmtPct(params.pJustLooking)}
                </td>
                <td>
                  <span className="prj-tag prj-tag--muted">{vi ? 'CHỈ THAM KHẢO' : 'CONTEXT ONLY'}</span>
                </td>
                <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>
                  {vi ? 'Ý định tự khai, không phải số đơn đã trả tiền. ' : 'Self-reported intent, not paid orders. '}
                  <button type="button" className="prj-btn-xs" onClick={onOpenReality}>
                    {vi ? 'Mở đối chiếu thực tế' : 'Open the reality check'}
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'RỦ BẠN VÀ GIỚI THIỆU: MỤC TIÊU SO VỚI ĐẠT ĐƯỢC' : 'FRIENDS AND REFERRALS: TARGET AGAINST ACHIEVED'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Trước mỗi lô, mô hình chạy thử trên chính đám đông này và chỉnh lực rủ bạn cùng lực giới thiệu cho tới khi khớp hai giả định dưới đây.'
                : 'Before each batch the model runs pilots on this exact crowd and tunes how strongly friends join and referrals land until the two guesses below are met.'}
            </p>
          </div>
          {mc.coupling && (
            <span className={`prj-tag ${mc.coupling.capped ? 'prj-tag--crimson' : 'prj-tag--DATA'}`}>
              {mc.coupling.capped ? (vi ? 'CHẠM TRẦN' : 'CAPPED') : vi ? 'ĐÃ CHỈNH' : 'TUNED'}
            </span>
          )}
        </div>
        {!mc.coupling ? (
          <p className="prj-note">{vi ? 'Lô này chưa có số liệu chỉnh.' : 'This batch carries no tuning readout.'}</p>
        ) : (
          <>
            <div className="prj-table-wrap">
              <table className="prj-table">
                <thead>
                  <tr>
                    <th>{vi ? 'Chỉ số' : 'Reading'}</th>
                    <th className="num">{vi ? 'Mục tiêu (giả định)' : 'Target (the guess)'}</th>
                    <th className="num">{vi ? 'Đạt được' : 'Achieved'}</th>
                    <th className="num">{vi ? 'Lực sau khi chỉnh' : 'Strength after tuning'}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{vi ? 'Số vé mỗi nhóm mua' : 'Tickets per buying group'}</td>
                    <td className="num">{mc.coupling.targetRatio.toFixed(2)}</td>
                    <td className="num" style={{ color: mc.coupling.capped ? 'var(--px-crimson)' : undefined }}>
                      <strong>{mc.coupling.achievedRatio.toFixed(2)}</strong>
                    </td>
                    <td className="num">
                      {vi ? 'bạn mua theo' : 'a friend joins'} {fmtPct(mc.coupling.pJoin, 1)}
                    </td>
                  </tr>
                  <tr>
                    <td>{vi ? 'Số nhóm đến từ giới thiệu, trên mỗi nhóm mua' : 'Referral groups per buying group'}</td>
                    <td className="num">{mc.coupling.targetK.toFixed(3)}</td>
                    <td className="num">
                      <strong>{mc.coupling.achievedK.toFixed(3)}</strong>
                    </td>
                    <td className="num">
                      {vi ? 'hệ số' : 'scale'} {mc.coupling.refBoost.toFixed(2)}×
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            {mc.coupling.capped && (
              <p className="prj-note">
                {vi
                  ? 'Chạm trần: mọi người bạn của người mua đều đã mua theo mà số vé mỗi nhóm vẫn chưa tới mục tiêu. Đám đông này không đủ cặp bạn để đạt con số đó, nên kết quả dùng mức đạt được.'
                  : 'Capped: every friend of a buyer already joins and tickets per group is still under the target. This crowd does not hold enough friend pairs to reach it, so the results use the achieved figure.'}
              </p>
            )}
          </>
        )}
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
              <p className="prj-note">
                {vi ? 'Trạng thái đơn, có thể gồm vé tặng và hôm nay. Không dùng để chấm dự báo.' : 'Order status may include comps and today’s orders. Not used for scoring.'}
              </p>
              <table className="prj-table">
                <thead>
                  <tr>
                    <th>{vi ? 'Nhóm' : 'Bucket'}</th>
                    <th className="num">{vi ? 'Khảo sát sạch' : 'Clean surveyed'}</th>
                    <th className="num">{vi ? 'Có đơn đã thanh toán' : 'Paid order status'}</th>
                  </tr>
                </thead>
                <tbody>
                  {tbl.rows.map((r) => (
                    <tr key={r.bucket}>
                      <td className="px-mono" style={{ fontSize: 11.5 }}>{r.bucket}</td>
                      <td className="num">{r.surveyedClean === null ? (vi ? 'ẩn (dưới 5)' : '<5 suppressed') : r.surveyedClean}</td>
                      <td className="num" style={{ color: !salesOpen ? 'var(--px-text-dim)' : r.suppressed ? 'var(--px-amber)' : 'var(--px-text)' }}>
                        {!salesOpen ? '—' : r.suppressed || r.paidBuyers === null ? (vi ? 'ẩn' : 'suppressed') : r.paidBuyers}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {salesOpen && tbl.sup !== null && tbl.sup > 0 && (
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

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? `CON SỐ CỐ ĐỊNH TRONG MÔ HÌNH (${FIXED_ASSUMPTIONS.length})` : `FIXED NUMBERS IN THE ENGINE (${FIXED_ASSUMPTIONS.length})`}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Những con số mô hình dùng nhưng không có ô chỉnh ở trên. Liệt kê ra để không có gì bị giấu.'
                : 'Numbers the engine uses that have no control above. Listed so nothing is hidden.'}
            </p>
          </div>
        </div>
        <div className="prj-table-wrap">
          <table className="prj-table">
            <thead>
              <tr>
                <th>{vi ? 'Con số' : 'What'}</th>
                <th>{vi ? 'Nhãn' : 'Source'}</th>
                <th>{vi ? 'Giá trị' : 'Value'}</th>
                <th>{vi ? 'Cơ sở' : 'Basis'}</th>
              </tr>
            </thead>
            <tbody>
              {FIXED_ASSUMPTIONS.map((a) => (
                <tr key={a.id}>
                  <td>{a.label}</td>
                  <td><span className={`prj-tag prj-tag--${a.tag}`}>{a.tag}</span></td>
                  <td className="px-mono" style={{ fontSize: 11.5 }}>{a.value}</td>
                  <td style={{ fontSize: 11, color: 'var(--px-text-dim)' }}>{a.basis}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
