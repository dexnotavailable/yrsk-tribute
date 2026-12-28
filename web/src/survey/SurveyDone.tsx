/*
  SurveyDone — the finish screen. One main thing per state.
  - Signed in: the thanks, then RewardSummary (the discount counts up once, then the invite link).
  - Anonymous: the thanks with a small check drawing itself, then one offer to sign in for the
    discount (OAuth + collapsible email), which calls claimSurveyCoupon, binds 10% (and credits the
    referrer), and turns into the signed-in state.
  - Inside social in-app browsers Google is not offered (it refuses to sign in there).
  - One way home.
*/
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type JSX, type KeyboardEvent } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link } from 'wouter';
import { api, isApiError, type Coupon, type SurveyReward } from '../api';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { Icon } from '../components/icons';
import { REWARD_BEAT, RewardSummary, rewardIntroPending } from '../components/RewardSummary';
import { dur, ease, stagger } from '../motion/springs';
import { clearPendingSurveyRescue, getPendingSurveyRescue, getVisitorId, savePendingSurveyRescue } from '../state/attribution';
import { refreshSession, useSession } from '../state/session';
import { isInAppBrowser } from '../teaser/inAppBrowser';
import { OAuthButtons } from '../teaser/OAuthButtons';
import { clearReferrerCode, notifyRewardUpdated } from '../teaser/referral';
import './SurveyDone.css';

export type SurveyDoneProps = {
  responseId: string;
  initialCoupon: Coupon | null;
  initialReward?: SurveyReward | null;
  onExit?: () => void;
};

type AuthMode = 'login' | 'register';

const AUTH_MODES: readonly AuthMode[] = ['login', 'register'];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;
const REWARD_POLL_MS = 60_000;

// Finish screens whose entrance has already played in this page load. If a host swaps one
// SurveyDone for another (for instance when a reward refresh says "completed"), the new one
// arrives at rest instead of replaying the entrance.
const entrancePlayed = new Set<string>();

function fallbackRewardFromCoupon(coupon: Coupon | null): SurveyReward | null {
  if (!coupon) return null;
  const pct = typeof coupon.discountPct === 'number' && coupon.discountPct > 0 ? coupon.discountPct : 10;
  return {
    completed: true,
    discountPct: pct,
    basePct: 10,
    bonusPerReferralPct: 5,
    maxPct: 25,
    referralCount: Math.max(0, Math.min(3, Math.floor((pct - 10) / 5))),
    maxReferrals: 3,
    referralCode: null,
    couponStatus: coupon.status,
  };
}

export function SurveyDone({ responseId, initialCoupon, initialReward = null, onExit }: SurveyDoneProps): JSX.Element {
  const t = useT();
  const session = useSession();
  const reduced = useReducedMotion() ?? false;
  const formId = useId();

  const [claimedCoupon, setClaimedCoupon] = useState<Coupon | null>(initialCoupon);
  const [reward, setReward] = useState<SurveyReward | null>(initialReward ?? fallbackRewardFromCoupon(initialCoupon));
  const activeCoupon = claimedCoupon ?? initialCoupon;
  const activeReward = reward ?? fallbackRewardFromCoupon(activeCoupon);
  const hasBoundReward = Boolean(activeReward?.completed || activeCoupon !== null);

  const [claiming, setClaiming] = useState(false);
  // Opened before the reward was attached (an anonymous finish, or the reload back from a
  // sign-in): the check stays when the reward arrives, so the heading never jumps and the check
  // never just vanishes.
  const [startedAnon] = useState(() => !hasBoundReward);
  // Landing back from a sign-in started here: the claiming line shows from the first frame,
  // not the sign-in buttons for the moment before the session is known.
  const [rescueAtMount] = useState(() => getPendingSurveyRescue() !== null);
  const waitingClaim = Boolean(session.user) || (!session.ready && rescueAtMount);
  const [rescueError, setRescueError] = useState('');

  // Collapsible email/password auth inside rescue card
  const [showEmail, setShowEmail] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const tabsRef = useRef<Record<AuthMode, HTMLButtonElement | null>>({ login: null, register: null });
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  const [inApp] = useState(isInAppBrowser);
  const entranceKey = session.user?.id ?? (responseId ? `r:${responseId}` : '');
  const [atRest] = useState(() => Boolean(entranceKey) && entrancePlayed.has(entranceKey));
  useEffect(() => {
    if (entranceKey) entrancePlayed.add(entranceKey);
  }, [entranceKey]);
  // The way home arrives after everything else: after the reward's beat the first time it plays,
  // after the sign-in offer for anonymous visitors, at once on a revisit.
  const [footerDelay] = useState<number>(() => {
    if (atRest) return 0;
    if (!hasBoundReward) return 0.6 + stagger.items;
    const pct = (initialReward ?? fallbackRewardFromCoupon(initialCoupon))?.discountPct ?? 0;
    return rewardIntroPending(session.user?.id ?? null, pct)
      ? REWARD_BEAT.reveal + REWARD_BEAT.rest + 3 * stagger.items
      : 0;
  });
  const claimInFlightRef = useRef(false);
  // The way home moves once, smoothly (a transform from where it stood), when the offer turns
  // into the reward: where it stood is read just before the claimed reward is set.
  const footerRef = useRef<HTMLElement>(null);
  const footerFrom = useRef<number | null>(null);
  useLayoutEffect(() => {
    const from = footerFrom.current;
    footerFrom.current = null;
    const el = footerRef.current;
    if (from === null || !el || reduced || !hasBoundReward) return;
    const dy = from - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) return;
    const a = el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0px)' }], {
      duration: dur.camera * 1000,
      easing: `cubic-bezier(${ease.camera.join(', ')})`,
      fill: 'backwards',
    });
    void a.finished.then(() => a.cancel()).catch(() => {});
  }, [hasBoundReward, reduced]);
  const autoAttemptedUserRef = useRef<string | null>(null);

  const refreshReward = useCallback(async () => {
    if (!session.user) return;
    try {
      const next = await api.mySurveyReward();
      if (next.completed || next.referralCode) {
        setReward(next);
      }
    } catch {
      // Ignore transient refresh failure silently
    }
  }, [session.user]);

  // Live auto-refresh of discount % & referral count on mount / focus / visibility / 60s poll
  useEffect(() => {
    if (!session.user || !hasBoundReward) return;
    void refreshReward();

    const onFocus = () => void refreshReward();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshReward();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshReward();
      }
    }, REWARD_POLL_MS);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(intervalId);
    };
  }, [session.user, hasBoundReward, refreshReward]);

  const claimNow = useCallback(async () => {
    if (claimInFlightRef.current || hasBoundReward || !responseId) return;
    claimInFlightRef.current = true;
    setClaiming(true);
    setRescueError('');
    try {
      const res = await api.claimSurveyCoupon(responseId, getVisitorId());
      clearPendingSurveyRescue();
      clearReferrerCode();
      notifyRewardUpdated();
      if (session.user?.id) {
        autoAttemptedUserRef.current = session.user.id;
      }
      footerFrom.current = footerRef.current?.getBoundingClientRect().top ?? null;
      setClaimedCoupon(res.coupon);
      if (res.reward) {
        setReward(res.reward);
      } else {
        setReward(fallbackRewardFromCoupon(res.coupon));
        try {
          const fresh = await api.mySurveyReward();
          if (fresh.completed || fresh.referralCode) setReward(fresh);
        } catch {
          // fallback already shown
        }
      }
      setShowEmail(false);
    } catch (err) {
      if (isApiError(err, 'not_found') || isApiError(err, 'not_allowed') || isApiError(err, 'survey_closed')) {
        clearPendingSurveyRescue();
      }
      const msg = isApiError(err, 'survey_closed')
        ? t('error.survey_closed')
        : isApiError(err, 'network')
          ? t('error.network')
          : isApiError(err, 'login_needed')
            ? t('error.login_needed')
            : t('survey.done.rescue.error');
      setRescueError(msg);
    } finally {
      claimInFlightRef.current = false;
      setClaiming(false);
    }
  }, [hasBoundReward, responseId, session.user?.id, t]);

  // Auto-claim when returning from OAuth redirect (or signing in from another tab)
  useEffect(() => {
    if (!session.ready || !session.user || hasBoundReward) return;
    if (autoAttemptedUserRef.current === session.user.id) return;
    autoAttemptedUserRef.current = session.user.id;
    void claimNow();
  }, [session.ready, session.user, hasBoundReward, claimNow]);

  const handleEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (emailBusy || claiming) return;

    const tidyEmail = email.trim();
    const nextFieldErrors: { email?: string; password?: string } = {};
    if (!tidyEmail) nextFieldErrors.email = t('field.required');
    else if (!EMAIL_SHAPE.test(tidyEmail)) nextFieldErrors.email = t('field.email');

    if (!password) nextFieldErrors.password = t('field.required');
    else if (authMode === 'register' && password.length < MIN_PASSWORD) {
      nextFieldErrors.password = t('field.password');
    }

    setFieldErrors(nextFieldErrors);
    if (nextFieldErrors.email) {
      emailInputRef.current?.focus();
      return;
    }
    if (nextFieldErrors.password) {
      passwordInputRef.current?.focus();
      return;
    }

    setEmailBusy(true);
    setRescueError('');
    try {
      if (authMode === 'login') {
        await api.login({ email: tidyEmail, password });
      } else {
        await api.register({ email: tidyEmail, password });
      }
      await refreshSession();
      await claimNow();
    } catch (err) {
      const msg = isApiError(err, 'wrong_login')
        ? t('error.wrong_login')
        : isApiError(err, 'email_taken')
          ? t('error.email_taken')
          : isApiError(err, 'confirm_email')
            ? t('error.confirm_email')
            : isApiError(err, 'too_many_attempts')
              ? t('error.too_many_attempts')
              : isApiError(err, 'network')
                ? t('error.network')
                : isApiError(err, 'bad_request')
                  ? t('error.bad_request')
                  : t('error.bad_response');
      setRescueError(msg);
    } finally {
      setEmailBusy(false);
    }
  };

  const switchAuthMode = (next: AuthMode, focus = false) => {
    if (next !== authMode) {
      setAuthMode(next);
      setFieldErrors({});
      setRescueError('');
    }
    if (focus) tabsRef.current[next]?.focus();
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = AUTH_MODES.indexOf(authMode);
    let next: AuthMode | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = AUTH_MODES[(idx + 1) % AUTH_MODES.length] ?? null;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = AUTH_MODES[(idx + AUTH_MODES.length - 1) % AUTH_MODES.length] ?? null;
    } else if (event.key === 'Home') {
      next = 'login';
    } else if (event.key === 'End') {
      next = 'register';
    }
    if (next) {
      event.preventDefault();
      switchAuthMode(next, true);
    }
  };

  const redirectPath =
    typeof window !== 'undefined' ? `${window.location.pathname}?view=survey` : `${ROUTES.survey}?view=survey`;

  const settle = { duration: dur.enter, ease: ease.settle };
  // The anonymous offer follows the thanks; the way home comes last in either state.
  const offerDelay = reduced ? 0 : 0.6;

  return (
    <m.section
      className="sdone on-dark"
      aria-labelledby={`${formId}-title`}
      // No fade of its own: the screen is brought in by the camera move around it (DepthStage),
      // and a fade on top of that left the screen empty for the first beat of the arrival.
      initial={false}
    >
      <div className="sdone__head">
        {!hasBoundReward || startedAnon ? (
          <svg className="sdone__check" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <m.path
              d="M4.5 12.5l4.8 4.8L19.5 7"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="square"
              initial={reduced ? { opacity: 0 } : { pathLength: 0, opacity: 0 }}
              animate={reduced ? { opacity: 1 } : { pathLength: 1, opacity: 1 }}
              transition={
                reduced
                  ? { duration: dur.fade }
                  : { pathLength: { duration: 0.5, ease: ease.settle, delay: 0.2 }, opacity: { duration: 0.01, delay: 0.2 } }
              }
            />
          </svg>
        ) : null}
        <h1 id={`${formId}-title`} className="sdone__title">
          {t('survey.done.title')}
        </h1>
      </div>

      {/* popLayout: the offer fades out where it stands while the reward takes its place in the
          same moment, so the ticket starts printing as the claiming line clears (no empty beat)
          and the way home moves once, smoothly, to where it ends up. */}
      <AnimatePresence mode="popLayout">
        {hasBoundReward && activeReward ? (
          <m.div key="reward" className="sdone__reward" exit={{ opacity: 0, transition: { duration: dur.exit } }}>
            <RewardSummary
              reward={activeReward}
              variant="page"
              revealDelay={startedAnon && !reduced ? dur.exit * 0.6 : undefined}
            />
          </m.div>
        ) : (
          <m.div
            key="rescue"
            className="sdone__rescue"
            // Travels in with the heading as part of the camera move (no fade of its own).
            initial={reduced ? { opacity: 0 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, transition: { duration: dur.exit } }}
            transition={{ ...settle, delay: offerDelay }}
          >
            <div className="sdone__rescue-head">
              <h2 className="sdone__rescue-title">{t('survey.done.rescue.title')}</h2>
              <p className="sdone__rescue-body">{t('survey.done.rescue.body')}</p>
            </div>

            {rescueError ? (
              <div className="sdone__error" role="alert">
                <span>{rescueError}</span>
                {session.user && !claiming ? (
                  <button type="button" className="sdone__retry u-pop" onClick={() => void claimNow()}>
                    {t('error.retry')}
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* Signed in, the sign-in block keeps its place (hidden) under the claiming line until
                the reward replaces the whole offer, so nothing below it jumps. */}
            {!session.user || !rescueError ? (
              <div className="sdone__rescue-auth" data-held={waitingClaim ? '' : undefined}>
                {waitingClaim ? (
                  <div className="sdone__claiming" role="status" aria-live="polite">
                    <span className="sdone__pulse" aria-hidden="true" />
                    <span>{t('survey.done.rescue.claiming')}</span>
                  </div>
                ) : null}
                <div className="sdone__rescue-held" inert={waitingClaim}>
                <OAuthButtons
                  theme="dark"
                  redirectPath={redirectPath}
                  onBeforeAuth={() => savePendingSurveyRescue(responseId)}
                  onSuccess={() => void claimNow()}
                  onError={setRescueError}
                  exclude={inApp ? ['google'] : undefined}
                  email={{
                    label: t(showEmail ? 'gate.login.email_hide' : 'gate.login.email_toggle'),
                    open: showEmail,
                    controls: `${formId}-email-panel`,
                    disabled: claiming || emailBusy,
                    onToggle: () => {
                      setShowEmail((open) => !open);
                      setRescueError('');
                      setFieldErrors({});
                    },
                  }}
                />

                <AnimatePresence initial={false}>
                  {showEmail ? (
                    <m.div
                      id={`${formId}-email-panel`}
                      className="sdone__email-wrap"
                      initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={reduced ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                      exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={reduced ? { duration: dur.fade } : settle}
                    >
                      <form className="sdone__email-form" noValidate onSubmit={(e) => void handleEmailSubmit(e)}>
                        <div
                          className="sdone__tabs"
                          role="tablist"
                          aria-label={t('gate.login.email_toggle')}
                          onKeyDown={onTabKeyDown}
                        >
                          {AUTH_MODES.map((which) => (
                            <button
                              key={which}
                              ref={(el) => {
                                tabsRef.current[which] = el;
                              }}
                              type="button"
                              role="tab"
                              id={`${formId}-tab-${which}`}
                              aria-selected={authMode === which}
                              aria-controls={`${formId}-tabpanel`}
                              tabIndex={authMode === which ? 0 : -1}
                              className="sdone__tab"
                              onClick={() => switchAuthMode(which)}
                            >
                              {t(which === 'login' ? 'login.tab.login' : 'login.tab.register')}
                            </button>
                          ))}
                        </div>

                        <div
                          id={`${formId}-tabpanel`}
                          role="tabpanel"
                          aria-labelledby={`${formId}-tab-${authMode}`}
                          className="sdone__field-group"
                        >
                          <div className="sdone__field">
                            <label htmlFor={`${formId}-email`} className="sdone__label">
                              {t('login.email')}
                            </label>
                            <input
                              ref={emailInputRef}
                              id={`${formId}-email`}
                              className="sdone__input"
                              type="email"
                              name="email"
                              autoComplete="email"
                              inputMode="email"
                              autoCapitalize="none"
                              spellCheck={false}
                              value={email}
                              aria-invalid={Boolean(fieldErrors.email) || undefined}
                              aria-describedby={fieldErrors.email ? `${formId}-email-err` : undefined}
                              onChange={(e) => {
                                setEmail(e.target.value);
                                if (fieldErrors.email) setFieldErrors((old) => ({ ...old, email: undefined }));
                              }}
                            />
                            {fieldErrors.email ? (
                              <span id={`${formId}-email-err`} className="sdone__field-err">
                                {fieldErrors.email}
                              </span>
                            ) : null}
                          </div>

                          <div className="sdone__field">
                            <label htmlFor={`${formId}-password`} className="sdone__label">
                              {t('login.password')}
                            </label>
                            <input
                              ref={passwordInputRef}
                              id={`${formId}-password`}
                              className="sdone__input"
                              type="password"
                              name="password"
                              autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                              value={password}
                              aria-invalid={Boolean(fieldErrors.password) || undefined}
                              aria-describedby={
                                fieldErrors.password
                                  ? `${formId}-password-err`
                                  : authMode === 'register'
                                    ? `${formId}-password-hint`
                                    : undefined
                              }
                              onChange={(e) => {
                                setPassword(e.target.value);
                                if (fieldErrors.password) setFieldErrors((old) => ({ ...old, password: undefined }));
                              }}
                            />
                            {authMode === 'register' && !fieldErrors.password ? (
                              <span id={`${formId}-password-hint`} className="sdone__field-hint">
                                {t('login.password.hint')}
                              </span>
                            ) : null}
                            {fieldErrors.password ? (
                              <span id={`${formId}-password-err`} className="sdone__field-err">
                                {fieldErrors.password}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <button
                          type="submit"
                          className="sdone__submit u-pop"
                          disabled={emailBusy || claiming}
                          aria-busy={emailBusy || claiming || undefined}
                        >
                          {claiming
                            ? t('survey.done.rescue.claiming')
                            : t(authMode === 'login' ? 'login.submit.login' : 'login.submit.register')}
                        </button>
                      </form>
                    </m.div>
                  ) : null}
                </AnimatePresence>
                </div>
              </div>
            ) : null}
          </m.div>
        )}
      </AnimatePresence>

      <m.footer
        className="sdone__footer"
        ref={footerRef}
        // Anonymous: travels in with the rest of the screen. Signed in: waits for the reward's beat.
        initial={atRest || (!hasBoundReward && !reduced) ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{
          duration: reduced ? dur.fade : dur.enter,
          ease: ease.settle,
          delay: reduced ? 0 : footerDelay,
        }}
      >
        {onExit ? (
          <button
            type="button"
            className="sdone__home u-pop"
            onClick={() => {
              clearPendingSurveyRescue();
              onExit();
            }}
          >
            <Icon name="arrow-left" />
            <span>{t('survey.done.home')}</span>
          </button>
        ) : (
          <Link href={ROUTES.home} className="sdone__home u-pop" onClick={() => clearPendingSurveyRescue()}>
            <Icon name="arrow-left" />
            <span>{t('survey.done.home')}</span>
          </Link>
        )}
      </m.footer>
    </m.section>
  );
}
