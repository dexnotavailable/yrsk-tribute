import type { ProjectionInputs } from '../../../api/types';
import { quoteTickets, wave2Rate } from './pricing';
import type { DraftConfig } from './types';

export function couponMix(coupons: ProjectionInputs['coupons'], prices: DraftConfig['prices']) {
  const rows = coupons.byPct.filter(({ pct, count }) => wave2Rate(pct) && count > 0).map(({ pct, count }) => ({
    pct,
    count,
    early: quoteTickets([prices.ebK], pct, 0).paidVnd[0]!,
    standard: quoteTickets([prices.standardK], pct, 0).paidVnd[0]!,
  }));
  const size = rows.reduce((total, row) => total + row.count, 0);
  if (!size || size !== coupons.total) return null;
  const mean = (key: 'early' | 'standard') =>
    Math.round(rows.reduce((total, row) => total + row.count * row[key], 0) / size);
  return { rows, size, early: mean('early'), standard: mean('standard') };
}
