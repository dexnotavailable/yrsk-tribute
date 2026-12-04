/*
  SurveyDone — calm editorial confirmation after completing the Wave 2 survey.
  Shows either the issued launch-day coupon card (with 1-click copy) or a
  1-click account rescue panel (OAuth + collapsible email/password) that
  auto-claims the coupon upon OAuth return.
*/
import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type JSX, type KeyboardEvent } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { Link } from 'wouter';
import { api, isApiError, type Coupon } from '../api';
import { formatVnd } from '../booking/format';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { dur, ease, spring } from '../motion/springs';
import { clearPendingSurveyRescue, getVisitorId, savePendingSurveyRescue } from '../state/attribution';
import { refreshSession, useSession } from '../state/session';
import { isInAppBrowser } from '../teaser/inAppBrowser';
import { OAuthButtons } from '../teaser/OAuthButtons';
import './SurveyDone.css';

export type SurveyDoneProps = {
  responseId: string;
  initialCoupon: Coupon | null;
  onExit?: () => void;
};

type AuthMode = 'login' | 'register';

const AUTH_MODES: readonly AuthMode[] = ['login', 'register'];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function selectElementText(el: HTMLElement | null): void {
  if (!el) return;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function SurveyDone({ responseId, initialCoupon, onExit }: SurveyDoneProps): JSX.Element {
  const t = useT();
  const session = useSession();
  const reduced = useReducedMotion() ?? false;
  const formId = useId();

  const [claimedCoupon, setClaimedCoupon] = useState<Coupon | null>(initialCoupon);
  const activeCoupon = claimedCoupon ?? initialCoupon;

  const [claiming, setClaiming] = useState(false);
  const [rescueError, setRescueError] = useState('');

  // Clipboard state for coupon card
  const [copied, setCopied] = useState(false);
  const codeRef = useRef<HTMLElement>(null);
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

  const claimNow = useCallback(async () => {
    if (claimInFlightRef.current || activeCoupon !== null || !responseId) return;
    claimInFlightRef.current = true;
    setClaiming(true);
    setRescueError('');
    try {
      const res = await api.claimSurveyCoupon(responseId, getVisitorId());
      clearPendingSurveyRescue();
      setClaimedCoupon(res.coupon);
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
  }, [activeCoupon, responseId, t]);

  // Auto-claim when returning from OAuth redirect (or signing in from another tab)
  useEffect(() => {
    if (!session.ready || !session.user || activeCoupon !== null) return;
    if (autoAttemptedUserRef.current === session.user.id) return;
    autoAttemptedUserRef.current = session.user.id;
    void claimNow();
  }, [session.ready, session.user, activeCoupon, claimNow]);

  const handleCopy = async () => {
    if (!activeCoupon) return;
    const ok = await writeClipboard(activeCoupon.code);
    if (!ok) {
      setCopied(false);
      selectElementText(codeRef.current);
      return;
    }
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1800);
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

  return (
    <m.section
      className="sdone on-dark"
      aria-labelledby={`${formId}-title`}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduced ? { duration: dur.fade } : spring.land}
    >
      <header className="sdone__header">
        <span className="sdone__badge">
          <svg className="sdone__badge-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M3 8.5L6.4 11.8L13 4.5"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="square"
            />
          </svg>
          <span>{t('survey.done.badge')}</span>
        </span>
        <h1 id={`${formId}-title`} className="sdone__title">
          {t('survey.done.title')}
        </h1>
      </header>

      <AnimatePresence mode="wait">
        {activeCoupon !== null ? (
          <m.div
            key="coupon"
            className="sdone__coupon"
            initial={cardInitial}
            animate={cardEnter}
            exit={cardExit}
            transition={reduced ? { duration: dur.fade } : spring.land}
          >
            <div className="sdone__coupon-top">
              <span className="sdone__coupon-label">{t('survey.done.coupon.label')}</span>

              <div className="sdone__coupon-row">
                <code ref={codeRef} className="sdone__code">
                  {activeCoupon.code}
                </code>
                <button
                  type="button"
                  className="sdone__copy"
                  data-copied={copied || undefined}
                  onClick={() => void handleCopy()}
                >
                  {copied ? (
                    <svg className="sdone__copy-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M3 8.5L6.4 11.8L13 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" />
                    </svg>
                  ) : (
                    <svg className="sdone__copy-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <rect x="5.5" y="5.5" width="8" height="8" stroke="currentColor" strokeWidth="1.4" />
                      <path d="M10.5 5.5V2.5H2.5V10.5H5.5" stroke="currentColor" strokeWidth="1.4" />
                    </svg>
                  )}
                  <span>{t(copied ? 'survey.done.copied' : 'survey.done.copy')}</span>
                </button>
              </div>

              <p className="sdone__discount">
                {typeof activeCoupon.discountPct === 'number' && activeCoupon.discountPct > 0
                  ? t('survey.done.coupon.discount_pct', { pct: activeCoupon.discountPct })
                  : typeof activeCoupon.discountVnd === 'number' && activeCoupon.discountVnd > 0
                    ? t('survey.done.coupon.discount', { amount: formatVnd(activeCoupon.discountVnd) })
                    : t('survey.done.coupon.discount_tbd')}
              </p>
            </div>

            <div className="sdone__coupon-foot">
              <p className="sdone__note">{t('survey.done.coupon.note')}</p>
              {activeCoupon.shareable !== false ? (
                <p className="sdone__note">{t('survey.done.coupon.share_note')}</p>
              ) : null}
              {session.user ? (
                <p className="sdone__account">{t('teaser.signed_in_as', { email: session.user.email })}</p>
              ) : null}
            </div>

            <span className="sr-only" aria-live="polite">
              {copied ? `${activeCoupon.code}: ${t('survey.done.copied')}` : ''}
            </span>
          </m.div>
        ) : (
          <m.div
            key="rescue"
            className="sdone__rescue"
            initial={cardInitial}
            animate={cardEnter}
            exit={cardExit}
            transition={reduced ? { duration: dur.exit } : spring.calm}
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
              <>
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
                  {t(showEmail ? 'gate.login.email_hide' : 'gate.login.email_toggle')}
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
              </>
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
            {t(activeCoupon === null ? 'survey.done.keep_anon' : 'survey.done.home')}
          </button>
        ) : (
          <Link href={ROUTES.home} className="sdone__home" onClick={() => clearPendingSurveyRescue()}>
            {t(activeCoupon === null ? 'survey.done.keep_anon' : 'survey.done.home')}
          </Link>
        )}
      </footer>
    </m.section>
  );
}
