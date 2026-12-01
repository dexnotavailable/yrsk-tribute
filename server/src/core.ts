// What every part of the server shares: the database, settings, the clock and the error type.
import type { Db } from './db.ts';
import type { Settings } from './settings.ts';

export interface Clock {
  now(): Date;
}

export interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string, err?: unknown): void;
}

export interface Core {
  db: Db;
  settings: Settings;
  clock: Clock;
  log: Logger;
}

/** The real clock. In preview mode PREVIEW_CLOCK moves it to a pretend date, which then runs on in real time. */
export function realClock(settings: Settings): Clock {
  if (!settings.PREVIEW_MODE || !settings.PREVIEW_CLOCK) return { now: () => new Date() };
  const offset = Date.parse(settings.PREVIEW_CLOCK) - Date.now();
  return { now: () => new Date(Date.now() + offset) };
}

export const consoleLogger: Logger = {
  info: (m) => console.log(`${new Date().toISOString()} ${m}`),
  warn: (m) => console.warn(`${new Date().toISOString()} WARN ${m}`),
  error: (m, e) => console.error(`${new Date().toISOString()} ERROR ${m}`, e instanceof Error ? e.stack : e ?? ''),
};

export const silentLogger: Logger = { info: () => {}, warn: () => {}, error: () => {} };

/** An error the caller should see, with an HTTP status and a stable code. See docs/api.md. */
export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (message: string, field?: string) =>
  new ApiError(400, 'bad_request', message, field ? { field } : undefined);

/** Records a staff action: who, what, when. */
export function staffLog(core: Core, userId: number | null, action: string, subject: string, details: unknown): void {
  core.db.prepare('INSERT INTO staff_log (at, user_id, action, subject, details) VALUES (?, ?, ?, ?, ?)')
    .run(iso(core.clock.now()), userId, action, subject, JSON.stringify(details ?? null));
}

export function iso(d: Date): string {
  return d.toISOString();
}

/** A Vietnam-time "YYYY-MM-DD HH:mm:ss" (how SePay writes times) as UTC ISO. */
export function vnTimeToIso(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})$/.exec(s.trim());
  if (!m) return null;
  return new Date(`${m[1]}T${m[2]}+07:00`).toISOString();
}

/** UTC date as Vietnam-time "YYYY-MM-DD HH:mm:ss", for asking SePay. */
export function isoToVnTime(d: Date): string {
  return new Date(d.getTime() + 7 * 3600_000).toISOString().replace('T', ' ').slice(0, 19);
}
