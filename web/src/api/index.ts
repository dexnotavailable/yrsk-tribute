/*
  The one door the screens use to talk to the backend.

  It picks the back once, when the site loads, from web/site.config.json:
  `"backend": "supabase"` talks to the Supabase project at `supabaseUrl` with
  `supabasePublishableKey` (public, safe in the site); `"standin"` uses the
  in-browser stand-in, which touches nothing hosted.

  To look at either without editing the file, add `?backend=supabase` or
  `?backend=standin` to the address; the choice is remembered for this tab.
*/
import config from '../../site.config.json';
import type { ApiClient } from './client';
import { standIn, setStandInRole } from './standin';
import { createSupabaseClient } from './supabase';

type Backend = 'standin' | 'supabase';
const CHOICE_KEY = 'yrsk.backend';

const isBackend = (value: unknown): value is Backend => value === 'standin' || value === 'supabase';

function envBackend(): Backend | null {
  const raw = (import.meta.env.VITE_BACKEND as string | undefined)?.trim().toLowerCase();
  return isBackend(raw) ? raw : null;
}

function chooseBackend(): Backend {
  try {
    const asked = new URLSearchParams(window.location.search).get('backend');
    if (isBackend(asked)) {
      sessionStorage.setItem(CHOICE_KEY, asked);
      return asked;
    }
    const remembered = sessionStorage.getItem(CHOICE_KEY);
    if (isBackend(remembered)) return remembered;
  } catch {
    // no window or storage refused: env / config decides
  }
  const fromEnv = envBackend();
  if (fromEnv) return fromEnv;
  return isBackend(config.backend) ? config.backend : 'standin';
}

const url = typeof config.supabaseUrl === 'string' ? config.supabaseUrl.trim() : '';
const key = typeof config.supabasePublishableKey === 'string' ? config.supabasePublishableKey.trim() : '';

/** Public Google OAuth Web Client ID for Google Identity Services (`signInWithIdToken`). */
export const googleClientId: string =
  ((import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) ?? '').trim() ||
  (typeof config.googleClientId === 'string' ? config.googleClientId.trim() : '');

/** Supabase is used only when chosen and configured; otherwise the stand-in answers. */
const backend: Backend = chooseBackend() === 'supabase' && url !== '' && key !== '' ? 'supabase' : 'standin';

/** True when the pretend in-browser backend is answering, not the real one. */
export const isStandIn: boolean = backend === 'standin';

export const api: ApiClient = isStandIn ? standIn : createSupabaseClient(url, key);

export { setStandInRole };
export type { ApiClient, SeatChange } from './client';
export { ApiError, isApiError } from './errors';
export { ticketQrSvg, qrPngDataUrl } from './qr';
export type * from './types';
