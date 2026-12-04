/*
  Opaque link attribution redirector (`/p/:code`).
  Records the short code locally, fires a `visit` attribution event, and hands
  off smoothly to the target path (defaulting to `/`) within 350 ms so the
  redirect feels instant even on slow connections.
*/
import { useEffect, useRef } from 'react';
import { useLocation, useParams, useRoute } from 'wouter';
import { ROUTES } from '../data/event';
import { useT } from '../i18n';
import { setActiveLinkCode, trackLinkEvent } from '../state/attribution';

const REDIRECT_TIMEOUT_MS = 350;

function safeTargetPath(candidate: string | null | undefined): string {
  if (!candidate) return ROUTES.home;
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return ROUTES.home;
  return trimmed;
}

export function LinkRedirectPage() {
  const t = useT();
  const params = useParams<{ code?: string }>();
  const [, routeParams] = useRoute('/p/:code');
  const [, navigate] = useLocation();
  const inFlightRef = useRef<{
    code: string;
    promise: Promise<{ recorded: boolean; targetPath?: string | null }>;
  } | null>(null);

  const code = (params.code ?? routeParams?.code ?? '').trim();

  useEffect(() => {
    document.getElementById('boot')?.remove();
  }, []);

  useEffect(() => {
    if (!code) {
      try {
        window.history.replaceState(null, '', ROUTES.home);
      } catch {
        // ignore history restriction
      }
      navigate(ROUTES.home, { replace: true });
      return;
    }

    setActiveLinkCode(code);

    // Reuse the in-flight visit request across React StrictMode remounts.
    if (inFlightRef.current?.code !== code) {
      inFlightRef.current = {
        code,
        promise: trackLinkEvent('visit', code),
      };
    }

    let alive = true;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const timeout = new Promise<{ recorded: false; targetPath: null }>((resolve) => {
      timerId = setTimeout(() => resolve({ recorded: false, targetPath: null }), REDIRECT_TIMEOUT_MS);
    });

    void Promise.race([inFlightRef.current.promise, timeout]).then((result) => {
      if (timerId !== undefined) clearTimeout(timerId);
      if (!alive) return;
      const dest = safeTargetPath(result.targetPath);
      try {
        window.history.replaceState(null, '', dest);
      } catch {
        // ignore history restriction
      }
      navigate(dest, { replace: true });
    });

    return () => {
      alive = false;
      if (timerId !== undefined) clearTimeout(timerId);
    };
  }, [code, navigate]);

  return (
    <main
      className="on-dark"
      aria-busy="true"
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: 'var(--teaser-edge)',
        backgroundImage: 'var(--teaser-bg)',
        color: 'color-mix(in srgb, var(--cloud) 72%, transparent)',
        fontFamily: 'var(--font-plain)',
        fontSize: 'var(--text-sm)',
        fontWeight: 500,
        padding: 'var(--s5)',
      }}
    >
      <p>{t('boot.loading')}</p>
    </main>
  );
}
