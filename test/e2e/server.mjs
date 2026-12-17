/** Avvia/arresta `wrangler dev` per i test end-to-end e di carico. */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const KEYS = {
  ROOM_CODE: 'E2EROOM77',
  ADMIN_KEY: 'e2e-admin-key',
  SCREEN_KEY: 'e2e-screen-key',
};

export async function startServer({ port, dir, keys = KEYS } = {}) {
  port ??= 19000 + Math.floor(Math.random() * 900);
  dir ??= mkdtempSync(join(tmpdir(), 'nenechat-e2e-'));
  const envFile = join(dir, 'e2e.env');
  writeFileSync(envFile, Object.entries(keys).map(([k, v]) => `${k}=${v}`).join('\n'));
  const child = spawn(
    'npx',
    [
      'wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1',
      '--persist-to', join(dir, 'state'), '--env-file', envFile,
      '--show-interactive-dev-session=false', '--log-level', 'warn',
      ...Object.entries(keys).flatMap(([k, v]) => ['--var', `${k}:${v}`]),
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
  );
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  const start = Date.now();
  for (;;) {
    try {
      const r = await fetch(`${base}/api/check-code`, { method: 'POST', body: JSON.stringify({ code: keys.ROOM_CODE ?? '' }) });
      if (r.status === 200) break;
    } catch {
      /* non ancora pronto */
    }
    if (Date.now() - start > 90_000) throw new Error('wrangler dev non parte:\n' + log);
    await new Promise((r) => setTimeout(r, 300));
  }
  return {
    base,
    port,
    dir,
    pid: child.pid,
    log: () => log,
    async stop({ keepState = false } = {}) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
      await new Promise((r) => setTimeout(r, 800));
      if (!keepState) rmSync(dir, { recursive: true, force: true });
    },
  };
}
