import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
/** Playwright: quello del progetto se installato, altrimenti quello globale. */
export function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    return require(join(process.env.NODE_PATH ?? '/usr/local/lib/node_modules', 'playwright'));
  }
}

export function devVars(root = process.cwd()) {
  const vars = {};
  for (const line of readFileSync(join(root, '.dev.vars'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function waitFor(fn, { timeout = 5000, interval = 50, what = 'condizione' } = {}) {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - start > timeout) throw new Error(`Timeout in attesa di: ${what}`);
    await sleep(interval);
  }
}
