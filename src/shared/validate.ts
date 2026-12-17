import { COLORS, DEFAULT_COLOR, DEFAULT_FONT, FONTS, LIMITS } from './config';
import type { TextStyle } from './protocol';

/** Numero di caratteri "visibili" (code point), non di unità UTF-16. */
export function charLength(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/**
 * Rimuove caratteri di controllo, direzionali e invisibili che potrebbero
 * rompere il layout o falsare un nickname. Mantiene gli a capo se richiesto.
 */
export function cleanText(input: string, keepNewlines: boolean): string {
  let s = input.normalize('NFC');
  s = s.replace(/\r\n?/g, '\n');
  // Controlli C0/C1 (tranne \n), override direzionali, zero-width, BOM.
  s = s.replace(
    /[\u0000-\u0009\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g,
    '',
  );
  if (keepNewlines) {
    // Al massimo 2 a capo consecutivi, 6 in totale.
    s = s.replace(/\n{3,}/g, '\n\n');
    let count = 0;
    s = s.replace(/\n/g, () => (++count > 6 ? ' ' : '\n'));
  } else {
    s = s.replace(/\n/g, ' ');
  }
  s = s.replace(/[ \t]{2,}/g, ' ');
  return s.trim();
}

export type Checked<T> = { ok: true; value: T } | { ok: false; reason: 'empty' | 'too_long' };

export function checkNickname(raw: unknown): Checked<string> {
  if (typeof raw !== 'string') return { ok: false, reason: 'empty' };
  const s = cleanText(raw, false);
  if (!s) return { ok: false, reason: 'empty' };
  if (charLength(s) > LIMITS.nicknameMaxLength) return { ok: false, reason: 'too_long' };
  return { ok: true, value: s };
}

export function checkMessageText(raw: unknown): Checked<string> {
  if (typeof raw !== 'string') return { ok: false, reason: 'empty' };
  // Taglio grossolano prima della pulizia per non lavorare su input enormi.
  if (raw.length > LIMITS.messageMaxLength * 4) return { ok: false, reason: 'too_long' };
  const s = cleanText(raw, true);
  if (!s) return { ok: false, reason: 'empty' };
  if (charLength(s) > LIMITS.messageMaxLength) return { ok: false, reason: 'too_long' };
  return { ok: true, value: s };
}

/** Normalizza uno stile: qualunque valore non consentito torna al default. */
export function sanitizeStyle(raw: unknown): TextStyle {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const font = typeof r.font === 'string' && Object.hasOwn(FONTS, r.font) ? r.font : DEFAULT_FONT;
  const color =
    typeof r.color === 'string' && Object.hasOwn(COLORS, r.color) ? r.color : DEFAULT_COLOR;
  return { font, color, bold: r.bold === true, italic: r.italic === true };
}

/** Id client: stringa breve con caratteri sicuri. */
export function isClientId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);
}

/** Aggiunge un suffisso " (n)" a un nickname già in uso. */
export function dedupeNickname(base: string, taken: Set<string>): string {
  const key = (s: string) => s.toLocaleLowerCase('it');
  const lower = new Set([...taken].map(key));
  if (!lower.has(key(base))) return base;
  for (let i = 2; i < 1000; i++) {
    const suffix = ` (${i})`;
    // Rispetta il limite di lunghezza tagliando la base se serve.
    const chars = [...base];
    const room = LIMITS.nicknameMaxLength - suffix.length;
    const candidate = (chars.length > room ? chars.slice(0, room).join('').trimEnd() : base) + suffix;
    if (!lower.has(key(candidate))) return candidate;
  }
  return base + ' (' + Date.now().toString(36) + ')';
}
