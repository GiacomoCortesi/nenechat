import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COLORS, FONTS, LIMITS } from '../../src/shared/config';
import { EMOTICONS, tokenize } from '../../src/shared/emoticons';
import { sniffImage } from '../../src/shared/image';
import {
  charLength,
  checkMessageText,
  checkNickname,
  cleanText,
  dedupeNickname,
  isClientId,
  sanitizeStyle,
} from '../../src/shared/validate';
import { ChatStore } from '../../src/client/lib/chat-store';
import type { ChatMessage } from '../../src/shared/protocol';

const fixture = (f: string) => new Uint8Array(readFileSync(new URL(`../fixtures/${f}`, import.meta.url)));

describe('validazione testo', () => {
  it('conta i caratteri come code point', () => {
    expect(charLength('😀😀')).toBe(2);
    expect(charLength('abc')).toBe(3);
  });

  it('rimuove controlli, override direzionali e spazi superflui', () => {
    expect(cleanText('a\u202Eb\u200Bc\u0007', false)).toBe('abc');
    expect(cleanText('  ciao   mondo  ', false)).toBe('ciao mondo');
    expect(cleanText('a\n\n\n\nb', true)).toBe('a\n\nb');
    expect(cleanText('a\r\nb', true)).toBe('a\nb');
    expect(cleanText('1\n2\n3\n4\n5\n6\n7\n8', true).split('\n')).toHaveLength(7);
  });

  it('nickname', () => {
    expect(checkNickname('  Luca  ')).toEqual({ ok: true, value: 'Luca' });
    expect(checkNickname('')).toEqual({ ok: false, reason: 'empty' });
    expect(checkNickname(42)).toEqual({ ok: false, reason: 'empty' });
    expect(checkNickname('x'.repeat(LIMITS.nicknameMaxLength + 1))).toEqual({ ok: false, reason: 'too_long' });
    expect(checkNickname('a\nb')).toEqual({ ok: true, value: 'a b' });
  });

  it('messaggi', () => {
    expect(checkMessageText('x'.repeat(LIMITS.messageMaxLength)).ok).toBe(true);
    expect(checkMessageText('x'.repeat(LIMITS.messageMaxLength + 1))).toEqual({ ok: false, reason: 'too_long' });
    expect(checkMessageText(' \u200B ')).toEqual({ ok: false, reason: 'empty' });
    expect(checkMessageText('<script>alert(1)</script>')).toEqual({ ok: true, value: '<script>alert(1)</script>' });
  });

  it('stile: solo valori della lista consentita', () => {
    expect(sanitizeStyle({ font: 'Verdana', color: 'rosso', bold: true, italic: false })).toEqual({
      font: 'Verdana',
      color: 'rosso',
      bold: true,
      italic: false,
    });
    expect(sanitizeStyle({ font: 'x;}', color: '#fff', bold: 1 })).toEqual({
      font: 'Tahoma',
      color: 'nero',
      bold: false,
      italic: false,
    });
    expect(sanitizeStyle({ font: '__proto__', color: 'constructor' }).font).toBe('Tahoma');
    expect(sanitizeStyle(null).color).toBe('nero');
  });

  it('font e colori della lista non contengono caratteri pericolosi', () => {
    for (const v of [...Object.values(FONTS), ...Object.values(COLORS)]) expect(v).not.toMatch(/[;{}<>]/);
  });

  it('clientId', () => {
    expect(isClientId('abcdefgh')).toBe(true);
    expect(isClientId('short')).toBe(false);
    expect(isClientId('a'.repeat(65))).toBe(false);
    expect(isClientId('abc def gh')).toBe(false);
    expect(isClientId(12345678)).toBe(false);
  });

  it('nickname duplicati', () => {
    expect(dedupeNickname('Luca', new Set(['Anna']))).toBe('Luca');
    expect(dedupeNickname('Luca', new Set(['luca']))).toBe('Luca (2)');
    expect(dedupeNickname('Luca', new Set(['Luca', 'Luca (2)']))).toBe('Luca (3)');
    const long = 'x'.repeat(LIMITS.nicknameMaxLength);
    const d = dedupeNickname(long, new Set([long]));
    expect(charLength(d)).toBeLessThanOrEqual(LIMITS.nicknameMaxLength);
    expect(d.endsWith(' (2)')).toBe(true);
  });
});

describe('emoticon', () => {
  it('ci sono tutte quelle richieste', () => {
    const codes = EMOTICONS.flatMap((e) => e.codes);
    for (const c of [':)', ':D', ';)', ':P', ':(', ":'(", ':O', ':S', '(H)', '(A)', '(6)', '(L)', '(U)', '(K)', '(Y)', '(N)', '(F)', '(B)', '(D)', '(8)', '(*)']) {
      expect(codes).toContain(c);
    }
  });

  it('tokenizza preferendo i codici più lunghi', () => {
    const t = tokenize("ciao :'( e :) (L)!");
    expect(t.map((x) => (typeof x === 'string' ? x : x.emoticon.file))).toEqual(['ciao ', 'cry', ' e ', 'smile', ' ', 'heart', '!']);
  });

  it('non trasforma il testo in HTML e limita il numero di immagini', () => {
    const t = tokenize('<img src=x onerror=alert(1)> :)');
    expect(t[0]).toBe('<img src=x onerror=alert(1)> ');
    expect(tokenize(':)'.repeat(100)).filter((x) => typeof x !== 'string')).toHaveLength(40);
  });

  it('i file delle emoticon esistono', () => {
    for (const e of EMOTICONS) expect(() => readFileSync(new URL(`../../public/theme/emoticons/${e.file}.svg`, import.meta.url))).not.toThrow();
  });
});

describe('riconoscimento immagini', () => {
  it('JPEG con dimensioni', () => {
    expect(sniffImage(fixture('portrait-exif-gps.jpg'))).toEqual({ mime: 'image/jpeg', width: 3000, height: 2000 });
  });
  it('PNG con dimensioni', () => {
    expect(sniffImage(fixture('orange.png'))).toEqual({ mime: 'image/png', width: 800, height: 600 });
  });
  it('WebP (VP8X)', () => {
    const b = new Uint8Array(40);
    b.set([...'RIFF'].map((c) => c.charCodeAt(0)), 0);
    b.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
    b.set([0x7f, 0x02, 0x00, 0xdf, 0x01, 0x00], 24); // 640 x 480
    expect(sniffImage(b)).toEqual({ mime: 'image/webp', width: 640, height: 480 });
  });
  it('rifiuta SVG, testo e file troncati', () => {
    expect(sniffImage(fixture('not-an-image.jpg'))).toBeNull();
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
    expect(sniffImage(new TextEncoder().encode('GIF89a' + 'x'.repeat(40)))).toBeNull();
  });
});

describe('ChatStore', () => {
  const msg = (id: number, text = `m${id}`): ChatMessage => ({
    id,
    clientId: null,
    userId: null,
    nickname: 'n',
    kind: 'text',
    text,
    style: null,
    photo: null,
    createdAt: id,
  });
  const welcome = (messages: ChatMessage[], extra: Partial<{ reset: boolean; hiddenIds: number[]; clearEpoch: number }> = {}) => ({
    type: 'welcome' as const,
    role: 'screen' as const,
    me: null,
    settings: {} as never,
    messages,
    hiddenIds: [],
    reset: true,
    clearEpoch: 1,
    online: 0,
    ...extra,
  });

  it('deduplica, ordina e limita la finestra', () => {
    const s = new ChatStore(3);
    s.add(msg(1));
    s.add(msg(3));
    s.add(msg(2));
    expect(s.add(msg(2, 'dup'))).toBe(false);
    s.add(msg(4));
    expect(s.messages.map((m) => m.id)).toEqual([2, 3, 4]);
    expect(s.lastId).toBe(4);
  });

  it('welcome incrementale applica nascosti e nuovi messaggi', () => {
    const s = new ChatStore(100);
    s.applyWelcome(welcome([msg(1), msg(2)]));
    s.applyWelcome(welcome([msg(3)], { reset: false, hiddenIds: [1] }));
    expect(s.messages.map((m) => m.id)).toEqual([2, 3]);
  });

  it('svuotamento', () => {
    const s = new ChatStore(100);
    s.applyWelcome(welcome([msg(1)]));
    s.handle({ type: 'history_cleared', clearEpoch: 5 });
    expect(s.messages).toHaveLength(0);
    expect(s.clearEpoch).toBe(5);
  });
});
