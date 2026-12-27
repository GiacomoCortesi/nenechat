import { render } from 'preact';
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { LIMITS } from '../../shared/config';
import type { ChatMessage, RoomSettings, ServerToClient } from '../../shared/protocol';
import { play, setVolume, unlockAudio } from '../lib/audio';
import { KeyForm, useAuth } from '../lib/auth';
import { ChatStore } from '../lib/chat-store';
import { restartAnimation } from '../lib/dom';
import { QrCode } from '../lib/qr';
import { RoomSocket, type SocketStatus } from '../lib/socket';
import { icon, MessageView, PhotoLightbox, XpWindow } from '../lib/ui';
import '../styles/xp.css';
import '../styles/msn.css';
import './screen.css';

// ---------------------------------------------------------------- indirizzo

/** Divide un indirizzo lungo in due righe, andando a capo dopo un punto
 *  (mai a metà parola) e scegliendo il taglio più bilanciato. */
export function hostLines(host: string): string[] {
  if (host.length <= 24) return [host];
  let best: string[] = [host];
  let bestLen = host.length;
  for (let i = host.indexOf('.'); i !== -1; i = host.indexOf('.', i + 1)) {
    const lines = [host.slice(0, i + 1), host.slice(i + 1)];
    const len = Math.max(lines[0].length, lines[1].length);
    if (lines[1] && len < bestLen) {
      best = lines;
      bestLen = len;
    }
  }
  return best;
}

function HostLabel({ host }: { host: string }) {
  const lines = hostLines(host);
  const longest = Math.max(...lines.map((l) => l.length));
  return (
    <div class="qr-host" style={{ '--chars': String(longest) }}>
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- layout

interface Layout {
  w: number;
  h: number;
  rotate: number;
  portrait: boolean;
  u: number;
}

/** Sfondo personalizzato indicato in /theme/theme.json (per esempio una propria copia di una foto). */
async function loadWallpaper(): Promise<void> {
  try {
    const res = await fetch('/theme/theme.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const file = ((await res.json()) as { wallpaper?: unknown }).wallpaper;
    // Solo nomi di file semplici: niente URL esterni né caratteri che rompano il CSS.
    if (typeof file !== 'string' || !/^[\w-]+(\/[\w-]+)*\.(jpe?g|png|webp|svg)$/i.test(file)) return;
    const url = `/theme/${file}`;
    const img = new Image();
    img.onload = () => document.documentElement.style.setProperty('--wallpaper', `url("${url}")`);
    img.src = url; // se il file manca resta il disegno incluso, senza errori a schermo
  } catch {
    /* resta lo sfondo incluso */
  }
}
void loadWallpaper();

function readNumber(name: string, stored: string, def: number, min: number, max: number): number {
  const q = new URLSearchParams(location.search).get(name);
  const raw = q ?? localStorage.getItem(stored);
  const n = raw === null ? def : Number(raw);
  if (q !== null && Number.isFinite(n)) localStorage.setItem(stored, String(n));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
}

/**
 * Unità di misura: 1rem = 10 px a 1920×1080 (o 1080×1920 in verticale).
 * In orizzontale basta una larghezza di 1600: su 4:3 il testo resta grande.
 * ?scale=1.2 ingrandisce tutto; ?rotate=90 ruota se il sistema operativo
 * non può ruotare lo schermo; ?orient=portrait|landscape forza il layout.
 */
function useLayout(): [Layout, (delta: number) => void] {
  const [scale, setScale] = useState(() => readNumber('scale', 'nc_scale', 1, 0.6, 1.8));
  const rotate = useMemo(() => {
    const r = readNumber('rotate', 'nc_rotate', 0, 0, 270);
    return [0, 90, 180, 270].includes(r) ? r : 0;
  }, []);
  const forced = useMemo(() => new URLSearchParams(location.search).get('orient'), []);
  const compute = (): Layout => {
    const sideways = rotate === 90 || rotate === 270;
    const w = sideways ? window.innerHeight : window.innerWidth;
    const h = sideways ? window.innerWidth : window.innerHeight;
    const portrait = forced === 'portrait' ? true : forced === 'landscape' ? false : h > w * 1.05;
    const u = (portrait ? Math.min(w / 1080, h / 1920) : Math.min(w / 1600, h / 1080)) * scale;
    return { w, h, rotate, portrait, u };
  };
  const [layout, setLayout] = useState(compute);
  useEffect(() => {
    const on = () => setLayout(compute());
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [scale]);
  const bump = (delta: number) => {
    setScale((s) => {
      const n = delta === 0 ? 1 : Math.max(0.6, Math.min(1.8, Math.round((s + delta) * 100) / 100));
      localStorage.setItem('nc_scale', String(n));
      return n;
    });
  };
  return [layout, bump];
}

// ------------------------------------------------------------------- app

type Phase = 'boot' | 'desktop';

function App() {
  const [auth, submitKey] = useAuth('screen');
  const [phase, setPhase] = useState<Phase>('boot');
  const [layout, bumpScale] = useLayout();

  useEffect(() => {
    document.documentElement.style.fontSize = `${layout.u * 10}px`;
  }, [layout.u]);

  // Tasti: + / - / 0 per la scala, F per lo schermo intero.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === '+' || e.key === '=') bumpScale(0.05);
      else if (e.key === '-') bumpScale(-0.05);
      else if (e.key === '0') bumpScale(0);
      else if (e.key === 'f' || e.key === 'F') void goFullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useHideIdleCursor();

  const stageStyle = {
    width: `${layout.w}px`,
    height: `${layout.h}px`,
    transform: layout.rotate
      ? `translate(-50%, -50%) rotate(${layout.rotate}deg)`
      : undefined,
  };

  // Accesso: fuori dallo "stage" scalato, con misure normali da schermo.
  // Sul telefono lo stage scalato renderebbe il testo di 3-4 px: iOS
  // zoomerebbe sul campo e la tastiera farebbe ricalcolare la scala.
  if (auth !== 'ok') {
    return (
      <div class="boot screen-login">
        <div class="boot-band top" />
        <div class="boot-mid boot-center">
          {auth === 'need-key' ? (
            <KeyForm title="Accesso proiettore" onSubmit={submitKey} />
          ) : (
            <p class="boot-wait">{auth === 'offline' ? 'In attesa della rete…' : 'Avvio in corso…'}</p>
          )}
        </div>
        <div class="boot-band bottom" />
      </div>
    );
  }

  return (
    <div
      class={`stage ${layout.portrait ? 'portrait' : 'landscape'} ${layout.rotate ? 'rotated' : ''}`}
      style={stageStyle}
    >
      {phase === 'boot' ? (
          <BootScreen
            onStart={async () => {
              await unlockAudio();
              void goFullscreen();
              void keepAwake();
              play('startup', 0);
              setPhase('desktop');
            }}
          />
      ) : (
        <Desktop portrait={layout.portrait} />
      )}
    </div>
  );
}

async function goFullscreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    /* non disponibile: il tasto F11 del browser resta un'alternativa */
  }
}

let wakeLock: { release: () => Promise<void> } | null = null;
async function keepAwake() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } };
    if (nav.wakeLock && document.visibilityState === 'visible') wakeLock = await nav.wakeLock.request('screen');
  } catch {
    /* il sistema può rifiutare: non è un errore da mostrare */
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wakeLock) void keepAwake();
});

function useHideIdleCursor() {
  useEffect(() => {
    let t: number | undefined;
    const show = () => {
      document.body.classList.remove('no-cursor');
      clearTimeout(t);
      t = window.setTimeout(() => document.body.classList.add('no-cursor'), 2500);
    };
    show();
    window.addEventListener('mousemove', show);
    window.addEventListener('mousedown', show);
    return () => {
      window.removeEventListener('mousemove', show);
      window.removeEventListener('mousedown', show);
      clearTimeout(t);
    };
  }, []);
}

// ------------------------------------------------------------- avvio

function BootScreen({ onStart, title }: { onStart?: () => void; title?: string }) {
  return (
    <div class="boot">
      <div class="boot-band top" />
      <div class="boot-mid">
        <div class="boot-left">
          <div class="boot-logo">
            <img src={icon('app')} alt="" />
            <div>
              <span class="b1">Nene</span>
              <span class="b2">Chat</span>
            </div>
          </div>
          <p>{title ?? 'Per iniziare, fare clic sul nome utente'}</p>
        </div>
        <div class="boot-divider" />
        <div class="boot-right">
          {onStart && (
            <button type="button" class="boot-user" onClick={onStart}>
              <img src={icon('user-tile')} alt="" />
              <span>
                <b>Proiettore</b>
                <small>Fai clic per avviare la festa</small>
              </span>
            </button>
          )}
        </div>
      </div>
      <div class="boot-band bottom">
        <span class="boot-hint">Suggerimento: dopo l'avvio usa + e − per regolare la dimensione del testo.</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ desktop

interface ScreenInfo {
  joinUrl: string;
  host: string;
}

interface Toast {
  key: number;
  names: string[];
}

function Desktop({ portrait }: { portrait: boolean }) {
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const store = useMemo(() => new ChatStore(LIMITS.screenDomMax), []);
  const [viewerId, setViewerId] = useState<number | null>(null);
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const [settings, setSettings] = useState<RoomSettings | null>(null);
  const [online, setOnline] = useState(0);
  const [info, setInfo] = useState<ScreenInfo | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [photoQueue, setPhotoQueue] = useState<ChatMessage[]>([]);
  const [current, setCurrent] = useState<ChatMessage | null>(null);
  const msnRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const welcomed = useRef(false);

  // Dati per il QR (riprova finché non arrivano).
  useEffect(() => {
    let stop = false;
    const load = async (attempt = 0) => {
      try {
        const res = await fetch('/api/screen-info', { credentials: 'same-origin', cache: 'no-store' });
        if (res.ok) {
          const d = (await res.json()) as ScreenInfo & { ok: boolean };
          if (d.ok && !stop) return setInfo(d);
        }
      } catch {
        /* rete assente */
      }
      if (!stop) setTimeout(() => load(attempt + 1), Math.min(15_000, 1000 * 2 ** attempt));
    };
    void load();
    return () => {
      stop = true;
    };
  }, []);

  const showJoin = (name: string) => {
    setToast((t) => {
      const names = t ? [...t.names.filter((n) => n !== name), name] : [name];
      return { key: t?.key ?? Date.now(), names };
    });
    play('join', 4000);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 6000);
  };

  const onMessage = (msg: ServerToClient) => {
    switch (msg.type) {
      case 'welcome':
        store.applyWelcome(msg);
        setSettings(msg.settings);
        setVolume(msg.settings.volume);
        setOnline(msg.online);
        // Alla riconnessione non si ripropongono vecchie foto.
        if (msg.reset) {
          setPhotoQueue([]);
          setCurrent(null);
        }
        welcomed.current = true;
        rerender(0);
        return;
      case 'message': {
        const isNew = store.add(msg.message);
        if (isNew) {
          if (msg.message.kind === 'photo' && msg.message.photo) {
            setPhotoQueue((q) => [...q, msg.message].slice(-10));
            play('photo', 800);
          } else if (msg.message.kind === 'text') {
            play('message', 900);
          }
        }
        rerender(0);
        return;
      }
      case 'message_hidden': {
        store.remove(msg.ids);
        const ids = new Set(msg.ids);
        setPhotoQueue((q) => q.filter((m) => !ids.has(m.id)));
        setCurrent((c) => (c && ids.has(c.id) ? null : c));
        rerender(0);
        return;
      }
      case 'history_cleared':
        store.clear(msg.clearEpoch);
        setPhotoQueue([]);
        setCurrent(null);
        rerender(0);
        return;
      case 'nudge':
        restartAnimation(msnRef.current, 'shake');
        play('nudge', 500);
        return;
      case 'user_joined':
        showJoin(msg.nickname);
        return;
      case 'user_count':
        setOnline(msg.online);
        return;
      case 'settings':
        setSettings(msg.settings);
        setVolume(msg.settings.volume);
        return;
      case 'error':
        // Mai mostrare errori tecnici al pubblico.
        console.warn('server error', msg);
        return;
    }
  };
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    const sock = new RoomSocket({
      role: 'screen',
      onOpen: () => sock.send({ type: 'join', lastId: store.lastId, clearEpoch: store.clearEpoch }),
      onMessage: (m) => onMessageRef.current(m),
      onStatus: (s) => setStatus(s),
      onFatal: () => setTimeout(() => location.reload(), 5000),
    });
    sock.start();
    return () => sock.stop();
  }, []);

  // Coda foto: una alla volta, per LIMITS.photoViewerMs.
  useEffect(() => {
    if (current || photoQueue.length === 0) return;
    const [next, ...rest] = photoQueue;
    setPhotoQueue(rest);
    setCurrent(next);
  }, [current, photoQueue]);
  useEffect(() => {
    if (!current) return;
    const t = window.setTimeout(() => setCurrent(null), LIMITS.photoViewerMs);
    return () => clearTimeout(t);
  }, [current]);

  // Sempre sull'ultimo messaggio.
  const scrollDown = () => {
    const el = historyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  useEffect(scrollDown, [store.lastId, store.messages.length, portrait]);

  if (settings?.ended) {
    return <BootScreen title="La festa è terminata. Grazie a tutti e arrivederci!" />;
  }

  const partyName = settings?.partyName ?? 'Nene Chat';
  const messages = store.messages;

  return (
    <div class="desktop">
      <div class="desktop-icons">
        <DesktopIcon name="computer" label="Risorse del PC" />
        <DesktopIcon name="folder" label="Foto della festa" />
        <DesktopIcon name="app" label={partyName} />
        <DesktopIcon name="bin" label="Cestino" />
      </div>

      <div class="win-msn" ref={msnRef}>
        <XpWindow title={`${partyName} - Conversazione`} iconName="app" class="msn-window">
          <div class="msn msn-screen">
            <div class="msn-menubar">
              <span>File</span>
              <span>Modifica</span>
              <span>Azioni</span>
              <span>Strumenti</span>
              <span>?</span>
            </div>
            <div class="msn-toolbar">
              <ToolButton name="people" label="Invita" />
              <ToolButton name="photo" label="Invia foto" />
              <ToolButton emo="smile" label="Emoticon" />
              <ToolButton name="nudge" label="Trillo" />
              <ToolButton name="font" label="Carattere" />
            </div>
            <div class="msn-to">
              <span>
                A: <b>Tutti alla festa</b>
              </span>
              <span class="msn-online">
                <img src={icon('people')} alt="" /> {online} {online === 1 ? 'invitato' : 'invitati'} online
              </span>
            </div>
            <div class="msn-panes">
              <div class="msn-history" ref={historyRef}>
                {messages.length === 0 && welcomed.current && (
                  <div class="msn-sys empty-screen">
                    <span>Nessun messaggio per ora: inquadra il codice QR e scrivi il primo! :)</span>
                  </div>
                )}
                {messages.map((m, i) => (
                  <MessageView key={m.id} m={m} prev={messages[i - 1]} onPhotoLoad={scrollDown} onOpenPhoto={setViewerId} />
                ))}
              </div>
              <div class="msn-compose screen-compose">
                <div class="msn-compose-tools">
                  <img src="/theme/emoticons/smile.svg" alt="" />
                  <img src={icon('font')} alt="" />
                  <img src={icon('nudge')} alt="" />
                </div>
                <div class="screen-compose-text">
                  Vuoi scrivere anche tu? Inquadra il codice QR con il telefono!
                  <span class="fake-send">Invia</span>
                </div>
              </div>
            </div>
            <div class="msn-status">
              {messages.length
                ? `Ultimo messaggio ricevuto alle ${new Date(messages[messages.length - 1].createdAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.`
                : 'In attesa di messaggi.'}
            </div>
          </div>
        </XpWindow>
      </div>

      <div class="win-qr">
        <XpWindow title="Inquadra e scrivi!" iconName="photo" class="qr-window" controls={['min', 'close']}>
          <div class="qr-body">
            <h2 class="qr-title">Inquadra e scrivi!</h2>
            <div class="qr-frame">
              {info ? <QrCode text={info.joinUrl} class="qr-svg" /> : <div class="qr-svg qr-placeholder" />}
            </div>
            {info && (
              <div class="qr-text">
                <HostLabel host={info.host} />
              </div>
            )}
          </div>
          <div class="xp-statusbar qr-status">
            <span>Nessuna app, nessuna registrazione</span>
            <span>{online} online</span>
          </div>
        </XpWindow>
      </div>

      {current?.photo && (
        <div class="win-photo" key={current.id}>
          <XpWindow
            title={`Foto di ${current.nickname} - Visualizzatore foto`}
            iconName="viewer"
            class="photo-window"
          >
            <div class="viewer-body">
              <img
                src={`/api/photo/${current.photo.id}`}
                alt={`Foto di ${current.nickname}`}
                onError={() => setCurrent(null)}
              />
            </div>
            <div class="viewer-bar">
              <span class="vb-btn">◄</span>
              <span class="vb-btn">►</span>
              <span class="vb-sep" />
              <span class="vb-label">
                Inviata da <b>{current.nickname}</b>
              </span>
              {photoQueue.length > 0 && <span class="vb-queue">+{photoQueue.length} in arrivo</span>}
            </div>
          </XpWindow>
        </div>
      )}

      {toast && (
        <div class="toast" key={toast.key} role="status">
          <div class="toast-title">
            <img src={icon('app')} alt="" />
            <span>{partyName}</span>
            <span class="xp-ctl close toast-x" />
          </div>
          <div class="toast-body">
            <img src={icon('people')} alt="" />
            <p>
              {formatJoined(toast.names)}
            </p>
          </div>
        </div>
      )}

      <Taskbar status={status} partyName={partyName} photoOpen={!!current} volume={settings?.volume ?? 60} />
      {viewerId !== null && (
        <PhotoLightbox m={store.messages.find((m) => m.id === viewerId)} onClose={() => setViewerId(null)} />
      )}
    </div>
  );
}

function formatJoined(names: string[]) {
  if (names.length === 1) {
    return (
      <>
        <b>{names[0]}</b> ha appena effettuato l'accesso.
      </>
    );
  }
  if (names.length <= 3) {
    return (
      <>
        <b>{names.slice(0, -1).join(', ')}</b> e <b>{names[names.length - 1]}</b> hanno appena effettuato l'accesso.
      </>
    );
  }
  const last = names.slice(-2);
  return (
    <>
      <b>{last.join(', ')}</b> e altri {names.length - 2} hanno appena effettuato l'accesso.
    </>
  );
}

function DesktopIcon({ name, label }: { name: string; label: string }) {
  return (
    <div class="desktop-icon">
      <img src={icon(name)} alt="" />
      <span>{label}</span>
    </div>
  );
}

function ToolButton({ name, emo, label }: { name?: string; emo?: string; label: string }) {
  return (
    <span class="xp-toolbtn screen-tool">
      <img src={emo ? `/theme/emoticons/${emo}.svg` : icon(name!)} alt="" />
      <span>{label}</span>
    </span>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(t);
  }, []);
  return <span class="tray-clock">{now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</span>;
}

function Taskbar({
  status,
  partyName,
  photoOpen,
  volume,
}: {
  status: SocketStatus;
  partyName: string;
  photoOpen: boolean;
  volume: number;
}) {
  return (
    <div class="taskbar">
      <div class="start-button">
        <img src={icon('start')} alt="" />
        <span>start</span>
      </div>
      <div class="task-buttons">
        <div class="task-button active">
          <img src={icon('app')} alt="" />
          <span>{partyName} - Conversazione</span>
        </div>
        <div class="task-button">
          <img src={icon('photo')} alt="" />
          <span>Inquadra e scrivi!</span>
        </div>
        {photoOpen && (
          <div class="task-button">
            <img src={icon('viewer')} alt="" />
            <span>Visualizzatore foto</span>
          </div>
        )}
      </div>
      <div class="tray">
        <img src={icon('app')} alt="" title={partyName} />
        <img
          src={icon(status === 'online' ? 'network' : 'network-off')}
          alt=""
          class={status === 'online' ? '' : 'tray-off'}
        />
        <img src={icon('volume')} alt="" style={{ opacity: volume > 0 ? 1 : 0.4 }} />
        <Clock />
      </div>
    </div>
  );
}

render(<App />, document.getElementById('app')!);
