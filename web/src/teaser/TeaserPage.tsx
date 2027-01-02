/*
  The teaser (`/` when siteMode === 'teaser', `/teaser`, `/r/:code`), and the survey path real
  visitors take from it: landing -> gate -> survey -> finish, all inside this page.

  05/01 Official Show Announcement Postcard Landing (2 Jan 2027):
  Built directly from hiwaeri's vector postcard artwork (public/postcard/*.svg) on a warm
  lightly creased cotton paper surface (public/postcard/paper-texture.webp) with cobalt postal
  ink (#2E5389) and self-hosted SVN-Calling Code typography.
  - Landing (`screen === 'landing'`): light postcard (`only light`) showing 04.04 date boxes,
    Kodomare/music/sakura postage stamps, To 'You' / Yorushika Live Band Tribute / Hanoi 2027
    lockup, Early Bird launch (20:00 · 10.01.2027), distressed postage-stamp survey CTA (or
    postcard-themed RewardSummary for returning finishers, or survey-closed notice after 07/01),
    quiet contact links and bilingual fan-made tribute disclaimer.
  - Survey flow (`gate`, `loading`, `survey`, `done`, `closed`): preserves the existing dark
    shell (`#191B20`, `spage__bar`, `spage__main`) and DepthStage / flowHistory navigation.
*/
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { Link } from 'wouter';
import { api, type SurveyReward } from '../api';
import { Icon } from '../components/icons';
import { LangSwitch } from '../components/LangSwitch';
import { RewardSummary, forgetRewardSeen } from '../components/RewardSummary';
import { EVENT, ROUTES } from '../data/event';
import { useT } from '../i18n';
import { dismissBoot } from '../motion/boot';
import { DepthStage } from '../motion/DepthStage';
import { dur, ease, stagger } from '../motion/springs';
import { SwingMark } from '../motion/SwingMark';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue } from '../state/attribution';
import { logOut, useSession } from '../state/session';
import { SurveyDone } from '../survey/SurveyDone';
import { SurveyFlow } from '../survey/SurveyFlow';
import {
  forgetSurveyRun,
  goHome,
  isStale,
  pushEntry,
  readPosition,
  retagEntry,
  stepBack,
  subscribeFlow,
  tagEntry,
} from '../survey/flowHistory';
import { prefetchAuthProviders } from './OAuthButtons';
import { SplitGate } from './SplitGate';
import { copyTextToClipboard, notifyRewardUpdated, subscribeRewardUpdates } from './referral';
import './TeaserPage.css';

export type TeaserView = 'landing' | 'gate' | 'survey';

/** The screens the camera travels between, in order: a higher number is deeper (forward). */
type Screen = 'landing' | 'gate' | 'loading' | 'survey' | 'done' | 'closed';
const SCREEN_DEPTH: Record<Screen, number> = { landing: 0, gate: 1, loading: 2, survey: 2, done: 2, closed: 2 };

export type TeaserPageProps = {
  initialView?: TeaserView;
};

const REWARD_POLL_MS = 60_000;

/* Calm postcard arrival sequence (seconds from first paint; fast & tap-ready from frame 1). */
const AT = {
  hero: 0.06,
  stamps: 0.14,
  action: 0.22,
  eb: 0.28,
  chrome: 0.36,
} as const;
const RUSH_S = 0.22;
const STILL_FADE_S = 0.28;
const SEEN_KEY = 'yrsk.teaser.postcard-seen.v1';

const assetBase = import.meta.env.BASE_URL.replace(/\/$/, '');
const pcAsset = (name: string) => `${assetBase}/postcard/${name}`;

function openingSeen(): boolean {
  try {
    return sessionStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function markOpeningSeen(): void {
  try {
    sessionStorage.setItem(SEEN_KEY, '1');
  } catch {
    // private mode: harmless
  }
}

function prefersLessMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function resolveInitialView(initialView?: TeaserView): TeaserView {
  if (getPendingSurveyRescue()) return 'survey';
  const pos = readPosition();
  if (pos) return isStale(pos) ? 'landing' : pos.view;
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
    window.history.replaceState(window.history.state, '', clean);
  } catch {
    // ignore history restriction
  }
}

function syncColorSchemeMeta(dark: boolean) {
  if (typeof document === 'undefined') return;
  const scheme = dark ? 'dark' : 'only light';
  document.documentElement.dataset.colorScheme = dark ? 'dark' : 'light';
  const updates: Array<[string, string]> = [
    ['color-scheme', scheme],
    ['supported-color-schemes', scheme],
    ['theme-color', dark ? '#191B20' : '#f4f6f7'],
  ];
  for (const [name, content] of updates) {
    const meta = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (meta && meta.getAttribute('content') !== content) {
      meta.setAttribute('content', content);
    }
  }
}

export function TeaserPage(props?: TeaserPageProps) {
  const initialView = props?.initialView;
  const t = useT();
  const session = useSession();
  const [view, setView] = useState<TeaserView>(() => resolveInitialView(initialView));
  const [reward, setReward] = useState<SurveyReward | null>(null);
  const [rewardCheckedUserId, setRewardCheckedUserId] = useState<string | null>(null);
  const [surveyClosed, setSurveyClosed] = useState(false);
  const [clockChecked, setClockChecked] = useState(false);
  const [discordCopied, setDiscordCopied] = useState(false);

  const [intro, setIntro] = useState(() => view === 'landing' && !openingSeen() && !prefersLessMotion());
  const [rushed, setRushed] = useState(false);
  const [opened] = useState(intro);
  const [left, setLeft] = useState(false);
  const landingFirst = useRef(true);

  const discordTimerRef = useRef<number | null>(null);
  const prevInitialRef = useRef(initialView);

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
    return () => {
      alive = false;
      if (discordTimerRef.current !== null) window.clearTimeout(discordTimerRef.current);
    };
  }, []);

  const fetchReward = useCallback(async () => {
    const uid = session.user?.id ?? null;
    if (!uid) {
      setReward(null);
      setRewardCheckedUserId(null);
      return;
    }
    try {
      const next = await api.mySurveyReward();
      setReward(next);
    } catch {
      // Keep prior reward silently on transient error
    } finally {
      setRewardCheckedUserId(uid);
    }
  }, [session.user?.id]);

  useEffect(() => {
    if (!session.user) {
      setReward(null);
      return;
    }
    void fetchReward();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchReward();
      }
    };
    const onFocus = () => void fetchReward();
    const unsubscribeReward = subscribeRewardUpdates(() => void fetchReward());

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchReward();
      }
    }, REWARD_POLL_MS);

    return () => {
      unsubscribeReward();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(intervalId);
    };
  }, [session.user, fetchReward]);

  const handleCopyDiscord = async () => {
    await copyTextToClipboard('dexnotavailable');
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

  const [finishedHere, setFinishedHere] = useState(() => getPendingSurveyRescue() !== null);

  const showLanding = useCallback(() => {
    clearViewQueryParam();
    setView('landing');
    setFinishedHere(false);
    if (session.user) {
      void fetchReward();
    }
  }, [fetchReward, session.user]);

  const goToLanding = useCallback(() => {
    if (goHome()) return;
    showLanding();
    retagEntry('landing');
  }, [showLanding]);

  const backFromGate = useCallback(() => {
    if (stepBack()) return;
    showLanding();
    retagEntry('landing');
  }, [showLanding]);

  const backToGate = useCallback(() => {
    if (stepBack()) return;
    setView('gate');
    retagEntry('gate');
  }, []);

  /* ---- Browser history ---- */

  const viewRef = useRef(view);
  viewRef.current = view;
  const userRef = useRef(session.user);
  userRef.current = session.user;

  useEffect(() => {
    const pos = tagEntry(view);
    if (isStale(pos) && !getPendingSurveyRescue() && goHome()) return;
    if (pos.view !== view) retagEntry(view);
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const skipGate = useCallback(
    (direction: 1 | -1) => {
      const depth = readPosition()?.depth ?? 0;
      if (direction === -1) {
        if (depth > 0 && stepBack()) return;
        showLanding();
        retagEntry('landing');
        return;
      }
      setView('survey');
      retagEntry('survey');
    },
    [showLanding],
  );

  useEffect(
    () =>
      subscribeFlow(({ position: pos, direction, home }) => {
        if (home || !pos || isStale(pos)) {
          if (pos && pos.view !== 'landing' && goHome()) return;
          showLanding();
          return;
        }
        if (pos.view === 'gate' && userRef.current) {
          skipGate(direction);
          return;
        }
        if (pos.view === 'landing') {
          showLanding();
          return;
        }
        setView(pos.view);
      }),
    [showLanding, skipGate],
  );

  useEffect(() => {
    if (view === 'gate' && session.user) {
      skipGate(1);
    }
  }, [view, session.user, skipGate]);

  const enterSurvey = useCallback(() => {
    setFinishedHere(false);
    pushEntry('survey');
    setView('survey');
  }, []);

  const handleStart = () => {
    setFinishedHere(false);
    if (session.user) {
      enterSurvey();
    } else {
      pushEntry('gate');
      setView('gate');
    }
  };

  const waitingAuth = !session.ready && api.isLoggedIn();
  const waitingReward = Boolean(session.user && rewardCheckedUserId !== session.user.id);
  const landingReady = !waitingAuth && !waitingReward && clockChecked;

  const waitingSurveyRewardCheck = Boolean(
    view !== 'landing' &&
      !finishedHere &&
      !getPendingSurveyRescue() &&
      (!clockChecked || waitingAuth || (session.user && rewardCheckedUserId !== session.user.id)),
  );
  const showCompletedHome = Boolean(session.user && reward?.completed);

  /* ---- Admin only: put my own account back to "survey not done" ---- */
  const [resetStep, setResetStep] = useState<'idle' | 'armed' | 'busy' | 'failed'>('idle');
  const resetTimerRef = useRef<number | null>(null);
  const canResetOwnSurvey = session.user?.role === 'admin' && showCompletedHome;
  const settleReset = (step: 'armed' | 'failed') => {
    setResetStep(step);
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    resetTimerRef.current = window.setTimeout(() => setResetStep('idle'), 4000);
  };
  const resetOwnSurvey = async () => {
    const uid = session.user?.id;
    if (!uid || resetStep === 'busy') return;
    if (resetStep !== 'armed') {
      settleReset('armed');
      return;
    }
    if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    setResetStep('busy');
    try {
      await api.staffResetSurvey({
        userId: uid,
        reason: 'Self reset from the teaser',
        revokeCoupon: true,
        clearEarnedReferrals: false,
        surveyVersion: 'wave2',
      });
      forgetRewardSeen(uid);
      forgetSurveyRun();
      notifyRewardUpdated();
      setResetStep('idle');
    } catch {
      settleReset('failed');
    }
  };
  useEffect(
    () => () => {
      if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
    },
    [],
  );

  /* ---- Opening & Theme Sync ---- */
  const onLanding = view === 'landing';

  useEffect(() => {
    syncColorSchemeMeta(!onLanding);
  }, [onLanding]);

  useEffect(() => {
    if (view === 'landing') return;
    landingFirst.current = false;
    markOpeningSeen();
    setLeft(true);
    setRushed(true);
    if (intro) setIntro(false);
  }, [view, intro]);

  useEffect(() => {
    if (!intro || !landingReady) return;
    const id = window.setTimeout(markOpeningSeen, 950);
    return () => window.clearTimeout(id);
  }, [intro, landingReady]);

  useEffect(() => {
    if (!intro || rushed) return;
    const rush = () => {
      setRushed(true);
      markOpeningSeen();
    };
    const opts = { passive: true, capture: true } as const;
    window.addEventListener('pointerdown', rush, opts);
    window.addEventListener('keydown', rush, opts);
    window.addEventListener('wheel', rush, opts);
    window.addEventListener('touchmove', rush, opts);
    return () => {
      window.removeEventListener('pointerdown', rush, opts);
      window.removeEventListener('keydown', rush, opts);
      window.removeEventListener('wheel', rush, opts);
      window.removeEventListener('touchmove', rush, opts);
    };
  }, [intro, rushed]);

  const rise = (delay: number, y = 10) =>
    !intro
      ? { initial: false as const }
      : {
          initial: 'hidden',
          animate: rushed ? 'rest' : 'shown',
          variants: {
            hidden: { opacity: 0, y },
            shown: { opacity: 1, y: 0, transition: { duration: dur.enter, delay, ease: ease.settle } },
            rest: { opacity: 0.9999, y: '0px', transition: { duration: RUSH_S, ease: ease.settle } },
          },
        };

  const chromeFade = (delay: number) =>
    !opened
      ? { initial: false as const }
      : {
          initial: rushed ? (false as const) : 'hidden',
          animate: rushed ? 'rest' : 'shown',
          variants: {
            hidden: { opacity: 0 },
            shown: { opacity: 1, transition: { duration: dur.enter, delay, ease: ease.settle } },
            rest: { opacity: 0.9999, transition: { duration: left ? 0 : RUSH_S, ease: ease.out } },
          },
        };

  const landingEnter =
    !landingFirst.current || intro
      ? { initial: false as const }
      : { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: STILL_FADE_S, ease: ease.settle } } };

  const signedInLabel = session.user ? t('teaser.signed_in_as', { email: session.user.email }) : '';

  const screen: Screen = onLanding
    ? 'landing'
    : waitingSurveyRewardCheck
      ? 'loading'
      : showCompletedHome && !finishedHere && reward && !getPendingSurveyRescue()
        ? 'done'
        : surveyClosed && !finishedHere && !getPendingSurveyRescue()
          ? 'closed'
          : view === 'gate'
            ? 'gate'
            : 'survey';

  const lastScreen = useRef<Screen>(screen);
  const travel = useRef<1 | -1>(1);
  if (lastScreen.current !== screen) {
    travel.current = SCREEN_DEPTH[screen] >= SCREEN_DEPTH[lastScreen.current] ? 1 : -1;
    lastScreen.current = screen;
  }

  // Split legal disclaimer cleanly onto its 2 visual lines (matching web.png)
  const disclaimerRaw = t('legal.disclaimer');
  const dotBreak = disclaimerRaw.indexOf('. ');
  const disclaimerLines =
    dotBreak > 0
      ? [disclaimerRaw.slice(0, dotBreak + 1), disclaimerRaw.slice(dotBreak + 2)]
      : [disclaimerRaw];

  const ebDatetimeRaw = t('teaser.eb.datetime');
  const ebParts = ebDatetimeRaw.split(' · ');

  const flowScreen = (content: ReactNode) => (
    <main className="spage__main teaser__flow">
      <div className="teaser__screen">{content}</div>
    </main>
  );

  const accountBar = session.user ? (
    <div className="pc__account" title={signedInLabel}>
      <Icon name="user" className="pc__account-icon" size={14} />
      <span className="pc__account-email" aria-hidden="true">
        {session.user.email}
      </span>
      <span className="sr-only">{signedInLabel}</span>
      <button type="button" className="pc__account-btn" onClick={() => void logOut()}>
        {t('header.logout')}
      </button>
      {canResetOwnSurvey ? (
        <button
          type="button"
          className="pc__account-btn pc__reset"
          data-step={resetStep}
          disabled={resetStep === 'busy'}
          onClick={() => void resetOwnSurvey()}
        >
          {resetStep === 'armed'
            ? t('teaser.admin.reset_again')
            : resetStep === 'failed'
              ? t('teaser.admin.reset_failed')
              : t('teaser.admin.reset')}
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      className={onLanding ? 'teaser teaser--postcard' : 'teaser on-dark'}
      data-view={view}
      data-screen={screen}
      data-state={showCompletedHome ? 'done' : surveyClosed ? 'closed' : 'new'}
    >
      {/* Survey flow keeps the exact dark header bar; postcard landing uses its own postal utility bar. */}
      {!onLanding ? (
        <header className="spage__bar teaser__bar">
          <div className="teaser__bar-slot">
            <AnimatePresence>
              <SwingMark key="brand" className="teaser__bar-left" delay={0}>
                <button type="button" className="spage__brand teaser__brand-link" aria-label={t('header.home')} onClick={goToLanding}>
                  <KodomareLogo className="spage__logo" onDark />
                </button>
              </SwingMark>
            </AnimatePresence>
          </div>

          <div className="teaser__bar-right">
            <LangSwitch ground="dark" />
          </div>
        </header>
      ) : null}

      <DepthStage screenKey={screen} direction={travel.current} layout="flex" className="teaser__stage" scrollToTop clipTop>
        {screen === 'landing' ? (
          <m.div
            className="pc"
            data-depth-select=".pc__hero, .pc__eb, .pc__stamp-btn, .pc__thanks, .pc__reward .reward__slot, .pc__reward .reward__actions, .pc__reward .reward__boost, .pc__closed, .pc__stamps, .pc__date, .pc__jp-left, .pc__jp-right, .pc__foot"
            {...landingEnter}
          >
            {/* Edge-anchored vector airmail stripes (100% original Illustrator paths) */}
            <img src={pcAsset('airmail-left.svg')} alt="" aria-hidden="true" draggable={false} className="pc__airmail-left" width={44} height={2160} />
            <img src={pcAsset('airmail-top.svg')} alt="" aria-hidden="true" draggable={false} className="pc__airmail-top" width={1513} height={55} />
            <img src={pcAsset('airmail-right.svg')} alt="" aria-hidden="true" draggable={false} className="pc__airmail-right" width={44} height={534} />

            {/* Edge-anchored Japanese postal marks */}
            <m.img
              src={pcAsset('jp-kodomare.svg')}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pc__jp-left"
              data-depth="0.4"
              width={309}
              height={1513}
              {...chromeFade(AT.chrome)}
            />
            <m.img
              src={pcAsset('jp-kimi-e.svg')}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pc__jp-right"
              data-depth="0.45"
              width={535}
              height={823}
              {...chromeFade(AT.chrome)}
            />

            {/* Top postal header row: 04·04 date boxes left, utility chrome center, stamps cluster right */}
            <header className="pc__header">
              <m.img
                src={pcAsset('date-0404.svg')}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="pc__date"
                data-depth="0.35"
                width={1062}
                height={166}
                {...chromeFade(AT.stamps)}
              />

              <m.div className="pc__controls" {...chromeFade(AT.chrome)}>
                {accountBar}
                <LangSwitch ground="light" className="pc__lang" />
              </m.div>
            </header>

            <m.img
              src={pcAsset('stamps-cluster.svg')}
              alt=""
              aria-hidden="true"
              draggable={false}
              className="pc__stamps"
              data-depth="0.6"
              width={1484}
              height={775}
              {...rise(AT.stamps, 8)}
            />

            {landingReady ? (
              <main className="pc__body">
                <h1 className="sr-only">{t('teaser.hero.sr')}</h1>

                {/* Center hero lockup: To 'You' + YORUSHIKA LIVE BAND TRIBUTE + HANOI · 2027 */}
                <m.div className="pc__hero" data-depth="0.95" {...rise(AT.hero, 12)}>
                  <img
                    src={pcAsset('hero-lockup.svg')}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="pc__hero-svg"
                    width={2148}
                    height={834}
                  />
                </m.div>

                {/* Lower band: Left = CTA Stamp / Reward / Closed; Right = Early Bird Opening */}
                <div className="pc__lower">
                  <div className="pc__action">
                    {showCompletedHome && reward ? (
                      <div className="pc__done-block">
                        <m.p className="pc__thanks" data-depth="0.5" {...rise(AT.action, 8)}>
                          {t('teaser.done.thanks')}
                        </m.p>
                        <m.div className="pc__reward" {...rise(AT.action + stagger.items, 10)}>
                          <RewardSummary
                            reward={reward}
                            variant="home"
                            revealDelay={intro && !rushed ? AT.action + dur.enter : undefined}
                          />
                        </m.div>
                      </div>
                    ) : surveyClosed ? (
                      <m.div className="pc__closed" data-depth="0.55" {...rise(AT.action, 10)}>
                        <p className="pc__closed-title">{t('teaser.survey_closed.title')}</p>
                        <p className="pc__closed-body">{t('teaser.survey_closed.body')}</p>
                        {!session.user ? (
                          <Link href={ROUTES.login} className="pc__closed-login">
                            {t('teaser.survey_closed.login')}
                          </Link>
                        ) : null}
                      </m.div>
                    ) : (
                      <m.button
                        type="button"
                        className="pc__stamp-btn u-pop"
                        data-depth="0.7"
                        onClick={handleStart}
                        {...rise(AT.action, 10)}
                      >
                        <img
                          src={pcAsset('cta-stamp-bg.svg')}
                          alt=""
                          aria-hidden="true"
                          draggable={false}
                          className="pc__stamp-bg"
                          width={828}
                          height={354}
                        />
                        <span className="pc__stamp-content">
                          <span className="pc__stamp-title">{t('teaser.stamp.cta')}</span>
                          <span className="pc__stamp-sub">
                            <span className="pc__stamp-copy">
                              <span>{t('teaser.stamp.line1')}</span>
                              <span>{t('teaser.stamp.line2')}</span>
                            </span>
                            <span className="pc__stamp-pct">{t('teaser.stamp.pct')}</span>
                          </span>
                        </span>
                      </m.button>
                    )}
                  </div>

                  <m.div className="pc__eb" data-depth="0.55" {...rise(AT.eb, 10)}>
                    <p className="pc__eb-label">{t('teaser.eb.label')}</p>
                    <p className="pc__eb-time">
                      {ebParts.length === 2 ? (
                        <>
                          {ebParts[0]}
                          <span className="pc__eb-dot"> · </span>
                          {ebParts[1]}
                        </>
                      ) : (
                        ebDatetimeRaw
                      )}
                    </p>
                  </m.div>
                </div>
              </main>
            ) : null}

            <m.footer className="pc__foot" data-depth="0.25" {...chromeFade(AT.chrome)}>
              <div className="pc__foot-links">
                <span className="pc__foot-item">
                  <button
                    type="button"
                    className="pc__foot-link"
                    onClick={() => void handleCopyDiscord()}
                    aria-label="Discord: dexnotavailable"
                    title="Discord: dexnotavailable"
                  >
                    <Icon name="discord" size={14} className="pc__foot-icon" />
                    <span className="pc__foot-text" aria-hidden="true">
                      Discord: dexnotavailable
                    </span>
                  </button>
                  {discordCopied ? (
                    <span className="pc__foot-copied" role="status" aria-live="polite">
                      {t('teaser.discord_copied')}
                    </span>
                  ) : null}
                </span>
                <span className="pc__foot-sep" aria-hidden="true">
                  ·
                </span>
                <a
                  href={`mailto:${EVENT.supportEmail}`}
                  className="pc__foot-link"
                  aria-label={EVENT.supportEmail}
                  title={EVENT.supportEmail}
                >
                  <Icon name="mail" size={14} className="pc__foot-icon" />
                  <span className="pc__foot-text" aria-hidden="true">
                    {EVENT.supportEmail}
                  </span>
                </a>
                <span className="pc__foot-sep" aria-hidden="true">
                  ·
                </span>
                <Link href={ROUTES.privacy} className="pc__foot-link">
                  {t('teaser.privacy')}
                </Link>
              </div>
              <p className="pc__disclaimer">
                {disclaimerLines.map((line, idx) => (
                  <span key={idx} className="pc__disclaimer-line">
                    {line}
                  </span>
                ))}
              </p>
            </m.footer>
          </m.div>
        ) : screen === 'loading' ? (
          <main className="spage__main teaser__flow">
            <div className="spage__loading" role="status" aria-live="polite">
              <span className="spage__loading-dot" aria-hidden="true" />
              <span>{t('boot.loading')}</span>
            </div>
          </main>
        ) : screen === 'gate' ? (
          flowScreen(
            <SplitGate
              onAuthenticated={enterSurvey}
              onAnonymous={enterSurvey}
              onBack={backFromGate}
              redirectPath={buildSurveyRedirectPath()}
            />,
          )
        ) : screen === 'closed' ? (
          flowScreen(
            <section className="spage__closed" aria-labelledby="teaser-closed-heading">
              <h1 id="teaser-closed-heading" className="spage__closed-title">
                {t('survey.closed.title')}
              </h1>
              <p className="spage__closed-body">{t('survey.closed.body')}</p>
              <div className="spage__closed-actions">
                <button type="button" className="sflow__btn sflow__btn--primary" onClick={goToLanding}>
                  {t('survey.closed.back')}
                </button>
                {!session.user ? (
                  <Link href={ROUTES.login} className="spage__closed-login">
                    {t('teaser.survey_closed.login')}
                  </Link>
                ) : null}
              </div>
            </section>,
          )
        ) : screen === 'done' && reward ? (
          flowScreen(<SurveyDone responseId="" initialCoupon={null} initialReward={reward} onExit={goToLanding} />)
        ) : (
          flowScreen(
            <SurveyFlow
              onBack={session.user ? goToLanding : backToGate}
              onFinished={() => setFinishedHere(true)}
              onDoneExit={goToLanding}
            />,
          )
        )}
      </DepthStage>
    </div>
  );
}
