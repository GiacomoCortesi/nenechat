import { DurableObject } from 'cloudflare:workers';
import { DEFAULT_SETTINGS, LIMITS } from '../shared/config';
import { sniffImage } from '../shared/image';
import {
  CLOSE,
  PING,
  PONG,
  type AdminUser,
  type AnyClientMsg,
  type ChatMessage,
  type ErrorCode,
  type ErrorOut,
  type MessageKind,
  type PhotoUploadResult,
  type Role,
  type RoomSettings,
  type ServerToClient,
  type TextStyle,
} from '../shared/protocol';
import {
  checkMessageText,
  checkNickname,
  dedupeNickname,
  isClientId,
  sanitizeStyle,
} from '../shared/validate';
import { randomId, randomToken, sha256Hex } from './crypto';
import { ROLE_HEADER, type Env } from './env';

/** Stato per connessione, sopravvive all'ibernazione (max 16 KB). */
interface Attachment {
  role: Role;
  userId: string | null;
}

interface UserRow {
  id: string;
  nickname: string;
  banned: number;
  last_msg_at: number;
  last_nudge_at: number;
  last_photo_at: number;
  [k: string]: SqlStorageValue;
}

interface MessageRow {
  id: number;
  client_id: string | null;
  user_id: string | null;
  nickname: string;
  kind: string;
  text: string;
  style: string | null;
  photo_id: string | null;
  hidden: number;
  created_at: number;
  width: number | null;
  height: number | null;
  [k: string]: SqlStorageValue;
}

const MESSAGE_SELECT = `
  SELECT m.id, m.client_id, m.user_id, m.nickname, m.kind, m.text, m.style,
         m.photo_id, m.hidden, m.created_at, p.width, p.height
  FROM messages m LEFT JOIN photos p ON p.id = m.photo_id`;

const ERR_TEXT: Record<ErrorCode, string> = {
  bad_request: 'Richiesta non valida.',
  unauthorized: 'Accesso non autorizzato.',
  banned: "Sei stato allontanato dalla conversazione dall'organizzatore.",
  paused: "La chat è in pausa. Riprova tra poco.",
  rate_limited: 'Stai scrivendo troppo in fretta.',
  too_long: 'Il messaggio è troppo lungo.',
  empty: 'Il messaggio è vuoto.',
  disabled: "Questa funzione è stata disattivata dall'organizzatore.",
  ended: 'La festa è terminata. Grazie a tutti!',
  not_joined: 'Effettua prima l\'accesso.',
  too_large: 'La foto è troppo grande.',
  bad_image: 'Formato immagine non supportato.',
};

function isErr(x: unknown): x is ErrorOut {
  return typeof x === 'object' && x !== null && (x as ErrorOut).type === 'error';
}

function err(code: ErrorCode, extra: Partial<ErrorOut> = {}, message?: string): ErrorOut {
  return { type: 'error', code, message: message ?? ERR_TEXT[code], ...extra };
}

function waitText(ms: number): string {
  const s = Math.max(1, Math.ceil(ms / 1000));
  return s === 1 ? '1 secondo' : `${s} secondi`;
}

export class Room extends DurableObject<Env> {
  private sql: SqlStorage;
  private settings: RoomSettings;
  private clearedBefore = 0;
  private epoch = 1;
  private lastGlobalNudge = 0;
  /**
   * Ultimo messaggio di ogni utente, solo in memoria: scriverlo nel database
   * costerebbe una riga per messaggio. L'oggetto va in ibernazione solo dopo
   * ~10 s senza attività, molto più del limite di 1,5 s.
   */
  private lastMsgAt = new Map<string, number>();
  /** Messaggi per utente (pannello admin): ricostruito con una sola lettura dopo il risveglio. */
  private msgCounts: Map<string, number> | null = null;
  private alarmChecked = false;
  private retentionMs: number;
  /** Consumo dall'avvio di questa istanza (si azzera dopo l'ibernazione): serve al test di carico. */
  private usage = { since: Date.now(), rowsRead: 0, rowsWritten: 0, wsIn: 0, httpIn: 0 };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = this.metered(ctx.storage.sql);
    this.retentionMs = Number(env.RETENTION_MS) > 0 ? Number(env.RETENTION_MS) : LIMITS.retentionMs;
    this.migrate();
    this.settings = this.loadSettings();
    // Il heartbeat dei client riceve risposta senza svegliare l'oggetto.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
  }

  /** Conta le righe lette/scritte (le stesse metriche su cui Cloudflare misura i limiti). */
  private metered(sql: SqlStorage): SqlStorage {
    const usage = this.usage;
    const exec = sql.exec.bind(sql);
    return new Proxy(sql, {
      get(target, prop) {
        if (prop !== 'exec') {
          const v = Reflect.get(target, prop, target);
          return typeof v === 'function' ? v.bind(target) : v;
        }
        return (query: string, ...bindings: unknown[]) => {
          const cursor = exec(query, ...bindings);
          // I cursori vengono consumati in modo sincrono: a fine turno i contatori sono definitivi.
          queueMicrotask(() => {
            usage.rowsRead += cursor.rowsRead;
            usage.rowsWritten += cursor.rowsWritten;
          });
          return cursor;
        };
      },
    });
  }

  // ------------------------------------------------------------------ schema

  private migrate(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        token_hash TEXT NOT NULL UNIQUE,
        nickname TEXT NOT NULL,
        color TEXT,
        font TEXT,
        banned INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_msg_at INTEGER NOT NULL DEFAULT 0,
        last_nudge_at INTEGER NOT NULL DEFAULT 0,
        last_photo_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY, -- niente AUTOINCREMENT: una riga scritta in meno per messaggio
                                -- (gli id ripartono solo dopo una cancellazione totale, che cambia l'epoca)
        client_id TEXT,
        user_id TEXT,
        nickname TEXT NOT NULL,
        kind TEXT NOT NULL,
        text TEXT NOT NULL DEFAULT '',
        style TEXT,
        photo_id TEXT,
        hidden INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS messages_client ON messages(user_id, client_id)
        WHERE client_id IS NOT NULL;
      DROP INDEX IF EXISTS messages_user; -- coperto da messages_client
      -- Solo i messaggi nascosti (pochi): la riconnessione li trova senza scorrere la storia.
      CREATE INDEX IF NOT EXISTS messages_hidden ON messages(id) WHERE hidden = 1;
      CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        mime TEXT NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        data BLOB NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  private loadSettings(): RoomSettings {
    const s: RoomSettings = { ...DEFAULT_SETTINGS };
    for (const row of this.sql.exec<{ key: string; value: string }>('SELECT key, value FROM settings')) {
      try {
        const v = JSON.parse(row.value);
        if (row.key === 'cleared_before') this.clearedBefore = Number(v) || 0;
        else if (row.key === 'epoch') this.epoch = Number(v) || 1;
        else if (row.key === 'last_global_nudge') this.lastGlobalNudge = Number(v) || 0;
        else if (row.key in s) (s as unknown as Record<string, unknown>)[row.key] = v;
      } catch {
        /* valore corrotto: resta il default */
      }
    }
    return s;
  }

  private saveSetting(key: string, value: unknown): void {
    this.sql.exec(
      'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      JSON.stringify(value),
    );
  }

  // ---------------------------------------------------------------- HTTP

  async fetch(request: Request): Promise<Response> {
    this.usage.httpIn++;
    const role = request.headers.get(ROLE_HEADER) as Role | null;
    const url = new URL(request.url);

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket' || !role) {
        return new Response('Expected websocket', { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      // Tag per ruolo: permette di filtrare con getWebSockets(tag).
      this.ctx.acceptWebSocket(server, [role]);
      const att: Attachment = { role, userId: null };
      server.serializeAttachment(att);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/photo' && request.method === 'POST' && role === 'guest') {
      const result = await this.handlePhotoUpload(request);
      return Response.json(result, { status: result.ok ? 200 : 400 });
    }

    const photoMatch = url.pathname.match(/^\/photo\/([a-z0-9]{16,32})$/);
    if (photoMatch && request.method === 'GET') {
      return this.servePhoto(photoMatch[1]);
    }

    if (url.pathname === '/stats' && role === 'admin') {
      return Response.json(this.stats());
    }

    return new Response('Not found', { status: 404 });
  }

  // ------------------------------------------------------------- WebSocket

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    this.usage.wsIn++;
    if (typeof raw !== 'string' || raw.length > 8192) {
      this.send(ws, err('bad_request'));
      return;
    }
    let msg: AnyClientMsg;
    try {
      msg = JSON.parse(raw);
    } catch {
      this.send(ws, err('bad_request'));
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
      this.send(ws, err('bad_request'));
      return;
    }
    const att = ws.deserializeAttachment() as Attachment;

    try {
      switch (msg.type) {
        case 'join':
          return await this.onJoin(ws, att, msg);
        case 'message':
          return this.onText(ws, att, msg);
        case 'nudge':
          return this.onNudge(ws, att, msg);
        case 'logout':
          if (att.role === 'guest' && att.userId) this.removeUser(att.userId);
          return;
      }
      if (att.role !== 'admin') {
        this.send(ws, err('unauthorized'));
        return;
      }
      switch (msg.type) {
        case 'hide_message':
          return this.hideMessages([Number(msg.id)]);
        case 'ban_user':
          return this.setBanned(String(msg.userId), true);
        case 'unban_user':
          return this.setBanned(String(msg.userId), false);
        case 'set_setting':
          return this.onSetSetting(ws, msg.key, msg.value);
        case 'clear_chat':
          return this.clearChat();
        case 'end_party':
          return this.endParty();
        default:
          this.send(ws, err('bad_request'));
      }
    } catch (e) {
      console.error('webSocketMessage', e);
      this.send(ws, err('bad_request', {}, 'Errore temporaneo, riprova.'));
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      /* già chiuso */
    }
    const att = ws.deserializeAttachment() as Attachment | null;
    if (att?.role === 'guest' && att.userId) this.broadcastCount(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    const att = ws.deserializeAttachment() as Attachment | null;
    if (att?.role === 'guest' && att.userId) this.broadcastCount(ws);
  }

  // ------------------------------------------------------------------ join

  private async onJoin(ws: WebSocket, att: Attachment, msg: { nickname?: unknown; token?: unknown; previousToken?: unknown; lastId?: unknown; clearEpoch?: unknown }): Promise<void> {
    let me: { id: string; nickname: string; token: string } | null = null;

    if (att.role === 'guest') {
      if (this.settings.ended) {
        this.send(ws, err('ended'));
        ws.close(CLOSE.ended, 'ended');
        return;
      }
      let user: UserRow | null = null;
      let token = typeof msg.token === 'string' && msg.token.length <= 128 ? msg.token : '';
      if (token) {
        const hash = await sha256Hex(token);
        user = this.sql.exec<UserRow>('SELECT * FROM users WHERE token_hash = ?', hash).toArray()[0] ?? null;
      }
      if (!user) {
        const nick = checkNickname(msg.nickname);
        if (!nick.ok) {
          this.send(
            ws,
            err('bad_request', {}, nick.reason === 'too_long'
              ? `Il nickname può avere al massimo ${LIMITS.nicknameMaxLength} caratteri.`
              : 'Scegli un nickname.'),
          );
          return;
        }
        // Uscita avvenuta senza rete: si libera ora il vecchio nickname.
        if (typeof msg.previousToken === 'string' && msg.previousToken.length <= 128) {
          const hash = await sha256Hex(msg.previousToken);
          const old = this.sql.exec<UserRow>('SELECT * FROM users WHERE token_hash = ?', hash).toArray()[0];
          if (old) this.removeUser(old.id);
        }
        const taken = new Set(
          this.sql.exec<{ nickname: string }>('SELECT nickname FROM users').toArray().map((r) => r.nickname),
        );
        const nickname = dedupeNickname(nick.value, taken);
        token = randomToken();
        const id = randomId();
        const now = Date.now();
        this.sql.exec(
          'INSERT INTO users(id, token_hash, nickname, created_at) VALUES (?, ?, ?, ?)',
          id,
          await sha256Hex(token),
          nickname,
          now,
        );
        await this.ensureAlarm();
        user = { id, nickname, banned: 0, last_msg_at: 0, last_nudge_at: 0, last_photo_at: 0 };
        this.broadcast({ type: 'user_joined', nickname }, (a) => a.role !== 'guest' || a.userId !== id);
        this.broadcastUsers();
      }
      if (user.banned) {
        this.send(ws, err('banned'));
        ws.close(CLOSE.banned, 'banned');
        return;
      }
      att.userId = user.id;
      ws.serializeAttachment(att);
      me = { id: user.id, nickname: user.nickname, token };
    }

    const lastId = Math.max(0, Math.floor(Number(msg.lastId) || 0));
    const clientEpoch = Math.floor(Number(msg.clearEpoch) || 0);
    const isAdmin = att.role === 'admin';
    const hiddenClause = isAdmin ? '' : 'AND m.hidden = 0';

    let reset = clientEpoch !== this.epoch || lastId === 0;
    let rows: MessageRow[] = [];
    if (!reset) {
      rows = this.sql
        .exec<MessageRow>(
          `${MESSAGE_SELECT} WHERE m.id > ? AND m.id > ? ${hiddenClause} ORDER BY m.id ASC LIMIT ?`,
          lastId,
          this.clearedBefore,
          LIMITS.historyOnWelcome + 1,
        )
        .toArray();
      if (rows.length > LIMITS.historyOnWelcome) reset = true;
    }
    if (reset) {
      rows = this.sql
        .exec<MessageRow>(
          `${MESSAGE_SELECT} WHERE m.id > ? ${hiddenClause} ORDER BY m.id DESC LIMIT ?`,
          this.clearedBefore,
          LIMITS.historyOnWelcome,
        )
        .toArray()
        .reverse();
    }
    // Messaggi già ricevuti dal client e nel frattempo nascosti.
    const hiddenIds =
      reset || isAdmin
        ? []
        : this.sql
            .exec<{ id: number }>(
              'SELECT id FROM messages WHERE hidden = 1 AND id <= ? AND id > ? ORDER BY id DESC LIMIT 500',
              lastId,
              Math.max(this.clearedBefore, lastId - 1000),
            )
            .toArray()
            .map((r) => r.id);

    this.send(ws, {
      type: 'welcome',
      role: att.role,
      me,
      settings: this.settings,
      messages: rows.map((r) => this.toMessage(r, isAdmin, att.userId)),
      hiddenIds,
      reset,
      clearEpoch: this.epoch,
      online: this.onlineCount(),
      users: isAdmin ? this.listUsers() : undefined,
    });
    if (att.role === 'guest') this.broadcastCount();
  }

  // -------------------------------------------------------------- messages

  /** Verifica comune a testo, trillo e foto. Restituisce l'utente o null. */
  private guestCheck(ws: WebSocket | null, att: Attachment, clientId: unknown): UserRow | ErrorOut {
    if (att.role !== 'guest') return err('unauthorized');
    if (!att.userId) return err('not_joined');
    if (!isClientId(clientId)) return err('bad_request');
    const user = this.getUser(att.userId);
    if (!user) return err('not_joined', { clientId });
    if (user.banned) {
      if (ws) {
        this.send(ws, err('banned'));
        ws.close(CLOSE.banned, 'banned');
      }
      return err('banned', { clientId });
    }
    if (this.settings.ended) return err('ended', { clientId });
    if (this.settings.paused) return err('paused', { clientId });
    return user;
  }

  /** Se il messaggio con questo clientId esiste già, lo rimanda al mittente. */
  private replayDuplicate(ws: WebSocket, userId: string, clientId: string): boolean {
    const row = this.sql
      .exec<MessageRow>(`${MESSAGE_SELECT} WHERE m.user_id = ? AND m.client_id = ?`, userId, clientId)
      .toArray()[0];
    if (!row) return false;
    // Il mittente riceve sempre il proprio clientId, anche se il messaggio è
    // stato nascosto: così può toglierlo dalla coda.
    const message = this.toMessage(row, false, userId);
    this.send(ws, { type: 'message', message: row.hidden ? { ...message, hidden: true, text: '', photo: null } : message });
    return true;
  }

  private onText(ws: WebSocket, att: Attachment, msg: { clientId?: unknown; text?: unknown; style?: unknown }): void {
    const user = this.guestCheck(ws, att, msg.clientId);
    if (isErr(user)) return void this.send(ws, user);
    const clientId = msg.clientId as string;
    if (this.replayDuplicate(ws, user.id, clientId)) return;

    const now = Date.now();
    const wait = Math.max(user.last_msg_at, this.lastMsgAt.get(user.id) ?? 0) + LIMITS.messageIntervalMs - now;
    if (wait > 0) {
      return void this.send(
        ws,
        err('rate_limited', { clientId, retryAfterMs: wait }, `Aspetta ${waitText(wait)} prima di scrivere ancora.`),
      );
    }
    const text = checkMessageText(msg.text);
    if (!text.ok) {
      return void this.send(
        ws,
        err(text.reason, { clientId }, text.reason === 'too_long'
          ? `Il messaggio può avere al massimo ${LIMITS.messageMaxLength} caratteri.`
          : undefined),
      );
    }
    const style = sanitizeStyle(msg.style);
    this.lastMsgAt.set(user.id, now);
    this.insertAndBroadcast({
      clientId,
      userId: user.id,
      nickname: user.nickname,
      kind: 'text',
      text: text.value,
      style,
      photoId: null,
      now,
    });
  }

  private onNudge(ws: WebSocket, att: Attachment, msg: { clientId?: unknown }): void {
    const user = this.guestCheck(ws, att, msg.clientId);
    if (isErr(user)) return void this.send(ws, user);
    const clientId = msg.clientId as string;
    if (this.replayDuplicate(ws, user.id, clientId)) return;
    if (!this.settings.nudgesEnabled) {
      return void this.send(ws, err('disabled', { clientId }, "I trilli sono stati disattivati dall'organizzatore."));
    }
    const now = Date.now();
    const userWait = user.last_nudge_at + LIMITS.nudgeUserIntervalMs - now;
    const globalWait = this.lastGlobalNudge + LIMITS.nudgeGlobalIntervalMs - now;
    const wait = Math.max(userWait, globalWait);
    if (wait > 0) {
      const why = userWait >= globalWait
        ? `Puoi inviare un altro trillo tra ${waitText(wait)}.`
        : `Qualcuno ha appena inviato un trillo. Riprova tra ${waitText(wait)}.`;
      return void this.send(ws, err('rate_limited', { clientId, retryAfterMs: wait }, why));
    }
    this.lastGlobalNudge = now;
    this.saveSetting('last_global_nudge', now);
    this.sql.exec('UPDATE users SET last_nudge_at = ? WHERE id = ?', now, user.id);
    const m = this.insertAndBroadcast({
      clientId,
      userId: user.id,
      nickname: user.nickname,
      kind: 'nudge',
      text: '',
      style: null,
      photoId: null,
      now,
    });
    this.broadcast({ type: 'nudge', nickname: user.nickname, messageId: m.id }, (a) => a.role !== 'admin');
  }

  private insertAndBroadcast(p: {
    clientId: string | null;
    userId: string | null;
    nickname: string;
    kind: MessageKind;
    text: string;
    style: TextStyle | null;
    photoId: string | null;
    now: number;
    width?: number;
    height?: number;
  }): ChatMessage {
    const row = this.sql
      .exec<{ id: number }>(
        `INSERT INTO messages(client_id, user_id, nickname, kind, text, style, photo_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        p.clientId,
        p.userId,
        p.nickname,
        p.kind,
        p.text,
        p.style ? JSON.stringify(p.style) : null,
        p.photoId,
        p.now,
      )
      .one();
    const message: ChatMessage = {
      id: row.id,
      clientId: p.clientId,
      userId: p.userId,
      nickname: p.nickname,
      kind: p.kind,
      text: p.text,
      style: p.style,
      photo: p.photoId ? { id: p.photoId, width: p.width ?? 0, height: p.height ?? 0 } : null,
      createdAt: p.now,
    };
    if (p.userId && p.clientId && this.msgCounts) this.msgCounts.set(p.userId, (this.msgCounts.get(p.userId) ?? 0) + 1);
    void this.ensureAlarm();
    // Gli ospiti non ricevono l'id interno degli altri utenti.
    const pub = JSON.stringify({ type: 'message', message: { ...message, userId: null, clientId: null } });
    const own = JSON.stringify({ type: 'message', message });
    const adm = JSON.stringify({ type: 'message', message: { ...message, hidden: false } });
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a) continue;
      if (a.role === 'admin') this.sendRaw(ws, adm);
      else if (a.role === 'guest' && a.userId === p.userId) this.sendRaw(ws, own);
      else if (a.role === 'screen' || a.userId) this.sendRaw(ws, pub);
    }
    return message;
  }

  // ----------------------------------------------------------------- photos

  private async handlePhotoUpload(request: Request): Promise<PhotoUploadResult> {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    const clientId = request.headers.get('x-client-id');
    if (!token || token.length > 128) return { ok: false, error: err('unauthorized') };
    const user = this.sql
      .exec<UserRow>('SELECT * FROM users WHERE token_hash = ?', await sha256Hex(token))
      .toArray()[0];
    if (!user) return { ok: false, error: err('not_joined') };

    const check = this.guestCheck(null, { role: 'guest', userId: user.id }, clientId);
    if (isErr(check)) return { ok: false, error: check };

    // Duplicato: la foto era già arrivata, il client non aveva ricevuto la risposta.
    const dup = this.sql
      .exec<{ id: number }>('SELECT id FROM messages WHERE user_id = ? AND client_id = ?', user.id, clientId)
      .toArray()[0];
    if (dup) return { ok: true, messageId: dup.id };

    if (!this.settings.photosEnabled) {
      return { ok: false, error: err('disabled', { clientId: clientId! }, "Le foto sono state disattivate dall'organizzatore.") };
    }
    const now = Date.now();
    const wait = user.last_photo_at + LIMITS.photoUserIntervalMs - now;
    if (wait > 0) {
      return {
        ok: false,
        error: err('rate_limited', { clientId: clientId!, retryAfterMs: wait }, `Puoi inviare un'altra foto tra ${waitText(wait)}.`),
      };
    }
    const declared = Number(request.headers.get('content-length') || 0);
    if (declared > LIMITS.photoMaxBytes) return { ok: false, error: err('too_large', { clientId: clientId! }) };
    const buf = new Uint8Array(await request.arrayBuffer());
    if (buf.byteLength > LIMITS.photoMaxBytes) return { ok: false, error: err('too_large', { clientId: clientId! }) };
    const info = sniffImage(buf);
    if (!info) return { ok: false, error: err('bad_image', { clientId: clientId! }) };

    const photoId = randomId(20);
    this.sql.exec(
      'INSERT INTO photos(id, user_id, mime, width, height, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      photoId,
      user.id,
      info.mime,
      info.width,
      info.height,
      buf,
      now,
    );
    this.sql.exec('UPDATE users SET last_photo_at = ? WHERE id = ?', now, user.id);
    const m = this.insertAndBroadcast({
      clientId: clientId!,
      userId: user.id,
      nickname: user.nickname,
      kind: 'photo',
      text: '',
      style: null,
      photoId,
      now,
      width: info.width,
      height: info.height,
    });
    return { ok: true, messageId: m.id };
  }

  private servePhoto(id: string): Response {
    const row = this.sql
      .exec<{ mime: string; data: ArrayBuffer; hidden: number | null }>(
        `SELECT p.mime, p.data, m.hidden FROM photos p LEFT JOIN messages m ON m.photo_id = p.id WHERE p.id = ?`,
        id,
      )
      .toArray()[0];
    if (!row || row.hidden) return new Response('Not found', { status: 404 });
    return new Response(row.data, {
      headers: {
        'content-type': row.mime,
        'cache-control': 'private, max-age=86400, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  // ------------------------------------------------------------ moderation

  private hideMessages(ids: number[]): void {
    const valid = ids.filter((n) => Number.isInteger(n) && n > 0);
    if (!valid.length) return;
    const hidden: number[] = [];
    for (const id of valid) {
      const row = this.sql
        .exec<{ id: number; photo_id: string | null }>(
          'UPDATE messages SET hidden = 1 WHERE id = ? AND hidden = 0 RETURNING id, photo_id',
          id,
        )
        .toArray()[0];
      if (!row) continue;
      hidden.push(row.id);
      // Privacy: la foto nascosta viene eliminata, non solo oscurata.
      if (row.photo_id) this.sql.exec('DELETE FROM photos WHERE id = ?', row.photo_id);
    }
    if (hidden.length) this.broadcast({ type: 'message_hidden', ids: hidden });
  }

  /**
   * Elimina chi esce volontariamente; i suoi messaggi restano in chat.
   * Chi è bannato resta, altrimenti l'uscita annullerebbe il ban.
   */
  private removeUser(userId: string): void {
    const user = this.getUser(userId);
    if (!user || user.banned) return;
    this.sql.exec('DELETE FROM users WHERE id = ?', userId);
    this.lastMsgAt.delete(userId);
    this.msgCounts?.delete(userId);
    for (const ws of this.ctx.getWebSockets('guest')) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.userId === userId) ws.serializeAttachment({ role: 'guest', userId: null } satisfies Attachment);
    }
    this.broadcastCount();
    this.broadcastUsers();
  }

  private setBanned(userId: string, banned: boolean): void {
    const user = this.getUser(userId);
    if (!user) return;
    this.sql.exec('UPDATE users SET banned = ? WHERE id = ?', banned ? 1 : 0, userId);
    if (banned) {
      const ids = this.sql
        // client_id IS NOT NULL: tutti i messaggi degli ospiti lo hanno e così si usa l'indice.
        .exec<{ id: number }>('SELECT id FROM messages WHERE user_id = ? AND client_id IS NOT NULL AND hidden = 0', userId)
        .toArray()
        .map((r) => r.id);
      this.hideMessages(ids);
      for (const ws of this.ctx.getWebSockets('guest')) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (a?.userId === userId) {
          this.send(ws, err('banned'));
          try {
            ws.close(CLOSE.banned, 'banned');
          } catch {
            /* ignore */
          }
          // Esclude subito il socket dal conteggio.
          ws.serializeAttachment({ role: 'guest', userId: null } satisfies Attachment);
        }
      }
      this.broadcastCount();
    }
    this.broadcastUsers();
  }

  private onSetSetting(ws: WebSocket, key: unknown, value: unknown): void {
    const s = this.settings;
    switch (key) {
      case 'partyName': {
        const v = checkNickname(typeof value === 'string' ? value.slice(0, 200) : '');
        if (!v.ok || [...v.value].length > LIMITS.partyNameMaxLength) {
          return void this.send(ws, err('bad_request', {}, `Il nome può avere da 1 a ${LIMITS.partyNameMaxLength} caratteri.`));
        }
        s.partyName = v.value;
        break;
      }
      case 'paused':
      case 'photosEnabled':
      case 'nudgesEnabled':
      case 'ended':
        if (typeof value !== 'boolean') return void this.send(ws, err('bad_request'));
        s[key] = value;
        break;
      case 'volume': {
        const n = Number(value);
        if (!Number.isFinite(n)) return void this.send(ws, err('bad_request'));
        s.volume = Math.max(0, Math.min(100, Math.round(n)));
        break;
      }
      default:
        return void this.send(ws, err('bad_request'));
    }
    this.saveSetting(key, s[key as keyof RoomSettings]);
    this.broadcast({ type: 'settings', settings: s });
  }

  private clearChat(): void {
    const max = this.sql.exec<{ m: number | null }>('SELECT MAX(id) AS m FROM messages').one().m ?? 0;
    this.clearedBefore = max;
    this.epoch += 1;
    this.saveSetting('cleared_before', max);
    this.saveSetting('epoch', this.epoch);
    this.broadcast({ type: 'history_cleared', clearEpoch: this.epoch });
  }

  private endParty(): void {
    this.wipeData();
    this.settings.ended = true;
    this.saveSetting('ended', true);
    for (const ws of this.ctx.getWebSockets('guest')) {
      this.send(ws, err('ended'));
      try {
        ws.close(CLOSE.ended, 'ended');
      } catch {
        /* ignore */
      }
      ws.serializeAttachment({ role: 'guest', userId: null } satisfies Attachment);
    }
    this.broadcast({ type: 'history_cleared', clearEpoch: this.epoch });
    this.broadcast({ type: 'settings', settings: this.settings });
    this.broadcastUsers();
    this.broadcastCount();
  }

  /** Cancella messaggi, foto e utenti. Gli id dei messaggi non vengono riusati. */
  private wipeData(): void {
    this.sql.exec('DELETE FROM messages');
    this.sql.exec('DELETE FROM photos');
    this.sql.exec('DELETE FROM users');
    this.lastMsgAt.clear();
    this.msgCounts = null;
    this.clearedBefore = 0;
    this.epoch += 1;
    this.saveSetting('cleared_before', 0);
    this.saveSetting('epoch', this.epoch);
  }

  // ------------------------------------------------------------------ alarm

  private async ensureAlarm(): Promise<void> {
    if (this.alarmChecked) return;
    this.alarmChecked = true;
    const current = await this.ctx.storage.getAlarm();
    if (current === null) await this.ctx.storage.setAlarm(Date.now() + this.retentionMs);
  }

  async alarm(): Promise<void> {
    const last = this.sql
      .exec<{ t: number | null }>(
        'SELECT MAX(t) AS t FROM (SELECT MAX(created_at) AS t FROM messages UNION ALL SELECT MAX(created_at) FROM users)',
      )
      .one().t;
    const now = Date.now();
    if (last !== null && now - last < this.retentionMs) {
      await this.ctx.storage.setAlarm(last + this.retentionMs);
      return;
    }
    // 48 ore senza attività: si cancella tutto, impostazioni comprese.
    this.wipeData();
    const epoch = this.epoch;
    this.sql.exec("DELETE FROM settings WHERE key NOT IN ('epoch')");
    this.settings = { ...DEFAULT_SETTINGS };
    this.epoch = epoch;
    this.alarmChecked = false;
    this.broadcast({ type: 'history_cleared', clearEpoch: this.epoch });
    this.broadcast({ type: 'settings', settings: this.settings });
  }

  // ---------------------------------------------------------------- helpers

  private getUser(id: string): UserRow | null {
    return this.sql.exec<UserRow>('SELECT * FROM users WHERE id = ?', id).toArray()[0] ?? null;
  }

  /** `viewer`: l'utente che riceve; vede clientId e userId solo dei propri messaggi. */
  private toMessage(r: MessageRow, admin: boolean, viewer: string | null = null): ChatMessage {
    const own = viewer !== null && r.user_id === viewer;
    let style: TextStyle | null = null;
    if (r.style) {
      try {
        style = sanitizeStyle(JSON.parse(r.style));
      } catch {
        style = null;
      }
    }
    return {
      id: r.id,
      clientId: admin || own ? r.client_id : null,
      userId: admin || own ? r.user_id : null,
      nickname: r.nickname,
      kind: r.kind as MessageKind,
      text: r.text,
      style,
      photo: r.photo_id && !r.hidden ? { id: r.photo_id, width: r.width ?? 0, height: r.height ?? 0 } : null,
      hidden: admin ? r.hidden === 1 : undefined,
      createdAt: r.created_at,
    };
  }

  private listUsers(): AdminUser[] {
    const online = new Set<string>();
    for (const ws of this.ctx.getWebSockets('guest')) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.userId) online.add(a.userId);
    }
    const counts = this.messageCounts();
    return this.sql
      .exec<{ id: string; nickname: string; banned: number; created_at: number }>(
        'SELECT id, nickname, banned, created_at FROM users ORDER BY created_at DESC LIMIT 500',
      )
      .toArray()
      .map((r) => ({
        id: r.id,
        nickname: r.nickname,
        banned: r.banned === 1,
        online: online.has(r.id),
        messages: counts.get(r.id) ?? 0,
        createdAt: r.created_at,
      }));
  }

  private messageCounts(): Map<string, number> {
    if (!this.msgCounts) {
      this.msgCounts = new Map();
      const rows = this.sql.exec<{ user_id: string; n: number }>(
        'SELECT user_id, COUNT(*) AS n FROM messages WHERE client_id IS NOT NULL GROUP BY user_id',
      );
      for (const r of rows) this.msgCounts.set(r.user_id, r.n);
    }
    return this.msgCounts;
  }

  private onlineCount(exclude?: WebSocket): number {
    const ids = new Set<string>();
    for (const ws of this.ctx.getWebSockets('guest')) {
      if (ws === exclude || ws.readyState !== WebSocket.OPEN) continue;
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.userId) ids.add(a.userId);
    }
    return ids.size;
  }

  private broadcastCount(exclude?: WebSocket): void {
    this.broadcast({ type: 'user_count', online: this.onlineCount(exclude) });
  }

  private broadcastUsers(): void {
    const admins = this.ctx.getWebSockets('admin');
    if (!admins.length) return;
    const data = JSON.stringify({ type: 'users', users: this.listUsers() } satisfies ServerToClient);
    for (const ws of admins) this.sendRaw(ws, data);
  }

  private stats() {
    const one = (q: string) => this.sql.exec<{ n: number }>(q).one().n;
    return {
      // MAX(id) legge una riga sola; COUNT(*) leggerebbe tutta la tabella a ogni aggiornamento.
      messages: one('SELECT COALESCE(MAX(id), 0) AS n FROM messages'),
      photos: one('SELECT COUNT(*) AS n FROM photos'),
      photoBytes: one('SELECT COALESCE(SUM(LENGTH(data)), 0) AS n FROM photos'),
      users: one('SELECT COUNT(*) AS n FROM users'),
      sockets: this.ctx.getWebSockets().length,
      online: this.onlineCount(),
      dbBytes: this.sql.databaseSize,
      usage: { ...this.usage },
    };
  }

  /** Invia a tutti i socket che hanno fatto l'accesso (e a proiettore/admin). */
  private broadcast(msg: ServerToClient, filter?: (a: Attachment) => boolean): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (!a) continue;
      if (a.role === 'guest' && !a.userId) continue;
      if (filter && !filter(a)) continue;
      this.sendRaw(ws, data);
    }
  }

  private send(ws: WebSocket, msg: ServerToClient): void {
    this.sendRaw(ws, JSON.stringify(msg));
  }

  private sendRaw(ws: WebSocket, data: string): void {
    try {
      ws.send(data);
    } catch {
      /* socket in chiusura */
    }
  }
}
