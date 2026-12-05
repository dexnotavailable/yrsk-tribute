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
import type { Role } from './types';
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

/*
  The stand-in is large (it is a whole pretend backend) and real visitors never use it, so it
  is fetched only when it is the one chosen. The await holds every module that imports `api`
  until it is here, so `api` is still a plain synchronous object everywhere and nothing renders
  before it exists. With Supabase chosen nothing is awaited and the stand-in is never fetched.
*/
const standInModule = isStandIn ? await import('./standin') : null;

export const api: ApiClient = standInModule ? standInModule.standIn : createSupabaseClient(url, key);

/** Pretend to be another staff role (stand-in only; does nothing on the real backend). */
export function setStandInRole(role: Role): void {
  standInModule?.setStandInRole(role);
}
export type { ApiClient, SeatChange } from './client';
export { ApiError, isApiError } from './errors';
export { ticketQrSvg, qrPngDataUrl } from './qr';
export type * from './types';
