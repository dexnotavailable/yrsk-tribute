/*
  STAND-IN. Who is logged in and how many tickets they own.

  The real answer comes from the server (docs/api.md, when the Server lane has
  written it). Until then the preview panel flips these values so every state
  of the page can be looked at. Nothing here talks to a server.
*/
import { useSyncExternalStore } from 'react';

export type Session = {
  /** null when nobody is logged in. */
  user: { displayName: string } | null;
  /** Tickets owned by the logged-in account. */
  ticketCount: number;
};

const KEY = 'yrsk.preview.session.v1';
const LOGGED_OUT: Session = { user: null, ticketCount: 0 };

function read(): Session {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : LOGGED_OUT;
  } catch {
    return LOGGED_OUT;
  }
}

let current: Session = read();
const listeners = new Set<() => void>();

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

/** Preview tool only. */
export function setPreviewSession(next: Session): void {
  current = next;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  listeners.forEach((listener) => listener());
}
