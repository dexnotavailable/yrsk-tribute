/*
  flowHistory: the browser history for the survey path (REQ-011, 6 Dec 2026).

  The phone's Back button used to leave the site from every screen, mid-survey included, and
  the answers went with it. Now every step forward adds a history entry (same URL), so Back steps
  back one screen and only leaves the site from the homepage. This module is the only place that
  touches `history` for the flow; the pages ask it to move and react to what it reports.

  - Each entry carries a position under one key of `history.state` (other keys are kept):
    which view, which question, whether the survey was sent from it, and `depth`, how many of
    our entries lie beneath it (the entry the page loaded on is 0, each push is one deeper).
  - Pushes only ever follow a visitor's tap. Chrome's Back button skips entries a page adds
    without the visitor having interacted since the last history move, so nothing here pushes
    from a popstate, on load, or to "rebuild" the stack.
  - In-page Back controls go through `history.back()` / `history.go()`, so they and the
    browser's Back can never drift apart; the popstate path makes the actual screen change.
  - Once the survey is sent, the question and gate entries are stale: landing on one sends the
    visitor on to the homepage entry instead, so Back from the finish screen is the homepage and
    no question with a live submit ever comes back.
  - The answers so far are kept in sessionStorage, so Back, Forward and a reload keep them.
*/
import { SURVEY_QUESTIONS, SURVEY_VERSION, type SurveyAnswers } from './questions';

export type FlowView = 'landing' | 'gate' | 'survey';

export type FlowPosition = { view: FlowView; step: number; done?: boolean; depth: number };

/** What a Back or Forward landed on. `home`: show the homepage, whatever the entry says. */
export type FlowMove = { position: FlowPosition | null; direction: 1 | -1; home: boolean };

const STATE_KEY = 'yrskFlow';
const DRAFT_KEY = 'yrsk.survey.draft.v1';
/** Set when the survey is sent from this tab: entries left over from that run are stale. */
const FINISHED_KEY = 'yrsk.survey.finished.v1';

function isPosition(value: unknown): value is FlowPosition {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    (v.view === 'landing' || v.view === 'gate' || v.view === 'survey') &&
    typeof v.step === 'number' &&
    typeof v.depth === 'number'
  );
}

function currentState(): unknown {
  try {
    return window.history.state;
  } catch {
    return null;
  }
}

/** The position stored in a history state (the current entry's by default), if any. */
export function readPosition(state: unknown = currentState()): FlowPosition | null {
  if (!state || typeof state !== 'object') return null;
  const pos = (state as Record<string, unknown>)[STATE_KEY];
  return isPosition(pos) ? pos : null;
}

/** The entry the visitor was on before the latest move: the direction is measured from it. */
let last: FlowPosition | null = null;
/** A jump to the homepage entry is under way: show the homepage when it lands. */
let pendingHome = false;
/** When that jump was asked for, so a second ask right behind it does not jump twice. */
let pendingHomeAt = 0;

function write(pos: FlowPosition, push: boolean): void {
  const base = currentState();
  const next: Record<string, unknown> = base && typeof base === 'object' ? { ...(base as Record<string, unknown>) } : {};
  next[STATE_KEY] = pos;
  try {
    if (push) window.history.pushState(next, '');
    else window.history.replaceState(next, '');
  } catch {
    // history refused (rare sandboxed frames): the flow still works, Back just leaves
  }
  last = pos;
}

function position(view: FlowView, step: number, depth: number, done?: boolean): FlowPosition {
  return done ? { view, step, depth, done: true } : { view, step, depth };
}

/** On mount: give the current entry a position if it has none yet (loaded fresh: depth 0). */
export function tagEntry(view: FlowView, step = 0): FlowPosition {
  const have = readPosition();
  if (have) {
    last = have;
    return have;
  }
  const pos = position(view, step, 0);
  write(pos, false);
  return pos;
}

/** Rewrite what the current entry shows, keeping its depth. Never adds an entry. */
export function retagEntry(view: FlowView, step = 0): void {
  write(position(view, step, readPosition()?.depth ?? 0), false);
}

/** One step forward, after a visitor's tap: a new entry one deeper than the current one. */
export function pushEntry(view: FlowView, step = 0): void {
  // A push drops every entry ahead of this one, so whatever a finished run left there is gone.
  setFinished(false);
  write(position(view, step, (readPosition()?.depth ?? 0) + 1), true);
}

/** The survey was sent from the current entry: it and every entry of that run are now stale. */
export function markDone(): void {
  const cur = readPosition();
  write(position(cur?.view ?? 'survey', cur?.step ?? 0, cur?.depth ?? 0, true), false);
  setFinished(true);
  clearDraft();
}

/** In-page Back: one entry back through history. False when there is none of ours below. */
export function stepBack(): boolean {
  const depth = readPosition()?.depth ?? 0;
  if (depth <= 0) return false;
  window.history.back();
  return true;
}

/** Straight to the homepage entry (depth 0) in one move. False when already there. */
export function goHome(): boolean {
  const depth = readPosition()?.depth ?? 0;
  if (depth <= 0) return false;
  // History moves land a moment later, so until this one does the entry still reads as deep.
  // A second ask in that moment (a double tap, an effect that runs twice) must not move again:
  // two jumps would carry the visitor past the homepage and out of the site.
  if (pendingHome && Date.now() - pendingHomeAt < 1000) return true;
  pendingHome = true;
  pendingHomeAt = Date.now();
  window.history.go(-depth);
  return true;
}

/** An entry left over from a run whose survey was already sent. */
export function isStale(pos: FlowPosition | null): boolean {
  return Boolean(pos && pos.view !== 'landing' && (pos.done || isFinished()));
}

type Listener = { path: string; fn: (move: FlowMove) => void };
const listeners = new Set<Listener>();

function onPopState(event: PopStateEvent): void {
  const pos = readPosition(event.state);
  const prev = last;
  last = pos;
  let home = pendingHome;
  pendingHome = false;
  // Only the page showing this path decides; another route's entry is that route's business.
  const mine = Array.from(listeners).filter((l) => l.path === window.location.pathname);
  if (mine.length === 0) return;
  if (!home && isStale(pos) && pos) {
    if (pos.depth > 0) {
      // Keep the current screen and carry on to the homepage entry: one visible move.
      pendingHome = true;
      pendingHomeAt = Date.now();
      window.history.go(-pos.depth);
      return;
    }
    home = true;
  }
  const direction: 1 | -1 = pos && prev && pos.depth < prev.depth ? -1 : 1;
  mine.forEach((l) => l.fn({ position: pos, direction, home }));
}

/** Hear every Back and Forward that lands on this page's path. Returns the unsubscribe. */
export function subscribeFlow(fn: (move: FlowMove) => void): () => void {
  const entry: Listener = { path: window.location.pathname, fn };
  if (listeners.size === 0) window.addEventListener('popstate', onPopState);
  listeners.add(entry);
  return () => {
    listeners.delete(entry);
    if (listeners.size === 0) window.removeEventListener('popstate', onPopState);
  };
}

/* ---- Finished in this tab ---- */

export function isFinished(): boolean {
  try {
    return sessionStorage.getItem(FINISHED_KEY) === '1';
  } catch {
    return false;
  }
}

function setFinished(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(FINISHED_KEY, '1');
    else sessionStorage.removeItem(FINISHED_KEY);
  } catch {
    // private mode: stale entries are then only caught by their own done mark
  }
}

/* ---- The answers so far ---- */

export function loadDraft(): SurveyAnswers {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { version?: unknown; answers?: unknown };
    // A draft from another version of the survey may not fit its questions: start clean.
    if (parsed.version !== SURVEY_VERSION || !parsed.answers || typeof parsed.answers !== 'object') return {};
    const draft = { ...(parsed.answers as SurveyAnswers) };
    // Normalize legacy single-string drafts if a question later switched to multi-select.
    for (const q of SURVEY_QUESTIONS) {
      if (q.kind === 'multi' && typeof draft[q.id] === 'string') {
        const trimmed = (draft[q.id] as string).trim();
        if (trimmed) draft[q.id] = [trimmed];
        else delete draft[q.id];
      }
    }
    return draft;
  } catch {
    return {};
  }
}

export function saveDraft(answers: SurveyAnswers): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ version: SURVEY_VERSION, answers }));
  } catch {
    // private mode or full storage: answers then live only as long as the page
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

/** An admin reset their own survey: start them clean, nothing left over from the old run. */
export function forgetSurveyRun(): void {
  clearDraft();
  setFinished(false);
}
