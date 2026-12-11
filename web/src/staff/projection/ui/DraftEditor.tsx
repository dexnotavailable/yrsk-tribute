/*
  Private team draft editor for ticket prices, caps, venue capacities, draft
  fixed budgets (nullable — kept blank until entered), schedule dates, and
  campaign beat reach multipliers. Saved only to private Supabase
  `projection_configs` by Admin, never committed to the public repository.
*/
import type { StaffLang } from '../../i18n';
import { pickBi } from '../i18n';
import type { DraftConfig, VenueId } from '../model/types';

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
      prices: { ...p.prices, [field]: Math.max(0, val) },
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
            <label>{vi ? 'Hạn mức VIP' : 'VIP cap'}</label>
            <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={500} value={cfg.vipCap} onChange={(e) => onUpdateCfg((p) => ({ ...p, vipCap: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
          </div>
          <div className="prj-field">
            <label>{vi ? 'Hạn coupon KS2 (ngày)' : 'Coupon window (days)'}</label>
            <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={180} value={cfg.couponDays} onChange={(e) => onUpdateCfg((p) => ({ ...p, couponDays: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
          </div>
          <div className="prj-field">
            <label>{vi ? 'Trần giảm coupon (k)' : 'Coupon cap (k)'}</label>
            <input type="number" className="prj-num-in" style={{ width: '100%' }} min={0} max={500} value={cfg.couponCapK} onChange={(e) => onUpdateCfg((p) => ({ ...p, couponCapK: Math.max(0, Math.round(Number(e.target.value) || 0)) }))} />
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
                    <span>{vi ? 'Ngân sách cố định (triệu ₫)' : 'Fixed budget (M VND)'}</span>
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
                    placeholder={vi ? 'Để trống nếu chưa chốt' : 'Blank = unentered'}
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
        <div className="prj-form-grid">
          <div className="prj-field">
            <label>{vi ? 'Ngày mở bán' : 'Launch date'}</label>
            <input type="date" className="prj-text-in" value={cfg.launchDate} onChange={(e) => e.target.value && onUpdateCfg((p) => ({ ...p, launchDate: e.target.value }))} />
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
                  <td className="px-mono" style={{ fontSize: 11 }}>{b.date}</td>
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
