/*
  Booking step 4: done. Paid receipt listing each standing ticket with its tier,
  optional Early Bird badge, numbered collector edition (e.g. 01/20 for TRIBUTE),
  and holder name.

  The post-purchase invite/referral parcel ("Mã mời bạn") is permanently dropped
  (27 Dec 2026); keep checkout done focused strictly on paid tickets.
*/
import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { useLang, useT } from '../../i18n';
import type { Order, OrderTicket } from '../../api';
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

function formatEdition(ticket: OrderTicket): string | null {
  if (typeof ticket.editionNumber !== 'number' || typeof ticket.editionTotal !== 'number') return null;
  return `${String(ticket.editionNumber).padStart(2, '0')}/${String(ticket.editionTotal).padStart(2, '0')}`;
}

export function DoneStep({ active }: StepProps) {
  const t = useT();
  const lang = useLang();
  const booking = useBooking();
  const lessMotion = useReducedMotion() ?? false;

  const last = useRef<Order | null>(null);
  if (booking.order?.status === 'paid') last.current = booking.order;
  const order = last.current;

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
          {order.tickets.map((ticket, index) => {
            const edition = formatEdition(ticket);
            const isStanding = ticket.standing !== false && (order.standing || ticket.seat.level === 'standing' || ticket.seat.id === 'GA');
            const labelLeft = edition
              ? t('pay.edition', { edition })
              : isStanding
                ? t('pay.ticket_item', { n: index + 1 })
                : ticket.seat.id;
            return (
              <li key={ticket.id} className="slip__row">
                <span className="slip__ticket">
                  <span className="slip__seat">{labelLeft}</span>
                  <span className="slip__tier">{pick(ticket.tier.name, lang)}</span>
                  {ticket.isEarlyBird ? <span className="slip__tag">{t('tier.eb_badge')}</span> : null}
                </span>
                <span className="slip__value">{ticket.holderName}</span>
              </li>
            );
          })}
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
