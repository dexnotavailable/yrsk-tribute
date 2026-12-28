/*
  Booking step 2: choose tickets (standing show — no seat map).
  Shows the shared Early Bird pool status, the signed-in buyer's Wave 2 survey
  discount status (with optional toggle), and one flat panel per tier.
*/
import type { CSSProperties } from 'react';
import { useLang, useT } from '../../i18n';
import type { Lang } from '../../state/prefs';
import {
  MAX_TICKETS,
  activeSurveyCoupon,
  anySurveyCoupon,
  roomLeft,
  setCount,
  setUseCoupon,
  ticketCount,
  useBooking,
} from '../store';
import { formatVnd } from '../format';
import { TierCard } from '../TierCard';
import { FailureNote } from '../FailureNote';
import './TierStep.css';

export type StepProps = {
  /** True while this step is the one on screen. Timers and requests run only then. */
  active: boolean;
};

const TZ = 'Asia/Ho_Chi_Minh';

function shortVnDate(iso: string, lang: Lang): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return lang === 'vi' ? `${get('day')}/${get('month')}/${get('year')}` : `${get('day')}/${get('month')}/${get('year')}`;
}

export function TierStep(_props: StepProps) {
  const t = useT();
  const lang = useLang();
  const booking = useBooking();
  const { tiers, counts, ebPoolCap, ebPoolLeft, ebEndsAt, standingCapacity, useCoupon, couponMaxDiscountVnd } = booking;

  if (!booking.loaded || tiers.length === 0) return <section data-step="Tier" className="tier-step" />;

  const total = ticketCount(booking);
  const eligibleCoupon = activeSurveyCoupon(booking);
  const surveyCoupon = anySurveyCoupon(booking);

  return (
    <section data-step="Tier" className="tier-step" aria-labelledby="tier-step-heading">
      <div className="tier-step__head">
        <h2 id="tier-step-heading" className="tier-step__heading soft">
          {t('tier.heading')}
        </h2>
        {standingCapacity ? (
          <p className="tier-step__standing">{t('tier.standing_note', { capacity: standingCapacity })}</p>
        ) : null}
      </div>

      {ebPoolCap !== null ? (
        <div className="tier-step__banner" role="status">
          {ebPoolLeft && ebPoolLeft > 0 ? (
            <>
              <span className="tier-step__banner-tag">{t('tier.eb_badge')}</span>
              <span>
                {t('tier.eb_pool', {
                  left: ebPoolLeft,
                  cap: ebPoolCap,
                  when: ebEndsAt ? shortVnDate(ebEndsAt, lang) : '07/02/2027',
                })}
              </span>
            </>
          ) : (
            <span>{t('tier.eb_pool_gone')}</span>
          )}
        </div>
      ) : null}

      {eligibleCoupon ? (
        <div className="tier-step__coupon">
          <p className="tier-step__coupon-line">
            {t('tier.coupon.active', {
              pct: eligibleCoupon.discountPct ?? 10,
              cap: formatVnd(eligibleCoupon.maxDiscountVnd ?? couponMaxDiscountVnd),
            })}
          </p>
          <label className="tier-step__coupon-toggle">
            <input
              type="checkbox"
              checked={useCoupon}
              onChange={(event) => setUseCoupon(event.target.checked)}
            />
            <span>{t('tier.coupon.toggle')}</span>
          </label>
        </div>
      ) : surveyCoupon && surveyCoupon.ineligibleReason === 'expired' ? (
        <p className="tier-step__coupon-note">
          {t('tier.coupon.expired', {
            when: surveyCoupon.validUntil ? shortVnDate(surveyCoupon.validUntil, lang) : '31/01/2027',
          })}
        </p>
      ) : surveyCoupon && surveyCoupon.ineligibleReason === 'used' ? (
        <p className="tier-step__coupon-note">{t('tier.coupon.used')}</p>
      ) : null}

      <ul className="tier-step__cards" style={{ '--tiers': tiers.length } as CSSProperties}>
        {tiers.map((tier) => (
          <TierCard
            key={tier.id}
            tier={tier}
            tiers={tiers}
            count={counts[tier.id] ?? 0}
            room={roomLeft(tier, booking)}
            onSet={(n) => setCount(tier.id, n)}
          />
        ))}
      </ul>

      {total >= MAX_TICKETS ? <p className="tier-step__max">{t('tier.max', { max: MAX_TICKETS })}</p> : null}

      <FailureNote during={['order']} className="tier-step__failure" />
    </section>
  );
}
