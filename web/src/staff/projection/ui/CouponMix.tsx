import type { ProjectionInputs } from '../../../api/types';
import type { StaffLang } from '../../i18n';
import { fmtVndFull } from '../i18n';
import { couponMix } from '../model/couponMix';
import type { DraftConfig } from '../model/types';

type Props = {
  lang: StaffLang;
  cfg: DraftConfig;
  coupons: ProjectionInputs['coupons'] | undefined;
};

export function CouponMix({ lang, cfg, coupons }: Props) {
  const vi = lang === 'vi';
  const mix = coupons && couponMix(coupons, cfg.prices);
  return (
    <section className="prj-panel" aria-labelledby="prj-discounts">
      <h3 className="prj-panel__title" id="prj-discounts">
        {vi ? 'GIÁ THU VỀ SAU GIẢM · KHẢO SÁT ĐỢT 2' : 'PRICE AFTER DISCOUNT · WAVE 2'}
      </h3>
      {!mix ? (
        <p className="prj-note">{vi ? 'Chưa đủ dữ liệu mã giảm giá để tính trung bình.' : 'Coupon mix unavailable. No average calculated.'}</p>
      ) : (
        <>
          <p className="prj-note">
            {vi
              ? 'So sánh một vé Early Bird hoặc Standard trong 21 ngày đầu. Trung bình tính theo số mã còn hoạt động hoặc đã dùng ở từng mức giảm, không phải doanh thu dự kiến.'
              : 'One eligible ticket in the first 21 days, at either draft price. The average weights active and used coupons by count. It does not predict how many people will buy.'}
          </p>
          <div className="prj-table-wrap">
            <table className="prj-table" aria-labelledby="prj-discounts">
              <thead>
                <tr>
                  <th scope="col">{vi ? 'Giảm' : 'Rate'}</th>
                  <th scope="col" className="num">{vi ? 'Số mã' : 'Coupons'}</th>
                  <th scope="col" className="num">Early Bird</th>
                  <th scope="col" className="num">Standard</th>
                </tr>
              </thead>
              <tbody>
                {mix.rows.map((row) => (
                  <tr key={row.pct}>
                    <th scope="row">{row.pct}%</th>
                    <td className="num">{row.count}</td>
                    <td className="num">{fmtVndFull(row.early)}</td>
                    <td className="num">{fmtVndFull(row.standard)}</td>
                  </tr>
                ))}
                <tr className="prj-row-total">
                  <th scope="row">{vi ? 'TB' : 'Avg.'}</th>
                  <td className="num">{mix.size}</td>
                  <td className="num">{fmtVndFull(mix.early)}</td>
                  <td className="num">{fmtVndFull(mix.standard)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
