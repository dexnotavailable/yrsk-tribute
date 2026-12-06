/*
  Personal referral link landing (`/r/:code`).
  Validates the referral code (`/^[a-z0-9]{4,16}$/i`), stores it in
  `localStorage['yrsk_referrer_code']`, cleanly strips `/r/:code` to `/` via
  `history.replaceState`, and renders the Gallery Poster Teaser directly without
  touching marketing `/p/:code` attribution.
*/
import { useEffect, useRef } from 'react';
import { useParams, useRoute } from 'wouter';
import { ROUTES } from '../data/event';
import { trackReferralEvent } from '../state/attribution';
import { TeaserPage } from '../teaser/TeaserPage';
import { saveReferrerCode } from '../teaser/referral';

export function ReferralRedirectPage() {
  const params = useParams<{ code?: string }>();
  const [, routeParams] = useRoute('/r/:code');
  const rawCode = (params.code ?? routeParams?.code ?? '').trim();
  const visitedCodeRef = useRef<string | null>(null);

  // Save synchronously during initial render pass too so immediate CTA clicks see it.
  if (rawCode) {
    saveReferrerCode(rawCode);
  }

  useEffect(() => {
    if (rawCode) {
      saveReferrerCode(rawCode);
      // Fire non-blocking referral visit once per code across StrictMode remounts
      if (visitedCodeRef.current !== rawCode.toLowerCase()) {
        visitedCodeRef.current = rawCode.toLowerCase();
        void trackReferralEvent('visit', rawCode);
      }
    }
    try {
      window.history.replaceState(null, '', ROUTES.home);
    } catch {
      // ignore history restriction
    }
  }, [rawCode]);

  return <TeaserPage />;
}
