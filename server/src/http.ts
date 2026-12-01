// A small router on node:http. Each route declares who may call it; the check happens here,
// in one place, before any handler runs.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiError, type Logger } from './core.ts';

export type Role = 'buyer' | 'door' | 'admin';

/**
 * public: anyone (the user is still looked up if a token is sent).
 * user: any logged-in account.
 * stats: an admin, or the bot's key.
 * Role[]: logged in with one of these roles.
 */
export type Access = 'public' | 'user' | 'stats' | Role[];

export interface AuthUser {
  id: number;
  email: string;
  role: Role;
  name: string | null;
  phone: string | null;
  createdAt: string;
}

export interface Ctx {
  method: string;
  params: Record<string, string>;
  query: URLSearchParams;
  body: any;
  rawBody: Buffer;
  headers: IncomingMessage['headers'];
  ip: string;
  token: string | null;
  user: AuthUser | null;
  viaBotKey: boolean;
}

export interface Reply {
  status?: number;
  body: unknown;
}

export interface Route {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  access: Access;
  /** Exists only in preview mode; answers 404 otherwise. */
  previewOnly?: boolean;
  /** Keep the raw body (the SePay webhook signs the exact bytes). */
  raw?: boolean;
  handler: (ctx: Ctx) => Reply | Promise<Reply>;
}

export interface HttpOptions {
  routes: Route[];
  preview: () => boolean;
  allowedOrigins: Set<string>;
  resolveUser: (token: string) => AuthUser | null;
  isBotKey: (token: string) => boolean;
  log: Logger;
}

const MAX_BODY = 1024 * 1024;

function matchPath(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/');
  const b = path.split('/');
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) {
      if (!b[i]) return null;
      params[a[i].slice(1)] = decodeURIComponent(b[i]);
    } else if (a[i] !== b[i]) return null;
  }
  return params;
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new ApiError(400, 'bad_request', 'Body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string>): void {
  const text = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(text);
}

export function errorBody(err: ApiError) {
  return { error: { code: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) } };
}

/** Checks the caller against a route's access rule. Throws 401 or 403. */
export function checkAccess(access: Access, ctx: Ctx): void {
  if (access === 'public') return;
  if (access === 'stats') {
    if (ctx.viaBotKey) return;
    if (!ctx.user) throw new ApiError(401, 'login_needed', 'Log in first');
    if (ctx.user.role !== 'admin') throw new ApiError(403, 'not_allowed', 'Admins only');
    return;
  }
  if (!ctx.user) throw new ApiError(401, 'login_needed', 'Log in first');
  if (access === 'user') return;
  if (!access.includes(ctx.user.role)) throw new ApiError(403, 'not_allowed', `Needs role ${access.join(' or ')}`);
}

export function createHandler(opts: HttpOptions) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const headers: Record<string, string> = {};
    const origin = req.headers.origin;
    if (origin && opts.allowedOrigins.has(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Vary'] = 'Origin';
      headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
      headers['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, DELETE, OPTIONS';
      headers['Access-Control-Max-Age'] = '600';
    }
    if (opts.preview()) headers['X-Robots-Tag'] = 'noindex, nofollow';

    if (req.method === 'OPTIONS') {
      res.writeHead(204, headers);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', 'http://local');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    try {
      let route: Route | undefined;
      let params: Record<string, string> | null = null;
      let pathMatched = false;
      for (const r of opts.routes) {
        const p = matchPath(r.path, path);
        if (!p) continue;
        pathMatched = true;
        if (r.method === req.method) {
          route = r;
          params = p;
          break;
        }
      }
      if (!route || !params) {
        throw new ApiError(pathMatched ? 405 : 404, pathMatched ? 'bad_request' : 'not_found',
          pathMatched ? 'Wrong method for this address' : 'No such call');
      }
      if (route.previewOnly && !opts.preview()) throw new ApiError(404, 'not_found', 'No such call');

      const auth = req.headers.authorization;
      const token = auth?.startsWith('Bearer ') ? auth.slice(7).trim() || null : null;
      const viaBotKey = token ? opts.isBotKey(token) : false;
      const user = token && !viaBotKey ? opts.resolveUser(token) : null;
      // Behind the Cloudflare Tunnel the caller's address arrives in CF-Connecting-IP. The server
      // listens on 127.0.0.1 only, so every request has come through the tunnel or this PC.
      const ip = (req.headers['cf-connecting-ip'] as string | undefined) ?? req.socket.remoteAddress ?? 'unknown';

      const ctx: Ctx = {
        method: req.method ?? 'GET', params, query: url.searchParams, body: undefined, rawBody: Buffer.alloc(0),
        headers: req.headers, ip, token, user, viaBotKey,
      };
      checkAccess(route.access, ctx);

      if (req.method !== 'GET') {
        ctx.rawBody = await readBody(req);
        if (ctx.rawBody.length > 0 && !route.raw) {
          try {
            ctx.body = JSON.parse(ctx.rawBody.toString('utf8'));
          } catch {
            throw new ApiError(400, 'bad_request', 'Body is not valid JSON');
          }
        }
      }
      if (ctx.body === undefined) ctx.body = {};

      const reply = await route.handler(ctx);
      send(res, reply.status ?? 200, reply.body, headers);
    } catch (err) {
      if (err instanceof ApiError) {
        send(res, err.status, errorBody(err), headers);
      } else {
        opts.log.error(`${req.method} ${path} failed`, err);
        send(res, 500, { error: { code: 'server_error', message: 'Something went wrong on the server' } }, headers);
      }
    }
  };
}
