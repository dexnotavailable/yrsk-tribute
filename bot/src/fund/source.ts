// Data sources for the SePay funds ("sao kê") widget:
//   - FixtureFundSource: local JSON in bot/fixtures/fund-<name>.json for layout & review
//   - SupabaseFundSource: live Supabase rpc('fund_status') using the bot's `stats`-role login
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Settings } from '../settings.ts';
import { BotSupabaseRpc, type RpcCaller, type SupabaseAuthConfig } from '../sources/supabase.ts';
import type { DataKind } from '../sources/types.ts';
import type { FundDataSource, FundRead, FundSnapshot } from './types.ts';

interface FundFixtureFile extends FundSnapshot {
  _read_me?: string;
}

export function fundFixturePath(name: string): string {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Bad fund fixture name "${name}"`);
  return fileURLToPath(new URL(`../../fixtures/fund-${name}.json`, import.meta.url));
}

export class FixtureFundSource implements FundDataSource {
  readonly label: string;
  private readonly name: string;

  constructor(name: string) {
    this.name = name;
    this.label = `fund-fixture:${name}`;
  }

  async snapshot(): Promise<FundRead> {
    const raw = JSON.parse(readFileSync(fundFixturePath(this.name), 'utf8')) as FundFixtureFile;
    const { _read_me: _, ...snap } = raw;
    return { snapshot: snap, kind: 'fixture' };
  }
}

interface SupabaseFundPayload extends FundSnapshot {
  preview?: boolean;
}

export class SupabaseFundSource implements FundDataSource {
  readonly label: string;
  private readonly rpc: RpcCaller;

  constructor(cfg: SupabaseAuthConfig, rpc?: RpcCaller) {
    const cleanUrl = cfg.url.replace(/\/+$/, '');
    this.label = `supabase-fund:${cleanUrl}`;
    this.rpc = rpc ?? new BotSupabaseRpc(cfg);
  }

  async snapshot(): Promise<FundRead> {
    const payload = await this.rpc.rpc<SupabaseFundPayload>('fund_status');
    const { preview, ...snap } = payload;
    const kind: DataKind = preview ? 'preview' : 'real';
    return { snapshot: snap, kind };
  }
}

export function makeFundSource(s: Settings, rpc?: RpcCaller): FundDataSource {
  if (s.fundDataSource === 'supabase') {
    return new SupabaseFundSource(
      {
        url: s.supabaseUrl,
        publishableKey: s.supabasePublishableKey,
        email: s.botEmail,
        loginRef: s.botLoginRef,
      },
      rpc,
    );
  }
  return new FixtureFundSource(s.fundFixture);
}
