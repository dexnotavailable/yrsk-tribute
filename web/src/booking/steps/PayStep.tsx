/*
  Booking step 4: pay. One flat panel that reads top to bottom as a plain
  table: the heading and order code, one row per ticket, the total, "no
  refunds", then how to pay (the QR, and rows to copy for people typing the
  transfer by hand), and the time left on the seats.

  The store asks the server every 3 seconds whether the money has arrived;
  this step only shows the state. When the hold runs out the panel stays,
  and the payment part gives way to what happened and the way back.
*/
import { useRef } from 'react';
import { useLang, useT } from '../../i18n';
import type { Order } from '../../api';
import { EVENT } from '../../data/event';
import { Button } from '../../components/Button';
import { cancelOrder, testPay, useBooking } from '../store';
import { formatVnd, pick } from '../format';
import { FailureNote } from '../FailureNote';
import { Receipt } from '../Receipt';
import { CopyRow } from '../CopyRow';
import { HoldBar } from '../HoldBar';
import './PayStep.css';

export type StepProps = {
  /** True while this step is the one on screen. Timers and requests run only then. */
  active: boolean;
};

/** The QR's own address with "download=true" added, for "save QR image". */
function downloadUrl(url: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}download=true`;
}

export function PayStep({ active }: StepProps) {
  const t = useT();
  const lang = useLang();
  const booking = useBooking();

  // Keep the last held order on the panel while the strip slides on to "done".
  const last = useRef<Order | null>(null);
  const live = booking.order;
  if (live && (live.status === 'held' || live.status === 'expired')) last.current = live;
  const order = last.current;
  if (!order) return <section data-step="Pay" className="pay-step" />;

  const expired = order.status === 'expired';
  const payment = order.payment;
  const busy = booking.busy;

  return (
    <section data-step="Pay" className="pay-step" aria-labelledby="pay-step-heading">
      <Receipt className="pay-step__receipt">
        <header className="slip__head">
          <h2 id="pay-step-heading" className="receipt__heading soft">
            {t('pay.heading')}
          </h2>
        </header>

        <p className="slip__row">
          <span className="slip__label">{t('pay.order')}</span>
          <span className="slip__value slip__code-value">{order.code}</span>
        </p>

        <ul>
          {order.tickets.map((ticket) => (
            <li key={ticket.id} className="slip__row">
              <span className="slip__ticket">
                <span className="slip__seat">{ticket.seat.id}</span>
                <span className="slip__tier">{pick(ticket.tier.name, lang)}</span>
              </span>
              <span className="slip__value">{formatVnd(ticket.priceVnd)}</span>
            </li>
          ))}
        </ul>

        <p className="slip__row slip__total">
          <span className="slip__label">{t('summary.total')}</span>
          <span className="slip__total-value">{formatVnd(order.totalVnd)}</span>
        </p>

        <p className="slip__text">{t('pay.no_refund')}</p>

        {expired ? (
          <div className="pay-step__expired" role="status">
            <h3 className="pay-step__expired-title">{t('pay.expired.title')}</h3>
            <p className="pay-step__expired-body">{t('pay.expired.body', { email: EVENT.supportEmail })}</p>
            <Button tone="marker" busy={busy === 'cancel'} onClick={() => void cancelOrder()}>
              {t('pay.expired.again')}
            </Button>
          </div>
        ) : payment ? (
          <>
            <div className="pay-step__qr">
              {payment.qrImageUrl ? (
                <>
                  <img className="pay-step__qr-img" src={payment.qrImageUrl} width={220} height={220} alt="QR" />
                  <a className="pay-step__qr-save" href={downloadUrl(payment.qrImageUrl)} download>
                    {t('pay.save_qr')}
                  </a>
                </>
              ) : (
                <div className="pay-step__qr-empty">
                  <p>{t('pay.no_account')}</p>
                </div>
              )}
            </div>

            <div className="pay-step__rows">
              <CopyRow label={t('pay.bank')} value={payment.bankName} copy={null} plain />
              <CopyRow label={t('pay.account')} value={payment.accountNumber} copy={payment.accountNumber} />
              <CopyRow label={t('pay.account_name')} value={payment.accountName} copy={payment.accountName} />
              <CopyRow label={t('pay.amount')} value={formatVnd(payment.amountVnd)} copy={String(payment.amountVnd)} />
              <CopyRow label={t('pay.note')} value={payment.note} copy={payment.note} important />
            </div>

            <div className="pay-step__hold">
              <HoldBar order={order} active={active} />
            </div>
          </>
        ) : null}
      </Receipt>

      {!expired ? <p className="pay-step__waiting">{t('pay.waiting')}</p> : null}

      <div className="pay-step__actions">
        <FailureNote during={['test-pay', 'cancel']} className="pay-step__failure" />
        {!expired && payment?.testPay ? (
          <button
            type="button"
            className="pay-step__test"
            aria-busy={busy === 'test-pay' || undefined}
            onClick={() => {
              if (busy) return;
              void testPay();
            }}
          >
            {t('pay.test')}
          </button>
        ) : null}
        {!expired ? (
          <button
            type="button"
            className="pay-step__cancel"
            aria-busy={busy === 'cancel' || undefined}
            onClick={() => {
              if (busy) return;
              void cancelOrder();
            }}
          >
            {t('pay.cancel')}
          </button>
        ) : null}
      </div>
    </section>
  );
}
