/*
  Booking step 3: pay. Flat receipt listing each standing ticket, explicit
  Early Bird markdown and Wave 2 survey discount lines, exact integer VND total
  (NO 1,000đ rounding), VietQR image pre-filling exact amount & transfer note,
  copyable bank details, and the 15-minute hold countdown.
*/
import { useRef } from 'react';
import { useLang, useT } from '../../i18n';
import type { Order, OrderTicket } from '../../api';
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

function formatEdition(ticket: OrderTicket): string | null {
  if (typeof ticket.editionNumber !== 'number' || typeof ticket.editionTotal !== 'number') return null;
  return `${String(ticket.editionNumber).padStart(2, '0')}/${String(ticket.editionTotal).padStart(2, '0')}`;
}

export function PayStep({ active }: StepProps) {
  const t = useT();
  const lang = useLang();
  const booking = useBooking();

  const last = useRef<Order | null>(null);
  const live = booking.order;
  if (live && (live.status === 'held' || live.status === 'expired')) last.current = live;
  const order = last.current;
  if (!order) return <section data-step="Pay" className="pay-step" />;

  const expired = order.status === 'expired';
  const payment = order.payment;
  const busy = booking.busy;
  const ebDiscountVnd = order.ebDiscountVnd ?? 0;
  const couponDiscountVnd = order.couponDiscountVnd ?? 0;
  const subtotalVnd = order.subtotalVnd ?? order.totalVnd + ebDiscountVnd + couponDiscountVnd;
  const hasDiscounts = ebDiscountVnd > 0 || couponDiscountVnd > 0;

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
          {order.tickets.map((ticket, index) => {
            const edition = formatEdition(ticket);
            const isStanding = ticket.standing !== false && (order.standing || ticket.seat.level === 'standing' || ticket.seat.id === 'GA');
            const labelLeft = edition
              ? t('pay.edition', { edition })
              : isStanding
                ? t('pay.ticket_item', { n: index + 1 })
                : ticket.seat.id;
            const linePrice = ticket.basePriceVnd ?? ticket.priceVnd;
            return (
              <li key={ticket.id} className="slip__row">
                <span className="slip__ticket">
                  <span className="slip__seat">{labelLeft}</span>
                  <span className="slip__tier">{pick(ticket.tier.name, lang)}</span>
                  {ticket.isEarlyBird ? <span className="slip__tag">{t('tier.eb_badge')}</span> : null}
                </span>
                <span className="slip__value">{formatVnd(linePrice)}</span>
              </li>
            );
          })}
        </ul>

        {hasDiscounts ? (
          <p className="slip__row">
            <span className="slip__label">{t('pay.subtotal')}</span>
            <span className="slip__value">{formatVnd(subtotalVnd)}</span>
          </p>
        ) : null}

        {ebDiscountVnd > 0 ? (
          <p className="slip__row slip__row--discount">
            <span className="slip__label">{t('pay.eb_discount')}</span>
            <span className="slip__value">{`−${formatVnd(ebDiscountVnd)}`}</span>
          </p>
        ) : null}

        {couponDiscountVnd > 0 ? (
          <p className="slip__row slip__row--discount">
            <span className="slip__label">
              {t('pay.coupon_discount', { code: order.couponCode ?? 'Wave 2' })}
            </span>
            <span className="slip__value">{`−${formatVnd(couponDiscountVnd)}`}</span>
          </p>
        ) : null}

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
