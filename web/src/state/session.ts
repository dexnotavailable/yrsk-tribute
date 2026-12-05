/*
  Who is logged in, their role, and how many tickets they own.
  Used by the poster ("Xem vé"), header ("Đăng nhập" / "Vé của tôi"),
  the Teaser Split Gate, Survey Done coupon claim, and /staff role gating.
*/
import { useSyncExternalStore } from 'react';
import { api, apiReady, isApiError, type Role } from '../api';
import { recordSignupIfAttributed } from './attribution';

export type SessionUser = {
  id: string;
  email: string;
  role: Role;
  displayName: string;
};

export type Session = {
  /** null when nobody is logged in. */
  user: SessionUser | null;
  /** Valid tickets owned by the logged-in account. */
  ticketCount: number;
  /** True after the initial auth check settles. */
  ready: boolean;
};

const LOGGED_OUT: Session = { user: null, ticketCount: 0, ready: true };
const INITIAL: Session = { user: null, ticketCount: 0, ready: false };
const PREVIEW_KEY = 'yrsk.preview.session.v1';

function readOverride(): Session | null {
  try {
    const raw = sessionStorage.getItem(PREVIEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session>;
    if (!parsed.user) return { user: null, ticketCount: 0, ready: true };
    return {
      user: {
        id: parsed.user.id ?? 'preview-user',
        email: parsed.user.email ?? 'preview@kodomare.com',
        role: parsed.user.role ?? 'buyer',
        displayName: parsed.user.displayName ?? 'Preview',
      },
      ticketCount: typeof parsed.ticketCount === 'number' ? parsed.ticketCount : 0,
      ready: true,
    };
  } catch {
    return null;
  }
}

let real: Session = INITIAL;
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
    let ticketCount = 0;
    try {
      const tickets = await api.myTickets();
      ticketCount = tickets.filter((ticket) => ticket.status === 'valid').length;
    } catch {
      // Non-buyer/unseeded accounts shouldn't break session resolution
    }
    if (request !== asking) return;
    real = {
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        displayName: user.name ?? user.email,
      },
      ticketCount,
      ready: true,
    };
    recordSignupIfAttributed(user.id);
  } catch (error) {
    if (request !== asking) return;
    if (!isApiError(error, 'login_needed')) {
      real = { ...real, ready: true };
      publish();
      return;
    }
    real = LOGGED_OUT;
  }
  publish();
}

export async function logOut(): Promise<void> {
  await api.logout();
  real = LOGGED_OUT;
  publish();
}

/** Preview tool only: pretend. Pass null to go back to the real answer. */
export function setPreviewSession(
  next: { user: { displayName: string; id?: string; email?: string; role?: Role } | null; ticketCount: number } | null,
): void {
  if (!next) {
    override = null;
  } else {
    override = {
      user: next.user
        ? {
            id: next.user.id ?? 'preview-user',
            email: next.user.email ?? 'preview@kodomare.com',
            role: next.user.role ?? 'buyer',
            displayName: next.user.displayName,
          }
        : null,
      ticketCount: next.ticketCount,
      ready: true,
    };
  }
  try {
    if (override) sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(override));
    else sessionStorage.removeItem(PREVIEW_KEY);
  } catch {
    // ignore
  }
  publish();
}

if (typeof window !== 'undefined') {
  // On the real backend `api` is here already and this runs before the first render. The
  // stand-in arrives a moment later (api/index.ts), and the first render waits for it too.
  void apiReady.then(() => {
    api.subscribeAuth(() => void refreshSession());
    void refreshSession();
  });
}
