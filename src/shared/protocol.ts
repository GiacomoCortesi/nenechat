/**
 * Protocollo WebSocket condiviso tra client e server (JSON).
 */

export type Role = 'guest' | 'screen' | 'admin';

export type MessageKind = 'text' | 'nudge' | 'photo' | 'system';

export interface TextStyle {
  font: string;
  color: string;
  bold: boolean;
  italic: boolean;
}

export interface ChatMessage {
  id: number;
  clientId: string | null;
  userId: string | null;
  nickname: string;
  kind: MessageKind;
  text: string;
  style: TextStyle | null;
  photo: PhotoRef | null;
  /** Solo per l'admin: i messaggi nascosti non arrivano agli altri. */
  hidden?: boolean;
  createdAt: number;
}

export interface PhotoRef {
  id: string;
  width: number;
  height: number;
}

export interface RoomSettings {
  partyName: string;
  paused: boolean;
  photosEnabled: boolean;
  nudgesEnabled: boolean;
  volume: number;
  ended: boolean;
}

export interface Me {
  id: string;
  nickname: string;
  token: string;
}

export interface AdminUser {
  id: string;
  nickname: string;
  banned: boolean;
  online: boolean;
  messages: number;
  createdAt: number;
}

export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'banned'
  | 'paused'
  | 'rate_limited'
  | 'too_long'
  | 'empty'
  | 'disabled'
  | 'ended'
  | 'not_joined'
  | 'too_large'
  | 'bad_image';

// ---------- client → server ----------

export interface JoinMsg {
  type: 'join';
  /** Solo ospiti: nickname scelto (ignorato se il token è valido). */
  nickname?: string;
  /** Solo ospiti: token di sessione salvato localmente. */
  token?: string;
  /** Solo ospiti: token della sessione da cui si è usciti, da eliminare. */
  previousToken?: string;
  /** Ultimo id messaggio ricevuto (0 = nessuno). */
  lastId: number;
  /** Ultima "epoca" di svuotamento vista. */
  clearEpoch?: number;
}

export interface SendMsg {
  type: 'message';
  clientId: string;
  text: string;
  style: TextStyle;
}

export interface NudgeMsg {
  type: 'nudge';
  clientId: string;
}

// ---------- admin → server ----------

export interface HideMsg {
  type: 'hide_message';
  id: number;
}
export interface BanMsg {
  type: 'ban_user';
  userId: string;
}
export interface UnbanMsg {
  type: 'unban_user';
  userId: string;
}
export interface SetSettingMsg {
  type: 'set_setting';
  key: keyof RoomSettings;
  value: unknown;
}
export interface ClearChatMsg {
  type: 'clear_chat';
}
export interface EndPartyMsg {
  type: 'end_party';
}

/** L'ospite esce: il suo utente viene eliminato e il nickname torna libero. */
export interface LogoutMsg {
  type: 'logout';
}

export type ClientToServer = JoinMsg | SendMsg | NudgeMsg | LogoutMsg;
export type AdminToServer =
  | HideMsg
  | BanMsg
  | UnbanMsg
  | SetSettingMsg
  | ClearChatMsg
  | EndPartyMsg;
export type AnyClientMsg = ClientToServer | AdminToServer;

// ---------- server → client ----------

export interface WelcomeOut {
  type: 'welcome';
  role: Role;
  me: Me | null;
  settings: RoomSettings;
  /** Messaggi visibili (o tutti per l'admin) successivi a lastId. */
  messages: ChatMessage[];
  /** Id <= lastId nascosti nel frattempo. */
  hiddenIds: number[];
  /** Se true il client deve scartare tutto ciò che ha e usare `messages`. */
  reset: boolean;
  clearEpoch: number;
  online: number;
  /** Solo admin. */
  users?: AdminUser[];
}

export interface MessageOut {
  type: 'message';
  message: ChatMessage;
}
export interface NudgeOut {
  type: 'nudge';
  nickname: string;
  messageId: number;
}
export interface HiddenOut {
  type: 'message_hidden';
  ids: number[];
}
export interface ClearedOut {
  type: 'history_cleared';
  clearEpoch: number;
}
export interface JoinedOut {
  type: 'user_joined';
  nickname: string;
}
export interface CountOut {
  type: 'user_count';
  online: number;
}
export interface SettingsOut {
  type: 'settings';
  settings: RoomSettings;
}
export interface UsersOut {
  type: 'users';
  users: AdminUser[];
}
export interface ErrorOut {
  type: 'error';
  code: ErrorCode;
  message: string;
  clientId?: string;
  retryAfterMs?: number;
}

export type ServerToClient =
  | WelcomeOut
  | MessageOut
  | NudgeOut
  | HiddenOut
  | ClearedOut
  | JoinedOut
  | CountOut
  | SettingsOut
  | UsersOut
  | ErrorOut;

/** Codici di chiusura WebSocket applicativi. */
export const CLOSE = {
  banned: 4001,
  ended: 4002,
  unauthorized: 4003,
  replaced: 4004,
} as const;

/** Testo di heartbeat gestito dall'auto-risposta del Durable Object. */
export const PING = 'ping';
export const PONG = 'pong';

export interface PhotoUploadResult {
  ok: boolean;
  messageId?: number;
  error?: ErrorOut;
}
