/** Client di test: parla direttamente il protocollo, come un client modificato. */
import { inject } from 'vitest';
import type { ServerToClient } from '../../src/shared/protocol';

export const base = () => inject('baseUrl');
export const keys = () => inject('keys');
export const wsBase = () => base().replace(/^http/, 'ws');

export async function cookieFor(role: 'admin' | 'screen'): Promise<string> {
  const r = await fetch(`${base()}/api/auth`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ role, key: role === 'admin' ? keys().ADMIN_KEY : keys().SCREEN_KEY }),
  });
  if (!r.ok) throw new Error('auth failed');
  return r.headers.get('set-cookie')!.split(';')[0];
}

let seq = 0;
export const cid = () => `test${Date.now().toString(36)}${(seq++).toString(36)}xx`;

export class TestClient {
  ws!: WebSocket;
  inbox: ServerToClient[] = [];
  closed: { code: number } | null = null;
  private _welcome: Extract<ServerToClient, { type: 'welcome' }> | null = null;
  private waiters: Array<() => void> = [];

  static async open(url: string, headers: Record<string, string> = {}): Promise<TestClient> {
    const c = new TestClient();
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(url, { headers } as unknown as string[]);
      c.ws = ws;
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('ws error ' + url));
      ws.onmessage = (e) => {
        if (e.data === 'pong') return;
        c.inbox.push(JSON.parse(String(e.data)));
        c.waiters.splice(0).forEach((w) => w());
      };
      ws.onclose = (e) => {
        c.closed = { code: e.code };
        c.waiters.splice(0).forEach((w) => w());
      };
    });
    return c;
  }

  static async guest(nickname?: string, token?: string): Promise<TestClient> {
    const c = await TestClient.open(`${wsBase()}/ws?role=guest&c=${keys().ROOM_CODE}`);
    c.send({ type: 'join', nickname, token, lastId: 0 });
    c._welcome = await c.next('welcome');
    return c;
  }

  static async screen(lastId = 0, clearEpoch = 0): Promise<TestClient> {
    const c = await TestClient.open(`${wsBase()}/ws?role=screen`, { cookie: await cookieFor('screen') });
    c.send({ type: 'join', lastId, clearEpoch });
    c._welcome = await c.next('welcome');
    return c;
  }

  static async admin(): Promise<TestClient> {
    const c = await TestClient.open(`${wsBase()}/ws?role=admin`, { cookie: await cookieFor('admin') });
    c.send({ type: 'join', lastId: 0 });
    c._welcome = await c.next('welcome');
    return c;
  }

  send(obj: unknown) {
    this.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  }

  get welcome() {
    if (!this._welcome) throw new Error('nessun welcome ricevuto');
    return this._welcome;
  }

  /** Attende il prossimo messaggio del tipo indicato (dopo quelli già consumati). */
  async next<T extends ServerToClient['type']>(
    type: T,
    pred: (m: Extract<ServerToClient, { type: T }>) => boolean = () => true,
    timeout = 3000,
  ): Promise<Extract<ServerToClient, { type: T }>> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const idx = this.inbox.findIndex((m) => m.type === type && pred(m as Extract<ServerToClient, { type: T }>));
      if (idx >= 0) return this.inbox.splice(idx, 1)[0] as Extract<ServerToClient, { type: T }>;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timeout waiting for ${type}; inbox: ${JSON.stringify(this.inbox).slice(0, 500)}`);
      await new Promise<void>((r) => {
        const t = setTimeout(r, left);
        this.waiters.push(() => {
          clearTimeout(t);
          r();
        });
      });
    }
  }

  /** Verifica che NON arrivi un messaggio del tipo indicato entro `ms`. */
  async none(type: ServerToClient['type'], ms = 400): Promise<void> {
    await new Promise((r) => setTimeout(r, ms));
    const found = this.inbox.find((m) => m.type === type);
    if (found) throw new Error(`unexpected ${type}: ${JSON.stringify(found)}`);
  }

  async waitClose(timeout = 3000): Promise<number> {
    const deadline = Date.now() + timeout;
    while (!this.closed) {
      if (Date.now() > deadline) throw new Error('socket not closed');
      await new Promise((r) => setTimeout(r, 30));
    }
    return this.closed.code;
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Riporta la stanza allo stato iniziale (termina e riapre la festa). */
export async function resetRoom(): Promise<void> {
  const a = await TestClient.admin();
  a.send({ type: 'end_party' });
  await a.next('settings', (m) => m.settings.ended);
  for (const [key, value] of [
    ['ended', false],
    ['paused', false],
    ['photosEnabled', true],
    ['nudgesEnabled', true],
  ] as const) {
    a.send({ type: 'set_setting', key, value });
    await a.next('settings', (m) => m.settings[key] === value);
  }
  a.close();
}

export async function uploadPhoto(token: string, body: Uint8Array | Blob, clientId = cid(), code = keys().ROOM_CODE) {
  const r = await fetch(`${base()}/api/photo`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'x-room-code': code, 'x-client-id': clientId, 'content-type': 'image/jpeg' },
    body,
  });
  return { status: r.status, data: (await r.json()) as { ok: boolean; messageId?: number; error?: { code: string; retryAfterMs?: number } } };
}
