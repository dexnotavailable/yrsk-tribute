/*
  The path at the top of the booking page: five small flat discs on one
  straight thin dotted line.

  done      solid Ink with a small Paper tick; a button back to that step when the store allows it
  current   a 2 px Ink ring, its number in Ink weight 600
  to come   a hairline ring, its number at half strength

  No lift, no size jump: a change of look is a quiet cross-fade.
*/
import { m, useReducedMotion } from 'motion/react';
import { useT, type MessageKey } from '../i18n';
import { spring } from '../motion/springs';
import { PATH, canGoTo, goTo, useBooking, type StepId } from './store';
import './StepPath.css';

type Props = {
  /** False while the first load is running: every stop stays quiet. */
  ready: boolean;
};

type Look = 'done' | 'current' | 'todo';

export function StepPath({ ready }: Props) {
  const t = useT();
  const booking = useBooking();
  const lessMotion = useReducedMotion() ?? false;
  const at = ready ? PATH.indexOf(booking.step) : -1; // -1 during login: nothing is current

  return (
    <nav className="path" aria-label={t('booking.path')}>
      <span className="path__dots" aria-hidden="true" />
      <ol className="path__stops">
        {PATH.map((step, i) => {
          const look: Look = at === -1 ? 'todo' : i < at ? 'done' : i === at ? 'current' : 'todo';
          const label = t(`booking.step.${step}` as MessageKey);
          const reachable = look === 'done' && canGoTo(step, booking) && !booking.busy;
          const disc = <Disc key={look} look={look} n={i + 1} lessMotion={lessMotion} />;
          return (
            <li key={step} className={`path__stop path__stop--${look}`} aria-current={look === 'current' ? 'step' : undefined}>
              {reachable ? (
                <button type="button" className="path__hit" onClick={() => goTo(step as StepId)}>
                  {disc}
                  <span className="path__label">{label}</span>
                </button>
              ) : (
                <span className="path__hit">
                  {disc}
                  <span className="path__label">{label}</span>
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Disc({ look, n, lessMotion }: { look: Look; n: number; lessMotion: boolean }) {
  return (
    <m.span
      className="path__disc"
      aria-hidden="true"
      // Remounted when its look changes: the new look fades in over the old place.
      initial={lessMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={spring.calm}
    >
      {look === 'done' ? (
        <svg className="path__tick" viewBox="0 0 24 24" focusable="false">
          <path d="M6 12.5 L10.5 17 L18.5 8" />
        </svg>
      ) : (
        <span className="path__number">{n}</span>
      )}
    </m.span>
  );
}
