/*
  The teaser (`/` when siteMode === 'teaser', `/teaser`, `/r/:code`), and the survey path real
  visitors take from it: landing -> gate -> survey -> finish, all inside this page.

  Landing (polish round 2, 5 Dec 2026): the team artist's drawn title is the hero. Under it the
  city line, the main button and the discount line; the Kodomare logo signs off at the bottom as
  the band's signature; one quiet footer line. A visitor who already did the survey sees a
  thanks line and their reward block (RewardSummary) in place of the button.

  Opening, once per browser session (sessionStorage), times from first paint:
    0.15 s   the title starts drawing (~3.5 s), once its two files have loaded. Its box is
             reserved from the first frame. Not loaded by 2.5 s: it simply shows finished.
    1.0 s    city line, button, discount line rise in, one --t-stagger apart. The button can be
             tapped from the first frame and never waits for the drawing.
    2.0 s    language switch, account control and footer fade in.
    ~3.7 s   the pen lifts; ~3.8 s the logo signs off glyph by glyph, the only thing moving;
             last glyph at rest ~4.9-5.0 s (measured), then one soft light crosses it.
  Any tap, key or scroll during the opening settles everything within ~260 ms: the unfinished ink
  fades in (TitleLockup settleMs), the logo and text come to rest; never a one-frame cut.
  Seen this session, or less motion: everything at rest with one ~300 ms fade.

  Gate, survey and finish views use the very same shell as `/survey` (SurveyPage): its header
  (small logo top-left back to the landing, language switch right) and its top-aligned main
  column (`spage__bar`, `spage__main` from survey/SurveyFlow.css), so the embedded flow looks
  exactly like `/survey` and nothing re-centres between questions. The header stays mounted
  across every view; the landing leaves as one piece, so nothing re-lays out during its exit.
*/
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link } from 'wouter';
import { api, type SurveyReward } from '../api';
import { TITLE_LOCKUP } from '../assets/titleLockup';
import { Icon } from '../components/icons';
import { LangSwitch } from '../components/LangSwitch';
import { LOGO_REVEAL, LogoReveal } from '../components/LogoReveal';
import { RewardSummary } from '../components/RewardSummary';
import { TitleLockup, type TitleLockupHandle } from '../components/TitleLockup';
import { EVENT, ROUTES } from '../data/event';
import { useT } from '../i18n';
import { dismissBoot } from '../motion/boot';
import { dur, ease, spring, stagger } from '../motion/springs';
import { KodomareLogo } from '../poster/KodomareLogo';
import { getPendingSurveyRescue } from '../state/attribution';
import { logOut, useSession } from '../state/session';
import { SurveyDone } from '../survey/SurveyDone';
import { SurveyFlow } from '../survey/SurveyFlow';
import { SplitGate } from './SplitGate';
import { copyTextToClipboard, subscribeRewardUpdates } from './referral';
import './TeaserPage.css';

export type TeaserView = 'landing' | 'gate' | 'survey';

export type TeaserPageProps = {
  initialView?: TeaserView;
};

const REWARD_POLL_MS = 60_000;

/* ---- The opening sequence (seconds from first paint unless noted) ---- */
const DRAW_AT_MS = 150;
/** The artwork's files not loaded by then: show it finished instead of drawing it. */
const DRAW_FALLBACK_MS = 2500;
/** Seconds after the pen lifts before the logo signs, so it is the only thing moving when it plays. */
const SIGN_AFTER_PEN_S = 0.12;
const TEXT_AT = 1.0;
const AT = {
  meta: TEXT_AT,
  action: TEXT_AT + stagger.items,
  hint: TEXT_AT + 2 * stagger.items,
  chrome: 2.0,
} as const;
/** A tap during the opening brings everything to rest in this long. */
const RUSH_S = 0.26;
/** A tap mid-drawing: the unfinished ink fades in over this long, on the shared in-and-out curve. */
const INK_SETTLE_MS = 300;
/** The plain fade for a visitor who has seen the opening, or asked for less motion. */
const STILL_FADE_S = 0.3;
const SEEN_KEY = 'yrsk.teaser.opening-seen';

const assetBase = import.meta.env.BASE_URL.replace(/\/$/, '');

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(src));
    img.src = src;
  });
}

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
    // private mode: it simply plays again next time
  }
}

function prefersLessMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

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
  const reduced = useReducedMotion() ?? false;
  const [view, setView] = useState<TeaserView>(() => resolveInitialView(initialView));
  const [reward, setReward] = useState<SurveyReward | null>(null);
  const [rewardCheckedUserId, setRewardCheckedUserId] = useState<string | null>(null);
  const [discordCopied, setDiscordCopied] = useState(false);

  // The opening: decided once per mount.
  const [intro, setIntro] = useState(() => view === 'landing' && !openingSeen() && !prefersLessMotion());
  const [drawPlay, setDrawPlay] = useState(false);
  const [drawInstant, setDrawInstant] = useState(() => !intro);
  const [signHold, setSignHold] = useState(() => intro);
  const [rushed, setRushed] = useState(false);
  /*
    Whether this mount played the opening. Never changes, so the header and footer always keep an
    animate target. (Round 3 bug: they used to lose it when the visitor left the landing early,
    which froze a still-pending 2 s fade at ~8% opacity for the rest of the visit.)
  */
  const [opened] = useState(intro);
  /** The visitor left the landing: header and footer go to full opacity at once, no fade. */
  const [left, setLeft] = useState(false);
  const lockupRef = useRef<TitleLockupHandle>(null);

  const discordTimerRef = useRef<number | null>(null);
  const prevInitialRef = useRef(initialView);

  useEffect(() => {
    dismissBoot();
    return () => {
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
      // Keep prior reward silently if transient network/rpc error occurs
    } finally {
      setRewardCheckedUserId(uid);
    }
  }, [session.user?.id]);

  // Fetch on sign-in, silent refresh on focus / visibilitychange / reward event / 60s visible-tab poll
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

  // Finished in this visit: keep the flow's own finish screen. The reward refresh that follows
  // must not swap in the "already done" one, which would replay the whole screen.
  const [finishedHere, setFinishedHere] = useState(false);

  const goToLanding = useCallback(() => {
    clearViewQueryParam();
    setView('landing');
    setFinishedHere(false);
    if (session.user) {
      void fetchReward();
    }
  }, [fetchReward, session.user]);

  const handleStart = () => {
    if (session.user) {
      setView('survey');
    } else {
      setView('gate');
    }
  };

  // Whether the landing knows yet which version to show (new visitor or finished visitor).
  // Until it does, the landing waits rather than showing the button and swapping it out.
  const waitingAuth = !session.ready && api.isLoggedIn();
  const waitingReward = Boolean(session.user && rewardCheckedUserId !== session.user.id);
  const landingReady = !waitingAuth && !waitingReward;

  const waitingSurveyRewardCheck = Boolean(
    view === 'survey' && session.user && !getPendingSurveyRescue() && rewardCheckedUserId !== session.user.id,
  );
  const showCompletedHome = Boolean(session.user && reward?.completed);

  /* ---- The opening ---- */

  // Leaving the landing ends the opening for this session.
  useEffect(() => {
    if (view === 'landing') return;
    markOpeningSeen();
    setLeft(true);
    setRushed(true);
    if (intro) {
      setIntro(false);
      setDrawInstant(true);
      setSignHold(false);
    }
  }, [view, intro]);

  // Start the drawing once its files are in (never before 0.15 s); fall back to the finished art at 2.5 s.
  useEffect(() => {
    if (!intro || !landingReady) return;
    let alive = true;
    let started = false;
    const timers: number[] = [];
    const t0 = performance.now();
    timers.push(
      window.setTimeout(() => {
        if (!alive || started) return;
        started = true;
        setDrawInstant(true);
        setSignHold(false);
      }, DRAW_FALLBACK_MS),
    );
    Promise.all([preloadImage(assetBase + TITLE_LOCKUP.art), preloadImage(assetBase + TITLE_LOCKUP.timeMap)])
      .then(() => {
        if (!alive || started) return;
        started = true;
        const wait = Math.max(0, DRAW_AT_MS - (performance.now() - t0));
        timers.push(
          window.setTimeout(() => {
            if (!alive) return;
            setDrawPlay(true);
          }, wait),
        );
      })
      .catch(() => {
        if (!alive || started) return;
        started = true;
        setDrawInstant(true);
        setSignHold(false);
      });
    return () => {
      alive = false;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [intro, landingReady]);

  // The opening counts as seen once the logo has signed and settled.
  useEffect(() => {
    if (!intro || signHold) return;
    const id = window.setTimeout(markOpeningSeen, (LOGO_REVEAL.settled + 0.2) * 1000);
    return () => window.clearTimeout(id);
  }, [intro, signHold]);

  // Any tap, key or scroll during the opening: everything to rest within 300 ms.
  useEffect(() => {
    if (!intro || rushed) return;
    const rush = () => {
      lockupRef.current?.finish();
      setRushed(true);
      setSignHold(false);
      markOpeningSeen();
    };
    const opts = { passive: true, capture: true } as const;
    window.addEventListener('pointerdown', rush, opts);
    window.addEventListener('keydown', rush, opts);
    window.addEventListener('wheel', rush, opts);
    window.addEventListener('touchmove', rush, opts);
    window.addEventListener('scroll', rush, opts);
    return () => {
      window.removeEventListener('pointerdown', rush, opts);
      window.removeEventListener('keydown', rush, opts);
      window.removeEventListener('wheel', rush, opts);
      window.removeEventListener('touchmove', rush, opts);
      window.removeEventListener('scroll', rush, opts);
    };
  }, [intro, rushed]);

  /*
    One step of the opening. Three named states so a tap can retarget mid-way: 'hidden' ->
    'shown' (its own delay, the shared pace) or 'rest' (now, 300 ms). Outside the opening: at rest.
    'rest' must differ in value from 'shown' or motion treats the switch as no change and keeps
    the delayed animation: hence y '0px' (not 0) and opacity 0.9999, both invisible differences.
  */
  const rise = (delay: number, y = 12) =>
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
  /*
    The header and footer. Once this mount has played the opening, they always carry an animate
    target ('shown' or 'rest'); nothing may ever drop it while a delayed fade is pending.
    Skipping goes to 'rest' in RUSH_S; leaving the landing goes to 'rest' at once.
  */
  const chromeFade = (delay: number) =>
    !opened
      ? { initial: false as const }
      : {
          initial: rushed ? (false as const) : 'hidden',
          animate: rushed ? 'rest' : 'shown',
          variants: {
            hidden: { opacity: 0 },
            shown: { opacity: 1, transition: { duration: dur.enterSlow, delay, ease: ease.settle } },
            rest: { opacity: 0.9999, transition: { duration: left ? 0 : RUSH_S, ease: ease.out } },
          },
        };

  // Whole screens: the landing leaves as one piece (no re-layout), the flow arrives as on /survey.
  const landingEnter = intro
    ? { initial: { opacity: 1 }, animate: { opacity: 1 } }
    : { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: STILL_FADE_S, ease: ease.settle } } };
  const screenExit = reduced
    ? { opacity: 0, transition: { duration: dur.exit } }
    : { opacity: 0, y: -8, transition: { duration: dur.exit, ease: ease.out } };
  // Same as SurveyPage, so the embedded flow moves exactly like /survey.
  const stageInitial = reduced ? { opacity: 0 } : { opacity: 0, y: 12 };
  const stageAnimate = { opacity: 1, y: 0, transition: reduced ? { duration: dur.fade } : spring.settle };
  const stageExit = { opacity: 0, transition: { duration: dur.exit } };

  const onLanding = view === 'landing';
  const signedInLabel = session.user ? t('teaser.signed_in_as', { email: session.user.email }) : '';

  return (
    <div className="teaser on-dark" data-view={view} data-state={showCompletedHome ? 'done' : 'new'}>
      <header className="spage__bar teaser__bar">
        <AnimatePresence mode="wait">
          {!onLanding ? (
            <m.div
              key="brand"
              className="teaser__bar-left"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: dur.enter, ease: ease.settle } }}
              exit={{ opacity: 0, transition: { duration: dur.exit } }}
            >
              <button type="button" className="spage__brand teaser__brand-link" aria-label={t('header.home')} onClick={goToLanding}>
                <KodomareLogo className="spage__logo" onDark />
              </button>
            </m.div>
          ) : session.user ? (
            <m.div
              key="account"
              className="teaser__bar-left"
              exit={{ opacity: 0, transition: { duration: dur.exit } }}
              {...(landingReady ? chromeFade(AT.chrome) : { initial: false as const })}
            >
              <div className="teaser__account" title={signedInLabel}>
                <Icon name="user" className="teaser__account-icon" />
                <span className="teaser__account-email" aria-hidden="true">
                  {session.user.email}
                </span>
                <span className="sr-only">{signedInLabel}</span>
                <button type="button" className="teaser__signout" onClick={() => void logOut()}>
                  {t('header.logout')}
                </button>
              </div>
            </m.div>
          ) : (
            <span key="empty" />
          )}
        </AnimatePresence>

        <m.div className="teaser__bar-right" {...chromeFade(AT.chrome)}>
          <LangSwitch ground="dark" />
        </m.div>
      </header>

      <AnimatePresence mode="wait" onExitComplete={() => window.scrollTo(0, 0)}>
        {onLanding ? (
          <m.div key="landing" className="teaser__landing" {...landingEnter} exit={screenExit}>
            {landingReady ? (
              <>
                <main className="teaser__hero">
                  <TitleLockup
                    ref={lockupRef}
                    className="teaser__title"
                    play={drawPlay}
                    instant={drawInstant}
                    onDone={() => setSignHold(false)}
                    settleMs={INK_SETTLE_MS}
                  />

                  <m.p className="teaser__meta" {...rise(AT.meta, 10)}>
                    {t('teaser.location')}
                  </m.p>

                  {showCompletedHome && reward ? (
                    <>
                      <m.p className="teaser__thanks" {...rise(AT.action, 10)}>
                        {t('teaser.done.thanks')}
                      </m.p>
                      <m.div className="teaser__reward" {...rise(AT.hint, 12)}>
                        <RewardSummary reward={reward} variant="home" />
                      </m.div>
                    </>
                  ) : (
                    <div className="teaser__cta-wrap">
                      {/* Clickable from the first frame: an arriving button never blocks a tap. */}
                      <m.button type="button" className="teaser__cta u-pop" onClick={handleStart} {...rise(AT.action, 12)}>
                        <span>{t('teaser.cta')}</span>
                        <Icon name="arrow-right" size={18} className="teaser__cta-arrow" />
                      </m.button>
                      <m.p className="teaser__cta-hint" {...rise(AT.hint, 8)}>
                        {t('teaser.cta_hint.before')}
                        <strong className="teaser__cta-pct">{t('teaser.cta_hint.pct')}</strong>
                        {t('teaser.cta_hint.after')}
                      </m.p>
                    </div>
                  )}
                </main>

                <div className="teaser__sign">
                  <LogoReveal className="teaser__logo" play={intro} hold={signHold} rush={rushed} delay={rushed ? 0 : SIGN_AFTER_PEN_S} />
                </div>

                <m.footer className="teaser__foot" {...chromeFade(AT.chrome)}>
                  <span className="teaser__foot-item">
                    <button
                      type="button"
                      className="teaser__foot-link"
                      onClick={() => void handleCopyDiscord()}
                      aria-label="Discord: dexnotavailable"
                      title="Discord: dexnotavailable"
                    >
                      <Icon name="discord" className="teaser__foot-icon" />
                      <span className="teaser__foot-text" aria-hidden="true">
                        Discord: dexnotavailable
                      </span>
                    </button>
                    {discordCopied ? (
                      <span className="teaser__foot-copied" role="status" aria-live="polite">
                        {t('teaser.discord_copied')}
                      </span>
                    ) : null}
                  </span>
                  <span className="teaser__foot-sep" aria-hidden="true">
                    ·
                  </span>
                  <a
                    href={`mailto:${EVENT.supportEmail}`}
                    className="teaser__foot-link"
                    aria-label={EVENT.supportEmail}
                    title={EVENT.supportEmail}
                  >
                    <Icon name="mail" className="teaser__foot-icon" />
                    <span className="teaser__foot-text" aria-hidden="true">
                      {EVENT.supportEmail}
                    </span>
                  </a>
                  <span className="teaser__foot-sep" aria-hidden="true">
                    ·
                  </span>
                  <Link href={ROUTES.privacy} className="teaser__foot-link">
                    {t('teaser.privacy')}
                  </Link>
                </m.footer>
              </>
            ) : null}
          </m.div>
        ) : (
          <m.main
            key="flow"
            className="spage__main teaser__flow"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: dur.exit } }}
          >
            {waitingSurveyRewardCheck ? (
              <div className="spage__loading" role="status" aria-live="polite">
                <span className="spage__loading-dot" aria-hidden="true" />
                <span>{t('boot.loading')}</span>
              </div>
            ) : (
              <AnimatePresence mode="wait">
                {view === 'gate' ? (
                  <m.div key="gate" initial={stageInitial} animate={stageAnimate} exit={stageExit}>
                    <SplitGate
                      onAuthenticated={() => setView('survey')}
                      onAnonymous={() => setView('survey')}
                      onBack={goToLanding}
                      redirectPath={buildSurveyRedirectPath()}
                    />
                  </m.div>
                ) : showCompletedHome && !finishedHere && reward && !getPendingSurveyRescue() ? (
                  <m.div key="done" initial={stageInitial} animate={stageAnimate} exit={stageExit}>
                    <SurveyDone responseId="" initialCoupon={null} initialReward={reward} onExit={goToLanding} />
                  </m.div>
                ) : (
                  <m.div key="survey" initial={stageInitial} animate={stageAnimate} exit={stageExit}>
                    <SurveyFlow
                      onBack={session.user ? goToLanding : () => setView('gate')}
                      onFinished={() => setFinishedHere(true)}
                      onDoneExit={goToLanding}
                    />
                  </m.div>
                )}
              </AnimatePresence>
            )}
          </m.main>
        )}
      </AnimatePresence>
    </div>
  );
}
