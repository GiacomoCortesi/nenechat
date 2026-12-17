import type { ChatMessage, ServerToClient, WelcomeOut } from '../../shared/protocol';

/**
 * Elenco messaggi lato client: dedup per id, ordine crescente,
 * finestra massima, rimozione dei nascosti e svuotamento.
 */
export class ChatStore {
  messages: ChatMessage[] = [];
  lastId = 0;
  clearEpoch = 0;

  constructor(private max: number, private keepHidden = false) {}

  applyWelcome(w: WelcomeOut): void {
    if (w.reset) {
      this.messages = [];
    } else if (w.hiddenIds.length) {
      this.remove(w.hiddenIds);
    }
    for (const m of w.messages) this.add(m);
    this.clearEpoch = w.clearEpoch;
    if (w.reset) this.lastId = w.messages.length ? w.messages[w.messages.length - 1].id : this.lastId;
  }

  /** Restituisce true se il messaggio è nuovo. */
  add(m: ChatMessage): boolean {
    if (m.id > this.lastId) this.lastId = m.id;
    const list = this.messages;
    const last = list[list.length - 1];
    if (!last || m.id > last.id) {
      list.push(m);
    } else {
      const idx = list.findIndex((x) => x.id >= m.id);
      if (idx >= 0 && list[idx].id === m.id) {
        list[idx] = m;
        return false;
      }
      list.splice(idx < 0 ? list.length : idx, 0, m);
    }
    if (list.length > this.max) list.splice(0, list.length - this.max);
    return true;
  }

  remove(ids: number[]): ChatMessage[] {
    const set = new Set(ids);
    const removed: ChatMessage[] = [];
    if (this.keepHidden) {
      this.messages = this.messages.map((m) => {
        if (!set.has(m.id)) return m;
        removed.push(m);
        return { ...m, hidden: true, photo: null };
      });
    } else {
      this.messages = this.messages.filter((m) => {
        if (set.has(m.id)) {
          removed.push(m);
          return false;
        }
        return true;
      });
    }
    return removed;
  }

  clear(epoch: number): void {
    this.messages = [];
    this.clearEpoch = epoch;
  }

  /** Gestione standard degli eventi che toccano l'elenco. */
  handle(msg: ServerToClient): boolean {
    switch (msg.type) {
      case 'welcome':
        this.applyWelcome(msg);
        return true;
      case 'message':
        this.add(msg.message);
        return true;
      case 'message_hidden':
        this.remove(msg.ids);
        return true;
      case 'history_cleared':
        this.clear(msg.clearEpoch);
        return true;
      default:
        return false;
    }
  }
}
