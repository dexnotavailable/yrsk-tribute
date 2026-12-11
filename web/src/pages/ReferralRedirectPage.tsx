/*
  Personal referral link landing (`/r/:code`).
  Validates the referral code (stripping stray pasted punctuation before
  matching `/^[a-z0-9]{4,16}$/i`), stores it in `localStorage['yrsk_referrer_code']`,
  keeps `/r/<code>` visible in the browser URL so handing off from Messenger /
  Zalo in-app browsers into Safari or Chrome keeps the invite intact, and
  renders the Gallery Poster Teaser directly without touching `/p/:code`.
*/
import { useEffect, useLayoutEffect, useRef } from 'react';
import { useParams, useRoute } from 'wouter';
import { ROUTES } from '../data/event';
import { trackReferralEvent } from '../state/attribution';
import { TeaserPage } from '../teaser/TeaserPage';
import { normalizeReferralCode, saveReferrerCode } from '../teaser/referral';

export function ReferralRedirectPage() {
  const params = useParams<{ code?: string }>();
  const [, routeParams] = useRoute('/r/:code');
  const rawCode = (params.code ?? routeParams?.code ?? '').trim();
  const cleanCode = normalizeReferralCode(rawCode);
  const visitedCodeRef = useRef<string | null>(null);

  // Save synchronously during initial render pass too so immediate CTA clicks see it.
  if (cleanCode) {
    saveReferrerCode(cleanCode);
  }

  // Keep `/r/<code>` in the address bar before TeaserPage's useEffect snapshots
  // the pathname for Back-button flowHistory, tidying only uppercase or pasted edge punctuation.
  useLayoutEffect(() => {
    if (cleanCode) {
      const canonical = `/r/${cleanCode}`;
      if (window.location.pathname !== canonical) {
        try {
          window.history.replaceState(window.history.state, '', `${canonical}${window.location.search}`);
        } catch {
          // ignore history restriction
        }
      }
      return;
    }
    try {
      window.history.replaceState(window.history.state, '', ROUTES.home);
    } catch {
      // ignore history restriction
    }
  }, [cleanCode]);

  useEffect(() => {
    if (cleanCode) {
      saveReferrerCode(cleanCode);
      // Fire non-blocking referral visit once per code across StrictMode remounts.
      if (visitedCodeRef.current !== cleanCode) {
        visitedCodeRef.current = cleanCode;
        void trackReferralEvent('visit', cleanCode);
      }
    }
  }, [cleanCode]);

  return <TeaserPage />;
}
