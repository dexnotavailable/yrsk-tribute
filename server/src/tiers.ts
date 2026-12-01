// Tiers: a list in config/tiers.json, copied into the database on start. Whether a tier is on sale,
// its price today and how many are left are worked out here from the clock and the live tickets.
import { readFileSync } from 'node:fs';
import { tx, type Db } from './db.ts';
import { iso } from './core.ts';

export interface Text { vi: string; en: string }
export interface PriceStep { from: string; priceVnd: number }

export interface Tier {
  id: string;
  name: Text;
  perks: { vi: string[]; en: string[] };
  vip: boolean;
  /** How many exist. null: no cap of its own, limited by seats. */
  quantity: number | null;
  saleStartsAt: string;
  saleEndsAt: string | null;
  /** Opens only once this other tier is sold out or ended. */
  opensAfter: string | null;
  priceSteps: PriceStep[];
  source?: string;
}

export type TierStatus = 'not_yet' | 'on_sale' | 'sold_out' | 'ended';

export interface TierState {
  status: TierStatus;
  priceVnd: number;
  nextPrice: { priceVnd: number; from: string } | null;
  left: number | null;
}

export function loadTiersFile(file: string): Tier[] {
  const list = JSON.parse(readFileSync(file, 'utf8')) as Tier[];
  const ids = new Set<string>();
  for (const t of list) {
    if (!/^[a-z0-9-]+$/.test(t.id) || ids.has(t.id)) throw new Error(`Tier id "${t.id}" is missing, repeated or not lower-case-with-dashes`);
    ids.add(t.id);
    if (!t.priceSteps?.length) throw new Error(`Tier ${t.id} needs at least one price step`);
    for (const s of t.priceSteps) {
      if (Number.isNaN(Date.parse(s.from)) || !Number.isInteger(s.priceVnd) || s.priceVnd < 0) throw new Error(`Tier ${t.id} has a bad price step`);
    }
    if (Number.isNaN(Date.parse(t.saleStartsAt))) throw new Error(`Tier ${t.id} needs saleStartsAt`);
    if (t.saleEndsAt && Number.isNaN(Date.parse(t.saleEndsAt))) throw new Error(`Tier ${t.id} has a bad saleEndsAt`);
    if (t.quantity !== null && !(Number.isInteger(t.quantity) && t.quantity >= 0)) throw new Error(`Tier ${t.id} has a bad quantity`);
  }
  for (const t of list) if (t.opensAfter && !ids.has(t.opensAfter)) throw new Error(`Tier ${t.id} opens after unknown tier ${t.opensAfter}`);
  return list;
}

/** Copies the tiers file into the database. Tiers no longer in the file are switched off, never deleted. */
export function syncTiers(db: Db, tiers: Tier[]): void {
  tx(db, () => {
    db.exec('UPDATE tiers SET active = 0');
    const upsert = db.prepare(`INSERT INTO tiers (id, sort, data, active) VALUES (?, ?, ?, 1)
      ON CONFLICT(id) DO UPDATE SET sort = excluded.sort, data = excluded.data, active = 1`);
    tiers.forEach((t, i) => upsert.run(t.id, i, JSON.stringify(t)));
  });
}

export function activeTiers(db: Db): Tier[] {
  const rows = db.prepare('SELECT data FROM tiers WHERE active = 1 ORDER BY sort').all() as { data: string }[];
  return rows.map((r) => JSON.parse(r.data));
}

/** Live tickets (held or paid) per tier. */
export function liveCounts(db: Db): Map<string, number> {
  const rows = db.prepare(`SELECT tier_id, COUNT(*) AS n FROM tickets WHERE status IN ('held', 'valid') GROUP BY tier_id`).all() as { tier_id: string; n: number }[];
  return new Map(rows.map((r) => [r.tier_id, r.n]));
}

export function tierStates(tiers: Tier[], now: Date, live: Map<string, number>): Map<string, TierState> {
  const byId = new Map(tiers.map((t) => [t.id, t]));
  const out = new Map<string, TierState>();
  const t0 = now.getTime();

  const statusOf = (t: Tier, seen: Set<string>): TierStatus => {
    const left = t.quantity === null ? null : Math.max(0, t.quantity - (live.get(t.id) ?? 0));
    if (t.saleEndsAt && t0 >= Date.parse(t.saleEndsAt)) return 'ended';
    if (left === 0) return 'sold_out';
    if (t0 < Date.parse(t.saleStartsAt)) return 'not_yet';
    if (t.opensAfter && !seen.has(t.opensAfter)) {
      const before = byId.get(t.opensAfter);
      if (before) {
        const s = statusOf(before, new Set([...seen, t.id]));
        if (s === 'on_sale' || s === 'not_yet') return 'not_yet';
      }
    }
    return 'on_sale';
  };

  for (const t of tiers) {
    const steps = [...t.priceSteps].sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
    const current = [...steps].reverse().find((s) => Date.parse(s.from) <= t0) ?? steps[0];
    const next = steps.find((s) => Date.parse(s.from) > t0);
    out.set(t.id, {
      status: statusOf(t, new Set([t.id])),
      priceVnd: current.priceVnd,
      nextPrice: next ? { priceVnd: next.priceVnd, from: iso(new Date(next.from)) } : null,
      left: t.quantity === null ? null : Math.max(0, t.quantity - (live.get(t.id) ?? 0)),
    });
  }
  return out;
}

export function tierView(t: Tier) {
  return { id: t.id, name: t.name, vip: t.vip };
}

export function listTiers(db: Db, now: Date) {
  const tiers = activeTiers(db);
  const states = tierStates(tiers, now, liveCounts(db));
  return tiers.map((t) => {
    const s = states.get(t.id)!;
    return {
      id: t.id, name: t.name, perks: t.perks, vip: t.vip,
      status: s.status, priceVnd: s.priceVnd, nextPrice: s.nextPrice,
      quantity: t.quantity, left: s.left,
      saleStartsAt: iso(new Date(t.saleStartsAt)),
      saleEndsAt: t.saleEndsAt ? iso(new Date(t.saleEndsAt)) : null,
      opensAfter: t.opensAfter,
    };
  });
}
