// Puts the server together: database, venue, tiers, routes, the SePay pull and the hold sweeper.
import { createServer, type Server } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openDb } from './db.ts';
import { ApiError, consoleLogger, realClock, type Clock, type Core, type Logger } from './core.ts';
import { allowedOrigins, serverPath, type Settings } from './settings.ts';
import { createHandler, type Route } from './http.ts';
import { readSecret as defaultReadSecret, type SecretReader } from './secrets.ts';
import { loadVenue, syncSeats, hall, type Layout } from './venue.ts';
import { loadTiersFile, syncTiers, listTiers } from './tiers.ts';
import { LoginLimiter, register, login, endSession, updateMe, resolveSession } from './accounts.ts';
import { createOrder, orderForCaller, cancelOrder, orderView, orderViews, sweepExpired, type OrderRow } from './orders.ts';
import { listPayments, resolvePayment, testPay, fakePayment } from './payments.ts';
import { myTickets, renameTicket, checkIn, searchTickets } from './tickets.ts';
import { progress, stats } from './stats.ts';
import { SepayPoller, verifySepaySignature, ingestWebhook, type FetchFn } from './sepay.ts';

export const VERSION = '0.1.0';

export interface AppOptions {
  settings: Settings;
  clock?: Clock;
  log?: Logger;
  fetch?: FetchFn;
  readSecret?: SecretReader;
}

export interface App {
  core: Core;
  routes: Route[];
  layout: Layout;
  poller: SepayPoller;
  server: Server;
  /** Loads the secrets the server needs (the bot's key). */
  init(): Promise<void>;
  listen(port?: number, host?: string): Promise<number>;
  startJobs(): void;
  close(): Promise<void>;
}

const intParam = (v: string, field: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, 'bad_request', `${field} must be a number`, { field });
  return n;
};

export function createApp(opts: AppOptions): App {
  const settings = opts.settings;
  const log = opts.log ?? consoleLogger;
  const clock = opts.clock ?? realClock(settings);
  const db = openDb(settings.DATABASE_PATH === ':memory:' ? ':memory:' : serverPath(settings.DATABASE_PATH));
  const core: Core = { db, settings, clock, log };

  const venue = loadVenue(serverPath(settings.VENUE_FILE));
  syncSeats(db, venue.seats);
  syncTiers(db, loadTiersFile(serverPath(settings.TIERS_FILE)));

  const readSecret = opts.readSecret ?? defaultReadSecret;
  const secretCache = new Map<string, Promise<string | null>>();
  const getSecret = (ref: string) => {
    let p = secretCache.get(ref);
    if (!p) {
      p = readSecret(ref).catch((err) => { secretCache.delete(ref); throw err; });
      secretCache.set(ref, p);
    }
    return p;
  };

  let botKeyHash: Buffer | null = null;
  const isBotKey = (token: string) => {
    if (!botKeyHash || token.startsWith('s_')) return false;
    return timingSafeEqual(createHash('sha256').update(token).digest(), botKeyHash);
  };

  const limiter = new LoginLimiter(() => Date.now());
  const poller = new SepayPoller(core, opts.fetch ?? fetch, async () =>
    settings.SEPAY_API_TOKEN_REF ? getSecret(settings.SEPAY_API_TOKEN_REF) : null);

  const notYet = (what: string): Route['handler'] => () => {
    throw new ApiError(501, 'not_yet', `${what} login waits for the domain`);
  };
  const ordersOf = (sql: string, ...p: (string | number)[]) => orderViews(core, db.prepare(sql).all(...p) as unknown as OrderRow[]);

  const routes: Route[] = [
    // --- everyone ---
    { method: 'GET', path: '/health', access: 'public', handler: () => ({
      body: { ok: true, preview: settings.PREVIEW_MODE, now: clock.now().toISOString(), version: VERSION, sepay: poller.status },
    }) },
    { method: 'GET', path: '/tiers', access: 'public', handler: () => {
      sweepExpired(core);
      return { body: { tiers: listTiers(db, clock.now()) } };
    } },
    { method: 'GET', path: '/hall', access: 'public', handler: (c) => {
      sweepExpired(core);
      return { body: hall(core, venue.layout, c.user?.id ?? null) };
    } },
    { method: 'GET', path: '/progress', access: 'public', handler: () => ({ body: progress(core) }) },

    // --- accounts ---
    { method: 'POST', path: '/auth/register', access: 'public', handler: async (c) => ({ status: 201, body: await register(core, c.body) }) },
    { method: 'POST', path: '/auth/login', access: 'public', handler: async (c) => ({ body: await login(core, limiter, c.ip, c.body) }) },
    { method: 'POST', path: '/auth/logout', access: 'user', handler: (c) => {
      endSession(core, c.token!);
      return { body: { ok: true } };
    } },
    { method: 'GET', path: '/auth/google/start', access: 'public', handler: notYet('Google') },
    { method: 'GET', path: '/auth/facebook/start', access: 'public', handler: notYet('Facebook') },
    { method: 'GET', path: '/me', access: 'user', handler: (c) => ({ body: { user: c.user } }) },
    { method: 'PATCH', path: '/me', access: 'user', handler: (c) => ({ body: { user: updateMe(core, c.user!.id, c.body) } }) },

    // --- booking ---
    { method: 'POST', path: '/orders', access: 'user', handler: (c) => {
      const order = createOrder(core, c.user!, c.body);
      poller.nudge();
      return { status: 201, body: { order: orderView(core, order) } };
    } },
    { method: 'GET', path: '/orders/:code', access: 'user', handler: (c) => ({ body: { order: orderView(core, orderForCaller(core, c.user!, c.params.code)) } }) },
    { method: 'POST', path: '/orders/:code/cancel', access: 'user', handler: (c) => ({ body: { order: orderView(core, cancelOrder(core, c.user!, c.params.code)) } }) },
    { method: 'POST', path: '/orders/:code/test-pay', access: 'user', previewOnly: true, handler: (c) => ({ body: { order: testPay(core, c.user!, c.params.code) } }) },
    { method: 'GET', path: '/me/orders', access: 'user', handler: (c) => {
      sweepExpired(core);
      return { body: { orders: ordersOf('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC', c.user!.id) } };
    } },
    { method: 'GET', path: '/me/tickets', access: 'user', handler: async (c) => ({ body: { tickets: await myTickets(core, c.user!.id) } }) },
    { method: 'PATCH', path: '/tickets/:id', access: 'user', handler: async (c) => ({ body: { ticket: await renameTicket(core, c.user!, intParam(c.params.id, 'id'), c.body) } }) },

    // --- staff ---
    { method: 'POST', path: '/staff/checkin', access: ['door', 'admin'], handler: (c) => checkIn(core, c.user!, c.body) },
    { method: 'GET', path: '/staff/tickets/search', access: ['door', 'admin'], handler: (c) => ({ body: { tickets: searchTickets(core, c.query.get('q')) } }) },
    { method: 'GET', path: '/staff/orders', access: ['admin'], handler: (c) => {
      sweepExpired(core);
      const status = c.query.get('status');
      const q = (c.query.get('q') ?? '').trim();
      const where: string[] = [];
      const p: string[] = [];
      if (status) {
        if (!['held', 'paid', 'expired', 'cancelled'].includes(status)) throw new ApiError(400, 'bad_request', 'Unknown status', { field: 'status' });
        where.push('status = ?'); p.push(status);
      }
      if (q) {
        const like = `%${q.replace(/[\\%_]/g, (ch) => '\\' + ch)}%`;
        where.push(`(code LIKE ? ESCAPE '\\' OR buyer_name LIKE ? ESCAPE '\\' OR buyer_phone LIKE ? ESCAPE '\\' OR buyer_email LIKE ? ESCAPE '\\')`);
        p.push(like, like, like, like);
      }
      return { body: { orders: ordersOf(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 200`, ...p) } };
    } },
    { method: 'GET', path: '/staff/payments', access: ['admin'], handler: (c) => ({ body: { payments: listPayments(core, c.query.get('status')) } }) },
    { method: 'POST', path: '/staff/payments/:id/resolve', access: ['admin'], handler: (c) => ({ body: resolvePayment(core, c.user!, intParam(c.params.id, 'id'), c.body) }) },
    { method: 'POST', path: '/preview/fake-payment', access: ['admin'], previewOnly: true, handler: (c) => ({ body: fakePayment(core, c.body) }) },
    { method: 'GET', path: '/stats', access: 'stats', handler: () => ({ body: stats(core) }) },

    // --- SePay calls us (registered once the domain exists) ---
    { method: 'POST', path: '/webhooks/sepay', access: 'public', raw: true, handler: async (c) => {
      const ref = settings.SEPAY_WEBHOOK_KEY_REF;
      const key = ref ? await getSecret(ref) : null;
      if (!key) throw new ApiError(503, 'not_configured', 'SEPAY_WEBHOOK_KEY_REF is not set up');
      const ok = verifySepaySignature(key, c.headers['x-sepay-timestamp'] as string | undefined,
        c.headers['x-sepay-signature'] as string | undefined, c.rawBody);
      if (!ok) throw new ApiError(401, 'bad_signature', 'Signature or timestamp does not check out');
      let body: unknown;
      try { body = JSON.parse(c.rawBody.toString('utf8')); } catch { throw new ApiError(400, 'bad_request', 'Body is not valid JSON'); }
      ingestWebhook(core, body);
      return { status: 200, body: { success: true } };
    } },
  ];

  const handler = createHandler({
    routes,
    preview: () => settings.PREVIEW_MODE,
    allowedOrigins: allowedOrigins(settings),
    resolveUser: (token) => resolveSession(core, token),
    isBotKey,
    log,
  });
  const server = createServer((req, res) => void handler(req, res));
  let sweeper: NodeJS.Timeout | null = null;

  return {
    core, routes, layout: venue.layout, poller, server,
    async init() {
      if (settings.BOT_API_KEY_REF) {
        try {
          const key = await getSecret(settings.BOT_API_KEY_REF);
          botKeyHash = key ? createHash('sha256').update(key).digest() : null;
          if (!key) log.info(`No bot key at ${settings.BOT_API_KEY_REF} yet; GET /stats opens to admins only`);
        } catch (err) {
          log.warn(`Could not read the bot key: ${(err as Error).message}`);
        }
      }
    },
    listen(port = settings.PORT, host = settings.HOST) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => resolve((server.address() as AddressInfo).port));
      });
    },
    startJobs() {
      sweeper = setInterval(() => {
        try { sweepExpired(core); } catch (err) { log.error('Hold sweep failed', err); }
      }, 15_000);
      sweeper.unref();
      if (settings.SEPAY_POLLING) poller.start();
    },
    async close() {
      if (sweeper) clearInterval(sweeper);
      poller.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections?.();
      db.close();
    },
  };
}
