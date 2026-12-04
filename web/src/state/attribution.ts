/*
  Opaque link attribution (/p/:code) and visitor identity.

  - Persists an anonymous random `visitor_id` in localStorage.
  - Stores `active_link_code` when a visitor arrives via /p/:code (and mirrors it
    into sessionStorage['yrsk.from'] so ticket orders inherit the same source).
  - Fires visit / survey_start / survey_complete / signup events cleanly without
    blocking or surfacing network errors to visitors.
  - Remembers a pending anonymous survey responseId across OAuth redirects so
    the Done screen can automatically claim their coupon when they return.
*/
import { api } from '../api';
import type { LinkEventType } from '../api/types';

const VISITOR_KEY = 'yrsk.vid.v1';
const LINK_KEY = 'yrsk.link.v1';
const FROM_KEY = 'yrsk.from';
const RESCUE_KEY = 'yrsk.survey.rescue.v1';
const SIGNUP_TRACKED_KEY = 'yrsk.link.signup.v1';

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback below
  }
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function getVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY);
    if (existing && existing.length >= 8) return existing;
    const fresh = randomId();
    localStorage.setItem(VISITOR_KEY, fresh);
    return fresh;
  } catch {
    return randomId();
  }
}

export function getActiveLinkCode(): string | null {
  try {
    const code = localStorage.getItem(LINK_KEY);
    return code && code.trim() ? code.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export function setActiveLinkCode(code: string): void {
  const clean = code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  if (!clean) return;
  try {
    localStorage.setItem(LINK_KEY, clean);
  } catch {
    // ignore storage errors
  }
  try {
    sessionStorage.setItem(FROM_KEY, clean);
  } catch {
    // ignore
  }
}

/** Fires an attribution event against the active (or explicit) short link code. Never throws. */
export async function trackLinkEvent(eventType: LinkEventType, explicitCode?: string | null): Promise<{ recorded: boolean; targetPath?: string | null }> {
  const code = (explicitCode ?? getActiveLinkCode())?.trim().toLowerCase();
  if (!code) return { recorded: false };
  try {
    return await api.recordLinkEvent(code, getVisitorId(), eventType);
  } catch {
    return { recorded: false };
  }
}

/** Records a `signup` link event at most once per (userId, active_link_code) pair. */
export function recordSignupIfAttributed(userId: string): void {
  const code = getActiveLinkCode();
  if (!code || !userId) return;
  const marker = `${userId}:${code}`;
  try {
    if (localStorage.getItem(SIGNUP_TRACKED_KEY) === marker) return;
    localStorage.setItem(SIGNUP_TRACKED_KEY, marker);
  } catch {
    // continue best-effort
  }
  void trackLinkEvent('signup', code);
}

// --- Anonymous survey rescue across OAuth redirects ---

export function savePendingSurveyRescue(responseId: string): void {
  try {
    sessionStorage.setItem(RESCUE_KEY, responseId);
  } catch {
    // ignore
  }
}

export function getPendingSurveyRescue(): string | null {
  try {
    return sessionStorage.getItem(RESCUE_KEY);
  } catch {
    return null;
  }
}

export function clearPendingSurveyRescue(): void {
  try {
    sessionStorage.removeItem(RESCUE_KEY);
  } catch {
    // ignore
  }
}
