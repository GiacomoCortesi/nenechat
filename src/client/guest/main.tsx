import { render } from 'preact';
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { DEFAULT_COLOR, DEFAULT_FONT, LIMITS } from '../../shared/config';
import type { ChatMessage, ErrorOut, RoomSettings, ServerToClient, TextStyle } from '../../shared/protocol';
import { charLength, checkNickname, sanitizeStyle } from '../../shared/validate';
import { play, unlockAudio, setVolume } from '../lib/audio';
import { ChatStore } from '../lib/chat-store';
import { preparePhoto, type PreparedPhoto } from '../lib/photo';
import { makeId, RoomSocket, type SocketStatus } from '../lib/socket';
import { load, remove, save } from '../lib/storage';
import { restartAnimation } from '../lib/dom';
import {
  EmoticonPicker,
  icon,
  MessageView,
  RichText,
  StylePicker,
  useStickToBottom,
  XpDialog,
  styleToCss,
  XpWindow,
  type DialogSpec,
} from '../lib/ui';
import '../styles/xp.css';
import '../styles/msn.css';
import './guest.css';

// ------------------------------------------------------------------ storage

const K = {
  code: 'nc_code',
  token: 'nc_token',
  nick: 'nc_nick',
  style: 'nc_style',
  outbox: 'nc_outbox',
};

interface OutItem {
  clientId: string;
  kind: 'text' | 'nudge';
  text?: string;
  style?: TextStyle;
  createdAt: number;
}

function readCodeFromUrl(): string | null {
  const url = new URL(location.href);
  const c = url.searchParams.get('c') ?? (url.hash.startsWith('#c=') ? url.hash.slice(3) : null);
  if (c) {
    url.searchParams.delete('c');
    if (url.hash.startsWith('#c=')) url.hash = '';
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  return c ? c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32) : null;
}

// ------------------------------------------------------------- viewport

/** Mantiene l'area di scrittura visibile con la tastiera aperta (iOS/Android). */
function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    const update = () => {
      const h = vv ? vv.height : window.innerHeight;
      const top = vv ? vv.offsetTop : 0;
      root.style.setProperty('--app-h', `${Math.round(h)}px`);
      root.style.setProperty('--app-top', `${Math.round(top)}px`);
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
}

// ------------------------------------------------------------------- app

type Phase = 'login' | 'chat' | 'ended' | 'banned';

function App() {
  useVisualViewport();
  const [code, setCode] = useState<string | null>(() => {
    const fromUrl = readCodeFromUrl();
    const stored = load<string>(K.code);
    if (fromUrl && fromUrl !== stored) {
      save(K.code, fromUrl);
      // Nuova festa: il vecchio token non vale più.
      if (stored) remove(K.token);
    }
    return fromUrl ?? stored ?? null;
  });
  const [phase, setPhase] = useState<Phase>(() => (load<string>(K.token) && code !== null ? 'chat' : 'login'));
  const [dialog, setDialog] = useState<(DialogSpec & { then?: (v: string) => void }) | null>(null);

  const showError = (title: string, text: string, kind: DialogSpec['kind'] = 'error') =>
    setDialog({ title, text, kind });

  return (
    <div class="guest-app">
      {phase === 'login' && (
        <Login
          code={code}
          onCode={(c) => {
            save(K.code, c);
            setCode(c);
          }}
          onDone={() => setPhase('chat')}
          showError={showError}
        />
      )}
      {phase === 'chat' && code !== null && (
        <Chat
          code={code}
          onLogout={() => {
            remove(K.token);
            remove(K.outbox);
            setPhase('login');
          }}
          onFatal={(why) => {
            if (why === 'ended') {
              remove(K.token);
              remove(K.outbox);
            }
            setPhase(why);
          }}
          setDialog={setDialog}
        />
      )}
      {(phase === 'ended' || phase === 'banned') && <Goodbye kind={phase} onRetry={() => setPhase('login')} />}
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

// ----------------------------------------------------------------- login

function Login(p: {
  code: string | null;
  onCode: (c: string) => void;
  onDone: () => void;
  showError: (t: string, m: string, k?: DialogSpec['kind']) => void;
}) {
  const [nick, setNick] = useState(() => load<string>(K.nick) ?? '');
  const [codeInput, setCodeInput] = useState(p.code ?? '');
  // Il campo compare solo se il server chiede un codice (la festa può anche non averlo).
  const [askCode, setAskCode] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    void unlockAudio();
    const n = checkNickname(nick);
    if (!n.ok) {
      p.showError(
        'Nene Chat',
        n.reason === 'too_long'
          ? `Il nickname può avere al massimo ${LIMITS.nicknameMaxLength} caratteri.`
          : 'Scrivi un nickname per entrare.',
        'warning',
      );
      return;
    }
    const code = (askCode ? codeInput : p.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    setBusy(true);
    try {
      const res = await fetch('/api/check-code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      if (res.status === 403) {
        setAskCode(true);
        if (!code) {
          p.showError('Nene Chat', 'Inserisci il codice della festa che trovi sullo schermo.', 'warning');
          return;
        }
        p.showError('Codice non valido', 'Il codice della festa non è corretto. Inquadra di nuovo il QR o ricopia il codice dallo schermo.');
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      p.showError(
        'Impossibile connettersi',
        'Impossibile raggiungere il servizio. Controlla la connessione a Internet (Wi-Fi o dati mobili) e riprova.',
      );
      return;
    } finally {
      setBusy(false);
    }
    save(K.nick, n.value);
    p.onCode(code);
    p.onDone();
  };

  return (
    <XpWindow title="Nene Chat" iconName="app" class="guest-window login-window" controls={['min', 'close']}>
      <form class="login" onSubmit={submit}>
        <div class="login-hero">
          <img src={icon('app')} alt="" class="login-logo" />
          <div class="login-brand">
            <span class="login-brand-1">Nene</span>
            <span class="login-brand-2">Chat</span>
          </div>
        </div>
        <p class="login-intro">Scrivi un nickname e accedi: i tuoi messaggi compariranno sul maxischermo della festa.</p>
        <label class="xp-label" for="nick">
          Nickname:
        </label>
        <input
          id="nick"
          class="xp-input login-input"
          value={nick}
          maxLength={LIMITS.nicknameMaxLength * 2}
          autoComplete="nickname"
          autoCapitalize="words"
          enterkeyhint="go"
          placeholder="Es. Luca"
          onInput={(e) => setNick(e.currentTarget.value)}
          autoFocus
        />
        {askCode && (
          <>
            <label class="xp-label" for="code">
              Codice festa:
            </label>
            <input
              id="code"
              class="xp-input login-input login-code"
              value={codeInput}
              autoComplete="off"
              autoCapitalize="characters"
              spellcheck={false}
              placeholder="Lo trovi sullo schermo"
              onInput={(e) => setCodeInput(e.currentTarget.value)}
            />
          </>
        )}
        <div class="login-notice" role="note">
          <img src={icon('info')} alt="" />
          <span>
            <b>Attenzione:</b> messaggi e foto che invii saranno <b>proiettati in pubblico</b> sullo schermo della
            festa. Verranno cancellati al termine.
          </span>
        </div>
        <button type="submit" class="xp-button default login-submit" disabled={busy}>
          {busy ? 'Accesso in corso…' : 'Accedi'}
        </button>
      </form>
      <div class="xp-statusbar">
        <span>Nessuna registrazione, nessuna password.</span>
      </div>
    </XpWindow>
  );
}

// ------------------------------------------------------------------ chat

interface ChatProps {
  code: string;
  onLogout: () => void;
  onFatal: (why: 'ended' | 'banned') => void;
  setDialog: (d: (DialogSpec & { then?: (v: string) => void }) | null) => void;
}

function Chat({ code, onLogout, onFatal, setDialog }: ChatProps) {
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const store = useMemo(() => new ChatStore(LIMITS.guestDomMax), []);
  const [status, setStatus] = useState<{ s: SocketStatus; retry?: number }>({ s: 'connecting' });
  const [joined, setJoined] = useState(false);
  const [me, setMe] = useState<{ id: string; nickname: string } | null>(null);
  const [online, setOnline] = useState(0);
  const [settings, setSettings] = useState<RoomSettings | null>(null);
  const [outbox, setOutbox] = useState<OutItem[]>(() => load<OutItem[]>(K.outbox) ?? []);
  const [text, setText] = useState('');
  const [style, setStyle] = useState<TextStyle>(() =>
    sanitizeStyle(load<TextStyle>(K.style) ?? { font: DEFAULT_FONT, color: DEFAULT_COLOR }),
  );
  const [panel, setPanel] = useState<'none' | 'emo' | 'style'>('none');
  const shellRef = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ state: 'preparing' | 'confirm' | 'uploading'; p?: PreparedPhoto } | null>(null);

  const outboxRef = useRef(outbox);
  outboxRef.current = outbox;
  const inflight = useRef<{ id: string; at: number } | null>(null);
  const holdUntil = useRef(0);
  const pumpTimer = useRef<number | undefined>(undefined);
  const sockRef = useRef<RoomSocket | undefined>(undefined);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | undefined>(undefined);

  const flash = (msg: string, ms = 4000) => {
    setNotice(msg);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), ms);
  };

  const updateOutbox = (fn: (o: OutItem[]) => OutItem[]) => {
    const next = fn(outboxRef.current);
    outboxRef.current = next;
    save(K.outbox, next);
    setOutbox(next);
  };

  // Invia in ordine un elemento alla volta; il server deduplica per clientId.
  const pump = () => {
    clearTimeout(pumpTimer.current);
    const sock = sockRef.current;
    const head = outboxRef.current[0];
    if (!sock || !head || sock.status !== 'online' || !joinedRef.current) return;
    const now = Date.now();
    if (now < holdUntil.current) {
      pumpTimer.current = window.setTimeout(pump, holdUntil.current - now + 30);
      return;
    }
    if (inflight.current?.id === head.clientId && now - inflight.current.at < 6000) {
      pumpTimer.current = window.setTimeout(pump, 6000 - (now - inflight.current.at) + 30);
      return;
    }
    const ok =
      head.kind === 'text'
        ? sock.send({ type: 'message', clientId: head.clientId, text: head.text ?? '', style: head.style ?? style })
        : sock.send({ type: 'nudge', clientId: head.clientId });
    if (ok) inflight.current = { id: head.clientId, at: now };
    pumpTimer.current = window.setTimeout(pump, 6030);
  };
  const joinedRef = useRef(false);

  const onError = (e: ErrorOut) => {
    if (e.code === 'banned') return onFatal('banned');
    if (e.code === 'ended') return onFatal('ended');
    if (e.code === 'not_joined' && !e.clientId) return;
    const pending = e.clientId ? outboxRef.current.find((o) => o.clientId === e.clientId) : undefined;
    if (pending) {
      inflight.current = null;
      if (e.code === 'rate_limited' && pending.kind === 'text') {
        // Il messaggio resta in coda e parte da solo appena possibile.
        holdUntil.current = Date.now() + (e.retryAfterMs ?? 1500);
        flash(e.message, Math.min(4000, (e.retryAfterMs ?? 1500) + 800));
        pump();
        return;
      }
      updateOutbox((o) => o.filter((x) => x.clientId !== e.clientId));
      if (pending.kind === 'text' && pending.text && !textRef.current?.value) setText(pending.text);
      play('error', 600);
      setDialog({ title: 'Nene Chat', text: e.message, kind: e.code === 'rate_limited' ? 'warning' : 'error' });
      pump();
      return;
    }
    if (e.code === 'bad_request' && !joinedRef.current) {
      // Nickname rifiutato dal server: torna all'accesso.
      setDialog({ title: 'Nene Chat', text: e.message, kind: 'warning', then: onLogout });
      return;
    }
    setDialog({ title: 'Nene Chat', text: e.message, kind: 'error' });
  };

  const onMessage = (msg: ServerToClient) => {
    switch (msg.type) {
      case 'welcome': {
        if (msg.me) {
          save(K.token, msg.me.token);
          save(K.nick, msg.me.nickname);
          setMe({ id: msg.me.id, nickname: msg.me.nickname });
        }
        store.applyWelcome(msg);
        setSettings(msg.settings);
        setOnline(msg.online);
        joinedRef.current = true;
        setJoined(true);
        inflight.current = null;
        // Elimina dalla coda ciò che il server ha già registrato.
        const seen = new Set(msg.messages.filter((m) => m.clientId).map((m) => m.clientId));
        if (seen.size) updateOutbox((o) => o.filter((x) => !seen.has(x.clientId)));
        rerender(0);
        pump();
        return;
      }
      case 'message': {
        // Un proprio messaggio già nascosto dall'admin: si toglie solo dalla coda.
        if (!msg.message.hidden) store.add(msg.message);
        if (msg.message.clientId) {
          const cid = msg.message.clientId;
          if (inflight.current?.id === cid) {
            inflight.current = null;
            // Il server accetta un messaggio ogni 1,5 s: il prossimo aspetta.
            holdUntil.current = Math.max(holdUntil.current, Date.now() + LIMITS.messageIntervalMs - 50);
          }
          updateOutbox((o) => o.filter((x) => x.clientId !== cid));
          pump();
        }
        rerender(0);
        return;
      }
      case 'message_hidden':
      case 'history_cleared':
        store.handle(msg);
        rerender(0);
        return;
      case 'nudge':
        restartAnimation(shellRef.current, 'shake');
        play('nudge', 1000);
        if ('vibrate' in navigator) navigator.vibrate?.([120, 60, 120]);
        return;
      case 'user_count':
        setOnline(msg.online);
        return;
      case 'settings':
        setSettings(msg.settings);
        return;
      case 'error':
        onError(msg);
        return;
    }
  };

  useEffect(() => {
    setVolume(35);
    const sock = new RoomSocket({
      role: 'guest',
      params: { c: code },
      onOpen: () => {
        joinedRef.current = false;
        setJoined(false);
        sock.send({
          type: 'join',
          token: load<string>(K.token) ?? undefined,
          nickname: load<string>(K.nick) ?? undefined,
          lastId: store.lastId,
          clearEpoch: store.clearEpoch,
        });
      },
      onMessage: (m) => onMessageRef.current(m),
      onStatus: (s, retry) => {
        if (s !== 'online') {
          joinedRef.current = false;
          setJoined(false);
        }
        setStatus({ s, retry });
      },
      onFatal: (c) => onFatal(c === 4001 ? 'banned' : 'ended'),
    });
    sockRef.current = sock;
    sock.start();
    return () => sock.stop();
  }, [code]);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => save(K.style, style), [style]);

  const { ref: historyRef, scrollToBottom } = useStickToBottom(`${store.lastId}:${outbox.length}:${store.messages.length}`);

  // ---------------------------------------------------------- azioni

  const send = () => {
    const t = text.trim();
    if (!t) return;
    if (charLength(t) > LIMITS.messageMaxLength) {
      setDialog({
        title: 'Nene Chat',
        text: `Il messaggio può avere al massimo ${LIMITS.messageMaxLength} caratteri.`,
        kind: 'warning',
      });
      return;
    }
    if (settings?.paused) {
      flash("La chat è in pausa. Riprova tra poco.");
      return;
    }
    updateOutbox((o) => [...o, { clientId: makeId(), kind: 'text', text: t, style, createdAt: Date.now() }]);
    setText('');
    setPanel('none');
    scrollToBottom();
    pump();
    textRef.current?.focus();
  };

  const nudge = () => {
    if (settings && !settings.nudgesEnabled) {
      flash("I trilli sono stati disattivati dall'organizzatore.");
      return;
    }
    if (outboxRef.current.some((o) => o.kind === 'nudge')) return;
    void unlockAudio();
    updateOutbox((o) => [...o, { clientId: makeId(), kind: 'nudge', createdAt: Date.now() }]);
    pump();
  };

  const pickPhoto = () => {
    if (settings && !settings.photosEnabled) {
      flash("Le foto sono state disattivate dall'organizzatore.");
      return;
    }
    fileRef.current?.click();
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (fileRef.current) fileRef.current.value = '';
    setPhoto({ state: 'preparing' });
    try {
      const p = await preparePhoto(file);
      setPhoto({ state: 'confirm', p });
    } catch {
      setPhoto(null);
      setDialog({
        title: 'Nene Chat',
        text: 'Impossibile leggere questa immagine. Prova con una foto JPEG o PNG.',
        kind: 'error',
      });
    }
  };

  const uploadPhoto = async (p: PreparedPhoto) => {
    setPhoto({ state: 'uploading', p });
    const clientId = makeId();
    let lastErr: string | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch('/api/photo', {
          method: 'POST',
          headers: {
            'content-type': 'image/jpeg',
            authorization: `Bearer ${load<string>(K.token) ?? ''}`,
            'x-room-code': code,
            'x-client-id': clientId,
          },
          body: p.blob,
        });
        const data = (await res.json().catch(() => null)) as { ok: boolean; error?: ErrorOut } | null;
        if (data?.ok) {
          lastErr = null;
          break;
        }
        lastErr = data?.error?.message ?? 'Invio non riuscito. Riprova.';
        if (data?.error?.code === 'banned') onFatal('banned');
        if (data?.error?.code === 'ended') onFatal('ended');
        break;
      } catch {
        lastErr = 'Connessione assente: la foto non è stata inviata. Riprova.';
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
      }
    }
    URL.revokeObjectURL(p.url);
    setPhoto(null);
    if (lastErr) setDialog({ title: 'Nene Chat', text: lastErr, kind: 'warning' });
    else scrollToBottom();
  };

  const insertEmoticon = (codeStr: string) => {
    const el = textRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const pad = before && !before.endsWith(' ') ? ' ' : '';
    const next = `${before}${pad}${codeStr} ${text.slice(end)}`;
    setText(next);
    setPanel('none');
    requestAnimationFrame(() => {
      if (!el) return;
      const pos = (before + pad + codeStr + ' ').length;
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const askLogout = () =>
    setDialog({
      title: 'Esci',
      text: 'Vuoi uscire dalla conversazione? Potrai rientrare scegliendo di nuovo un nickname.',
      kind: 'warning',
      buttons: [
        { label: 'Esci', value: 'yes', danger: true },
        { label: 'Annulla', value: 'no', default: true },
      ],
      then: (v) => v === 'yes' && onLogout(),
    });

  // ------------------------------------------------------------ render

  const pendingMessages: ChatMessage[] = outbox
    .filter((o) => o.kind === 'text')
    .map((o, i) => ({
      id: Number.MAX_SAFE_INTEGER - 1000 + i,
      clientId: o.clientId,
      userId: me?.id ?? null,
      nickname: me?.nickname ?? load<string>(K.nick) ?? '',
      kind: 'text',
      text: o.text ?? '',
      style: o.style ?? style,
      photo: null,
      createdAt: o.createdAt,
    }));
  const all = [...store.messages, ...pendingMessages];
  const remaining = LIMITS.messageMaxLength - charLength(text);
  const offline = status.s !== 'online' || !joined;
  const paused = !!settings?.paused;

  return (
    <div class="guest-shell" ref={shellRef}>
    <XpWindow
      title={settings?.partyName ?? 'Nene Chat'}
      iconName="app"
      class="guest-window chat-window"
      controls={['min', 'close']}
      onClose={askLogout}
    >
      <div class="msn msn-guest">
        <div class="msn-to">
          <span>
            A: <b>Tutti alla festa</b>
          </span>
          <span class="msn-online">
            <img src={icon('people')} alt="" /> {online} online
          </span>
        </div>
        <div class="msn-panes">
          <div class="msn-history" ref={historyRef} aria-live="polite">
            {all.length === 0 && (
              <div class="msn-sys empty-hint">
                <span>
                  <RichText text="Nessun messaggio per ora. Rompi il ghiaccio! (Y)" />
                </span>
              </div>
            )}
            {all.map((m, i) => (
              <MessageView
                key={m.clientId && pendingMessages.includes(m) ? `p-${m.clientId}` : m.id}
                m={m}
                prev={all[i - 1]}
                pending={pendingMessages.includes(m)}
                onPhotoLoad={() => scrollToBottom()}
              />
            ))}
            {photo && (
              <div class="msn-sys">
                <span>{photo.state === 'uploading' ? 'Invio della foto in corso…' : 'Preparazione della foto…'}</span>
              </div>
            )}
          </div>

          {(offline || notice || paused) && (
            <div class={`guest-banner ${offline ? 'offline' : ''}`} role="status">
              <img src={icon(offline ? 'network-off' : 'info')} alt="" />
              <span>
                {offline
                  ? status.s === 'offline' && status.retry
                    ? `Connessione persa. Nuovo tentativo tra ${Math.max(1, Math.round(status.retry / 1000))} s… I messaggi restano in coda.`
                    : 'Connessione in corso…'
                  : notice ?? 'La chat è in pausa: i messaggi riprenderanno tra poco.'}
              </span>
            </div>
          )}

          <div class="msn-compose">
            <div class="msn-compose-tools">
              <button
                type="button"
                class={`xp-toolbtn tool ${panel === 'emo' ? 'on' : ''}`}
                aria-label="Emoticon"
                onClick={() => setPanel(panel === 'emo' ? 'none' : 'emo')}
              >
                <img src="/theme/emoticons/smile.svg" alt="" />
              </button>
              <button
                type="button"
                class={`xp-toolbtn tool ${panel === 'style' ? 'on' : ''}`}
                aria-label="Carattere e colore"
                onClick={() => setPanel(panel === 'style' ? 'none' : 'style')}
              >
                <img src={icon('font')} alt="" />
              </button>
              <button
                type="button"
                class="xp-toolbtn tool"
                aria-label="Invia una foto"
                disabled={!!photo || settings?.photosEnabled === false}
                onClick={pickPhoto}
              >
                <img src={icon('photo')} alt="" />
              </button>
              <button
                type="button"
                class="xp-toolbtn tool tool-nudge"
                aria-label="Invia un trillo"
                disabled={settings?.nudgesEnabled === false}
                onClick={nudge}
              >
                <img src={icon('nudge')} alt="" />
                <span>Trillo</span>
              </button>
              <span class={`counter ${remaining < 0 ? 'over' : remaining < 30 ? 'low' : ''}`}>{remaining}</span>
            </div>
            {panel === 'emo' && <EmoticonPicker onPick={insertEmoticon} onClose={() => setPanel('none')} />}
            {panel === 'style' && <StylePicker value={style} onChange={setStyle} onClose={() => setPanel('none')} />}
            <div class="compose-row">
              <textarea
                ref={textRef}
                class="compose-input"
                value={text}
                rows={2}
                enterkeyhint="send"
                placeholder={paused ? 'Chat in pausa…' : 'Scrivi un messaggio…'}
                aria-label="Messaggio"
                style={{ ...styleToCss(style), fontSize: '16px' }}
                onInput={(e) => setText(e.currentTarget.value)}
                onFocus={() => setPanel('none')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
              />
              <button
                type="button"
                class="xp-button send-btn"
                disabled={!text.trim() || remaining < 0}
                onPointerDown={(e) => e.preventDefault() /* non chiude la tastiera */}
                onClick={send}
              >
                Invia
              </button>
            </div>
          </div>
        </div>
        <div class="msn-status">
          {me ? `Sei entrato come ${me.nickname}` : 'Accesso in corso…'}
          {outbox.length > 0 && ` · ${outbox.length} in coda`}
        </div>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"
        hidden
        onChange={(e) => onFile(e.currentTarget.files?.[0])}
      />
      {photo?.state === 'confirm' && photo.p && (
        <div class="xp-overlay">
          <XpWindow title="Invia foto" iconName="viewer" class="photo-confirm" controls={['close']} onClose={() => setPhoto(null)}>
            <div class="photo-confirm-body">
              <img src={photo.p.url} alt="Anteprima" />
              <p>
                Questa foto sarà <b>proiettata sullo schermo</b> della festa. Posizione e altri dati della foto sono stati
                rimossi.
              </p>
            </div>
            <div class="xp-dialog-buttons">
              <button type="button" class="xp-button default" onClick={() => uploadPhoto(photo.p!)}>
                Invia
              </button>
              <button
                type="button"
                class="xp-button"
                onClick={() => {
                  URL.revokeObjectURL(photo.p!.url);
                  setPhoto(null);
                }}
              >
                Annulla
              </button>
            </div>
          </XpWindow>
        </div>
      )}
    </XpWindow>
    </div>
  );
}

// ---------------------------------------------------------------- fine

function Goodbye({ kind, onRetry }: { kind: 'ended' | 'banned'; onRetry: () => void }) {
  return (
    <XpWindow title="Nene Chat" iconName="app" class="guest-window goodbye-window" controls={['close']}>
      <div class="goodbye">
        <img src={icon(kind === 'ended' ? 'info' : 'error')} alt="" />
        {kind === 'ended' ? (
          <>
            <h1>La festa è terminata</h1>
            <p>Grazie per aver partecipato! Messaggi e foto sono stati cancellati. (L)</p>
          </>
        ) : (
          <>
            <h1>Disconnesso</h1>
            <p>L'organizzatore ti ha allontanato dalla conversazione.</p>
          </>
        )}
        {kind === 'ended' && (
          <button type="button" class="xp-button" onClick={onRetry}>
            Torna all'accesso
          </button>
        )}
      </div>
    </XpWindow>
  );
}

render(<App />, document.getElementById('app')!);
