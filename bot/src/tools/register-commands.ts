// Registers the /kpi slash command with Discord.
// Registering makes /kpi show up in the team's server, so this refuses to run without --yes.
// With DISCORD_GUILD_ID set it registers for that server only (shows up at once);
// without it, for every server the bot is in (can take a while to appear).
//
//   npm run register              (shows what would be registered, changes nothing)
//   npm run register -- --yes     (registers it)
import { REST, Routes } from 'discord.js';
import { COMMANDS } from '../commands.ts';
import { readSecretRef } from '../secrets.ts';
import { loadSettings } from '../settings.ts';

const s = loadSettings();
const where = s.guildId ? `server ${s.guildId}` : 'every server the bot is in';
console.log(`Would register for ${where}:`);
console.log(JSON.stringify(COMMANDS, null, 2));

if (!process.argv.includes('--yes')) {
  console.log('\nNothing changed. Run `npm run register -- --yes` once Dex has named a channel for the bot.');
  process.exit(0);
}

const rest = new REST().setToken(await readSecretRef(s.tokenRef));
const route = s.guildId ? Routes.applicationGuildCommands(s.appId, s.guildId) : Routes.applicationCommands(s.appId);
await rest.put(route, { body: COMMANDS });
console.log(`Registered ${COMMANDS.length} command(s) for ${where}.`);
