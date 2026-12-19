/*
  Private team draft editor for ticket prices, caps, venue capacities,
  schedule dates and campaign posts (date and reach). Saved only to private
  Supabase `projection_configs` by Admin, never committed to the public
  repository. Bills and the float are entered in the cash runway; the single
  budget figure here is the older way and is kept for drafts that still use it.
*/
import type { StaffLang } from '../../i18n';
import { pickBi } from '../i18n';
import { isoFromIndex, shortDate } from '../model/calendar';
import { COUPON_CAP_K, COUPON_DAYS } from '../model/pricing';
import { ANNOUNCEMENT, REF_LAUNCH } from '../model/priors';
import type { DraftConfig, VenueId } from '../model/types';
import { DateSpecInput } from './DateSpecInput';

type Props = {
  lang: StaffLang;
  cfg: DraftConfig;
  isAdmin: boolean;
  onUpdateCfg: (updater: (draft: DraftConfig) => DraftConfig) => void;
};

export function DraftEditor({ lang, cfg, isAdmin, onUpdateCfg }: Props) {
  const vi = lang === 'vi';
  const patchPrice = (field: keyof DraftConfig['prices'], val: number) =>
    onUpdateCfg((p) => ({
      ...p,
      priceSource: p.priceSource === 'proposal' ? 'team' : p.priceSource,
      prices: { ...p.prices, [field]: Math.min(field === 'pairDiscountPct' ? 60 : 3000, Math.max(0, val)) },
    }));

  const patchVenue = (id: VenueId, patch: Partial<DraftConfig['venues'][VenueId]>) =>
    onUpdateCfg((p) => ({
      ...p,
      venues: { ...p.venues, [id]: { ...p.venues[id], ...patch } },
    }));

  return (
    <div className="prj-wrap">
      <div className="prj-banner prj-banner--sky">
        <span>
          {vi
            ? 'Mọi chỉnh sửa giá vé và ngân sách đều nằm cục bộ trên trình duyệt này cho đến khi Admin bấm "Lưu nháp đội". Repo công khai không chứa ngân sách hay giá chốt nội bộ.'
            : 'Edits to ticket prices and budgets stay local in this tab until an Admin clicks "Save team draft" (stored privately in Supabase, never in git).'}
        </span>
        {!isAdmin && <span className="prj-tag prj-tag--muted">{vi ? 'CHẾ ĐỘ THỬ (MARKETING)' : 'SANDBOX (MARKETING)'}</span>}
      </div>

      <section className="prj-panel">
        <div className="prj-panel__head">
          <span className="prj-panel__title">{vi ? 'GIÁ VÉ NHÁP & HẠN MỨC' : 'DRAFT TICKET PRICES & CAPS'}</span>
          <div className="prj-seg">
            {(['proposal', 'team', 'live'] as const).map((src) => (
              <button
                key={src}
                type="button"
                className={`prj-seg__btn ${cfg.priceSource === src ? 'prj-seg__btn--active' : ''}`}
                onClick={() => onUpdateCfg((p) => ({ ...p, priceSource: src }))}
              >
                {src.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <div className="prj-form-grid">
          {[
            { k: 'ebK' as const, label: 'Early Bird (k)' },
            { k: 'standardK' as const, label: 'Standard (k)' },
            { k: 'lateK' as const, label: vi ? 'Giá cuối (k)' : 'Late Online (k)' },
            { k: 'doorK' as const, label: vi ? 'Tại cổng (k)' : 'At Door (k)' },
            { k: 'vipK' as const, label: 'VIP Pack (k)' },
            { k: 'pairDiscountPct' as const, label: vi ? 'Giảm vé đôi (%)' : 'Pair promo (%)' },
          ].map((f) => (
            <div key={f.k} className="prj-field">
              <label>{f.label}</label>
              <input
                type="number"
                className="prj-num-in"
                style={{ width: '100%' }}
                min={0}
                max={f.k === 'pairDiscountPct' ? 60 : 3000}
                step={f.k === 'pairDiscountPct' ? 1 : 10}
                value={cfg.prices[f.k]}
                onChange={(e) => patchPrice(f.k, Number(e.target.value) || 0)}
              />
            </div>
          ))}
          <div className="prj-field">
            <label>{vi ? 'Hạn mức Early Bird' : 'Early Bird cap'}</label>
            <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={1000} value={cfg.ebCap} onChange={(e) => onUpdateCfg((p) => ({ ...p, ebCap: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
          </div>
          <div className="prj-field">
            <label htmlFor="prj-eb-days">{vi ? 'Số ngày Early Bird' : 'Early Bird days'}</label>
            <input
              type="number"
              className="prj-num-in"
              style={{ width: '100%' }}
              min={1}
              max={180}
              step={1}
              id="prj-eb-days"
              placeholder={vi ? 'để trống' : 'blank'}
              value={cfg.ebDays === null ? '' : cfg.ebDays}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const n = Math.round(Number(raw));
                onUpdateCfg((p) => ({ ...p, ebDays: raw === '' || !Number.isFinite(n) || n < 1 ? null : Math.min(180, n) }));
              }}
            />
            <span className="prj-echo">
              {cfg.ebDays === null
                ? vi
                  ? `để trống: chỉ hết khi bán đủ ${cfg.ebCap} vé`
                  : `blank: ends only when ${cfg.ebCap} tickets are sold`
                : vi
                  ? `hết sau ${cfg.ebDays} ngày hoặc khi đủ ${cfg.ebCap} vé, tùy cái nào tới trước`
                  : `ends after ${cfg.ebDays} days or at ${cfg.ebCap} tickets, whichever comes first`}
            </span>
          </div>
          <div className="prj-field">
            <label>{vi ? 'Hạn mức VIP' : 'VIP cap'}</label>
            <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={500} value={cfg.vipCap} onChange={(e) => onUpdateCfg((p) => ({ ...p, vipCap: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
          </div>
          <div className="prj-field">
            <label>{vi ? 'Vốn gói VIP (k)' : 'VIP pack cost (k)'}</label>
            <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={1000} value={cfg.vipPackCostK} onChange={(e) => onUpdateCfg((p) => ({ ...p, vipPackCostK: Math.max(0, Number(e.target.value) || 0) }))} />
          </div>
          <div className="prj-field">
            <label>{vi ? 'Vốn quà theo vé (k)' : 'Per-ticket card (k)'}</label>
            <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={500} value={cfg.giftCardCostK} onChange={(e) => onUpdateCfg((p) => ({ ...p, giftCardCostK: Math.max(0, Number(e.target.value) || 0) }))} />
          </div>
        </div>
        <p className="prj-note">
          <strong>Wave 2 · {shortDate(0, cfg.launchDate)}–{shortDate(COUPON_DAYS - 1, cfg.launchDate)} · {COUPON_DAYS} {vi ? 'ngày' : 'days'} · {COUPON_CAP_K}k VND</strong>{' '}
          {vi
            ? 'Mỗi tài khoản dùng một lần cho vé cao giá nhất trong đơn, sau giá Early Bird cố định. Làm tròn mức giảm đến 1.000 ₫ rồi áp trần, kể cả gói VIP. Không giảm merch rời. Vé đi cùng tính chung một đơn; ưu đãi cặp (nếu thử) áp sau coupon.'
            : 'One use per account on the highest ticket in the order, after fixed Early Bird pricing. Round the discount to 1,000 VND then cap it, including VIP bundles. Standalone merch excluded. A pair shares one order; any experimental pair offer follows the coupon.'}
        </p>
        {(cfg.couponDays !== COUPON_DAYS || cfg.couponCapK !== COUPON_CAP_K) && (
          <div className="prj-banner">
            {vi ? 'Bản nháp có quy tắc coupon cũ. Mô phỏng dùng REQ-018, không thay đổi nháp đã lưu.' : 'Legacy coupon settings detected. The simulation uses REQ-018 without rewriting the saved draft.'}
          </div>
        )}
      </section>

      <div className="prj-two-col">
        {(['hub', 'dai_nam'] as const).map((id) => {
          const v = cfg.venues[id];
          const budgetM = v.fixedBudgetVnd === null ? '' : String(Math.round((v.fixedBudgetVnd / 1_000_000) * 10) / 10);
          return (
            <section key={id} className="prj-panel">
              <div className="prj-panel__head">
                <span className="prj-panel__title">{v.label}</span>
                <span className={`prj-tag prj-tag--${v.capacityTag}`} title={v.capacityNote}>
                  CAP: {v.capacityTag}
                </span>
              </div>
              <p className="prj-note" style={{ fontSize: 11.5 }}>{v.capacityNote}</p>
              <div className="prj-form-grid">
                <div className="prj-field">
                  <label>{vi ? 'Sức chứa tổng' : 'Total capacity'}</label>
                  <input type="number" className="prj-num-in" style={{ width: '100%' }} min={20} max={2000} value={v.capacity} onChange={(e) => patchVenue(id, { capacity: Math.max(20, Math.round(Number(e.target.value) || 0)) })} />
                </div>
                <div className="prj-field">
                  <label>{vi ? 'Vé mời / BTC' : 'Comps / crew'}</label>
                  <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={500} value={v.comps} onChange={(e) => patchVenue(id, { comps: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                </div>
                <div className="prj-field">
                  <label>{vi ? 'Số ghế ngồi' : 'Chairs'}</label>
                  <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={2000} value={v.chairs} onChange={(e) => patchVenue(id, { chairs: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                </div>
                <div className="prj-field">
                  <label>
                    <span>{vi ? 'Ngân sách cũ (triệu ₫)' : 'Old budget figure (M VND)'}</span>
                    {v.fixedBudgetVnd !== null && (
                      <button type="button" className="prj-btn-xs" style={{ padding: '0 4px', fontSize: 9.5 }} onClick={() => patchVenue(id, { fixedBudgetVnd: null })}>
                        {vi ? 'Xóa' : 'Clear'}
                      </button>
                    )}
                  </label>
                  <input
                    type="number"
                    className="prj-num-in prj-num-in--wide"
                    style={{ width: '100%' }}
                    min={0}
                    max={2000}
                    step={0.5}
                    placeholder={vi ? 'để trống' : 'blank'}
                    value={budgetM}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') patchVenue(id, { fixedBudgetVnd: null });
                      else {
                        const n = Number(raw);
                        if (Number.isFinite(n) && n >= 0) patchVenue(id, { fixedBudgetVnd: Math.round(n * 1_000_000) });
                      }
                    }}
                  />
                  <span className="prj-echo">
                    {v.fixedBudgetVnd !== null
                      ? vi
                        ? 'chỉ tính vào ngày diễn nếu chưa có hóa đơn chi phí theo ngày'
                        : 'due on show day only if no dated cost bills apply'
                      : vi
                        ? 'để trống: dùng hóa đơn ở phần Dòng tiền'
                        : 'blank: use the bills in the cash runway'}
                  </span>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <section className="prj-panel">
        <div className="prj-panel__head">
          <span className="prj-panel__title">{vi ? 'LỊCH CHIẾN DỊCH & BÀI ĐĂNG' : 'MILESTONE DATES & CAMPAIGN BEATS'}</span>
        </div>
        <p className="prj-note" style={{ fontSize: 11.5 }}>
          {vi
            ? 'Ngày bài đăng: nhập ngày lịch dạng 2027-02-14, hoặc tương đối để bài đi theo khi dời lịch: launch+7 (7 ngày sau mở bán), show-14 (14 ngày trước show). Bài rơi trước ngày mở bán hoặc từ ngày diễn trở đi sẽ không bán được vé nào.'
            : 'Post dates: a calendar day like 2027-02-14, or relative so the post follows when the schedule moves: launch+7 (7 days after sales open), show-14 (14 days before the show). A post before sales open, or on or after show day, sells nothing.'}
        </p>
        <div className="prj-form-grid">
          <div className="prj-field">
            <label htmlFor="prj-launch">{vi ? 'Ngày mở bán vé' : 'Ticket sales start'}</label>
            <input id="prj-launch" type="date" className="prj-text-in" min="2026-12-01" max={isoFromIndex(-7, cfg.showDate)} value={cfg.launchDate} onChange={(e) => {
              const date = e.currentTarget.value;
              if (date && e.currentTarget.validity.valid) onUpdateCfg(p => ({ ...p, launchDate: date }));
            }} />
            <span className="prj-echo">
              {shortDate(0, ANNOUNCEMENT)} {vi ? 'công bố, chưa nêu giá' : 'announcement, no prices'} · {shortDate(0, REF_LAUNCH)} {vi ? 'dự kiến mở bán' : 'sales target'}
            </span>
            {cfg.launchDate !== REF_LAUNCH && (
              <button type="button" className="prj-btn-xs" onClick={() => onUpdateCfg(p => ({ ...p, launchDate: REF_LAUNCH }))}>
                {vi ? 'Dùng ngày dự kiến' : 'Use target date'}
              </button>
            )}
          </div>
          <div className="prj-field">
            <label>{vi ? 'Ngày mở VIP' : 'VIP open date'}</label>
            <input type="date" className="prj-text-in" value={cfg.vipOpenDate} onChange={(e) => e.target.value && onUpdateCfg((p) => ({ ...p, vipOpenDate: e.target.value }))} />
          </div>
          <div className="prj-field">
            <label>{vi ? 'Ngày tăng giá cuối' : 'Late tier step'}</label>
            <input type="date" className="prj-text-in" value={cfg.lateStepDate} onChange={(e) => e.target.value && onUpdateCfg((p) => ({ ...p, lateStepDate: e.target.value }))} />
          </div>
        </div>
        <div className="prj-table-wrap">
          <table className="prj-table">
            <thead>
              <tr>
                <th>{vi ? 'Bật' : 'On'}</th>
                <th>{vi ? 'Nhịp truyền thông' : 'Campaign beat'}</th>
                <th>{vi ? 'Ngày' : 'Date'}</th>
                <th className="num">{vi ? 'Hệ số reach' : 'Reach mult'}</th>
                <th>{vi ? 'Nguồn' : 'Source'}</th>
              </tr>
            </thead>
            <tbody>
              {cfg.beats.map((b, i) => (
                <tr key={b.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={b.enabled}
                      onChange={(e) =>
                        onUpdateCfg((p) => ({
                          ...p,
                          beats: p.beats.map((x, k) => (k === i ? { ...x, enabled: e.target.checked } : x)),
                        }))
                      }
                    />
                  </td>
                  <td>{pickBi(lang, b.label)}</td>
                  <td>
                    <DateSpecInput
                      value={b.date}
                      cfg={cfg}
                      vi={vi}
                      ariaLabel={`${vi ? 'Ngày đăng' : 'Post date'}: ${pickBi(lang, b.label)}`}
                      onCommit={(next) =>
                        onUpdateCfg((p) => ({
                          ...p,
                          beats: p.beats.map((x, k) => (k === i ? { ...x, date: next } : x)),
                        }))
                      }
                    />
                  </td>
                  <td className="num">
                    <input
                      type="number"
                      step={0.1}
                      min={0.1}
                      max={5}
                      className="prj-num-in prj-num-in--sm"
                      value={b.mult}
                      onChange={(e) =>
                        onUpdateCfg((p) => ({
                          ...p,
                          beats: p.beats.map((x, k) => (k === i ? { ...x, mult: Math.max(0.1, Number(e.target.value) || 0.1) } : x)),
                        }))
                      }
                    />
                  </td>
                  <td style={{ color: 'var(--px-text-muted)', fontSize: 11 }}>{b.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
