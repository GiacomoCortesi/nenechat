#!/usr/bin/env node
/**
 * PIANO B: tutto sul PC del proiettore, ospiti sullo stesso Wi-Fi.
 * Uso: npm run locale   (oppure: npm run locale -- --port 8080)
 *
 * Avvia il Worker e il Durable Object in locale (workerd, lo stesso runtime
 * di Cloudflare) su tutte le interfacce di rete e stampa gli indirizzi.
 */
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { ensureVars } from './dev-vars.mjs';

const portArg = process.argv.indexOf('--port');
const port = portArg > 0 ? Number(process.argv[portArg + 1]) : 8787;

function lanAddress() {
  const candidates = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      // Preferisce le reti domestiche tipiche e scarta quelle virtuali.
      const virtual = /vbox|vmware|docker|veth|br-|virbr|tailscale|zerotier|hyper-v|vethernet/i.test(name);
      const score = (a.address.startsWith('192.168.') ? 3 : a.address.startsWith('10.') ? 2 : 1) - (virtual ? 5 : 0);
      candidates.push({ address: a.address, score });
    }
  }
  candidates.sort((x, y) => y.score - x.score);
  return candidates[0]?.address ?? '127.0.0.1';
}

const ip = process.env.NENECHAT_IP || lanAddress();
const base = `http://${ip}:${port}`;
const vars = ensureVars({ PUBLIC_URL: base });

const run = (cmd, args, env = process.env) =>
  new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} ${args.join(' ')} -> ${code}`))));
  });

console.log('\nCompilazione in corso…');
await run('npx', ['vite', 'build']);

console.log(`
=====================================================
 NENE CHAT - PIANO B (rete locale)
-----------------------------------------------------
 Proiettore (apri su QUESTO PC):
   http://localhost:${port}/screen#k=${vars.SCREEN_KEY}
 Admin (dal tuo telefono, stesso Wi-Fi):
   ${base}/admin#k=${vars.ADMIN_KEY}
 Ospiti: il QR sul proiettore punta a
   ${base}/${vars.ROOM_CODE ? `?c=${vars.ROOM_CODE}` : ''}
-----------------------------------------------------
 Se i telefoni non si collegano: consenti Node.js nel
 firewall (reti private) e verifica che siano sullo
 stesso Wi-Fi. Per un altro IP: NENECHAT_IP=1.2.3.4
=====================================================
`);

// wrangler dev esegue Worker + Durable Object nello stesso runtime di Cloudflare
// (workerd). I dati restano in .wrangler/state: sopravvivono a un riavvio del PC.
await run('npx', ['wrangler', 'dev', '--ip', '0.0.0.0', '--port', String(port)], {
  ...process.env,
  WRANGLER_SEND_METRICS: 'false',
});
