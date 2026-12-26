/*
  Booking step 5: done. The same panel as the pay step, now listing each
  ticket with its holder and no payment rows. The Leaf "paid" mark sits at
  the panel's top right on the heading's baseline; it fades in and settles
  once, after the step has slid in. Then the way to the tickets.

  The post-purchase invite/referral parcel ("Mã mời bạn", docs/design.md) is permanently dropped
  (27 Dec 2026); keep checkout done focused on paid tickets only.
*/
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { useLang, useT } from '../../i18n';
import type { Order } from '../../api';
import { ROUTES } from '../../data/event';
import { Button } from '../../components/Button';
import { bookAgain, useBooking } from '../store';
import { pick } from '../format';
import { Receipt } from '../Receipt';
import { Stamp } from '../Stamp';
import './DoneStep.css';

export type StepProps = {
  /** True while this step is the one on screen. Timers and requests run only then. */
  active: boolean;
};

/** Wait for the booking strip to bring this step to rest before the mark arrives. */
const SLIDE_IN_MS = 520;

export function DoneStep({ active }: StepProps) {
  const t = useT();
  const lang = useLang();
  const booking = useBooking();
  const lessMotion = useReducedMotion() ?? false;

  // Keep the paid order on the panel while the strip slides away after "book more".
  const last = useRef<Order | null>(null);
  if (booking.order?.status === 'paid') last.current = booking.order;
  const order = last.current;

  // The mark arrives the first time the step is on screen with a paid order,
  // once the strip has finished sliding the step into view (spring.slide).
  const [arrive, setArrive] = useState(false);
  useEffect(() => {
    if (!active || !order || arrive) return;
    const timer = window.setTimeout(() => setArrive(true), lessMotion ? 0 : SLIDE_IN_MS);
    return () => window.clearTimeout(timer);
  }, [active, order, arrive, lessMotion]);

  if (!order) return <section data-step="Done" className="done-step" />;

  return (
    <section data-step="Done" className="done-step" aria-labelledby="done-step-heading">
      <Receipt>
        <header className="slip__head done-step__head">
          <h2 id="done-step-heading" className="receipt__heading soft">
            {t('done.heading')}
          </h2>
          <Stamp label={t('done.stamp')} show={arrive} />
        </header>

        <p className="slip__row">
          <span className="slip__label">{t('pay.order')}</span>
          <span className="slip__value slip__code-value">{order.code}</span>
        </p>

        <ul className="done-step__lines">
          {order.tickets.map((ticket) => (
            <li key={ticket.id} className="slip__row">
              <span className="slip__ticket">
                <span className="slip__seat">{ticket.seat.id}</span>
                <span className="slip__tier">{pick(ticket.tier.name, lang)}</span>
              </span>
              <span className="slip__value">{ticket.holderName}</span>
            </li>
          ))}
        </ul>
      </Receipt>

      <div className="done-step__actions">
        <Button tone="marker" href={ROUTES.tickets}>
          {t('done.tickets')}
        </Button>
        <Button tone="paper" onClick={bookAgain}>
          {t('done.again')}
        </Button>
      </div>
    </section>
  );
}
