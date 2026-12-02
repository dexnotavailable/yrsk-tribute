// Logs in, lists the text channels of every server the bot is in (name, id, and whether the bot
// may send there), and exits. Read-only: sends nothing, changes nothing.
//
//   npm run list-channels
import { ChannelType, Client, Events, GatewayIntentBits, PermissionFlagsBits } from 'discord.js';
import { readSecretRef } from '../secrets.ts';
import { loadSettings } from '../settings.ts';

const s = loadSettings();
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, async (c) => {
  for (const guild of c.guilds.cache.values()) {
    console.log(`${guild.name} (${guild.id})`);
    const channels = await guild.channels.fetch();
    const me = await guild.members.fetchMe();
    const text = [...channels.values()]
      .filter((ch) => ch && (ch.type === ChannelType.GuildText || ch.type === ChannelType.GuildAnnouncement))
      .sort((a, b) => (a!.rawPosition ?? 0) - (b!.rawPosition ?? 0));
    for (const ch of text) {
      const canSend = ch!.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]) ?? false;
      const kind = ch!.type === ChannelType.GuildAnnouncement ? 'announcement' : 'text';
      console.log(`  #${ch!.name}  ${ch!.id}  ${kind}  ${canSend ? 'can send' : 'cannot send'}`);
    }
  }
  await c.destroy();
  process.exit(0);
});

client.login(await readSecretRef(s.tokenRef)).catch((err: Error) => {
  console.error(`login failed: ${err.message}`);
  process.exit(1);
});
