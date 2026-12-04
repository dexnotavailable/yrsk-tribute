/*
  Dark Teaser landing page (`/` when siteMode === 'teaser', or `/teaser`, `/survey`).
  Pure #0A0A0A editorial stillness: one focal column (YORUSHIKA Tribute masthead,
  Kodomare brand mark, HA NOI, VIETNAM · COMING SOON, and the survey/coupon CTA),
  transitioning cleanly into the Split Gate and the Audience Survey flow.
*/
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Link } from 'wouter';
import { LangSwitch } from '../components/LangSwitch';
import { EVENT, ROUTES } from '../data/event';
import { useT } from '../i18n';
import { spring } from '../motion/springs';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue } from '../state/attribution';
import { logOut, useSession } from '../state/session';
import { SurveyFlow } from '../survey/SurveyFlow';
import { SplitGate } from './SplitGate';
import './TeaserPage.css';

export type TeaserView = 'landing' | 'gate' | 'survey';

export type TeaserPageProps = {
  initialView?: TeaserView;
};

function resolveInitialView(initialView?: TeaserView): TeaserView {
  if (getPendingSurveyRescue()) return 'survey';
  if (typeof window !== 'undefined') {
    try {
      const param = new URLSearchParams(window.location.search).get('view');
      if (param === 'gate' || param === 'survey' || param === 'landing') {
        return param;
      }
    } catch {
      // ignore malformed URL state
    }
  }
  return initialView ?? 'landing';
}

function buildSurveyRedirectPath(): string {
  if (typeof window === 'undefined') return '/?view=survey';
  const params = new URLSearchParams(window.location.search);
  params.set('view', 'survey');
  return `${window.location.pathname}?${params.toString()}`;
}

function clearViewQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('view')) return;
    url.searchParams.delete('view');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState(null, '', clean);
  } catch {
    // ignore history restriction
  }
}

export function TeaserPage(props?: TeaserPageProps) {
  const initialView = props?.initialView;
  const t = useT();
  const session = useSession();
  const [view, setView] = useState<TeaserView>(() => resolveInitialView(initialView));
  const prevInitialRef = useRef(initialView);

  useEffect(() => {
    document.getElementById('boot')?.remove();
  }, []);

  useEffect(() => {
    if (prevInitialRef.current !== initialView) {
      prevInitialRef.current = initialView;
      setView(resolveInitialView(initialView));
    }
  }, [initialView]);

  const goToLanding = useCallback(() => {
    clearViewQueryParam();
    setView('landing');
  }, []);

  const handleStart = () => {
    if (session.user) {
      setView('survey');
    } else {
      setView('gate');
    }
  };

  return (
    <div className="teaser on-dark" data-view={view}>
      <header className="teaser__bar">
        <div className="teaser__bar-left">
          {view !== 'landing' ? (
            <button type="button" className="teaser__back" onClick={goToLanding}>
              <span aria-hidden="true">←</span>
              <span>{t('teaser.back')}</span>
            </button>
          ) : session.user ? (
            <div className="teaser__account">
              <span className="teaser__account-email" title={session.user.email}>
                {t('teaser.signed_in_as', { email: session.user.email })}
              </span>
              <button
                type="button"
                className="teaser__signout"
                onClick={() => void logOut()}
              >
                {t('header.logout')}
              </button>
            </div>
          ) : null}
        </div>

        <div className="teaser__bar-right">
          <LangSwitch ground="dark" />
        </div>
      </header>

      <main className="teaser__main">
        <AnimatePresence mode="wait" initial={false}>
          {view === 'landing' ? (
            <m.div
              key="landing"
              className="teaser__landing"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={spring.land}
            >
              <h1 className="teaser__masthead">
                <span className="teaser__title-main">{t('teaser.title.main')}</span>
                <span className="teaser__title-sub">{t('teaser.title.sub')}</span>
              </h1>

              <div className="teaser__brand">
                <span className="teaser__brand-plate">
                  <KodomareLogo className="teaser__logo" />
                </span>
              </div>

              <span className="teaser__rule" aria-hidden="true" />

              <p className="teaser__meta">
                <span>{t('teaser.location')}</span>
                <span className="teaser__dot" aria-hidden="true">·</span>
                <span>{t('teaser.coming_soon')}</span>
              </p>

              <div className="teaser__action">
                <button type="button" className="teaser__cta" onClick={handleStart}>
                  {t('teaser.cta')}
                </button>
              </div>
            </m.div>
          ) : view === 'gate' ? (
            <m.div
              key="gate"
              className="teaser__stage"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={spring.calm}
            >
              {/* Top corner bar carries the back control so we avoid duplicating it inside the center. */}
              <SplitGate
                onAuthenticated={() => setView('survey')}
                onAnonymous={() => setView('survey')}
                redirectPath={buildSurveyRedirectPath()}
              />
            </m.div>
          ) : (
            <m.div
              key="survey"
              className="teaser__stage"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={spring.calm}
            >
              <SurveyFlow onBack={goToLanding} onDoneExit={goToLanding} />
            </m.div>
          )}
        </AnimatePresence>
      </main>

      {view === 'landing' ? (
        <footer className="teaser__foot">
          <Link href={ROUTES.privacy} className="teaser__foot-link">
            {t('teaser.privacy')}
          </Link>
          <span className="teaser__foot-sep" aria-hidden="true">·</span>
          <a href={`mailto:${EVENT.supportEmail}`} className="teaser__foot-link">
            {EVENT.supportEmail}
          </a>
        </footer>
      ) : null}
    </div>
  );
}
