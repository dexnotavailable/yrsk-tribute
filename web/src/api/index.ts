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
  is fetched only when it is the one chosen.

  With Supabase chosen, `api` exists at once and nothing waits. With the stand-in chosen, `api`
  is empty until its file arrives: `apiReady` says when. The first render (main.tsx), the
  session (state/session.ts) and the early fetch of the full site (App.tsx) wait on `apiReady`.
  Using `api` inside a function, effect or handler is always fine. Using it as a file loads is
  fine only in files fetched after the first render (the lazy pages); anything fetched earlier
  must wait on `apiReady` first, or it finds `api` empty on the stand-in.

  Do not turn this into a top-level `await`. Every Safari before 27 mishandles a paused module
  that several files import (WebKit bug 242740), and nearly every file imports this one.
*/
let standInModule: typeof import('./standin') | null = null;

export let api: ApiClient = isStandIn ? (null as unknown as ApiClient) : createSupabaseClient(url, key);

/** Resolves once `api` can be used. Already resolved unless the stand-in is answering. */
export const apiReady: Promise<void> = isStandIn
  ? import('./standin').then((module) => {
      standInModule = module;
      api = module.standIn;
    })
  : Promise.resolve();

/** Pretend to be another staff role (stand-in only; does nothing on the real backend). */
export function setStandInRole(role: Role): void {
  standInModule?.setStandInRole(role);
}
export type { ApiClient, SeatChange } from './client';
export { ApiError, isApiError } from './errors';
export { ticketQrSvg, qrPngDataUrl } from './qr';
export type * from './types';
