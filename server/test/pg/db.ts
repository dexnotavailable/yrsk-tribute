// What the tests use to talk to the local Postgres: a fresh database per test file (a copy of the
// migrated template), and calls made the way Supabase's Data API makes them: as anon, as a logged-in
// user (role authenticated plus JWT claims), or as the service role.
import pg from 'pg';
import { randomBytes } from 'node:crypto';

export interface TestUser { id: string; email: string }
export type Caller = TestUser | null | 'service';

/** An error from a database function, shaped like what the site receives from Supabase. */
export class DbError extends Error {
  status: number | null;
  code: string;
  details: any;
  sqlstate: string;
  constructor(e: any) {
    super(e.detail || e.message);
    this.sqlstate = e.code;
    const m = /^PT(\d{3})$/.exec(e.code ?? '');
    this.status = m ? Number(m[1]) : null;
    this.code = m ? e.message : e.code;
    try { this.details = e.hint ? JSON.parse(e.hint) : {}; } catch { this.details = {}; }
  }
}

export interface TestDb {
  name: string;
  pool: pg.Pool;
  /** As the database owner, for setting up and looking inside. */
  sql<T = any>(text: string, params?: unknown[]): Promise<T[]>;
  /** A database function, called as a client would call it. */
  call<T = any>(who: Caller, fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Any SQL run as a client role, to test row-level security and grants. */
  asRole<T = any>(who: Caller, text: string, params?: unknown[]): Promise<T[]>;
  user(email: string, role?: 'door' | 'admin' | 'stats' | 'marketing'): Promise<TestUser>;
  setClock(isoTime: string): Promise<void>;
  advanceMinutes(m: number): Promise<void>;
  close(): Promise<void>;
}

export async function freshDb(): Promise<TestDb> {
  const conf = JSON.parse(process.env.YRSK_PG ?? 'null');
  if (!conf) throw new Error('Run the tests with npm test, which starts the local Postgres first');
  const base = { host: '127.0.0.1', port: conf.port, user: 'postgres', password: conf.password };
  const name = 't_' + randomBytes(6).toString('hex');
  const admin = new pg.Client({ ...base, database: 'postgres' });
  await admin.connect();
  await admin.query(`create database ${name} template yrsk_template`);
  await admin.end();
  const pool = new pg.Pool({ ...base, database: name, max: 12 });

  const sql: TestDb['sql'] = async (text, params) => (await pool.query(text, params as any[])).rows;

  const asRole: TestDb['asRole'] = async (who, text, params) => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      if (who === 'service') {
        await client.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`);
        await client.query('set local role service_role');
      } else if (who) {
        await client.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who.id, role: 'authenticated', email: who.email })]);
        await client.query('set local role authenticated');
      } else {
        await client.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
        await client.query('set local role anon');
      }
      const r = await client.query(text, params as any[]);
      await client.query('commit');
      return r.rows;
    } catch (e) {
      await client.query('rollback').catch(() => {});
      throw new DbError(e);
    } finally {
      client.release();
    }
  };

  const call: TestDb['call'] = async (who, fn, args = {}) => {
    const names = Object.keys(args);
    const values = names.map((n) => { const v = args[n]; return v !== null && typeof v === 'object' ? JSON.stringify(v) : v; });
    const rows = await asRole(who, `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, values);
    return rows[0]?.r;
  };

  return {
    name, pool, sql, call, asRole,
    async user(email, role) {
      const [u] = await sql<{ id: string }>('insert into auth.users (email) values ($1) returning id', [email]);
      if (role) await sql('insert into public.staff (user_id, role) values ($1, $2)', [u.id, role]);
      return { id: u.id, email };
    },
    async setClock(isoTime) { await sql(`update public.settings set clock_offset = $1::timestamptz - now()`, [isoTime]); },
    async advanceMinutes(m) { await sql(`update public.settings set clock_offset = clock_offset + make_interval(mins => $1)`, [m]); },
    async close() {
      await pool.end();
      const a = new pg.Client({ ...base, database: 'postgres' });
      await a.connect();
      await a.query(`drop database if exists ${name} with (force)`);
      await a.end();
    },
  };
}

/** Expects a database function to refuse with this code. Answers the error. */
export async function refused(p: Promise<unknown>, code: string): Promise<DbError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DbError && e.code === code) return e;
    throw new Error(`expected ${code}, got ${e instanceof DbError ? `${e.code} (${e.message})` : e}`);
  }
  throw new Error(`expected ${code}, but it succeeded`);
}

export const BUYER = { name: 'Test Buyer', phone: '0912345678', email: 'buyer@example.test' };

/** The test set-up the Node suite used: small tiers so sell-outs are quick, and the clock at 21:00 on 8 Feb 2027. */
export async function smallTiers(db: TestDb, now = '2027-02-08T14:00:00.000Z') {
  await db.sql(`update public.tiers set quantity = 3 where id = 'early-bird'`);
  await db.sql(`update public.tiers set quantity = 2 where id = 'vip'`);
  await db.setClock(now);
}
