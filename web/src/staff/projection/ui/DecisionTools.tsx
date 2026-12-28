/*
  Decision tools. Every comparison here is paired: the same simulated people
  and the same luck, with one thing changed, so the difference comes from the
  change itself.
    - What moves the needle: one setting changed at a time.
    - Setups: show date x venue, plus price shifts.
    - Which guesses matter: each guess alone at its cautious, then its good
      value. The biggest swings are the numbers most worth measuring.
*/
import { useState } from 'react';
import type { StaffLang } from '../../i18n';
import { DATE_LABEL, fmtInt, fmtKnob, fmtM, fmtPct, fmtSignedM, pickBi } from '../i18n';
import type { GuessSwing, LeverResult, SetupResult } from '../model/optimize';
import { KNOB_BY_ID } from '../model/priors';
import type { DraftConfig, ShowDateId, VenueId } from '../model/types';
import { cashEntered } from './cashInputs';

type Props = {
  lang: StaffLang;
  cfg: DraftConfig;
  levers: readonly LeverResult[];
  setups: readonly SetupResult[];
  busy: boolean;
  progress: string | null;
  /** The setup changed since these results were computed. */
  stale: boolean;
  labRuns: number;
  leverCount: number;
  /** The draft the levers and setups were run on (the live draft until a run exists). */
  labCfg: DraftConfig;
  /** The draft the guess ranking was run on. */
  guessCfg: DraftConfig;
  onRun: () => void;
  onApplySetup: (venue: VenueId, showDate: ShowDateId, priceShiftK: number) => void;
  guesses: readonly GuessSwing[];
  guessBusy: boolean;
  guessProgress: string | null;
  guessStale: boolean;
  guessRuns: number;
  onRunGuesses: () => void;
};

type Metric = 'tickets' | 'week1' | 'lowest' | 'net';

const GUESS_ROWS = 15;

export function DecisionTools({
  lang,
  cfg,
  levers,
  setups,
  busy,
  progress,
  stale,
  labRuns,
  leverCount,
  labCfg,
  guessCfg,
  onRun,
  onApplySetup,
  guesses,
  guessBusy,
  guessProgress,
  guessStale,
  guessRuns,
  onRunGuesses,
}: Props) {
  const vi = lang === 'vi';
  const [metric, setMetric] = useState<Metric>('tickets');
  const [allGuesses, setAllGuesses] = useState(false);

  // Bills and float are read from the draft each result was run on, never from the draft being edited.
  const costsEntered = cashEntered(labCfg).anyCost;
  const guessCash = cashEntered(guessCfg);
  const netKnown = levers.some((l) => l.dNetVnd !== null);
  // null = this row has no like-for-like figure for the chosen measure.
  const valueOf = (l: LeverResult): number | null => {
    if (metric === 'tickets') return l.dTickets;
    if (metric === 'week1') return l.dWeek1CashVnd;
    if (l.venueBillGap) return null;
    if (metric === 'lowest') return costsEntered ? l.dLowestCashVnd : null;
    return netKnown ? l.dNetVnd : l.dContributionVnd;
  };
  const maxAbs = Math.max(1, ...levers.map((l) => Math.abs(valueOf(l) ?? 0)));
  const sortedLevers = [...levers].sort((a, b) => Math.abs(valueOf(b) ?? -1) - Math.abs(valueOf(a) ?? -1));
  const anyLeverGap = (metric === 'lowest' || metric === 'net') && levers.some((l) => valueOf(l) === null);
  const anySetupGap = setups.some((s) => s.venueBillGap);

  const METRICS: readonly { id: Metric; en: string; vi: string }[] = [
    { id: 'tickets', en: 'Tickets', vi: 'Vé' },
    { id: 'week1', en: 'Week-1 ticket cash', vi: 'Tiền vé tuần 1' },
    { id: 'lowest', en: 'Lowest cash point', vi: 'Điểm tiền thấp nhất' },
    { id: 'net', en: netKnown ? 'Net after bills' : 'Contribution', vi: netKnown ? 'Còn lại sau hóa đơn' : 'Số dư trước hóa đơn' },
  ];

  const maxSwing = Math.max(1, ...guesses.map((g) => Math.abs(g.ticketsHigh - g.ticketsLow)));
  // The ranking reports the cash position with the float left out; the float is the same in every world, so add it back for the balance.
  const floatVnd = guessCfg.cash.floatVnd ?? 0;
  const shownGuesses = allGuesses ? guesses : guesses.slice(0, GUESS_ROWS);

  return (
    <div className="prj-wrap">
      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'THAY ĐỔI NÀO TÁC ĐỘNG MẠNH NHẤT' : 'WHAT MOVES THE NEEDLE'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? `Mỗi thay đổi được thử trên cùng một đám đông và cùng vận may (${labRuns} thế giới ghép cặp). Thanh là mức thay đổi trung bình; số trong ngoặc là tỷ lệ thế giới bán được nhiều vé hơn.`
                : `Each change is tested on the same crowd and the same luck (${labRuns} paired worlds). The bar is the average change; the figure in brackets is the share of worlds that sold more tickets.`}
            </p>
          </div>
          <div className="prj-group">
            <div className="prj-seg" role="group" aria-label={vi ? 'Thước đo' : 'Measure'}>
              {METRICS.map((m) => (
                <button key={m.id} type="button" aria-pressed={metric === m.id} className={`prj-seg__btn ${metric === m.id ? 'prj-seg__btn--active' : ''}`} onClick={() => setMetric(m.id)}>
                  {vi ? m.vi : m.en}
                </button>
              ))}
            </div>
            <button type="button" className="prj-btn-xs prj-btn-xs--primary" disabled={busy} onClick={onRun}>
              {busy ? (progress ?? (vi ? 'Đang chạy…' : 'Running…')) : vi ? 'Chạy phân tích' : 'Run the comparison'}
            </button>
          </div>
        </div>

        {stale && sortedLevers.length > 0 && !busy && (
          <div className="prj-banner">
            <span>{vi ? 'Kết quả dưới đây thuộc cấu hình trước. Chạy lại để cập nhật.' : 'These results are from an earlier setup. Run again to bring them up to date.'}</span>
          </div>
        )}

        {metric === 'lowest' && !costsEntered && (
          <p className="prj-note">
            {vi
              ? 'Điểm tiền thấp nhất chỉ có nghĩa khi đã nhập hóa đơn ở phần Dòng tiền.'
              : 'The lowest cash point only means something once bills are entered in the cash runway.'}
          </p>
        )}
        {metric === 'net' && !netKnown && sortedLevers.length > 0 && (
          <p className="prj-note">
            {vi ? 'Chưa nhập hóa đơn nào, nên đang hiện số dư trước hóa đơn.' : 'No bills are entered, so this shows contribution before bills.'}
          </p>
        )}

        {sortedLevers.length === 0 ? (
          <p className="prj-note">
            {busy
              ? vi
                ? 'Đang chạy các cặp thế giới…'
                : 'Running the paired worlds…'
              : vi
                ? `Bấm "Chạy phân tích" để so ${leverCount} thay đổi về truyền thông, giá, lịch và địa điểm.`
                : `Click "Run the comparison" to test ${leverCount} changes to marketing, price, schedule and venue.`}
          </p>
        ) : (
          <div className="prj-tornado">
            {sortedLevers.map((l) => {
              const raw = valueOf(l);
              if (raw === null) {
                return (
                  <div key={l.id} className="prj-tornado__row">
                    <span>{pickBi(lang, l.label)}</span>
                    <div className="prj-tornado__track">
                      <div className="prj-tornado__zero" />
                    </div>
                    <span className="px-mono prj-dim" style={{ textAlign: 'right', fontSize: 11.5 }}>
                      —
                    </span>
                  </div>
                );
              }
              const val = raw;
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
        {anyLeverGap && sortedLevers.length > 0 && (
          <p className="prj-note" style={{ fontSize: 11.5 }}>
            {vi
              ? 'Dấu “—”: thiếu chi phí. Chỉ so sánh dòng tiền giữa hai địa điểm khi đã có hóa đơn riêng cho cả hai.'
              : '“—” means costs are missing. Cash comparisons between venues require costs for both.'}
          </p>
        )}
      </section>

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'SO SÁNH CẤU HÌNH: NGÀY × ĐỊA ĐIỂM × GIÁ' : 'SETUPS: DATE × VENUE × PRICE'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Hàng nổi bật là cấu hình hiện tại. Bấm "Thử" để nạp ngay vào mô phỏng.'
                : 'The highlighted row is the setup on screen. "Load" switches the simulator to that row.'}
            </p>
          </div>
        </div>

        {stale && setups.length > 0 && !busy && (
          <div className="prj-banner">
            <span>
              {vi
                ? 'Bảng dưới đây thuộc cấu hình trước (kể cả quỹ và hóa đơn lúc đó). Chạy lại phần phân tích ở trên để cập nhật.'
                : 'This table is from an earlier setup (including the float and bills as they were then). Run the comparison above again to bring it up to date.'}
            </span>
          </div>
        )}

        {setups.length === 0 ? (
          <p className="prj-note">{vi ? 'Bảng này chạy cùng phần phân tích ở trên.' : 'This table runs with the comparison above.'}</p>
        ) : (
          <div className="prj-table-wrap">
            <table className="prj-table">
              <thead>
                <tr>
                  <th>{vi ? 'Địa điểm' : 'Venue'}</th>
                  <th>{vi ? 'Ngày diễn' : 'Date'}</th>
                  <th className="num">{vi ? 'Chỉnh giá' : 'Price shift'}</th>
                  <th className="num">{vi ? 'Vé P50 (P10–P90)' : 'Tickets P50 (P10–P90)'}</th>
                  <th className="num">{vi ? 'Số dư thấp nhất P10' : 'Lowest balance P10'}</th>
                  <th className="num">{vi ? 'Âm quỹ' : 'Runs short'}</th>
                  <th className="num">{vi ? 'Sau hóa đơn P50' : 'Net P50'}</th>
                  <th className="num">{vi ? 'Đủ trả chi phí đã nhập' : 'Entered costs covered'}</th>
                  <th className="num">{vi ? 'Cháy vé' : 'Sold out'}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {setups.map((s, idx) => {
                  const isCurrent = s.venue === cfg.venue && s.showDate === cfg.showDate && s.priceShiftK === 0;
                  const cashOk = costsEntered && !s.venueBillGap;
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
                      <td className="num" style={{ color: !cashOk ? 'var(--px-text-muted)' : s.lowestBalanceVnd.p10 < 0 ? 'var(--px-crimson)' : 'var(--px-text)' }}>
                        {cashOk ? fmtM(s.lowestBalanceVnd.p10) : '—'}
                      </td>
                      <td className="num" style={{ color: !cashOk ? 'var(--px-text-muted)' : s.shortOdds >= 0.1 ? 'var(--px-crimson)' : 'var(--px-text)' }}>
                        {cashOk ? fmtPct(s.shortOdds) : '—'}
                      </td>
                      <td className="num" style={{ color: s.netVnd === null || s.venueBillGap ? 'var(--px-text-muted)' : s.netVnd.p50 >= 0 ? 'var(--px-emerald)' : 'var(--px-crimson)' }}>
                        {s.netVnd === null || s.venueBillGap ? '—' : fmtSignedM(s.netVnd.p50)}
                      </td>
                      <td className="num" style={{ color: s.breakEvenOdds === null || s.venueBillGap ? 'var(--px-text-muted)' : 'var(--px-text)' }}>
                        {s.breakEvenOdds === null || s.venueBillGap || !cashEntered(labCfg).scoped ? '—' : fmtPct(s.breakEvenOdds)}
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
        {setups.length > 0 && !costsEntered && (
          <p className="prj-note" style={{ fontSize: 11.5 }}>
            {vi ? 'Các cột số dư và âm quỹ cần quỹ và hóa đơn ở phần Dòng tiền.' : 'The balance and runs-short columns need the float and the bills in the cash runway.'}
          </p>
        )}
        {setups.length > 0 && costsEntered && anySetupGap && (
          <p className="prj-note" style={{ fontSize: 11.5 }}>
            {vi
              ? 'Cần nhập chi phí riêng cho từng địa điểm trước khi so sánh dòng tiền.'
              : 'Add venue-specific costs for both rooms before comparing cash.'}
          </p>
        )}
        {setups.length > 0 && costsEntered && labCfg.cash.floatVnd === null && (
          <p className="prj-note" style={{ fontSize: 11.5 }}>
            {vi ? 'Chưa nhập quỹ ban đầu: số dư thấp nhất đang tính quỹ là 0 ₫.' : 'Float not entered: the lowest balance counts it as 0 ₫.'}
          </p>
        )}
      </section>

      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'GIẢ ĐỊNH NÀO QUYẾT ĐỊNH KẾT QUẢ' : 'WHICH GUESSES MATTER'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? `Từng giả định được đặt riêng ở mức thận trọng rồi mức tốt, mọi thứ khác giữ nguyên (${guessRuns} thế giới mỗi bên). Dòng trên cùng là con số đáng đi đo nhất.`
                : `Each guess alone is set to its cautious value, then its good value, with everything else held still (${guessRuns} worlds each side). The top rows are the numbers most worth measuring.`}
            </p>
          </div>
          <button type="button" className="prj-btn-xs prj-btn-xs--primary" disabled={guessBusy} onClick={onRunGuesses}>
            {guessBusy ? `${vi ? 'Đang chạy' : 'Running'} ${guessProgress ?? ''}` : guesses.length > 0 ? (vi ? 'Chạy lại' : 'Run again') : vi ? 'Chạy xếp hạng' : 'Run the ranking'}
          </button>
        </div>

        {guessStale && guesses.length > 0 && !guessBusy && (
          <div className="prj-banner">
            <span>{vi ? 'Bảng xếp hạng thuộc cấu hình trước. Chạy lại để cập nhật.' : 'This ranking is from an earlier setup. Run again to bring it up to date.'}</span>
          </div>
        )}

        {guesses.length === 0 ? (
          <p className="prj-note">
            {guessBusy
              ? vi
                ? 'Đang chạy, mất khoảng nửa phút. Trang vẫn dùng được trong lúc chờ.'
                : 'Running; this takes about half a minute. The page stays usable meanwhile.'
              : vi
                ? 'Chưa chạy. Bấm "Chạy xếp hạng".'
                : 'Not run yet. Click "Run the ranking".'}
          </p>
        ) : (
          <>
            <div className="prj-table-wrap">
              <table className="prj-table">
                <thead>
                  <tr>
                    <th>{vi ? 'Giả định' : 'Guess'}</th>
                    <th className="num">{vi ? 'Thận trọng → tốt' : 'Cautious → good'}</th>
                    <th className="num">{vi ? 'Vé' : 'Tickets'}</th>
                    <th>{vi ? 'Biên độ vé' : 'Ticket swing'}</th>
                    <th className="num">{vi ? 'Tổng tiền về' : 'Money in'}</th>
                    <th className="num">{vi ? 'Số dư thấp nhất' : 'Lowest balance'}</th>
                  </tr>
                </thead>
                <tbody>
                  {shownGuesses.map((g) => {
                    const def = KNOB_BY_ID.get(g.id);
                    const unit = def?.unit ?? 'mult';
                    const swing = g.ticketsHigh - g.ticketsLow;
                    return (
                      <tr key={g.id}>
                        <td title={def?.basis}>
                          {g.label} <span className={`prj-tag prj-tag--${g.tag}`}>{g.tag}</span>
                        </td>
                        <td className="num">
                          {fmtKnob(g.lowValue, unit)} → {fmtKnob(g.highValue, unit)}
                        </td>
                        <td className="num">
                          {fmtInt(g.ticketsLow)} → {fmtInt(g.ticketsHigh)}
                        </td>
                        <td>
                          <div className="prj-swing">
                            <div className="prj-swing__bar" style={{ width: `${Math.max(2, (Math.abs(swing) / maxSwing) * 100)}%`, background: swing >= 0 ? 'var(--px-sky)' : 'var(--px-amber)' }} />
                            <span className="px-mono">
                              {swing >= 0 ? '+' : '−'}
                              {fmtInt(Math.abs(swing))}
                            </span>
                          </div>
                        </td>
                        <td className="num">
                          {fmtM(g.cashInLowVnd)} → {fmtM(g.cashInHighVnd)}{' '}
                          <span className="prj-dim">({fmtSignedM(g.cashInHighVnd - g.cashInLowVnd)})</span>
                        </td>
                        <td className="num">
                          {guessCash.anyCost ? (
                            <>
                              {fmtM(floatVnd + g.lowestCashLowVnd)} → {fmtM(floatVnd + g.lowestCashHighVnd)}
                            </>
                          ) : (
                            <span className="prj-dim">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="prj-group">
              {guesses.length > GUESS_ROWS && (
                <button type="button" className="prj-btn-xs" onClick={() => setAllGuesses((x) => !x)}>
                  {allGuesses ? (vi ? `Chỉ hiện ${GUESS_ROWS} dòng đầu` : `Show the top ${GUESS_ROWS} only`) : vi ? `Hiện cả ${guesses.length} giả định` : `Show all ${guesses.length} guesses`}
                </button>
              )}
              <span className="prj-note" style={{ fontSize: 11.5 }}>
                {vi
                  ? 'Số là trung bình của các thế giới. Giả định bạn đã tự sửa tay được giữ cố định và không nằm trong bảng.'
                  : 'Figures are averages across the worlds. Guesses you have edited by hand stay fixed and are not in the table.'}
                {guessCash.anyCost && !guessCash.float ? (vi ? ' Chưa nhập quỹ ban đầu: số dư thấp nhất đang tính quỹ là 0 ₫.' : ' Float not entered: the lowest balance counts it as 0 ₫.') : ''}
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
