// Real ticket and revenue numbers from Supabase (docs/api.md):
//   rpc('server_time')  database clock (pretend clock in preview mode, real clock live)
//   rpc('stats')        requires the bot's `stats`-role Supabase login (wincred://yrsk-tribute-bot-login)
import { BotSupabaseRpc, type RpcCaller, type SupabaseAuthConfig } from './supabase.ts';
import type { DataSource, Snapshot, Stats } from './types.ts';

interface ServerTime {
  now: string;
  preview: boolean;
}

export class ApiSource implements DataSource {
  readonly label: string;
  private readonly rpc: RpcCaller;

  constructor(cfg: SupabaseAuthConfig, rpc?: RpcCaller) {
    const cleanUrl = cfg.url.replace(/\/+$/, '');
    this.label = `supabase:${cleanUrl}`;
    this.rpc = rpc ?? new BotSupabaseRpc(cfg);
  }

  async snapshot(): Promise<Snapshot> {
    const [time, stats] = await Promise.all([
      this.rpc.rpc<ServerTime>('server_time'),
      this.rpc.rpc<Stats>('stats'),
    ]);
    const isPreview = Boolean(stats.preview ?? time.preview);
    return {
      now: new Date(time.now),
      stats,
      kind: isPreview ? 'preview' : 'real',
    };
  }
}
