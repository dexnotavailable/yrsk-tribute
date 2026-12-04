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
import { useEffect, useRef, useState } from 'react';
import { api, googleClientId, isApiError, isStandIn, type AuthProviders, type OAuthProvider } from '../api';
import { translate, useLang, useT, type MessageKey } from '../i18n';
import { refreshSession } from '../state/session';
import type { Lang } from '../state/prefs';
import { canUseGoogleGis, createNoncePair, loadGoogleGis } from './googleGis';
import './OAuthButtons.css';

let cachedResolvedProviders: AuthProviders | null = null;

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
};

const PROVIDERS: readonly { id: OAuthProvider; key: 'login.google' | 'login.discord' | 'login.facebook' }[] = [
  { id: 'google', key: 'login.google' },
  { id: 'discord', key: 'login.discord' },
  { id: 'facebook', key: 'login.facebook' },
];

function ProviderIcon({ provider }: { provider: OAuthProvider }) {
  if (provider === 'google') {
    return (
      <svg className="oauth__icon" viewBox="0 0 20 20" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M10 8.2v3.8h5.3c-.23 1.25-.94 2.31-2 3.02l3.23 2.5C18.42 15.77 19.5 13.18 19.5 10c0-.66-.06-1.3-.17-1.92H10z"
        />
        <path
          fill="#4285F4"
          d="M10 19.5c2.7 0 4.96-.9 6.62-2.43l-3.23-2.5c-.9.6-2.05.96-3.39.96-2.6 0-4.81-1.76-5.6-4.12H1.07v2.58C2.72 17.27 6.1 19.5 10 19.5z"
        />
        <path
          fill="#FBBC05"
          d="M4.4 11.41A5.78 5.78 0 0 1 4.1 10c0-.49.1-.96.3-1.41V6.01H1.07A9.48 9.48 0 0 0 .5 10c0 1.53.37 2.98 1.02 4.26l2.88-2.85z"
        />
        <path
          fill="#34A853"
          d="M10 4.47c1.47 0 2.79.51 3.83 1.5l2.87-2.87C14.95 1.49 12.7.5 10 .5 6.1.5 2.72 2.73 1.07 6.01L4.4 8.59C5.19 6.23 7.4 4.47 10 4.47z"
        />
      </svg>
    );
  }
  if (provider === 'discord') {
    return (
      <svg className="oauth__icon" viewBox="0 0 20 20" aria-hidden="true">
        <path
          fill="currentColor"
          d="M16.57 4.3A14.2 14.2 0 0 0 13.06 3.2c-.15.27-.33.63-.45.92a13.1 13.1 0 0 0-5.22 0c-.12-.29-.3-.65-.45-.92A14.2 14.2 0 0 0 3.43 4.3C1.2 7.64.6 10.9.9 14.12a14.4 14.4 0 0 0 4.32 2.18c.35-.48.66-.99.92-1.53-.5-.19-.99-.43-1.44-.7.12-.09.24-.18.35-.28 2.79 1.29 5.82 1.29 8.58 0 .11.1.23.19.35.28-.45.27-.94.51-1.45.7.27.54.58 1.05.92 1.53a14.3 14.3 0 0 0 4.33-2.18c.36-3.73-.61-6.96-2.21-9.82zM7.02 12.14c-.85 0-1.55-.78-1.55-1.74s.68-1.74 1.55-1.74c.87 0 1.56.79 1.55 1.74 0 .96-.68 1.74-1.55 1.74zm5.96 0c-.85 0-1.55-.78-1.55-1.74s.68-1.74 1.55-1.74c.87 0 1.56.79 1.55 1.74 0 .96-.68 1.74-1.55 1.74z"
        />
      </svg>
    );
  }
  return (
    <svg className="oauth__icon" viewBox="0 0 20 20" aria-hidden="true">
      <path
        fill="#1877F2"
        d="M19.5 10a9.5 9.5 0 1 0-10.98 9.39v-6.64H6.1V10h2.42V7.9c0-2.39 1.42-3.71 3.6-3.71 1.04 0 2.13.19 2.13.19v2.35h-1.2c-1.18 0-1.55.73-1.55 1.49V10h2.64l-.42 2.75H11.5v6.64A9.5 9.5 0 0 0 19.5 10z"
      />
    </svg>
  );
}

export function OAuthButtons({ theme = 'dark', langOverride, redirectPath, onBeforeAuth, onSuccess, onError }: OAuthButtonsProps) {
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

  const enabled = providers ? PROVIDERS.filter((p) => providers[p.id]) : [];
  const shouldUseGis = Boolean(providers?.google && !gisFailed && canUseGoogleGis(googleClientId, isStandIn));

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
        <div className="oauth__skeleton" />
        <div className="oauth__skeleton" />
      </div>
    );
  }

  if (enabled.length === 0) {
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
                  className="oauth__btn oauth__btn--google"
                  disabled={busyProvider !== null}
                  aria-busy={busyProvider === 'google' || undefined}
                  onClick={() => void handleClick('google')}
                >
                  <ProviderIcon provider="google" />
                  <span className="oauth__label">{t(key)}</span>
                </button>
              ) : null}
            </div>
          );
        }

        return (
          <button
            key={id}
            type="button"
            className={`oauth__btn oauth__btn--${id}`}
            disabled={busyProvider !== null}
            aria-busy={busyProvider === id || undefined}
            onClick={() => void handleClick(id)}
          >
            <ProviderIcon provider={id} />
            <span className="oauth__label">{t(key)}</span>
          </button>
        );
      })}
    </div>
  );
}
