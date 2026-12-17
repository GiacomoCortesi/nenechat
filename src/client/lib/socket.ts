import { PING, PONG, type AnyClientMsg, type Role, type ServerToClient } from '../../shared/protocol';

export type SocketStatus = 'connecting' | 'online' | 'offline';

export interface SocketOptions {
  role: Role;
  /** Parametri aggiuntivi nella query. */
  params?: Record<string, string>;
  onOpen: () => void;
  onMessage: (msg: ServerToClient) => void;
  onStatus: (s: SocketStatus, retryInMs?: number) => void;
  /** Chiusura definitiva decisa dal server (ban, fine festa, non autorizzato). */
  onFatal?: (code: number) => void;
}

/** Ogni 15 s un ping; se entro 8 s non arriva nulla la connessione è morta. */
const HEARTBEAT_MS = 15_000;
const PONG_TIMEOUT_MS = 8_000;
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
  private pongTimer: number | undefined;
  private lastSeen = 0;
  private stopped = false;
  status: SocketStatus = 'connecting';

  constructor(private opts: SocketOptions) {
    document.addEventListener('visibilitychange', this.onWake);
    window.addEventListener('online', this.onWake);
    window.addEventListener('pageshow', this.onWake);
    window.addEventListener('offline', this.onOffline);
  }

  /** Il sistema segnala la rete assente: inutile aspettare il timeout. */
  private onOffline = () => {
    if (this.stopped || !this.ws) return;
    this.dropAndRetry();
  };

  private dropAndRetry() {
    const ws = this.ws;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    }
    this.ws = null;
    clearInterval(this.beatTimer);
    clearTimeout(this.pongTimer);
    this.scheduleRetry();
  }

  private ping(ws: WebSocket) {
    try {
      ws.send(PING);
    } catch {
      return;
    }
    clearTimeout(this.pongTimer);
    this.pongTimer = window.setTimeout(() => {
      if (this.ws === ws) this.dropAndRetry();
    }, PONG_TIMEOUT_MS);
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.beatTimer);
    clearTimeout(this.pongTimer);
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
    } else if (ws.readyState === WebSocket.CONNECTING) {
      // Già in collegamento: niente da fare.
    } else if (stale) {
      // Dopo un periodo in background (scheda nascosta, schermo spento) il
      // sistema ha quasi sempre chiuso la connessione senza avvisare:
      // meglio ricollegarsi subito che aspettare il timeout del ping. Il
      // server rimanda i messaggi persi (lastId).
      this.reconnectNow();
    } else if (ws.readyState === WebSocket.OPEN) {
      this.ping(ws);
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
    clearTimeout(this.pongTimer);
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
      this.beatTimer = window.setInterval(() => this.ping(ws), HEARTBEAT_MS);
      this.opts.onOpen();
    };

    ws.onmessage = (ev) => {
      this.lastSeen = Date.now();
      clearTimeout(this.pongTimer);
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
      clearTimeout(this.pongTimer);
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
