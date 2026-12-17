#!/usr/bin/env node
/**
 * Crea .dev.vars (chiavi per lo sviluppo locale e il piano B) se non esiste.
 * Le chiavi di produzione si impostano con `wrangler secret put`: vedi README.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = join(process.cwd(), '.dev.vars');
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function roomCode(len = 8) {
  const b = randomBytes(len);
  return [...b].map((x) => alphabet[x % alphabet.length]).join('');
}

export function key() {
  return randomBytes(18).toString('base64url');
}

export function readVars() {
  if (!existsSync(file)) return {};
  const vars = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

export function writeVars(vars) {
  const body = Object.entries(vars)
    .map(([k, v]) => `${k}="${v}"`)
    .join('\n');
  writeFileSync(file, `# Generato automaticamente. NON caricare su git.\n${body}\n`);
}

export function ensureVars(extra = {}) {
  const vars = readVars();
  let changed = false;
  // ROOM_CODE è facoltativo: si genera solo con NENECHAT_CODICE=1.
  for (const [k, gen] of [
    ...(process.env.NENECHAT_CODICE === '1' ? [['ROOM_CODE', roomCode]] : []),
    ['ADMIN_KEY', key],
    ['SCREEN_KEY', key],
  ]) {
    if (!vars[k]) {
      vars[k] = gen();
      changed = true;
    }
  }
  for (const [k, v] of Object.entries(extra)) {
    if (vars[k] !== v) {
      vars[k] = v;
      changed = true;
    }
  }
  if (changed) writeVars(vars);
  return vars;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const v = ensureVars();
  console.log('Chiavi locali in .dev.vars:');
  console.log(v.ROOM_CODE ? `  ROOM_CODE=${v.ROOM_CODE}` : '  (nessun codice stanza)');
}
