/*
  Split Gate: dark editorial two-column entry before the audience survey.
  Left column encourages signing in (Google, Discord, Facebook, or collapsible
  email/password) to bind a launch-day discount coupon to the visitor's account.
  Right column offers a quiet, friction-free anonymous path.
*/
import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { api, isApiError } from '../api';
import { useT, type MessageKey, type Translate } from '../i18n';
import { ease, spring } from '../motion/springs';
import { refreshSession } from '../state/session';
import { isInAppBrowser } from './inAppBrowser';
import { OAuthButtons } from './OAuthButtons';
import './SplitGate.css';

export type SplitGateProps = {
  onAuthenticated: () => void;
  onAnonymous: () => void;
  onBack?: () => void;
  redirectPath?: string;
};

type EmailMode = 'login' | 'register';
const EMAIL_MODES: readonly EmailMode[] = ['login', 'register'];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

function formatAuthError(error: unknown, t: Translate): string {
  if (!isApiError(error)) return t('error.bad_response');
  const map: Partial<Record<typeof error.code, MessageKey>> = {
    wrong_login: 'error.wrong_login',
    email_taken: 'error.email_taken',
    too_many_attempts: 'error.too_many_attempts',
    confirm_email: 'error.confirm_email',
    bad_request: 'error.bad_request',
    network: 'error.network',
  };
  return t(map[error.code] ?? 'error.bad_response');
}

export function SplitGate({ onAuthenticated, onAnonymous, onBack, redirectPath }: SplitGateProps) {
  const t = useT();
  const baseId = useId();
  const reduced = useReducedMotion() ?? false;

  const [authError, setAuthError] = useState('');
  const [emailOpen, setEmailOpen] = useState(false);
  const [mode, setMode] = useState<EmailMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [busy, setBusy] = useState(false);

  const tabsRef = useRef<Record<EmailMode, HTMLButtonElement | null>>({ login: null, register: null });
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  const emailPanelId = `${baseId}-email-panel`;
  const emailFieldId = `${baseId}-email`;
  const emailErrorId = `${baseId}-email-err`;
  const passwordFieldId = `${baseId}-password`;
  const passwordHintId = `${baseId}-password-hint`;
  const passwordErrorId = `${baseId}-password-err`;

  const switchMode = (next: EmailMode, focus = false) => {
    if (next !== mode) {
      setMode(next);
      setFieldErrors({});
      setAuthError('');
    }
    if (focus) tabsRef.current[next]?.focus();
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const idx = EMAIL_MODES.indexOf(mode);
    let next: EmailMode | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = EMAIL_MODES[(idx + 1) % EMAIL_MODES.length] ?? null;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = EMAIL_MODES[(idx + EMAIL_MODES.length - 1) % EMAIL_MODES.length] ?? null;
    } else if (event.key === 'Home') {
      next = 'login';
    } else if (event.key === 'End') {
      next = 'register';
    }
    if (next) {
      event.preventDefault();
      switchMode(next, true);
    }
  };

  const handleEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;

    const found: { email?: string; password?: string } = {};
    const tidyEmail = email.trim();
    if (!tidyEmail) found.email = t('field.required');
    else if (!EMAIL_SHAPE.test(tidyEmail)) found.email = t('field.email');

    if (!password) found.password = t('field.required');
    else if (mode === 'register' && password.length < MIN_PASSWORD) found.password = t('field.password');

    setFieldErrors(found);
    if (found.email) {
      emailInputRef.current?.focus();
      return;
    }
    if (found.password) {
      passwordInputRef.current?.focus();
      return;
    }

    setBusy(true);
    setAuthError('');
    try {
      if (mode === 'login') {
        await api.login({ email: tidyEmail, password });
      } else {
        await api.register({ email: tidyEmail, password });
      }
      await refreshSession();
      onAuthenticated();
    } catch (error) {
      setAuthError(formatAuthError(error, t));
      setBusy(false);
    }
  };

  return (
    <section className="split-gate on-dark" aria-labelledby={`${baseId}-heading`}>
      {onBack ? (
        <div className="split-gate__nav">
          <button type="button" className="split-gate__back" onClick={onBack}>
            <span aria-hidden="true">←</span>
            <span>{t('teaser.back')}</span>
          </button>
        </div>
      ) : null}

      <div className="split-gate__grid">
        {/* Left column: Recommended sign-in for launch-day coupon */}
        <div className="split-gate__col split-gate__col--login">
          <p className="split-gate__kicker">{t('gate.kicker')}</p>
          <h1 id={`${baseId}-heading`} className="split-gate__title">
            {t('gate.login.title')}
          </h1>
          <p className="split-gate__body">{t('gate.login.body')}</p>

          <div className="split-gate__auth-stack">
            <div className="split-gate__oauth">
              {isInAppBrowser() ? (
                <p className="split-gate__inapp" role="note">
                  {t('gate.inapp.notice')}
                </p>
              ) : null}
              <OAuthButtons
                theme="dark"
                redirectPath={redirectPath}
                onSuccess={onAuthenticated}
                onError={setAuthError}
              />
            </div>

            {authError ? (
              <p className="split-gate__alert" role="alert">
                {authError}
              </p>
            ) : null}

            <div className="split-gate__email-wrap">
              <button
                type="button"
                className="split-gate__email-toggle"
                aria-expanded={emailOpen}
                aria-controls={emailPanelId}
                onClick={() => {
                  setEmailOpen((open) => !open);
                  setAuthError('');
                }}
              >
                <svg className="split-gate__mail-icon" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                  <rect x="2" y="3.5" width="14" height="11" stroke="currentColor" strokeWidth="1.4" />
                  <path d="M2.5 4.2L9 9.5L15.5 4.2" stroke="currentColor" strokeWidth="1.4" />
                </svg>
                <span>{t(emailOpen ? 'gate.login.email_hide' : 'gate.login.email_toggle')}</span>
                <m.svg
                  className="split-gate__chevron"
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                  animate={{ rotate: emailOpen ? 180 : 0 }}
                  transition={reduced ? { duration: 0 } : spring.tactile}
                >
                  <path d="M4 6.2L8 10.2L12 6.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
                </m.svg>
              </button>

              <AnimatePresence initial={false}>
                {emailOpen ? (
                  <m.div
                    id={emailPanelId}
                    className="split-gate__email-collapse"
                    initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    transition={reduced ? { duration: 0.12 } : { duration: 0.24, ease: ease.out }}
                  >
                    <div className="split-gate__email-inner">
                    <div
                      className="split-gate__tabs"
                      role="tablist"
                      aria-label={t('gate.login.email_toggle')}
                      onKeyDown={onTabKeyDown}
                    >
                      {EMAIL_MODES.map((which) => (
                        <button
                          key={which}
                          ref={(el) => {
                            tabsRef.current[which] = el;
                          }}
                          type="button"
                          role="tab"
                          id={`${baseId}-tab-${which}`}
                          aria-selected={mode === which}
                          aria-controls={`${baseId}-tabpanel`}
                          tabIndex={mode === which ? 0 : -1}
                          className={mode === which ? 'split-gate__tab split-gate__tab--on' : 'split-gate__tab'}
                          onClick={() => switchMode(which)}
                        >
                          {t(which === 'login' ? 'login.tab.login' : 'login.tab.register')}
                        </button>
                      ))}
                    </div>

                    <form
                      id={`${baseId}-tabpanel`}
                      role="tabpanel"
                      aria-labelledby={`${baseId}-tab-${mode}`}
                      className="split-gate__form"
                      noValidate
                      onSubmit={(event) => void handleEmailSubmit(event)}
                    >
                      <div className={fieldErrors.email ? 'split-gate__field split-gate__field--error' : 'split-gate__field'}>
                        <label className="split-gate__label" htmlFor={emailFieldId}>
                          {t('login.email')}
                        </label>
                        <input
                          ref={emailInputRef}
                          id={emailFieldId}
                          className="split-gate__input"
                          type="email"
                          name="email"
                          autoComplete="email"
                          inputMode="email"
                          autoCapitalize="none"
                          spellCheck={false}
                          value={email}
                          aria-invalid={fieldErrors.email ? true : undefined}
                          aria-describedby={fieldErrors.email ? emailErrorId : undefined}
                          onChange={(event) => {
                            setEmail(event.target.value);
                            if (fieldErrors.email) {
                              setFieldErrors((old) => ({ ...old, email: undefined }));
                            }
                          }}
                        />
                        {fieldErrors.email ? (
                          <p className="split-gate__field-error" id={emailErrorId}>
                            {fieldErrors.email}
                          </p>
                        ) : null}
                      </div>

                      <div className={fieldErrors.password ? 'split-gate__field split-gate__field--error' : 'split-gate__field'}>
                        <label className="split-gate__label" htmlFor={passwordFieldId}>
                          {t('login.password')}
                        </label>
                        <input
                          ref={passwordInputRef}
                          id={passwordFieldId}
                          className="split-gate__input"
                          type="password"
                          name="password"
                          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          value={password}
                          aria-invalid={fieldErrors.password ? true : undefined}
                          aria-describedby={
                            fieldErrors.password
                              ? passwordErrorId
                              : mode === 'register'
                                ? passwordHintId
                                : undefined
                          }
                          onChange={(event) => {
                            setPassword(event.target.value);
                            if (fieldErrors.password) {
                              setFieldErrors((old) => ({ ...old, password: undefined }));
                            }
                          }}
                        />
                        {fieldErrors.password ? (
                          <p className="split-gate__field-error" id={passwordErrorId}>
                            {fieldErrors.password}
                          </p>
                        ) : mode === 'register' ? (
                          <p className="split-gate__field-hint" id={passwordHintId}>
                            {t('login.password.hint')}
                          </p>
                        ) : null}
                      </div>

                      <button
                        type="submit"
                        className="split-gate__submit"
                        disabled={busy}
                        aria-busy={busy || undefined}
                      >
                        {t(mode === 'login' ? 'login.submit.login' : 'login.submit.register')}
                      </button>
                    </form>
                  </div>
                </m.div>
              ) : null}
            </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Right column: Quiet anonymous option */}
        <div className="split-gate__col split-gate__col--anon">
          <h2 className="split-gate__anon-title">{t('gate.anon.title')}</h2>
          <p className="split-gate__body">{t('gate.anon.body')}</p>

          <button type="button" className="split-gate__anon-cta" onClick={onAnonymous}>
            {t('gate.anon.cta')}
          </button>

          <p className="split-gate__anon-note">{t('gate.anon.note')}</p>
        </div>
      </div>
    </section>
  );
}
