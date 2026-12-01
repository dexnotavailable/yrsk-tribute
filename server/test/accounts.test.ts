import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type TestServer } from './helpers.ts';

describe('accounts', () => {
  let s: TestServer;
  before(async () => { s = await startServer(); });
  after(async () => { await s.close(); });

  test('register, me, logout, login', async () => {
    const r = await s.api('POST', '/auth/register', { body: { email: ' Lan@Example.TEST ', password: 'password123', name: 'Lan' } });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.email, 'lan@example.test');
    assert.equal(r.body.user.role, 'buyer');
    assert.match(r.body.token, /^s_/);
    const stored = s.app.core.db.prepare('SELECT password_hash FROM users WHERE email = ?').get('lan@example.test') as { password_hash: string };
    assert.match(stored.password_hash, /^scrypt:/, 'passwords are stored hashed');

    assert.equal((await s.api('GET', '/me', { token: r.body.token })).body.user.name, 'Lan');
    assert.equal((await s.api('PATCH', '/me', { token: r.body.token, body: { phone: '091 234 5678' } })).body.user.phone, '0912345678');
    assert.equal((await s.api('POST', '/auth/logout', { token: r.body.token })).status, 200);
    assert.equal((await s.api('GET', '/me', { token: r.body.token })).status, 401, 'token is dead after logout');

    const l = await s.api('POST', '/auth/login', { body: { email: 'lan@example.test', password: 'password123' } });
    assert.equal(l.status, 200);
    assert.equal((await s.api('GET', '/me', { token: l.body.token })).status, 200);
  });

  test('refusals: taken email, short password, wrong login, no token', async () => {
    await s.user('taken@example.test');
    assert.equal((await s.api('POST', '/auth/register', { body: { email: 'taken@example.test', password: 'password123' } })).body.error.code, 'email_taken');
    assert.equal((await s.api('POST', '/auth/register', { body: { email: 'x@example.test', password: 'short' } })).body.error.details.field, 'password');
    const wrongPw = await s.api('POST', '/auth/login', { body: { email: 'taken@example.test', password: 'nope-nope' } });
    const noUser = await s.api('POST', '/auth/login', { body: { email: 'ghost@example.test', password: 'nope-nope' } });
    assert.equal(wrongPw.status, 401);
    assert.deepEqual(wrongPw.body, noUser.body, 'same answer whether the email exists or not');
    assert.equal((await s.api('GET', '/me')).body.error.code, 'login_needed');
    assert.equal((await s.api('GET', '/me', { token: 's_madeup' })).status, 401);
  });

  test('failed logins are limited: 10 in 15 minutes', async () => {
    await s.user('target@example.test');
    for (let i = 0; i < 10; i++) {
      assert.equal((await s.api('POST', '/auth/login', { body: { email: 'target@example.test', password: 'wrong-wrong' } })).status, 401);
    }
    const limited = await s.api('POST', '/auth/login', { body: { email: 'target@example.test', password: 'password123' } });
    assert.equal(limited.status, 429, 'even the right password waits');
    assert.ok(limited.body.error.details.retryAfterSeconds > 0);
  });

  test('Google and Facebook wait for the domain', async () => {
    assert.equal((await s.api('GET', '/auth/google/start')).body.error.code, 'not_yet');
    assert.equal((await s.api('GET', '/auth/facebook/start')).status, 501);
  });

  test('preview-only calls do not exist outside preview', async () => {
    const live = await startServer({ settings: { PREVIEW_MODE: false } });
    try {
      const admin = await live.user('admin@example.test', 'admin');
      assert.equal((await live.api('POST', '/preview/fake-payment', { token: admin.token, body: { amountVnd: 1000 } })).status, 404);
      assert.equal((await live.api('POST', '/orders/YT000000/test-pay', { token: admin.token })).status, 404);
      assert.equal((await live.api('GET', '/health')).body.preview, false);
    } finally { await live.close(); }
  });
});
