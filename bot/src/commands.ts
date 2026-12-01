// The slash commands the bot answers. Registered with `npm run register`, which refuses to run
// until it is given --yes, because registering makes the command appear in the team's server.
import { SlashCommandBuilder } from 'discord.js';

export const kpiCommand = new SlashCommandBuilder()
  .setName('kpi')
  .setDescription('Vé bán so với mục tiêu: biểu đồ và các con số')
  .setDescriptionLocalizations({ 'en-US': 'Tickets sold against the target: chart and numbers', 'en-GB': 'Tickets sold against the target: chart and numbers' });

export const COMMANDS = [kpiCommand.toJSON()];
