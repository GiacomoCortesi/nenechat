import { render } from 'preact';
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { LIMITS } from '../../shared/config';
import type { AdminToServer, AdminUser, RoomSettings, ServerToClient } from '../../shared/protocol';
import { KeyForm, useAuth } from '../lib/auth';
import { ChatStore } from '../lib/chat-store';
import { QrCode } from '../lib/qr';
import { downloadInvitePng, PrintInvite } from '../lib/invite';
import { RoomSocket, type SocketStatus } from '../lib/socket';
import { icon, MessageView, PhotoLightbox, XpDialog, XpWindow, type DialogSpec } from '../lib/ui';
import '../styles/xp.css';
import '../styles/msn.css';
import './admin.css';

function App() {
  const [auth, submitKey] = useAuth('admin');
  if (auth === 'ok') return <Panel />;
  return (
    <div class="admin-app center">
      {auth === 'need-key' ? (
        <KeyForm title="Pannello organizzatore" onSubmit={submitKey} />
      ) : (
        <p class="admin-wait">{auth === 'offline' ? 'Connessione assente, nuovo tentativo…' : 'Caricamento…'}</p>
      )}
    </div>
  );
}

type Tab = 'messages' | 'users' | 'settings';

interface Stats {
  messages: number;
  photos: number;
  photoBytes: number;
  users: number;
  sockets: number;
  online: number;
  dbBytes: number;
}

function Panel() {
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const store = useMemo(() => new ChatStore(400, true), []);
  const [viewerId, setViewerId] = useState<number | null>(null);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [settings, setSettings] = useState<RoomSettings | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [online, setOnline] = useState(0);
  const [tab, setTab] = useState<Tab>('messages');
  const [dialog, setDialog] = useState<(DialogSpec & { then?: (v: string) => void }) | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [info, setInfo] = useState<{ joinUrl: string; host: string } | null>(null);
  const sockRef = useRef<RoomSocket | undefined>(undefined);
  const toastTimer = useRef<number | undefined>(undefined);

  const flash = (t: string) => {
    setToast(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2500);
  };

  const onMessage = (msg: ServerToClient) => {
    if (store.handle(msg)) {
      if (msg.type === 'welcome') {
        setSettings(msg.settings);
        setOnline(msg.online);
        if (msg.users) setUsers(msg.users);
      }
      rerender(0);
      return;
    }
    switch (msg.type) {
      case 'settings':
        setSettings(msg.settings);
        return;
      case 'users':
        setUsers(msg.users);
        return;
      case 'user_count':
        setOnline(msg.online);
        return;
      case 'error':
        setDialog({ title: 'Pannello organizzatore', text: msg.message, kind: 'error' });
        return;
    }
  };
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    const sock = new RoomSocket({
      role: 'admin',
      onOpen: () => sock.send({ type: 'join', lastId: store.lastId, clearEpoch: store.clearEpoch }),
      onMessage: (m) => onMessageRef.current(m),
      onStatus: setStatus,
      onFatal: () => location.reload(),
    });
    sockRef.current = sock;
    sock.start();
    return () => sock.stop();
  }, []);

  useEffect(() => {
    if (tab !== 'settings') return;
    const load = () =>
      fetch('/api/stats', { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .then((s) => s && setStats(s as Stats))
        .catch(() => {});
    void load();
    if (!info) {
      fetch('/api/screen-info', { credentials: 'same-origin' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d?.ok && setInfo(d))
        .catch(() => {});
    }
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [tab]);

  const send = (m: AdminToServer, okText?: string) => {
    if (sockRef.current?.send(m)) {
      if (okText) flash(okText);
    } else {
      setDialog({ title: 'Pannello organizzatore', text: 'Non connesso. Riprova tra qualche secondo.', kind: 'warning' });
    }
  };

  const confirm = (title: string, text: string, label: string, run: () => void) =>
    setDialog({
      title,
      text,
      kind: 'warning',
      buttons: [
        { label, value: 'yes', danger: true },
        { label: 'Annulla', value: 'no', default: true },
      ],
      then: (v) => v === 'yes' && run(),
    });

  const setSetting = <K extends keyof RoomSettings>(key: K, value: RoomSettings[K]) =>
    send({ type: 'set_setting', key, value });

  const banUser = (userId: string | null, nickname: string) => {
    if (!userId) return;
    confirm(
      'Banna utente',
      `Bannare "${nickname}"? Verrà disconnesso, non potrà più scrivere e tutti i suoi messaggi spariranno dallo schermo.`,
      'Banna',
      () => send({ type: 'ban_user', userId }, `${nickname} bannato`),
    );
  };

  const messages = [...store.messages].reverse();
  const userMap = new Map(users.map((u) => [u.id, u]));

  return (
    <div class="admin-app">
      <XpWindow title={`Organizzatore - ${settings?.partyName ?? 'Nene Chat'}`} iconName="key" class="admin-window" controls={['min', 'close']}>
        <div class="admin-head">
          <span class={`admin-dot ${status}`} />
          <span>{status === 'online' ? 'Connesso' : status === 'connecting' ? 'Connessione…' : 'Disconnesso, riprovo…'}</span>
          <span class="admin-online">
            <img src={icon('people')} alt="" /> {online} online
          </span>
          {settings?.paused && <span class="admin-badge">IN PAUSA</span>}
          {settings?.ended && <span class="admin-badge ended">TERMINATA</span>}
        </div>
        <div class="admin-tabs xp-tabs" role="tablist">
          <button type="button" role="tab" class={`xp-tab ${tab === 'messages' ? 'active' : ''}`} onClick={() => setTab('messages')}>
            Messaggi
          </button>
          <button type="button" role="tab" class={`xp-tab ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
            Utenti ({users.length})
          </button>
          <button type="button" role="tab" class={`xp-tab ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
            Impostazioni
          </button>
        </div>
        <div class="xp-tabpanel admin-panel">
          {tab === 'messages' && (
            <div class="admin-list">
              {messages.length === 0 && <p class="admin-empty">Nessun messaggio.</p>}
              {messages.map((m) => {
                const u = m.userId ? userMap.get(m.userId) : undefined;
                return (
                  <div class={`admin-item ${m.hidden ? 'hidden' : ''}`} key={m.id}>
                    <MessageView m={m} showTime onOpenPhoto={setViewerId} />
                    <div class="admin-actions">
                      {m.hidden ? (
                        <span class="admin-note">Nascosto</span>
                      ) : (
                        <button
                          type="button"
                          class="xp-button"
                          onClick={() => send({ type: 'hide_message', id: m.id }, 'Messaggio nascosto')}
                        >
                          Nascondi
                        </button>
                      )}
                      {m.userId &&
                        u &&
                        (u.banned ? (
                          <span class="admin-note">Utente bannato</span>
                        ) : (
                          <button type="button" class="xp-button danger" onClick={() => banUser(m.userId, m.nickname)}>
                            Banna
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'users' && (
            <div class="admin-list">
              {users.length === 0 && <p class="admin-empty">Nessun utente.</p>}
              {users.map((u) => (
                <div class={`admin-user ${u.banned ? 'banned' : ''}`} key={u.id}>
                  <span class={`admin-dot ${u.online ? 'online' : 'offline'}`} title={u.online ? 'Online' : 'Offline'} />
                  <span class="admin-user-name">{u.nickname}</span>
                  <span class="admin-user-count">{u.messages} msg</span>
                  {u.banned ? (
                    <button
                      type="button"
                      class="xp-button"
                      onClick={() => send({ type: 'unban_user', userId: u.id }, `${u.nickname} riammesso`)}
                    >
                      Riammetti
                    </button>
                  ) : (
                    <button type="button" class="xp-button danger" onClick={() => banUser(u.id, u.nickname)}>
                      Banna
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {tab === 'settings' && settings && (
            <div class="admin-settings">
              <fieldset class="xp-group">
                <legend>Conversazione</legend>
                <label class="xp-check big">
                  <input type="checkbox" checked={settings.paused} onChange={(e) => setSetting('paused', e.currentTarget.checked)} />
                  Metti in pausa la chat
                </label>
                <label class="xp-check big">
                  <input
                    type="checkbox"
                    checked={settings.photosEnabled}
                    onChange={(e) => setSetting('photosEnabled', e.currentTarget.checked)}
                  />
                  Foto attive
                </label>
                <label class="xp-check big">
                  <input
                    type="checkbox"
                    checked={settings.nudgesEnabled}
                    onChange={(e) => setSetting('nudgesEnabled', e.currentTarget.checked)}
                  />
                  Trilli attivi
                </label>
              </fieldset>

              <fieldset class="xp-group">
                <legend>Proiettore</legend>
                <PartyNameField value={settings.partyName} onSave={(v) => send({ type: 'set_setting', key: 'partyName', value: v }, 'Nome aggiornato')} />
                <label class="xp-label" for="vol">
                  Volume dei suoni: <b>{settings.volume}%</b>
                </label>
                <input
                  id="vol"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={settings.volume}
                  class="xp-range"
                  onChange={(e) => setSetting('volume', Number(e.currentTarget.value))}
                />
                <button
                  type="button"
                  class="xp-button wide"
                  onClick={() =>
                    confirm('Svuota schermo', 'Cancellare tutti i messaggi dallo schermo e dai telefoni? Gli utenti restano collegati.', 'Svuota', () =>
                      send({ type: 'clear_chat' }, 'Schermo svuotato'),
                    )
                  }
                >
                  Svuota schermo
                </button>
              </fieldset>

              <fieldset class="xp-group">
                <legend>Fine serata</legend>
                {settings.ended ? (
                  <button type="button" class="xp-button wide" onClick={() => setSetting('ended', false)}>
                    Riapri la festa
                  </button>
                ) : (
                  <button
                    type="button"
                    class="xp-button danger wide"
                    onClick={() =>
                      confirm(
                        'Termina festa',
                        'Terminare la festa? Tutti gli ospiti verranno disconnessi e messaggi, foto e utenti saranno cancellati definitivamente. Non si può annullare.',
                        'Termina festa',
                        () => send({ type: 'end_party' }, 'Festa terminata'),
                      )
                    }
                  >
                    Termina festa…
                  </button>
                )}
                <p class="admin-hint">I dati vengono comunque cancellati in automatico 48 ore dopo l'ultimo messaggio.</p>
              </fieldset>

              {info && (
                <fieldset class="xp-group">
                  <legend>Invito</legend>
                  <div class="admin-invite">
                    <QrCode text={info.joinUrl} class="admin-qr" />
                    <div>
                      <div class="admin-invite-url">{info.joinUrl}</div>
                    </div>
                  </div>
                  <div class="admin-row-buttons">
                    <button class="xp-button" onClick={() => print()}>
                      Stampa invito…
                    </button>
                    <button
                      class="xp-button"
                      onClick={() => void downloadInvitePng({ partyName: settings.partyName, ...info })}
                    >
                      Scarica PNG
                    </button>
                  </div>
                  <p class="admin-hint">Per un PDF scegli «Salva come PDF» nella finestra di stampa.</p>
                </fieldset>
              )}

              {stats && (
                <fieldset class="xp-group">
                  <legend>Statistiche</legend>
                  <table class="admin-stats">
                    <tbody>
                      <tr><td>Messaggi</td><td>{stats.messages}</td></tr>
                      <tr><td>Foto</td><td>{stats.photos} ({(stats.photoBytes / 1024 / 1024).toFixed(1)} MB)</td></tr>
                      <tr><td>Utenti</td><td>{stats.users} ({stats.online} online)</td></tr>
                      <tr><td>Connessioni</td><td>{stats.sockets}</td></tr>
                      <tr><td>Database</td><td>{(stats.dbBytes / 1024 / 1024).toFixed(1)} MB</td></tr>
                    </tbody>
                  </table>
                  <p class="admin-hint">
                    Limiti: messaggi {LIMITS.messageMaxLength} caratteri, 1 ogni {LIMITS.messageIntervalMs / 1000} s; foto max{' '}
                    {LIMITS.photoMaxBytes / 1024} KB.
                  </p>
                </fieldset>
              )}
            </div>
          )}
        </div>
      </XpWindow>
      {viewerId !== null && (
        <PhotoLightbox m={store.messages.find((m) => m.id === viewerId)} onClose={() => setViewerId(null)} />
      )}
      {info && settings && <PrintInvite partyName={settings.partyName} {...info} />}
      {toast && <div class="xp-balloon admin-toast">{toast}</div>}
      {dialog && (
        <XpDialog
          {...dialog}
          onAnswer={(v) => {
            const then = dialog.then;
            setDialog(null);
            then?.(v);
          }}
        />
      )}
    </div>
  );
}

function PartyNameField({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <form
      class="admin-name"
      onSubmit={(e) => {
        e.preventDefault();
        if (v.trim() && v !== value) onSave(v.trim());
      }}
    >
      <label class="xp-label" for="pname">
        Nome della festa:
      </label>
      <div class="admin-name-row">
        <input id="pname" class="xp-input" value={v} maxLength={LIMITS.partyNameMaxLength} onInput={(e) => setV(e.currentTarget.value)} />
        <button type="submit" class="xp-button" disabled={!v.trim() || v === value}>
          Salva
        </button>
      </div>
    </form>
  );
}

render(<App />, document.getElementById('app')!);
