import type { Room } from './room';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  ASSETS: Fetcher;
  /** Secret: chiave del pannello admin. */
  ADMIN_KEY: string;
  /** Secret: chiave del proiettore. */
  SCREEN_KEY: string;
  /** Secret: codice stanza contenuto nel QR. */
  /** Facoltativo: se manca, gli ospiti entrano senza codice. */
  ROOM_CODE?: string;
  /** Facoltativo: indirizzo pubblico da mettere nel QR (es. piano B in LAN). */
  PUBLIC_URL?: string;
  /** Solo per i test: sostituisce le 48 ore di conservazione (millisecondi). */
  RETENTION_MS?: string;
}

/** Header interno con cui il Worker comunica il ruolo al Durable Object. */
export const ROLE_HEADER = 'x-nenechat-role';
