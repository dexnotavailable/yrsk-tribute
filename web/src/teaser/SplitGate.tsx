/*
  Split Gate: the entry before the audience survey.
  One clear main path (sign in for the ticket discount) and one quiet secondary path
  (continue anonymously), in a single calm column on every screen size.
  Inside social in-app browsers, where Google refuses to sign in, Google is not offered;
  one line explains how to open the page in the phone's own browser, with a copy-link button.
*/
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, m, useReducedMotion } from 'motion/react';
import { api, isApiError } from '../api';
import { useT, type MessageKey, type Translate } from '../i18n';
import { Icon } from '../components/icons';
import { dur, spring } from '../motion/springs';
import { refreshSession } from '../state/session';
import { isInAppBrowser } from './inAppBrowser';
import { OAuthButtons } from './OAuthButtons';
import { copyTextToClipboard } from './referral';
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
  const [inApp] = useState(isInAppBrowser);
  const [linkCopied, setLinkCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

  const copyPageLink = async () => {
    const ok = await copyTextToClipboard(window.location.href);
    if (!ok) return;
    setLinkCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setLinkCopied(false), 2400);
  };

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
    <section className="split-gate on-dark" data-inapp={inApp || undefined} aria-labelledby={`${baseId}-heading`}>
      {onBack ? (
        <button type="button" className="split-gate__back u-pop" onClick={onBack}>
          <Icon name="chevron-left" />
          <span>{t('teaser.back')}</span>
        </button>
      ) : null}

      <div className="split-gate__main">
          <h1 id={`${baseId}-heading`} className="split-gate__title">
            {t('gate.login.title')}
          </h1>
          <p className="split-gate__body">{t('gate.login.body')}</p>

          <div className="split-gate__auth-stack">
            <div className="split-gate__oauth">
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
                className="split-gate__email-toggle u-pop"
                aria-expanded={emailOpen}
                aria-controls={emailPanelId}
                onClick={() => {
                  setEmailOpen((open) => !open);
                  setAuthError('');
                }}
              >
                <Icon name="mail" className="split-gate__mail-icon" />
                <span>{t(emailOpen ? 'gate.login.email_hide' : 'gate.login.email_toggle')}</span>
                <m.span
                  className="split-gate__chevron"
                  aria-hidden="true"
                  animate={{ rotate: emailOpen ? 180 : 0 }}
                  transition={reduced ? { duration: 0 } : spring.hover}
                >
                  <Icon name="chevron-down" />
                </m.span>
              </button>

              <AnimatePresence initial={false}>
                {emailOpen ? (
                  <m.div
                    id={emailPanelId}
                    className="split-gate__email-collapse"
                    initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                    transition={reduced ? { duration: dur.fade } : spring.settle}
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
                        className="split-gate__submit u-pop"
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

            {inApp ? (
              <div className="split-gate__inapp" role="note">
                <p>{t('gate.inapp.notice')}</p>
                <button type="button" className="split-gate__inapp-copy u-pop" onClick={() => void copyPageLink()}>
                  <Icon name={linkCopied ? 'check' : 'link'} />
                  <span>{t(linkCopied ? 'gate.inapp.copied' : 'gate.inapp.copy')}</span>
                </button>
                <span className="sr-only" aria-live="polite">
                  {linkCopied ? t('gate.inapp.copied') : ''}
                </span>
              </div>
            ) : null}
          </div>
      </div>

      <div className="split-gate__anon">
        <button type="button" className="split-gate__anon-cta u-pop" onClick={onAnonymous}>
          <span>{t('gate.anon.cta')}</span>
          <Icon name="arrow-right" />
        </button>
        <p className="split-gate__anon-note">{t('gate.anon.note')}</p>
      </div>
    </section>
  );
}
