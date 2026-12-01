// Starts one local Postgres 17 for the whole test run (embedded-postgres, no Docker), applies the
// Supabase stand-ins and every migration into a template database, and tells the test files where
// it is. Each test file then works on its own copy (see db.ts). Nothing here touches the hosted project.
// The data folder lives in the temp folder and is removed by embedded-postgres itself on stop
// (persistent: false).
import EmbeddedPostgres from 'embedded-postgres';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';

const here = dirname(fileURLToPath(import.meta.url));
let pg: EmbeddedPostgres | null = null;

const freePort = () => new Promise<number>((res, rej) => {
  const s = createServer();
  s.once('error', rej);
  s.listen(0, '127.0.0.1', () => { const p = (s.address() as { port: number }).port; s.close(() => res(p)); });
});

export async function globalSetup() {
  const dir = mkdtempSync(join(tmpdir(), 'yrsk-pg-'));
  const port = await freePort();
  const password = randomBytes(12).toString('hex'); // throwaway, for this local test server only
  pg = new EmbeddedPostgres({ databaseDir: dir, user: 'postgres', password, port, persistent: false, initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {} });
  await pg.initialise();
  await pg.start();
  const admin = pg.getPgClient();
  await admin.connect();
  await admin.query('create database yrsk_template');
  await admin.end();
  const c = pg.getPgClient('yrsk_template');
  await c.connect();
  await c.query(readFileSync(join(here, 'supabase-stub.sql'), 'utf8'));
  const migrations = resolve(here, '../../supabase/migrations');
  for (const f of readdirSync(migrations).filter((x) => x.endsWith('.sql')).sort()) {
    try {
      await c.query(readFileSync(join(migrations, f), 'utf8'));
    } catch (err) {
      await c.end();
      await pg.stop();
      throw new Error(`Migration ${f} failed: ${(err as Error).message}`);
    }
  }
  await c.end();
  process.env.YRSK_PG = JSON.stringify({ port, password });
}

export async function globalTeardown() {
  await pg?.stop();
}
