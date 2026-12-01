/*
  The bar at the bottom of the tier and seats steps: what you have chosen, the
  total, and the one button that moves on. A flat Paper bar with a hairline on
  top, fixed to the bottom of the screen; its contents sit on the gutters.

  It tells the page how tall it is (--bk-summary on <html>), so the page can
  leave that much room and nothing hides behind it.
*/
import { useEffect, useRef } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Button } from '../components/Button';
import { useLang, useT } from '../i18n';
import { dur, spring } from '../motion/springs';
import { formatVnd, pick } from './format';
import { goTo, placeOrder, ticketCount, totalVnd, useBooking } from './store';
import './SummaryBar.css';

const ROOM_VAR = '--bk-summary';

export function SummaryBar() {
  const booking = useBooking();
  const count = ticketCount(booking);
  const shown = (booking.step === 'tier' && count > 0) || booking.step === 'seats';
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
  const onSeats = booking.step === 'seats';
  const count = ticketCount(booking);
  const missing = Math.max(0, count - booking.seatIds.length);
  const lessMotion = useReducedMotion() ?? false;

  // Tell the page how much room to keep free at the bottom.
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
  // Chips fade in with a short rise and fade out in place.
  const chip = {
    initial: lessMotion ? false : ({ opacity: 0, y: 4 } as const),
    animate: { opacity: 1, y: 0 },
    exit: lessMotion ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, transition: { duration: dur.exit } },
    transition: spring.calm,
  };

  return (
    <div className="summary__inner" ref={box}>
      <div className="summary__chosen" aria-label={t('summary.label')} role="group">
        {onSeats ? (
          <ul className="summary__row summary__row--seats">
            <AnimatePresence initial={false}>
              {booking.seatIds.map((seat) => (
                <m.li key={seat} className="summary__chip summary__chip--seat" {...chip}>
                  <span className="sr-only">{t('summary.seat', { seat })}</span>
                  <span aria-hidden="true">{seat}</span>
                </m.li>
              ))}
              {missing > 0 ? (
                <m.li key="more" className="summary__more" {...chip}>
                  {t('summary.pick_more', { n: missing })}
                </m.li>
              ) : null}
            </AnimatePresence>
          </ul>
        ) : null}
        <ul className="summary__row summary__row--tiers">
          <AnimatePresence initial={false}>
            {tiers.map((tier) => (
              <m.li key={tier.id} className="summary__chip summary__chip--tier" {...chip}>
                {booking.counts[tier.id]}
                {' × '}
                {pick(tier.name, lang)}
              </m.li>
            ))}
          </AnimatePresence>
        </ul>
      </div>

      {onSeats ? (
        <button type="button" className="summary__back" onClick={() => goTo('tier')}>
          {t('summary.back')}
        </button>
      ) : null}

      <div className="summary__act">
        <p className="summary__total">
          <span className="summary__total-word">{t('summary.total')}</span>
          <span className="summary__total-sum">{formatVnd(totalVnd(booking))}</span>
        </p>
        {onSeats ? (
          <Button tone="marker" size="lg" disabled={missing > 0 || count === 0} busy={booking.busy === 'order'} onClick={() => void placeOrder()}>
            {t('summary.to_pay')}
          </Button>
        ) : (
          <Button tone="marker" size="lg" disabled={count === 0} onClick={() => goTo('seats')}>
            {t('summary.to_seats')}
          </Button>
        )}
      </div>
    </div>
  );
}
