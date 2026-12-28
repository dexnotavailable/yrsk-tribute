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
  across every view.

  Moving between screens (motion round 5, 5 Dec 2026): camera travel, never a fade (DepthStage,
  motion/depth.ts). Forward (landing -> gate -> survey -> finish) the camera pushes in toward the
  tapped button: the old screen's pieces grow and fly past the edges, the title fastest, while the
  next screen grows out of depth; back is the same in reverse. ~840 ms, nothing blocks a tap.
  The Kodomare logo whips round: leaving the landing, the signature slides off the left edge
  stretched and the corner mark comes in from the left right after (SwingMark); coming back, the
  reverse. Tapped before the signature has signed: only the corner mark comes in.
  Less motion: short plain fades.

  Browser history (REQ-011, survey/flowHistory.ts): every step forward is a history entry, so the
  phone's Back goes question -> question -> gate (anonymous only) -> landing, and leaves the site
  only from the landing. This page decides the view from each entry; SurveyFlow the question.
  A signed-in visitor never sees the gate: landing on a gate entry carries on past it.
*/
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link } from 'wouter';
import { api, type SurveyReward } from '../api';
import { TITLE_LOCKUP } from '../assets/titleLockup';
import { Icon } from '../components/icons';
import { LangSwitch } from '../components/LangSwitch';
import { LOGO_REVEAL, LogoReveal } from '../components/LogoReveal';
import { RewardSummary, forgetRewardSeen } from '../components/RewardSummary';
import { TitleLockup, type TitleLockupHandle } from '../components/TitleLockup';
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
  // Back, Forward or a reload onto one of our entries: it says where the visitor was. An entry
  // left over from a survey already sent shows the landing instead.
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
    // Keep the entry's state: it holds the flow's position (flowHistory).
    window.history.replaceState(window.history.state, '', clean);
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
  const [surveyClosed, setSurveyClosed] = useState(false);
  const [clockChecked, setClockChecked] = useState(false);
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
  /** During the opening: the signature has signed (its glyphs have landed). */
  const [signShown, setSignShown] = useState(false);
  /** The landing's own one-time fade plays only on the very first landing of this mount. */
  const landingFirst = useRef(true);
  /** Seconds the corner mark waits, so it comes in just after the signature has whipped off. */
  const brandDelay = useRef(0);

  const discordTimerRef = useRef<number | null>(null);
  const prevInitialRef = useRef(initialView);

  useEffect(() => {
    dismissBoot();
    // The gate's sign-in buttons are then complete (icon and label) from its first frame.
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
  // must not swap in the "already done" one, which would replay the whole screen. Landing back
  // from a sign-in started on the finish screen counts too: that finish screen claims the reward
  // itself and must stay.
  const [finishedHere, setFinishedHere] = useState(() => getPendingSurveyRescue() !== null);

  const showLanding = useCallback(() => {
    clearViewQueryParam();
    setView('landing');
    setFinishedHere(false);
    if (session.user) {
      void fetchReward();
    }
  }, [fetchReward, session.user]);

  // "Back to the homepage" (finish screen, corner logo, signed-in Back on question 1): straight
  // to the homepage entry in one move. Loaded straight into the flow, that entry is this one.
  const goToLanding = useCallback(() => {
    if (goHome()) return;
    showLanding();
    retagEntry('landing');
  }, [showLanding]);

  // The gate's own Back: one entry back, the same as the browser's.
  const backFromGate = useCallback(() => {
    if (stepBack()) return;
    showLanding();
    retagEntry('landing');
  }, [showLanding]);

  // Anonymous Back on question 1: the gate, through history when it is the entry below.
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

  // Tag the entry the page opened on with the view it shows (a stale or rescued entry is
  // rewritten to match the screen).
  useEffect(() => {
    const pos = tagEntry(view);
    // Reloaded on a finished run's entry: the landing shows already; move to the homepage
    // entry under it too (a move, not a push), so the next Back leaves rather than repeating it.
    if (isStale(pos) && !getPendingSurveyRescue() && goHome()) return;
    if (pos.view !== view) retagEntry(view);
    // Only on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Landed on a gate entry while signed in: carry on past it, the way the visitor was going.
  const skipGate = useCallback(
    (direction: 1 | -1) => {
      const depth = readPosition()?.depth ?? 0;
      if (direction > 0) {
        window.history.forward();
      } else if (depth > 0) {
        window.history.back();
      } else {
        showLanding();
        retagEntry('landing');
      }
    },
    [showLanding],
  );

  useEffect(
    () =>
      subscribeFlow(({ position, direction, home }) => {
        if (home || !position || position.view === 'landing') {
          if (!position || position.view !== 'landing' || position.done) retagEntry('landing');
          showLanding();
          return;
        }
        if (position.view === 'gate' && userRef.current) {
          skipGate(direction);
          return;
        }
        setView(position.view);
      }),
    [showLanding, skipGate],
  );

  // Opened on a gate entry (a reload, or ?view=gate) by a visitor who turns out to be signed in.
  const gateCheck = useRef(view === 'gate');
  useEffect(() => {
    if (!gateCheck.current || !session.ready) return;
    gateCheck.current = false;
    if (session.user && viewRef.current === 'gate') skipGate(-1);
  }, [session.ready, session.user, skipGate]);

  // The signature is on screen when there is no opening, or once its glyphs have landed.
  const signVisible = !intro || signShown;

  const handleStart = () => {
    if (surveyClosed && !showCompletedHome) return;
    // The logo whip: the corner mark comes in once the signature has whipped off and the title
    // has cleared that corner (if the signature had not signed yet, only the corner mark plays).
    brandDelay.current = reduced ? 0 : dur.swingHandoff;
    gateCheck.current = false;
    if (session.user) {
      pushEntry('survey');
      setView('survey');
    } else {
      pushEntry('gate');
      setView('gate');
    }
  };

  // Gate -> questions: one step forward.
  const enterSurvey = () => {
    gateCheck.current = false;
    pushEntry('survey');
    setView('survey');
  };

  // Whether the landing knows yet which version to show (new visitor, finished visitor, or closed).
  // Until it does, the landing waits rather than showing the button and swapping it out.
  const waitingAuth = !session.ready && api.isLoggedIn();
  const waitingReward = Boolean(session.user && rewardCheckedUserId !== session.user.id);
  const landingReady = !waitingAuth && !waitingReward && clockChecked;

  // Arriving straight on the survey (a sign-in redirect lands on /?view=survey): wait for the
  // account, its reward, and the server clock before choosing between the questions, finish screen,
  // or closed notice, so a visitor never sees a wrong screen flash by first.
  // Not once this visit's own finish screen is up: signing in there (the email form) must not
  // swap it for the waiting screen and back.
  const waitingSurveyRewardCheck = Boolean(
    view !== 'landing' &&
      !finishedHere &&
      !getPendingSurveyRescue() &&
      (!clockChecked || waitingAuth || (session.user && rewardCheckedUserId !== session.user.id)),
  );
  const showCompletedHome = Boolean(session.user && reward?.completed);

  /* ---- Admin only: put my own account back to "survey not done" ---- */

  // For walking the flow again (Dex, 6 Dec 2026). Same server call as RESET SURVEY in
  // /staff/accounts, which refuses anyone who is not an admin; the button is only shown to one.
  // Two presses, so a slip next to "Đăng xuất" does not wipe a survey.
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
      // Nothing left over from the old run: no kept answers, no stale entries.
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

  /* ---- The opening ---- */

  // Leaving the landing ends the opening for this session.
  useEffect(() => {
    if (view === 'landing') return;
    landingFirst.current = false;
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

  // When the signature counts as signed: its last glyph has landed (or a tap brought it to rest).
  useEffect(() => {
    if (!intro || signHold || signShown) return;
    const s = rushed ? RUSH_S + 0.2 : SIGN_AFTER_PEN_S + LOGO_REVEAL.glyph(3) + 0.35;
    const id = window.setTimeout(() => setSignShown(true), s * 1000);
    return () => window.clearTimeout(id);
  }, [intro, signHold, signShown, rushed]);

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

  // The landing's own first arrival: still for the opening, one short fade for a returning
  // visitor. Coming back to it later, its pieces fly in instead (DepthStage).
  const landingEnter =
    !landingFirst.current || intro
      ? { initial: false as const }
      : { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: STILL_FADE_S, ease: ease.settle } } };

  const onLanding = view === 'landing';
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
  // Which way the camera moves for this change: deeper is forward.
  const lastScreen = useRef<Screen>(screen);
  const travel = useRef<1 | -1>(1);
  if (lastScreen.current !== screen) {
    travel.current = SCREEN_DEPTH[screen] >= SCREEN_DEPTH[lastScreen.current] ? 1 : -1;
    lastScreen.current = screen;
  }

  // The account line (signed in, on the landing) is above everything, so the camera passes it
  // over the top; coming back it drops in from there. Its first appearance is the opening's.
  const accountMotion = left
    ? reduced
      ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: dur.fade } } }
      : {
          initial: { opacity: 1, y: -64, scale: 1.15 },
          animate: { opacity: 1, y: 0, scale: 1, transition: { duration: dur.camera, ease: ease.camera } },
        }
    : landingReady
      ? chromeFade(AT.chrome)
      : { initial: false as const };
  const accountExit = reduced
    ? { opacity: 0, transition: { duration: dur.exit } }
    : {
        y: -64,
        scale: 1.15,
        opacity: [1, 1, 0],
        transition: {
          duration: dur.camera * 0.92,
          ease: ease.cameraPast,
          opacity: { duration: dur.camera * 0.92, times: [0, 0.6, 1] },
        },
      };

  const flowScreen = (content: ReactNode) => (
    <main className="spage__main teaser__flow">
      <div className="teaser__screen">{content}</div>
    </main>
  );

  return (
    <div className="teaser on-dark" data-view={view} data-state={showCompletedHome ? 'done' : 'new'}>
      <header className="spage__bar teaser__bar">
        {/* One cell: the corner mark and the account line can overlap while one leaves. */}
        <div className="teaser__bar-slot">
          <AnimatePresence>
            {!onLanding ? (
              <SwingMark key="brand" className="teaser__bar-left" delay={brandDelay.current}>
                <button type="button" className="spage__brand teaser__brand-link" aria-label={t('header.home')} onClick={goToLanding}>
                  <KodomareLogo className="spage__logo" onDark />
                </button>
              </SwingMark>
            ) : session.user ? (
              <m.div key="account" className="teaser__bar-left" exit={accountExit} {...accountMotion}>
                <div className="teaser__account" title={signedInLabel}>
                  <Icon name="user" className="teaser__account-icon" />
                  <span className="teaser__account-email" aria-hidden="true">
                    {session.user.email}
                  </span>
                  <span className="sr-only">{signedInLabel}</span>
                  <button type="button" className="teaser__signout" onClick={() => void logOut()}>
                    {t('header.logout')}
                  </button>
                  {canResetOwnSurvey ? (
                    <button
                      type="button"
                      className="teaser__signout teaser__reset"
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
              </m.div>
            ) : null}
          </AnimatePresence>
        </div>

        <m.div className="teaser__bar-right" {...chromeFade(AT.chrome)}>
          <LangSwitch ground="dark" />
        </m.div>
      </header>

      <DepthStage screenKey={screen} direction={travel.current} layout="flex" className="teaser__stage" scrollToTop clipTop>
        {screen === 'landing' ? (
          <m.div
            className="teaser__landing"
            data-depth-select=".teaser__title, .teaser__meta, .teaser__thanks, .teaser__reward .reward__slot, .teaser__reward .reward__actions, .teaser__reward .reward__boost, .teaser__cta, .teaser__cta-hint, .teaser__closed, .teaser__sign .logo-reveal, .teaser__foot"
            {...landingEnter}
          >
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
                      <m.p className="teaser__thanks" data-depth="0.5" {...rise(AT.action, 10)}>
                        {t('teaser.done.thanks')}
                      </m.p>
                      {/* The block rises as one in the opening; in a camera move its parts are pieces of their own,
                          so the ticket and its copy row can be carried while the line under them moves with the screen. */}
                      <m.div className="teaser__reward" {...rise(AT.hint, 12)}>
                        {/* During the opening the block itself only rises at AT.hint: the ticket waits for it. */}
                        <RewardSummary
                          reward={reward}
                          variant="home"
                          revealDelay={intro && !rushed ? AT.hint + dur.enter : undefined}
                        />
                      </m.div>
                    </>
                  ) : surveyClosed ? (
                    <m.div className="teaser__closed" data-depth="0.55" {...rise(AT.action, 12)}>
                      <p className="teaser__closed-title">{t('teaser.survey_closed.title')}</p>
                      <p className="teaser__closed-body">{t('teaser.survey_closed.body')}</p>
                      {!session.user ? (
                        <Link href={ROUTES.login} className="teaser__closed-login">
                          {t('teaser.survey_closed.login')}
                        </Link>
                      ) : null}
                    </m.div>
                  ) : (
                    <div className="teaser__cta-wrap">
                      {/* Clickable from the first frame: an arriving button never blocks a tap. */}
                      <m.button
                        type="button"
                        className="teaser__cta u-pop"
                        data-depth="0.7"
                        onClick={handleStart}
                        {...rise(AT.action, 12)}
                      >
                        <span>{t('teaser.cta')}</span>
                        <Icon name="arrow-right" size={18} className="teaser__cta-arrow" />
                      </m.button>
                      <m.p className="teaser__cta-hint" data-depth="0.45" {...rise(AT.hint, 8)}>
                        {t('teaser.cta_hint.before')}
                        <strong className="teaser__cta-pct">{t('teaser.cta_hint.pct')}</strong>
                        {t('teaser.cta_hint.after')}
                      </m.p>
                    </div>
                  )}
                </main>

                <div className="teaser__sign">
                  <LogoReveal
                    className="teaser__logo"
                    play={intro}
                    hold={signHold}
                    rush={rushed}
                    delay={rushed ? 0 : SIGN_AFTER_PEN_S}
                    swing={signVisible}
                  />
                </div>

                <m.footer className="teaser__foot" data-depth="0.25" {...chromeFade(AT.chrome)}>
                  <div className="teaser__foot-links">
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
                  </div>
                  <p className="teaser__disclaimer">{t('legal.disclaimer')}</p>
                </m.footer>
              </>
            ) : null}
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
