#!/usr/bin/env node
/**
 * Genera le risorse grafiche originali del tema in public/theme/.
 * Tutto è disegnato da zero in SVG: nessun file Microsoft.
 * Uso: node scripts/gen-theme.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'theme');
const out = (rel, svg) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, svg.trim().replace(/\n\s*/g, '\n') + '\n');
};

// ------------------------------------------------------------------ emoticon

const svg20 = (body, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="20" height="20">
<defs>${defs}</defs>${body}</svg>`;

const faceGrad = (id = 'f', a = '#fffbd0', b = '#ffe23d', c = '#f0a800') =>
  `<radialGradient id="${id}" cx="35%" cy="28%" r="78%"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></radialGradient>`;
const face = (fill = 'url(#f)', stroke = '#8a5a00', cy = 10, r = 8.6) =>
  `<circle cx="10" cy="${cy}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>` +
  `<ellipse cx="7.6" cy="${cy - 5}" rx="3" ry="1.6" fill="#fff" opacity=".55"/>`;
const eyes = (dy = 0, rx = 0.95, ry = 1.45, col = '#3a2400') =>
  `<ellipse cx="7" cy="${8 + dy}" rx="${rx}" ry="${ry}" fill="${col}"/><ellipse cx="13" cy="${8 + dy}" rx="${rx}" ry="${ry}" fill="${col}"/>`;
const ink = 'stroke="#3a2400" stroke-width="1.15" stroke-linecap="round" fill="none"';

const emoticons = {
  smile: face() + eyes() + `<path d="M5.8 11.6 Q10 15.8 14.2 11.6" ${ink}/>`,
  grin:
    face() +
    eyes(-0.3) +
    `<path d="M5.2 10.6 Q10 18.2 14.8 10.6 Z" fill="#fff" stroke="#3a2400" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="M7.2 14.2 Q10 16.6 12.8 14.2 Q10 15.2 7.2 14.2Z" fill="#e8435a"/>`,
  wink:
    face() +
    `<path d="M5.7 8.4 Q7 7 8.3 8.4" ${ink}/><ellipse cx="13" cy="8" rx=".95" ry="1.45" fill="#3a2400"/>` +
    `<path d="M5.8 11.6 Q10 15.8 14.2 11.6" ${ink}/>`,
  tongue:
    face() +
    eyes() +
    `<path d="M8.6 12.4 q1.6 4.4 3.4 0 z" fill="#e8435a" stroke="#9c1f33" stroke-width=".6"/>` +
    `<path d="M5.8 12 Q10 13.8 14.2 12" ${ink}/>`,
  sad: face() + eyes(0.4) + `<path d="M6.3 14.6 Q10 10.8 13.7 14.6" ${ink}/>`,
  cry:
    face() +
    eyes(0.4) +
    `<path d="M6.5 14.6 Q10 11 13.5 14.6" ${ink}/>` +
    `<path d="M5.6 10.2 q-1.6 2.6 0 3.4 q1.6-.8 0-3.4z" fill="#4aa8ff" stroke="#1d6fc4" stroke-width=".5"/>` +
    `<path d="M14.4 10.2 q-1.6 2.6 0 3.4 q1.6-.8 0-3.4z" fill="#4aa8ff" stroke="#1d6fc4" stroke-width=".5"/>`,
  surprised:
    face() +
    `<circle cx="7" cy="7.6" r="1.6" fill="#fff" stroke="#3a2400" stroke-width=".8"/><circle cx="7" cy="7.8" r=".8" fill="#3a2400"/>` +
    `<circle cx="13" cy="7.6" r="1.6" fill="#fff" stroke="#3a2400" stroke-width=".8"/><circle cx="13" cy="7.8" r=".8" fill="#3a2400"/>` +
    `<ellipse cx="10" cy="13.4" rx="1.9" ry="2.3" fill="#6b2a00" stroke="#3a2400" stroke-width=".8"/>`,
  confused:
    face() +
    `<ellipse cx="7" cy="8" rx=".95" ry="1.2" fill="#3a2400"/><ellipse cx="13" cy="7.6" rx=".95" ry="1.6" fill="#3a2400"/>` +
    `<path d="M5.6 13.2 q1.1-1.6 2.2 0 t2.2 0 t2.2 0 t2.2 0" ${ink}/>`,
  cool:
    face() +
    `<path d="M3.2 6.6 H16.8" stroke="#111" stroke-width="1"/>` +
    `<path d="M3.6 6.6 h5.2 v1.6 q0 2.2-2.6 2.2 q-2.6 0-2.6-2.2z" fill="#151515"/>` +
    `<path d="M11.2 6.6 h5.2 v1.6 q0 2.2-2.6 2.2 q-2.6 0-2.6-2.2z" fill="#151515"/>` +
    `<path d="M4.6 7.2 h2" stroke="#7da6ff" stroke-width=".7" stroke-linecap="round"/><path d="M12.2 7.2 h2" stroke="#7da6ff" stroke-width=".7" stroke-linecap="round"/>` +
    `<path d="M6.6 13 Q10 15.6 13.6 12.4" ${ink}/>`,
  angel:
    `<ellipse cx="10" cy="2.4" rx="5" ry="1.5" fill="none" stroke="#f2c500" stroke-width="1.3"/>` +
    `<circle cx="10" cy="11.2" r="7.8" fill="url(#f)" stroke="#8a5a00" stroke-width="1"/>` +
    `<ellipse cx="8" cy="7.2" rx="2.6" ry="1.3" fill="#fff" opacity=".55"/>` +
    `<path d="M6 9.4 Q7 8.6 8 9.4" ${ink}/><path d="M12 9.4 Q13 8.6 14 9.4" ${ink}/>` +
    `<path d="M6.6 12.8 Q10 16.2 13.4 12.8" ${ink}/>`,
  devil:
    `<path d="M3.4 6.2 L2.6 1.2 L6.8 4.2Z" fill="#a00000" stroke="#4d0000" stroke-width=".6"/>` +
    `<path d="M16.6 6.2 L17.4 1.2 L13.2 4.2Z" fill="#a00000" stroke="#4d0000" stroke-width=".6"/>` +
    face('url(#d)', '#5c0000') +
    `<path d="M5.4 7.4 L8.4 8.6" stroke="#2a0000" stroke-width="1.2" stroke-linecap="round"/><path d="M14.6 7.4 L11.6 8.6" stroke="#2a0000" stroke-width="1.2" stroke-linecap="round"/>` +
    `<path d="M5.6 11.4 Q10 16.8 14.4 11.4 Q10 13.6 5.6 11.4Z" fill="#fff" stroke="#2a0000" stroke-width=".9"/>`,
  heart:
    `<path d="M10 17.6 C4 13 1.6 10 1.6 6.6 C1.6 4 3.6 2.2 6 2.2 C7.8 2.2 9.2 3.2 10 4.6 C10.8 3.2 12.2 2.2 14 2.2 C16.4 2.2 18.4 4 18.4 6.6 C18.4 10 16 13 10 17.6Z" fill="url(#h)" stroke="#7a0010" stroke-width="1"/>` +
    `<ellipse cx="5.6" cy="5.6" rx="2" ry="1.3" fill="#fff" opacity=".6" transform="rotate(-30 5.6 5.6)"/>`,
  'broken-heart':
    `<path d="M9.4 17.2 C4 13 1.4 10 1.4 6.6 C1.4 4 3.4 2.2 5.8 2.2 C7.4 2.2 8.6 3 9.4 4.2 L8.2 7.6 L10 9.6 L8.6 12.4Z" fill="url(#h)" stroke="#5a5a5a" stroke-width=".9" stroke-linejoin="round"/>` +
    `<path d="M10.8 17.4 C16 13 18.6 10 18.6 6.6 C18.6 4 16.6 2.2 14.2 2.2 C12.6 2.2 11.4 3 10.6 4.2 L9.6 7.6 L11.4 9.6 L10 12.4Z" fill="url(#h)" stroke="#5a5a5a" stroke-width=".9" stroke-linejoin="round" transform="rotate(8 14 10)"/>`,
  kiss:
    `<path d="M1.6 10 Q5 5 8 6.6 Q10 7.6 12 6.6 Q15 5 18.4 10 Q15 16 10 16 Q5 16 1.6 10Z" fill="url(#h)" stroke="#6d0010" stroke-width="1"/>` +
    `<path d="M2.6 10 Q10 11.8 17.4 10" stroke="#6d0010" stroke-width=".9" fill="none"/>` +
    `<ellipse cx="7" cy="8.4" rx="1.6" ry=".7" fill="#fff" opacity=".6"/>`,
  'thumbs-up':
    `<path d="M3 9 h3.4 v8.4 H3z" fill="#3b6fd8" stroke="#1b3c80" stroke-width=".8"/>` +
    `<path d="M6.4 9.2 L9.4 3.4 Q10.6 1.8 11.6 3 Q12.2 4 11.4 6.6 L11 8 H16 Q17.6 8.2 17.2 9.8 Q17.8 10.6 17 11.6 Q17.6 12.6 16.6 13.4 Q17 14.6 15.8 15.2 Q15.4 16.8 13.8 16.8 H8.4 Q7 16.8 6.4 16Z" fill="url(#f)" stroke="#8a5a00" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="M11.6 11.2 H16.4 M11.6 13.6 H16 M12 15.6 H15.2" stroke="#8a5a00" stroke-width=".7"/>`,
  rose:
    `<path d="M10 10.4 Q9.4 14.4 10.4 19" stroke="#2c7a1a" stroke-width="1.3" fill="none"/>` +
    `<path d="M10.2 14.6 Q13.6 12 15.6 13.8 Q13 16.2 10.2 14.6Z" fill="#46a52a" stroke="#1f5c12" stroke-width=".6"/>` +
    `<path d="M10 2 C14 2 16 4.4 15.4 7.4 C15 9.8 12.4 11.4 10 11.4 C7.6 11.4 5 9.8 4.6 7.4 C4 4.4 6 2 10 2Z" fill="url(#h)" stroke="#6d0010" stroke-width=".9"/>` +
    `<path d="M10 4.4 C12.6 4.4 13 6.6 11.4 7.6 C10 8.4 8.2 7.4 8.8 6 C9.2 5.2 10.6 5.4 10.6 6.2" stroke="#6d0010" stroke-width=".8" fill="none"/>`,
  beer:
    `<path d="M14.2 7.4 h1.6 q2 0 2 2.2 v2.4 q0 2.2-2 2.2 h-1.6" fill="none" stroke="#a46a00" stroke-width="1.4"/>` +
    `<rect x="3.8" y="6" width="10.6" height="12" rx="1.2" fill="url(#beer)" stroke="#8a5a00" stroke-width=".9"/>` +
    `<path d="M3.4 6.6 Q3.4 2.6 6.4 3.2 Q7.6 1.4 9.6 2.6 Q11.6 1.4 13 3.2 Q15.4 3 14.8 6.6 Q13.4 8 12.4 6.8 Q11 8.2 9.4 6.8 Q7.8 8.2 6.2 6.8 Q4.6 8 3.4 6.6Z" fill="#fff" stroke="#b8b8b8" stroke-width=".7"/>` +
    `<path d="M6.4 10 v6 M9 10 v6 M11.6 10 v6" stroke="#ffe08a" stroke-width=".8" opacity=".8"/>`,
  cocktail:
    `<path d="M14.4 1.2 L11.2 8" stroke="#e8435a" stroke-width="1.1" stroke-linecap="round"/>` +
    `<path d="M2.4 4 H17.6 L10 12Z" fill="url(#cock)" stroke="#5a6d80" stroke-width=".9" stroke-linejoin="round"/>` +
    `<path d="M10 12 V17.4 M6.6 18.2 H13.4" stroke="#5a6d80" stroke-width="1.2" stroke-linecap="round"/>` +
    `<circle cx="7.6" cy="6" r="1.4" fill="#5ea51e" stroke="#2c5a0a" stroke-width=".6"/>`,
  note:
    `<path d="M7 15.4 V4.6 L16 2.6 V13.4" stroke="#1d3c9c" stroke-width="1.4" fill="none" stroke-linejoin="round"/>` +
    `<path d="M7 6.8 L16 4.8" stroke="#1d3c9c" stroke-width="1.8"/>` +
    `<ellipse cx="5" cy="15.6" rx="2.6" ry="2" fill="url(#blue)" stroke="#0f246b" stroke-width=".7" transform="rotate(-18 5 15.6)"/>` +
    `<ellipse cx="14" cy="13.6" rx="2.6" ry="2" fill="url(#blue)" stroke="#0f246b" stroke-width=".7" transform="rotate(-18 14 13.6)"/>`,
  star:
    `<path d="M10 1.4 L12.6 7 L18.6 7.6 L14 11.6 L15.4 17.8 L10 14.6 L4.6 17.8 L6 11.6 L1.4 7.6 L7.4 7Z" fill="url(#f)" stroke="#a66b00" stroke-width="1" stroke-linejoin="round"/>` +
    `<path d="M8 6.6 L10 3.8 L11 6.4" stroke="#fff" stroke-width=".8" fill="none" opacity=".8"/>`,
  cake:
    `<path d="M10 1.4 q1.4 1.8 0 3 q-1.4-1.2 0-3z" fill="#ff9a00" stroke="#c45a00" stroke-width=".5"/>` +
    `<rect x="9.3" y="4.4" width="1.4" height="3.4" fill="#4aa8ff" stroke="#1d6fc4" stroke-width=".4"/>` +
    `<rect x="2.6" y="11.4" width="14.8" height="6.4" rx="1" fill="#c98a4b" stroke="#6b3d14" stroke-width=".8"/>` +
    `<rect x="4.2" y="7.8" width="11.6" height="4.2" rx=".8" fill="#f9c6dd" stroke="#a24d76" stroke-width=".8"/>` +
    `<path d="M4.2 9 q1.5 1.6 2.9 0 q1.5 1.6 2.9 0 q1.5 1.6 2.9 0 q1.5 1.6 2.9 0" fill="none" stroke="#fff" stroke-width=".9"/>` +
    `<path d="M2.6 14.4 H17.4" stroke="#fff3c4" stroke-width="1.1"/>`,
  gift:
    `<rect x="2.6" y="8" width="14.8" height="10" fill="#e02a2a" stroke="#7a0b0b" stroke-width=".8"/>` +
    `<rect x="1.8" y="5.6" width="16.4" height="3.4" fill="#f14a4a" stroke="#7a0b0b" stroke-width=".8"/>` +
    `<rect x="8.8" y="5.6" width="2.4" height="12.4" fill="#ffd21a" stroke="#a37c00" stroke-width=".5"/>` +
    `<path d="M10 5.6 Q6 1 4.6 3.4 Q4 5.4 10 5.6 Q14 1 15.4 3.4 Q16 5.4 10 5.6Z" fill="#ffd21a" stroke="#a37c00" stroke-width=".7"/>`,
  party:
    `<path d="M10 0.6 L13.6 7 H6.4Z" fill="url(#hat)" stroke="#55207a" stroke-width=".7" stroke-linejoin="round"/>` +
    `<circle cx="10" cy="0.9" r="1" fill="#ffd21a"/>` +
    `<circle cx="10" cy="12" r="7.4" fill="url(#f)" stroke="#8a5a00" stroke-width="1"/>` +
    `<ellipse cx="7" cy="10.6" rx=".9" ry="1.3" fill="#3a2400"/><ellipse cx="13" cy="10.6" rx=".9" ry="1.3" fill="#3a2400"/>` +
    `<path d="M10 14.2 L16.6 13.2 L16.6 16 Z" fill="#4aa8ff" stroke="#1d6fc4" stroke-width=".5"/>` +
    `<circle cx="10" cy="14.6" r="1.3" fill="#6b2a00"/>`,
};

const sharedDefs =
  faceGrad() +
  faceGrad('d', '#ffc2c2', '#ff4a4a', '#b30000') +
  `<linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6f7f"/><stop offset=".6" stop-color="#e3102a"/><stop offset="1" stop-color="#a0001a"/></linearGradient>` +
  `<linearGradient id="beer" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffb000"/><stop offset=".45" stop-color="#ffd25a"/><stop offset="1" stop-color="#d88a00"/></linearGradient>` +
  `<linearGradient id="cock" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd1e6"/><stop offset=".25" stop-color="#ff7fb8"/><stop offset="1" stop-color="#e0337f"/></linearGradient>` +
  `<linearGradient id="blue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7ea6ff"/><stop offset="1" stop-color="#1d3c9c"/></linearGradient>` +
  `<linearGradient id="hat" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e5a4ff"/><stop offset="1" stop-color="#8a2be2"/></linearGradient>`;

for (const [name, body] of Object.entries(emoticons)) {
  out(`emoticons/${name}.svg`, svg20(body, sharedDefs));
}
// Pollice giù: il pollice su capovolto.
out(
  'emoticons/thumbs-down.svg',
  svg20(`<g transform="rotate(180 10 10)">${emoticons['thumbs-up']}</g>`, sharedDefs),
);

// --------------------------------------------------------------------- icone

const svg = (vb, body, defs = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vb} ${vb}" width="${vb}" height="${vb}">
<defs>${defs}</defs>${body}</svg>`;

const icons = {
  // Icona dell'app: due fumetti sovrapposti, arancio e verde.
  app: svg(
    48,
    `<path d="M6 8 h24 q5 0 5 5 v10 q0 5-5 5 H17 l-7 7 v-7 H6 q-5 0-5-5 V13 q0-5 5-5z" fill="url(#o)" stroke="#9a4a00" stroke-width="1.5"/>` +
      `<path d="M20 20 h21 q5 0 5 5 v9 q0 5-5 5 h-2 v7 l-7-7 H20 q-5 0-5-5 v-9 q0-5 5-5z" fill="url(#g)" stroke="#1f6b12" stroke-width="1.5"/>` +
      `<circle cx="11" cy="18" r="2" fill="#fff"/><circle cx="18" cy="18" r="2" fill="#fff"/><circle cx="25" cy="18" r="2" fill="#fff"/>` +
      `<path d="M23 30 q7.5 6 15 0" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/>` +
      `<path d="M7 10.5 h20" stroke="#fff" stroke-width="1.6" opacity=".55" stroke-linecap="round"/>`,
    `<linearGradient id="o" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffc75a"/><stop offset="1" stop-color="#f07800"/></linearGradient>` +
      `<linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8be05a"/><stop offset="1" stop-color="#2e9a17"/></linearGradient>`,
  ),
  // Emblema del pulsante Start: quattro cerchi colorati (originale).
  start: svg(
    32,
    `<circle cx="10" cy="10" r="7" fill="#ff5a2a" stroke="#fff" stroke-width="1.4"/>` +
      `<circle cx="22" cy="10" r="7" fill="#4fc434" stroke="#fff" stroke-width="1.4"/>` +
      `<circle cx="10" cy="22" r="7" fill="#2f8cff" stroke="#fff" stroke-width="1.4"/>` +
      `<circle cx="22" cy="22" r="7" fill="#ffd21a" stroke="#fff" stroke-width="1.4"/>` +
      `<circle cx="16" cy="16" r="4" fill="#fff"/><circle cx="16" cy="16" r="2.4" fill="#e8435a"/>`,
  ),
  font: svg(
    32,
    `<path d="M5 27 L14 4 h4 l9 23 h-5 l-2.2-6 h-9.6 L8 27z M11.6 17 h6.8 L15 7.6z" fill="#1d3c9c"/>` +
      `<rect x="3" y="28" width="26" height="3" fill="#e02a2a"/>`,
  ),
  photo: svg(
    32,
    `<rect x="2" y="8" width="28" height="19" rx="3" fill="url(#cam)" stroke="#2a2a2a" stroke-width="1.2"/>` +
      `<path d="M10 8 l2-4 h8 l2 4" fill="#5a5a5a" stroke="#2a2a2a" stroke-width="1.2"/>` +
      `<circle cx="16" cy="17.5" r="6.5" fill="#222" stroke="#bbb" stroke-width="1.5"/>` +
      `<circle cx="16" cy="17.5" r="3.6" fill="url(#lens)"/><circle cx="14.6" cy="16" r="1.2" fill="#fff" opacity=".8"/>` +
      `<rect x="24" y="11" width="3.5" height="2.5" fill="#ffe56a"/>`,
    `<linearGradient id="cam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d9d9d9"/><stop offset="1" stop-color="#7a7a7a"/></linearGradient>` +
      `<radialGradient id="lens"><stop offset="0" stop-color="#6fa8ff"/><stop offset="1" stop-color="#0b2a6b"/></radialGradient>`,
  ),
  // Trillo: un campanello con linee di vibrazione.
  nudge: svg(
    32,
    `<path d="M16 4 q-8 0-8 9 v6 l-3 4 h22 l-3-4 v-6 q0-9-8-9z" fill="url(#bell)" stroke="#8a5a00" stroke-width="1.3" stroke-linejoin="round"/>` +
      `<circle cx="16" cy="25.5" r="2.8" fill="#c98a00" stroke="#8a5a00" stroke-width="1"/>` +
      `<path d="M3 9 q-2 4 0 8 M29 9 q2 4 0 8 M6 7 q-2 6 0 12 M26 7 q2 6 0 12" stroke="#e02a2a" stroke-width="1.6" fill="none" stroke-linecap="round"/>`,
    `<linearGradient id="bell" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1a0"/><stop offset=".5" stop-color="#ffd21a"/><stop offset="1" stop-color="#d89a00"/></linearGradient>`,
  ),
  error: svg(
    32,
    `<circle cx="16" cy="16" r="14" fill="url(#r)" stroke="#8a0000" stroke-width="1.2"/>` +
      `<path d="M10 10 L22 22 M22 10 L10 22" stroke="#fff" stroke-width="3.6" stroke-linecap="round"/>`,
    `<radialGradient id="r" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#ff9c8a"/><stop offset=".55" stop-color="#e3200b"/><stop offset="1" stop-color="#a00000"/></radialGradient>`,
  ),
  info: svg(
    32,
    `<circle cx="16" cy="16" r="14" fill="url(#b)" stroke="#0b3a8c" stroke-width="1.2"/>` +
      `<circle cx="16" cy="9" r="2.4" fill="#fff"/><rect x="13.6" y="13" width="4.8" height="12" rx="1.2" fill="#fff"/>`,
    `<radialGradient id="b" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#a8cfff"/><stop offset=".55" stop-color="#2f7cf0"/><stop offset="1" stop-color="#0b3a8c"/></radialGradient>`,
  ),
  warning: svg(
    32,
    `<path d="M16 2.5 L30 28 H2Z" fill="url(#y)" stroke="#8a6a00" stroke-width="1.3" stroke-linejoin="round"/>` +
      `<rect x="14.4" y="11" width="3.2" height="9.5" rx="1" fill="#222"/><circle cx="16" cy="24" r="1.8" fill="#222"/>`,
    `<linearGradient id="y" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3a0"/><stop offset="1" stop-color="#ffc400"/></linearGradient>`,
  ),
  folder: svg(
    48,
    `<path d="M3 11 q0-3 3-3 h12 l4 4 h20 q3 0 3 3 v24 q0 3-3 3 H6 q-3 0-3-3z" fill="#e2b33c" stroke="#a37400" stroke-width="1.2"/>` +
      `<path d="M3 19 q0-3 3-3 h36 q3 0 3 3 v20 q0 3-3 3 H6 q-3 0-3-3z" fill="url(#fo)" stroke="#a37400" stroke-width="1.2"/>` +
      `<rect x="10" y="22" width="16" height="12" fill="#fff" stroke="#8a8a8a" transform="rotate(-8 18 28)"/>` +
      `<path d="M11.5 31 l4-5 3 3 2-2 4 4" fill="none" stroke="#2f8cff" stroke-width="1.4" transform="rotate(-8 18 28)"/>`,
    `<linearGradient id="fo" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe9a6"/><stop offset="1" stop-color="#f2c14e"/></linearGradient>`,
  ),
  computer: svg(
    48,
    `<rect x="5" y="5" width="38" height="28" rx="2.5" fill="#d9d6c8" stroke="#6a6a6a" stroke-width="1.2"/>` +
      `<rect x="9" y="9" width="30" height="20" fill="url(#scr)" stroke="#3a3a3a"/>` +
      `<path d="M9 22 q8-6 15-2 t15-3 V29 H9z" fill="#4fae2c"/>` +
      `<path d="M19 33 h10 l2 5 H17z" fill="#bdb9a8" stroke="#6a6a6a"/>` +
      `<rect x="10" y="38" width="28" height="5" rx="1.5" fill="#d9d6c8" stroke="#6a6a6a"/>`,
    `<linearGradient id="scr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d63d8"/><stop offset="1" stop-color="#9fd0ff"/></linearGradient>`,
  ),
  bin: svg(
    48,
    `<path d="M10 14 h28 l-3 29 q-.3 2-2.4 2 H15.4 q-2.1 0-2.4-2z" fill="url(#bin)" stroke="#5a6d80" stroke-width="1.2"/>` +
      `<rect x="7" y="9" width="34" height="5" rx="2" fill="#dfe8f2" stroke="#5a6d80" stroke-width="1.2"/>` +
      `<path d="M18 18 l1 22 M24 18 v22 M30 18 l-1 22" stroke="#8aa0b6" stroke-width="1.4"/>` +
      `<rect x="19" y="5" width="10" height="4" rx="1.5" fill="#dfe8f2" stroke="#5a6d80"/>`,
    `<linearGradient id="bin" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c9d6e4"/><stop offset=".5" stop-color="#f4f8fc"/><stop offset="1" stop-color="#aebfd2"/></linearGradient>`,
  ),
  network: svg(
    16,
    `<rect x="1" y="2" width="9" height="7" fill="#9fd0ff" stroke="#1d3c79" stroke-width=".9"/>` +
      `<rect x="6" y="7" width="9" height="7" fill="#9fd0ff" stroke="#1d3c79" stroke-width=".9"/>` +
      `<rect x="2.5" y="3.5" width="6" height="4" fill="#2d63d8"/><rect x="7.5" y="8.5" width="6" height="4" fill="#2d63d8"/>`,
  ),
  'network-off': svg(
    16,
    `<rect x="1" y="2" width="9" height="7" fill="#d0d0d0" stroke="#555" stroke-width=".9"/>` +
      `<rect x="6" y="7" width="9" height="7" fill="#d0d0d0" stroke="#555" stroke-width=".9"/>` +
      `<circle cx="11.5" cy="11.5" r="3.8" fill="#e3200b" stroke="#fff" stroke-width=".8"/>` +
      `<path d="M9.8 9.8 l3.4 3.4 M13.2 9.8 l-3.4 3.4" stroke="#fff" stroke-width="1.1"/>`,
  ),
  volume: svg(
    16,
    `<path d="M2 6 h3 l4-3.5 v11 L5 10 H2z" fill="#e9e9e9" stroke="#333" stroke-width=".8"/>` +
      `<path d="M11 5.5 q2 2.5 0 5 M12.8 3.8 q3.4 4.2 0 8.4" stroke="#fff" stroke-width="1.1" fill="none"/>`,
  ),
  people: svg(
    32,
    `<circle cx="11" cy="9" r="5" fill="url(#p1)" stroke="#1f6b12"/><path d="M2 28 q0-11 9-11 t9 11z" fill="url(#p1)" stroke="#1f6b12"/>` +
      `<circle cx="21" cy="11" r="5" fill="url(#p2)" stroke="#1d3c9c"/><path d="M12 30 q0-11 9-11 t9 11z" fill="url(#p2)" stroke="#1d3c9c"/>`,
    `<linearGradient id="p1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b6f08a"/><stop offset="1" stop-color="#3aa51e"/></linearGradient>` +
      `<linearGradient id="p2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a8cfff"/><stop offset="1" stop-color="#2f6fe0"/></linearGradient>`,
  ),
  key: svg(
    32,
    `<circle cx="10" cy="16" r="7" fill="url(#k)" stroke="#8a5a00" stroke-width="1.3"/><circle cx="8" cy="16" r="2.2" fill="#fff" stroke="#8a5a00"/>` +
      `<path d="M16.5 14 H30 v4 h-3 v4 h-3.5 v-4 h-2 v3 H18 v-3 h-1.5z" fill="url(#k)" stroke="#8a5a00" stroke-width="1.1" stroke-linejoin="round"/>`,
    `<linearGradient id="k" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe98a"/><stop offset="1" stop-color="#d89a00"/></linearGradient>`,
  ),
  viewer: svg(
    32,
    `<rect x="2" y="4" width="28" height="22" rx="1.5" fill="#fff" stroke="#3a5a8a" stroke-width="1.3"/>` +
      `<rect x="4.5" y="6.5" width="23" height="17" fill="url(#sky)"/>` +
      `<path d="M4.5 20 q6-6 11-2 t12-3 v8.5 h-23z" fill="#4fae2c"/><circle cx="22" cy="11" r="2.4" fill="#ffe56a"/>`,
    `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2d63d8"/><stop offset="1" stop-color="#bfe0ff"/></linearGradient>`,
  ),
  // Immagine utente della schermata di avvio: una palla da discoteca.
  'user-tile': svg(
    64,
    `<rect width="64" height="64" rx="4" fill="url(#bg)"/>` +
      `<path d="M32 2 v10" stroke="#ccc" stroke-width="1.5"/>` +
      `<circle cx="32" cy="34" r="22" fill="url(#ball)" stroke="#5a5a7a" stroke-width="1.2"/>` +
      `<g stroke="#5a5a7a" stroke-width=".7" opacity=".7" fill="none">` +
      `<ellipse cx="32" cy="34" rx="22" ry="7"/><ellipse cx="32" cy="34" rx="22" ry="15"/>` +
      `<ellipse cx="32" cy="34" rx="7" ry="22"/><ellipse cx="32" cy="34" rx="15" ry="22"/><path d="M10 34 h44 M32 12 v44"/></g>` +
      `<g fill="#fff"><rect x="21" y="22" width="5" height="5" opacity=".95"/><rect x="27" y="17" width="4" height="4" opacity=".7"/><rect x="38" y="40" width="4" height="4" opacity=".6"/></g>` +
      `<g fill="#ffe56a"><path d="M52 10 l1.5 3.5 3.5 1.5 -3.5 1.5 -1.5 3.5 -1.5-3.5 -3.5-1.5 3.5-1.5z"/><path d="M10 50 l1 2.5 2.5 1 -2.5 1 -1 2.5 -1-2.5 -2.5-1 2.5-1z"/></g>`,
    `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7a3fd1"/><stop offset="1" stop-color="#e0337f"/></linearGradient>` +
      `<radialGradient id="ball" cx="38%" cy="32%" r="75%"><stop offset="0" stop-color="#ffffff"/><stop offset=".4" stop-color="#c9d1e6"/><stop offset="1" stop-color="#6a7090"/></radialGradient>`,
  ),
};

for (const [name, s] of Object.entries(icons)) out(`icons/${name}.svg`, s);

// --------------------------------------------------------------------- sfondo
// Colline verdi sotto un cielo azzurro con nuvole: composizione originale.

out(
  'wallpaper.svg',
  // Disegno originale: una grande collina erbosa sotto un cielo azzurro con nuvole.
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#0a4fc9"/><stop offset=".3" stop-color="#2b78e4"/><stop offset=".6" stop-color="#6eaef2"/><stop offset=".8" stop-color="#a9d2fa"/><stop offset="1" stop-color="#d9eeff"/>
</linearGradient>
<radialGradient id="cl" cx="50%" cy="35%" r="65%">
<stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#f6f9ff"/><stop offset="1" stop-color="#cfdcef"/>
</radialGradient>
<linearGradient id="hill" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#8fd63a"/><stop offset=".18" stop-color="#5fb723"/><stop offset=".5" stop-color="#3f9a14"/><stop offset="1" stop-color="#1d6407"/>
</linearGradient>
<linearGradient id="back" x1="0" y1="0" x2="0" y2="1">
<stop offset="0" stop-color="#7fbf4a"/><stop offset="1" stop-color="#3f8a1c"/>
</linearGradient>
<radialGradient id="light" cx="760" cy="560" r="760" gradientUnits="userSpaceOnUse">
<stop offset="0" stop-color="#d8ff7a" stop-opacity=".55"/><stop offset=".5" stop-color="#b8f05a" stop-opacity=".18"/><stop offset="1" stop-color="#b8f05a" stop-opacity="0"/>
</radialGradient>
<linearGradient id="shade" x1="0" y1="0" x2="1" y2="0">
<stop offset="0" stop-color="#0c3d02" stop-opacity=".35"/><stop offset=".35" stop-color="#0c3d02" stop-opacity="0"/><stop offset=".7" stop-color="#0c3d02" stop-opacity="0"/><stop offset="1" stop-color="#0c3d02" stop-opacity=".4"/>
</linearGradient>
<filter id="puff" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="15"/></filter>
<filter id="wisp" x="-20%" y="-200%" width="140%" height="500%"><feGaussianBlur stdDeviation="10 4"/></filter>
<filter id="haze" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="22"/></filter>
<filter id="grass" x="0" y="0" width="100%" height="100%">
<feTurbulence type="fractalNoise" baseFrequency=".9 .25" numOctaves="2" seed="7" result="n"/>
<feColorMatrix in="n" type="matrix" values="0 0 0 0 .1  0 0 0 0 .3  0 0 0 0 .02  0 0 0 -1.4 .9"/>
<feComposite in2="SourceGraphic" operator="in"/>
</filter>
<clipPath id="hc"><path d="M-40 640 C 180 560 470 470 820 478 C 1120 486 1370 560 1600 640 C 1740 688 1860 712 1960 716 V1100 H-40Z"/></clipPath>
</defs>
<rect width="1920" height="1080" fill="url(#sky)"/>
<g filter="url(#haze)" fill="#fff" opacity=".55">
<ellipse cx="1500" cy="560" rx="520" ry="60"/><ellipse cx="300" cy="590" rx="420" ry="50"/>
</g>
<g fill="#fff" opacity=".6" filter="url(#wisp)">
<ellipse cx="640" cy="120" rx="260" ry="10"/><ellipse cx="1620" cy="260" rx="220" ry="9"/><ellipse cx="980" cy="230" rx="160" ry="7"/><ellipse cx="200" cy="330" rx="180" ry="8"/>
</g>
<g opacity=".92">
<g filter="url(#puff)" fill="url(#cl)">
<circle cx="250" cy="230" r="70"/><circle cx="330" cy="190" r="95"/><circle cx="440" cy="210" r="80"/><circle cx="520" cy="250" r="55"/><ellipse cx="380" cy="270" rx="200" ry="45"/>
<circle cx="1180" cy="150" r="60"/><circle cx="1260" cy="115" r="85"/><circle cx="1360" cy="135" r="70"/><circle cx="1440" cy="170" r="45"/><ellipse cx="1310" cy="185" rx="190" ry="40"/>
<circle cx="820" cy="330" r="40"/><circle cx="880" cy="305" r="55"/><circle cx="950" cy="325" r="42"/><ellipse cx="885" cy="350" rx="120" ry="25"/>
<circle cx="1680" cy="380" r="35"/><circle cx="1735" cy="360" r="48"/><circle cx="1795" cy="385" r="32"/><ellipse cx="1740" cy="400" rx="110" ry="20"/>
<circle cx="80" cy="420" r="30"/><circle cx="130" cy="400" r="42"/><ellipse cx="120" cy="438" rx="95" ry="18"/>
</g>
</g>
<path d="M-40 650 C 300 610 600 600 900 610 C 1250 622 1600 600 1960 590 V1100 H-40Z" fill="url(#back)" opacity=".9"/>
<g clip-path="url(#hc)">
<rect x="-40" y="400" width="2000" height="700" fill="url(#hill)"/>
<rect x="-40" y="400" width="2000" height="700" fill="url(#light)"/>
<rect x="-40" y="400" width="2000" height="700" fill="url(#shade)"/>
<rect x="-40" y="400" width="2000" height="700" fill="#2f8a10" filter="url(#grass)" opacity=".55"/>
</g>
<path d="M-40 640 C 180 560 470 470 820 478 C 1120 486 1370 560 1600 640 C 1740 688 1860 712 1960 716" fill="none" stroke="#c8f57a" stroke-opacity=".25" stroke-width="2"/>
</svg>`,
);

console.log('Tema generato in', root);
