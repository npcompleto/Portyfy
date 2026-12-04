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

- [ ] Struttura monorepo `backend/` + `frontend/`, Docker Compose, `.env.example`
- [ ] Configurazione centralizzata (pydantic-settings): `AUTH_MODE`, `MUSIC_DIR`, `DATA_DIR`, URL Kanidm
- [ ] Schema DB iniziale: `users`, `artists`, `albums`, `tracks`, `playlists`, `lyrics`, `download_jobs`
- [ ] **Astrazione auth** (`AuthProvider` con implementazioni `MockAuthProvider` e `KanidmAuthProvider`)
- [ ] **Auth simulata locale**: pagina di login fittizia con scelta utente (es. `alice` admin, `bob` utente) che crea una sessione identica a quella reale (stessi claim: `sub`, `preferred_username`, `email`, `groups`)
- [ ] Lint/format (ruff, eslint, prettier), test (pytest, vitest), CI su GitHub Actions

**Risultato:** `docker compose up` → login simulato → pagina vuota protetta.

## Fase 1 — MVP: libreria e player

- [ ] Scansione della cartella musica (mp3, flac, m4a, ogg, opus) ed estrazione metadati con mutagen
- [ ] Estrazione copertine (incorporate o `cover.jpg`/`folder.jpg`) con generazione thumbnail
- [ ] Rescan incrementale (mtime) + watcher opzionale (watchdog) per nuovi file
- [ ] **Streaming audio con HTTP Range** (seek immediato, nessun caricamento completo)
- [ ] UI stile Spotify: sidebar, home, viste Brani / Album / Artisti, pagina album e artista
- [ ] **Player bar** persistente: play/pausa, avanti/indietro, seek, volume, shuffle, repeat
- [ ] **Coda di riproduzione** (aggiungi in coda, riproduci dopo, riordino drag&drop)
- [ ] Ricerca full-text (SQLite FTS5) su titolo, artista, album
- [ ] Media Session API (controlli da tastiera multimediale e lock screen)

**Risultato:** si ascolta la propria libreria dal browser.

## Fase 2 — Autenticazione Kanidm

- [ ] Client OAuth2/OIDC (Authlib) con **Authorization Code + PKCE (S256)** verso Kanidm
- [ ] Discovery: `https://<kanidm>/oauth2/openid/<client_id>/.well-known/openid-configuration`
- [ ] Verifica ID token (Kanidm firma in **ES256** di default), validazione `iss`/`aud`/`nonce`
- [ ] Sessione server-side con cookie `HttpOnly`, `Secure`, `SameSite=Lax`; refresh token
- [ ] Provisioning automatico utente al primo login (JIT) dai claim
- [ ] **Mappatura gruppi Kanidm → ruoli**: es. `portyfy_users` (ascolto), `portyfy_admins` (download, rescan, gestione)
- [ ] Logout (locale + revoca token)
- [ ] Guida di setup Kanidm, ad esempio:
  ```sh
  kanidm system oauth2 create portyfy "Portyfy" https://portyfy.example.lan
  kanidm system oauth2 add-redirect-url portyfy https://portyfy.example.lan/auth/callback
  kanidm group create portyfy_users
  kanidm system oauth2 update-scope-map portyfy portyfy_users openid profile email groups
  kanidm system oauth2 show-basic-secret portyfy
  ```
- [ ] Opzionale: profilo `docker compose --profile kanidm` con un'istanza Kanidm di test per provare il flusso reale in locale

**Risultato:** in produzione login via Kanidm, in locale `AUTH_MODE=mock` senza cambiare codice applicativo.

## Fase 3 — Download audio da YouTube (yt-dlp) ⭐

- [ ] Endpoint per incollare un URL (video singolo o **playlist**) o cercare direttamente (`ytsearch:`)
- [ ] Anteprima prima del download: titolo, durata, canale, thumbnail
- [ ] Estrazione audio con yt-dlp + ffmpeg (`bestaudio`, post-processor `FFmpegExtractAudio`); formato configurabile: **opus** / m4a / mp3
- [ ] **Coda di job in background** con stato persistito (`queued → downloading → converting → tagging → done/failed`)
- [ ] **Avanzamento in tempo reale** nella UI tramite Server-Sent Events (progress hook di yt-dlp)
- [ ] Pulizia metadati: parsing "Artista - Titolo", rimozione suffissi tipo "(Official Video)", modifica manuale prima del salvataggio
- [ ] Arricchimento opzionale tramite **MusicBrainz** (artista/album/anno corretti)
- [ ] Incorporamento copertina (thumbnail ritagliata quadrata) e tag; salvataggio in `MUSIC_DIR/Artista/Album/`
- [ ] Import automatico in libreria a fine download + recupero automatico del testo (Fase 4)
- [ ] De-duplicazione (stesso video ID già scaricato), retry, annullamento job
- [ ] Limiti: concorrenza massima, solo ruolo `portyfy_admins` (o permesso dedicato)
- [ ] Aggiornamento di yt-dlp facilitato (YouTube cambia spesso: comando/pulsante admin o immagine aggiornata)

> Nota: usare la funzione solo per contenuti che si ha il diritto di scaricare, nel rispetto dei termini di servizio di YouTube e del diritto d'autore.

## Fase 4 — Testi delle canzoni ⭐

- [ ] Risoluzione del testo con priorità configurabile:
  1. file `.lrc` accanto all'audio (stesso nome)
  2. tag incorporati (ID3 `USLT`/`SYLT`, Vorbis `LYRICS`)
  3. **LRCLIB** (`/api/get` per artista+titolo+album+durata, fallback `/api/search`)
- [ ] Supporto testi **sincronizzati (LRC)** e testi semplici
- [ ] Vista testi stile Spotify: riga corrente evidenziata, auto-scroll, **click su una riga = seek**
- [ ] Collegamento manuale: cerca su LRCLIB e scegli il risultato giusto, oppure incolla/modifica il testo
- [ ] Editor di sincronizzazione semplice (tap per marcare il tempo di ogni riga)
- [ ] Offset di sincronizzazione regolabile per brano (±ms)
- [ ] Cache nel DB e opzione per **scrivere il testo nei tag** o in un `.lrc`
- [ ] Job "recupera testi mancanti" per tutta la libreria

## Fase 5 — Funzioni personali e playlist

- [ ] Playlist per utente (crea, rinomina, riordina, copertina a mosaico automatica)
- [ ] "Brani che ti piacciono", artisti/album preferiti
- [ ] Cronologia di ascolto, "ascoltati di recente", statistiche (top brani/artisti)
- [ ] Import/export playlist M3U
- [ ] Playlist intelligenti (regole: genere, anno, mai ascoltati, più ascoltati)
- [ ] Ripresa della riproduzione (coda e posizione salvate per utente)

## Fase 6 — Esperienza avanzata

- [ ] PWA installabile, layout responsive/mobile
- [ ] Riproduzione gapless e crossfade (Web Audio API)
- [ ] Equalizzatore e normalizzazione volume (ReplayGain)
- [ ] Scorciatoie da tastiera, tema chiaro/scuro, colori dinamici dalla copertina
- [ ] Editor di metadati dalla UI (con scrittura nei tag)
- [ ] Radio/mix automatico basato su artista o genere
- [ ] Transcodifica al volo per client a bassa banda

## Fase 7 — Operatività

- [ ] Backup del DB e delle playlist
- [ ] Log strutturati, pagina di stato (job, spazio disco, versione yt-dlp)
- [ ] Hardening: rate limiting, CSP, controlli path traversal sullo streaming
- [ ] Documentazione completa di installazione e reverse proxy (Caddy/Traefik con HTTPS, richiesto da Kanidm)

---

## Ordine consigliato

```
Fase 0 → Fase 1 → Fase 3 → Fase 4 → Fase 2 → Fase 5 → Fase 6 → Fase 7
```

Grazie all'auth simulata si può sviluppare tutto in locale e collegare Kanidm più
avanti senza toccare il resto dell'applicazione. Download e testi vengono anticipati
perché sono le funzionalità chiave.

## Decisioni aperte

1. Stack: va bene Python/FastAPI + React, o preferisci altro (es. Node/TypeScript full-stack)?
2. Formato audio predefinito per i download: opus (qualità/spazio migliore), m4a o mp3 (massima compatibilità)?
3. Uso singolo utente o multiutente (famiglia/amici sul server Kanidm)?
4. Kanidm è già configurato con HTTPS e un dominio raggiungibile dall'app?
