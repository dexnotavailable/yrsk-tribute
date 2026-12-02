// The only channels the bot may post in: bot/config/channels.json. Every send goes through
// assertAllowed(), so a wrong setting or a /kpi typed somewhere else can never post outside them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface ChannelRules {
  guild: { name: string; id: string };
  allowed: { name: string; id: string }[];
}

export const CHANNELS_PATH = fileURLToPath(new URL('../config/channels.json', import.meta.url));

export function loadChannelRules(path = CHANNELS_PATH): ChannelRules {
  return JSON.parse(readFileSync(path, 'utf8')) as ChannelRules;
}

export function isAllowed(rules: ChannelRules, channelId: string | null | undefined): boolean {
  return !!channelId && rules.allowed.some((c) => c.id === channelId);
}

export function assertAllowed(rules: ChannelRules, channelId: string | null | undefined, what: string): void {
  if (!isAllowed(rules, channelId)) {
    const names = rules.allowed.map((c) => `#${c.name}`).join(', ');
    throw new Error(`${what}: channel ${channelId ?? '(none)'} is not one the bot may post in (${names}).`);
  }
}
