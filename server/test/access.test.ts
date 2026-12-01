import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type TestServer } from './helpers.ts';

// Walks the real route list, so a staff call added later is covered without editing this test.
describe('staff-only calls', () => {
  let s: TestServer;
  let buyer: string, door: string;
  const BOT_KEY = 'k_test_bot_key_0123456789abcdef';
  before(async () => {
    s = await startServer({ secrets: { 'wincred://test-bot-key': BOT_KEY } });
    buyer = (await s.user('buyer@example.test')).token;
    door = (await s.user('door@example.test', 'door')).token;
  });
  after(async () => { await s.close(); });

  const fill = (path: string) => path.replace(/:[a-z]+/g, '1');

  test('every staff-only call refuses a buyer, and refuses nobody-logged-in', async () => {
    const staffRoutes = s.app.routes.filter((r) => r.access === 'stats' || (Array.isArray(r.access) && !r.access.includes('buyer')));
    assert.ok(staffRoutes.length >= 7, `found ${staffRoutes.length} staff routes`);
    for (const r of staffRoutes) {
      const asBuyer = await s.api(r.method, fill(r.path), { token: buyer, body: r.method === 'GET' ? undefined : {} });
      assert.equal(asBuyer.status, 403, `${r.method} ${r.path} as buyer`);
      assert.equal(asBuyer.body.error.code, 'not_allowed');
      const anon = await s.api(r.method, fill(r.path), { body: r.method === 'GET' ? undefined : {} });
      assert.equal(anon.status, 401, `${r.method} ${r.path} with no login`);
    }
  });

  test('door staff can scan and search but nothing admin-only', async () => {
    for (const r of s.app.routes.filter((x) => Array.isArray(x.access) && !x.access.includes('buyer'))) {
      const res = await s.api(r.method, fill(r.path), { token: door, body: r.method === 'GET' ? undefined : {} });
      if ((r.access as string[]).includes('door')) assert.notEqual(res.status, 403, `${r.method} ${r.path} as door`);
      else assert.equal(res.status, 403, `${r.method} ${r.path} as door`);
    }
    assert.equal((await s.api('GET', '/stats', { token: door })).status, 403);
  });

  test("the bot's key opens GET /stats and nothing else", async () => {
    assert.equal((await s.api('GET', '/stats', { token: BOT_KEY })).status, 200);
    assert.equal((await s.api('GET', '/stats', { token: 'k_wrong' })).status, 401);
    assert.equal((await s.api('GET', '/staff/payments', { token: BOT_KEY })).status, 401);
    assert.equal((await s.api('GET', '/me', { token: BOT_KEY })).status, 401);
  });
});
