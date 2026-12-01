/*
  Booking step 2: tier. One flat panel per tier, in the server's order: side
  by side on wide screens, sharing rows so names, prices and counters line up;
  stacked and compact on phones. A counter on each panel sets how many
  tickets of that tier.

  The step draws no "next" button: the frame's bottom bar owns it.
*/
import type { CSSProperties } from 'react';
import { useT } from '../../i18n';
import { MAX_SEATS, roomLeft, setCount, ticketCount, useBooking } from '../store';
import { TierCard } from '../TierCard';
import { FailureNote } from '../FailureNote';
import './TierStep.css';

export type StepProps = {
  /** True while this step is the one on screen. Timers and requests run only then. */
  active: boolean;
};

export function TierStep(_props: StepProps) {
  const t = useT();
  const booking = useBooking();
  const { tiers, counts } = booking;

  if (!booking.loaded || tiers.length === 0) return <section data-step="Tier" className="tier-step" />;

  const total = ticketCount(booking);

  return (
    <section data-step="Tier" className="tier-step" aria-labelledby="tier-step-heading">
      <h2 id="tier-step-heading" className="tier-step__heading soft">
        {t('tier.heading')}
      </h2>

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

      {total >= MAX_SEATS ? <p className="tier-step__max">{t('tier.max', { max: MAX_SEATS })}</p> : null}

      <FailureNote during={['order']} className="tier-step__failure" />
    </section>
  );
}
