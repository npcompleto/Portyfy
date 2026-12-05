# Portyfy — Roadmap

Web app in stile Spotify per ascoltare in locale la propria libreria musicale, con
autenticazione su **Kanidm** (simulata in sviluppo locale), download dell'audio da
YouTube tramite **yt-dlp** e collegamento dei **testi** delle canzoni.

---

## Stack proposto

| Livello | Scelta | Motivazione |
|---|---|---|
| Backend | **Python 3.12 + FastAPI** | yt-dlp e mutagen sono librerie Python: integrazione diretta, niente processi esterni da orchestrare |
| Database | **SQLite** (SQLAlchemy + Alembic) | Zero configurazione, perfetto per uso locale/self-hosted |
| Metadati audio | **mutagen** | Lettura/scrittura tag ID3, Vorbis, MP4 (titolo, artista, copertina, testi) |
| Download | **yt-dlp** + **ffmpeg** | `youtube-dl` è di fatto fermo; yt-dlp è il fork mantenuto, stessa API |
| Testi | **LRCLIB** (API pubblica, gratuita) + file `.lrc` locali + tag incorporati | LRCLIB fornisce testi *sincronizzati* (formato LRC) senza chiavi API |
| Frontend | **React + TypeScript + Vite**, Tailwind CSS, Zustand, TanStack Query | SPA reattiva; il player resta attivo durante la navigazione |
| Auth | **OIDC Authorization Code + PKCE** verso Kanidm; provider *mock* in locale | Kanidm richiede PKCE; stessa interfaccia per entrambi i provider |
| Deploy | **Docker Compose** | Un comando per avviare tutto (app + ffmpeg incluso nell'immagine) |

```
portyfy/
├── backend/          # FastAPI: api/, auth/, library/, downloader/, lyrics/, db/
├── frontend/         # React SPA
├── music/            # libreria musicale (volume montato)
├── docker-compose.yml
└── .env.example      # AUTH_MODE=mock|kanidm, KANIDM_URL, MUSIC_DIR, ...
```

---

## Fase 0 — Fondamenta

- [x] Struttura monorepo `backend/` + `frontend/`, Docker Compose, `.env.example`
- [x] Configurazione centralizzata (pydantic-settings): `AUTH_MODE`, `MUSIC_DIR`, `DATA_DIR`, URL Kanidm
- [x] Schema DB iniziale: `users`, `artists`, `albums`, `tracks` (playlist, testi e download arrivano con le rispettive fasi)
- [x] **Astrazione auth** (`AuthProvider` con implementazioni `MockAuthProvider` e `KanidmAuthProvider`)
- [x] **Auth simulata locale**: pagina di login fittizia con scelta utente (es. `alice` admin, `bob` utente) che crea una sessione identica a quella reale (stessi claim: `sub`, `preferred_username`, `email`, `groups`)
- [x] Lint/format (ruff, eslint, prettier), test (pytest, vitest), CI su GitHub Actions

**Risultato:** `docker compose up` → login simulato → pagina vuota protetta.

## Fase 1 — MVP: libreria e player

- [x] Scansione della cartella musica (mp3, flac, m4a, ogg, opus) ed estrazione metadati con mutagen
- [x] Estrazione copertine (incorporate o `cover.jpg`/`folder.jpg`) con generazione thumbnail
- [x] Rescan incrementale (mtime/dimensione), avviabile dagli admin
- [ ] Watcher opzionale (watchdog) per rilevare subito i nuovi file
- [x] **Streaming audio con HTTP Range** (seek immediato, nessun caricamento completo)
- [x] UI stile Spotify: sidebar, home, viste Brani / Album / Artisti, pagina album e artista
- [x] **Player bar** persistente: play/pausa, avanti/indietro, seek, volume, shuffle, repeat
- [x] **Coda di riproduzione** (aggiungi in coda, riproduci dopo, riordino drag&drop)
- [x] Ricerca su titolo, artista, album (tutte le parole, LIKE)
- [ ] Ricerca full-text SQLite FTS5 (tolleranza accenti/ranking) se la libreria cresce
- [x] Media Session API (controlli da tastiera multimediale e lock screen)

**Risultato:** si ascolta la propria libreria dal browser.

## Fase 2 — Autenticazione Kanidm

- [x] Client OAuth2/OIDC (Authlib) con **Authorization Code + PKCE (S256)** verso Kanidm
- [x] Discovery: `https://<kanidm>/oauth2/openid/<client_id>/.well-known/openid-configuration`
- [x] Verifica ID token (Kanidm firma in **ES256** di default), validazione `iss`/`aud`/`nonce`
- [x] Sessione con cookie firmato `HttpOnly`, `Secure`, `SameSite=Lax`
- [ ] Refresh token / revoca alla scadenza
- [x] Provisioning automatico utente al primo login (JIT) dai claim
- [x] **Mappatura gruppi Kanidm → ruoli**: es. `portyfy_users` (ascolto), `portyfy_admins` (download, rescan, gestione)
- [ ] Logout (locale + revoca token)
- [x] Guida di setup Kanidm, ad esempio:
  ```sh
  kanidm system oauth2 create portyfy "Portyfy" https://portyfy.example.lan
  kanidm system oauth2 add-redirect-url portyfy https://portyfy.example.lan/api/auth/callback
  kanidm group create portyfy_users
  kanidm system oauth2 update-scope-map portyfy portyfy_users openid profile email groups
  kanidm system oauth2 show-basic-secret portyfy
  ```
- [ ] Opzionale: profilo `docker compose --profile kanidm` con un'istanza Kanidm di test per provare il flusso reale in locale

**Risultato:** in produzione login via Kanidm, in locale `AUTH_MODE=mock` senza cambiare codice applicativo.

## Fase 3 — Download audio da YouTube (yt-dlp) ⭐

- [x] Endpoint per incollare un URL (video singolo o **playlist**) o cercare direttamente (`ytsearch:`)
- [x] Anteprima prima del download: titolo, durata, canale, thumbnail
- [x] Estrazione audio con yt-dlp + ffmpeg (`bestaudio`, post-processor `FFmpegExtractAudio`) in **MP3** (predefinito, configurabile)
- [x] **Coda di job in background** con stato persistito (`queued → downloading → converting → tagging → done/failed`)
- [x] **Avanzamento in tempo reale** nella UI tramite Server-Sent Events (progress hook di yt-dlp)
- [x] Pulizia metadati: parsing "Artista - Titolo", rimozione suffissi tipo "(Official Video)", modifica manuale prima del salvataggio
- [ ] Arricchimento opzionale tramite **MusicBrainz** (artista/album/anno corretti)
- [x] Incorporamento copertina (thumbnail ritagliata quadrata) e tag; salvataggio in `MUSIC_DIR/Artista/Album/`
- [x] Import automatico in libreria a fine download
- [x] Recupero automatico del testo a fine download (Fase 4)
- [x] De-duplicazione (stesso video ID già scaricato), retry, annullamento job
- [x] Limiti: concorrenza massima, solo ruolo `portyfy_admins` (o permesso dedicato)
- [x] Versione di yt-dlp visibile nella pagina; aggiornamento ricostruendo l'immagine Docker
- [x] Ripresa automatica dei download interrotti da un riavvio

> Nota: usare la funzione solo per contenuti che si ha il diritto di scaricare, nel rispetto dei termini di servizio di YouTube e del diritto d'autore.

## Fase 4 — Testi delle canzoni ⭐

- [x] Risoluzione del testo con priorità configurabile:
  1. file `.lrc` accanto all'audio (stesso nome)
  2. tag incorporati (ID3 `USLT`/`SYLT`, Vorbis `LYRICS`)
  3. **LRCLIB** (`/api/get` per artista+titolo+album+durata, fallback `/api/search`)
- [x] Supporto testi **sincronizzati (LRC)** e testi semplici
- [x] Vista testi stile Spotify: riga corrente evidenziata, auto-scroll, **click su una riga = seek**
- [x] Collegamento manuale: cerca su LRCLIB e scegli il risultato giusto, oppure incolla/modifica il testo
- [x] Editor di sincronizzazione semplice (tap per marcare il tempo di ogni riga)
- [x] Offset di sincronizzazione regolabile per brano (±ms)
- [x] Cache nel DB (anche dei "non trovato", ritentati dopo 7 giorni) e opzione per scrivere un file `.lrc` accanto al brano
- [ ] Scrittura del testo nei tag del file (USLT/SYLT)
- [x] Job "recupera testi mancanti" per tutta la libreria

## Fase 5 — Funzioni personali e playlist

- [x] Playlist per utente (crea, rinomina, riordina, copertina a mosaico automatica)
- [x] "Brani che ti piacciono", artisti/album preferiti
- [x] Cronologia di ascolto, "ascoltati di recente", statistiche (top brani/artisti)
- [x] Import/export playlist M3U
- [x] Playlist intelligenti (regole: genere, anno, mai ascoltati, più ascoltati)
- [x] Ripresa della riproduzione (coda e posizione salvate per utente)
- [ ] Playlist condivise con gli altri membri della famiglia (oggi ogni playlist è privata)

## Fase 6 — Esperienza avanzata

- [x] PWA installabile (manifest, service worker, icone), layout responsive/mobile con barra
      di navigazione, mini player e schermata "In riproduzione"
- [x] Crossfade (0–12 s, curva a potenza costante) e precaricamento del brano successivo
      con due elementi audio e Web Audio API
- [ ] Gapless "perfetto" campione per campione (decodifica in AudioBuffer, gestione del
      padding degli MP3): oggi le pause sono solo ridotte dal precaricamento
- [x] Equalizzatore a 10 bande con preset
- [x] Normalizzazione volume: tag ReplayGain/R128 dei file, analisi EBU R128 con ffmpeg per
      i brani senza tag (job admin e dopo ogni download), modalità brano/album, preamp,
      protezione dal clipping
- [x] Scorciatoie da tastiera (con aiuto `?`), tema chiaro/scuro/sistema, colori dinamici
      dalla copertina
- [x] Editor di metadati dalla UI (brano e album, con scrittura nei tag e cambio copertina)
- [x] Radio/mix automatico basato su brano, artista o genere; radio automatica a fine coda
- [x] Transcodifica al volo (MP3 160/96 kbps) con cache LRU su disco
- [x] Migrazione automatica dello schema (nuove colonne) per i database esistenti

## Fase 7 — Operatività

- [x] Backup automatico e manuale del database (che contiene anche le playlist), con
      rotazione, verifica di integrità, download dalla pagina di stato
- [x] Log strutturati (testo o JSON, `X-Request-ID`), pagina di stato (versioni, job,
      spazio disco, backup)
- [x] Hardening: limite di richieste, CSP e intestazioni di sicurezza, test contro il path
      traversal, immagine non root
- [x] Documentazione di installazione: reverse proxy (Caddy, Traefik, nginx), Kubernetes,
      backup/ripristino, aggiornamenti
- [x] Chart Helm (validato in CI) e pubblicazione di immagine e chart su GHCR

---

## Possibili sviluppi futuri

Le voci non spuntate nelle fasi precedenti restano idee per il futuro: watcher della
cartella musicale, ricerca FTS5, refresh/revoca dei token Kanidm, istanza Kanidm di prova
in Docker Compose, arricchimento MusicBrainz, scrittura dei testi nei tag, playlist
condivise in famiglia, gapless campione per campione.

## Ordine consigliato

```
Fase 0 → Fase 1 → Fase 3 → Fase 4 → Fase 2 → Fase 5 → Fase 6 → Fase 7
```

Grazie all'auth simulata si può sviluppare tutto in locale e collegare Kanidm più
avanti senza toccare il resto dell'applicazione. Download e testi vengono anticipati
perché sono le funzionalità chiave.

## Decisioni prese

1. Stack: **Python/FastAPI + React** ✅
2. Formato audio predefinito per i download: **MP3** (VBR alta qualità, `-q:a 0`) ✅
3. **Multiutente** (famiglia): playlist, preferiti e cronologia separati per utente; un ruolo admin per download e gestione ✅
4. Kanidm già disponibile in **HTTPS** → redirect URI: `https://<portyfy>/api/auth/callback` ✅
