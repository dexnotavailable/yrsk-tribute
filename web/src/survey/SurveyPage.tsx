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
import { dur, spring } from '../motion/springs';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue } from '../state/attribution';
import { useSession } from '../state/session';
import { SplitGate } from '../teaser/SplitGate';
import { subscribeRewardUpdates } from '../teaser/referral';
import { SurveyDone } from './SurveyDone';
import { SurveyFlow } from './SurveyFlow';
import './SurveyFlow.css';
import { dismissBoot } from '../motion/boot';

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
  // Finished here, this visit: keep showing the flow's own finish screen rather than swapping in
  // the "already done" one when the reward refresh arrives (that would replay the screen).
  const [finishedHere, setFinishedHere] = useState(false);
  const [checkedUserId, setCheckedUserId] = useState<string | null>(null);

  useEffect(() => {
    dismissBoot();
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
  const alreadyCompleted = Boolean(
    userId && !hasRescue && !finishedHere && checkedUserId === userId && reward?.completed,
  );

  const handleFlowBack = () => {
    if (session.user === null && !directQuery && !hasRescue) {
      setEnteredSurvey(false);
    } else {
      navigate(ROUTES.home);
    }
  };

  const stageInitial = reduced ? { opacity: 0 } : { opacity: 0, y: 12 };
  const stageAnimate = { opacity: 1, y: 0, transition: reduced ? { duration: dur.fade } : spring.settle };
  const stageExit = { opacity: 0, transition: { duration: dur.exit } };

  return (
    <div className="spage on-dark">
      <header className="spage__bar">
        <Link href={ROUTES.home} className="spage__brand" aria-label={t('header.home')}>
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
                <SurveyFlow
                  onBack={handleFlowBack}
                  onFinished={() => setFinishedHere(true)}
                  onDoneExit={() => navigate(ROUTES.home)}
                />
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
