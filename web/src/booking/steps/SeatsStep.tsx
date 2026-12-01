/*
  Booking step 3: the seats. The heading with the legend on its baseline, then
  the hall as a flat chart filling the screen down to the frame's bottom bar (which holds the chosen
  seats and the pay button). The chart lives in ../seatmap.

  While this step is on screen it asks for the hall again every 20 seconds
  (only while the tab is visible), so seats other people take turn hatched.
*/
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { LoadingLine } from '../../components/LoadingLine';
import { FailureNote } from '../FailureNote';
import { refreshHall, ticketCount, useBooking } from '../store';
import { SeatMap } from '../seatmap/SeatMap';
import { Legend } from '../seatmap/Legend';
import '../seatmap/SeatMap.css';
import './SeatsStep.css';

export type StepProps = {
  /** True while this step is the one on screen. Timers and requests run only then. */
  active: boolean;
};

/** How often the map is asked for again while the step is open. */
const REFRESH_MS = 20_000;

export function SeatsStep({ active }: StepProps) {
  const t = useT();
  const booking = useBooking();
  const { hall, seatIds, failure } = booking;

  useEffect(() => {
    if (!active) return;
    void refreshHall();
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshHall();
    }, REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void refreshHall();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [active]);

  const hallFailed = failure?.during === 'hall';

  return (
    <section className="seats-step">
      <header className="seats-step__head">
        <div className="seats-step__title">
          <h2 className="seats-step__heading">{t('seats.heading')}</h2>
          {hall?.layout.standIn ? <p className="seats-step__standin">{t('seats.standin')}</p> : null}
        </div>
        <Legend />
      </header>

      <div className="seats-step__map">
        {hall ? <SeatMap hall={hall} seatIds={seatIds} canPick={ticketCount(booking) > 0} /> : null}
        {!hall && !hallFailed ? (
          <div className="seats-step__center">
            <LoadingLine text={t('seats.loading')} />
          </div>
        ) : null}
        <div className={hall ? 'seats-step__notes' : 'seats-step__center'}>
          <FailureNote during={['hall']} onRetry={() => void refreshHall()} />
          <FailureNote during={['order']} />
        </div>
      </div>
    </section>
  );
}
