export const COUPON_DAYS = 21;
export const COUPON_CAP_K = 150;

export function wave2Rate(pct: number): number {
  return pct === 10 || pct === 15 || pct === 20 || pct === 25 ? pct : 0;
}

export function quoteTickets(ticketPricesK: readonly number[], payerPct: number, saleDay: number, pairPct = 0) {
  const prices = ticketPricesK.map(price => Math.max(0, Math.round(price * 1000)));
  const highest = Math.max(0, ...prices);
  const target = prices.indexOf(highest);
  const rate = saleDay >= 0 && saleDay < COUPON_DAYS ? wave2Rate(payerPct) : 0;
  const couponVnd = Math.min(highest, COUPON_CAP_K * 1000, Math.round(highest * rate / 100_000) * 1000);
  const promo = prices.length === 2 ? Math.max(0, Math.min(100, pairPct)) : 0;
  let pairDiscountVnd = 0;
  const paidVnd = prices.map((price, index) => {
    const afterCoupon = price - (index === target ? couponVnd : 0);
    const pair = Math.round(afterCoupon * promo / 100);
    pairDiscountVnd += pair;
    return afterCoupon - pair;
  });
  return { paidVnd, couponVnd, pairDiscountVnd };
}
