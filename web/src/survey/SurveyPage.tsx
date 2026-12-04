/*
  /survey — Standalone route wrapper for the Wave 2 audience survey.
  Removes #boot on mount, frames a quiet #0A0A0A dark editorial viewport with
  the wide Kodomare mark (back to /) and LangSwitch, and routes straight into
  SurveyFlow when signed in, returning from OAuth (?view=survey / pending rescue),
  or continuing anonymously; otherwise presents SplitGate.
*/
import { useEffect, useState, type JSX } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link, useLocation } from 'wouter';
import { api } from '../api';
import { LangSwitch } from '../components/LangSwitch';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { ease } from '../motion/springs';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue } from '../state/attribution';
import { useSession } from '../state/session';
import { SplitGate } from '../teaser/SplitGate';
import { SurveyFlow } from './SurveyFlow';
import './SurveyFlow.css';

function hasViewSurveyQuery(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('view') === 'survey';
  } catch {
    return false;
  }
}

export function SurveyPage(): JSX.Element {
  const t = useT();
  const session = useSession();
  const reduced = useReducedMotion() ?? false;
  const [, navigate] = useLocation();

  const [directQuery] = useState<boolean>(() => hasViewSurveyQuery());
  const [hasRescue] = useState<boolean>(() => getPendingSurveyRescue() !== null);
  const [enteredSurvey, setEnteredSurvey] = useState<boolean>(() => directQuery || hasRescue);

  useEffect(() => {
    document.getElementById('boot')?.remove();
  }, []);

  const showSurvey = enteredSurvey || session.user !== null || directQuery || hasRescue;
  const waitingAuth = !showSurvey && !session.ready && api.isLoggedIn();

  const handleFlowBack = () => {
    if (session.user === null && !directQuery && !hasRescue) {
      setEnteredSurvey(false);
    } else {
      navigate(ROUTES.home);
    }
  };

  return (
    <div className="spage on-dark">
      <div className="spage__frame" aria-hidden="true" />
      <header className="spage__bar">
        <Link href={ROUTES.home} className="spage__brand" aria-label={t('header.home')}>
          <svg className="spage__back-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M10.5 3.5L5.5 8L10.5 12.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
          </svg>
          <KodomareLogo className="spage__logo" onDark />
        </Link>

        <LangSwitch ground="dark" />
      </header>

      <main className="spage__main">
        {waitingAuth ? null : (
          <AnimatePresence mode="wait">
            {showSurvey ? (
              <m.div
                key="flow"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.3, ease: ease.out } }}
                exit={
                  reduced
                    ? { opacity: 0, transition: { duration: 0.14 } }
                    : { opacity: 0, y: -16, scale: 0.985, transition: { duration: 0.2, ease: ease.out } }
                }
              >
                <SurveyFlow onBack={handleFlowBack} onDoneExit={() => navigate(ROUTES.home)} />
              </m.div>
            ) : (
              <m.div
                key="gate"
                initial={reduced ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.99 }}
                animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.3, ease: ease.out } }}
                exit={
                  reduced
                    ? { opacity: 0, transition: { duration: 0.14 } }
                    : { opacity: 0, y: -16, scale: 0.985, transition: { duration: 0.2, ease: ease.out } }
                }
              >
                <SplitGate
                  onAuthenticated={() => setEnteredSurvey(true)}
                  onAnonymous={() => setEnteredSurvey(true)}
                  onBack={() => navigate(ROUTES.home)}
                  redirectPath={`${ROUTES.survey}?view=survey`}
                />
              </m.div>
            )}
          </AnimatePresence>
        )}
      </main>
    </div>
  );
}

export default SurveyPage;
