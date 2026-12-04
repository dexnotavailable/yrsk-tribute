// npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFundPost, formatFundMessage } from './fund/post.ts';
import { FixtureFundSource, SupabaseFundSource } from './fund/source.ts';
import type { FundSnapshot } from './fund/types.ts';
import { buildFundWidgetSvg, displayAccountTitle, fitText, FUND_W } from './fund/widget.ts';
import { computeKpi } from './kpi/compute.ts';
import { measure } from './kpi/render.ts';
import { loadPlan, nextTicketPrice, targetAt } from './plan.ts';
import { isQuiet, nextSlot, type ScheduleRule } from './schedule.ts';
import { pickLine, WORDS } from './copy.ts';
import { newTicketNumbers, SalePinger } from './salePing.ts';
import { powershellEnv } from './secrets.ts';
import { ApiSource } from './sources/api.ts';
import { parseBotLogin, type RpcCaller } from './sources/supabase.ts';
import type { Stats } from './sources/types.ts';
import {
  formatDigestMarkdown,
  formatSyncSummary,
  mergeLastMessageIds,
  normalizeMessage,
  parseSinceSpec,
  parseSyncArgs,
  readCursor,
  syncDiscordGuild,
  type DiscordApiGetResult,
  type DiscordReader,
} from './sync/discord.ts';

const rule: ScheduleRule = { everyHours: 5, quietStart: 0, quietEnd: 7 * 60 };
const vn = (s: string) => new Date(`${s}+07:00`);

test('timer posts at 07, 12, 17, 22 Vietnam time and never in quiet hours', () => {
  assert.equal(nextSlot(vn('2027-03-10T06:59:00'), rule).toISOString(), vn('2027-03-10T07:00:00').toISOString());
  assert.equal(nextSlot(vn('2027-03-10T07:00:00'), rule).toISOString(), vn('2027-03-10T12:00:00').toISOString());
  assert.equal(nextSlot(vn('2027-03-10T17:30:00'), rule).toISOString(), vn('2027-03-10T22:00:00').toISOString());
  // 22:00 + 5h = 03:00, which is quiet, so the next one is 07:00 the next day.
  assert.equal(nextSlot(vn('2027-03-10T22:00:00'), rule).toISOString(), vn('2027-03-11T07:00:00').toISOString());
  assert.equal(nextSlot(vn('2027-03-11T01:00:00'), rule).toISOString(), vn('2027-03-11T07:00:00').toISOString());
});

test('quiet hours are 00:00 up to 07:00, and can wrap past midnight', () => {
  assert.equal(isQuiet(vn('2027-03-10T00:00:00'), rule), true);
  assert.equal(isQuiet(vn('2027-03-10T06:59:00'), rule), true);
  assert.equal(isQuiet(vn('2027-03-10T07:00:00'), rule), false);
  assert.equal(isQuiet(vn('2027-03-10T23:59:00'), rule), false);
  const late: ScheduleRule = { everyHours: 5, quietStart: 23 * 60, quietEnd: 8 * 60 };
  assert.equal(isQuiet(vn('2027-03-10T23:30:00'), late), true);
  assert.equal(isQuiet(vn('2027-03-10T07:30:00'), late), true);
  assert.equal(isQuiet(vn('2027-03-10T12:00:00'), late), false);
});

test('price ladder: 100 Early Bird, then 200k, then 250k from 29 March', () => {
  const plan = loadPlan();
  const feb = Date.parse('2027-02-20T12:00:00+07:00');
  const apr = Date.parse('2027-04-02T12:00:00+07:00');
  assert.equal(nextTicketPrice(plan, 0, feb), 150000);
  assert.equal(nextTicketPrice(plan, 99, feb), 150000);
  assert.equal(nextTicketPrice(plan, 100, feb), 200000);
  assert.equal(nextTicketPrice(plan, 100, apr), 250000);
  assert.equal(targetAt(plan, Date.parse(plan.show.doorsAt)), plan.capacity);
});

function stats(byDay: { date: string; sold: number; valueVnd: number }[], earlyBird: number): Stats {
  return {
    seatsTotal: 400,
    targetTickets: 400,
    ticketsSold: byDay.reduce((s, d) => s + d.sold, 0),
    ticketsHeld: 0,
    moneyInVnd: byDay.reduce((s, d) => s + d.valueVnd, 0),
    byTier: [{ id: 'early-bird', sold: earlyBird, valueVnd: earlyBird * 150000 }],
    byDay,
    bySource: [{ source: 'vnrock', sold: 10 }],
    queuedPayments: 0,
  };
}

test('KPI numbers: left, days, a day needed, today, break-even, profit', () => {
  const plan = loadPlan();
  const byDay = [
    { date: '2027-02-09', sold: 100, valueVnd: 15_000_000 },
    { date: '2027-03-09', sold: 18, valueVnd: 3_600_000 },
    { date: '2027-03-10', sold: 2, valueVnd: 400_000 },
  ];
  const k = computeKpi(plan, { now: vn('2027-03-10T12:00:00'), stats: stats(byDay, 100), kind: 'fixture' });
  assert.equal(k.sold, 120);
  assert.equal(k.left, 280);
  assert.equal(k.daysLeft, 32); // 32.25 days to doors at 18:00 on 11 April
  assert.equal(k.perDayNeeded, Math.ceil(280 / 32.25));
  // Today's quota is set at midnight: 282 left over 32.75 days = 9. Two sold since, so 7 to go.
  assert.deepEqual(k.today, { quota: 9, soldToday: 2, leftToday: 7, hoursLeft: 12 });
  // The last 7 full days are 3 to 9 March: 18 tickets.
  assert.equal(k.perDayRecent, 18 / 7);
  assert.equal(k.moneyInVnd, 19_000_000);
  assert.equal(k.profitVnd, -31_000_000);
  // 31M left to cover at 200k a ticket = 155 more tickets.
  assert.deepEqual(k.breakEven, { tickets: 275, reached: false, reachedOn: null, stillNeeded: 155 });
  assert.equal(k.status, 'badlyBehind');
});

test('break-even reached: placed on the day the money passed the cost', () => {
  const plan = loadPlan();
  const byDay = [
    { date: '2027-02-09', sold: 200, valueVnd: 34_000_000 },
    { date: '2027-03-01', sold: 100, valueVnd: 20_000_000 },
  ];
  const k = computeKpi(plan, { now: vn('2027-03-10T12:00:00'), stats: stats(byDay, 100), kind: 'fixture' });
  // 16M short after day one; at 200k a ticket that is the 80th ticket of 1 March: ticket 280.
  assert.deepEqual(k.breakEven, { tickets: 280, reached: true, reachedOn: '2027-03-01', stillNeeded: 0 });
  assert.equal(k.profitVnd, 4_000_000);
});

test('"[copy needed]" shows in previews and is never posted for real', () => {
  assert.equal(pickLine('behind', {}, true), '[copy needed]');
  assert.equal(pickLine('behind', {}, false), null);
});

test('sale ping: one line per ticket, quiet-hour tickets rolled into one line', () => {
  const lines: string[] = [];
  const p = new SalePinger(400, WORDS.vi, (l) => lines.push(l));
  p.handle(newTicketNumbers(123, 124), false);
  p.handle(newTicketNumbers(124, 127), true);
  assert.deepEqual(lines, ['vé #124 — còn 276']);
  p.flushHeld();
  assert.deepEqual(lines, ['vé #124 — còn 276', 'đêm qua: 3 vé (#125–#127) — còn 273']);
});

test('the bot may post only in the two channels Dex named (#finance remains blocked until approved)', async () => {
  const { loadChannelRules, isAllowed, assertAllowed } = await import('./channels.ts');
  const rules = loadChannelRules();
  assert.deepEqual(rules.allowed.map((c) => c.name).sort(), ['general', 'thông-báo']);
  assert.equal(isAllowed(rules, '1576959648534106182'), true); // #general
  assert.equal(isAllowed(rules, '1576939624599658617'), true); // #thông-báo
  assert.equal(isAllowed(rules, '1576939846365085838'), false); // #bot
  assert.equal(isAllowed(rules, null), false);
  assert.throws(() => assertAllowed(rules, '1577195668127227904', 'KPI post'), /not one the bot may post in/); // #finance
});

test('nothing runs on its own by default: posting, timer, sale ping and fund posting are off', async () => {
  const { loadSettings } = await import('./settings.ts');
  for (const k of ['POSTING', 'KPI_TIMER', 'SALE_PING', 'FUND_POSTING', 'DATA_SOURCE', 'BOT_LOGIN_REF']) delete process.env[k];
  const s = loadSettings();
  assert.equal(s.posting, false);
  assert.equal(s.kpiTimer, false);
  assert.equal(s.salePing, false);
  assert.equal(s.fundPosting, false);
  assert.equal(s.dataSource, 'fixture');
  assert.equal(s.botLoginRef, 'wincred://yrsk-tribute-bot-login');
  assert.match(s.supabaseUrl, /^https:\/\/mcrpmomjdmwayjolelni\.supabase\.co$/);
});

test('parseBotLogin handles BOT_EMAIL + password and combined credential formats without leaking secrets', () => {
  assert.deepEqual(parseBotLogin('pass:with:colons', 'bot@yrsk.example'), {
    email: 'bot@yrsk.example',
    password: 'pass:with:colons',
  });
  assert.deepEqual(parseBotLogin('bot@yrsk.example:s3cr3t:extra', null), {
    email: 'bot@yrsk.example',
    password: 's3cr3t:extra',
  });
  assert.deepEqual(parseBotLogin('bot@yrsk.example\nlinepass', null), {
    email: 'bot@yrsk.example',
    password: 'linepass',
  });
  assert.deepEqual(parseBotLogin('{"email":"bot@yrsk.example","password":"jsonpass"}', null), {
    email: 'bot@yrsk.example',
    password: 'jsonpass',
  });
  assert.throws(
    () => parseBotLogin('super-secret-only-pass', null),
    (err: Error) => err.message.includes('BOT_EMAIL') && !err.message.includes('super-secret-only-pass'),
  );
});

test('ApiSource calls Supabase rpc(server_time) and rpc(stats) with valueVnd fields', async () => {
  const calls: string[] = [];
  const mockRpc: RpcCaller = {
    async rpc<T>(fn: string): Promise<T> {
      calls.push(fn);
      if (fn === 'server_time') return { now: '2027-02-08T13:05:00+00:00', preview: true } as T;
      if (fn === 'stats') {
        return {
          preview: true,
          showDate: '2027-04-11',
          salesOpen: '2027-01-09T13:00:00+00:00',
          seatsTotal: 400,
          targetTickets: 400,
          ticketsSold: 124,
          ticketsHeld: 6,
          moneyInVnd: 24_800_000,
          byTier: [{ id: 'early-bird', sold: 100, valueVnd: 15_000_000 }],
          byDay: [{ date: '2027-02-08', sold: 80, valueVnd: 12_000_000 }],
          bySource: [{ source: 'vnrock', sold: 12 }, { source: null, sold: 40 }],
          queuedPayments: 2,
        } as T;
      }
      throw new Error(`unexpected rpc ${fn}`);
    },
  };
  const src = new ApiSource(
    { url: 'https://example.supabase.co', publishableKey: 'pub', email: 'bot@example.com', loginRef: 'wincred://test' },
    mockRpc,
  );
  const snap = await src.snapshot();
  assert.deepEqual(calls.sort(), ['server_time', 'stats']);
  assert.equal(snap.kind, 'preview');
  assert.equal(snap.now.toISOString(), '2027-02-08T13:05:00.000Z');
  assert.equal(snap.stats.ticketsSold, 124);
  assert.equal(snap.stats.ticketsHeld, 6);
  assert.equal(snap.stats.byDay[0]?.valueVnd, 12_000_000);
  assert.equal(snap.stats.bySource?.[0]?.source, 'vnrock');
  assert.equal(snap.stats.queuedPayments, 2);
});

test('powershellEnv rewrites C:\\WINDOWS\\TEMP away to a writable temp directory', () => {
  const fixed = powershellEnv({
    ...process.env,
    TEMP: 'C:\\WINDOWS\\TEMP',
    TMP: 'C:\\Windows\\Temp',
  });
  assert.ok(fixed.TEMP, 'TEMP should be set');
  assert.ok(fixed.TMP, 'TMP should be set');
  assert.equal(fixed.TEMP, fixed.TMP);
  assert.doesNotMatch(fixed.TEMP, /windows[\\/]temp/i);
  assert.doesNotMatch(fixed.TMP, /windows[\\/]temp/i);
});

test('SePay fund widget: fixtures, Supabase rpc(fund_status), formatting, fitText and 2x PNG output', async () => {
  const upd = await new FixtureFundSource('update').snapshot();
  assert.equal(upd.kind, 'fixture');
  assert.equal(upd.snapshot.currency, 'VND');
  assert.ok(upd.snapshot.latestTx);

  const updPost = buildFundPost(upd.snapshot, 'vi', upd.kind);
  assert.match(updPost.text, /\+1\.500\.000đ/);
  assert.match(updPost.text, /18\.500\.000đ/);
  assert.equal(updPost.png.subarray(0, 4).toString('hex'), '89504e47'); // PNG signature
  assert.equal(updPost.png.readUInt32BE(16), FUND_W * 2); // crisp 2x width = 2080px

  const sum = await new FixtureFundSource('summary').snapshot();
  assert.equal(sum.snapshot.latestTx, null);
  const sumPost = buildFundPost(sum.snapshot, 'vi', sum.kind);
  assert.match(sumPost.text, /Sao kê Quỹ sự kiện/);
  assert.doesNotMatch(sumPost.text, /VPBank|2003/i);
  assert.doesNotMatch(sumPost.svg, /VPBank|2003/i);
  assert.equal(sumPost.png.readUInt32BE(16), FUND_W * 2);

  // Header sanitizer strips any bank name / account digits & localizes default title
  assert.equal(displayAccountTitle('Quỹ BTC · VPBank …2003', 'vi'), 'Quỹ BTC');
  assert.equal(displayAccountTitle('Quỹ sự kiện', 'vi'), 'Quỹ sự kiện');
  assert.equal(displayAccountTitle('Quỹ sự kiện', 'en'), 'Event Funds');
  assert.equal(displayAccountTitle('', 'en'), 'Event Funds');

  // Null lastSyncedAt never renders 1970-01-01
  const unsyncedSnap: FundSnapshot = {
    ...sum.snapshot,
    lastSyncedAt: null,
    recent: [],
    txCount: 0,
  };
  const unsyncedVi = buildFundWidgetSvg(unsyncedSnap, 'vi', 'real');
  assert.match(unsyncedVi, /Chưa đồng bộ SePay/);
  assert.doesNotMatch(unsyncedVi, /1970/);
  const unsyncedEn = buildFundWidgetSvg(unsyncedSnap, 'en', 'real');
  assert.match(unsyncedEn, /Not synced yet/);
  assert.doesNotMatch(unsyncedEn, /1970/);

  // Outflow formatting check
  const outSnap: FundSnapshot = {
    ...upd.snapshot,
    latestTx: {
      id: 'sepay-out-1',
      direction: 'out',
      amountVnd: 4_000_000,
      note: 'Cọc dàn trống show 11/4',
      category: 'expense',
      bankTime: '2026-12-04T08:00:00+00:00',
    },
  };
  assert.match(formatFundMessage(outSnap, 'vi'), /−4\.000\.000đ/);

  // Pixel-exact truncation check on long Vietnamese note
  const font = { family: 'Be Vietnam Pro', weight: 500, size: 15.5 };
  const fitted = fitText(
    'Thanh toán cọc màn hình LED sân khấu Rạp Đại Nam đợt 1 theo hợp đồng thuê rạp rất dài để kiểm tra cắt chuỗi',
    font,
    360,
  );
  assert.ok(fitted.endsWith('…'));
  assert.ok(measure(fitted, font) <= 360.5);

  // SupabaseFundSource calls rpc('fund_status')
  const supaSrc = new SupabaseFundSource(
    { url: 'https://example.supabase.co', publishableKey: 'pub', email: 'bot@example.com', loginRef: 'wincred://test' },
    {
      async rpc<T>(fn: string): Promise<T> {
        assert.equal(fn, 'fund_status');
        return { ...sum.snapshot, preview: false } as T;
      },
    },
  );
  const liveRead = await supaSrc.snapshot();
  assert.equal(liveRead.kind, 'real');
  assert.equal(liveRead.snapshot.balanceVnd, sum.snapshot.balanceVnd);
});

test('Discord sync CLI parsing: --since duration/ISO, --full, --out, --print and conflict errors', () => {
  const ref = new Date('2026-12-04T10:00:00Z');
  assert.equal(parseSinceSpec('24h', ref).toISOString(), '2026-12-03T10:00:00.000Z');
  assert.equal(parseSinceSpec('12', ref).toISOString(), '2026-12-03T22:00:00.000Z');
  assert.equal(parseSinceSpec('30m', ref).toISOString(), '2026-12-04T09:30:00.000Z');
  assert.equal(parseSinceSpec('2026-12-03T00:00:00+07:00', ref).toISOString(), '2026-12-02T17:00:00.000Z');

  const opts = parseSyncArgs(['--since', '24h', '--print', '--no-cursor'], ref);
  assert.equal(opts.since?.toISOString(), '2026-12-03T10:00:00.000Z');
  assert.equal(opts.print, true);
  assert.equal(opts.updateCursor, false);

  assert.throws(() => parseSyncArgs(['--full', '--since', '24h'], ref), /not both/);
  assert.throws(() => parseSyncArgs(['--bogus'], ref), /Unknown option/);
  assert.throws(() => parseSinceSpec('not-a-date', ref), /Invalid --since/);
});

test('Discord sync bridge: incremental cursor, active+archived threads, 403 skip, polls/attachments/reactions and digest', async () => {
  assert.deepEqual(
    mergeLastMessageIds({ c1: '200', c2: '50' }, { c1: '150', c2: '90', c3: '10' }),
    { c1: '200', c2: '90', c3: '10' },
  );

  // Rich message normalization (attachments, embeds, poll, reactions, reply)
  const msg = normalizeMessage({
    id: '300',
    timestamp: '2026-12-04T08:15:00+00:00',
    content: 'Chốt giá Rạp Đại Nam 15tr + LED 10tr',
    author: { id: 'u1', username: 'dex', global_name: 'Dex', bot: false },
    message_reference: { message_id: '299' },
    attachments: [{ id: 'a1', filename: 'quote.pdf', content_type: 'application/pdf', size: 20480, url: 'https://cdn.example/quote.pdf' }],
    embeds: [{ title: 'Venue Quote', description: 'Hall + LED', url: 'https://example.com' }],
    poll: {
      question: { text: 'Chốt lịch họp?' },
      answers: [
        { answer_id: 1, poll_media: { text: 'Thứ 7 20:00' } },
        { answer_id: 2, poll_media: { text: 'Chủ nhật 20:00' } },
      ],
      results: { is_finalized: false, answer_counts: [{ id: 1, count: 4 }, { id: 2, count: 1 }] },
    },
    reactions: [{ emoji: { name: '👍' }, count: 3 }],
    pinned: true,
  });
  assert.equal(msg.vnTime, '2026-12-04 15:15 VN');
  assert.equal(msg.poll?.answers[0]?.count, 4);
  assert.equal(msg.reactions[0]?.emoji, '👍');

  // Mock read-only Discord API with incremental cursor, 403 channel, and active thread
  const pathsHit: string[] = [];
  const mockReader: DiscordReader = {
    async get<T>(path: string): Promise<DiscordApiGetResult<T>> {
      pathsHit.push(path);
      if (path === '/guilds/g1') return { ok: true, status: 200, data: { id: 'g1', name: 'TRIBUTE YRSK' } as T };
      if (path === '/guilds/g1/channels') {
        return {
          ok: true,
          status: 200,
          data: [
            { id: 'cat1', name: 'PLANNING', type: 4 },
            { id: 'c1', name: 'general', type: 0, position: 1, parent_id: 'cat1' },
            { id: 'c2', name: 'private-mod', type: 0, position: 2, parent_id: 'cat1' },
          ] as T,
        };
      }
      if (path === '/guilds/g1/threads/active') {
        return {
          ok: true,
          status: 200,
          data: { threads: [{ id: 't1', name: 'venue-quotes', type: 11, parent_id: 'c1', thread_metadata: { archived: false } }] } as T,
        };
      }
      if (path.endsWith('/threads/archived/public?limit=100')) {
        return { ok: true, status: 200, data: { threads: [], has_more: false } as T };
      }
      if (path === '/channels/c1/messages?limit=100&after=250') {
        return {
          ok: true,
          status: 200,
          data: [
            {
              id: '300',
              timestamp: '2026-12-04T08:15:00+00:00',
              content: 'Chốt giá Rạp Đại Nam',
              author: { id: 'u1', username: 'dex', global_name: 'Dex' },
            },
          ] as T,
        };
      }
      if (path === '/channels/c2/messages?limit=100') {
        return { ok: false, status: 403, data: null };
      }
      if (path === '/channels/t1/messages?limit=100') {
        return { ok: true, status: 200, data: [] as T };
      }
      throw new Error(`unexpected GET ${path}`);
    },
  };

  const snap = await syncDiscordGuild(mockReader, 'g1', {
    since: null,
    full: false,
    cursor: { guildId: 'g1', updatedAt: '2026-12-04T00:00:00Z', lastMessageIds: { c1: '250' } },
    now: new Date('2026-12-04T10:00:00Z'),
  });

  assert.equal(snap.mode, 'incremental');
  assert.equal(snap.totalNewMessages, 1);
  assert.equal(snap.channelsWithNewMessages, 1);
  assert.equal(snap.lastMessageIds.c1, '300');
  assert.equal(snap.channels.find((c) => c.id === 'c2')?.skippedReason, 'no_access');
  assert.ok(pathsHit.includes('/channels/c1/messages?limit=100&after=250'));

  const digest = formatDigestMarkdown(snap);
  assert.match(digest, /# Discord Digest — TRIBUTE YRSK/);
  assert.match(digest, /## #general \(1\)/);
  assert.match(digest, /Chốt giá Rạp Đại Nam/);
  assert.match(digest, /Skipped \(no read access\): #private-mod/);
  assert.doesNotMatch(digest, /venue-quotes/); // quiet thread omitted from active digest

  const summary = formatSyncSummary(
    snap,
    { snapshotPath: 'out/discord-snapshot.json', digestPath: 'out/discord-digest.md', cursorPath: 'out/discord-cursor.json' },
    null,
  );
  assert.match(summary, /1 message\(s\) across 1 channel\(s\)/);
  assert.doesNotMatch(summary, /Chốt giá Rạp Đại Nam/); // stdout stays compact without message body spam

  // Safe empty digest & missing cursor handling
  const emptySnap = { ...snap, totalNewMessages: 0, channelsWithNewMessages: 0, channels: snap.channels.map((c) => ({ ...c, messageCount: 0, messages: [] })) };
  assert.match(formatDigestMarkdown(emptySnap), /_No new messages\._/);
  assert.equal(readCursor('A:\\definitely-nonexistent-outbox-path-yrsk', 'g1'), null);

  // --since mode filters out older messages while still seeding cursor with the newest seen snowflake
  const sinceReader: DiscordReader = {
    async get<T>(path: string): Promise<DiscordApiGetResult<T>> {
      if (path === '/guilds/g1') return { ok: true, status: 200, data: { id: 'g1', name: 'TRIBUTE YRSK' } as T };
      if (path === '/guilds/g1/channels') return { ok: true, status: 200, data: [{ id: 'c1', name: 'general', type: 0 }] as T };
      if (path === '/guilds/g1/threads/active') return { ok: true, status: 200, data: { threads: [] } as T };
      if (path.endsWith('/threads/archived/public?limit=100')) return { ok: true, status: 200, data: { threads: [], has_more: false } as T };
      if (path === '/channels/c1/messages?limit=100') {
        return {
          ok: true,
          status: 200,
          data: [{ id: '180', timestamp: '2026-12-01T08:00:00+00:00', content: 'old msg', author: { id: 'u1', username: 'dex' } }] as T,
        };
      }
      throw new Error(`unexpected GET ${path}`);
    },
  };
  const sinceSnap = await syncDiscordGuild(sinceReader, 'g1', {
    since: new Date('2026-12-03T10:00:00Z'),
    full: false,
    cursor: null,
    now: new Date('2026-12-04T10:00:00Z'),
  });
  assert.equal(sinceSnap.mode, 'since');
  assert.equal(sinceSnap.totalNewMessages, 0);
  assert.equal(sinceSnap.lastMessageIds.c1, '180');
});
