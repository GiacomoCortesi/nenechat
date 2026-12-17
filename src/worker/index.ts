import type { Role } from '../shared/protocol';
import { hmac, normalizeCode, safeEqual } from './crypto';
import { ROLE_HEADER, type Env } from './env';

export { Room } from './room';

const COOKIE = { admin: 'nc_admin', screen: 'nc_screen' } as const;
type PrivRole = keyof typeof COOKIE;

function roomStub(env: Env) {
  return env.ROOM.get(env.ROOM.idFromName('party'));
}

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return Response.json(data, {
    status,
    headers: { 'cache-control': 'no-store', ...headers },
  });
}

function getCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
}

/** Il valore del cookie è un HMAC del ruolo: cambia se cambia la chiave. */
async function cookieValue(env: Env, role: PrivRole): Promise<string> {
  const key = role === 'admin' ? env.ADMIN_KEY : env.SCREEN_KEY;
  return hmac(key, `nenechat:${role}:v1`);
}

async function hasRole(req: Request, env: Env, role: PrivRole): Promise<boolean> {
  const key = role === 'admin' ? env.ADMIN_KEY : env.SCREEN_KEY;
  if (!key) return false;
  const c = getCookie(req, COOKIE[role]);
  if (!c) return false;
  return safeEqual(c, await cookieValue(env, role));
}

/** Il codice stanza è facoltativo: senza il secret ROOM_CODE si entra con il solo indirizzo. */
function codeRequired(env: Env): boolean {
  return normalizeCode(env.ROOM_CODE ?? '') !== '';
}

async function codeOk(env: Env, code: string | null): Promise<boolean> {
  if (!codeRequired(env)) return true;
  if (!code) return false;
  return safeEqual(normalizeCode(code), normalizeCode(env.ROOM_CODE!));
}

/** Blocca richieste con cookie provenienti da altri siti (CSRF / WebSocket hijacking). */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // richieste non da browser o navigazioni stesse-origine
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
}

/** Inoltra al Durable Object impostando il ruolo verificato. */
function forward(req: Request, env: Env, path: string, role: Role | null): Promise<Response> {
  const headers = new Headers(req.headers);
  headers.delete(ROLE_HEADER);
  if (role) headers.set(ROLE_HEADER, role);
  const url = new URL(req.url);
  url.pathname = path;
  return roomStub(env).fetch(new Request(url.toString(), { method: req.method, headers, body: req.body }));
}

function publicBase(req: Request, env: Env): string {
  if (env.PUBLIC_URL) return env.PUBLIC_URL.replace(/\/+$/, '');
  return new URL(req.url).origin;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    try {
      // ---------------- WebSocket
      if (path === '/ws') {
        if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
        if (!sameOrigin(req)) return new Response('Forbidden', { status: 403 });
        const role = url.searchParams.get('role');
        if (role === 'guest') {
          if (!(await codeOk(env, url.searchParams.get('c')))) return new Response('Forbidden', { status: 403 });
          return forward(req, env, '/ws', 'guest');
        }
        if (role === 'screen' || role === 'admin') {
          if (!(await hasRole(req, env, role))) return new Response('Unauthorized', { status: 401 });
          return forward(req, env, '/ws', role);
        }
        return new Response('Bad request', { status: 400 });
      }

      // ---------------- Controllo codice stanza (pagina ospite)
      if (path === '/api/check-code' && req.method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as { code?: unknown };
        const ok = typeof body.code === 'string' && body.code.length < 64 && (await codeOk(env, body.code));
        return json({ ok }, ok ? 200 : 403);
      }

      // ---------------- Autenticazione admin / proiettore
      if (path === '/api/auth') {
        if (!sameOrigin(req)) return json({ ok: false }, 403);
        if (req.method === 'GET') {
          const role = url.searchParams.get('role');
          if (role !== 'admin' && role !== 'screen') return json({ ok: false }, 400);
          return json({ ok: await hasRole(req, env, role) });
        }
        if (req.method === 'POST') {
          const body = (await req.json().catch(() => ({}))) as { role?: unknown; key?: unknown };
          const role = body.role;
          if ((role !== 'admin' && role !== 'screen') || typeof body.key !== 'string' || body.key.length > 256) {
            return json({ ok: false }, 400);
          }
          const expected = role === 'admin' ? env.ADMIN_KEY : env.SCREEN_KEY;
          if (!expected || !(await safeEqual(body.key, expected))) {
            // Rallenta i tentativi a forza bruta.
            await new Promise((r) => setTimeout(r, 400));
            return json({ ok: false }, 401);
          }
          const secure = url.protocol === 'https:' ? '; Secure' : '';
          const cookie = `${COOKIE[role]}=${await cookieValue(env, role)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=172800${secure}`;
          return json({ ok: true }, 200, { 'set-cookie': cookie });
        }
      }

      // ---------------- Dati per il QR (proiettore e admin)
      if (path === '/api/screen-info' && req.method === 'GET') {
        if (!(await hasRole(req, env, 'screen')) && !(await hasRole(req, env, 'admin'))) {
          return json({ ok: false }, 401);
        }
        const base = publicBase(req, env);
        const code = codeRequired(env) ? normalizeCode(env.ROOM_CODE!) : '';
        return json({
          ok: true,
          joinUrl: code ? `${base}/?c=${code}` : `${base}/`,
          host: new URL(base).host,
          code,
        });
      }

      // ---------------- Statistiche (admin)
      if (path === '/api/stats' && req.method === 'GET') {
        if (!(await hasRole(req, env, 'admin'))) return json({ ok: false }, 401);
        return forward(req, env, '/stats', 'admin');
      }

      // ---------------- Foto
      if (path === '/api/photo' && req.method === 'POST') {
        if (!sameOrigin(req)) return json({ ok: false }, 403);
        if (!(await codeOk(env, req.headers.get('x-room-code')))) return json({ ok: false }, 403);
        return forward(req, env, '/photo', 'guest');
      }
      const photo = path.match(/^\/api\/photo\/([a-z0-9]{16,32})$/);
      if (photo && req.method === 'GET') {
        return forward(req, env, `/photo/${photo[1]}`, null);
      }

      if (path.startsWith('/api/')) return json({ ok: false }, 404);
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error('worker', e);
      return json({ ok: false }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
