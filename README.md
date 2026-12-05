# Portyfy

Web app musicale self-hosted in stile Spotify, pensata per la famiglia: ognuno accede con il
proprio account **Kanidm**, la musica resta sul tuo server.

Stato: **versione 1.0**, tutte le fasi della [roadmap](ROADMAP.md): libreria, player con
crossfade, equalizzatore e normalizzazione del volume, coda e radio, ricerca,
autenticazione simulata e Kanidm, download da YouTube in MP3, testi sincronizzati,
playlist, preferiti, cronologia e ripresa dell'ascolto per ogni utente, PWA per lo
smartphone, backup e pagina di stato.

Per l'installazione in produzione (reverse proxy, Kubernetes/Helm, backup, aggiornamenti)
vedi **[docs/installazione.md](docs/installazione.md)**.

## Avvio rapido (Docker)

```sh
cp .env.example .env        # di default: autenticazione simulata
mkdir -p music data         # copia i tuoi file audio in ./music
docker compose up -d --build
```

Apri <http://localhost:8000>, scegli un utente simulato (`alice` è amministratrice) e premi
**Aggiorna libreria** se hai aggiunto file dopo l'avvio.

## Sviluppo locale

Requisiti: Python ≥ 3.12, Node ≥ 20, ffmpeg (solo per i test).

```sh
# backend (http://localhost:8000)
cd backend
python -m venv .venv && .venv/bin/pip install -e '.[dev]'
PORTYFY_MUSIC_DIR=../music PORTYFY_DATA_DIR=../data \
  .venv/bin/uvicorn app.main:create_app --factory --reload

# frontend (http://localhost:5173, inoltra /api al backend)
cd frontend
npm install && npm run dev
```

Test e lint:

```sh
cd backend && .venv/bin/pytest && .venv/bin/ruff check .
cd frontend && npm run build
```

## Download da YouTube

Nella pagina **Scarica** (solo amministratori) incolla il link di un video o di una playlist,
oppure cerca per titolo. Per ogni risultato Portyfy propone artista, titolo, album e anno
(ripuliti da "(Official Video)", "[Lyrics]", suffissi "VEVO"/"- Topic"…), modificabili prima di
scaricare. Ogni brano viene:

1. scaricato con **yt-dlp** (miglior audio disponibile) e convertito in **MP3** VBR con ffmpeg;
2. taggato (ID3: titolo, artista, album, anno, link sorgente) con la miniatura ritagliata
   quadrata come copertina;
3. salvato in `music/<Artista>/<Album>/<Titolo>.mp3` e aggiunto subito alla libreria.

L'avanzamento arriva in tempo reale (Server-Sent Events); i download si possono annullare e
riprovare, e quelli interrotti da un riavvio ripartono da soli. Lo stesso video non viene
scaricato due volte.

YouTube cambia spesso: se i download smettono di funzionare aggiorna yt-dlp ricostruendo
l'immagine (`docker compose build --pull && docker compose up -d`). Usa la funzione solo per
contenuti che hai il diritto di scaricare.

## Spazio personale

Ogni membro della famiglia ha i propri dati, invisibili agli altri:

- **Brani che ti piacciono** (cuore accanto ai brani e nel player), **album salvati** e
  **artisti seguiti**, mostrati nella home;
- **playlist**: create dalla sidebar (+), riempite con il pulsante ⊕ accanto ai brani o
  dall'intestazione di un album, riordinabili trascinando le righe, con copertina a mosaico;
- **playlist intelligenti** che si aggiornano da sole in base a regole (titolo, artista,
  album, genere, anno, data di aggiunta, numero di ascolti, ultimo ascolto, "mi piace"),
  con modelli pronti come "I più ascoltati", "Da scoprire" e "Riscoperte";
- **import/export M3U** (percorsi relativi alla cartella musicale; all'import i brani sono
  abbinati per percorso o per "Artista - Titolo");
- **cronologia** degli ascolti (un ascolto conta dopo 30 secondi o metà brano) con
  statistiche su 7 giorni, 30 giorni o un anno;
- **ripresa dell'ascolto**: coda e posizione vengono salvate sul server, quindi riaprendo
  Portyfy (anche da un altro dispositivo) si riparte da dove ci si era fermati.

## Testi delle canzoni

Il pulsante **Testo** (microfono) nella barra del player apre la vista testi del brano in
ascolto. Il testo viene cercato in quest'ordine:

1. testo scelto o modificato a mano in Portyfy;
2. file `.lrc` accanto al brano (stesso nome, es. `01 Canzone.lrc`);
3. testo incorporato nei tag del file (ID3 `USLT`/`SYLT`, Vorbis `LYRICS`, MP4 `©lyr`);
4. [LRCLIB](https://lrclib.net), database pubblico e gratuito di testi sincronizzati.

I testi sincronizzati scorrono durante l'ascolto: la riga corrente è evidenziata e **cliccando
una riga** il brano salta a quel punto. Se il testo è in anticipo o in ritardo si regola con
i pulsanti −/+ (salvato per brano). Dalla vista testi si può anche cercare un altro risultato
su LRCLIB, modificare il testo o **sincronizzarlo a tocchi** (premendo Invio all'inizio di ogni
riga durante l'ascolto).

Il testo viene cercato automaticamente a fine download; gli amministratori possono recuperare
in blocco i testi mancanti di tutta la libreria ("Recupera testi mancanti"). Con
`PORTYFY_LYRICS_SAVE_FILES=true` i testi scelti vengono salvati anche come file `.lrc`.

## Player e impostazioni

Dal pulsante **Impostazioni** (cursori) nella barra del player:

- **Crossfade** da 0 a 12 secondi e **precaricamento** del brano successivo, per ridurre le
  pause tra un brano e l'altro (non è un gapless perfetto: dipende anche dal formato, ad
  esempio l'MP3 aggiunge qualche millisecondo di silenzio).
- **Normalizzazione del volume (ReplayGain)** per brano o per album, con preamplificazione.
  Si usano i tag ReplayGain dei file (ID3, Vorbis/FLAC, Opus R128, MP4); per i brani che non
  li hanno gli amministratori possono avviare **"Analizza volume"**: ffmpeg misura la loudness
  (EBU R128) di ogni brano. I nuovi download vengono analizzati automaticamente.
- **Equalizzatore** a 10 bande con preset (Rock, Pop, Jazz, Voce, Bassi…).
- **Qualità dello streaming**: originale, normale (MP3 160 kbps) o bassa (96 kbps), utile su
  rete mobile. La transcodifica avviene sul server con ffmpeg e viene messa in cache
  (`PORTYFY_TRANSCODE_CACHE_MB`, 1 GB di default); i file già leggeri sono inviati così come
  sono.
- **Radio automatica**: quando la coda finisce continua con brani simili (stesso artista,
  genere o periodo). Una radio si avvia anche dal menu **⋯** di un brano, dalla pagina di un
  album o di un artista.
- **Tema** scuro, chiaro o come il sistema, e **colori dinamici** presi dalle copertine.

Le impostazioni sono salvate nel browser (ogni dispositivo ha le sue). Con <kbd>?</kbd> si
apre l'elenco delle **scorciatoie da tastiera**: spazio, frecce per seek e volume, Maiusc +
frecce per cambiare brano, `L` mi piace, `Q` coda, `T` testo, `/` cerca…

Equalizzatore, crossfade e normalizzazione usano la Web Audio API: l'audio deve arrivare
dallo stesso indirizzo dell'app (è così sia con Docker sia con il server di sviluppo Vite).

### Smartphone e PWA

Su schermi piccoli l'interfaccia passa a una barra di navigazione in basso, un mini player e
una schermata "In riproduzione" a tutto schermo. Portyfy è una **PWA**: dal browser si può
installare come app ("Aggiungi a schermata Home"). L'installazione richiede HTTPS, come già
il login con Kanidm.

### Modifica dei metadati

Gli amministratori possono correggere titolo, artista, album, numero di traccia, anno e
genere di un brano (menu **⋯** → "Modifica informazioni") o di un intero album (matita nella
pagina dell'album, dove si può anche cambiare la copertina). Le modifiche vengono **scritte
nei tag dei file** (MP3, FLAC, OGG, M4A…), quindi restano anche fuori da Portyfy; la
copertina viene incorporata in MP3, FLAC e M4A.

## Autenticazione

| `PORTYFY_AUTH_MODE` | Comportamento |
|---|---|
| `mock` (default) | Pagina di login con utenti fittizi (`PORTYFY_MOCK_USERS`). Stessi claim e stesso provisioning del flusso reale. |
| `kanidm` | OpenID Connect, Authorization Code + PKCE (S256), verso Kanidm. |

Gli utenti vengono creati al primo accesso. I ruoli arrivano dai gruppi Kanidm:

- `portyfy_users` → può accedere e ascoltare
- `portyfy_admins` → in più: scansione libreria e download da YouTube

### Configurazione Kanidm

```sh
kanidm group create portyfy_users
kanidm group create portyfy_admins
kanidm group add-members portyfy_users mario anna
kanidm group add-members portyfy_admins mario

kanidm system oauth2 create portyfy "Portyfy" https://portyfy.example.com
kanidm system oauth2 add-redirect-url portyfy https://portyfy.example.com/api/auth/callback
kanidm system oauth2 update-scope-map portyfy portyfy_users openid profile email groups
kanidm system oauth2 update-scope-map portyfy portyfy_admins openid profile email groups
kanidm system oauth2 show-basic-secret portyfy
```

Poi in `.env`:

```sh
PORTYFY_AUTH_MODE=kanidm
PORTYFY_PUBLIC_URL=https://portyfy.example.com
PORTYFY_COOKIE_SECURE=true
PORTYFY_KANIDM_URL=https://idm.example.com
PORTYFY_KANIDM_CLIENT_ID=portyfy
PORTYFY_KANIDM_CLIENT_SECRET=<segreto mostrato da show-basic-secret>
```

Portyfy va esposto in HTTPS tramite un reverse proxy (Caddy, Traefik, nginx) che inoltri
`X-Forwarded-Proto`: esempi di configurazione in [docs/installazione.md](docs/installazione.md).

## Amministrazione

La pagina **Stato** (solo amministratori) mostra versioni di Portyfy, yt-dlp e ffmpeg,
spazio su disco, attività in corso e i **backup del database**, che si possono creare e
scaricare. Il backup automatico è giornaliero (`PORTYFY_BACKUP_INTERVAL_HOURS`,
`PORTYFY_BACKUP_KEEP`, `PORTYFY_BACKUP_PATH`). Log in testo o JSON
(`PORTYFY_LOG_FORMAT=json`), con un `X-Request-ID` per ogni richiesta.

## Struttura

```
backend/app/
  auth/       login mock + Kanidm, provisioning utenti, dipendenze di autorizzazione
  library/    scansione incrementale della cartella musica, copertine
  downloader/ yt-dlp, pulizia metadati, tag ID3, coda dei download
  lyrics/     formato LRC, testi da file/tag, client LRCLIB, cache e priorità
  playlists/  regole delle playlist intelligenti, import/export M3U
  api/        API REST: libreria, streaming (HTTP Range), download, testi, playlist,
              dati personali (/api/me), amministrazione (/api/admin)
  ops/        backup, log, intestazioni di sicurezza, limite di richieste
charts/portyfy/ chart Helm
docs/           installazione in produzione
frontend/src/
  components/ player, coda, sidebar, liste brani, card
  pages/      home, cerca, brani, album, artisti, playlist, preferiti, cronologia,
              testi, scarica, login
  lib/        client API, store del player (zustand)
```
