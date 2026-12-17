#!/usr/bin/env node
/**
 * Test di carico: simula una festa.
 *
 *   npm run load-test                       100 ospiti per 10 minuti
 *   npm run load-test -- --guests 150 --minutes 3 --rate 2
 *
 * Cosa fa:
 *  - avvia un server locale pulito (wrangler dev, stesso runtime di Cloudflare);
 *  - apre il proiettore e una pagina ospite in un browser vero e ne misura
 *    memoria JS e nodi DOM nel tempo (dopo una garbage collection);
 *  - collega N ospiti via WebSocket che arrivano scaglionati, scrivono
 *    (in media `rate` messaggi al minuto ciascuno), mandano trilli e foto,
 *    bloccano il telefono e si ricollegano;
 *  - controlla che ogni messaggio arrivi al proiettore una volta sola e
 *    misura la latenza;
 *  - legge dal Durable Object righe lette/scritte e richieste e stima
 *    i consumi di una festa rispetto ai limiti del piano gratuito.
 */
import { readFileSync } from 'node:fs';
import { loadPlaywright, sleep } from '../e2e/helpers.mjs';
import { KEYS, startServer } from '../e2e/server.mjs';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : def;
};
const GUESTS = arg('guests', 100);
const MINUTES = arg('minutes', 10);
const RATE = arg('rate', 1); // messaggi al minuto per ospite (una festa vivace: ~0.3)
const PARTY_HOURS = arg('party-hours', 5);
const PARTY_GUESTS = arg('party-guests', 80);
const DURATION = MINUTES * 60_000;
const SAMPLE_MS = Math.min(30_000, DURATION / 10);

const photo = readFileSync(new URL('../fixtures/orange.png', import.meta.url));
const words = 'ciao auguri festa grande evviva musica balliamo brindisi torta regalo che bello :) ;) :D (^) (G) <:o) (L)'.split(' ');
const say = () => Array.from({ length: 2 + Math.floor(Math.random() * 8) }, () => words[Math.floor(Math.random() * words.length)]).join(' ');
const cid = () => Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
const expo = (mean) => -Math.log(1 - Math.random()) * mean;
const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

console.log(`Test di carico: ${GUESTS} ospiti, ${MINUTES} min, ${RATE} msg/min ciascuno\n`);
const server = await startServer();
const wsBase = server.base.replace('http', 'ws');

async function cookie(role, key) {
  const r = await fetch(`${server.base}/api/auth`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: server.base },
    body: JSON.stringify({ role, key }),
  });
  return r.headers.get('set-cookie').split(';')[0];
}
const adminCookie = await cookie('admin', KEYS.ADMIN_KEY);
const screenCookie = await cookie('screen', KEYS.SCREEN_KEY);

// ------------------------------------------------------------ osservatore
const sentAt = new Map(); // testo univoco -> ora di invio
const latencies = [];
const seenIds = new Set();
let duplicates = 0;
let screenMessages = 0;
// Si comporta come il proiettore: se la connessione cade si ricollega
// indicando l'ultimo messaggio visto e recupera quelli persi.
let observer;
let observerLastId = 0;
let observerEpoch;
const observerCloses = [];
let observerStopped = false;
function onObserved(msg) {
  observerLastId = Math.max(observerLastId, msg.id);
  if (seenIds.has(msg.id)) duplicates++;
  seenIds.add(msg.id);
  screenMessages++;
  const t = sentAt.get(msg.text);
  if (t) {
    latencies.push(Date.now() - t);
    sentAt.delete(msg.text);
  }
};
async function connectObserver() {
  observer = new WebSocket(`${wsBase}/ws?role=screen`, { headers: { cookie: screenCookie, origin: server.base } });
  await new Promise((r, j) => ((observer.onopen = r), (observer.onerror = j)));
  observer.send(JSON.stringify({ type: 'join', lastId: observerLastId, clearEpoch: observerEpoch }));
  observer.onmessage = (e) => {
    if (e.data === 'pong') return;
    const m = JSON.parse(e.data);
    if (m.type === 'welcome') {
      observerEpoch = m.clearEpoch;
      for (const x of m.messages) if (x.id > observerLastId) onObserved(x);
    } else if (m.type === 'message') onObserved(m.message); // i trilli arrivano anche come messaggio di sistema
  };
  observer.onclose = (e) => {
    if (observerStopped) return;
    observerCloses.push(`${e.code}${e.reason ? ' ' + e.reason : ''} dopo ${((Date.now() - t0) / 60000).toFixed(1)} min`);
    setTimeout(() => connectObserver().catch(() => observer.onclose({ code: 0, reason: 'riconnessione fallita' })), 500);
  };
}
const t0 = Date.now();
await connectObserver();
setInterval(() => observer.readyState === 1 && observer.send('ping'), 15_000).unref();

// ------------------------------------------------------------ browser
const { chromium, devices } = await loadPlaywright();
const browser = await chromium.launch();
const pageErrors = [];
const screenPage = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
screenPage.on('pageerror', (e) => pageErrors.push(`proiettore: ${e.message}`));
await screenPage.goto(`${server.base}/screen#k=${KEYS.SCREEN_KEY}`);
await screenPage.click('.boot-user');
await screenPage.waitForSelector('.qr-svg');
const guestPage = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage();
guestPage.on('pageerror', (e) => pageErrors.push(`ospite: ${e.message}`));
await guestPage.goto(`${server.base}/?c=${KEYS.ROOM_CODE}`);
await guestPage.fill('#nick', 'Osservatore');
await guestPage.click('.login-submit');
await guestPage.waitForSelector('.compose-input');

async function sample(page, list) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('Performance.enable');
  const { metrics } = await cdp.send('Performance.getMetrics');
  const get = (n) => metrics.find((m) => m.name === n)?.value ?? 0;
  const rows = await page.evaluate(() => document.querySelectorAll('.msn-entry, .msn-history > *').length);
  list.push({ t: Date.now(), heapMB: get('JSHeapUsedSize') / 1048576, nodes: get('Nodes'), listeners: get('JSEventListeners'), rows });
  await cdp.detach();
}
const screenSamples = [];
const guestSamples = [];

// ------------------------------------------------------------ ospiti
const stats = { joined: 0, sent: 0, nudges: 0, photos: 0, reconnects: 0, errors: {}, photoFail: 0 };
const end = Date.now() + DURATION;

async function guest(i) {
  await sleep(Math.random() * Math.min(60_000, DURATION / 3)); // arrivi scaglionati
  let token = null;
  let lastId = 0;
  let epoch;
  let nextMsg = Date.now() + expo(60_000 / RATE);
  let nextNudge = Date.now() + 30_000 + Math.random() * DURATION;
  let nextPhoto = Math.random() < 0.3 ? Date.now() + Math.random() * DURATION : Infinity;
  let lastSend = 0;
  let seq = 0;
  while (Date.now() < end) {
    const ws = new WebSocket(`${wsBase}/ws?role=guest&c=${KEYS.ROOM_CODE}`);
    const ok = await new Promise((r) => ((ws.onopen = () => r(true)), (ws.onerror = () => r(false))));
    if (!ok) {
      await sleep(1000);
      continue;
    }
    let joined = false;
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      const m = JSON.parse(e.data);
      if (m.type === 'welcome') {
        token = m.me.token;
        epoch = m.clearEpoch;
        joined = true;
        for (const x of m.messages) lastId = Math.max(lastId, x.id);
      } else if (m.type === 'message') lastId = Math.max(lastId, m.message.id);
      else if (m.type === 'error') stats.errors[m.code] = (stats.errors[m.code] ?? 0) + 1;
    };
    ws.send(JSON.stringify({ type: 'join', nickname: `Ospite ${i}`, token: token ?? undefined, lastId, clearEpoch: epoch }));
    if (!token) stats.joined++;
    // Il telefono resta acceso per un po', poi lo schermo si blocca (chiude il socket).
    const sessionEnd = Math.min(end, Date.now() + (Math.random() < 0.3 ? expo(180_000) : Infinity));
    const ping = setInterval(() => ws.readyState === 1 && ws.send('ping'), 15_000);
    while (Date.now() < sessionEnd && ws.readyState === 1) {
      const now = Date.now();
      if (joined && now >= nextMsg && now - lastSend > 1600) {
        const text = `${say()} [${i}.${seq++}]`;
        sentAt.set(text, now);
        ws.send(JSON.stringify({ type: 'message', clientId: cid(), text, style: { font: 'Tahoma', color: 'nero' } }));
        stats.sent++;
        lastSend = now;
        nextMsg = now + Math.max(1600, expo(60_000 / RATE));
      } else if (joined && now >= nextNudge) {
        ws.send(JSON.stringify({ type: 'nudge', clientId: cid() }));
        stats.nudges++;
        nextNudge = now + 120_000 + Math.random() * 300_000;
      } else if (joined && token && now >= nextPhoto) {
        nextPhoto = Infinity;
        const r = await fetch(`${server.base}/api/photo`, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'x-room-code': KEYS.ROOM_CODE, 'x-client-id': cid(), 'content-type': 'image/png', origin: server.base },
          body: photo,
        });
        if (r.ok) stats.photos++;
        else stats.photoFail++;
      }
      await sleep(250);
    }
    clearInterval(ping);
    ws.close();
    if (Date.now() < end) {
      stats.reconnects++;
      await sleep(2000 + Math.random() * 20_000); // telefono in tasca
    }
  }
}

// I contatori del DO si azzerano quando va in ibernazione: si leggono spesso e si sommano.
const usageAcc = { rowsRead: 0, rowsWritten: 0, wsIn: 0, httpIn: 0 };
let usageLast = null;
async function pollUsage() {
  const u = (await (await fetch(`${server.base}/api/stats`, { headers: { cookie: adminCookie } })).json()).usage;
  if (usageLast && usageLast.since !== u.since) for (const k of Object.keys(usageAcc)) usageAcc[k] += usageLast[k];
  usageLast = u;
}

const sampler = (async () => {
  while (Date.now() < end) {
    await pollUsage();
    await sample(screenPage, screenSamples);
    await sample(guestPage, guestSamples);
    const s = screenSamples.at(-1);
    const min = ((Date.now() - t0) / 60000).toFixed(1);
    console.log(`  ${min.padStart(5)} min · inviati ${stats.sent} · sul proiettore ${screenMessages} · heap proiettore ${s.heapMB.toFixed(1)} MB, ${s.nodes} nodi`);
    await sleep(SAMPLE_MS);
  }
})();

await Promise.all([...Array.from({ length: GUESTS }, (_, i) => guest(i + 1)), sampler]);
await sleep(3000);
await pollUsage();
await sample(screenPage, screenSamples);
await sample(guestPage, guestSamples);

const apiStats = await (await fetch(`${server.base}/api/stats`, { headers: { cookie: adminCookie } })).json();
const screenRows = await screenPage.evaluate(() => document.querySelectorAll('.msn-history .msn-text').length);
observerStopped = true;
observer.close();
await browser.close();
await server.stop();

// ------------------------------------------------------------ risultati
const lost = sentAt.size;
const firstHalf = screenSamples.slice(1, Math.ceil(screenSamples.length / 2));
const secondHalf = screenSamples.slice(Math.ceil(screenSamples.length / 2));
const avg = (a, k) => a.reduce((s, x) => s + x[k], 0) / Math.max(1, a.length);
const heapGrowth = avg(secondHalf, 'heapMB') - avg(firstHalf, 'heapMB');
const maxNodes = Math.max(...screenSamples.map((s) => s.nodes));
const guestHeapGrowth = avg(guestSamples.slice(Math.ceil(guestSamples.length / 2)), 'heapMB') - avg(guestSamples.slice(1, Math.ceil(guestSamples.length / 2)), 'heapMB');

const u = Object.fromEntries(Object.keys(usageAcc).map((k) => [k, usageAcc[k] + usageLast[k]]));
const minutesMeasured = (Date.now() - t0) / 60000;
const perMsg = (x) => x / Math.max(1, apiStats.messages);
// Proiezione su una festa reale: PARTY_GUESTS ospiti per PARTY_HOURS ore, attività
// prudente di 0,5 messaggi al minuto a testa (in una festa vera è molto meno).
const partyMsgs = PARTY_GUESTS * 0.5 * 60 * PARTY_HOURS;
const partyPhotos = PARTY_GUESTS * 1.5;
const partyRowsWritten = partyMsgs * perMsg(u.rowsWritten);
const partyRowsRead = partyMsgs * perMsg(u.rowsRead);
// Richieste al DO: HTTP (accessi WS, foto, API) + messaggi WS in entrata / 20.
// Ogni foto viene scaricata una volta da ciascun telefono collegato e dal proiettore.
const partyDoReq = PARTY_GUESTS * 20 + partyPhotos * (PARTY_GUESTS + 2) + (partyMsgs * 1.1) / 20 + PARTY_GUESTS * 12 * PARTY_HOURS;
const partyGbS = 0.128 * 3600 * PARTY_HOURS; // caso peggiore: oggetto sempre sveglio

const ok = (cond) => (cond ? '✓' : '✗');
const lines = [
  '',
  'RISULTATI',
  `  Ospiti collegati: ${stats.joined} · ricollegamenti (schermo bloccato): ${stats.reconnects}`,
  `  Messaggi inviati: ${stats.sent} · trilli: ${stats.nudges} · foto: ${stats.photos} (rifiutate: ${stats.photoFail})`,
  `  ${ok(lost === 0)} Messaggi mai arrivati al proiettore: ${lost}`,
  `  ${ok(duplicates === 0)} Doppioni sul proiettore: ${duplicates}`,
  `  ${ok(pct(latencies, 99) < 1000)} Latenza invio → proiettore: mediana ${pct(latencies, 50)} ms, p95 ${pct(latencies, 95)} ms, p99 ${pct(latencies, 99)} ms, max ${Math.max(0, ...latencies)} ms`,
  `  Errori ricevuti dagli ospiti: ${JSON.stringify(stats.errors)} (i trilli oltre il limite sono attesi)`,
  `  Riconnessioni dell'osservatore: ${observerCloses.length ? observerCloses.join('; ') : 'nessuna'}`,
  `  ${ok(screenRows <= 100)} Messaggi nel DOM del proiettore alla fine: ${screenRows} (limite 100)`,
  `  ${ok(heapGrowth < 5)} Memoria JS proiettore: ${screenSamples.map((s) => s.heapMB.toFixed(1)).join(' → ')} MB (crescita fra le due metà: ${heapGrowth.toFixed(2)} MB)`,
  `  ${ok(maxNodes < 6000)} Nodi DOM proiettore: max ${maxNodes} · listener: ${screenSamples.at(-1).listeners}`,
  `  ${ok(guestHeapGrowth < 5)} Memoria JS pagina ospite: ${guestSamples.map((s) => s.heapMB.toFixed(1)).join(' → ')} MB`,
  `  ${ok(pageErrors.length === 0)} Errori JavaScript nelle pagine: ${pageErrors.length ? pageErrors.join('; ') : 'nessuno'}`,
  '',
  `CONSUMI MISURATI (${minutesMeasured.toFixed(1)} min)`,
  `  Righe scritte: ${u.rowsWritten} (${perMsg(u.rowsWritten).toFixed(1)} per messaggio) · righe lette: ${u.rowsRead} (${perMsg(u.rowsRead).toFixed(1)} per messaggio)`,
  `  Richieste HTTP al DO: ${u.httpIn} · messaggi WebSocket in entrata: ${u.wsIn}`,
  `  Database: ${(apiStats.dbBytes / 1048576).toFixed(1)} MB (foto ${(apiStats.photoBytes / 1048576).toFixed(1)} MB)`,
  '',
  `STIMA PER UNA FESTA: ${PARTY_GUESTS} ospiti, ${PARTY_HOURS} ore, ${partyMsgs} messaggi, ${partyPhotos} foto`,
  `  Righe scritte  ~${Math.round(partyRowsWritten).toLocaleString('it-IT')} / 100.000 al giorno (${Math.round((partyRowsWritten / 100_000) * 100)}%)`,
  `  Righe lette    ~${Math.round(partyRowsRead).toLocaleString('it-IT')} / 5.000.000 al giorno (${Math.round((partyRowsRead / 5_000_000) * 100)}%)`,
  `  Richieste DO   ~${Math.round(partyDoReq).toLocaleString('it-IT')} / 100.000 al giorno (${Math.round((partyDoReq / 100_000) * 100)}%)`,
  `  Durata DO      ≤${Math.round(partyGbS).toLocaleString('it-IT')} GB-s / 13.000 al giorno (${Math.round((partyGbS / 13_000) * 100)}%, caso peggiore)`,
  `  Spazio         ~${((partyPhotos * 120 * 1024 + partyMsgs * 300) / 1048576).toFixed(0)} MB / 5 GB`,
];
console.log(lines.join('\n'));
const failed = lost > 0 || duplicates > 0 || pageErrors.length > 0 || screenRows > 100 || heapGrowth >= 5;
process.exit(failed ? 1 : 0);
