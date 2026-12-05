/*
  Live OAuth sign-in buttons (Google, Discord, Facebook).
  Reads enabled providers dynamically from api.getEnabledAuthProviders()
  (live /auth/v1/settings in Supabase mode; all enabled in stand-in mode).

  For Google on live registered origins (kodomare.com, www.kodomare.com,
  dev.kodomare.com, localhost:5173), renders Google Identity Services (GIS)
  paired with supabase.auth.signInWithIdToken + SHA-256 nonce so Google's
  account chooser shows "to continue to kodomare.com". Gracefully falls back
  to standard redirect OAuth if GIS is blocked, unavailable, or in stand-in.
*/
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, googleClientId, isApiError, isStandIn, type AuthProviders, type OAuthProvider } from '../api';
import { translate, useLang, useT, type MessageKey } from '../i18n';
import { refreshSession } from '../state/session';
import type { Lang } from '../state/prefs';
import { Icon } from '../components/icons';
import { DiscordMark, FacebookMark, GoogleMark } from '../components/icons/BrandMarks';
import { canUseGoogleGis, createNoncePair, loadGoogleGis } from './googleGis';
import './OAuthButtons.css';

let cachedResolvedProviders: AuthProviders | null = null;

/** Loads the provider list ahead of time, so the buttons render complete on first sight. */
export function prefetchAuthProviders(): void {
  if (cachedResolvedProviders) return;
  void api
    .getEnabledAuthProviders()
    .then((result) => {
      cachedResolvedProviders = result;
    })
    .catch(() => {});
}

export type OAuthButtonsProps = {
  /** 'dark' for #0A0A0A teaser/survey screens; 'light' for Paper booking/login slips. */
  theme?: 'dark' | 'light';
  /** Force a specific language (e.g. 'en' inside the English-only /staff console). */
  langOverride?: Lang;
  /** Relative path to return to after OAuth redirect. */
  redirectPath?: string;
  /** Called right before initiating OAuth (e.g. to persist rescue state). */
  onBeforeAuth?: () => void;
  /** Called when OAuth finishes immediately in-page (GIS popup or stand-in mode). */
  onSuccess?: () => void;
  /** Called with a localized error message if OAuth fails. */
  onError?: (message: string) => void;
  /** Providers to leave out (e.g. Google inside social in-app browsers, where it refuses to sign in).
      Leaving Google out also skips loading Google's sign-in script. */
  exclude?: readonly OAuthProvider[];
  /** An "use email" row drawn as the last button of the same stack (mail mark left, label centred,
      chevron right). The caller owns the email form it opens. */
  email?: {
    label: string;
    open: boolean;
    controls: string;
    disabled?: boolean;
    onToggle: () => void;
  };
};

const PROVIDERS: readonly { id: OAuthProvider; key: 'login.google' | 'login.discord' | 'login.facebook' }[] = [
  { id: 'google', key: 'login.google' },
  { id: 'discord', key: 'login.discord' },
  { id: 'facebook', key: 'login.facebook' },
];

// One optical size: Google's and Facebook's round marks fill about 17-18 px of their 20 px box;
// Discord is wide and short and reads larger at full width, so it is drawn a step smaller.
function ProviderIcon({ provider }: { provider: OAuthProvider }) {
  if (provider === 'google') return <GoogleMark className="oauth__icon" />;
  if (provider === 'discord') return <DiscordMark className="oauth__icon" size={18} />;
  return <FacebookMark className="oauth__icon" />;
}

function EmailRow({ email }: { email: NonNullable<OAuthButtonsProps['email']> }): ReactNode {
  return (
    <button
      type="button"
      className="oauth__btn oauth__btn--email u-pop"
      aria-expanded={email.open}
      aria-controls={email.controls}
      disabled={email.disabled}
      onClick={email.onToggle}
    >
      <span className="oauth__icon oauth__icon--mono" aria-hidden="true">
        <Icon name="mail" size={18} />
      </span>
      <span className="oauth__label">{email.label}</span>
      <span className="oauth__chevron" data-open={email.open || undefined} aria-hidden="true">
        <Icon name="chevron-down" />
      </span>
    </button>
  );
}

/** The button's face: brand mark on the left edge, label centred, a quiet spinner on the right while busy. */
function Face({ provider, label, busy }: { provider: OAuthProvider; label: string; busy: boolean }) {
  return (
    <>
      <ProviderIcon provider={provider} />
      <span className="oauth__label">{label}</span>
      <span className="oauth__busy" aria-hidden="true" data-on={busy || undefined} />
    </>
  );
}

export function OAuthButtons({
  theme = 'dark',
  langOverride,
  redirectPath,
  onBeforeAuth,
  onSuccess,
  onError,
  exclude,
  email,
}: OAuthButtonsProps) {
  const hookT = useT();
  const activeLang = useLang();
  const effectiveLang: Lang = langOverride ?? activeLang;
  const t = (key: MessageKey) => (langOverride ? translate(langOverride, key) : hookT(key));

  const [providers, setProviders] = useState<AuthProviders | null>(cachedResolvedProviders);
  const [busyProvider, setBusyProvider] = useState<OAuthProvider | null>(null);
  const [gisReady, setGisReady] = useState(false);
  const [gisFailed, setGisFailed] = useState(false);
  const [nonceEpoch, setNonceEpoch] = useState(0);

  const gisWrapRef = useRef<HTMLDivElement>(null);
  const gisSlotRef = useRef<HTMLDivElement>(null);
  const lastGisWidthRef = useRef<number>(0);
  const busyRef = useRef(false);
  const callbacksRef = useRef({ onBeforeAuth, onSuccess, onError, t });
  callbacksRef.current = { onBeforeAuth, onSuccess, onError, t };

  useEffect(() => {
    let alive = true;
    void api.getEnabledAuthProviders().then((result) => {
      cachedResolvedProviders = result;
      if (alive) setProviders(result);
    });
    return () => {
      alive = false;
    };
  }, []);

  const excludeKey = (exclude ?? []).join(',');
  const enabled = providers ? PROVIDERS.filter((p) => providers[p.id] && !excludeKey.split(',').includes(p.id)) : [];
  const googleShown = enabled.some((p) => p.id === 'google');
  const shouldUseGis = Boolean(googleShown && !gisFailed && canUseGoogleGis(googleClientId, isStandIn));

  useEffect(() => {
    if (!shouldUseGis) {
      setGisReady(false);
      return;
    }

    let alive = true;
    let resizeObserver: ResizeObserver | null = null;
    let resizeTimer: number | null = null;

    void (async () => {
      const gis = await loadGoogleGis(3000);
      if (!alive) return;
      if (!gis) {
        setGisFailed(true);
        setGisReady(false);
        return;
      }

      let rawNonce = '';
      let hashedNonce = '';
      try {
        const pair = await createNoncePair();
        rawNonce = pair.rawNonce;
        hashedNonce = pair.hashedNonce;
      } catch {
        if (alive) {
          setGisFailed(true);
          setGisReady(false);
        }
        return;
      }
      if (!alive) return;

      const slot = gisSlotRef.current;
      const wrap = gisWrapRef.current;
      if (!slot || !wrap) return;

      gis.initialize({
        client_id: googleClientId,
        nonce: hashedNonce,
        ux_mode: 'popup',
        callback: (response) => {
          const credential = response?.credential;
          if (!credential || busyRef.current) return;
          busyRef.current = true;
          setBusyProvider('google');
          callbacksRef.current.onError?.('');

          void (async () => {
            try {
              callbacksRef.current.onBeforeAuth?.();
              await api.signInWithGoogleIdToken(credential, rawNonce);
              await refreshSession();
              callbacksRef.current.onSuccess?.();
            } catch (err) {
              const translateFn = callbacksRef.current.t;
              const msg = isApiError(err, 'network')
                ? translateFn('error.network')
                : isApiError(err, 'too_many_attempts')
                  ? translateFn('error.too_many_attempts')
                  : translateFn('error.bad_response');
              callbacksRef.current.onError?.(msg);
              setNonceEpoch((n) => n + 1);
            } finally {
              busyRef.current = false;
              setBusyProvider(null);
            }
          })();
        },
      });

      const renderAtCurrentWidth = (force = false) => {
        if (!alive || !gisWrapRef.current || !gisSlotRef.current) return;
        const inner = Math.floor(gisWrapRef.current.clientWidth - 2);
        const width = Math.min(358, Math.max(200, inner > 0 ? inner : 320));
        if (!force && Math.abs(width - lastGisWidthRef.current) < 2) return;
        lastGisWidthRef.current = width;
        gisSlotRef.current.innerHTML = '';
        gis.renderButton(gisSlotRef.current, {
          type: 'standard',
          theme: theme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          logo_alignment: 'center',
          locale: effectiveLang === 'vi' ? 'vi' : 'en',
          width,
        });
      };

      lastGisWidthRef.current = 0;
      renderAtCurrentWidth(true);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          if (resizeTimer !== null) window.clearTimeout(resizeTimer);
          resizeTimer = window.setTimeout(() => renderAtCurrentWidth(false), 80);
        });
        resizeObserver.observe(wrap);
      }

      if (alive) setGisReady(true);
    })();

    return () => {
      alive = false;
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
    };
  }, [shouldUseGis, theme, effectiveLang, nonceEpoch]);

  const handleClick = async (provider: OAuthProvider) => {
    if (busyProvider || busyRef.current) return;
    busyRef.current = true;
    setBusyProvider(provider);
    onError?.('');
    try {
      onBeforeAuth?.();
      const user = await api.signInWithOAuth(provider, redirectPath);
      if (user) {
        await refreshSession();
        onSuccess?.();
      }
    } catch (err) {
      const msg = isApiError(err, 'network')
        ? t('error.network')
        : isApiError(err, 'too_many_attempts')
          ? t('error.too_many_attempts')
          : t('error.bad_response');
      onError?.(msg);
      busyRef.current = false;
      setBusyProvider(null);
    }
  };

  if (providers === null) {
    return (
      <div className="oauth" data-theme={theme} aria-busy="true">
        {/* One placeholder per button that can arrive, at the buttons' own size, so the rows
            below (the email row, the anonymous link) never move when the list comes in. */}
        {PROVIDERS.filter((p) => !excludeKey.split(',').includes(p.id)).map((p) => (
          <div key={p.id} className="oauth__skeleton" />
        ))}
        {email ? <EmailRow email={email} /> : null}
      </div>
    );
  }

  if (enabled.length === 0) {
    if (email) {
      return (
        <div className="oauth" data-theme={theme}>
          <EmailRow email={email} />
        </div>
      );
    }
    return (
      <p className="oauth__empty" data-theme={theme}>
        {t('login.oauth.unavailable')}
      </p>
    );
  }

  return (
    <div className="oauth" data-theme={theme}>
      {enabled.map(({ id, key }) => {
        if (id === 'google' && shouldUseGis) {
          return (
            <div
              key={id}
              ref={gisWrapRef}
              className="oauth__gis-wrap"
              data-ready={gisReady || undefined}
              data-busy={busyProvider !== null || undefined}
            >
              <div ref={gisSlotRef} className="oauth__gis-slot" />
              {!gisReady ? (
                <button
                  type="button"
                  className="oauth__btn oauth__btn--google u-pop"
                  disabled={busyProvider !== null}
                  aria-busy={busyProvider === 'google' || undefined}
                  onClick={() => void handleClick('google')}
                >
                  <Face provider="google" label={t(key)} busy={busyProvider === 'google'} />
                </button>
              ) : null}
            </div>
          );
        }

        return (
          <button
            key={id}
            type="button"
            className={`oauth__btn oauth__btn--${id} u-pop`}
            disabled={busyProvider !== null}
            aria-busy={busyProvider === id || undefined}
            onClick={() => void handleClick(id)}
          >
            <Face provider={id} label={t(key)} busy={busyProvider === id} />
          </button>
        );
      })}
      {email ? <EmailRow email={email} /> : null}
    </div>
  );
}
