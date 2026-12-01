// Accounts: email and password, login tokens, roles. Google and Facebook slot in through
// auth_identities once the domain exists.
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { ApiError, badRequest, iso, type Core } from './core.ts';
import type { AuthUser, Role } from './http.ts';

const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scryptAsync(password: string, salt: Buffer, N: number, r: number, p: number, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, keylen, { N, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))));
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT.N, SCRYPT.r, SCRYPT.p, SCRYPT.keylen);
  return `scrypt:${SCRYPT.N}:${SCRYPT.r}:${SCRYPT.p}:${salt.toString('base64')}:${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, N, r, p, salt, hash] = stored.split(':');
  if (kind !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const key = await scryptAsync(password, Buffer.from(salt, 'base64'), Number(N), Number(r), Number(p), expected.length);
  return timingSafeEqual(key, expected);
}

// Used when the email is unknown, so a wrong email takes as long as a wrong password.
const DUMMY_HASH = 'scrypt:16384:8:1:AAAAAAAAAAAAAAAAAAAAAA==:' + Buffer.alloc(64).toString('base64');

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

interface UserRow {
  id: number; email: string; password_hash: string | null; role: Role;
  name: string | null; phone: string | null; created_at: string;
}

export function toUser(row: UserRow): AuthUser {
  return { id: row.id, email: row.email, role: row.role, name: row.name, phone: row.phone, createdAt: row.created_at };
}

export function getUser(core: Core, id: number): AuthUser | null {
  const row = core.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
  return row ? toUser(row) : null;
}

// --- checking what people type ---

export function cleanEmail(v: unknown): string {
  if (typeof v !== 'string') throw badRequest('Email is required', 'email');
  const email = v.trim().toLowerCase();
  if (email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Email does not look right', 'email');
  return email;
}

export function cleanName(v: unknown, field = 'name'): string {
  if (typeof v !== 'string' || !v.trim()) throw badRequest('Name is required', field);
  const name = v.trim().replace(/\s+/g, ' ');
  if (name.length > 60) throw badRequest('Name is at most 60 characters', field);
  return name;
}

export function cleanPhone(v: unknown, field = 'phone'): string {
  if (typeof v !== 'string') throw badRequest('Phone is required', field);
  const phone = v.replace(/[\s.()-]/g, '');
  if (!/^\+?\d{9,12}$/.test(phone)) throw badRequest('Phone does not look right', field);
  return phone;
}

function cleanPassword(v: unknown): string {
  if (typeof v !== 'string' || v.length < 8) throw badRequest('Password must be at least 8 characters', 'password');
  if (v.length > 200) throw badRequest('Password is too long', 'password');
  return v;
}

// --- sessions ---

export function createSession(core: Core, userId: number): string {
  const token = 's_' + randomBytes(32).toString('base64url');
  const now = core.clock.now();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400_000);
  core.db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256(token), userId, iso(now), iso(expires));
  return token;
}

export function resolveSession(core: Core, token: string): AuthUser | null {
  if (!token.startsWith('s_')) return null;
  const row = core.db.prepare(
    `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`,
  ).get(sha256(token), iso(core.clock.now())) as UserRow | undefined;
  return row ? toUser(row) : null;
}

export function endSession(core: Core, token: string): void {
  core.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

// --- failed-login limit: 10 failures for one email from one address in 15 minutes ---

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 10;

export class LoginLimiter {
  private failures = new Map<string, number[]>();
  private nowMs: () => number;
  constructor(nowMs: () => number) {
    this.nowMs = nowMs;
  }
  private recent(key: string): number[] {
    const cutoff = this.nowMs() - WINDOW_MS;
    const list = (this.failures.get(key) ?? []).filter((t) => t > cutoff);
    this.failures.set(key, list);
    return list;
  }
  check(key: string): void {
    const list = this.recent(key);
    if (list.length >= MAX_FAILURES) {
      const retryAfterSeconds = Math.ceil((list[0] + WINDOW_MS - this.nowMs()) / 1000);
      throw new ApiError(429, 'too_many_attempts', 'Too many failed logins; wait and try again', { retryAfterSeconds });
    }
  }
  fail(key: string): void {
    this.recent(key).push(this.nowMs());
  }
  clear(key: string): void {
    this.failures.delete(key);
  }
}

// --- the account calls ---

export async function register(core: Core, body: any): Promise<{ token: string; user: AuthUser }> {
  const email = cleanEmail(body.email);
  const password = cleanPassword(body.password);
  const name = body.name == null || body.name === '' ? null : cleanName(body.name);
  const phone = body.phone == null || body.phone === '' ? null : cleanPhone(body.phone);
  const hash = await hashPassword(password);
  const exists = core.db.prepare('SELECT 1 FROM users WHERE email = ?').get(email);
  if (exists) throw new ApiError(409, 'email_taken', 'That email already has an account');
  const r = core.db.prepare(
    'INSERT INTO users (email, password_hash, role, name, phone, preview, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(email, hash, 'buyer', name, phone, core.settings.PREVIEW_MODE ? 1 : 0, iso(core.clock.now()));
  const id = Number(r.lastInsertRowid);
  return { token: createSession(core, id), user: getUser(core, id)! };
}

export async function login(core: Core, limiter: LoginLimiter, ip: string, body: any): Promise<{ token: string; user: AuthUser }> {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const key = `${ip}|${email}`;
  limiter.check(key);
  const row = core.db.prepare('SELECT * FROM users WHERE email = ?').get(email) as UserRow | undefined;
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !row.password_hash || !ok) {
    limiter.fail(key);
    throw new ApiError(401, 'wrong_login', 'Email or password is wrong');
  }
  limiter.clear(key);
  return { token: createSession(core, row.id), user: toUser(row) };
}

export function updateMe(core: Core, userId: number, body: any): AuthUser {
  if (body.name !== undefined) core.db.prepare('UPDATE users SET name = ? WHERE id = ?').run(cleanName(body.name), userId);
  if (body.phone !== undefined) core.db.prepare('UPDATE users SET phone = ? WHERE id = ?').run(cleanPhone(body.phone), userId);
  return getUser(core, userId)!;
}

/** Gives an existing account a role. Used by tools/set-role.ts; a staff screen for it comes with job 11. */
export function setRole(core: Core, email: string, role: Role): AuthUser {
  if (!['buyer', 'door', 'admin'].includes(role)) throw new Error(`Unknown role ${role}`);
  const r = core.db.prepare('UPDATE users SET role = ? WHERE email = ?').run(role, email.trim().toLowerCase());
  if (r.changes === 0) throw new Error(`No account with email ${email}. Register on the site first.`);
  const row = core.db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim().toLowerCase()) as unknown as UserRow;
  return toUser(row);
}
