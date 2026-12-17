import { PING, PONG, type AnyClientMsg, type Role, type ServerToClient } from '../../shared/protocol';

export type SocketStatus = 'connecting' | 'online' | 'offline';

export interface SocketOptions {
  role: Role;
  /** Parametri aggiuntivi nella query (es. codice stanza). */
  params?: Record<string, string>;
  onOpen: () => void;
  onMessage: (msg: ServerToClient) => void;
  onStatus: (s: SocketStatus, retryInMs?: number) => void;
  /** Chiusura definitiva decisa dal server (ban, fine festa, non autorizzato). */
  onFatal?: (code: number) => void;
}

const HEARTBEAT_MS = 20_000;
const DEAD_AFTER_MS = 50_000;
const FATAL_CODES = new Set([4001, 4002, 4003]);

/**
 * WebSocket con riconnessione automatica (attesa crescente con jitter),
 * heartbeat applicativo e riconnessione immediata al ritorno in primo piano.
 */
export class RoomSocket {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private retryTimer: number | undefined;
  private beatTimer: number | undefined;
  private lastSeen = 0;
  private stopped = false;
  status: SocketStatus = 'connecting';

  constructor(private opts: SocketOptions) {
    document.addEventListener('visibilitychange', this.onWake);
    window.addEventListener('online', this.onWake);
    window.addEventListener('pageshow', this.onWake);
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.beatTimer);
    this.ws?.close(1000);
    this.ws = null;
  }

  send(msg: AnyClientMsg): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  /** Forza una nuova connessione subito (es. il telefono torna attivo). */
  reconnectNow(): void {
    if (this.stopped) return;
    this.attempt = 0;
    clearTimeout(this.retryTimer);
    this.connect();
  }

  private onWake = () => {
    if (this.stopped || document.visibilityState !== 'visible') return;
    const ws = this.ws;
    const stale = Date.now() - this.lastSeen > HEARTBEAT_MS + 5000;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      this.reconnectNow();
    } else if (ws.readyState === WebSocket.OPEN && stale) {
      // Il socket potrebbe essere morto in background: verifica con un ping.
      try {
        ws.send(PING);
      } catch {
        this.reconnectNow();
        return;
      }
      window.setTimeout(() => {
        if (this.ws === ws && Date.now() - this.lastSeen > 4000) this.reconnectNow();
      }, 4000);
    }
  };

  private setStatus(s: SocketStatus, retryInMs?: number) {
    this.status = s;
    this.opts.onStatus(s, retryInMs);
  }

  private url(): string {
    const u = new URL('/ws', location.href);
    u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    u.searchParams.set('role', this.opts.role);
    for (const [k, v] of Object.entries(this.opts.params ?? {})) u.searchParams.set(k, v);
    return u.toString();
  }

  private connect(): void {
    if (this.stopped) return;
    const old = this.ws;
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close();
      } catch {
        /* ignore */
      }
    }
    clearInterval(this.beatTimer);
    this.setStatus('connecting');
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url());
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.attempt = 0;
      this.lastSeen = Date.now();
      this.setStatus('online');
      this.beatTimer = window.setInterval(() => {
        if (Date.now() - this.lastSeen > DEAD_AFTER_MS) {
          this.reconnectNow();
          return;
        }
        try {
          ws.send(PING);
        } catch {
          /* gestito da onclose */
        }
      }, HEARTBEAT_MS);
      this.opts.onOpen();
    };

    ws.onmessage = (ev) => {
      this.lastSeen = Date.now();
      if (ev.data === PONG) return;
      let msg: ServerToClient;
      try {
        msg = JSON.parse(ev.data as string);
      } catch {
        return;
      }
      this.opts.onMessage(msg);
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      clearInterval(this.beatTimer);
      this.ws = null;
      if (FATAL_CODES.has(ev.code)) {
        this.stopped = true;
        this.setStatus('offline');
        this.opts.onFatal?.(ev.code);
        return;
      }
      this.scheduleRetry();
    };
    ws.onerror = () => {
      /* onclose segue sempre */
    };
  }

  private scheduleRetry(): void {
    if (this.stopped) return;
    // 0,5 s, 1 s, 2 s, 4 s, 8 s, poi 10 s; con ±30% di jitter.
    const base = Math.min(10_000, 500 * 2 ** this.attempt);
    const delay = Math.round(base * (0.7 + Math.random() * 0.6));
    this.attempt++;
    this.setStatus('offline', delay);
    clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => this.connect(), delay);
  }
}

/** Id casuale senza crypto.randomUUID (che richiede HTTPS: piano B in LAN). */
export function makeId(len = 16): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}
