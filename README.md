# Portyfy

Web app musicale self-hosted in stile Spotify, pensata per la famiglia: ognuno accede con il
proprio account **Kanidm**, la musica resta sul tuo server.

Stato: **Fase 0 + Fase 1** della [roadmap](ROADMAP.md) (libreria, player, coda, ricerca,
autenticazione simulata e Kanidm). In arrivo: download da YouTube (yt-dlp → MP3) e testi.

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

## Autenticazione

| `PORTYFY_AUTH_MODE` | Comportamento |
|---|---|
| `mock` (default) | Pagina di login con utenti fittizi (`PORTYFY_MOCK_USERS`). Stessi claim e stesso provisioning del flusso reale. |
| `kanidm` | OpenID Connect, Authorization Code + PKCE (S256), verso Kanidm. |

Gli utenti vengono creati al primo accesso. I ruoli arrivano dai gruppi Kanidm:

- `portyfy_users` → può accedere e ascoltare
- `portyfy_admins` → in più: scansione libreria (e in futuro download)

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
`X-Forwarded-Proto`.

## Struttura

```
backend/app/
  auth/       login mock + Kanidm, provisioning utenti, dipendenze di autorizzazione
  library/    scansione incrementale della cartella musica, copertine
  api/        API REST: brani, album, artisti, ricerca, streaming (HTTP Range)
frontend/src/
  components/ player, coda, sidebar, liste brani, card
  pages/      home, cerca, brani, album, artisti, login
  lib/        client API, store del player (zustand)
```
