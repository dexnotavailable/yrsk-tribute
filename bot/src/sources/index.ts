import type { Settings } from '../settings.ts';
import { ApiSource } from './api.ts';
import { FixtureSource } from './fixture.ts';
import { BotSupabaseRpc, type RpcCaller } from './supabase.ts';
import type { DataSource } from './types.ts';

export function makeSupabaseRpc(s: Settings): RpcCaller {
  return new BotSupabaseRpc({
    url: s.supabaseUrl,
    publishableKey: s.supabasePublishableKey,
    email: s.botEmail,
    loginRef: s.botLoginRef,
  });
}

export function makeSource(s: Settings, rpc?: RpcCaller): DataSource {
  if (s.dataSource === 'supabase') {
    return new ApiSource(
      {
        url: s.supabaseUrl,
        publishableKey: s.supabasePublishableKey,
        email: s.botEmail,
        loginRef: s.botLoginRef,
      },
      rpc,
    );
  }
  return new FixtureSource(s.fixture);
}
