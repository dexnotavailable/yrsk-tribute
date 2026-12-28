import { api, isStandIn } from '../../api';
import { useStaffCopy } from '../i18n';
import { accessDenied, intentSignals, percentage, salesSignal } from './wave2';

const ALL_WAVE_2 = '1970-01-01T00:00:00Z';

function optionalFeedError(error: unknown) {
  if (accessDenied(error)) throw error;
  return null;
}

export async function loadHqSurvey() {
  const [summary, preview] = await Promise.all([
    api.staffSurveySummary('wave2', 'clean'),
    isStandIn ? true : api.serverTime().then((time) => time.preview, optionalFeedError),
  ]);
  const loadedAt = new Date().toISOString();
  const capped = summary.recent.length < summary.totalResponses;
  const inputs = !isStandIn && (capped || preview === false)
    ? await api.staffProjectionInputs('wave2', ALL_WAVE_2).catch(optionalFeedError)
    : null;
  const rollup = inputs?.version === summary.version && Date.parse(inputs.since) === 0 ? inputs.survey : undefined;
  return {
    ...summary,
    loadedAt,
    signals: intentSignals(summary, capped ? rollup : undefined),
    sales: salesSignal(isStandIn, preview, inputs?.orders),
  };
}

type Props = {
  snapshot: Awaited<ReturnType<typeof loadHqSurvey>>;
  loadedAt: string;
  stale: boolean;
  onNavigate: (path: string) => void;
};

export function HqSignals({ snapshot, loadedAt, stale, onNavigate }: Props) {
  const tx = useStaffCopy();
  const { signals, sales, totalResponses } = snapshot;
  if (!signals) return null;
  const { size, hanoi, travel, unsure, remote, eligible, firstWeek, later, depends, browsing, answered } = signals;
  const partial = size < totalResponses;
  const missing = size - eligible - remote;

  return (
    <section className="px-panel px-panel--accent-lavender px-insights" aria-labelledby="hq-intent">
      <div className="px-section-head">
        <div>
          <div className="px-section-title" id="hq-intent">
            {tx('Wave 2 · Purchase intent', 'Đợt 2 · Ý định mua vé')}
            {partial && <span className="px-badge px-badge--amber">{tx('Recent only', 'Chỉ mẫu gần nhất')}</span>}
            {stale && <span className="px-badge px-badge--crimson">{tx('Stale', 'Dữ liệu cũ')}</span>}
          </div>
          <div className={partial ? 'px-section-sub px-amber' : 'px-section-sub'}>
            {tx(`${size} of ${totalResponses} clean responses · Loaded ${loadedAt} VN`,
              `${size} / ${totalResponses} phản hồi sạch · Đã tải ${loadedAt} giờ VN`)}
          </div>
        </div>
        <div className="px-toolbar">
          <button type="button" className="px-btn px-btn--ghost" onClick={() => onNavigate('/staff/survey')}>
            {tx('Compare dates', 'So sánh ngày')}
          </button>
          <button type="button" className="px-btn px-btn--lavender" onClick={() => onNavigate('/staff/projection')}>
            {tx('Open simulator', 'Mở mô phỏng')}
          </button>
        </div>
      </div>
      <div className="px-insights__split">
        <div>
          <div className="px-kpi__label">{tx('Hanoi + traveling', 'Ở Hà Nội + từ nơi khác đến')}</div>
          <div className="px-kpi__val px-sky">{size ? hanoi + travel : '—'}</div>
          <div>{tx(`${hanoi} local · ${travel} traveling`, `${hanoi} ở Hà Nội · ${travel} từ nơi khác`)}</div>
          <div>{tx(`${unsure} unsure · ${remote} remote`, `${unsure} chưa chắc · ${remote} không thể đến`)}
            {missing > 0 && tx(` · ${missing} unknown`, ` · ${missing} chưa rõ`)}
          </div>
        </div>
        <div>
          <div className="px-kpi__label">{tx('Would buy in week one', 'Dự định mua tuần đầu')}</div>
          <div className="px-kpi__val px-lavender">
            {percentage(firstWeek, answered)} <small>{firstWeek} / {answered}</small>
          </div>
          <div className="px-meter" aria-hidden="true">
            <div className="px-meter__fill px-meter__fill--lavender" style={{ width: answered ? percentage(firstWeek, answered) : 0 }} />
          </div>
          <div>{tx(`${answered} of ${eligible} answered · Includes unsure, excludes remote`,
            `${answered} / ${eligible} trả lời · Gồm nhóm chưa chắc, loại nhóm không thể đến`)}</div>
          <div>{tx(`${later} later · ${depends} conditional · ${browsing} browsing`,
            `${later} mua sau · ${depends} còn tùy · ${browsing} xem thử`)}</div>
        </div>
        <div>
          <div className="px-kpi__label">{tx('Orders marked paid', 'Đơn ghi nhận đã thanh toán')}</div>
          {sales.mode === 'live' ? (
            <>
              <div className="px-kpi__val px-emerald">{sales.paidOrders}</div>
              <div>{tx(`${sales.validTickets} valid tickets`, `${sales.validTickets} vé hợp lệ`)}</div>
              <div>{tx('May include comps. Check receipts separately.', 'Có thể gồm vé tặng. Đối soát tiền thực thu riêng.')}</div>
            </>
          ) : (
            <>
              <div className="px-section-title px-amber">
                {sales.mode === 'fixture' ? tx('Demo data', 'Dữ liệu mẫu')
                  : sales.mode === 'preview' ? tx('Ticket preview', 'Bán vé thử nghiệm') : tx('Unavailable', 'Chưa có dữ liệu')}
              </div>
              <div>{sales.mode === 'unavailable'
                ? tx('Could not verify live orders.', 'Chưa xác minh được đơn thực tế.')
                : tx('Test tickets are excluded. Intent is not a sale.', 'Không tính vé thử. Ý định mua chưa phải đơn hàng.')}</div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
