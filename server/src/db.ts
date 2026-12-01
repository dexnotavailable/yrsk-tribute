// The database: one SQLite file. Schema, connection settings and the transaction helper.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

// Each entry upgrades the schema by one version. Never edit an entry once it has run on real data;
// add a new one.
const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'buyer' CHECK (role IN ('buyer', 'door', 'admin')),
    name TEXT,
    phone TEXT,
    preview INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  -- Room for Google and Facebook login once the domain exists: one person, several ways in.
  CREATE TABLE auth_identities (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    provider TEXT NOT NULL CHECK (provider IN ('google', 'facebook')),
    provider_user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (provider, provider_user_id)
  );

  -- Only a hash of each login token is kept.
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  -- Copied from the venue file on every start. in_layout = 0 when the file no longer has the seat.
  CREATE TABLE seats (
    id TEXT PRIMARY KEY,
    level TEXT NOT NULL,
    block TEXT NOT NULL,
    row TEXT NOT NULL,
    number INTEGER NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL,
    zone TEXT,
    sort INTEGER NOT NULL,
    in_layout INTEGER NOT NULL DEFAULT 1,
    blocked INTEGER NOT NULL DEFAULT 0,
    blocked_reason TEXT
  );

  -- Copied from the tiers file on every start. data holds the tier as JSON.
  CREATE TABLE tiers (
    id TEXT PRIMARY KEY,
    sort INTEGER NOT NULL,
    data TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE orders (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('held', 'paid', 'expired', 'cancelled')),
    buyer_name TEXT NOT NULL,
    buyer_phone TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    total_vnd INTEGER NOT NULL,
    source TEXT,
    preview INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    hold_expires_at TEXT NOT NULL,
    paid_at TEXT,
    closed_at TEXT
  );
  CREATE INDEX orders_status ON orders(status, hold_expires_at);
  CREATE INDEX orders_user ON orders(user_id);

  -- One row per seat in an order. status: held (waiting for payment), valid (paid),
  -- released (hold ran out or order cancelled), cancelled (by staff).
  CREATE TABLE tickets (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    seat_id TEXT NOT NULL REFERENCES seats(id),
    tier_id TEXT NOT NULL REFERENCES tiers(id),
    price_vnd INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('held', 'valid', 'released', 'cancelled')),
    holder_name TEXT NOT NULL,
    code TEXT UNIQUE,
    issued_at TEXT,
    checked_in_at TEXT,
    checked_in_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL
  );
  CREATE INDEX tickets_order ON tickets(order_id);
  -- The rule that matters most: one seat is never in two live orders. The database refuses it,
  -- whatever the code above it does.
  CREATE UNIQUE INDEX one_live_ticket_per_seat ON tickets(seat_id) WHERE status IN ('held', 'valid');

  -- Every incoming transfer we have seen, once. sepay_id is SePay's transaction id: the duplicate check.
  CREATE TABLE payments (
    id INTEGER PRIMARY KEY,
    sepay_id TEXT NOT NULL UNIQUE,
    source TEXT NOT NULL CHECK (source IN ('poll', 'webhook', 'test')),
    amount_vnd INTEGER NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    code TEXT,
    bank_time TEXT,
    reference TEXT,
    received_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('matched', 'queued', 'dismissed')),
    reason TEXT,
    order_id INTEGER REFERENCES orders(id),
    resolved_at TEXT,
    resolved_by INTEGER REFERENCES users(id),
    resolution_note TEXT,
    preview INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX payments_status ON payments(status);

  CREATE TABLE scans (
    id INTEGER PRIMARY KEY,
    ticket_id INTEGER REFERENCES tickets(id),
    by_user INTEGER NOT NULL REFERENCES users(id),
    at TEXT NOT NULL,
    result TEXT NOT NULL
  );

  CREATE TABLE staff_log (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL,
    subject TEXT,
    details TEXT
  );

  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT
  );
  `,
];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    tx(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

const depth = new WeakMap<Db, number>();

/**
 * Runs fn inside a write transaction. BEGIN IMMEDIATE takes the write lock at the start, so
 * checks made inside fn cannot be overtaken by another connection. Nested calls become savepoints.
 */
export function tx<T>(db: Db, fn: () => T): T {
  const d = depth.get(db) ?? 0;
  const sp = `sp${d}`;
  db.exec(d === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
  depth.set(db, d + 1);
  try {
    const result = fn();
    db.exec(d === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return result;
  } catch (err) {
    db.exec(d === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw err;
  } finally {
    depth.set(db, d);
  }
}

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Error && /UNIQUE constraint failed/.test(err.message);
}
