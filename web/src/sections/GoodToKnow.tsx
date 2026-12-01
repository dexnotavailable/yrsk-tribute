/*
  3. Good to know. Three plain facts as three rows between hairlines:
  a title and one sentence. No icons, no cards.
*/
import { useT, type MessageKey } from '../i18n';
import { SectionHeading } from '../components/SectionHeading';
import { Words } from './text';
import './GoodToKnow.css';

const FACTS: { title: MessageKey; body: MessageKey }[] = [
  { title: 'know.ages.title', body: 'know.ages.body' },
  { title: 'know.parking.title', body: 'know.parking.body' },
  { title: 'know.refund.title', body: 'know.refund.body' },
];

export function GoodToKnow() {
  const t = useT();
  return (
    <section id="can-biet" className="sec know" aria-labelledby="can-biet-h">
      <div className="sec__inner">
        <SectionHeading id="can-biet-h" className="sec__head">
          {t('know.heading')}
        </SectionHeading>
        <ul className="sec__body know__facts">
          {FACTS.map((fact) => (
            <li key={fact.title} className="know__fact">
              <h3 className="know__title">{t(fact.title)}</h3>
              <p className="know__body">
                <Words text={t(fact.body)} />
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
