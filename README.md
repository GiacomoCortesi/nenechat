# Nene Chat

La chat della festa in stile anni 2000. Il proiettore mostra un desktop
d'epoca con una conversazione stile Messenger. Gli ospiti inquadrano un QR,
scelgono un nickname e scrivono dal browser del telefono: niente app,
registrazione o password. Dal QR al primo messaggio servono pochi secondi.

- **Ospiti** (`/`): messaggi, emoticon, caratteri colorati, trilli e foto.
- **Proiettore** (`/screen`): desktop a tutto schermo con chat, QR sempre
  visibile, visualizzatore foto e notifiche di ingresso. Funziona in
  orizzontale e in verticale.
- **Organizzatore** (`/admin`): dal telefono puoi nascondere messaggi, bannare,
  mettere in pausa, regolare il volume, stampare l'invito e terminare la festa.

Gira gratis su Cloudflare (piano Free, nessuna carta di credito) oppure, come
piano B, sul PC del proiettore in rete locale.

---

## Indice

1. [Requisiti](#requisiti)
2. [Prova sul tuo computer](#prova-sul-tuo-computer)
3. [Pubblicazione gratuita su Cloudflare](#pubblicazione-gratuita-su-cloudflare)
4. [Le chiavi e i link](#le-chiavi-e-i-link)
5. [Cambiare il nome della festa](#cambiare-il-nome-della-festa)
6. [Invito da stampare (PDF o PNG)](#invito-da-stampare-pdf-o-png)
7. [Il proiettore](#il-proiettore)
8. [Piano B: tutto in rete locale](#piano-b-tutto-in-rete-locale)
9. [Checklist per la sera della festa](#checklist-per-la-sera-della-festa)
10. [Limiti, consumi e privacy](#limiti-consumi-e-privacy)
11. [Test](#test)
12. [Come è fatto](#come-è-fatto)
13. [Problemi frequenti](#problemi-frequenti)

---

## Requisiti

- **Node.js 20 o più recente** ([nodejs.org](https://nodejs.org), versione LTS).
- Un browser recente sul PC del proiettore (Chrome o Edge consigliati).
- Per pubblicare online: un account Cloudflare gratuito (vedi sotto).

Una volta sola, nella cartella del progetto:

```bash
npm install
```

## Prova sul tuo computer

```bash
npm run dev
```

Lo script crea il file `.dev.vars` con chiavi di prova, avvia il server
(`wrangler dev`, lo stesso motore di Cloudflare) e il frontend con
ricaricamento automatico, poi stampa tre link:

```
Ospite:     http://localhost:5173/?c=ABCD2345
Proiettore: http://localhost:5173/screen#k=...
Admin:      http://localhost:5173/admin#k=...
```

Apri il proiettore in una finestra e l'ospite in un'altra (in Chrome:
strumenti per sviluppatori, «Toggle device toolbar» per simulare un telefono).

> In sviluppo il QR punta a `localhost`, quindi un telefono vero non lo può
> aprire. Per provare con i telefoni usa il [piano B](#piano-b-tutto-in-rete-locale).

## Pubblicazione gratuita su Cloudflare

Serve una sola volta; poi per aggiornare basta `npm run deploy`.

### 1. Crea l'account

1. Vai su <https://dash.cloudflare.com/sign-up> e registrati con email e
   password. **Non serve la carta di credito**: il piano Workers Free basta.
2. Conferma l'email.
3. Nel pannello apri **Workers e Pages** («Workers & Pages»). Se ti chiede di
   scegliere un **sottodominio workers.dev**, scegline uno neutro (es.
   `festa-nene`): comparirà nell'indirizzo che gli ospiti vedono.

### 2. Collega il computer all'account

```bash
npx wrangler login
```

Si apre il browser: accedi e premi **Allow**. Torna al terminale.

### 3. Pubblica

```bash
npm run deploy
```

Alla prima pubblicazione, se non l'hai già scelto, `wrangler` ti chiede il
sottodominio workers.dev. Alla fine stampa l'indirizzo della chat, per esempio:

```
https://nenechat.festa-nene.workers.dev
```

### 4. Crea le chiavi

```bash
npm run chiavi -- https://nenechat.festa-nene.workers.dev
```

Lo script genera la chiave del proiettore e quella dell'organizzatore. Le salva come **secret** su Cloudflare (mai nel codice) e
scrive i link pronti nel file `chiavi-festa.txt`, che resta solo sul tuo
computer ed è escluso da git.

Fatto. Apri il link del proiettore e il QR è già pronto.

> **Aggiornare** dopo una modifica: `npm run deploy`. Le chiavi restano quelle.
> **Nuove chiavi**: rilancia `npm run chiavi -- <indirizzo>`. I vecchi link
> del proiettore e dell'organizzatore smettono di funzionare.

**Senza computer** (collegando il repository GitHub dal pannello Cloudflare):
nel Worker apri **Settings → Variables and Secrets → Add**, tipo **Secret**, e
crea `SCREEN_KEY` e `ADMIN_KEY` inventando due password di almeno 20
caratteri, solo lettere, numeri e trattini.

## Le chiavi e i link

| Secret       | A cosa serve                         | Dove finisce                              |
| ------------ | ------------------------------------ | ----------------------------------------- |
| `SCREEN_KEY` | Apre il proiettore                   | Solo nel link del proiettore              |
| `ADMIN_KEY`  | Apre il pannello organizzatore       | Solo nel link dell'organizzatore          |
| `ROOM_CODE`  | **Facoltativo.** Codice stanza: se c'è, senza codice non si entra | Nel QR e nel link degli ospiti |

**Senza `ROOM_CODE`** (scelta predefinita) gli ospiti entrano con il solo
indirizzo: è più semplice, ma chiunque lo conosca può scrivere. Per attivare il
codice: `npm run chiavi -- <indirizzo> --codice`, oppure aggiungi a mano il
secret `ROOM_CODE` (solo lettere maiuscole e numeri, almeno 8). Per toglierlo,
cancella il secret dal pannello Cloudflare.

Le chiavi viaggiano nel **frammento** dell'indirizzo (`#k=...`), che il
browser non invia mai al server né lascia nei log. Alla prima apertura la
pagina scambia la chiave con un **cookie HttpOnly** valido 48 ore e la toglie
dalla barra degli indirizzi. Quindi:

- puoi salvare nei preferiti la pagina `/admin` **dopo** averla aperta;
- se il cookie scade, riapri il link completo da `chiavi-festa.txt`, oppure
  incolla la chiave nel modulo che compare.

Per impostare una chiave a mano: `npx wrangler secret put ADMIN_KEY` (il valore
si incolla nel terminale, non compare a schermo).

## Cambiare il nome della festa

Dal **pannello organizzatore**: scheda **Impostazioni** → **Nome della
festa** → **Salva**. Il nome cambia subito su proiettore, telefoni e invito.

Per mettere come sfondo del proiettore un'immagine tua (per esempio la foto
della collina di Windows XP, non inclusa per motivi di copyright) vedi
`public/theme/README.md`: basta copiare il file e indicarlo in `theme.json`.

Il nome iniziale (usato anche dopo la cancellazione automatica) è
`partyName` in `src/shared/config.ts`. Lì trovi anche tutti i limiti (lunghezza
dei messaggi, intervalli, dimensione delle foto, colori e caratteri consentiti).
Dopo una modifica: `npm run deploy`.

## Invito da stampare (PDF o PNG)

Pannello organizzatore → **Impostazioni** → riquadro **Invito**:

- **Stampa invito…**: locandina A4 con nome della festa, QR grande, tre
  istruzioni e, se lo usi, il codice da inserire a mano. Per avere un PDF scegli
  **Salva come PDF** come stampante.
- **Scarica PNG**: la stessa locandina come immagine (A4 a 150 dpi), da mandare
  in chat o portare in copisteria.

Il QR contiene solo l'indirizzo (ed eventualmente il codice stanza), non le chiavi.

## Il proiettore

1. Apri il link del proiettore sul PC collegato.
2. Clicca sulla schermata di avvio. Il clic attiva l'audio, lo schermo
   intero e il blocco dello standby (Wake Lock).
3. Il puntatore sparisce da solo dopo 2,5 secondi di inattività.

Regolazioni (si ricordano per le volte successive):

| Cosa                        | Come                                                       |
| --------------------------- | ---------------------------------------------------------- |
| Ingrandire/rimpicciolire    | Tasti **+** e **−**, **0** per tornare al 100%, oppure `?scale=1.2` |
| Schermo intero              | Tasto **F**                                                |
| Proiettore in verticale     | Ruota lo schermo da Windows (consigliato): il layout verticale parte da solo |
| Non puoi ruotare da Windows | `?rotate=90` (o `270`) ruota la pagina                     |
| Forzare un layout           | `?orient=portrait` oppure `?orient=landscape`              |

Esempio: `https://.../screen?rotate=90#k=CHIAVE` (i parametri vanno **prima**
del `#`).

Il testo dei messaggi è di almeno 28 px a 1080p. Il proiettore tiene a schermo
gli ultimi 100 messaggi. Gli errori tecnici non vengono mai mostrati al
pubblico: se la rete cade compare solo l'icona di rete barrata nell'area di
notifica, e la chat si ricollega da sola recuperando ciò che si è perso.

## Piano B: tutto in rete locale

Se a casa della festa internet non va, la chat gira sul PC del proiettore e
gli ospiti si collegano al **Wi-Fi di casa** (non serve internet).

**Prima della festa**, con internet, una volta sola:

```bash
npm install
```

**Alla festa**:

```bash
npm run locale
```

Lo script compila, avvia il server su tutte le interfacce di rete e stampa:

```
Proiettore (apri su QUESTO PC):  http://localhost:8787/screen#k=...
Admin (dal tuo telefono):        http://192.168.1.23:8787/admin#k=...
Ospiti: il QR punta a            http://192.168.1.23:8787/?c=...
```

- Il QR sul proiettore usa già l'indirizzo di rete locale.
- Al primo avvio Windows chiede se consentire Node.js in rete: scegli **Reti
  private** e **Consenti**.
- Se l'indirizzo IP è sbagliato (PC con più schede di rete):
  `NENECHAT_IP=192.168.1.23 npm run locale` (Windows PowerShell:
  `$env:NENECHAT_IP="192.168.1.23"; npm run locale`).
- Porta diversa: `npm run locale -- --port 8080`.
- I dati restano in `.wrangler/state`: un riavvio del PC non perde la chat.

La pagina ospite in rete locale è in HTTP semplice. Il codice non usa API che
richiedono HTTPS (per esempio `crypto.randomUUID`), quindi funziona lo stesso.
L'invio di foto e i trilli sono compresi. Su alcuni telefoni manca solo la
vibrazione.

## Checklist per la sera della festa

**Qualche giorno prima**

- [ ] `npm run deploy` e `npm run chiavi -- <indirizzo>` fatti; `chiavi-festa.txt` al sicuro.
- [ ] Prova con **un iPhone e un Android**: inquadra il QR dal proiettore,
      scrivi, manda un trillo e una foto. Prova anche da Wi-Fi **e** da rete mobile.
- [ ] Apri il pannello organizzatore sul tuo telefono e aggiungilo ai preferiti.
- [ ] Imposta il nome della festa; stampa l'invito (o scarica il PNG).
- [ ] Piano B pronto: `npm install` fatto sul PC del proiettore e `npm run
      locale` provato una volta con un telefono sullo stesso Wi-Fi.

**Prima che arrivino gli ospiti**

- [ ] PC del proiettore: disattiva sospensione, salvaschermo, notifiche
      (modalità «Non disturbare») e aggiornamenti automatici. Collega l'alimentatore.
- [ ] Audio del PC sull'impianto, volume di sistema medio; volume fine dal
      pannello (Impostazioni → Volume).
- [ ] Apri il link del proiettore in Chrome/Edge, clicca la schermata di
      avvio, verifica schermo intero e dimensione del testo (tasti + e −).
- [ ] Proiezione verticale? Ruota lo schermo da Windows prima di aprire la pagina.
- [ ] Dal telefono inquadra il QR **dal proiettore** (distanza e luce reali)
      e manda un messaggio di prova; poi **Svuota schermo** dal pannello.
- [ ] Inviti stampati vicino all'ingresso o sui tavoli.

**Durante**

- [ ] Messaggio fuori luogo: **Nascondi** (sparisce dal proiettore in meno di un secondo).
- [ ] Persona molesta: **Banna**, che nasconde anche tutti i suoi messaggi.
- [ ] Troppo caos: **Pausa**, oppure disattiva foto o trilli.
- [ ] Internet cade a lungo? Passa al piano B: `npm run locale`, apri il nuovo
      link del proiettore; gli ospiti inquadrano il nuovo QR.

**Alla fine**

- [ ] **Termina festa** dal pannello: cancella messaggi, foto e utenti e chiude
      la chat. Se te ne dimentichi, tutto si cancella da solo 48 ore dopo
      l'ultimo messaggio.

## Limiti, consumi e privacy

**Limiti per ospite** (in `src/shared/config.ts`): messaggi fino a 300
caratteri, uno ogni 1,5 secondi; nickname fino a 24 caratteri; un trillo ogni
30 secondi (e uno ogni 8 secondi per tutta la sala); una foto ogni 20 secondi,
al massimo 400 KB dopo la compressione. I nickname doppi diventano
«Luca (2)».

**Piano gratuito.** Il test di carico (`npm run load-test`) misura i consumi
reali. Per una festa di 80 persone in 5 ore, con un ritmo prudente di mezzo
messaggio al minuto a testa (12.000 messaggi), la stima è:

| Risorsa (limite giornaliero gratuito) | Stima per la festa         |
| ------------------------------------- | -------------------------- |
| Righe scritte nel database (100.000)  | ~30.000 (30%)              |
| Righe lette dal database (5.000.000)  | ~580.000 (12%)             |
| Richieste al Durable Object (100.000) | ~17.000 (17%)              |
| Durata del Durable Object (13.000 GB-s) | ≤2.300 (18%, caso peggiore) |
| Spazio (5 GB)                         | ~20 MB                     |

Ultima misura (100 ospiti simulati per 10 minuti, 971 messaggi, 38 foto, 51
riconnessioni): nessun messaggio perso o doppio, latenza p99 di 30 ms, memoria
del proiettore stabile.

Le pagine e le immagini del tema sono file statici: per Cloudflare sono
gratuite e illimitate. Se un limite venisse superato, Cloudflare blocca le
richieste fino al giorno dopo, senza costi.

**Privacy e sicurezza**

- All'accesso gli ospiti leggono che messaggi e foto saranno proiettati in pubblico.
- Nickname e messaggi sono sempre mostrati come **testo**, mai come HTML. Font
  e colori si scelgono solo da una lista consentita.
- Il server valida ogni messaggio: tipo, dimensione e permessi.
- Foto: il telefono la ridisegna su canvas prima dell'invio. Così si
  eliminano i metadati (posizione GPS compresa) e l'orientamento viene
  corretto. Il server accetta solo JPEG, PNG e WebP controllandone i byte iniziali.
- Le foto restano nel database della chat (nessun servizio esterno).
- Niente analytics, niente cookie di terze parti, niente font esterni.
- Tutto viene cancellato 48 ore dopo l'ultimo messaggio, oppure subito con
  **Termina festa**.

## Test

```bash
npm run typecheck   # controllo dei tipi
npm test            # 51 test: unità + server vero (wrangler dev)
npm run test:e2e    # browser veri: iPhone, Android, proiettore, admin
npm run load-test   # 100 ospiti per 10 minuti (+ stima consumi)
```

I test end-to-end e di carico usano Playwright. Se non è installato:
`npm install -g playwright && npx playwright install chromium`.

Cosa verificano, tra l'altro:

- dal QR al primo messaggio sul proiettore servono meno di 15 secondi;
  consegna sotto 1 secondo;
- nickname doppi, ricaricamento pagina, coda offline consegnata una volta
  sola e in ordine;
- riavvio del server senza perdite né doppioni;
- trillo sotto il secondo e limiti;
- foto ridimensionata, orientata e senza EXIF/GPS;
- messaggio nascosto che sparisce dal proiettore entro 1 secondo;
- ban, pausa, svuota, termina festa e cancellazione automatica;
- memoria stabile e massimo 100 messaggi nel DOM del proiettore.

## Come è fatto

```
src/
  shared/    tipi del protocollo, limiti, validazione, emoticon (client + server)
  worker/    Worker (rotte, autenticazione) e Durable Object «Room» (SQLite)
  client/
    guest/   pagina ospite (Preact)
    screen/  proiettore
    admin/   pannello organizzatore
    lib/     WebSocket con riconnessione, audio sintetizzato, foto, QR, UI XP
    styles/  CSS dei componenti Luna e della conversazione
public/theme/  sfondo, icone, emoticon (SVG originali): vedi il suo README
scripts/       sviluppo, piano B, chiavi, generazione del tema
test/          unità, server, end-to-end, carico
```

- **Cloudflare Worker** serve le pagine statiche e inoltra `/ws` e `/api/*` a
  un unico **Durable Object** con database SQLite. I WebSocket usano la
  *Hibernation API*: fra un messaggio e l'altro l'oggetto dorme e non consuma.
- Lo stato che deve sopravvivere all'ibernazione (messaggi, utenti, foto,
  impostazioni, limiti) sta in SQLite. Un *alarm* cancella tutto dopo 48 ore.
- Ogni messaggio ha un `clientId`: se la rete cade a metà, il telefono lo
  rimanda e il server non lo duplica. Alla riconnessione il client indica
  l'ultimo messaggio visto e riceve quelli persi e quelli nascosti nel frattempo.
- Le foto arrivano via HTTP (`POST /api/photo`) e restano nel database come BLOB.

## Problemi frequenti

**Il telefono non apre il QR.** Alcune app di scansione aprono un browser
interno: va bene comunque. Se il QR è lontano o poco illuminato, ingrandisci
con il tasto **+** sul proiettore.

**«Codice non valido».** Il codice stanza è cambiato: inquadra il QR
attuale dal proiettore.

**Il proiettore chiede la chiave.** Il cookie è scaduto (48 ore) o hai
cambiato browser: riapri il link completo da `chiavi-festa.txt`.

**Nessun suono.** Serve il clic sulla schermata di avvio (i browser bloccano
l'audio senza un clic). Controlla anche il volume nel pannello e quello di Windows.

**Piano B: i telefoni non si collegano.** Devono essere sullo stesso Wi-Fi del
PC (non sulla rete ospiti isolata del router). Consenti Node.js nel firewall
di Windows. Controlla che l'IP stampato sia quello giusto (`ipconfig`).
