/*
  /survey — Standalone route wrapper for the Wave 2 audience survey.
  - Strict 1-time guard for authenticated accounts: checks `api.mySurveyReward()`
    before rendering Question 1 so already-completed accounts cleanly land on
    `SurveyDone` (showing their live attached `%` discount & referral boost card)
    instead of a blank form.
  - Listens for cross-tab/same-tab reward updates (`subscribeRewardUpdates`) so
    an admin `RESET SURVEY` click in `/staff/accounts` immediately unlocks `/survey`
    for a fresh run!
  - Moves between its screens exactly like the survey embedded in the homepage (TeaserPage):
    camera travel through layers (DepthStage). Opened directly, the first screen arrives from
    depth and the corner mark comes in from the left edge with the logo whip (SwingMark).
  - Browser history (REQ-011, flowHistory.ts): gate -> questions and each next question are
    history entries, as on the homepage, so Back steps back a screen. The entry the page opened
    on is the bottom one: Back from there leaves to wherever the visitor came from.
*/
import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { Link, useLocation } from 'wouter';
import { api, type SurveyReward } from '../api';
import { LangSwitch } from '../components/LangSwitch';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { DepthStage } from '../motion/DepthStage';
import { SwingMark } from '../motion/SwingMark';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue, trackReferralEvent } from '../state/attribution';
import { useSession } from '../state/session';
import { prefetchAuthProviders } from '../teaser/OAuthButtons';
import { SplitGate } from '../teaser/SplitGate';
import { getReferrerCode, normalizeReferralCode, saveReferrerCode, subscribeRewardUpdates } from '../teaser/referral';
import { SurveyDone } from './SurveyDone';
import { SurveyFlow } from './SurveyFlow';
import { goHome, isStale, pushEntry, readPosition, retagEntry, stepBack, subscribeFlow, tagEntry } from './flowHistory';
import './SurveyFlow.css';
import { dismissBoot } from '../motion/boot';

type Screen = 'loading' | 'gate' | 'flow' | 'done' | 'closed';
const SCREEN_DEPTH: Record<Screen, number> = { loading: 0, gate: 1, flow: 2, done: 2, closed: 2 };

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
  const [, navigate] = useLocation();

  const [directQuery] = useState<boolean>(() => hasViewSurveyQuery());
  const [hasRescue] = useState<boolean>(() => getPendingSurveyRescue() !== null);
  // Back, Forward or a reload onto one of our entries: it says gate or questions.
  const [enteredSurvey, setEnteredSurvey] = useState<boolean>(
    () => directQuery || hasRescue || readPosition()?.view === 'survey',
  );
  // Opened on an entry left over from a survey already sent: on to the homepage instead.
  const [staleOnOpen] = useState<boolean>(() => !hasRescue && isStale(readPosition()));

  const [reward, setReward] = useState<SurveyReward | null>(null);
  // Finished here, this visit: keep showing the flow's own finish screen rather than swapping in
  // the "already done" one when the reward refresh arrives (that would replay the screen).
  const [finishedHere, setFinishedHere] = useState(hasRescue);
  const [checkedUserId, setCheckedUserId] = useState<string | null>(null);
  const [surveyClosed, setSurveyClosed] = useState(false);
  const [clockChecked, setClockChecked] = useState(false);

  useEffect(() => {
    dismissBoot();
    prefetchAuthProviders();
    let alive = true;
    api
      .serverTime()
      .then((clock) => {
        if (alive) setSurveyClosed(Boolean(clock.surveyClosed));
      })
      .catch(() => {
        // Keep open on transient network error; server RPC enforces the hard cutoff.
      })
      .finally(() => {
        if (alive) setClockChecked(true);
      });
    try {
      const url = new URL(window.location.href);
      const fromQuery = normalizeReferralCode(url.searchParams.get('r') ?? url.searchParams.get('ref'));
      if (fromQuery) {
        saveReferrerCode(fromQuery);
        void trackReferralEvent('visit', fromQuery);
        if (url.searchParams.get('r') !== fromQuery || url.searchParams.has('ref')) {
          url.searchParams.set('r', fromQuery);
          url.searchParams.delete('ref');
          window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        }
      } else {
        const stored = getReferrerCode();
        if (stored && !url.searchParams.has('r')) {
          url.searchParams.set('r', stored);
          window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        }
      }
    } catch {
      // ignore URL or history restrictions
    }
    return () => {
      alive = false;
    };
  }, []);

  const userId = session.user?.id ?? null;
  const userRef = useRef(session.user);
  userRef.current = session.user;

  /* ---- Browser history ---- */

  useEffect(() => {
    // The entry the page opened on: the gate, or the questions for anyone who skips the gate.
    tagEntry(enteredSurvey || api.isLoggedIn() ? 'survey' : 'gate');
    if (staleOnOpen && !goHome()) navigate(ROUTES.home, { replace: true });
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(
    () =>
      subscribeFlow(({ position, direction, home }) => {
        if (home) {
          // A finished run's entries end at the homepage. Replacing this entry, never adding
          // one: an entry added from a Back would be skipped by the next Back.
          navigate(ROUTES.home, { replace: true });
          return;
        }
        if (position?.view === 'gate') {
          // A signed-in visitor never sees the gate: carry on past it, the way they were going.
          if (userRef.current) {
            if (direction > 0) window.history.forward();
            else window.history.back();
            return;
          }
          setEnteredSurvey(false);
        } else if (position?.view === 'survey') {
          setEnteredSurvey(true);
        }
      }),
    [navigate],
  );

  // Gate -> questions: one step forward.
  const enterSurvey = () => {
    pushEntry('survey');
    setEnteredSurvey(true);
  };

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
  // Not once this visit's own finish screen is up (signing in there must not swap it out and back).
  const waitingRewardCheck = Boolean(userId && !hasRescue && !finishedHere && checkedUserId !== userId);
  const alreadyCompleted = Boolean(
    userId && !hasRescue && !finishedHere && checkedUserId === userId && reward?.completed,
  );

  const handleFlowBack = () => {
    if (session.user === null && !directQuery && !hasRescue) {
      // Back to the gate, through history when it is the entry below.
      if (stepBack()) return;
      setEnteredSurvey(false);
      retagEntry('gate');
    } else {
      navigate(ROUTES.home);
    }
  };

  // The screens in order: deeper is forward, as in TeaserPage.
  const screen: Screen =
    staleOnOpen || waitingAuth || waitingRewardCheck || !clockChecked
      ? 'loading'
      : alreadyCompleted && reward
        ? 'done'
        : surveyClosed && !finishedHere && !hasRescue
          ? 'closed'
          : showSurvey
            ? 'flow'
            : 'gate';
  const lastScreen = useRef(screen);
  const travel = useRef<1 | -1>(1);
  if (lastScreen.current !== screen) {
    travel.current = SCREEN_DEPTH[screen] >= SCREEN_DEPTH[lastScreen.current] ? 1 : -1;
    lastScreen.current = screen;
  }

  return (
    <div className="spage on-dark">
      <header className="spage__bar">
        <SwingMark>
          <Link href={ROUTES.home} className="spage__brand" aria-label={t('header.home')}>
            <KodomareLogo className="spage__logo" onDark />
          </Link>
        </SwingMark>

        <LangSwitch ground="dark" />
      </header>

      <main className="spage__main">
        <DepthStage screenKey={screen} direction={travel.current} layout="flex" initialEnter scrollToTop clipTop>
          {screen === 'loading' ? (
            <div className="spage__loading" role="status" aria-live="polite">
              <span className="spage__loading-dot" aria-hidden="true" />
              <span>{t('boot.loading')}</span>
            </div>
          ) : screen === 'closed' ? (
            <div className="spage__screen">
              <section className="spage__closed" aria-labelledby="survey-closed-heading">
                <h1 id="survey-closed-heading" className="spage__closed-title">
                  {t('survey.closed.title')}
                </h1>
                <p className="spage__closed-body">{t('survey.closed.body')}</p>
                <div className="spage__closed-actions">
                  <button type="button" className="sflow__btn sflow__btn--primary" onClick={() => navigate(ROUTES.home)}>
                    {t('survey.closed.back')}
                  </button>
                  {!session.user ? (
                    <Link href={ROUTES.login} className="spage__closed-login">
                      {t('teaser.survey_closed.login')}
                    </Link>
                  ) : null}
                </div>
              </section>
            </div>
          ) : screen === 'done' && reward ? (
            <div className="spage__screen">
              <SurveyDone responseId="" initialCoupon={null} initialReward={reward} onExit={() => navigate(ROUTES.home)} />
            </div>
          ) : screen === 'flow' ? (
            <div className="spage__screen">
              <SurveyFlow
                onBack={handleFlowBack}
                onFinished={() => setFinishedHere(true)}
                onDoneExit={() => navigate(ROUTES.home)}
              />
            </div>
          ) : (
            <div className="spage__screen">
              <SplitGate
                onAuthenticated={enterSurvey}
                onAnonymous={enterSurvey}
                onBack={() => navigate(ROUTES.home)}
                redirectPath={`${ROUTES.survey}?view=survey`}
              />
            </div>
          )}
        </DepthStage>
      </main>
    </div>
  );
}

export default SurveyPage;
