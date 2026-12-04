/*
  The log-in panel: one panel for logging in and for making an account, with
  two text tabs under the heading, plus live OAuth providers below.

  `LoginSlip` stands on its own, so the /dang-nhap page uses the same slip
  outside the booking strip. The store does the logging in and the skipping.
*/
import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '../../components/Button';
import { useT } from '../../i18n';
import { OAuthButtons } from '../../teaser/OAuthButtons';
import { FailureNote } from '../FailureNote';
import { Field } from '../Field';
import { dismissFailure, logIn, signUp, useBooking } from '../store';
import './LoginStep.css';

export type StepProps = {
  /** True while this step is the one on screen. Timers and requests run only then. */
  active: boolean;
};

type Mode = 'login' | 'register';
const MODES: Mode[] = ['login', 'register'];
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD = 8;

type Props = {
  /** Called after a log-in or sign-up the server accepted. */
  onDone?: () => void;
  /** Heading level: 2 inside the booking page, 1 on the log-in page. */
  level?: 1 | 2;
};

export function LoginSlip({ onDone, level = 2 }: Props) {
  const t = useT();
  const booking = useBooking();
  const id = useId();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [oauthError, setOauthError] = useState('');
  const tabs = useRef<Record<Mode, HTMLButtonElement | null>>({ login: null, register: null });
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const busy = booking.busy === 'login' || booking.busy === 'register';
  const Heading = level === 1 ? 'h1' : 'h2';

  const choose = (next: Mode, focus = false) => {
    if (next !== mode) {
      setMode(next);
      setErrors({});
      setOauthError('');
      dismissFailure();
    }
    if (focus) tabs.current[next]?.focus();
  };

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = MODES.indexOf(mode);
    let next: Mode | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = MODES[(at + 1) % MODES.length] ?? null;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = MODES[(at + MODES.length - 1) % MODES.length] ?? null;
    if (event.key === 'Home') next = 'login';
    if (event.key === 'End') next = 'register';
    if (next) {
      event.preventDefault();
      choose(next, true);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const found: { email?: string; password?: string } = {};
    const tidyEmail = email.trim();
    if (!tidyEmail) found.email = t('field.required');
    else if (!EMAIL_SHAPE.test(tidyEmail)) found.email = t('field.email');
    if (!password) found.password = t('field.required');
    else if (mode === 'register' && password.length < MIN_PASSWORD) found.password = t('field.password');
    setErrors(found);
    if (found.email) return emailInput.current?.focus();
    if (found.password) return passwordInput.current?.focus();

    const ok = await (mode === 'login' ? logIn(tidyEmail, password) : signUp(tidyEmail, password));
    if (ok) onDone?.();
  };

  return (
    <div className="slip login">
      <Heading className="slip__heading" tabIndex={-1}>
        {t('login.heading')}
      </Heading>

      <div className="login__tabs" role="tablist" aria-label={t('login.heading')} onKeyDown={onTabKey}>
        {MODES.map((which) => (
          <button
            key={which}
            ref={(el) => {
              tabs.current[which] = el;
            }}
            type="button"
            role="tab"
            id={`${id}-tab-${which}`}
            aria-selected={mode === which}
            aria-controls={`${id}-panel`}
            tabIndex={mode === which ? 0 : -1}
            className={mode === which ? 'login__tab login__tab--on' : 'login__tab'}
            onClick={() => choose(which)}
          >
            {t(which === 'login' ? 'login.tab.login' : 'login.tab.register')}
          </button>
        ))}
      </div>

      <div className="login__panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${mode}`}>
        <form noValidate onSubmit={(event) => void submit(event)}>
          <div className="slip__fields">
            <Field
              ref={emailInput}
              label={t('login.email')}
              type="email"
              name="email"
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              error={errors.email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (errors.email) setErrors((old) => ({ ...old, email: undefined }));
              }}
            />
            <Field
              ref={passwordInput}
              label={t('login.password')}
              type="password"
              name="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              hint={mode === 'register' ? t('login.password.hint') : undefined}
              value={password}
              error={errors.password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (errors.password) setErrors((old) => ({ ...old, password: undefined }));
              }}
            />
          </div>

          <div className="slip__submit">
            <FailureNote during={['login', 'register']} />
            <Button tone="marker" size="lg" type="submit" busy={busy}>
              {t(mode === 'login' ? 'login.submit.login' : 'login.submit.register')}
            </Button>
          </div>
        </form>

        <div className="login__social">
          <OAuthButtons
            theme="light"
            redirectPath={typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : undefined}
            onSuccess={onDone}
            onError={setOauthError}
          />
          {oauthError ? (
            <p className="field__error" role="alert">
              {oauthError}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function LoginStep(_props: StepProps) {
  return (
    <div className="step-login">
      <LoginSlip />
    </div>
  );
}
