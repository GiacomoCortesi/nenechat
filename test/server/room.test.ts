import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '../../src/shared/config';
import { base, cid, cookieFor, keys, resetRoom, sleep, TestClient, uploadPhoto, wsBase } from './client';

const jpeg = new Uint8Array(readFileSync(new URL('../fixtures/portrait-exif-gps.jpg', import.meta.url)));
const png = new Uint8Array(readFileSync(new URL('../fixtures/orange.png', import.meta.url)));
const fake = new Uint8Array(readFileSync(new URL('../fixtures/not-an-image.jpg', import.meta.url)));

async function wsStatus(url: string, headers: Record<string, string> = {}): Promise<'open' | 'rejected'> {
  return new Promise((resolve) => {
    const ws = new WebSocket(url, { headers } as unknown as string[]);
    ws.onopen = () => {
      ws.close();
      resolve('open');
    };
    ws.onerror = () => resolve('rejected');
  });
}

beforeEach(async () => {
  await resetRoom();
});

describe('accesso e autorizzazioni', () => {
  it('gli ospiti entrano con il solo indirizzo, senza codice', async () => {
    expect(await wsStatus(`${wsBase()}/ws?role=guest`)).toBe('open');
    expect(await wsStatus(`${wsBase()}/ws?role=guest&c=VECCHIOLINK`)).toBe('open');
  });

  it('rifiuta proiettore e admin senza cookie, con cookie falso o da un altro sito', async () => {
    expect(await wsStatus(`${wsBase()}/ws?role=screen`)).toBe('rejected');
    expect(await wsStatus(`${wsBase()}/ws?role=admin`, { cookie: 'nc_admin=falso' })).toBe('rejected');
    const screenCookie = await cookieFor('screen');
    // Il cookie del proiettore non apre l'admin.
    expect(await wsStatus(`${wsBase()}/ws?role=admin`, { cookie: screenCookie.replace('nc_screen', 'nc_admin') })).toBe('rejected');
    const adminCookie = await cookieFor('admin');
    expect(await wsStatus(`${wsBase()}/ws?role=admin`, { cookie: adminCookie, origin: 'https://evil.example' })).toBe('rejected');
    expect(await wsStatus(`${wsBase()}/ws?role=admin`, { cookie: adminCookie })).toBe('open');
  });

  it('login con chiave errata fallisce, quella giusta imposta un cookie HttpOnly', async () => {
    const bad = await fetch(`${base()}/api/auth`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'admin', key: 'no' }),
    });
    expect(bad.status).toBe(401);
    const good = await fetch(`${base()}/api/auth`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'admin', key: keys().ADMIN_KEY }),
    });
    const setCookie = good.headers.get('set-cookie')!;
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).not.toContain(keys().ADMIN_KEY);
    expect((await fetch(`${base()}/api/screen-info`)).status).toBe(401);
    expect((await fetch(`${base()}/api/stats`)).status).toBe(401);
  });

  it('chi esce viene eliminato e il suo nickname torna libero', async () => {
    const a = await TestClient.guest('Gianni');
    a.send({ type: 'logout' });
    a.send({ type: 'message', clientId: cid(), text: 'dopo l’uscita' });
    expect((await a.next('error')).code).toBe('not_joined');
    const b = await TestClient.guest('Gianni');
    expect(b.welcome.me!.nickname).toBe('Gianni');
    // Uscita senza rete: il vecchio token arriva con il nuovo accesso.
    const c = await TestClient.open(`${wsBase()}/ws?role=guest`);
    c.send({ type: 'join', nickname: 'Gianni', previousToken: b.welcome.me!.token, lastId: 0, clearEpoch: 0 });
    expect((await c.next('welcome')).me!.nickname).toBe('Gianni');
    [a, b, c].forEach((x) => x.close());
  });

  it('ogni azione admin inviata da un ospite o dal proiettore è rifiutata', async () => {
    const g = await TestClient.guest('Furbo');
    const s = await TestClient.screen();
    for (const c of [g, s]) {
      for (const m of [
        { type: 'hide_message', id: 1 },
        { type: 'ban_user', userId: 'x' },
        { type: 'set_setting', key: 'paused', value: true },
        { type: 'clear_chat' },
        { type: 'end_party' },
      ]) {
        c.send(m);
        expect((await c.next('error')).code).toBe('unauthorized');
      }
    }
    const a = await TestClient.admin();
    expect(a.welcome.settings.paused).toBe(false);
    g.close();
    s.close();
    a.close();
  });

  it('il proiettore non può inviare messaggi', async () => {
    const s = await TestClient.screen();
    s.send({ type: 'message', clientId: cid(), text: 'ciao', style: {} });
    expect((await s.next('error')).code).toBe('unauthorized');
    s.close();
  });
});

describe('ingresso', () => {
  it('assegna token, deduplica i nickname e ricollega con il token', async () => {
    const a = await TestClient.guest('Luca');
    const b = await TestClient.guest('luca');
    expect(a.welcome.me!.nickname).toBe('Luca');
    expect(b.welcome.me!.nickname).toBe('luca (2)');
    const c = await TestClient.guest('Luca');
    expect(c.welcome.me!.nickname).toBe('Luca (3)');
    const again = await TestClient.guest('Altro nome', a.welcome.me!.token);
    expect(again.welcome.me!.id).toBe(a.welcome.me!.id);
    expect(again.welcome.me!.nickname).toBe('Luca');
    [a, b, c, again].forEach((x) => x.close());
  });

  it('nickname non valido o troppo lungo', async () => {
    const g = await TestClient.open(`${wsBase()}/ws?role=guest`);
    g.send({ type: 'join', nickname: '   ', lastId: 0 });
    expect((await g.next('error')).code).toBe('bad_request');
    g.send({ type: 'join', nickname: 'x'.repeat(LIMITS.nicknameMaxLength + 1), lastId: 0 });
    expect((await g.next('error')).message).toMatch(/24/);
    g.send({ type: 'join', nickname: 'Ok\u202Eevil\u200B', lastId: 0 });
    expect((await g.next('welcome')).me!.nickname).toBe('Okevil');
    g.close();
  });

  it('avvisa proiettore e altri ospiti del nuovo ingresso e conta gli online', async () => {
    const s = await TestClient.screen();
    const g = await TestClient.guest('Marta');
    expect((await s.next('user_joined')).nickname).toBe('Marta');
    expect((await s.next('user_count', (m) => m.online === 1)).online).toBe(1);
    g.close();
    expect((await s.next('user_count', (m) => m.online === 0)).online).toBe(0);
    s.close();
  });

  it('non accetta messaggi prima del join', async () => {
    const g = await TestClient.open(`${wsBase()}/ws?role=guest`);
    g.send({ type: 'message', clientId: cid(), text: 'hey', style: {} });
    expect((await g.next('error')).code).toBe('not_joined');
    g.close();
  });
});

describe('messaggi', () => {
  it('consegna in tempo reale a proiettore e ospiti, con stile filtrato', async () => {
    const s = await TestClient.screen();
    const a = await TestClient.guest('Anna');
    const b = await TestClient.guest('Bruno');
    const t0 = Date.now();
    a.send({
      type: 'message',
      clientId: cid(),
      text: '  <b>ciao</b> :)  ',
      style: { font: 'Evil"; background:url(x)', color: 'red;position:fixed', bold: 'yes', italic: true },
    });
    const onScreen = await s.next('message');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(onScreen.message.text).toBe('<b>ciao</b> :)');
    expect(onScreen.message.style).toEqual({ font: 'Tahoma', color: 'nero', bold: false, italic: true });
    expect(onScreen.message.nickname).toBe('Anna');
    // Gli altri non vedono id utente e id client.
    expect(onScreen.message.userId).toBeNull();
    const onB = await b.next('message');
    expect(onB.message.clientId).toBeNull();
    const own = await a.next('message');
    expect(own.message.clientId).not.toBeNull();
    [s, a, b].forEach((x) => x.close());
  });

  it('applica lunghezza massima e rifiuta testo vuoto o tipi sbagliati', async () => {
    const g = await TestClient.guest('Lungo');
    g.send({ type: 'message', clientId: cid(), text: 'a'.repeat(LIMITS.messageMaxLength + 1), style: {} });
    expect((await g.next('error')).code).toBe('too_long');
    g.send({ type: 'message', clientId: cid(), text: '   \u200B ', style: {} });
    expect((await g.next('error')).code).toBe('empty');
    g.send({ type: 'message', clientId: cid(), text: 12345, style: {} });
    expect((await g.next('error')).code).toBe('empty');
    g.send({ type: 'message', clientId: 'x', text: 'id non valido', style: {} });
    expect((await g.next('error')).code).toBe('bad_request');
    // Emoji di 2 unità UTF-16 contano come 1 carattere.
    g.send({ type: 'message', clientId: cid(), text: '😀'.repeat(LIMITS.messageMaxLength), style: {} });
    expect((await g.next('message')).message.kind).toBe('text');
    g.close();
  });

  it('limita la frequenza e dice quanto aspettare', async () => {
    const g = await TestClient.guest('Veloce');
    g.send({ type: 'message', clientId: cid(), text: 'uno', style: {} });
    await g.next('message');
    g.send({ type: 'message', clientId: cid(), text: 'due', style: {} });
    const e = await g.next('error');
    expect(e.code).toBe('rate_limited');
    expect(e.retryAfterMs).toBeGreaterThan(0);
    expect(e.retryAfterMs).toBeLessThanOrEqual(LIMITS.messageIntervalMs);
    expect(e.message).toMatch(/secondo|secondi/);
    await sleep(e.retryAfterMs! + 50);
    g.send({ type: 'message', clientId: cid(), text: 'tre', style: {} });
    expect((await g.next('message')).message.text).toBe('tre');
    g.close();
  });

  it('il limite resiste alla riconnessione (client modificato)', async () => {
    const g = await TestClient.guest('Furbetto');
    const token = g.welcome.me!.token;
    g.send({ type: 'message', clientId: cid(), text: 'uno', style: {} });
    await g.next('message');
    g.close();
    const g2 = await TestClient.guest(undefined, token);
    g2.send({ type: 'message', clientId: cid(), text: 'due', style: {} });
    expect((await g2.next('error')).code).toBe('rate_limited');
    g2.close();
  });

  it('non duplica un messaggio reinviato con lo stesso clientId', async () => {
    const s = await TestClient.screen();
    const g = await TestClient.guest('Ripetitivo');
    const id = cid();
    g.send({ type: 'message', clientId: id, text: 'una volta sola', style: {} });
    const first = await g.next('message');
    await sleep(LIMITS.messageIntervalMs + 50);
    g.send({ type: 'message', clientId: id, text: 'una volta sola', style: {} });
    const replay = await g.next('message');
    expect(replay.message.id).toBe(first.message.id);
    expect(replay.message.clientId).toBe(id);
    await s.next('message');
    await s.none('message');
    s.close();
    g.close();
  });

  it('recupera alla riconnessione i messaggi persi e le eliminazioni', async () => {
    const a = await TestClient.admin();
    const s = await TestClient.screen();
    const g = await TestClient.guest('Narratore');
    g.send({ type: 'message', clientId: cid(), text: 'primo', style: {} });
    const m1 = (await s.next('message')).message;
    const lastId = m1.id;
    const epoch = s.welcome.clearEpoch;
    s.close(); // il proiettore perde la rete
    await sleep(LIMITS.messageIntervalMs + 50);
    g.send({ type: 'message', clientId: cid(), text: 'secondo', style: {} });
    await g.next('message');
    a.send({ type: 'hide_message', id: m1.id });
    await a.next('message_hidden');
    const s2 = await TestClient.screen(lastId, epoch);
    expect(s2.welcome.reset).toBe(false);
    expect(s2.welcome.messages.map((m) => m.text)).toEqual(['secondo']);
    expect(s2.welcome.hiddenIds).toContain(m1.id);
    [a, s2, g].forEach((x) => x.close());
  });

  it('JSON non valido o messaggi enormi non chiudono la connessione', async () => {
    const g = await TestClient.guest('Rumoroso');
    g.send('{non json');
    expect((await g.next('error')).code).toBe('bad_request');
    g.send('x'.repeat(10_000));
    expect((await g.next('error')).code).toBe('bad_request');
    g.send({ type: 'sconosciuto' });
    expect((await g.next('error')).code).toBe('unauthorized');
    g.send({ type: 'message', clientId: cid(), text: 'sono ancora qui', style: {} });
    expect((await g.next('message')).message.text).toBe('sono ancora qui');
    g.close();
  });

  it('risponde al ping senza svegliare la logica', async () => {
    const g = await TestClient.guest('Ping');
    const got = new Promise<string>((r) => g.ws.addEventListener('message', (e) => e.data === 'pong' && r('pong')));
    g.send('ping');
    expect(await got).toBe('pong');
    g.close();
  });
});

describe('trilli', () => {
  it('limite per utente (30 s) e globale (8 s)', async () => {
    await sleep(LIMITS.nudgeGlobalIntervalMs); // eventuale trillo di altri test
    const s = await TestClient.screen();
    const a = await TestClient.guest('Trillatore');
    const b = await TestClient.guest('Secondo');
    a.send({ type: 'nudge', clientId: cid() });
    expect((await s.next('nudge')).nickname).toBe('Trillatore');
    expect((await s.next('message')).message.kind).toBe('nudge');
    b.send({ type: 'nudge', clientId: cid() });
    const eb = await b.next('error');
    expect(eb.code).toBe('rate_limited');
    expect(eb.message).toMatch(/Qualcuno/);
    await sleep(LIMITS.nudgeGlobalIntervalMs + 100);
    a.send({ type: 'nudge', clientId: cid() });
    const ea = await a.next('error');
    expect(ea.code).toBe('rate_limited');
    expect(ea.retryAfterMs).toBeGreaterThan(LIMITS.nudgeUserIntervalMs - LIMITS.nudgeGlobalIntervalMs - 1000);
    b.send({ type: 'nudge', clientId: cid() });
    expect((await s.next('nudge')).nickname).toBe('Secondo');
    [s, a, b].forEach((x) => x.close());
  });

  it('si possono disattivare', async () => {
    const adm = await TestClient.admin();
    adm.send({ type: 'set_setting', key: 'nudgesEnabled', value: false });
    await adm.next('settings', (m) => !m.settings.nudgesEnabled);
    const g = await TestClient.guest('Bloccato');
    g.send({ type: 'nudge', clientId: cid() });
    expect((await g.next('error')).code).toBe('disabled');
    adm.close();
    g.close();
  });
});

describe('foto', () => {
  it('accetta JPEG e PNG veri, pubblica il messaggio e serve i byte', async () => {
    const s = await TestClient.screen();
    const g = await TestClient.guest('Fotografo');
    const r = await uploadPhoto(g.welcome.me!.token, jpeg);
    expect(r.status).toBe(200);
    const m = (await s.next('message')).message;
    expect(m.kind).toBe('photo');
    expect(m.photo).toMatchObject({ width: 3000, height: 2000 });
    const img = await fetch(`${base()}/api/photo/${m.photo!.id}`);
    expect(img.headers.get('content-type')).toBe('image/jpeg');
    expect(new Uint8Array(await img.arrayBuffer()).byteLength).toBe(jpeg.byteLength);
    const g2 = await TestClient.guest('Fotografo2');
    expect((await uploadPhoto(g2.welcome.me!.token, png)).status).toBe(200);
    expect((await s.next('message')).message.photo).toMatchObject({ width: 800, height: 600 });
    [s, g, g2].forEach((x) => x.close());
  });

  it('rifiuta file che non sono immagini, troppo grandi o senza token', async () => {
    const g = await TestClient.guest('Imbroglione');
    const t = g.welcome.me!.token;
    expect((await uploadPhoto(t, fake)).data.error!.code).toBe('bad_image');
    const big = new Uint8Array(LIMITS.photoMaxBytes + 10);
    big.set(jpeg.subarray(0, 4096));
    expect((await uploadPhoto(t, big)).data.error!.code).toBe('too_large');
    expect((await uploadPhoto('token-falso', jpeg)).data.error!.code).toBe('not_joined');
    g.close();
  });

  it('limita la frequenza delle foto e non duplica', async () => {
    const g = await TestClient.guest('Raffica');
    const t = g.welcome.me!.token;
    const id = cid();
    const first = await uploadPhoto(t, png, id);
    expect(first.data.ok).toBe(true);
    const again = await uploadPhoto(t, png, id);
    expect(again.data.messageId).toBe(first.data.messageId);
    const second = await uploadPhoto(t, png);
    expect(second.data.error!.code).toBe('rate_limited');
    expect(second.data.error!.retryAfterMs).toBeGreaterThan(LIMITS.photoUserIntervalMs - 2000);
    g.close();
  });

  it('nascondere una foto la elimina davvero', async () => {
    const adm = await TestClient.admin();
    const g = await TestClient.guest('Imbarazzante');
    await uploadPhoto(g.welcome.me!.token, png);
    const m = (await adm.next('message')).message;
    adm.send({ type: 'hide_message', id: m.id });
    await adm.next('message_hidden');
    expect((await fetch(`${base()}/api/photo/${m.photo!.id}`)).status).toBe(404);
    adm.close();
    g.close();
  });

  it('si possono disattivare', async () => {
    const adm = await TestClient.admin();
    adm.send({ type: 'set_setting', key: 'photosEnabled', value: false });
    await adm.next('settings', (m) => !m.settings.photosEnabled);
    const g = await TestClient.guest('Senzafoto');
    expect((await uploadPhoto(g.welcome.me!.token, png)).data.error!.code).toBe('disabled');
    adm.close();
    g.close();
  });
});

describe('moderazione', () => {
  it('nasconde un messaggio ovunque entro un secondo', async () => {
    const adm = await TestClient.admin();
    const s = await TestClient.screen();
    const g = await TestClient.guest('Maleducato');
    g.send({ type: 'message', clientId: cid(), text: 'parolaccia', style: {} });
    const m = (await s.next('message')).message;
    const t0 = Date.now();
    adm.send({ type: 'hide_message', id: m.id });
    expect((await s.next('message_hidden')).ids).toEqual([m.id]);
    expect((await g.next('message_hidden')).ids).toEqual([m.id]);
    expect(Date.now() - t0).toBeLessThan(1000);
    // Un nuovo proiettore non lo vede più.
    const s2 = await TestClient.screen();
    expect(s2.welcome.messages.find((x) => x.id === m.id)).toBeUndefined();
    // L'admin lo vede come nascosto.
    const a2 = await TestClient.admin();
    expect(a2.welcome.messages.find((x) => x.id === m.id)?.hidden).toBe(true);
    [adm, s, g, s2, a2].forEach((x) => x.close());
  });

  it('il ban disconnette, nasconde tutto, impedisce il rientro col token; si può revocare', async () => {
    const adm = await TestClient.admin();
    const s = await TestClient.screen();
    const g = await TestClient.guest('Molesto');
    const token = g.welcome.me!.token;
    const userId = g.welcome.me!.id;
    g.send({ type: 'message', clientId: cid(), text: 'uno', style: {} });
    await s.next('message');
    await sleep(LIMITS.messageIntervalMs + 50);
    g.send({ type: 'message', clientId: cid(), text: 'due', style: {} });
    await s.next('message');
    adm.send({ type: 'ban_user', userId });
    expect((await g.next('error')).code).toBe('banned');
    expect(await g.waitClose()).toBe(4001);
    const hidden = await s.next('message_hidden');
    expect(hidden.ids).toHaveLength(2);
    // Rientro con lo stesso token: rifiutato.
    const again = await TestClient.open(`${wsBase()}/ws?role=guest`);
    again.send({ type: 'join', token, lastId: 0 });
    expect((await again.next('error')).code).toBe('banned');
    expect(await again.waitClose()).toBe(4001);
    expect((await uploadPhoto(token, png)).data.error!.code).toBe('banned');
    const users = await adm.next('users', (m) => m.users.some((u) => u.id === userId && u.banned));
    expect(users.users.find((u) => u.id === userId)!.banned).toBe(true);
    adm.send({ type: 'unban_user', userId });
    await adm.next('users', (m) => m.users.some((u) => u.id === userId && !u.banned));
    const back = await TestClient.guest(undefined, token);
    expect(back.welcome.me!.id).toBe(userId);
    [adm, s, back].forEach((x) => x.close());
  });

  it("l'elenco utenti dell'admin conta i messaggi di ciascuno", async () => {
    const a = await TestClient.guest('Anna');
    const b = await TestClient.guest('Bruno');
    a.send({ type: 'message', clientId: cid(), text: 'uno', style: {} });
    b.send({ type: 'message', clientId: cid(), text: 'ciao', style: {} });
    await sleep(LIMITS.messageIntervalMs + 50);
    a.send({ type: 'message', clientId: cid(), text: 'due', style: {} });
    await a.next('message', (m) => m.message.text === 'due');
    // Un admin che si collega ora ricostruisce i conteggi dal database…
    const adm = await TestClient.admin();
    const count = (users: { id: string; messages: number }[], id: string) => users.find((u) => u.id === id)!.messages;
    expect(count(adm.welcome.users!, a.welcome.me!.id)).toBe(2);
    expect(count(adm.welcome.users!, b.welcome.me!.id)).toBe(1);
    // …poi li aggiorna a ogni nuovo messaggio.
    await sleep(LIMITS.messageIntervalMs + 50);
    b.send({ type: 'message', clientId: cid(), text: 'tre', style: {} });
    await adm.next('message');
    const c = await TestClient.guest('Carla');
    const users = await adm.next('users', (m) => m.users.some((u) => u.id === c.welcome.me!.id));
    expect(count(users.users, b.welcome.me!.id)).toBe(2);
    expect(count(users.users, c.welcome.me!.id)).toBe(0);
    [a, b, c, adm].forEach((x) => x.close());
  });

  it('pausa: i messaggi sono rifiutati con spiegazione', async () => {
    const adm = await TestClient.admin();
    const g = await TestClient.guest('Paziente');
    adm.send({ type: 'set_setting', key: 'paused', value: true });
    expect((await g.next('settings')).settings.paused).toBe(true);
    g.send({ type: 'message', clientId: cid(), text: 'ci sono?', style: {} });
    const e = await g.next('error');
    expect(e.code).toBe('paused');
    expect(e.message).toMatch(/pausa/);
    adm.close();
    g.close();
  });

  it('valida le impostazioni', async () => {
    const adm = await TestClient.admin();
    adm.send({ type: 'set_setting', key: 'paused', value: 'si' });
    expect((await adm.next('error')).code).toBe('bad_request');
    adm.send({ type: 'set_setting', key: 'inventata', value: 1 });
    expect((await adm.next('error')).code).toBe('bad_request');
    adm.send({ type: 'set_setting', key: 'volume', value: 250 });
    expect((await adm.next('settings')).settings.volume).toBe(100);
    adm.send({ type: 'set_setting', key: 'partyName', value: '  Festa di Nene  ' });
    expect((await adm.next('settings')).settings.partyName).toBe('Festa di Nene');
    adm.send({ type: 'set_setting', key: 'partyName', value: 'x'.repeat(LIMITS.partyNameMaxLength + 1) });
    expect((await adm.next('error')).code).toBe('bad_request');
    adm.close();
  });

  it('svuota schermo: tutti ripartono da zero', async () => {
    const adm = await TestClient.admin();
    const s = await TestClient.screen();
    const g = await TestClient.guest('Prima');
    g.send({ type: 'message', clientId: cid(), text: 'prima dello svuotamento', style: {} });
    await s.next('message');
    adm.send({ type: 'clear_chat' });
    const cleared = await s.next('history_cleared');
    const s2 = await TestClient.screen(9999, cleared.clearEpoch - 1);
    expect(s2.welcome.reset).toBe(true);
    expect(s2.welcome.messages).toHaveLength(0);
    [adm, s, g, s2].forEach((x) => x.close());
  });

  it('termina festa: disconnette, cancella tutto e blocca i nuovi ingressi', async () => {
    const adm = await TestClient.admin();
    const g = await TestClient.guest('Ultimo');
    const token = g.welcome.me!.token;
    await uploadPhoto(token, png);
    adm.send({ type: 'end_party' });
    expect((await g.next('error')).code).toBe('ended');
    expect(await g.waitClose()).toBe(4002);
    const stats = await (await fetch(`${base()}/api/stats`, { headers: { cookie: await cookieFor('admin') } })).json();
    expect(stats).toMatchObject({ messages: 0, photos: 0, users: 0 });
    const late = await TestClient.open(`${wsBase()}/ws?role=guest`);
    late.send({ type: 'join', nickname: 'Ritardatario', lastId: 0 });
    expect((await late.next('error')).code).toBe('ended');
    expect(await late.waitClose()).toBe(4002);
    adm.close();
  });
});

describe('conservazione', () => {
  it('cancella tutto dopo il periodo di inattività (alarm)', async () => {
    // Il server di test usa RETENTION_MS=20000 al posto di 48 ore.
    const g = await TestClient.guest('Dimenticato');
    g.send({ type: 'message', clientId: cid(), text: 'resterò poco', style: {} });
    await g.next('message');
    g.close();
    const cookie = await cookieFor('admin');
    const stats = async () => (await fetch(`${base()}/api/stats`, { headers: { cookie } })).json();
    expect((await stats()).messages).toBeGreaterThan(0);
    const deadline = Date.now() + 50_000;
    let s = await stats();
    while (s.messages > 0 && Date.now() < deadline) {
      await sleep(2000);
      s = await stats();
    }
    expect(s).toMatchObject({ messages: 0, users: 0, photos: 0 });
  }, 70_000);
});
