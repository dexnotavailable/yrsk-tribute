/*
  Show-day merch shelf controls (preorder / booth / both / off), lock cutoff
  days, Newsvendor sweet-spot booth stock calculator, and P&L waterfall for the
  replayed median-representative world.
*/
import type { StaffLang } from '../../i18n';
import { fmtM, fmtVndFull, MERCH_META, pickBi, SHELF_MODES } from '../i18n';
import { sweetSpot } from '../model/optimize';
import { MERCH_SOURCE } from '../model/priors';
import { MERCH_ITEMS, type DraftConfig, type McSummary, type MerchDraft, type MerchItem, type WorldSummary } from '../model/types';

type Props = {
  lang: StaffLang;
  cfg: DraftConfig;
  /** The draft the batch on screen ran on (the P&L is read against this one). */
  ranCfg: DraftConfig;
  mc: McSummary;
  medoid: WorldSummary;
  onUpdateCfg: (updater: (draft: DraftConfig) => DraftConfig) => void;
};

export function MerchAndPnl({ lang, cfg, ranCfg, mc, medoid, onUpdateCfg }: Props) {
  const vi = lang === 'vi';
  // What the model prints (merch, VIP packs, gift cards). Paid as its own bill unless that is switched off.
  const printCogsVnd = medoid.merchCogsVnd + medoid.vipPackCogsVnd + medoid.giftCardCogsVnd;
  // Keeps the waterfall honest: whatever the rows above do not explain is shown as its own line.
  const netGapVnd =
    medoid.netProfitVnd === null
      ? 0
      : medoid.netProfitVnd - (medoid.contributionBeforeFixedVnd - medoid.billsTotalVnd + (ranCfg.cash.autoPrintBill ? 0 : printCogsVnd));
  const spots = MERCH_ITEMS.map((item) => {
    const d = cfg.merch[item];
    return sweetSpot(item, mc.boothDemand[item], d.priceK, d.costK, d.boothStock);
  });

  const patchItem = (item: MerchItem, patch: Partial<MerchDraft>) => {
    onUpdateCfg((prev) => ({
      ...prev,
      merch: { ...prev.merch, [item]: { ...prev.merch[item], ...patch } },
    }));
  };

  const applySweetSpots = () => {
    onUpdateCfg((prev) => {
      const nextMerch = { ...prev.merch };
      for (const s of spots) {
        const cur = nextMerch[s.item];
        if (cur.mode === 'booth' || cur.mode === 'both') {
          nextMerch[s.item] = { ...cur, boothStock: s.bestStock };
        }
      }
      return { ...prev, merch: nextMerch };
    });
  };

  // Read against the draft the batch ran on, so every line of the P&L belongs to the same run.
  const deadStockVnd = MERCH_ITEMS.reduce((sum, item) => sum + medoid.merch[item].leftover * ranCfg.merch[item].costK * 1000, 0);

  return (
    <div className="prj-wrap">
      <section className="prj-panel">
        <div className="prj-panel__head">
          <div>
            <div className="prj-panel__title">{vi ? 'KẾ HOẠCH MERCH & SỐ LƯỢNG IN TỐI ƯU' : 'MERCH SHELVES & SWEET-SPOT BOX COUNT'}</div>
            <p className="prj-note" style={{ marginTop: 2 }}>
              {vi
                ? 'Hàng đặt trước (Pre-order) in đúng số đã trả tiền (0 tồn kho) và gói sẵn lúc check-in. Hàng quầy (Booth) tính theo công thức Newsvendor từ phân phối cầu của toàn bộ các lần chạy.'
                : 'Pre-orders print to exact paid demand (zero dead stock), packed for check-in. Booth box sweet spots maximise expected booth profit across all Monte Carlo runs with zero leftover resale.'}
            </p>
          </div>
          <div className="prj-group">
            <label className="prj-group-label" htmlFor="prj-merch-lock">
              {vi ? `Chốt in trước: D−${cfg.merchLockDays}` : `Pre-order lock: D−${cfg.merchLockDays}`}
            </label>
            <input
              id="prj-merch-lock"
              type="range"
              min={0}
              max={21}
              value={cfg.merchLockDays}
              onChange={(e) => onUpdateCfg((p) => ({ ...p, merchLockDays: Number(e.target.value) }))}
              style={{ width: 96, accentColor: 'var(--px-sky)' }}
            />
            <button type="button" className="prj-btn-xs prj-btn-xs--emerald" onClick={applySweetSpots}>
              {vi ? 'Áp dụng số hộp tối ưu' : 'Apply sweet spots'}
            </button>
          </div>
        </div>

        <div className="prj-table-wrap">
          <table className="prj-table">
            <thead>
              <tr>
                <th>{vi ? 'Món hàng' : 'Item'}</th>
                <th>{vi ? 'Kênh bán' : 'Shelf mode'}</th>
                <th className="num">{vi ? 'Giá (k)' : 'Price (k)'}</th>
                <th className="num">{vi ? 'Vốn (k)' : 'Cost (k)'}</th>
                <th className="num">{vi ? 'Tồn quầy' : 'Booth stock'}</th>
                <th className="num">{vi ? 'Đặt trước' : 'Pre-ord'}</th>
                <th className="num">{vi ? 'Bán / Hết' : 'Sold / Out'}</th>
                <th className="num">{vi ? 'Cầu quầy (P10–P90)' : 'Demand P10–P90'}</th>
                <th className="num">{vi ? 'Hộp tối ưu' : 'Sweet spot'}</th>
                <th className="num">{vi ? 'Lãi dự kiến' : 'Exp. booth profit'}</th>
              </tr>
            </thead>
            <tbody>
              {MERCH_ITEMS.map((item, idx) => {
                const d = cfg.merch[item];
                const r = medoid.merch[item];
                const s = spots[idx]!;
                const src = MERCH_SOURCE[item];
                const boothOn = d.mode === 'booth' || d.mode === 'both';
                return (
                  <tr key={item}>
                    <td title={src ? `${src.cost} | ${src.price}` : undefined}>
                      <span className="prj-swatch">
                        <span className="prj-swatch__box" style={{ background: MERCH_META[item].color }} />
                        <strong>{pickBi(lang, MERCH_META[item].label)}</strong>
                      </span>
                    </td>
                    <td>
                      <div className="prj-seg">
                        {SHELF_MODES.map((sm) => (
                          <button
                            key={sm.mode}
                            type="button"
                            className={`prj-seg__btn ${d.mode === sm.mode ? 'prj-seg__btn--active' : ''}`}
                            style={{ padding: '3px 6px', fontSize: 10.5 }}
                            onClick={() => patchItem(item, { mode: sm.mode, boothStock: sm.mode === 'preorder' || sm.mode === 'off' ? 0 : Math.max(20, d.boothStock || s.bestStock || 40) })}
                          >
                            {pickBi(lang, sm.label)}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="num">
                      <input
                        type="number"
                        min={0}
                        max={2000}
                        step={5}
                        className="prj-num-in prj-num-in--sm"
                        value={d.priceK}
                        onChange={(e) => patchItem(item, { priceK: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </td>
                    <td className="num">
                      <input
                        type="number"
                        min={0}
                        max={2000}
                        step={1}
                        className="prj-num-in prj-num-in--sm"
                        value={d.costK}
                        onChange={(e) => patchItem(item, { costK: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </td>
                    <td className="num">
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        step={5}
                        disabled={!boothOn}
                        className="prj-num-in prj-num-in--sm"
                        value={boothOn ? d.boothStock : 0}
                        onChange={(e) => patchItem(item, { boothStock: Math.max(0, Math.round(Number(e.target.value) || 0)) })}
                      />
                    </td>
                    <td className="num">
                      {r.preorderUnits}
                      {r.lostPreorderAfterLock > 0 && (
                        <span style={{ color: 'var(--px-amber)', marginLeft: 4 }} title={vi ? 'Khách mua vé sau ngày chốt đặt trước' : 'Late buyers after pre-order lock'}>
                          (−{r.lostPreorderAfterLock})
                        </span>
                      )}
                    </td>
                    <td className="num">
                      {boothOn ? (
                        <>
                          {r.boothSold}
                          {r.stockouts > 0 && <span style={{ color: 'var(--px-crimson)' }}> / {r.stockouts} out</span>}
                          {r.leftover > 0 && <span style={{ color: 'var(--px-text-muted)' }}> ({r.leftover} left)</span>}
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="num" style={{ color: 'var(--px-text-dim)' }}>
                      {boothOn ? `${Math.round(s.demand.p10)}–${Math.round(s.demand.p90)}` : '—'}
                    </td>
                    <td className="num" style={{ color: boothOn ? 'var(--px-emerald)' : 'var(--px-text-muted)', fontWeight: 700 }}>
                      {boothOn ? `${s.bestStock} (${Math.round(s.fillRateAtBest * 100)}%)` : '—'}
                    </td>
                    <td className="num" style={{ color: boothOn && s.expectedProfitAtBestVnd >= 0 ? 'var(--px-emerald)' : 'var(--px-text-dim)' }}>
                      {boothOn ? fmtM(s.expectedProfitAtBestVnd) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="prj-two-col">
        <section className="prj-panel">
          <div className="prj-panel__head">
            <span className="prj-panel__title">{vi ? 'DÒNG TIỀN & LÃI LỖ (KỊCH BẢN TRUNG VỊ)' : 'SHOW-DAY P&L WATERFALL (MEDOID WORLD)'}</span>
            <span className={`prj-tag ${ranCfg.priceSource === 'live' ? 'prj-tag--DATA' : ranCfg.priceSource === 'team' ? 'prj-tag--BENCHMARK' : 'prj-tag--ASSUMPTION'}`}>
              {ranCfg.priceSource.toUpperCase()}
            </span>
          </div>
          <p className="prj-note">
            {vi
              ? 'Tổng thu chi của lần chạy gần trung vị nhất (khớp đúng từng ô vuông trên màn hình).'
              : 'Revenue and direct costs for the median-representative world shown on both tile canvases.'}
          </p>
          <table className="prj-table">
            <tbody>
              <tr>
                <td>{vi ? `Giá niêm yết (${medoid.paidTickets} vé)` : `Ticket list value (${medoid.paidTickets} tickets)`}</td>
                <td className="num">{fmtVndFull(medoid.grossTicketVnd)}</td>
              </tr>
              <tr>
                <td>{vi ? 'Giảm giá Early Bird cố định' : 'Fixed Early Bird markdown'}</td>
                <td className="num">−{fmtVndFull(medoid.ebDiscountVnd)}</td>
              </tr>
              <tr>
                <td>Wave 2 · {medoid.couponRedemptions} {vi ? 'lượt dùng' : 'redemptions'}</td>
                <td className="num">−{fmtVndFull(medoid.couponDiscountVnd)}</td>
              </tr>
              {medoid.pairDiscountVnd > 0 && (
                <tr>
                  <td>{vi ? 'Giảm giá vé đôi' : 'Pair discount'}</td>
                  <td className="num">−{fmtVndFull(medoid.pairDiscountVnd)}</td>
                </tr>
              )}
              <tr className="prj-row-total">
                <td>{vi ? 'Tiền vé sau giảm giá' : 'Ticket receipts after discounts'}</td>
                <td className="num" style={{ color: 'var(--px-emerald)' }}>{fmtVndFull(medoid.ticketReceiptsVnd)}</td>
              </tr>
              {medoid.refundsVnd > 0 && (
                <tr>
                  <td>{vi ? 'Khoản hoàn tiền theo ngày' : 'Scheduled refunds'}</td>
                  <td className="num">−{fmtVndFull(medoid.refundsVnd)}</td>
                </tr>
              )}
              <tr>
                <td>{vi ? 'Doanh thu merch (đặt trước + quầy)' : 'Merch revenue (pre-order + booth)'}</td>
                <td className="num" style={{ color: 'var(--px-emerald)' }}>{fmtVndFull(medoid.merchRevenueVnd)}</td>
              </tr>
              <tr>
                <td>{vi ? 'Giá vốn in merch (gồm tồn kho chưa bán)' : 'Merch printing COGS (incl. unsold boxes)'}</td>
                <td className="num" style={{ color: 'var(--px-crimson)' }}>−{fmtVndFull(medoid.merchCogsVnd)}</td>
              </tr>
              {deadStockVnd > 0 && (
                <tr>
                  <td style={{ color: 'var(--px-text-muted)', paddingLeft: 18 }}>
                    {vi ? '└ Trong đó vốn hàng tồn' : '└ Of which unsold leftover COGS'}
                  </td>
                  <td className="num" style={{ color: 'var(--px-amber)' }}>{fmtVndFull(deadStockVnd)}</td>
                </tr>
              )}
              <tr>
                <td>{vi ? `Giá vốn gói VIP (${medoid.ticketsByTier.vip} × ${ranCfg.vipPackCostK}k)` : `VIP pack COGS (${medoid.ticketsByTier.vip} × ${ranCfg.vipPackCostK}k)`}</td>
                <td className="num" style={{ color: 'var(--px-crimson)' }}>−{fmtVndFull(medoid.vipPackCogsVnd)}</td>
              </tr>
              {medoid.giftCardCogsVnd > 0 && (
                <tr>
                  <td>{vi ? 'Giá vốn quà tặng chung theo vé' : 'Per-ticket gift card COGS'}</td>
                  <td className="num" style={{ color: 'var(--px-crimson)' }}>−{fmtVndFull(medoid.giftCardCogsVnd)}</td>
                </tr>
              )}
              <tr className="prj-row-total">
                <td>{vi ? 'Số dư trước hóa đơn' : 'Contribution before bills'}</td>
                <td className="num" style={{ color: 'var(--px-sky)' }}>{fmtVndFull(medoid.contributionBeforeFixedVnd)}</td>
              </tr>
              <tr>
                <td>{vi ? `Hóa đơn đã nhập cho ${ranCfg.venues[ranCfg.venue].label} (phần Dòng tiền)` : `Bills entered for ${ranCfg.venues[ranCfg.venue].label} (cash runway)`}</td>
                <td className="num" style={{ color: medoid.billsTotalVnd > 0 ? 'var(--px-crimson)' : 'var(--px-text-muted)' }}>
                  {medoid.billsTotalVnd > 0 ? `−${fmtVndFull(medoid.billsTotalVnd)}` : vi ? '— chưa nhập' : '— none entered'}
                </td>
              </tr>
              {medoid.netProfitVnd !== null && !ranCfg.cash.autoPrintBill && printCogsVnd > 0 && (
                <tr>
                  <td>
                    {vi
                      ? 'Cộng lại tiền in ở trên: đang tắt "tự tính tiền in", nên tiền in nằm trong hóa đơn bạn nhập'
                      : 'Print costs above added back: "count the print run as a bill" is off, so printing sits in the bills you entered'}
                  </td>
                  <td className="num">+{fmtVndFull(printCogsVnd)}</td>
                </tr>
              )}
              {medoid.netProfitVnd !== null && Math.abs(netGapVnd) >= 1 && (
                <tr>
                  <td style={{ color: 'var(--px-text-muted)' }}>{vi ? 'Chênh lệch khác giữa hai cách tính' : 'Other difference between the two tallies'}</td>
                  <td className="num">{fmtVndFull(netGapVnd)}</td>
                </tr>
              )}
              <tr className="prj-row-total">
                <td>{vi ? 'Còn lại sau chi phí đã nhập (chưa tính quỹ ban đầu)' : 'Net after entered costs (excluding float)'}</td>
                <td
                  className="num"
                  style={{
                    color:
                      medoid.netProfitVnd === null
                        ? 'var(--px-text-muted)'
                        : medoid.netProfitVnd >= 0
                          ? 'var(--px-emerald)'
                          : 'var(--px-crimson)',
                  }}
                >
                  {medoid.netProfitVnd === null
                    ? vi
                      ? '— nhập hóa đơn ở phần Dòng tiền'
                      : '— enter the bills in the cash runway'
                    : fmtVndFull(medoid.netProfitVnd)}
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="prj-panel">
          <div className="prj-panel__head">
            <span className="prj-panel__title">{vi ? 'NGUỒN NGƯỜI MUA (KHÔNG NHÂN ĐÔI)' : 'BUYER MIX (EXCLUSIVE · 1 AGENT = 1 TICKET)'}</span>
            <span className="prj-tag prj-tag--muted">P50 ({mc.runs}w)</span>
          </div>
          <p className="prj-note">
            {vi
              ? 'Mỗi vé thuộc đúng 1 người và đúng 1 nguồn. Tỷ lệ trung bình mỗi nhóm mua là '
              : 'Every paid ticket maps to exactly one simulated person with no multiplier. Median tickets per buying group: '}
            <strong className="px-mono">{mc.partyRatio.p50.toFixed(2)}×</strong>
            {vi ? '.' : '.'}
          </p>
          <table className="prj-table">
            <thead>
              <tr>
                <th>{vi ? 'Nguồn mua vé' : 'Exclusive source'}</th>
                <th className="num">P10</th>
                <th className="num">P50</th>
                <th className="num">P90</th>
                <th className="num">{vi ? 'Lần chạy xem' : 'Medoid'}</th>
              </tr>
            </thead>
            <tbody>
              {[
                { label: vi ? 'Khảo sát Đợt 2 (thật)' : 'Wave 2 survey (pinned)', q: mc.mix.pinned, m: medoid.pinnedBuyers },
                { label: vi ? 'Fan Đợt 1 (chưa làm Đợt 2)' : 'Wave 1-only fans', q: mc.mix.wave1, m: medoid.wave1Buyers },
                { label: vi ? 'Khán giả lạnh (thấy bài → mua)' : 'Cold audience (post → buy)', q: mc.mix.cold, m: medoid.coldBuyers },
                { label: vi ? 'Đi kèm bạn (quy tắc cặp)' : 'Partner join (pair rule)', q: mc.mix.partner, m: medoid.partnerJoins },
                { label: vi ? 'Qua link giới thiệu' : 'Fan referral link', q: mc.mix.referral, m: medoid.referralParties },
                { label: vi ? 'Mua trực tiếp tại cổng' : 'Walk-up at door', q: mc.mix.door, m: medoid.doorBuyers },
              ].map((row) => (
                <tr key={row.label}>
                  <td>{row.label}</td>
                  <td className="num" style={{ color: 'var(--px-text-muted)' }}>{Math.round(row.q.p10)}</td>
                  <td className="num"><strong>{Math.round(row.q.p50)}</strong></td>
                  <td className="num" style={{ color: 'var(--px-text-muted)' }}>{Math.round(row.q.p90)}</td>
                  <td className="num" style={{ color: 'var(--px-sky)' }}>{row.m}</td>
                </tr>
              ))}
              <tr className="prj-row-total">
                <td>{vi ? 'Tổng vé đã bán' : 'Total paid tickets'}</td>
                <td className="num">{Math.round(mc.paidTickets.p10)}</td>
                <td className="num">{Math.round(mc.paidTickets.p50)}</td>
                <td className="num">{Math.round(mc.paidTickets.p90)}</td>
                <td className="num" style={{ color: 'var(--px-emerald)' }}>{medoid.paidTickets}</td>
              </tr>
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
