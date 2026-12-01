/*
  The time left on the held seats: one line with minutes:seconds, and a 4 px
  flat bar that drains from full to empty over the hold.

  Every number is worked out from the server's clock (`serverNow()`), the
  order's `createdAt` and `holdExpiresAt`, never the phone's own time. The
  text ticks once a second; the fill moves by transform, gliding linearly
  between ticks so it drains smoothly. Under two minutes left, the time and
  the bar turn Coral. Runs only while `active`.
*/
import { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { useT } from '../i18n';
import type { Order } from '../api';
import { serverNow } from './store';
import { formatCountdown } from './format';
import './HoldBar.css';

const LOW_MS = 2 * 60 * 1000;

type Props = {
  order: Pick<Order, 'createdAt' | 'holdExpiresAt'>;
  active: boolean;
};

export function HoldBar({ order, active }: Props) {
  const t = useT();
  const lessMotion = useReducedMotion() ?? false;
  const start = Date.parse(order.createdAt);
  const end = Date.parse(order.holdExpiresAt);
  const total = Math.max(1, end - start);

  const [now, setNow] = useState(() => serverNow());
  useEffect(() => {
    if (!active) return;
    setNow(serverNow());
    // Tick on the server's whole seconds, so the digits change evenly.
    let timer = 0;
    const untilNextSecond = () => {
      const rest = (end - serverNow()) % 1000;
      return (rest > 0 ? rest : 1000) + 15;
    };
    const tick = () => {
      setNow(serverNow());
      timer = window.setTimeout(tick, untilNextSecond());
    };
    timer = window.setTimeout(tick, untilNextSecond());
    return () => window.clearTimeout(timer);
  }, [active, end]);

  const left = Math.max(0, end - now);
  const share = Math.min(1, left / total);
  const low = left < LOW_MS;
  const time = formatCountdown(left);
  const [before, after] = t('pay.hold', { time: '\u0000' }).split('\u0000');

  return (
    <div className={['holdbar', low ? 'holdbar--low' : ''].filter(Boolean).join(' ')}>
      <p className="holdbar__line">
        {before}
        <span className="holdbar__time">{time}</span>
        {after}
      </p>
      <div
        className="holdbar__track"
        role="progressbar"
        aria-label={t('pay.hold', { time: '' }).trim()}
        aria-valuemin={0}
        aria-valuemax={Math.round(total / 1000)}
        aria-valuenow={Math.ceil(left / 1000)}
        aria-valuetext={time}
      >
        <div
          className="holdbar__fill"
          style={{
            transform: `scaleX(${share})`,
            transition: lessMotion || !active ? 'none' : undefined,
          }}
        />
      </div>
    </div>
  );
}
