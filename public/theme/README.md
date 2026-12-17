# Tema grafico e sonoro di Nene Chat

Tutto ciò che sta in questa cartella è **originale**: disegnato da zero in SVG
dallo script `scripts/gen-theme.mjs` o sintetizzato al volo con Web Audio.
Non contiene file, icone, suoni o loghi di Microsoft: lo stile «Luna» è
ricreato solo con forme e colori.

Per rigenerare i file dopo aver modificato lo script:

```bash
npm run theme
```

Puoi anche sostituire un singolo file a mano: basta tenere **lo stesso nome e
lo stesso formato**. Dopo una modifica ricompila (`npm run build`) e, se la
chat è online, ripubblica (`npm run deploy`).

## Sfondo del desktop

| File            | Formato | Note                                                     |
| --------------- | ------- | -------------------------------------------------------- |
| `wallpaper.svg` | SVG     | Disegno originale: collina verde, cielo azzurro e nuvole. Riempie lo schermo (`cover`), sia in orizzontale sia in verticale. |

**Usare un'altra immagine** (per esempio la tua copia della celebre foto della
collina di Windows XP, che non è inclusa perché protetta da copyright):

1. Copia il file in questa cartella con il nome `bliss.jpg` (vanno bene anche
   `.png` o `.webp`). Questo nome è escluso da git, quindi il file non finisce
   nel repository.
2. In `theme.json` scrivi `"wallpaper": "bliss.jpg"`.
3. `npm run deploy` (o `npm run locale` per il piano B).

Se il file manca o non si apre, il proiettore usa da solo `wallpaper.svg`.
Usa un'immagine di almeno 1920×1080 di cui hai i diritti. Una volta
pubblicata, è raggiungibile da chiunque conosca l'indirizzo della chat.

## Icone (`icons/`)

SVG quadrati, disegnati su una griglia 32×32, con contorno scuro per restare
leggibili da lontano.

| File              | Dove compare                                          |
| ----------------- | ----------------------------------------------------- |
| `app.svg`         | Icona della chat: finestra, favicon, pulsante della barra |
| `start.svg`       | Logo del pulsante «start»                             |
| `user-tile.svg`   | Riquadro utente della schermata di avvio               |
| `computer.svg`    | Icona «Risorse del PC» sul desktop                    |
| `folder.svg`      | Icona «Foto della festa» sul desktop                  |
| `bin.svg`         | Cestino sul desktop                                   |
| `people.svg`      | Contatore delle persone online                        |
| `viewer.svg`      | Visualizzatore foto                                   |
| `photo.svg`       | Pulsante «Foto» dell'ospite                           |
| `nudge.svg`       | Pulsante e messaggi «Trillo»                          |
| `font.svg`        | Pulsante «Carattere»                                  |
| `network.svg`     | Area di notifica: connesso                            |
| `network-off.svg` | Area di notifica: connessione persa                   |
| `volume.svg`      | Area di notifica: volume                              |
| `key.svg`         | Pannello organizzatore e accesso con chiave            |
| `info.svg`, `warning.svg`, `error.svg` | Finestre di dialogo         |

## Emoticon (`emoticons/`)

SVG 20×20. Il codice da digitare è definito in `src/shared/emoticons.ts`
(lì si aggiungono o tolgono emoticon: nome file, etichetta e codici).

| File               | Codici            | File               | Codici          |
| ------------------ | ----------------- | ------------------ | --------------- |
| `smile.svg`        | `:)` `:-)`        | `heart.svg`        | `(L)`           |
| `grin.svg`         | `:D` `:-D`        | `broken-heart.svg` | `(U)`           |
| `wink.svg`         | `;)` `;-)`        | `kiss.svg`         | `(K)`           |
| `tongue.svg`       | `:P` `:-P`        | `thumbs-up.svg`    | `(Y)`           |
| `sad.svg`          | `:(` `:-(`        | `thumbs-down.svg`  | `(N)`           |
| `cry.svg`          | `:'(`             | `rose.svg`         | `(F)`           |
| `surprised.svg`    | `:O` `:-O`        | `beer.svg`         | `(B)`           |
| `confused.svg`     | `:S` `:-S`        | `cocktail.svg`     | `(D)`           |
| `cool.svg`         | `(H)`             | `note.svg`         | `(8)`           |
| `angel.svg`        | `(A)`             | `star.svg`         | `(*)`           |
| `devil.svg`        | `(6)`             | `cake.svg`         | `(^)`           |
| `party.svg`        | `<:o)`            | `gift.svg`         | `(G)`           |

I codici con lettere funzionano anche in minuscolo.

## Suoni (`theme.json`)

Di base tutti i suoni sono **sintetizzati** dal browser (nessun file da
scaricare). Per sostituirne uno, metti un file audio in `public/theme/sounds/`
e indicalo in `theme.json`; `null` significa «suono sintetizzato».

```json
{
  "sounds": {
    "message": "sounds/messaggio.mp3",
    "nudge": null
  }
}
```

| Nome      | Quando suona                              |
| --------- | ----------------------------------------- |
| `startup` | Clic sulla schermata di avvio del proiettore |
| `message` | Nuovo messaggio                           |
| `send`    | Messaggio inviato (sul telefono)          |
| `nudge`   | Trillo                                    |
| `join`    | Qualcuno entra nella chat                 |
| `photo`   | Nuova foto                                |
| `error`   | Errore mostrato all'ospite                |

Formati consigliati: MP3 o OGG brevi (sotto 1 secondo, sotto 50 KB). Usa solo
suoni di cui hai i diritti.
