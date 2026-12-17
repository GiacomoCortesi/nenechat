#!/usr/bin/env node
/**
 * Festa senza codice stanza (secret ROOM_CODE non impostato):
 * il QR porta all'indirizzo nudo e gli ospiti entrano senza codice.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadPlaywright } from './helpers.mjs';
import { startServer } from './server.mjs';

const KEYS = { ADMIN_KEY: 'nocode-admin-key', SCREEN_KEY: 'nocode-screen-key' };
const server = await startServer({ keys: KEYS });
const { chromium, devices } = await loadPlaywright();
const browser = await chromium.launch();
const errors = [];
const watch = (page, name) => {
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name}: ${m.text()}`));
};
let failed = false;
const step = async (name, fn) => {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failed = true;
    console.log(`  ✗ ${name}\n    ${e.stack ?? e}`);
  }
};

console.log('Test end-to-end: festa senza codice stanza');
try {
  const screen = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  watch(screen, 'proiettore');
  let joinUrl;

  await step('il QR punta all’indirizzo senza codice e non mostra nessun codice', async () => {
    await screen.goto(`${server.base}/screen#k=${KEYS.SCREEN_KEY}`);
    await screen.click('.boot-user');
    await screen.waitForSelector('.qr-svg[aria-label]');
    joinUrl = (await screen.getAttribute('.qr-svg', 'aria-label')).replace('Codice QR: ', '');
    assert.equal(joinUrl, `${server.base}/`);
    assert.equal(await screen.locator('.qr-code').count(), 0, 'nessuna riga «codice» sul proiettore');
  });

  await step('l’ospite entra con il solo nickname, scrive e manda una foto', async () => {
    const phone = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
    watch(phone, 'ospite');
    await phone.goto(joinUrl);
    assert.equal(await phone.locator('#code').count(), 0, 'nessun campo codice');
    await phone.fill('#nick', 'Marta');
    await phone.click('.login-submit');
    await phone.fill('.compose-input', 'Si entra senza codice!');
    await phone.click('.send-btn');
    await screen.waitForSelector('.msn-text:has-text("Si entra senza codice!")', { timeout: 3000 });
    await phone.setInputFiles('input[type=file]', new URL('../fixtures/orange.png', import.meta.url).pathname);
    await phone.click('.photo-confirm .xp-button.default');
    await screen.waitForSelector('.win-photo .viewer-body img', { timeout: 5000 });
    // Dopo un ricaricamento resta dentro.
    await phone.reload();
    await phone.waitForSelector('.compose-input');
  });

  await step('l’invito non parla di codici', async () => {
    const admin = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
    watch(admin, 'admin');
    await admin.goto(`${server.base}/admin#k=${KEYS.ADMIN_KEY}`);
    await admin.click('.xp-tab:has-text("Impostazioni")');
    await admin.waitForSelector('.print-invite', { state: 'attached' });
    const text = await admin.locator('.print-invite').textContent();
    assert.ok(!/inserisci il codice/i.test(text), text);
    assert.ok(text.includes('dal browser del telefono'), text);
  });

  await step('nessun errore JavaScript', async () => {
    assert.deepEqual(errors, []);
  });
} finally {
  await browser.close();
  await server.stop();
}
process.exit(failed ? 1 : 0);
