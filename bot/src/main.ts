// The bot. `npm start` runs it; `npm run check-login` logs in, lists its servers and exits.
//
// Safe by default: with POSTING=off (the default) nothing is ever sent to Discord. KPI posts and
// sale pings are written to bot/outbox/ instead. The KPI timer is off until KPI_TIMER=on.
import { AttachmentBuilder, Client, Events, GatewayIntentBits } from 'discord.js';
import { WORDS } from './copy.ts';
import { buildKpiPost } from './kpi/post.ts';
import { appendSaleToOutbox, writeKpiToOutbox } from './outbox.ts';
import { loadPlan } from './plan.ts';
import { newTicketNumbers, SalePinger } from './salePing.ts';
import { isQuiet, startTimer, type ScheduleRule } from './schedule.ts';
import { readSecretRef } from './secrets.ts';
import { loadSettings } from './settings.ts';
import { makeSource } from './sources/index.ts';
import { pad2 } from './time.ts';

const checkOnly = process.argv.includes('--check-login');
const s = loadSettings();
const source = makeSource(s);
const rule: ScheduleRule = { everyHours: s.kpiEveryHours, quietStart: s.quietStart, quietEnd: s.quietEnd };
const clock = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;

function log(msg: string): void {
  console.log(`${new Date().toISOString()}  ${msg}`);
}

const canPostKpi = () => s.posting && s.kpiChannelId !== null;
const canPostSales = () => s.posting && s.salesChannelId !== null;

log(
  `settings: data=${source.label} lang=${s.lang} posting=${s.posting ? 'on' : 'off'} ` +
    `kpiChannel=${s.kpiChannelId ?? 'none'} kpiTimer=${s.kpiTimer ? 'on' : 'off'} every=${s.kpiEveryHours}h ` +
    `quiet=${clock(s.quietStart)}-${clock(s.quietEnd)} salePing=${s.salePing ? 'on' : 'off'}`,
);
if (s.posting && !s.kpiChannelId) log('POSTING is on but KPI_CHANNEL_ID is not set: writing to bot/outbox/ instead.');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function deliverKpi(when: Date): Promise<void> {
  const live = canPostKpi();
  const post = buildKpiPost(loadPlan(), await source.snapshot(), s.lang, !live);
  if (!live) {
    log(`KPI written to ${writeKpiToOutbox(when, post.text, post.png)} (posting is off)`);
    return;
  }
  const channel = await client.channels.fetch(s.kpiChannelId!);
  if (!channel?.isSendable()) throw new Error(`KPI_CHANNEL_ID ${s.kpiChannelId} is not a channel the bot can post in`);
  await channel.send({ content: post.text, files: [new AttachmentBuilder(post.png, { name: 'kpi.png' })] });
  log(`KPI posted: ${post.kpi.sold}/${post.kpi.capacity}, ${post.kpi.status}`);
}

async function sendSaleLine(line: string): Promise<void> {
  if (!canPostSales()) {
    appendSaleToOutbox(new Date(), line);
    return;
  }
  const channel = await client.channels.fetch(s.salesChannelId!);
  if (!channel?.isSendable()) throw new Error(`SALES_CHANNEL_ID ${s.salesChannelId} is not a channel the bot can post in`);
  await channel.send(line);
}

async function startSalePing(): Promise<() => void> {
  const first = await source.snapshot();
  let lastSold = first.stats.ticketsSold; // never ping tickets sold before start-up
  const capacity = first.stats.targetTickets || loadPlan().capacity;
  const pinger = new SalePinger(capacity, WORDS[s.lang], (line) => {
    sendSaleLine(line).catch((err) => log(`sale ping failed: ${(err as Error).message}`));
  });
  log(`sale ping on, from ticket #${lastSold + 1}, checking every ${s.salePollSeconds}s`);
  const timer = setInterval(async () => {
    try {
      const quiet = isQuiet(new Date(), rule);
      if (!quiet) pinger.flushHeld();
      const sold = (await source.snapshot()).stats.ticketsSold;
      pinger.handle(newTicketNumbers(lastSold, sold), quiet);
      lastSold = Math.max(lastSold, sold);
    } catch (err) {
      log(`sale check failed: ${(err as Error).message}`);
    }
  }, s.salePollSeconds * 1000);
  return () => clearInterval(timer);
}

client.once(Events.ClientReady, async (c) => {
  const guilds = [...c.guilds.cache.values()];
  log(`logged in as ${c.user.tag}; in ${guilds.length} server(s)${guilds.length ? ': ' + guilds.map((g) => `${g.name} (${g.id})`).join(', ') : ''}`);
  if (checkOnly) {
    await c.destroy();
    process.exit(0);
  }
  if (s.kpiTimer) startTimer(rule, deliverKpi, log);
  else log('KPI timer is off (KPI_TIMER=off). `npm run kpi` writes one post to bot/outbox/.');
  if (s.salePing) startSalePing().catch((err) => log(`sale ping not started: ${(err as Error).message}`));
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'kpi') return;
  if (!canPostKpi()) {
    log(`/kpi from ${interaction.user.tag} ignored: posting is off`);
    return;
  }
  try {
    await interaction.deferReply();
    const post = buildKpiPost(loadPlan(), await source.snapshot(), s.lang, false);
    await interaction.editReply({ content: post.text, files: [new AttachmentBuilder(post.png, { name: 'kpi.png' })] });
  } catch (err) {
    log(`/kpi failed: ${(err as Error).message}`);
  }
});

process.on('SIGINT', async () => {
  log('stopping');
  await client.destroy();
  process.exit(0);
});

let token: string;
try {
  token = await readSecretRef(s.tokenRef);
} catch (err) {
  log(`cannot start: ${(err as Error).message}`);
  process.exit(1);
}
client.login(token).catch((err: Error) => {
  log(`login failed: ${err.message}`);
  process.exit(1);
});
