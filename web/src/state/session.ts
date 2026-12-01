/*
  Who is logged in, and how many tickets they own. The poster uses it to show
  "Xem vé"; the header uses it to swap "Đăng nhập" for "Vé của tôi".

  The answer comes from the server (or its in-browser stand-in) through
  src/api. The preview panel can override it, so every state of the page can
  be looked at without making an account.
*/
import { useSyncExternalStore } from 'react';
import { api, isApiError } from '../api';

export type Session = {
  /** null when nobody is logged in. */
  user: { displayName: string } | null;
  /** Valid tickets owned by the logged-in account. */
  ticketCount: number;
};

const LOGGED_OUT: Session = { user: null, ticketCount: 0 };
const PREVIEW_KEY = 'yrsk.preview.session.v1';

function readOverride(): Session | null {
  try {
    const raw = sessionStorage.getItem(PREVIEW_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

let real: Session = LOGGED_OUT;
let override: Session | null = readOverride();
let current: Session = override ?? real;
const listeners = new Set<() => void>();

function publish(): void {
  current = override ?? real;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSession(): Session {
  return current;
}

export function useSession(): Session {
  return useSyncExternalStore(subscribe, getSession, getSession);
}

let asking = 0;

/** Ask the server who is logged in and what they own. Called at load, and after logging in, out, or paying. */
export async function refreshSession(): Promise<void> {
  const request = (asking += 1);
  if (!api.isLoggedIn()) {
    real = LOGGED_OUT;
    publish();
    return;
  }
  try {
    const user = await api.me();
    const tickets = await api.myTickets();
    if (request !== asking) return;
    real = {
      user: { displayName: user.name ?? user.email },
      ticketCount: tickets.filter((ticket) => ticket.status === 'valid').length,
    };
  } catch (error) {
    if (request !== asking) return;
    // Any failure but a run-out login: keep what we knew. A broken network must not log anyone out on screen.
    if (!isApiError(error, 'login_needed')) return;
    real = LOGGED_OUT; // the back forgets its run-out session itself
  }
  publish();
}

export async function logOut(): Promise<void> {
  await api.logout();
  real = LOGGED_OUT;
  publish();
}

/** Preview tool only: pretend. Pass null to go back to the real answer. */
export function setPreviewSession(next: Session | null): void {
  override = next;
  try {
    if (next) sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    // ignore
  }
  publish();
}

if (typeof window !== 'undefined') {
  api.subscribeAuth(() => void refreshSession());
  void refreshSession();
}
