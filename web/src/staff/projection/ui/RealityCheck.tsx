/*
  Reality check. Lines the real numbers up against the simulated worlds:
    1. where today's real ticket count sits among the worlds, and what the
       rest of the campaign looks like from the worlds that match it;
    2. the dates the forecast is held to (day 1, week 1, ... show day);
    3. the launch push against the one real push we have measured;
    4. survey answer -> ticket, like for like.

  Before sales open every part reads "not on sale yet". Zero sold before the
  doors open is not evidence of anything.
*/
import type { ProjectionInputs } from '../../../api';
import type { StaffLang } from '../../i18n';
import { checkpoints, impliedPushVisits, MIN_MATCHED_WORLDS, type ActualPoint, type Checkpoint, type Nowcast } from '../calib/nowcast';
import { fmtInt, fmtM, fmtPct } from '../i18n';
import { shortDate } from '../model/calendar';
import type { DraftConfig, McSummary, Quantiles } from '../model/types';

type Props = {
  lang: StaffLang;
  /** The draft the batch ran on. */
  cfg: DraftConfig;
  mc: McSummary;
  inputs: ProjectionInputs | null;
  nowcast: Nowcast | null;
  actual: readonly ActualPoint[];
  /** Today's sales day on the Vietnam calendar (negative before sales open). */
  today: number;
  salesOpen: boolean;
  costsEntered: boolean;
};

const INTENT_ORDER = ['first_week', 'closer_to_date', 'depends', 'just_looking'] as const;

const INTENT_LABEL: Record<string, { en: string; vi: string }> = {
  first_week: { en: 'Buy in the first week', vi: 'Mua ngay tuần đầu' },
  closer_to_date: { en: 'Buy closer to the date', vi: 'Mua gần ngày diễn' },
  depends: { en: 'Depends', vi: 'Còn tùy' },
  just_looking: { en: 'Just looking', vi: 'Chỉ xem thử' },
};

const CHECKPOINT_LABEL: Record<Checkpoint['kind'], { en: string; vi: string }> = {
  day1: { en: 'End of day 1', vi: 'Hết ngày 1' },
  week1: { en: 'End of week 1', vi: 'Hết tuần 1' },
  week3: { en: 'End of week 3', vi: 'Hết tuần 3' },
  day45: { en: 'Day 45', vi: 'Ngày 45' },
  day77: { en: 'Day 77', vi: 'Ngày 77' },
  eve: { en: 'Eve of the show', vi: 'Đêm trước show' },
  show: { en: 'Show day', vi: 'Ngày diễn' },
};

const VERDICT = {
  below: { cls: 'prj-tag--crimson', en: 'BELOW THE RANGE', vi: 'DƯỚI DẢI' },
  inside: { cls: 'prj-tag--DATA', en: 'INSIDE THE RANGE', vi: 'TRONG DẢI' },
  above: { cls: 'prj-tag--BENCHMARK', en: 'ABOVE THE RANGE', vi: 'TRÊN DẢI' },
} as const;

const q = (x: Quantiles, f: (n: number) => string) => (
  <>
    <strong>{f(x.p50)}</strong> <span className="prj-dim">({f(x.p10)} / {f(x.p90)})</span>
  </>
);

export function RealityCheck({ lang, cfg, mc, inputs, nowcast, actual, today, salesOpen, costsEntered }: Props) {
  const vi = lang === 'vi';
  const showDay = Math.max(1, mc.salesDays - 1);
  const launchLabel = shortDate(0, cfg.launchDate);
  const now = nowcast && nowcast.status === 'ok' && salesOpen ? nowcast : null;
  const points = checkpoints(mc, actual, salesOpen ? today : -1);

  const trackedVisits = (inputs?.linksByPlatform ?? []).reduce((s, l) => s + l.visits, 0);
  const trackedCompletes = (inputs?.linksByPlatform ?? []).reduce((s, l) => s + l.completes, 0);
  const implied = inputs ? impliedPushVisits(inputs.survey.total, trackedVisits, trackedCompletes) : null;

  // The first sales day is still running: nothing is judged until a full day is behind us.
  const firstDayRunning = salesOpen && today === 0;
  const modelDay = now?.day ?? showDay;

  return (
    <div className="prj-wrap">
      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'THỰC TẾ ĐANG NẰM Ở ĐÂU TRONG CÁC THẾ GIỚI' : 'WHERE REALITY SITS AMONG THE WORLDS'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'So số vé thật với số vé mô phỏng trong cùng ngày bán, rồi đọc lại phần còn lại của chiến dịch từ những thế giới giống thực tế.'
                : 'Compares the real ticket count with the simulated count on the same sales day, then re-reads the rest of the campaign from the worlds that look like what happened.'}
            </p>
          </div>
          {now && <span className={`prj-tag ${VERDICT[now.verdict].cls}`}>{vi ? VERDICT[now.verdict].vi : VERDICT[now.verdict].en}</span>}
        </div>

        {!now && (
          <div className="prj-banner prj-banner--sky">
            <span>
              {today < 0
                ? vi ? `Dự kiến mở bán ${launchLabel}. Trước ngày đó, chưa thể đánh giá doanh số.` : `Draft sales start: ${launchLabel}. No sales score before then.`
                : firstDayRunning
                  ? vi ? 'Chờ hết ngày mở bán để đối chiếu.' : 'Waiting for the first full sales day to close.'
                  : vi ? 'Chưa có ngày trọn vẹn đã đối soát. Chỉ Admin mới xem được số thật. Không coi dữ liệu thiếu hay đơn thử là doanh số bằng 0.' : 'No verified full days available. Matched payments are admin-only. Missing or preview data is not zero sales.'}
            </span>
          </div>
        )}

        {now && (
          <>
            <p className="prj-reality-line">
              {vi ? (
                <>
                  Hết ngày bán thứ {now.day + 1} ({shortDate(now.day, cfg.launchDate)}): đã bán <strong>{fmtInt(now.actualTickets)}</strong> vé. Mô hình chờ{' '}
                  {fmtInt(now.modelTickets.p10)} đến {fmtInt(now.modelTickets.p90)} vé tính đến hết ngày đó (giữa {fmtInt(now.modelTickets.p50)}).{' '}
                  <strong>{fmtPct(now.percentile)}</strong> số thế giới bán ít hơn thực tế tính đến lúc đó.
                </>
              ) : (
                <>
                  End of sales day {now.day + 1} ({shortDate(now.day, cfg.launchDate)}): <strong>{fmtInt(now.actualTickets)}</strong> tickets sold. The model had{' '}
                  {fmtInt(now.modelTickets.p10)} to {fmtInt(now.modelTickets.p90)} by the end of that day (median {fmtInt(now.modelTickets.p50)}).{' '}
                  <strong>{fmtPct(now.percentile)}</strong> of the worlds had sold less than reality by then.
                </>
              )}
            </p>
            <p className="prj-note">
              {now.method === 'matched_worlds'
                ? vi ? `Ưu tiên kịch bản có số vé gần thực tế (khoảng ${now.matched}/${now.worlds}).` : `Weighted toward similar ticket counts (about ${now.matched}/${now.worlds} runs).`
                : vi ? `Dưới ${MIN_MATCHED_WORLDS} kịch bản tương đồng. Ước tính thô theo nhịp bán, giới hạn theo sức chứa.` : `Fewer than ${MIN_MATCHED_WORLDS} similar runs. Rough pace estimate, limited by capacity.`}{' '}
              {now.actualCashVnd !== null
                ? vi
                  ? `Chuyển khoản đã khớp: ${fmtM(now.actualCashVnd)}, sau giảm giá, trước hoàn tiền và phí. Merch và chi phí vẫn là giả định.`
                  : `Matched payments: ${fmtM(now.actualCashVnd)}, after discounts, before refunds and fees. Merch and costs remain simulated.`
                : vi ? 'Chưa biết số thu đã đối soát. Chỉ hiển thị dòng tiền mô phỏng.' : 'Matched receipts unknown. Cash figures are simulation only.'}
            </p>
            <div className="prj-table-wrap">
              <table className="prj-table">
                <thead>
                  <tr>
                    <th>{vi ? 'Chỉ số' : 'Reading'}</th>
                    <th className="num">{vi ? 'Trước khi nhìn thực tế, P50 (P10 / P90)' : 'Before looking at reality, P50 (P10 / P90)'}</th>
                    <th className="num">{vi ? 'Đọc lại theo thực tế, P50 (P10 / P90)' : 'Re-read from reality, P50 (P10 / P90)'}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{vi ? 'Vé bán đến ngày diễn' : 'Tickets by show day'}</td>
                    <td className="num">{q(mc.paidTickets, fmtInt)}</td>
                    <td className="num">{q(now.finalTickets, fmtInt)}</td>
                  </tr>
                  <tr>
                    <td>{vi ? 'Tiền vé đến ngày diễn' : 'Ticket cash by show day'}</td>
                    <td className="num">{q({ p10: mc.cashCurve.p10[showDay] ?? 0, p50: mc.cashCurve.p50[showDay] ?? 0, p90: mc.cashCurve.p90[showDay] ?? 0 }, fmtM)}</td>
                    <td className="num">{now.actualCashVnd === null ? '—' : q(now.finalTicketCashVnd, fmtM)}</td>
                  </tr>
                  {costsEntered ? (
                    <>
                      <tr>
                        <td>{vi ? 'Số dư thấp nhất (đọc lại: từ hôm nay)' : 'Lowest balance (re-read: from today on)'}</td>
                        <td className="num">{q(mc.runway.lowestBalance, fmtM)}</td>
                        <td className="num">{now.actualCashVnd === null ? '—' : q(now.lowestBalance, fmtM)}</td>
                      </tr>
                      <tr>
                        <td>{vi ? 'Khả năng số dư xuống dưới 0' : 'Chance the balance dips below zero'}</td>
                        <td className="num">{fmtPct(mc.runway.shortOdds)}</td>
                        <td className="num" style={{ color: now.shortOdds >= 0.1 ? 'var(--px-crimson)' : undefined }}>
                          <strong>{now.actualCashVnd === null ? '—' : fmtPct(now.shortOdds)}</strong>
                        </td>
                      </tr>
                      <tr>
                        <td>{vi ? 'Sau show, đã trả hết' : 'After the show, every bill paid'}</td>
                        <td className="num">{q(mc.runway.endBalance, fmtM)}</td>
                        <td className="num">{now.actualCashVnd === null ? '—' : q(now.endBalance, fmtM)}</td>
                      </tr>
                    </>
                  ) : (
                    <tr>
                      <td colSpan={3} className="prj-dim">
                        {vi
                          ? 'Số dư và khả năng âm quỹ chưa đọc được: hãy nhập quỹ và hóa đơn ở phần Dòng tiền.'
                          : 'Balance and short odds cannot be read yet: enter the float and the bills in the cash runway.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {costsEntered && cfg.cash.floatVnd === null && (
              <p className="prj-note" style={{ fontSize: 11.5 }}>
                {vi
                  ? 'Chưa nhập quỹ ban đầu: các số dư trong bảng đang tính quỹ là 0 ₫, tức chỉ là tiền về trừ hóa đơn.'
                  : 'Float not entered: the balances in this table count it as 0 ₫, so they are money in minus bills only.'}
              </p>
            )}
          </>
        )}
      </section>

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'CÁC MỐC ĐỐI CHIẾU' : 'DATES THE FORECAST IS HELD TO'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Mỗi dòng tự điền số thật khi ngày đó đã qua. Lưu một mốc dự báo trước khi mở bán để có thứ mà đối chiếu.'
                : 'Each row fills in the real count once that day is behind us. Save a snapshot before sales open so there is something to hold it against.'}
            </p>
          </div>
        </div>
        <div className="prj-table-wrap">
          <table className="prj-table">
            <thead>
              <tr>
                <th>{vi ? 'Mốc' : 'Checkpoint'}</th>
                <th>{vi ? 'Ngày' : 'Date'}</th>
                <th className="num">{vi ? 'Vé, P50 (P10 / P90)' : 'Tickets, P50 (P10 / P90)'}</th>
                <th className="num">{vi ? 'Tiền vé, P50 (P10 / P90)' : 'Ticket cash, P50 (P10 / P90)'}</th>
                <th className="num">{vi ? 'Thật' : 'Real'}</th>
                <th>{vi ? 'Kết quả' : 'Verdict'}</th>
              </tr>
            </thead>
            <tbody>
              {points.map((c) => (
                <tr key={c.kind}>
                  <td>{vi ? CHECKPOINT_LABEL[c.kind].vi : CHECKPOINT_LABEL[c.kind].en}</td>
                  <td className="px-mono">{shortDate(c.day, cfg.launchDate)}</td>
                  <td className="num">{q(c.tickets, fmtInt)}</td>
                  <td className="num">{q(c.ticketCashVnd, fmtM)}</td>
                  <td className="num">{c.actualTickets === null ? '—' : <strong>{fmtInt(c.actualTickets)}</strong>}</td>
                  <td>
                    {c.verdict === null ? (
                      <span className="prj-tag prj-tag--muted">{today < 0 ? (vi ? 'CHƯA MỞ BÁN' : 'NOT ON SALE YET') : vi ? 'CHƯA TỚI' : 'NOT REACHED YET'}</span>
                    ) : (
                      <span className={`prj-tag ${VERDICT[c.verdict].cls}`}>{vi ? VERDICT[c.verdict].vi : VERDICT[c.verdict].en}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="prj-two-col">
        <section className="prj-panel">
          <div className="prj-panel__head">
            <span className="prj-panel__title">{vi ? 'LƯỢT VÀO WEB 3 NGÀY ĐẦU' : 'SITE VISITORS IN THE FIRST 3 DAYS'}</span>
          </div>
          <table className="prj-table">
            <tbody>
              <tr>
                <td>{vi ? 'Mô hình, 3 ngày đầu mở bán' : 'Model, first 3 days on sale'}</td>
                <td className="num">{q(mc.launchVisitors, fmtInt)}</td>
              </tr>
              <tr>
                <td>{vi ? 'Đợt đẩy thật duy nhất đã đo (khảo sát Đợt 2)' : 'The one real push measured (Wave 2 survey)'}</td>
                <td className="num">
                  {implied === null ? '—' : <strong>≈ {fmtInt(implied)}</strong>}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="prj-note" style={{ fontSize: 11.5 }}>
            {implied === null
              ? vi
                ? 'Link theo dõi còn quá mỏng để suy ra lượt vào (cần ít nhất 30 lượt vào và 10 lượt hoàn thành).'
                : 'The tracked links are too thin to say (it needs at least 30 visits and 10 finished answers).'
              : vi
                ? `Suy ra từ ${fmtInt(inputs?.survey.total ?? 0)} câu trả lời và tỷ lệ hoàn thành của link theo dõi (${fmtInt(trackedCompletes)} trên ${fmtInt(trackedVisits)} lượt vào).`
                : `Worked out from ${fmtInt(inputs?.survey.total ?? 0)} answers and the finish rate on tracked links (${fmtInt(trackedCompletes)} of ${fmtInt(trackedVisits)} visits).`}{' '}
            {vi
              ? 'Đợt đẩy thật là một khảo sát có tặng coupon, không phải bán vé, nên đây chỉ là mốc so về độ phủ, không phải phép so ngang hàng.'
              : 'The real push was a survey with a coupon, not a ticket sale, so this is an anchor for reach, not a like-for-like test.'}
          </p>
        </section>

        <section className="prj-panel">
          <div className="prj-panel__head">
            <span className="prj-panel__title">{vi ? 'CÂU TRẢ LỜI KHẢO SÁT → VÉ' : 'SURVEY ANSWER → TICKET'}</span>
            {inputs && <span className="prj-tag prj-tag--muted">k ≥ {inputs.surveyToOrder.minCellSize}</span>}
          </div>
          {!inputs ? (
            <p className="prj-note">{vi ? 'Chưa đọc được bảng khảo sát → đơn hàng từ server.' : 'The survey → order table could not be read from the server.'}</p>
          ) : (
            <>
              <div className="prj-table-wrap">
                <table className="prj-table">
                  <thead>
                    <tr>
                      <th>{vi ? 'Trả lời' : 'Answer'}</th>
                      <th className="num">{vi ? 'Phản hồi sạch' : 'Clean responses'}</th>
                      <th className="num">{vi ? 'Người mua mô phỏng' : 'Simulated buyers'} · {shortDate(modelDay, cfg.launchDate)}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {INTENT_ORDER.map((bucket, index) => {
                      const counts = inputs.surveyToOrder.byIntent.find(row => row.bucket === bucket);
                      const curve = mc.intentPaidCurve[index];
                      const label = INTENT_LABEL[bucket];
                      return (
                        <tr key={bucket}>
                          <td>{label ? (vi ? label.vi : label.en) : bucket}</td>
                          <td className="num">{counts?.surveyedClean == null ? '—' : fmtInt(counts.surveyedClean)}</td>
                          <td className="num">
                            {(curve?.mean[modelDay] ?? 0).toFixed(1)} ({fmtInt(curve?.p10[modelDay] ?? 0)} / {fmtInt(curve?.p90[modelDay] ?? 0)})
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="prj-note">
                {vi
                  ? 'Trung bình (P10 / P90) cho phản hồi đã đăng nhập, có thể đến, trọng số dương, tối đa 2.000 mẫu. Trọng số không xác nhận phản hồi sạch. Phản hồi sạch có thể ẩn danh và số đơn gộp gồm cả hôm nay. Không dùng hai nhóm khác nhau để chấm tỷ lệ mua.'
                  : 'Mean (P10 / P90) for signed-in, non-remote rows with positive weight from a sample capped at 2,000. Weight does not certify clean status. Clean counts can include anonymous replies and aggregate orders include today. These groups cannot establish a conversion rate.'}
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
