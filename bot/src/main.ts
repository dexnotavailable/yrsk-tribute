// The bot. `npm start` runs it; `npm run check-login` logs in, lists its servers and exits.
//
// Safe by default: with POSTING=off (the default) nothing is ever sent to Discord. KPI posts,
// fund updates and sale pings are written to bot/outbox/ instead. The KPI timer, sale ping
// and fund watcher are all off until switched on. Even with posting on, the bot only ever
// sends to the channels in bot/config/channels.json; anything else is refused.
import { AttachmentBuilder, Client, Events, GatewayIntentBits } from 'discord.js';
import { assertAllowed, isAllowed, loadChannelRules } from './channels.ts';
import { WORDS } from './copy.ts';
import { buildFundPost } from './fund/post.ts';
import { makeFundSource } from './fund/source.ts';
import type { FundRead } from './fund/types.ts';
import { buildKpiPost } from './kpi/post.ts';
import { appendSaleToOutbox, writeFundToOutbox, writeKpiToOutbox } from './outbox.ts';
import { loadPlan } from './plan.ts';
import { newTicketNumbers, SalePinger } from './salePing.ts';
import { isQuiet, startTimer, type ScheduleRule } from './schedule.ts';
import { readSecretRef } from './secrets.ts';
import { loadSettings } from './settings.ts';
import { makeSource, makeSupabaseRpc } from './sources/index.ts';
import { pad2 } from './time.ts';

const checkOnly = process.argv.includes('--check-login');
const s = loadSettings();
const sharedRpc = s.dataSource === 'supabase' || s.fundDataSource === 'supabase' ? makeSupabaseRpc(s) : undefined;
const source = makeSource(s, sharedRpc);
const fundSource = makeFundSource(s, sharedRpc);
const rule: ScheduleRule = { everyHours: s.kpiEveryHours, quietStart: s.quietStart, quietEnd: s.quietEnd };
const clock = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;

function log(msg: string): void {
  console.log(`${new Date().toISOString()}  ${msg}`);
}

const channels = loadChannelRules();
const canPostKpi = () => s.posting && isAllowed(channels, s.kpiChannelId);
const canPostSales = () => s.posting && isAllowed(channels, s.salesChannelId);
const canPostFund = () => s.posting && s.fundPosting && isAllowed(channels, s.fundChannelId);

log(
  `settings: data=${source.label} fund=${fundSource.label} lang=${s.lang} posting=${s.posting ? 'on' : 'off'} ` +
    `kpiChannel=${s.kpiChannelId ?? 'none'} kpiTimer=${s.kpiTimer ? 'on' : 'off'} every=${s.kpiEveryHours}h ` +
    `quiet=${clock(s.quietStart)}-${clock(s.quietEnd)} salePing=${s.salePing ? 'on' : 'off'} ` +
    `fundPosting=${s.fundPosting ? 'on' : 'off'} fundChannel=${s.fundChannelId ?? 'none'}`,
);
log(`may post only in: ${channels.allowed.map((c) => `#${c.name}`).join(', ')} (${channels.guild.name})`);
if (s.posting && !isAllowed(channels, s.kpiChannelId)) {
  log(`POSTING is on but KPI_CHANNEL_ID ${s.kpiChannelId ?? '(not set)'} is not an allowed channel: KPI posts go to bot/outbox/.`);
}
if (s.posting && !isAllowed(channels, s.salesChannelId)) {
  log(`POSTING is on but SALES_CHANNEL_ID ${s.salesChannelId ?? '(not set)'} is not an allowed channel: sale pings go to bot/outbox/.`);
}
if (s.posting && s.fundPosting && !isAllowed(channels, s.fundChannelId)) {
  log(`FUND_POSTING is on but FUND_CHANNEL_ID ${s.fundChannelId ?? '(not set)'} is not an allowed channel: fund updates go to bot/outbox/.`);
}

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function deliverKpi(when: Date): Promise<void> {
  const live = canPostKpi();
  const post = buildKpiPost(loadPlan(), await source.snapshot(), s.lang, !live);
  if (!live) {
    log(`KPI written to ${writeKpiToOutbox(when, post.text, post.png)} (posting is off)`);
    return;
  }
  assertAllowed(channels, s.kpiChannelId, 'KPI post');
  const channel = await client.channels.fetch(s.kpiChannelId!);
  if (!channel?.isSendable()) throw new Error(`KPI_CHANNEL_ID ${s.kpiChannelId} is not a channel the bot can post in`);
  await channel.send({ content: post.text, files: [new AttachmentBuilder(post.png, { name: 'kpi.png' })] });
  log(`KPI posted: ${post.kpi.sold}/${post.kpi.capacity}, ${post.kpi.status}`);
}

async function deliverFundUpdate(when: Date, read: FundRead): Promise<void> {
  const live = canPostFund();
  const post = buildFundPost(read.snapshot, s.lang, read.kind);
  if (!live) {
    log(`fund update written to ${writeFundToOutbox(when, post.text, post.png)} (fund posting is off)`);
    return;
  }
  assertAllowed(channels, s.fundChannelId, 'Fund update');
  const channel = await client.channels.fetch(s.fundChannelId!);
  if (!channel?.isSendable()) throw new Error(`FUND_CHANNEL_ID ${s.fundChannelId} is not a channel the bot can post in`);
  await channel.send({ content: post.text, files: [new AttachmentBuilder(post.png, { name: 'fund-update.png' })] });
  log(`fund update posted: balance=${read.snapshot.balanceVnd}, tx=${read.snapshot.txCount}`);
}

async function sendSaleLine(line: string): Promise<void> {
  if (!canPostSales()) {
    appendSaleToOutbox(new Date(), line);
    return;
  }
  assertAllowed(channels, s.salesChannelId, 'Sale ping');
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

async function startFundWatcher(): Promise<() => void> {
  const first = await fundSource.snapshot();
  let lastTxId = first.snapshot.latestTx?.id ?? null; // never replay historical entries on start-up
  log(`fund watcher on (lastTx=${lastTxId ?? 'none'}), checking every ${s.fundPollSeconds}s`);
  const timer = setInterval(async () => {
    try {
      const read = await fundSource.snapshot();
      const nextId = read.snapshot.latestTx?.id ?? null;
      if (nextId && nextId !== lastTxId) {
        lastTxId = nextId;
        await deliverFundUpdate(new Date(), read);
      }
    } catch (err) {
      log(`fund check failed: ${(err as Error).message}`);
    }
  }, s.fundPollSeconds * 1000);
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
  if (s.fundPosting) startFundWatcher().catch((err) => log(`fund watcher not started: ${(err as Error).message}`));
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'kpi') return;
  if (!s.posting || !isAllowed(channels, interaction.channelId)) {
    log(`/kpi from ${interaction.user.tag} ignored: ${s.posting ? 'not an allowed channel' : 'posting is off'}`);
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
