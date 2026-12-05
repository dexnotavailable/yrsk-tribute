/*
  Direction B — "Gallery Poster" dark teaser landing page (`/` when siteMode === 'teaser',
  or `/teaser`, `/r/:code`).
  - Pure #0A0A0A obsidian stillness framed by a crisp 1px inset gallery margin
  - Opens like a short title sequence, once per visit (polish round, 5 Dec 2026): the logo's
    glyphs land one by one with a little bounce, a light crosses the mark, then the rule, the
    title, the place, the button, the discount line and the footer arrive in reading order.
    The button is in place within ~1.6 s and can be tapped at any moment. Coming back from the
    gate shows the page at rest with a plain settle. Less motion: one plain fade.
  - Directional depth transitions between Landing -> SplitGate -> SurveyFlow
  - Pre-survey: bone-white `Làm khảo sát →` CTA + crisp 1-line 10% incentive below
  - Post-survey (logged in): minimal Gallery Poster checkmark + live `X%` thank-you line
    + quiet single-line referral subtitle with crisp inline copy-link icon button
*/
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link } from 'wouter';
import { api, type SurveyReward } from '../api';
import { LangSwitch } from '../components/LangSwitch';
import { EVENT, ROUTES } from '../data/event';
import { useT } from '../i18n';
import { Icon } from '../components/icons';
import { LOGO_REVEAL, LogoReveal } from '../components/LogoReveal';
import { dismissBoot } from '../motion/boot';
import { dur, ease, spring, stagger } from '../motion/springs';
import { getPendingSurveyRescue } from '../state/attribution';
import { logOut, useSession } from '../state/session';
import { SurveyDone } from '../survey/SurveyDone';
import { SurveyFlow } from '../survey/SurveyFlow';
import { SplitGate } from './SplitGate';
import {
  buildReferralUrl,
  copyTextToClipboard,
  normalizeReferralCode,
  subscribeRewardUpdates,
} from './referral';
import './TeaserPage.css';

export type TeaserView = 'landing' | 'gate' | 'survey';

export type TeaserPageProps = {
  initialView?: TeaserView;
};

const REWARD_POLL_MS = 60_000;

/*
  The opening sequence, in seconds from the first paint. The text column hangs off TEXT_AT,
  one --t-stagger apart, so the order reads as one deliberate line.

  The logo and the column are timed independently on purpose: LOGO_AT can move (round 2
  puts the hand-drawn TitleLockup first and the logo after it as the band's signature)
  without ever holding back the button, which must stay usable within ~2 s of load.
  The logo glyphs are at rest ~1.1 s after LOGO_AT; the light across it ends ~2.4 s after.
*/
const LOGO_AT = 0.15;
const TEXT_AT = 0.8;
const AT = {
  rule: TEXT_AT - stagger.items,
  title: TEXT_AT,
  meta: TEXT_AT + 2 * stagger.items,
  cta: TEXT_AT + 4 * stagger.items,
  hint: TEXT_AT + 5 * stagger.items,
  chrome: TEXT_AT + 7 * stagger.items,
} as const;
/** After this the sequence counts as seen for the rest of the visit. */
const INTRO_DONE_MS = Math.max(AT.chrome + dur.enter, LOGO_AT + LOGO_REVEAL.settled) * 1000;

/** Once per visit (per page load): coming back from the gate, or remounting, does not replay it. */
let introPlayedThisVisit = false;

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
  const [intro, setIntro] = useState(() => !introPlayedThisVisit && view === 'landing');
  const [reward, setReward] = useState<SurveyReward | null>(null);
  const [rewardCheckedUserId, setRewardCheckedUserId] = useState<string | null>(null);
  const [refCopied, setRefCopied] = useState(false);
  const [discordCopied, setDiscordCopied] = useState(false);

  const refTimerRef = useRef<number | null>(null);
  const discordTimerRef = useRef<number | null>(null);
  const prevInitialRef = useRef(initialView);

  useEffect(() => {
    dismissBoot();
    return () => {
      if (refTimerRef.current !== null) window.clearTimeout(refTimerRef.current);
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

  const safeReferralCode = normalizeReferralCode(reward?.referralCode);

  const handleCopyReferral = async () => {
    if (!safeReferralCode) return;
    await copyTextToClipboard(buildReferralUrl(safeReferralCode));
    setRefCopied(true);
    if (refTimerRef.current !== null) window.clearTimeout(refTimerRef.current);
    refTimerRef.current = window.setTimeout(() => setRefCopied(false), 2000);
  };

  // The sequence plays once: leaving the landing, or letting it finish, marks it as seen.
  useEffect(() => {
    if (view !== 'landing') {
      introPlayedThisVisit = true;
      if (intro) setIntro(false);
      return;
    }
    if (!intro) return;
    const timer = window.setTimeout(() => {
      introPlayedThisVisit = true;
    }, INTRO_DONE_MS);
    return () => window.clearTimeout(timer);
  }, [view, intro]);

  useEffect(() => {
    if (prevInitialRef.current !== initialView) {
      prevInitialRef.current = initialView;
      setView(resolveInitialView(initialView));
    }
  }, [initialView]);

  const goToLanding = useCallback(() => {
    clearViewQueryParam();
    setView('landing');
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

  const waitingSurveyRewardCheck = Boolean(
    view === 'survey' &&
      session.user &&
      !getPendingSurveyRescue() &&
      rewardCheckedUserId !== session.user.id,
  );
  const showCompletedHome = Boolean(session.user && reward?.completed);
  const isMaxed = Boolean(
    reward && (reward.discountPct >= reward.maxPct || reward.referralCount >= reward.maxReferrals),
  );

  // Moving between landing, gate and survey: settle in at the shared pace, leave quicker.
  const stageInitial = reduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.99 };
  const stageAnimate = { opacity: 1, y: 0, scale: 1, transition: { duration: dur.enter, ease: ease.settle } };
  const stageExit = reduced
    ? { opacity: 0, transition: { duration: dur.exit } }
    : { opacity: 0, y: -12, scale: 0.99, transition: { duration: dur.exit, ease: ease.out } };

  // One step of the opening sequence. Not playing: already at rest (the landing settles in as a whole).
  const reveal = (delay: number, y = 12, duration: number = dur.enter) =>
    !intro
      ? { initial: false as const }
      : reduced
        ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: dur.fade } }
        : {
            initial: { opacity: 0, y },
            animate: { opacity: 1, y: 0 },
            transition: { duration, delay, ease: ease.settle },
          };
  // The frame, the top bar and the footer: a plain fade, last, so the eye starts on the logo.
  const chromeFade = (delay: number) =>
    !intro
      ? { initial: false as const }
      : {
          initial: { opacity: 0 },
          animate: { opacity: 1 },
          transition: { duration: reduced ? dur.fade : dur.enterSlow, delay: reduced ? 0 : delay, ease: ease.settle },
        };

  return (
    <div className="teaser on-dark" data-view={view}>
      <m.div className="teaser__frame" aria-hidden="true" {...chromeFade(0)} />

      <m.header className="teaser__bar" {...chromeFade(AT.chrome)}>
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
      </m.header>

      <main className="teaser__main">
        <AnimatePresence mode="wait">
          {view === 'landing' ? (
            <m.div
              key="landing"
              className="teaser__landing"
              initial={intro ? { opacity: 1 } : stageInitial}
              animate={stageAnimate}
              exit={stageExit}
            >
              <div className="teaser__brand">
                <LogoReveal className="teaser__logo" play={intro} delay={LOGO_AT} />
              </div>

              <m.span
                className="teaser__rule"
                aria-hidden="true"
                {...(!intro
                  ? { initial: false as const }
                  : {
                      initial: reduced ? { opacity: 0 } : { opacity: 0, scaleX: 0 },
                      animate: { opacity: 1, scaleX: 1 },
                      transition: reduced
                        ? { duration: dur.fade }
                        : { duration: dur.enterSlow, delay: AT.rule, ease: ease.settle },
                    })}
              />

              {/* Typeset title: one element, one entrance. Swapped for TitleLockup in round 2. */}
              <m.h1 className="teaser__masthead" {...reveal(AT.title, 14, dur.enterSlow)}>
                {t('teaser.title.full')}
              </m.h1>

              <m.p className="teaser__meta" {...reveal(AT.meta, 10)}>
                {t('teaser.location')}
              </m.p>

              <div className="teaser__action">
                {showCompletedHome && reward ? (
                  <m.div className="teaser__completed" {...reveal(AT.cta, 12)}>
                    <m.div
                      className="teaser__done-badge"
                      initial={reduced ? false : { opacity: 0, scale: 0.94 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={spring.tactile}
                    >
                      <svg className="teaser__done-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path
                          d="M3 8.5L6.4 11.8L13 4.5"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="square"
                        />
                      </svg>
                      <span>{t('teaser.done.badge')}</span>
                    </m.div>

                    <p className="teaser__done-sub">
                      {t('teaser.done.thank_you', { pct: reward.discountPct })}
                    </p>

                    {isMaxed ? (
                      <p className="teaser__ref-inline teaser__ref-inline--maxed">
                        {t('teaser.ref.maxed', { max: reward.maxPct, maxRef: reward.maxReferrals })}
                      </p>
                    ) : safeReferralCode ? (
                      <div className="teaser__ref-inline">
                        <span className="teaser__ref-text">
                          {t('teaser.ref.minimal')}
                          {reward.referralCount > 0 ? (
                            <span className="teaser__ref-pill">
                              {Math.min(reward.referralCount, reward.maxReferrals)}/{reward.maxReferrals}
                            </span>
                          ) : null}
                        </span>

                        <m.button
                          type="button"
                          className="teaser__ref-icon-btn"
                          data-copied={refCopied || undefined}
                          aria-label={t('teaser.ref.copy_label')}
                          title={buildReferralUrl(safeReferralCode)}
                          whileTap={reduced ? undefined : { scale: 0.92 }}
                          transition={spring.tactile}
                          onClick={() => void handleCopyReferral()}
                        >
                          {refCopied ? (
                            <>
                              <svg className="teaser__ref-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                <path d="M3 8.5L6.4 11.8L13 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" />
                              </svg>
                              <span className="teaser__ref-copied-tag">{t('teaser.discord_copied')}</span>
                            </>
                          ) : (
                            <svg className="teaser__ref-svg" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                              <rect x="5.5" y="5.5" width="8" height="8" stroke="currentColor" strokeWidth="1.4" />
                              <path d="M10.5 5.5V2.5H2.5V10.5H5.5" stroke="currentColor" strokeWidth="1.4" />
                            </svg>
                          )}
                        </m.button>
                        <span className="sr-only" aria-live="polite">
                          {refCopied ? t('teaser.ref.copied') : ''}
                        </span>
                      </div>
                    ) : null}
                  </m.div>
                ) : (
                  <div className="teaser__cta-wrap">
                    {/* Clickable from the first frame: an arriving button never blocks a tap. */}
                    <m.button
                      type="button"
                      className="teaser__cta u-pop"
                      onClick={handleStart}
                      {...reveal(AT.cta, 12)}
                    >
                      <span>{t('teaser.cta')}</span>
                      <Icon name="arrow-right" size={18} className="teaser__cta-arrow" />
                    </m.button>
                    <m.p className="teaser__cta-hint" {...reveal(AT.hint, 8)}>
                      {t('teaser.cta_hint.before')}
                      <strong className="teaser__cta-pct">{t('teaser.cta_hint.pct')}</strong>
                      {t('teaser.cta_hint.after')}
                    </m.p>
                  </div>
                )}
              </div>
            </m.div>
          ) : view === 'gate' ? (
            <m.div
              key="gate"
              className="teaser__stage"
              initial={stageInitial}
              animate={stageAnimate}
              exit={stageExit}
            >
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
              initial={stageInitial}
              animate={stageAnimate}
              exit={stageExit}
            >
              {waitingSurveyRewardCheck ? (
                <div className="spage__loading" role="status" aria-live="polite">
                  <span className="spage__loading-dot" aria-hidden="true" />
                  <span>{t('boot.loading')}</span>
                </div>
              ) : showCompletedHome && reward && !getPendingSurveyRescue() ? (
                <SurveyDone
                  responseId=""
                  initialCoupon={null}
                  initialReward={reward}
                  onExit={goToLanding}
                />
              ) : (
                <SurveyFlow onBack={goToLanding} onDoneExit={goToLanding} />
              )}
            </m.div>
          )}
        </AnimatePresence>
      </main>

      {view === 'landing' ? (
        <m.footer
          className="teaser__foot"
          {...(intro
            ? chromeFade(AT.chrome)
            : { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: dur.enter, ease: ease.settle } })}
        >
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
        </m.footer>
      ) : null}
    </div>
  );
}
