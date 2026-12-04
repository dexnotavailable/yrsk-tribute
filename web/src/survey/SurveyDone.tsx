/*
  SurveyDone — Direction B ("Gallery Poster") account-bound reward & viral referral card.
  - NO coupon code box for fans — discount is bound automatically to their account!
  - Authenticated state:
      Headline: "Tài khoản bạn đã được đính kèm một coupon {pct}%" /
                "A {pct}% discount has been attached to your account"
      Below: Gallery Poster Viral Referral Boost Card (+5%/friend, up to 25% max)
             with 4-step tier progress (10% -> 15% -> 20% -> 25% MAX), live refresh,
             kodomare.com/r/<code> display, inverted bone-white COPY LINK + native share.
  - Anonymous state:
      Clean 1-click sign-in rescue (OAuth + in-app guard + collapsible email/password)
      that calls claimSurveyCoupon, binds 10% (and credits referrer), and transitions
      smoothly into the referral boost card.
*/
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type JSX, type KeyboardEvent } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link } from 'wouter';
import { api, isApiError, type Coupon, type SurveyReward } from '../api';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { dur, ease, spring } from '../motion/springs';
import { clearPendingSurveyRescue, getVisitorId, savePendingSurveyRescue } from '../state/attribution';
import { refreshSession, useSession } from '../state/session';
import { isInAppBrowser } from '../teaser/inAppBrowser';
import { OAuthButtons } from '../teaser/OAuthButtons';
import {
  buildReferralUrl,
  canNativeShare,
  clearReferrerCode,
  copyTextToClipboard,
  formatReferralDisplay,
  normalizeReferralCode,
  notifyRewardUpdated,
} from '../teaser/referral';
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

function buildRewardTiers(reward: SurveyReward): number[] {
  const tiers: number[] = [];
  for (let i = 0; i <= reward.maxReferrals; i++) {
    tiers.push(Math.min(reward.maxPct, reward.basePct + i * reward.bonusPerReferralPct));
  }
  return tiers;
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
  const safeReferralCode = normalizeReferralCode(activeReward?.referralCode);

  const [claiming, setClaiming] = useState(false);
  const [rescueError, setRescueError] = useState('');

  // Clipboard state for referral link
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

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

  const claimInFlightRef = useRef(false);
  const autoAttemptedUserRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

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
      if (isApiError(err, 'not_found') || isApiError(err, 'not_allowed')) {
        clearPendingSurveyRescue();
      }
      const msg = isApiError(err, 'network')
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

  const handleCopyLink = async () => {
    if (!safeReferralCode) return;
    const url = buildReferralUrl(safeReferralCode);
    await copyTextToClipboard(url);
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (!safeReferralCode || !canNativeShare()) return;
    try {
      await navigator.share({
        title: t('teaser.ref.share_title'),
        text: t('teaser.ref.share_text'),
        url: buildReferralUrl(safeReferralCode),
      });
    } catch {
      // user cancelled native share
    }
  };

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

  const cardEnter = { opacity: 1, y: 0 };
  const cardInitial = reduced ? { opacity: 0 } : { opacity: 0, y: 12 };
  const cardExit = reduced ? { opacity: 0 } : { opacity: 0, y: -8 };

  const discountPct = activeReward?.discountPct ?? 10;
  const rewardTiers = activeReward ? buildRewardTiers(activeReward) : [10, 15, 20, 25];
  const isMaxed = Boolean(
    activeReward &&
      (activeReward.discountPct >= activeReward.maxPct || activeReward.referralCount >= activeReward.maxReferrals),
  );
  const nativeShareAvailable = canNativeShare();

  return (
    <m.section
      className="sdone on-dark"
      aria-labelledby={`${formId}-title`}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: dur.fade } : { duration: 0.3, ease: ease.out }}
    >
      <header className="sdone__header">
        <m.span
          className="sdone__badge"
          initial={reduced ? false : { opacity: 0, scale: 0.88 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={spring.tactile}
        >
          <m.svg
            className="sdone__badge-icon"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            initial={reduced ? false : { scale: 0.65, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ ...spring.tactile, delay: 0.05 }}
          >
            <path
              d="M3 8.5L6.4 11.8L13 4.5"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="square"
            />
          </m.svg>
          <span>{t('survey.done.badge')}</span>
        </m.span>

        <m.h1
          id={`${formId}-title`}
          className="sdone__title"
          key={hasBoundReward ? `bound-${discountPct}` : 'anon-title'}
          initial={reduced ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reduced ? { duration: 0.14 } : { duration: 0.28, delay: 0.06, ease: ease.out }}
        >
          {hasBoundReward
            ? t('survey.done.attached', { pct: discountPct })
            : t('survey.done.title')}
        </m.h1>

        {hasBoundReward ? (
          <m.div
            className="sdone__sub-stack"
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={reduced ? { duration: 0.14 } : { duration: 0.26, delay: 0.1, ease: ease.out }}
          >
            <p className="sdone__attached-note">{t('survey.done.attached_note')}</p>
            {session.user ? (
              <p className="sdone__account">{t('teaser.signed_in_as', { email: session.user.email })}</p>
            ) : null}
          </m.div>
        ) : null}
      </header>

      <AnimatePresence mode="wait">
        {hasBoundReward && activeReward ? (
          <m.div
            key="referral"
            className="sdone__ref"
            initial={cardInitial}
            animate={cardEnter}
            exit={cardExit}
            transition={reduced ? { duration: dur.fade } : { duration: 0.3, delay: 0.12, ease: ease.out }}
          >
            <div className="sdone__ref-head">
              <span className="sdone__ref-kicker">{t('survey.done.ref.kicker')}</span>
              <span className="sdone__ref-counter">
                {t('teaser.ref.friends', { count: activeReward.referralCount, max: activeReward.maxReferrals })}
              </span>
            </div>

            <p className="sdone__ref-desc">{t('survey.done.ref.desc')}</p>

            {/* 4-step architectural discount tier progress (10% -> 15% -> 20% -> 25% MAX) */}
            <div className="sdone__tiers" role="list" aria-label={t('survey.done.ref.kicker')}>
              {rewardTiers.map((pct, idx) => {
                const reached = activeReward.discountPct >= pct;
                const current =
                  reached &&
                  (idx === rewardTiers.length - 1 || activeReward.discountPct < (rewardTiers[idx + 1] ?? 100));
                const isTop = idx === rewardTiers.length - 1;
                return (
                  <m.div
                    key={pct}
                    role="listitem"
                    className="sdone__tier"
                    data-reached={reached || undefined}
                    data-current={current || undefined}
                    initial={reduced ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: 0.22, delay: 0.16 + idx * 0.035, ease: ease.out }
                    }
                  >
                    <span className="sdone__tier-pct">{pct}%</span>
                    <span className="sdone__tier-tag">
                      {idx === 0 ? 'BASE' : isTop ? 'MAX' : `+${idx * activeReward.bonusPerReferralPct}%`}
                    </span>
                  </m.div>
                );
              })}
            </div>

            {isMaxed ? (
              <p className="sdone__ref-maxed">
                {t('survey.done.ref.maxed', { max: activeReward.maxPct, maxRef: activeReward.maxReferrals })}
              </p>
            ) : null}

            {safeReferralCode ? (
              <div className="sdone__link-row">
                <span className="sdone__link-display" title={buildReferralUrl(safeReferralCode)}>
                  {formatReferralDisplay(safeReferralCode)}
                </span>

                <div className="sdone__link-actions">
                  <m.button
                    type="button"
                    className="sdone__copy"
                    data-copied={copied || undefined}
                    whileTap={reduced ? undefined : { scale: 0.98 }}
                    transition={spring.tactile}
                    onClick={() => void handleCopyLink()}
                  >
                    {copied ? (
                      <svg className="sdone__copy-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M3 8.5L6.4 11.8L13 4.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" />
                      </svg>
                    ) : (
                      <svg className="sdone__copy-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <rect x="5.5" y="5.5" width="8" height="8" stroke="currentColor" strokeWidth="1.4" />
                        <path d="M10.5 5.5V2.5H2.5V10.5H5.5" stroke="currentColor" strokeWidth="1.4" />
                      </svg>
                    )}
                    <span>{t(copied ? 'survey.done.ref.copied' : 'survey.done.ref.copy')}</span>
                  </m.button>

                  {nativeShareAvailable ? (
                    <button
                      type="button"
                      className="sdone__share"
                      aria-label={t('teaser.ref.share')}
                      title={t('teaser.ref.share')}
                      onClick={() => void handleNativeShare()}
                    >
                      <svg className="sdone__copy-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M8 2.5V10M8 2.5L5 5.5M8 2.5L11 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                        <path d="M3 9.5V13.5H13V9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                      </svg>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <span className="sr-only" aria-live="polite">
              {copied ? t('survey.done.ref.copied') : ''}
            </span>
          </m.div>
        ) : (
          <m.div
            key="rescue"
            className="sdone__rescue"
            initial={cardInitial}
            animate={cardEnter}
            exit={cardExit}
            transition={reduced ? { duration: dur.exit } : { duration: 0.28, ease: ease.out }}
          >
            <div className="sdone__rescue-head">
              <h2 className="sdone__rescue-title">{t('survey.done.rescue.title')}</h2>
              <p className="sdone__rescue-body">{t('survey.done.rescue.body')}</p>
            </div>

            {claiming ? (
              <div className="sdone__claiming" role="status" aria-live="polite">
                <span className="sdone__pulse" aria-hidden="true" />
                <span>{t('survey.done.rescue.claiming')}</span>
              </div>
            ) : null}

            {rescueError ? (
              <div className="sdone__error" role="alert">
                <span>{rescueError}</span>
                {session.user && !claiming ? (
                  <button type="button" className="sdone__retry" onClick={() => void claimNow()}>
                    {t('error.retry')}
                  </button>
                ) : null}
              </div>
            ) : null}

            {!session.user ? (
              <div className="sdone__rescue-auth">
                {isInAppBrowser() ? (
                  <p className="sdone__inapp" role="note">
                    {t('gate.inapp.notice')}
                  </p>
                ) : null}

                <OAuthButtons
                  theme="dark"
                  redirectPath={redirectPath}
                  onBeforeAuth={() => savePendingSurveyRescue(responseId)}
                  onSuccess={() => void claimNow()}
                  onError={setRescueError}
                />

                <div className="sdone__divider" aria-hidden="true">
                  <span>{t('login.oauth.or')}</span>
                </div>

                <button
                  type="button"
                  className="sdone__email-toggle"
                  aria-expanded={showEmail}
                  aria-controls={`${formId}-email-panel`}
                  disabled={claiming || emailBusy}
                  onClick={() => {
                    setShowEmail((open) => !open);
                    setRescueError('');
                    setFieldErrors({});
                  }}
                >
                  <svg className="sdone__mail-icon" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                    <rect x="2" y="3.5" width="14" height="11" stroke="currentColor" strokeWidth="1.4" />
                    <path d="M2.5 4.2L9 9.5L15.5 4.2" stroke="currentColor" strokeWidth="1.4" />
                  </svg>
                  <span>{t(showEmail ? 'gate.login.email_hide' : 'gate.login.email_toggle')}</span>
                  <m.svg
                    className="sdone__chevron"
                    viewBox="0 0 16 16"
                    fill="none"
                    aria-hidden="true"
                    animate={{ rotate: showEmail ? 180 : 0 }}
                    transition={reduced ? { duration: 0 } : spring.tactile}
                  >
                    <path d="M4 6.2L8 10.2L12 6.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                  </m.svg>
                </button>

                <AnimatePresence initial={false}>
                  {showEmail ? (
                    <m.div
                      id={`${formId}-email-panel`}
                      className="sdone__email-wrap"
                      initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={reduced ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                      exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={reduced ? { duration: 0.12 } : { duration: 0.24, ease: ease.out }}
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
                          className="sdone__submit"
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
            ) : null}
          </m.div>
        )}
      </AnimatePresence>

      <footer className="sdone__footer">
        {onExit ? (
          <button
            type="button"
            className="sdone__home"
            onClick={() => {
              clearPendingSurveyRescue();
              onExit();
            }}
          >
            {t(!hasBoundReward ? 'survey.done.keep_anon' : 'survey.done.home')}
          </button>
        ) : (
          <Link href={ROUTES.home} className="sdone__home" onClick={() => clearPendingSurveyRescue()}>
            {t(!hasBoundReward ? 'survey.done.keep_anon' : 'survey.done.home')}
          </Link>
        )}
      </footer>
    </m.section>
  );
}
