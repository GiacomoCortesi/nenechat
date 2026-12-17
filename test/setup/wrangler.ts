/**
 * Avvia `wrangler dev` (runtime workerd, lo stesso di Cloudflare) con un
 * database vuoto e chiavi di test, su una porta dedicata.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestProject } from 'vitest/node';

export const TEST_KEYS = {
  ROOM_CODE: 'TESTROOM42',
  ADMIN_KEY: 'test-admin-key-123',
  SCREEN_KEY: 'test-screen-key-456',
  RETENTION_MS: '20000',
};

declare module 'vitest' {
  export interface ProvidedContext {
    baseUrl: string;
    keys: typeof TEST_KEYS;
  }
}

let child: ChildProcess | null = null;

export default async function setup(project: TestProject) {
  const port = 18000 + Math.floor(Math.random() * 2000);
  const dir = mkdtempSync(join(tmpdir(), 'nenechat-test-'));
  const envFile = join(dir, 'test.env');
  writeFileSync(envFile, Object.entries(TEST_KEYS).map(([k, v]) => `${k}=${v}`).join('\n'));
  const vars = Object.entries(TEST_KEYS).flatMap(([k, v]) => ['--var', `${k}:${v}`]);
  child = spawn(
    'npx',
    [
      'wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1',
      '--persist-to', join(dir, 'state'), '--env-file', envFile,
      '--show-interactive-dev-session=false', '--log-level', 'warn',
      ...vars,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, detached: true },
  );
  let log = '';
  child.stdout?.on('data', (d) => (log += d));
  child.stderr?.on('data', (d) => (log += d));

  const base = `http://127.0.0.1:${port}`;
  const start = Date.now();
  for (;;) {
    try {
      const r = await fetch(`${base}/api/check-code`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: TEST_KEYS.ROOM_CODE }),
      });
      if (r.status === 200) break;
      if (r.status === 403) throw new Error('Il server non usa le chiavi di test:\n' + log);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Il server')) throw e;
    }
    if (Date.now() - start > 90_000) throw new Error('wrangler dev non è partito:\n' + log);
    await new Promise((r) => setTimeout(r, 300));
  }
  project.provide('baseUrl', base);
  project.provide('keys', TEST_KEYS);

  return async () => {
    // Termina wrangler e il processo workerd figlio (stesso gruppo).
    if (child?.pid) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
    }
    await new Promise((r) => setTimeout(r, 500));
    rmSync(dir, { recursive: true, force: true });
  };
}
