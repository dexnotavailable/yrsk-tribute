// Every setting the bot reads. Values come from the environment or bot/.env (never committed).
// bot/README.md says what each does. No secrets live here, only references (wincred:// or env://).
import { parseClock } from './time.ts';

export type Lang = 'vi' | 'en';
export type SourceMode = 'fixture' | 'supabase';

export const DEFAULT_SUPABASE_URL = 'https://mcrpmomjdmwayjolelni.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_dIKZxOxr4mEv9rDk4Pwy-Q_glLXDclR';

export interface Settings {
  tokenRef: string;
  appId: string;
  guildId: string | null;
  kpiChannelId: string | null;
  salesChannelId: string | null;
  fundChannelId: string | null;
  posting: boolean;
  kpiTimer: boolean;
  kpiEveryHours: number;
  quietStart: number; // minutes after midnight, Vietnam time
  quietEnd: number;
  salePing: boolean;
  salePollSeconds: number;
  fundPosting: boolean;
  fundDataSource: SourceMode;
  fundFixture: string;
  fundPollSeconds: number;
  dataSource: SourceMode;
  fixture: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  botEmail: string | null;
  botLoginRef: string;
  lang: Lang;
}

function flag(name: string, fallback: boolean): boolean {
  const v = process.env[name]?.trim().toLowerCase();
  if (!v) return fallback;
  if (['on', 'true', 'yes', '1'].includes(v)) return true;
  if (['off', 'false', 'no', '0'].includes(v)) return false;
  throw new Error(`${name} must be on or off, got "${v}"`);
}

function text(name: string, fallback: string): string {
  const v = process.env[name]?.trim();
  return v ? v : fallback;
}

function optional(name: string): string | null {
  const v = process.env[name]?.trim();
  return v ? v : null;
}

function num(name: string, fallback: number): number {
  const v = process.env[name]?.trim();
  if (!v) return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number, got "${v}"`);
  return n;
}

function sourceMode(name: string, fallback: SourceMode): SourceMode {
  const raw = process.env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'fixture') return 'fixture';
  if (raw === 'supabase' || raw === 'api') return 'supabase';
  throw new Error(`${name} must be fixture or supabase, got "${raw}"`);
}

export function loadSettings(): Settings {
  const [qs, qe] = text('QUIET_HOURS', '00:00-07:00').split('-');
  const dataSource = sourceMode('DATA_SOURCE', 'fixture');
  const fundDataSource = sourceMode('FUND_DATA_SOURCE', dataSource);
  const lang = text('BOT_LANG', 'vi');
  if (lang !== 'vi' && lang !== 'en') throw new Error('BOT_LANG must be vi or en');
  const kpiChannelId = optional('KPI_CHANNEL_ID');
  return {
    tokenRef: text('DISCORD_TOKEN_REF', 'wincred://yrsk-tribute-discord-bot'),
    appId: text('DISCORD_APP_ID', '1577141918461198467'),
    guildId: optional('DISCORD_GUILD_ID'),
    kpiChannelId,
    salesChannelId: optional('SALES_CHANNEL_ID') ?? kpiChannelId,
    fundChannelId: optional('FUND_CHANNEL_ID'),
    posting: flag('POSTING', false),
    kpiTimer: flag('KPI_TIMER', false),
    kpiEveryHours: num('KPI_EVERY_HOURS', 5),
    quietStart: parseClock(qs ?? '00:00'),
    quietEnd: parseClock(qe ?? '07:00'),
    salePing: flag('SALE_PING', false),
    salePollSeconds: num('SALE_POLL_SECONDS', 60),
    fundPosting: flag('FUND_POSTING', false),
    fundDataSource,
    fundFixture: text('FUND_FIXTURE', 'update'),
    fundPollSeconds: num('FUND_POLL_SECONDS', 300),
    dataSource,
    fixture: text('FIXTURE', 'behind'),
    supabaseUrl: text('SUPABASE_URL', DEFAULT_SUPABASE_URL),
    supabasePublishableKey: text('SUPABASE_PUBLISHABLE_KEY', DEFAULT_SUPABASE_PUBLISHABLE_KEY),
    botEmail: optional('BOT_EMAIL'),
    botLoginRef: text('BOT_LOGIN_REF', 'wincred://yrsk-tribute-bot-login'),
    lang,
  };
}
