/*
  Opaque link attribution redirector (`/p/:code`).
  Records the short code locally, fires a `visit` attribution event, and hands
  off smoothly to the target path (defaulting to `/`) within 350 ms so the
  redirect feels instant even on slow connections.

  Hand-off: it draws the same loading line as the boot screen, in the same spot.
  If the boot screen's line was already showing, this one takes over at once and the
  boot screen fades over it; otherwise it waits its usual pause, so the usual sub-350 ms
  redirect shows nothing but the calm ground.
*/
import { useEffect, useRef, useState } from 'react';
import { useLocation, useParams, useRoute } from 'wouter';
import { ROUTES } from '../data/event';
import { LoadingLine } from '../components/LoadingLine';
import { useT } from '../i18n';
import { dismissBoot } from '../motion/boot';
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
  const [bootLineShowing] = useState(() => {
    if (typeof document === 'undefined') return false;
    const line = document.querySelector('#boot .boot-line');
    return line ? Number(getComputedStyle(line).opacity) > 0.5 : false;
  });

  useEffect(() => {
    dismissBoot();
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
        // Same rows as the boot screen in index.html, so the line does not jump.
        gridTemplateRows: '1fr auto 0.34fr',
        justifyItems: 'center',
        background: 'var(--teaser-bg)',
      }}
    >
      <div style={{ gridRow: 2 }}>
        <LoadingLine text={t('boot.loading')} instant={bootLineShowing} />
      </div>
    </main>
  );
}
