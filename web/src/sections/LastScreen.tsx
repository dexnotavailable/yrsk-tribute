/*
  5. The last screen. The page ends in black, like end credits, on the same
  grid as the sections above: the date, time and place, the booking button
  (inverted: white), and the support address. Nothing else.
*/
import { formatShowDate, useLang, useT } from '../i18n';
import { EVENT, ROUTES } from '../data/event';
import { Button } from '../components/Button';
import { Words, fillSlots } from './text';
import './LastScreen.css';

export function LastScreen() {
  const t = useT();
  const lang = useLang();
  return (
    <section id="cuoi-trang" className="sec last on-dark">
      <div className="sec__inner">
        <div className="last__inner">
          <p className="last__when soft">
            {fillSlots(t('last.when'), {
              date: formatShowDate(lang, EVENT.date),
              time: EVENT.doors,
              venue: <Words text={EVENT.venue ?? t('poster.venue.pending')} />,
            })}
          </p>
          <div className="last__action">
            <Button tone="marker" size="lg" href={ROUTES.booking}>
              {t('poster.book')}
            </Button>
          </div>
          <p className="last__support">
            {t('last.support')}{' '}
            <a href={`mailto:${EVENT.supportEmail}`} className="last__mail">
              {EVENT.supportEmail}
            </a>
          </p>
          <p className="last__disclaimer">{t('legal.disclaimer')}</p>
        </div>
      </div>
    </section>
  );
}
