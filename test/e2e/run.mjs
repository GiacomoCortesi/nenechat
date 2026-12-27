#!/usr/bin/env node
/**
 * Test end-to-end del flusso principale con browser veri (Chromium):
 * proiettore, due telefoni (iPhone e Android emulati) e admin.
 * Uso: npm run build && npm run test:e2e
 */
import { strict as assert } from 'node:assert';
import { loadPlaywright, sleep, waitFor } from './helpers.mjs';
import { KEYS, startServer } from './server.mjs';

const { chromium, devices } = loadPlaywright();
const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    results.push(`  ✓ ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push(`  ✗ ${name}\n    ${e.stack ?? e}`);
    throw e;
  }
};

let server = await startServer();
const browser = await chromium.launch();
const errors = [];
const watch = (page, name) => {
  page.on('pageerror', (e) => errors.push(`[${name}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource|WebSocket connection/.test(m.text())) errors.push(`[${name}] ${m.text()}`);
  });
};

const texts = async (page) => page.$$eval('.msn-history .msn-text', (els) => els.map((e) => e.textContent));
const countOnScreen = async (screen, text) => (await texts(screen)).filter((t) => t === text).length;

let screen, phone1, phone2, admin, joinUrl;
try {
  await step('il proiettore si avvia con la chiave nel frammento e mostra il QR', async () => {
    screen = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
    watch(screen, 'screen');
    await screen.goto(`${server.base}/screen#k=${KEYS.SCREEN_KEY}`);
    await screen.click('.boot-user');
    await screen.waitForSelector('.qr-svg[aria-label]');
    assert.equal(new URL(screen.url()).hash, '', 'la chiave deve sparire dalla barra degli indirizzi');
    joinUrl = (await screen.getAttribute('.qr-svg', 'aria-label')).replace('Codice QR: ', '');
    assert.equal(joinUrl, `${server.base}/`);
    const size = await screen.$eval('.msn-history', (el) => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(size >= 28, `testo messaggi ${size}px < 28px`);
  });

  await step('dal QR al primo messaggio in meno di 15 s (iPhone)', async () => {
    phone1 = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
    watch(phone1, 'iphone');
    const t0 = Date.now();
    await phone1.goto(joinUrl);
    await phone1.fill('#nick', 'Luca');
    await phone1.click('.login-submit');
    await phone1.fill('.compose-input', 'Ciao a tutti :)');
    await phone1.click('.send-btn');
    await screen.waitForSelector('.msn-history .msn-text:has-text("Ciao a tutti")', { timeout: 15_000 });
    const ms = Date.now() - t0;
    assert.ok(ms < 15_000, `${ms} ms`);
    results.push(`    (tempo tecnico QR → messaggio sul proiettore: ${ms} ms)`);
  });

  await step('secondo telefono (Android): nickname duplicato con suffisso, consegna < 1 s', async () => {
    phone2 = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
    watch(phone2, 'android');
    await phone2.goto(joinUrl);
    await phone2.fill('#nick', 'Luca');
    await phone2.click('.login-submit');
    await phone2.waitForSelector('.msn-status:has-text("Luca (2)")');
    for (let i = 0; i < 3; i++) {
      if (i) await sleep(1600); // limite: un messaggio ogni 1,5 s
      const text = `Messaggio veloce ${i}`;
      await phone2.fill('.compose-input', text);
      const t0 = Date.now();
      await phone2.click('.send-btn');
      await screen.waitForSelector(`.msn-history .msn-text:text-is("${text}")`, { timeout: 1000 });
      results.push(`    (consegna ${i + 1}: ${Date.now() - t0} ms)`);
    }
  });

  await step('la sessione sopravvive al ricaricamento della pagina', async () => {
    await phone1.reload();
    await phone1.waitForSelector('.msn-status:has-text("Sei entrato come Luca")');
    assert.equal(await phone1.locator('#nick').count(), 0);
  });

  await step('telefono offline: i messaggi restano in coda e arrivano una volta sola', async () => {
    await phone1.context().setOffline(true);
    // Forza la chiusura del socket come farebbe una vera perdita di rete.
    await phone1.evaluate(() => window.dispatchEvent(new Event('offline')));
    await phone1.waitForSelector('.guest-banner.offline', { timeout: 5000 });
    for (const t of ['offline uno', 'offline due', 'offline tre']) {
      await phone1.fill('.compose-input', t);
      await phone1.click('.send-btn');
    }
    await phone1.waitForSelector('.msn-status:has-text("3 in coda")');
    await sleep(1000);
    assert.equal(await countOnScreen(screen, 'offline uno'), 0);
    await phone1.context().setOffline(false);
    await waitFor(async () => (await countOnScreen(screen, 'offline tre')) === 1, { timeout: 20_000, what: 'messaggi in coda' });
    await sleep(2500);
    for (const t of ['offline uno', 'offline due', 'offline tre']) assert.equal(await countOnScreen(screen, t), 1, t);
    const all = await texts(screen);
    assert.ok(all.indexOf('offline uno') < all.indexOf('offline due') && all.indexOf('offline due') < all.indexOf('offline tre'), 'ordine');
  });

  await step('riavvio del server: tutti si ricollegano senza perdite né doppioni', async () => {
    const { port, dir } = server;
    await server.stop({ keepState: true });
    await screen.waitForSelector('.tray-off', { timeout: 60_000 });
    // Durante il blackout un ospite scrive: il messaggio resta in coda.
    await phone2.fill('.compose-input', 'scritto durante il blackout');
    await phone2.click('.send-btn');
    server = await startServer({ port, dir });
    await waitFor(async () => (await countOnScreen(screen, 'scritto durante il blackout')) === 1, { timeout: 30_000, what: 'recupero dopo riavvio' });
    await screen.waitForSelector('.tray img:not(.tray-off)[src*="network.svg"]', { timeout: 15_000 });
    await phone1.fill('.compose-input', 'dopo il riavvio');
    await phone1.click('.send-btn');
    await screen.waitForSelector('.msn-history .msn-text:text-is("dopo il riavvio")', { timeout: 5000 });
    const all = await texts(screen);
    assert.equal(new Set(all).size, all.length, `doppioni: ${all}`);
    assert.equal(await screen.locator('.xp-dialog, .error').count(), 0, 'nessun errore visibile al pubblico');
  });

  await step('trillo: la finestra trema sul proiettore, il secondo è limitato', async () => {
    await phone2.click('.tool-nudge');
    await screen.waitForSelector('.win-msn.shake', { timeout: 2000 });
    await sleep(900);
    assert.equal(await screen.locator('.win-msn.shake').count(), 0, 'il tremolio dura meno di un secondo');
    await phone2.click('.tool-nudge');
    await phone2.waitForSelector('.xp-dialog:has-text("trillo")', { timeout: 3000 });
    await phone2.click('.xp-dialog .xp-button');
  });

  await step('foto: compressa, senza metadati, orientamento corretto, mostrata nel visualizzatore', async () => {
    await phone1.setInputFiles('input[type=file]', new URL('../fixtures/portrait-exif-gps.jpg', import.meta.url).pathname);
    await phone1.click('.photo-confirm .xp-button.default');
    await screen.waitForSelector('.win-photo .viewer-body img', { timeout: 5000 });
    const dims = await screen.$eval('.win-photo .viewer-body img', (img) => new Promise((r) => (img.complete ? r([img.naturalWidth, img.naturalHeight]) : (img.onload = () => r([img.naturalWidth, img.naturalHeight])))));
    assert.ok(dims[1] > dims[0], `la foto verticale deve restare verticale: ${dims}`);
    assert.ok(Math.max(...dims) <= 1280, `ridimensionata: ${dims}`);
    // Controlla il file effettivamente salvato sul server.
    const src = await screen.getAttribute('.win-photo .viewer-body img', 'src');
    const body = Buffer.from(await (await fetch(server.base + src)).arrayBuffer());
    assert.ok(body.length <= 400 * 1024, `foto di ${body.length} byte`);
    assert.equal(body.indexOf(Buffer.from('Exif')), -1, 'nessun blocco EXIF');
    assert.equal(body.indexOf(Buffer.from('TestCam')), -1, 'nessun metadato della fotocamera');
    results.push(`    (foto salvata: ${dims[0]}×${dims[1]}, ${Math.round(body.length / 1024)} KB, nessun EXIF/GPS)`);
  });

  await step('foto: un tocco la apre a tutto schermo, un altro la chiude', async () => {
    for (const page of [phone1, screen]) {
      await page.locator('.msn-photo-btn').last().click();
      await page.waitForSelector('.photo-lightbox img', { timeout: 3000 });
      const box = await page.locator('.photo-lightbox').boundingBox();
      const view = page.viewportSize();
      assert.ok(box.width >= view.width - 1 && box.height >= view.height - 1, JSON.stringify(box));
      await page.screenshot({ path: `${process.env.SHOTS ?? server.dir}/lightbox-${view.width}.png` });
      await page.locator('.photo-lightbox').click();
      assert.equal(await page.locator('.photo-lightbox').count(), 0);
      await page.locator('.msn-photo-btn').last().click();
      await page.keyboard.press('Escape');
      await page.waitForSelector('.photo-lightbox', { state: 'detached' });
    }
  });

  await step('admin: senza chiave nessun accesso; nasconde un messaggio dal proiettore entro 1 s', async () => {
    admin = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
    watch(admin, 'admin');
    await admin.goto(`${server.base}/admin`);
    await admin.waitForSelector('#key');
    await admin.goto(`${server.base}/admin#k=${KEYS.ADMIN_KEY}`);
    await admin.waitForSelector('.admin-item');
    const t0 = Date.now();
    await admin.locator('.admin-item', { hasText: 'Ciao a tutti' }).locator('button', { hasText: 'Nascondi' }).click();
    await screen.waitForSelector('.msn-history .msn-text:has-text("Ciao a tutti")', { state: 'detached', timeout: 1000 });
    results.push(`    (scomparsa dal proiettore: ${Date.now() - t0} ms)`);
  });

  await step('nessun errore JavaScript in nessuna pagina', async () => {
    assert.deepEqual(errors, []);
  });
} catch {
  // il dettaglio è nei risultati
} finally {
  await browser.close();
  await server.stop();
}

console.log('\nTest end-to-end\n' + results.join('\n'));
if (results.some((r) => r.includes('✗')) || errors.length) {
  if (errors.length) console.log('Errori JS:\n' + errors.join('\n'));
  process.exit(1);
}
