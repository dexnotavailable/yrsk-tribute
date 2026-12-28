/*
  The bar at the bottom of the ticket-picker step: chosen tier chips, live
  Early Bird & Wave 2 survey discount badges, exact total (no 1,000đ rounding),
  and the single "Thanh toán" button that holds the order and opens PayStep.
*/
import { useEffect, useRef } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Button } from '../components/Button';
import { useLang, useT } from '../i18n';
import { dur, spring } from '../motion/springs';
import { formatVnd, pick } from './format';
import { estimateCheckout, placeOrder, ticketCount, useBooking } from './store';
import './SummaryBar.css';

const ROOM_VAR = '--bk-summary';

export function SummaryBar() {
  const booking = useBooking();
  const count = ticketCount(booking);
  const shown = booking.step === 'tier' && count > 0;
  const lessMotion = useReducedMotion() ?? false;

  useEffect(() => {
    if (!shown) document.documentElement.style.setProperty(ROOM_VAR, '0px');
  }, [shown]);
  useEffect(
    () => () => {
      document.documentElement.style.removeProperty(ROOM_VAR);
    },
    [],
  );

  return (
    <AnimatePresence initial={false}>
      {shown ? (
        <m.aside
          key="summary"
          className="summary"
          initial={lessMotion ? false : { y: '100%' }}
          animate={{ y: 0 }}
          exit={lessMotion ? { opacity: 0, transition: { duration: 0 } } : { y: '110%', transition: { duration: dur.exit * 1.6, ease: [0.4, 0, 1, 1] } }}
          transition={spring.slide}
        >
          <BarInside />
        </m.aside>
      ) : null}
    </AnimatePresence>
  );
}

function BarInside() {
  const t = useT();
  const lang = useLang();
  const booking = useBooking();
  const box = useRef<HTMLDivElement>(null);
  const estimate = estimateCheckout(booking);
  const count = estimate.ticketCount;
  const lessMotion = useReducedMotion() ?? false;

  useEffect(() => {
    const el = box.current?.parentElement;
    if (!el) return;
    const measure = () => document.documentElement.style.setProperty(ROOM_VAR, `${el.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const tiers = booking.tiers.filter((tier) => (booking.counts[tier.id] ?? 0) > 0);
  const chip = {
    initial: lessMotion ? false : ({ opacity: 0, y: 4 } as const),
    animate: { opacity: 1, y: 0 },
    exit: lessMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, transition: { duration: dur.exit } },
    transition: spring.calm,
  };

  return (
    <div className="summary__inner" ref={box}>
      <div className="summary__chosen" aria-label={t('summary.label')} role="group">
        <ul className="summary__row summary__row--tiers">
          <AnimatePresence initial={false}>
            {tiers.map((tier) => (
              <m.li key={tier.id} className="summary__chip summary__chip--tier" {...chip}>
                {booking.counts[tier.id]}
                {' × '}
                {pick(tier.name, lang)}
              </m.li>
            ))}
            {estimate.ebDiscountVnd > 0 ? (
              <m.li key="eb" className="summary__chip summary__chip--saved" {...chip}>
                {t('summary.saved_eb', { amount: formatVnd(estimate.ebDiscountVnd) })}
              </m.li>
            ) : null}
            {estimate.couponDiscountVnd > 0 ? (
              <m.li key="coupon" className="summary__chip summary__chip--saved" {...chip}>
                {t('summary.saved_coupon', { amount: formatVnd(estimate.couponDiscountVnd) })}
              </m.li>
            ) : null}
          </AnimatePresence>
        </ul>
      </div>

      <div className="summary__act">
        <p className="summary__total">
          <span className="summary__total-word">{t('summary.total')}</span>
          <span className="summary__total-sum">{formatVnd(estimate.totalVnd)}</span>
        </p>
        <Button
          tone="marker"
          size="lg"
          disabled={count === 0}
          busy={booking.busy === 'order'}
          onClick={() => void placeOrder()}
        >
          {t('summary.to_pay')}
        </Button>
      </div>
    </div>
  );
}
