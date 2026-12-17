#!/usr/bin/env node
/**
 * Genera le chiavi della festa e le salva come secret di Cloudflare.
 *
 *   npm run chiavi -- https://nenechat.TUONOME.workers.dev            (senza codice stanza)
 *   npm run chiavi -- https://nenechat.TUONOME.workers.dev --codice   (con codice stanza)
 *
 * - SCREEN_KEY: chiave del proiettore;
 * - ADMIN_KEY: chiave del pannello organizzatore;
 * - ROOM_CODE (solo con --codice): codice stanza di 10 caratteri che finisce nel QR.
 *   Senza codice chiunque conosca l'indirizzo può entrare.
 *
 * I valori non vengono mai scritti nel codice: passano a `wrangler secret put`
 * dallo standard input e i link pronti finiscono in `chiavi-festa.txt`
 * (escluso da git). Rilanciare lo script = nuove chiavi: i vecchi link e il
 * vecchio QR smettono di funzionare.
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { key, roomCode } from './dev-vars.mjs';

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(base)) {
  console.error(`Indica l'indirizzo della chat pubblicata, per esempio:

  npm run chiavi -- https://nenechat.tuonome.workers.dev

Lo trovi nell'output di "npm run deploy".`);
  process.exit(1);
}

const withCode = process.argv.includes('--codice');
const values = { SCREEN_KEY: key(), ADMIN_KEY: key(), ...(withCode ? { ROOM_CODE: roomCode(10) } : {}) };

function put(name, value) {
  return new Promise((resolve, reject) => {
    const p = spawn('npx', ['wrangler', 'secret', 'put', name], {
      stdio: ['pipe', 'inherit', 'inherit'],
      shell: process.platform === 'win32',
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    });
    p.stdin.end(value);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`wrangler secret put ${name} -> ${code}`))));
  });
}

for (const [name, value] of Object.entries(values)) {
  console.log(`\nSalvo ${name} su Cloudflare…`);
  await put(name, value);
}

const text = `NENE CHAT - chiavi della festa (generate il ${new Date().toLocaleString('it-IT')})
NON condividere questo file. Chi ha questi link controlla la chat.

PROIETTORE (apri sul PC collegato al proiettore):
${base}/screen#k=${values.SCREEN_KEY}

ORGANIZZATORE (apri sul tuo telefono, poi aggiungi ai preferiti la pagina ${base}/admin):
${base}/admin#k=${values.ADMIN_KEY}

OSPITI (è il link del QR, lo mostra il proiettore):
${withCode ? `${base}/?c=${values.ROOM_CODE}\nCodice da inserire a mano: ${values.ROOM_CODE.slice(0, 5)} ${values.ROOM_CODE.slice(5)}` : `${base}/`}
`;
writeFileSync('chiavi-festa.txt', text);
console.log(`\n${text}\nSalvato anche in chiavi-festa.txt\n`);
