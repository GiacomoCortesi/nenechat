#!/usr/bin/env node
/**
 * Sviluppo: `npm run dev`
 *  - wrangler dev (Worker + Durable Object) su http://127.0.0.1:8787
 *  - vite dev con ricarica istantanea su http://localhost:5173 (inoltra /api e /ws a wrangler)
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { ensureVars, readVars, writeVars } from './dev-vars.mjs';

// Il PUBLIC_URL lasciato dal piano B non deve finire nel QR di sviluppo.
const current = readVars();
if (current.PUBLIC_URL) {
  delete current.PUBLIC_URL;
  writeVars(current);
}
const v = ensureVars();

const env = { ...process.env, WRANGLER_SEND_METRICS: 'false' };
const shell = process.platform === 'win32';
const children = [];
const start = (cmd, args) => {
  const p = spawn(cmd, args, { stdio: 'inherit', env, shell });
  children.push(p);
  p.on('exit', (code) => {
    for (const c of children) if (c !== p) c.kill();
    process.exit(code ?? 0);
  });
  return p;
};

if (!existsSync('dist/client/index.html')) {
  await new Promise((r, j) => spawn('npx', ['vite', 'build'], { stdio: 'inherit', shell }).on('exit', (c) => (c ? j(new Error('build')) : r())));
}

start('npx', ['wrangler', 'dev', '--port', '8787', '--ip', '127.0.0.1']);
start('npx', ['vite', 'dev', '--port', '5173']);

const base = 'http://localhost:5173';
setTimeout(() => {
  console.log('\nNene Chat - sviluppo locale');
  console.log(`  Ospite:     ${base}/${v.ROOM_CODE ? `?c=${v.ROOM_CODE}` : ''}`);
  console.log(`  Proiettore: ${base}/screen#k=${v.SCREEN_KEY}`);
  console.log(`  Admin:      ${base}/admin#k=${v.ADMIN_KEY}\n`);
}, 3000);

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => children.forEach((c) => c.kill(sig)));
