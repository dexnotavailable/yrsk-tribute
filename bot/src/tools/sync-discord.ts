// Read-only Discord sync bridge CLI for coordinator agents (Antigravity, Claude Code, etc.).
// Pulls channels, active threads, and archived public threads from TRIBUTE YRSK via Discord REST v10.
// Never sends messages, edits, or reactions. Writes outputs into bot/outbox/ (gitignored).
//
//   npm run sync-discord
//   npm run sync-discord -- --since 24h
//   npm run sync-discord -- --full
//   npm run sync-discord -- --since 2026-12-03 --out D:\Dex\Temp\yrsk-discord
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadChannelRules } from '../channels.ts';
import { readSecretRef } from '../secrets.ts';
import { loadSettings } from '../settings.ts';
import {
  DiscordRestReader,
  formatDigestMarkdown,
  formatSyncSummary,
  parseSyncArgs,
  readCursor,
  syncDiscordGuild,
  writeSyncOutputs,
} from '../sync/discord.ts';

const envPath = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

try {
  const opts = parseSyncArgs(process.argv.slice(2));
  const settings = loadSettings();
  const guildId = opts.guildId ?? settings.guildId ?? loadChannelRules().guild.id;
  const token = await readSecretRef(settings.tokenRef);
  const reader = new DiscordRestReader(token);
  const cursor = readCursor(opts.outDir, guildId);

  const snapshot = await syncDiscordGuild(reader, guildId, {
    since: opts.since,
    full: opts.full,
    cursor,
  });
  const paths = writeSyncOutputs(snapshot, opts.outDir, opts.updateCursor);

  console.log(formatSyncSummary(snapshot, paths, opts.sinceRaw));
  if (opts.print) {
    console.log('\n' + formatDigestMarkdown(snapshot));
  }
} catch (err) {
  console.error(`sync-discord failed: ${(err as Error).message}`);
  process.exit(1);
}
