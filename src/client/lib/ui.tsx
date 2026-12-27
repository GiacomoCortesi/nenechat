import type { ComponentChildren, CSSProperties } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { COLORS, FONTS } from '../../shared/config';
import { EMOTICONS, tokenize } from '../../shared/emoticons';
import type { ChatMessage, TextStyle } from '../../shared/protocol';

export const THEME = '/theme';
export const icon = (name: string) => `${THEME}/icons/${name}.svg`;
export const emoticonUrl = (file: string) => `${THEME}/emoticons/${file}.svg`;

// ------------------------------------------------------------------ finestra

interface WindowProps {
  title: string;
  iconName?: string;
  class?: string;
  style?: CSSProperties;
  controls?: Array<'min' | 'max' | 'close'>;
  onClose?: () => void;
  inactive?: boolean;
  children: ComponentChildren;
  role?: string;
  labelledBy?: string;
}

export function XpWindow(p: WindowProps) {
  const controls = p.controls ?? ['min', 'max', 'close'];
  return (
    <section
      class={`xp-window ${p.inactive ? 'inactive' : ''} ${p.class ?? ''}`}
      style={p.style}
      role={p.role as 'dialog' | undefined}
      aria-label={p.title}
    >
      <header class="xp-titlebar">
        {p.iconName && <img class="xp-title-icon" src={icon(p.iconName)} alt="" />}
        <span class="xp-title">{p.title}</span>
        <span class="xp-controls">
          {controls.map((c) => (
            <button
              key={c}
              type="button"
              tabIndex={-1}
              class={`xp-ctl ${c}`}
              aria-label={c === 'close' ? 'Chiudi' : c === 'min' ? 'Riduci a icona' : 'Ingrandisci'}
              onClick={c === 'close' ? p.onClose : undefined}
            />
          ))}
        </span>
      </header>
      <div class="xp-body">{p.children}</div>
    </section>
  );
}

// ------------------------------------------------------------------ dialogo

export interface DialogSpec {
  title: string;
  text: string;
  kind?: 'error' | 'info' | 'warning';
  buttons?: Array<{ label: string; value: string; default?: boolean; danger?: boolean }>;
}

export function XpDialog(p: DialogSpec & { onAnswer: (value: string) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') p.onAnswer('cancel');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const buttons = p.buttons ?? [{ label: 'OK', value: 'ok', default: true }];
  return (
    <div class="xp-overlay" role="alertdialog" aria-modal="true">
      <XpWindow title={p.title} class="xp-dialog" controls={['close']} onClose={() => p.onAnswer('cancel')}>
        <div class="xp-dialog-content">
          <img class="xp-dialog-icon" src={icon(p.kind ?? 'error')} alt="" />
          <div class="xp-dialog-text">{p.text}</div>
        </div>
        <div class="xp-dialog-buttons">
          {buttons.map((b) => (
            <button
              key={b.value}
              ref={b.default ? ref : undefined}
              type="button"
              class={`xp-button ${b.default ? 'default' : ''} ${b.danger ? 'danger' : ''}`}
              onClick={() => p.onAnswer(b.value)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </XpWindow>
    </div>
  );
}

// ---------------------------------------------------------------- messaggi

export function RichText({ text }: { text: string }) {
  return (
    <>
      {tokenize(text).map((t, i) =>
        typeof t === 'string' ? (
          t
        ) : (
          <img
            key={i}
            class="emo"
            src={emoticonUrl(t.emoticon.file)}
            alt={t.code}
            title={t.emoticon.label}
            draggable={false}
          />
        ),
      )}
    </>
  );
}

export function styleToCss(style: TextStyle | null): CSSProperties {
  if (!style) return {};
  return {
    fontFamily: FONTS[style.font] ?? undefined,
    color: COLORS[style.color] ?? undefined,
    fontWeight: style.bold ? 'bold' : undefined,
    fontStyle: style.italic ? 'italic' : undefined,
  };
}

function hhmm(t: number): string {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export interface MessageViewProps {
  m: ChatMessage;
  /** Il messaggio precedente: se è dello stesso autore, niente intestazione. */
  prev?: ChatMessage;
  pending?: boolean;
  failed?: boolean;
  showTime?: boolean;
  onPhotoLoad?: () => void;
  /** Tocco sulla foto: la apre a tutto schermo. */
  onOpenPhoto?: (messageId: number) => void;
  extra?: ComponentChildren;
}

export function MessageView({ m, prev, pending, failed, showTime, onPhotoLoad, onOpenPhoto, extra }: MessageViewProps) {
  if (m.kind === 'nudge') {
    return (
      <div class="msn-sys msn-nudge" data-id={m.id}>
        <img class="msn-sys-icon" src={icon('nudge')} alt="" />
        <span>
          <b>{m.nickname}</b> ha inviato un trillo!
        </span>
        {extra}
      </div>
    );
  }
  if (m.kind === 'system') {
    return (
      <div class="msn-sys" data-id={m.id}>
        <span>{m.text}</span>
        {extra}
      </div>
    );
  }
  const grouped =
    prev &&
    prev.kind === m.kind &&
    m.kind === 'text' &&
    prev.nickname === m.nickname &&
    m.createdAt - prev.createdAt < 120_000;
  return (
    <div
      class={`msn-msg ${grouped ? 'grouped' : ''} ${pending ? 'pending' : ''} ${failed ? 'failed' : ''} ${m.hidden ? 'is-hidden' : ''}`}
      data-id={m.id}
    >
      {!grouped && (
        <div class="msn-from">
          <span class="msn-nick">{m.nickname}</span>
          {m.kind === 'photo' ? ' ha inviato una foto:' : ' scrive:'}
          {showTime && <span class="msn-time">{hhmm(m.createdAt)}</span>}
        </div>
      )}
      {m.kind === 'photo' ? (
        m.photo ? (
          <div class="msn-photo-wrap">
            <button
              type="button"
              class="msn-photo-btn"
              aria-label={`Apri la foto di ${m.nickname} a tutto schermo`}
              onClick={() => onOpenPhoto?.(m.id)}
            >
            <img
              class="msn-photo"
              src={`/api/photo/${m.photo.id}`}
              width={m.photo.width || undefined}
              height={m.photo.height || undefined}
              style={m.photo.width ? { aspectRatio: `${m.photo.width} / ${m.photo.height}` } : undefined}
              alt={`Foto di ${m.nickname}`}
              onLoad={onPhotoLoad}
              loading="eager"
              decoding="async"
            />
            </button>
          </div>
        ) : (
          <div class="msn-text msn-removed">[foto rimossa]</div>
        )
      ) : (
        <div class="msn-text" style={styleToCss(m.style)}>
          <RichText text={m.text} />
        </div>
      )}
      {extra}
    </div>
  );
}

// ------------------------------------------------------- foto a tutto schermo

/**
 * Foto a tutto schermo; si chiude toccando ovunque o con Esc. Riceve il
 * messaggio dall'elenco attuale: se viene nascosto o cancellato si chiude.
 */
export function PhotoLightbox({ m, onClose }: { m: ChatMessage | undefined; onClose: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const open = !!m?.photo;
  // Layout effect: Esc deve funzionare appena la foto è visibile.
  useLayoutEffect(() => {
    // Se la foto sparisce (moderazione), non deve riaprirsi da sola.
    if (!open) {
      onClose();
      return;
    }
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!m?.photo) return null;
  return (
    <div class="photo-lightbox" role="dialog" aria-modal="true" aria-label={`Foto di ${m.nickname}`} onClick={onClose}>
      <img src={`/api/photo/${m.photo.id}`} alt={`Foto di ${m.nickname}`} onError={onClose} />
      <div class="lightbox-caption">Foto di {m.nickname}</div>
      <button ref={ref} type="button" class="xp-ctl close lightbox-close" aria-label="Chiudi" />
    </div>
  );
}

// ----------------------------------------------------------- selettori

export function EmoticonPicker({ onPick, onClose }: { onPick: (code: string) => void; onClose: () => void }) {
  return (
    <div class="picker emo-picker" role="dialog" aria-label="Emoticon">
      <div class="picker-grid">
        {EMOTICONS.map((e) => (
          <button
            key={e.file}
            type="button"
            class="picker-cell"
            title={`${e.label}  ${e.codes[0]}`}
            aria-label={e.label}
            onClick={() => onPick(e.codes[0])}
          >
            <img src={emoticonUrl(e.file)} alt="" draggable={false} />
          </button>
        ))}
      </div>
      <div class="picker-foot">
        <span>Suggerimento: digita anche <code>:)</code> o <code>(L)</code></span>
        <button type="button" class="xp-link" onClick={onClose}>
          Chiudi
        </button>
      </div>
    </div>
  );
}

export function StylePicker({
  value,
  onChange,
  onClose,
}: {
  value: TextStyle;
  onChange: (s: TextStyle) => void;
  onClose: () => void;
}) {
  return (
    <div class="picker style-picker" role="dialog" aria-label="Carattere">
      <div class="style-row">
        <span class="style-label">Carattere</span>
        <div class="font-list" role="listbox">
          {Object.entries(FONTS).map(([name, stack]) => (
            <button
              key={name}
              type="button"
              role="option"
              aria-selected={value.font === name}
              class={`font-item ${value.font === name ? 'on' : ''}`}
              style={{ fontFamily: stack }}
              onClick={() => onChange({ ...value, font: name })}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div class="style-row">
        <span class="style-label">Colore</span>
        <div class="color-grid">
          {Object.entries(COLORS).map(([name, hex]) => (
            <button
              key={name}
              type="button"
              class={`color-cell ${value.color === name ? 'on' : ''}`}
              style={{ background: hex }}
              aria-label={name}
              title={name}
              onClick={() => onChange({ ...value, color: name })}
            />
          ))}
        </div>
      </div>
      <div class="style-row style-toggles">
        <label class="xp-check">
          <input type="checkbox" checked={value.bold} onChange={(e) => onChange({ ...value, bold: e.currentTarget.checked })} />
          <b>Grassetto</b>
        </label>
        <label class="xp-check">
          <input
            type="checkbox"
            checked={value.italic}
            onChange={(e) => onChange({ ...value, italic: e.currentTarget.checked })}
          />
          <i>Corsivo</i>
        </label>
      </div>
      <div class="style-preview" style={styleToCss(value)}>
        Ecco come appariranno i tuoi messaggi :)
      </div>
      <div class="picker-foot">
        <span />
        <button type="button" class="xp-button default" onClick={onClose}>
          OK
        </button>
      </div>
    </div>
  );
}

/** Tiene lo scroll in fondo se l'utente era già in fondo. */
export function useStickToBottom(dep: unknown, force = false) {
  const ref = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (el && (force || atBottom.current)) el.scrollTop = el.scrollHeight;
  }, [dep]);
  const scrollToBottom = () => {
    const el = ref.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      atBottom.current = true;
    }
  };
  return { ref, scrollToBottom, atBottom };
}
