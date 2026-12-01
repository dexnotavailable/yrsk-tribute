// Settings are read from one place: server/settings.json, then server/settings.local.json
// (this PC only, never committed), then environment variables with the same names.
// Paths in settings are relative to the server/ folder.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface Settings {
  PORT: number;
  HOST: string;
  SITE_URL: string;
  API_URL: string;
  CORS_ORIGINS: string;
  PREVIEW_MODE: boolean;
  PREVIEW_CLOCK: string | null;
  DATABASE_PATH: string;
  VENUE_FILE: string;
  TIERS_FILE: string;
  SHOW_DATE: string;
  TARGET_TICKETS: number | null;
  HOLD_MINUTES: number;
  MAX_SEATS_PER_ORDER: number;
  ORDER_CODE_PREFIX: string;
  BANK_NAME: string;
  BANK_CODE: string;
  BANK_ACCOUNT: string | null;
  BANK_ACCOUNT_NAME: string | null;
  SEPAY_POLLING: boolean;
  SEPAY_API_BASE: string;
  SEPAY_API_TOKEN_REF: string | null;
  SEPAY_POLL_SECONDS_WAITING: number;
  SEPAY_POLL_SECONDS_IDLE: number;
  SEPAY_LOOKBACK_MINUTES: number;
  SEPAY_WEBHOOK_KEY_REF: string | null;
  BOT_API_KEY_REF: string | null;
  GOOGLE_CLIENT_ID: string | null;
  GOOGLE_CLIENT_SECRET_REF: string | null;
  FACEBOOK_APP_ID: string | null;
  FACEBOOK_APP_SECRET_REF: string | null;
}

// Numbers and booleans a setting may hold, so environment strings can be turned back into them.
const NUMBER_KEYS = new Set(['PORT', 'TARGET_TICKETS', 'HOLD_MINUTES', 'MAX_SEATS_PER_ORDER',
  'SEPAY_POLL_SECONDS_WAITING', 'SEPAY_POLL_SECONDS_IDLE', 'SEPAY_LOOKBACK_MINUTES']);
const BOOLEAN_KEYS = new Set(['PREVIEW_MODE', 'SEPAY_POLLING']);

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function fromEnv(key: string, raw: string): unknown {
  if (raw === '' || raw === 'null') return null;
  if (NUMBER_KEYS.has(key)) {
    const n = Number(raw);
    if (!Number.isFinite(n)) throw new Error(`Setting ${key} must be a number, got "${raw}"`);
    return n;
  }
  if (BOOLEAN_KEYS.has(key)) {
    if (raw === 'true' || raw === '1') return true;
    if (raw === 'false' || raw === '0') return false;
    throw new Error(`Setting ${key} must be true or false, got "${raw}"`);
  }
  return raw;
}

export function loadSettings(overrides: Partial<Settings> = {}, env: NodeJS.ProcessEnv = process.env): Settings {
  const base = readJson(resolve(SERVER_DIR, 'settings.json'));
  const localPath = resolve(SERVER_DIR, 'settings.local.json');
  const local = existsSync(localPath) ? readJson(localPath) : {};
  const merged: Record<string, unknown> = { ...base, ...local };
  for (const key of Object.keys(base)) {
    const raw = env[key];
    if (raw !== undefined) merged[key] = fromEnv(key, raw);
  }
  for (const key of Object.keys(local)) {
    if (!(key in base)) throw new Error(`Unknown setting ${key} in settings.local.json`);
  }
  const settings = { ...merged, ...overrides } as Settings;
  checkSettings(settings);
  return settings;
}

function checkSettings(s: Settings): void {
  if (!/^[A-Z]{2,5}$/.test(s.ORDER_CODE_PREFIX)) throw new Error('ORDER_CODE_PREFIX must be 2 to 5 capital letters');
  if (!(s.HOLD_MINUTES > 0)) throw new Error('HOLD_MINUTES must be above 0');
  if (!(s.MAX_SEATS_PER_ORDER >= 1)) throw new Error('MAX_SEATS_PER_ORDER must be at least 1');
  if (s.PREVIEW_CLOCK && Number.isNaN(Date.parse(s.PREVIEW_CLOCK))) throw new Error('PREVIEW_CLOCK must be an ISO date');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.SHOW_DATE)) throw new Error('SHOW_DATE must look like 2027-04-11');
}

export function serverPath(p: string): string {
  return resolve(SERVER_DIR, p);
}

/** Every address the site may call from. */
export function allowedOrigins(s: Settings): Set<string> {
  const list = [s.SITE_URL, ...s.CORS_ORIGINS.split(',')].map((o) => o.trim().replace(/\/$/, '')).filter(Boolean);
  return new Set(list);
}
