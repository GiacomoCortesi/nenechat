/**
 * Emoticon: scorciatoie classiche → file SVG in public/theme/emoticons/.
 * Condiviso tra client e test.
 */

export interface Emoticon {
  /** Nome del file senza estensione. */
  file: string;
  /** Etichetta italiana per il selettore e l'attributo alt. */
  label: string;
  /** Scorciatoie (la prima è quella inserita dal selettore). */
  codes: string[];
}

export const EMOTICONS: Emoticon[] = [
  { file: 'smile', label: 'Sorriso', codes: [':)', ':-)'] },
  { file: 'grin', label: 'Risata', codes: [':D', ':-D', ':d', ':-d'] },
  { file: 'wink', label: 'Occhiolino', codes: [';)', ';-)'] },
  { file: 'tongue', label: 'Linguaccia', codes: [':P', ':-P', ':p', ':-p'] },
  { file: 'sad', label: 'Triste', codes: [':(', ':-('] },
  { file: 'cry', label: 'Pianto', codes: [":'(", ":'-("] },
  { file: 'surprised', label: 'Sorpreso', codes: [':O', ':-O', ':o', ':-o'] },
  { file: 'confused', label: 'Confuso', codes: [':S', ':-S', ':s', ':-s'] },
  { file: 'cool', label: 'Figo', codes: ['(H)', '(h)'] },
  { file: 'angel', label: 'Angioletto', codes: ['(A)', '(a)'] },
  { file: 'devil', label: 'Diavoletto', codes: ['(6)'] },
  { file: 'heart', label: 'Cuore', codes: ['(L)', '(l)'] },
  { file: 'broken-heart', label: 'Cuore spezzato', codes: ['(U)', '(u)'] },
  { file: 'kiss', label: 'Bacio', codes: ['(K)', '(k)'] },
  { file: 'thumbs-up', label: 'Pollice su', codes: ['(Y)', '(y)'] },
  { file: 'thumbs-down', label: 'Pollice giù', codes: ['(N)', '(n)'] },
  { file: 'rose', label: 'Rosa', codes: ['(F)', '(f)'] },
  { file: 'beer', label: 'Birra', codes: ['(B)', '(b)'] },
  { file: 'cocktail', label: 'Cocktail', codes: ['(D)', '(d)'] },
  { file: 'note', label: 'Musica', codes: ['(8)'] },
  { file: 'star', label: 'Stella', codes: ['(*)'] },
  { file: 'cake', label: 'Torta', codes: ['(^)'] },
  { file: 'gift', label: 'Regalo', codes: ['(G)', '(g)'] },
  { file: 'party', label: 'Festa', codes: ['<:o)'] },
];

export type Token = string | { emoticon: Emoticon; code: string };

const byCode = new Map<string, Emoticon>();
for (const e of EMOTICONS) for (const c of e.codes) byCode.set(c, e);
// Le scorciatoie più lunghe vincono (":'(" prima di ":(").
const codes = [...byCode.keys()].sort((a, b) => b.length - a.length);
const pattern = new RegExp(codes.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');

/** Divide il testo in parti di testo semplice ed emoticon. Mai HTML. */
export function tokenize(text: string, maxEmoticons = 40): Token[] {
  const out: Token[] = [];
  let last = 0;
  let count = 0;
  pattern.lastIndex = 0;
  for (let m = pattern.exec(text); m; m = pattern.exec(text)) {
    if (count >= maxEmoticons) break;
    const code = m[0];
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({ emoticon: byCode.get(code)!, code });
    last = m.index + code.length;
    count++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
