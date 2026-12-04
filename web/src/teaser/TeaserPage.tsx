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
  const [discordCopied, setDiscordCopied] = useState(false);
  const discordTimerRef = useRef<number | null>(null);
  const prevInitialRef = useRef(initialView);

  useEffect(() => {
    document.getElementById('boot')?.remove();
    return () => {
      if (discordTimerRef.current !== null) window.clearTimeout(discordTimerRef.current);
    };
  }, []);

  const handleCopyDiscord = async () => {
    const handle = 'dexnotavailable';
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(handle);
      } else {
        const area = document.createElement('textarea');
        area.value = handle;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.top = '-9999px';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
    } catch {
      // ignore clipboard restriction; still show feedback
    }
    setDiscordCopied(true);
    if (discordTimerRef.current !== null) window.clearTimeout(discordTimerRef.current);
    discordTimerRef.current = window.setTimeout(() => setDiscordCopied(false), 1800);
  };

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
                <KodomareLogo className="teaser__logo" onDark />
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
                <p className="teaser__cta-sub">{t('teaser.cta_sub')}</p>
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
          <button
            type="button"
            className="teaser__foot-link teaser__foot-copy"
            onClick={() => void handleCopyDiscord()}
            title="Discord: dexnotavailable"
          >
            <svg className="teaser__foot-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
            </svg>
            <span>Discord: dexnotavailable</span>
            {discordCopied ? (
              <span className="teaser__foot-copied" role="status" aria-live="polite">
                {t('teaser.discord_copied')}
              </span>
            ) : null}
          </button>
          <span className="teaser__foot-sep" aria-hidden="true">·</span>
          <a href={`mailto:${EVENT.supportEmail}`} className="teaser__foot-link">
            {EVENT.supportEmail}
          </a>
          <span className="teaser__foot-sep" aria-hidden="true">·</span>
          <Link href={ROUTES.privacy} className="teaser__foot-link">
            {t('teaser.privacy')}
          </Link>
        </footer>
      ) : null}
    </div>
  );
}
