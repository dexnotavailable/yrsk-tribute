/*
  /survey — Standalone route wrapper for the Wave 2 audience survey.
  - Strict 1-time guard for authenticated accounts: checks `api.mySurveyReward()`
    before rendering Question 1 so already-completed accounts cleanly land on
    `SurveyDone` (showing their live attached `%` discount & referral boost card)
    instead of a blank form.
  - Listens for cross-tab/same-tab reward updates (`subscribeRewardUpdates`) so
    an admin `RESET SURVEY` click in `/staff/accounts` immediately unlocks `/survey`
    for a fresh run!
*/
import { useCallback, useEffect, useState, type JSX } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link, useLocation } from 'wouter';
import { api, type SurveyReward } from '../api';
import { LangSwitch } from '../components/LangSwitch';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { ease } from '../motion/springs';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue } from '../state/attribution';
import { useSession } from '../state/session';
import { SplitGate } from '../teaser/SplitGate';
import { subscribeRewardUpdates } from '../teaser/referral';
import { SurveyDone } from './SurveyDone';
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

  const [reward, setReward] = useState<SurveyReward | null>(null);
  const [checkedUserId, setCheckedUserId] = useState<string | null>(null);

  useEffect(() => {
    document.getElementById('boot')?.remove();
  }, []);

  const userId = session.user?.id ?? null;

  const checkReward = useCallback(async () => {
    if (!userId) {
      setReward(null);
      setCheckedUserId(null);
      return;
    }
    try {
      const next = await api.mySurveyReward();
      setReward(next);
    } catch {
      // Allow proceeding cleanly if reward check transiently fails
      setReward(null);
    } finally {
      setCheckedUserId(userId);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setReward(null);
      setCheckedUserId(null);
      return;
    }
    if (hasRescue) {
      setCheckedUserId(userId);
      return;
    }

    void checkReward();

    const onFocus = () => void checkReward();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkReward();
    };
    const unsubscribeReward = subscribeRewardUpdates(() => void checkReward());
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      unsubscribeReward();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, hasRescue, checkReward]);

  const showSurvey = enteredSurvey || session.user !== null || directQuery || hasRescue;
  const waitingAuth = !showSurvey && !session.ready && api.isLoggedIn();
  const waitingRewardCheck = Boolean(userId && !hasRescue && checkedUserId !== userId);
  const alreadyCompleted = Boolean(userId && !hasRescue && checkedUserId === userId && reward?.completed);

  const handleFlowBack = () => {
    if (session.user === null && !directQuery && !hasRescue) {
      setEnteredSurvey(false);
    } else {
      navigate(ROUTES.home);
    }
  };

  const stageInitial = reduced ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.99 };
  const stageAnimate = { opacity: 1, y: 0, scale: 1, transition: { duration: 0.3, ease: ease.out } };
  const stageExit = reduced
    ? { opacity: 0, transition: { duration: 0.14 } }
    : { opacity: 0, y: -16, scale: 0.985, transition: { duration: 0.2, ease: ease.out } };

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
        {waitingAuth || waitingRewardCheck ? (
          <div className="spage__loading" role="status" aria-live="polite">
            <span className="spage__loading-dot" aria-hidden="true" />
            <span>{t('boot.loading')}</span>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            {alreadyCompleted && reward ? (
              <m.div
                key="already-done"
                initial={stageInitial}
                animate={stageAnimate}
                exit={stageExit}
              >
                <SurveyDone
                  responseId=""
                  initialCoupon={null}
                  initialReward={reward}
                  onExit={() => navigate(ROUTES.home)}
                />
              </m.div>
            ) : showSurvey ? (
              <m.div
                key="flow"
                initial={stageInitial}
                animate={stageAnimate}
                exit={stageExit}
              >
                <SurveyFlow onBack={handleFlowBack} onDoneExit={() => navigate(ROUTES.home)} />
              </m.div>
            ) : (
              <m.div
                key="gate"
                initial={stageInitial}
                animate={stageAnimate}
                exit={stageExit}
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
