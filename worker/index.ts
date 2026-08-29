import { DurableObject } from 'cloudflare:workers';
import { productionBundle } from '../lib/production-data';
import { tournamentBundleSchema } from '../lib/schemas';
import { addTeamToBundle } from '../lib/domain/teams';
import type { AdminIdentity, TournamentBundle } from '../lib/domain/types';
import { cookieValue, derivePinHash, signSession, verifySession } from './auth';
import { scriptHashes } from './csp.generated';

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  TOURNAMENT_HUB: DurableObjectNamespace;
  TOURNAMENT_ID: string;
  SESSION_SECRET: string;
  SESSION_TTL_SECONDS: string;
}

interface TournamentRow {
  bundle_json: string;
  version: number;
}

interface AdminRow {
  id: string;
  login: string;
  display_name: string;
  pin_salt: string;
  pin_hash: string;
  pin_iterations: number;
  active: number;
}

const SESSION_COOKIE = 'chill_session';
const PRIMARY_HOST = 'chillnplay.rs';
const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

function json(data: unknown, status = 200, headers?: HeadersInit) {
  return new Response(JSON.stringify(data), { status, headers: { ...jsonHeaders, ...headers } });
}

function error(message: string, status = 400) {
  return json({ error: message }, status);
}

function sameOrigin(request: Request) {
  const origin = request.headers.get('Origin');
  return origin !== null && origin === new URL(request.url).origin;
}

function sessionCookie(token: string, maxAge: number) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

function sessionTtl(env: Env) {
  const configured = Number(env.SESSION_TTL_SECONDS || 43_200);
  return Number.isFinite(configured) && configured > 0 ? Math.trunc(configured) : 43_200;
}

async function sessionResponse(identity: AdminIdentity, env: Env) {
  const ttl = sessionTtl(env);
  const token = await signSession({ ...identity, exp: Date.now() + ttl * 1000 }, env.SESSION_SECRET);
  return json({ admin: identity }, 200, { 'Set-Cookie': sessionCookie(token, ttl) });
}

async function ensureTournament(env: Env) {
  const id = env.TOURNAMENT_ID || 'main';
  const initial: TournamentBundle = { ...productionBundle, tournament: { ...productionBundle.tournament, id } };
  await env.DB.prepare(`
    INSERT OR IGNORE INTO tournament_state (id, bundle_json, version, updated_at)
    VALUES (?, ?, 1, ?)
  `).bind(id, JSON.stringify(initial), new Date().toISOString()).run();
  const row = await env.DB.prepare('SELECT bundle_json, version FROM tournament_state WHERE id = ?').bind(id).first<TournamentRow>();
  if (!row) throw new Error('Не удалось инициализировать турнир');
  return { bundle: JSON.parse(row.bundle_json) as TournamentBundle, version: row.version };
}

async function currentAdmin(request: Request, env: Env): Promise<AdminIdentity | undefined> {
  if (!env.SESSION_SECRET) return undefined;
  const payload = await verifySession(cookieValue(request, SESSION_COOKIE), env.SESSION_SECRET);
  if (!payload) return undefined;
  const admin = await env.DB.prepare('SELECT id, display_name, active FROM admins WHERE id = ?').bind(payload.uid).first<Pick<AdminRow, 'id' | 'display_name' | 'active'>>();
  if (!admin || admin.active !== 1) return undefined;
  return { uid: admin.id, displayName: admin.display_name };
}

async function attemptKey(request: Request, login: string) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}:${login}`));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function login(request: Request, env: Env) {
  if (!sameOrigin(request)) return error('Недопустимый источник запроса', 403);
  const body = await request.json().catch(() => undefined) as { login?: unknown; pin?: unknown } | undefined;
  const loginName = typeof body?.login === 'string' ? body.login.trim().toLowerCase() : '';
  const pin = typeof body?.pin === 'string' ? body.pin : '';
  if (!/^[a-z0-9._-]{2,32}$/.test(loginName) || !/^\d{8}$/.test(pin)) return error('Неверный логин или PIN', 401);

  const key = await attemptKey(request, loginName);
  const now = Date.now();
  const attempt = await env.DB.prepare('SELECT failures, window_started FROM login_attempts WHERE key = ?').bind(key).first<{ failures: number; window_started: number }>();
  if (attempt && now - attempt.window_started < 10 * 60_000 && attempt.failures >= 8) return error('Слишком много попыток. Попробуйте через 10 минут.', 429);

  const admin = await env.DB.prepare('SELECT * FROM admins WHERE login = ?').bind(loginName).first<AdminRow>();
  const valid = admin?.active === 1 && await derivePinHash(pin, admin.pin_salt, admin.pin_iterations) === admin.pin_hash;
  if (!valid || !admin) {
    await env.DB.prepare(`
      INSERT INTO login_attempts (key, failures, window_started) VALUES (?, 1, ?)
      ON CONFLICT(key) DO UPDATE SET
        failures = CASE WHEN ? - window_started >= 600000 THEN 1 ELSE failures + 1 END,
        window_started = CASE WHEN ? - window_started >= 600000 THEN ? ELSE window_started END
    `).bind(key, now, now, now, now).run();
    return error('Неверный логин или PIN', 401);
  }

  await env.DB.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key).run();
  const identity = { uid: admin.id, displayName: admin.display_name };
  return sessionResponse(identity, env);
}

async function authStatus(request: Request, env: Env) {
  const admin = await currentAdmin(request, env);
  if (!admin) return json({ admin: null });
  return sessionResponse(admin, env);
}

async function saveTournament(request: Request, env: Env) {
  if (!sameOrigin(request)) return error('Недопустимый источник запроса', 403);
  const admin = await currentAdmin(request, env);
  if (!admin) return error('Нужен вход администратора', 401);
  if (Number(request.headers.get('Content-Length') ?? 0) > 1_000_000) return error('Слишком большой файл турнира', 413);
  const body = await request.json().catch(() => undefined) as { bundle?: unknown; expectedVersion?: unknown; action?: unknown } | undefined;
  const parsed = tournamentBundleSchema.safeParse(body?.bundle);
  if (!parsed.success || typeof body?.expectedVersion !== 'number') return error('Некорректные данные турнира');
  if (parsed.data.tournament.id !== env.TOURNAMENT_ID) return error('Неверный идентификатор турнира');
  const action = typeof body.action === 'string' && /^[a-z0-9_.-]{1,80}$/.test(body.action) ? body.action : 'tournament.updated';
  const updatedAt = new Date().toISOString();
  const bundle = { ...parsed.data, tournament: { ...parsed.data.tournament, updatedAt } };
  const result = await env.DB.prepare(`
    UPDATE tournament_state
    SET bundle_json = ?, version = version + 1, updated_at = ?
    WHERE id = ? AND version = ?
  `).bind(JSON.stringify(bundle), updatedAt, env.TOURNAMENT_ID, body.expectedVersion).run();
  if (result.meta.changes !== 1) return error('Данные уже изменил другой администратор. Экран обновлён.', 409);
  const version = body.expectedVersion + 1;
  await env.DB.prepare(`
    INSERT INTO audit_log (id, tournament_id, actor_id, actor_name, action, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), env.TOURNAMENT_ID, admin.uid, admin.displayName, action, updatedAt).run();
  const hubId = env.TOURNAMENT_HUB.idFromName(env.TOURNAMENT_ID);
  await env.TOURNAMENT_HUB.get(hubId).fetch(new Request('https://hub.internal/broadcast', { method: 'POST', body: JSON.stringify({ type: 'tournament.updated', version }) }));
  return json({ bundle, version });
}

async function createTeam(request: Request, env: Env) {
  if (!sameOrigin(request)) return error('Недопустимый источник запроса', 403);
  const admin = await currentAdmin(request, env);
  if (!admin) return error('Нужен вход администратора', 401);
  const body = await request.json().catch(() => undefined) as { firstName?: unknown; secondName?: unknown } | undefined;
  if (typeof body?.firstName !== 'string' || typeof body?.secondName !== 'string') return error('Введите имена обоих игроков');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await ensureTournament(env);
    let nextBundle: TournamentBundle;
    try {
      nextBundle = addTeamToBundle(current.bundle, body.firstName, body.secondName);
    } catch (cause) {
      return error(cause instanceof Error ? cause.message : 'Не удалось добавить пару');
    }

    const updatedAt = new Date().toISOString();
    const bundle = { ...nextBundle, tournament: { ...nextBundle.tournament, updatedAt } };
    const parsed = tournamentBundleSchema.safeParse(bundle);
    if (!parsed.success) return error('Некорректные данные турнира');
    const result = await env.DB.prepare(`
      UPDATE tournament_state
      SET bundle_json = ?, version = version + 1, updated_at = ?
      WHERE id = ? AND version = ?
    `).bind(JSON.stringify(parsed.data), updatedAt, env.TOURNAMENT_ID, current.version).run();
    if (result.meta.changes !== 1) continue;

    const version = current.version + 1;
    await env.DB.prepare(`
      INSERT INTO audit_log (id, tournament_id, actor_id, actor_name, action, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), env.TOURNAMENT_ID, admin.uid, admin.displayName, 'team.created', updatedAt).run();
    const hubId = env.TOURNAMENT_HUB.idFromName(env.TOURNAMENT_ID);
    await env.TOURNAMENT_HUB.get(hubId).fetch(new Request('https://hub.internal/broadcast', { method: 'POST', body: JSON.stringify({ type: 'tournament.updated', version }) }));
    return json({ bundle: parsed.data, version }, 201);
  }

  return error('Турнир сейчас обновляется. Повторите добавление пары.', 409);
}

async function api(request: Request, env: Env) {
  const url = new URL(request.url);
  if (url.pathname === '/api/tournament' && request.method === 'GET') return json(await ensureTournament(env));
  if (url.pathname === '/api/events' && request.method === 'GET') {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return error('Требуется WebSocket', 426);
    const id = env.TOURNAMENT_HUB.idFromName(env.TOURNAMENT_ID);
    return env.TOURNAMENT_HUB.get(id).fetch(request);
  }
  if (url.pathname === '/api/auth/login' && request.method === 'POST') return login(request, env);
  if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
    if (!sameOrigin(request)) return error('Недопустимый источник запроса', 403);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if (url.pathname === '/api/auth/me' && request.method === 'GET') return authStatus(request, env);
  if (url.pathname === '/api/teams' && request.method === 'POST') return createTeam(request, env);
  if (url.pathname === '/api/tournament' && request.method === 'PUT') return saveTournament(request, env);
  return error('Маршрут не найден', 404);
}

function secureAsset(response: Response) {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('X-Frame-Options', 'DENY');
  const allowedScripts = scriptHashes.map((hash) => `'${hash}'`).join(' ');
  headers.set('Content-Security-Policy', `default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' ${allowedScripts}; manifest-src 'self'; worker-src 'self'`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export class TournamentHub extends DurableObject<Env> {
  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === '/broadcast' && request.method === 'POST') {
      const message = await request.text();
      for (const socket of this.ctx.getWebSockets()) {
        try { socket.send(message); } catch { socket.close(1011, 'Send failed'); }
      }
      return new Response(null, { status: 204 });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ connectedAt: Date.now() });
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (message === 'ping') socket.send('pong');
  }
}

export default {
  async fetch(request: Request, env: Env) {
    try {
      const url = new URL(request.url);
      if (url.hostname === `www.${PRIMARY_HOST}`) {
        url.hostname = PRIMARY_HOST;
        url.protocol = 'https:';
        return Response.redirect(url.toString(), 308);
      }
      if (url.pathname.startsWith('/api/')) return await api(request, env);
      return secureAsset(await env.ASSETS.fetch(request));
    } catch (cause) {
      console.error(cause);
      return error('Внутренняя ошибка сервера', 500);
    }
  },
} satisfies ExportedHandler<Env>;
