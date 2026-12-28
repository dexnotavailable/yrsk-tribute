/*
  `/privacy`: bilingual Privacy & Data Deletion page.
  Adapts seamlessly to the active site ground: #0A0A0A in teaser mode and
  Paper (#F6F5F1) in full concert mode.
*/
import { useEffect } from 'react';
import { Link } from 'wouter';
import { LangSwitch } from '../components/LangSwitch';
import { RuleMark } from '../components/Marks';
import { Icon } from '../components/icons/Icon';
import { EVENT, ROUTES } from '../data/event';
import { useT } from '../i18n';
import { fillSlots } from '../sections/text';
import { useSiteMode } from '../state/siteMode';
import './PrivacyPage.css';

/** "1. Thông tin..." -> a muted number on its own column, then the title. The words are unchanged. */
function Heading({ text }: { text: string }) {
  const match = /^(\d+)\.\s+(.*)$/.exec(text);
  return (
    <h2 className="privacy__heading">
      {match ? (
        <>
          <span className="privacy__num">{match[1]}.</span>
          <span>{match[2]}</span>
        </>
      ) : (
        text
      )}
    </h2>
  );
}

export function PrivacyPage() {
  const t = useT();
  const siteMode = useSiteMode();
  const ground: 'dark' | 'light' = siteMode === 'teaser' ? 'dark' : 'light';

  useEffect(() => {
    document.getElementById('boot')?.remove();
  }, []);

  return (
    <div
      className={ground === 'dark' ? 'privacy on-dark' : 'privacy'}
      data-ground={ground}
    >
      <header className="privacy__bar">
        <Link href={ROUTES.home} className="privacy__back">
          <Icon name="arrow-left" className="privacy__back-icon" />
          <span>{t('privacy.back')}</span>
        </Link>
        <LangSwitch ground={ground} />
      </header>

      <main className="privacy__main">
        <article className="privacy__article">
          <header className="privacy__header">
            <h1 className="privacy__title">{t('privacy.title')}</h1>
            <p className="privacy__updated">{t('privacy.updated')}</p>
            <p className="privacy__intro">{t('privacy.intro')}</p>
          </header>

          <section className="privacy__section">
            <Heading text={t('privacy.s1.title')} />
            <p className="privacy__body">{t('privacy.s1.body')}</p>
          </section>

          <section className="privacy__section">
            <Heading text={t('privacy.s2.title')} />
            <p className="privacy__body">{t('privacy.s2.body')}</p>
          </section>

          <section className="privacy__section">
            <Heading text={t('privacy.s3.title')} />
            <p className="privacy__body">
              {fillSlots(t('privacy.s3.body'), {
                email: (
                  <a href={`mailto:${EVENT.supportEmail}`} className="privacy__mail">
                    {EVENT.supportEmail}
                  </a>
                ),
              })}
            </p>
          </section>

          <footer className="privacy__footer">
            <RuleMark width={72} className="privacy__mark" />
            <p className="privacy__disclaimer">{t('legal.disclaimer')}</p>
            <Link href={ROUTES.home} className="privacy__back">
              <Icon name="arrow-left" className="privacy__back-icon" />
              <span>{t('privacy.back')}</span>
            </Link>
          </footer>
        </article>
      </main>
    </div>
  );
}
