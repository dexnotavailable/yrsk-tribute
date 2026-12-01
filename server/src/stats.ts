// The numbers for the bot and the money screen, and the front page's seats-sold bar.
import type { Core } from './core.ts';
import { iso } from './core.ts';
import { seatsTotal } from './venue.ts';
import { activeTiers } from './tiers.ts';
import { sweepExpired } from './orders.ts';

const one = <T>(core: Core, sql: string, ...p: (string | number)[]) => core.db.prepare(sql).get(...p) as T;

export function progress(core: Core) {
  const sold = one<{ n: number }>(core, `SELECT COUNT(*) AS n FROM tickets WHERE status = 'valid'`).n;
  return { seatsTotal: seatsTotal(core.db), ticketsSold: sold, preview: core.settings.PREVIEW_MODE };
}

export function stats(core: Core) {
  sweepExpired(core);
  const db = core.db;
  const total = seatsTotal(db);
  const tiers = activeTiers(db);
  const opens = tiers.map((t) => Date.parse(t.saleStartsAt)).filter(Number.isFinite);
  const byTier = db.prepare(`SELECT tier_id AS id, COUNT(*) AS sold, SUM(price_vnd) AS valueVnd
    FROM tickets WHERE status = 'valid' GROUP BY tier_id ORDER BY tier_id`).all();
  // Vietnam dates: UTC + 7 hours.
  const byDay = db.prepare(`SELECT date(o.paid_at, '+7 hours') AS date, COUNT(*) AS sold, SUM(t.price_vnd) AS valueVnd
    FROM tickets t JOIN orders o ON o.id = t.order_id WHERE t.status = 'valid' GROUP BY 1 ORDER BY 1`).all();
  const bySource = db.prepare(`SELECT o.source AS source, COUNT(*) AS sold
    FROM tickets t JOIN orders o ON o.id = t.order_id WHERE t.status = 'valid' GROUP BY o.source ORDER BY sold DESC`).all();
  return {
    preview: core.settings.PREVIEW_MODE,
    showDate: core.settings.SHOW_DATE,
    salesOpen: opens.length ? iso(new Date(Math.min(...opens))) : null,
    seatsTotal: total,
    targetTickets: core.settings.TARGET_TICKETS ?? total,
    ticketsSold: one<{ n: number }>(core, `SELECT COUNT(*) AS n FROM tickets WHERE status = 'valid'`).n,
    ticketsHeld: one<{ n: number }>(core, `SELECT COUNT(*) AS n FROM tickets WHERE status = 'held'`).n,
    moneyInVnd: one<{ n: number | null }>(core, `SELECT SUM(amount_vnd) AS n FROM payments WHERE status = 'matched'`).n ?? 0,
    byTier, byDay, bySource,
    queuedPayments: one<{ n: number }>(core, `SELECT COUNT(*) AS n FROM payments WHERE status = 'queued'`).n,
  };
}
