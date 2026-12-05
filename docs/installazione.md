# Installazione in produzione

Questa guida copre tre modi di installare Portyfy: **Docker Compose** dietro un reverse
proxy, **Kubernetes con Helm** e, in fondo, backup, ripristino e aggiornamenti.

Prerequisiti comuni:

- un nome DNS (es. `portyfy.example.com`) e **HTTPS**: Kanidm lo richiede per il login, il
  browser per installare la PWA;
- Kanidm configurato come nel [README](../README.md#configurazione-kanidm);
- la cartella della musica, scrivibile dall'utente con cui gira Portyfy (UID 1000 di
  default): serve per i download e per la modifica dei tag.

## 1. Docker Compose

```sh
git clone https://github.com/npcompleto/portyfy.git && cd portyfy
cp .env.example .env
mkdir -p music data
```

In `.env` almeno:

```sh
PORTYFY_AUTH_MODE=kanidm
PORTYFY_PUBLIC_URL=https://portyfy.example.com
PORTYFY_COOKIE_SECURE=true
PORTYFY_KANIDM_URL=https://idm.example.com
PORTYFY_KANIDM_CLIENT_ID=portyfy
PORTYFY_KANIDM_CLIENT_SECRET=...
PORTYFY_LOG_FORMAT=json        # opzionale: log JSON per Loki/Elasticsearch
```

Il container gira come utente non privilegiato. Se le cartelle appartengono a un altro
utente, indica UID e GID (`id -u`, `id -g`):

```sh
echo "PUID=$(id -u)" >> .env && echo "PGID=$(id -g)" >> .env   # letti da docker compose
docker compose up -d --build
```

Al posto della build locale si può usare l'immagine pubblicata dalla CI:
`PORTYFY_IMAGE=ghcr.io/npcompleto/portyfy:1.0.0 docker compose up -d`.

Con il reverse proxy sulla stessa macchina conviene pubblicare la porta solo in locale
(`"127.0.0.1:8000:8000"` in `docker-compose.yml`) e restringere i proxy fidati per
`X-Forwarded-For`, usati dal limite di richieste: `FORWARDED_ALLOW_IPS=127.0.0.1` (o l'IP
della rete Docker del proxy).

### Reverse proxy

Requisiti per qualsiasi proxy:

- inoltrare `Host`, `X-Forwarded-For` e `X-Forwarded-Proto`;
- **niente buffering** su `/api/downloads/events` (avanzamento dei download in tempo reale,
  Server-Sent Events). Portyfy invia già `X-Accel-Buffering: no`, che nginx rispetta;
- corpo delle richieste fino a 16 MB (caricamento delle copertine);
- non serve altro per lo streaming: le richieste HTTP Range passano così come sono.

**Caddy** (HTTPS automatico):

```caddyfile
portyfy.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:8000 {
        flush_interval -1
    }
    request_body {
        max_size 16MB
    }
}
```

**Traefik** (etichette Docker, con un entrypoint `websecure` e un resolver `le`):

```yaml
services:
  portyfy:
    labels:
      - traefik.enable=true
      - traefik.http.routers.portyfy.rule=Host(`portyfy.example.com`)
      - traefik.http.routers.portyfy.entrypoints=websecure
      - traefik.http.routers.portyfy.tls.certresolver=le
      - traefik.http.services.portyfy.loadbalancer.server.port=8000
```

Traefik non bufferizza le risposte e le SSE funzionano senza altre opzioni.

**nginx**:

```nginx
server {
    listen 443 ssl http2;
    server_name portyfy.example.com;
    ssl_certificate     /etc/letsencrypt/live/portyfy.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/portyfy.example.com/privkey.pem;

    client_max_body_size 16m;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 1h;   # SSE dei download
    }
}
```

## 2. Kubernetes con Helm

Il chart è in [`charts/portyfy`](../charts/portyfy); con un tag `v*` la CI lo pubblica anche
come artefatto OCI (`oci://ghcr.io/npcompleto/charts/portyfy`).

Vincoli dell'architettura (già impostati dal chart):

- **una sola replica** e strategia `Recreate`: database SQLite e coda dei download vivono
  nel processo;
- il volume dei **dati** (`/data`, database) su **storage a blocchi RWO**, mai NFS: SQLite in
  modalità WAL non funziona correttamente su file system di rete;
- la **musica** può stare su NFS, su un PVC esistente o su una cartella del nodo.

### Passi

1. **Segreti** (consigliato: crearli fuori dal chart, ad esempio con Sealed Secrets o
   External Secrets):

   ```sh
   kubectl create namespace portyfy
   kubectl -n portyfy create secret generic portyfy-secrets \
     --from-literal=PORTYFY_SECRET_KEY="$(openssl rand -base64 36)" \
     --from-literal=PORTYFY_KANIDM_CLIENT_SECRET='<show-basic-secret>'
   ```

2. **Valori** (`values-prod.yaml`):

   ```yaml
   publicUrl: https://portyfy.example.com
   auth:
     kanidm:
       url: https://idm.example.com
       clientId: portyfy
   secret:
     existingSecret: portyfy-secrets
   ingress:
     className: nginx
     host: portyfy.example.com
     annotations:
       cert-manager.io/cluster-issuer: letsencrypt
       nginx.ingress.kubernetes.io/proxy-body-size: "16m"
       nginx.ingress.kubernetes.io/proxy-buffering: "off"
       nginx.ingress.kubernetes.io/proxy-read-timeout: "3600"
   persistence:
     data:
       storageClass: longhorn     # o local-path, ceph-rbd…
       size: 5Gi
     music:
       nfs:
         server: nas.lan
         path: /volume1/music
     backup:
       enabled: true              # backup del database su un volume separato
       nfs:
         server: nas.lan
         path: /volume1/backup/portyfy
   podSecurityContext:
     runAsUser: 1000              # proprietario dei file musicali
     runAsGroup: 1000
     fsGroup: 1000
   networkPolicy:
     enabled: true
   ```

   Con **Traefik** al posto di ingress-nginx basta `ingress.className: traefik` e togliere
   le annotazioni `nginx.ingress.kubernetes.io/*`.

   Se il certificato di Kanidm è firmato da una **CA privata**:

   ```sh
   kubectl -n portyfy create configmap kanidm-ca --from-file=ca.crt=./ca.pem
   ```

   e `auth.caBundle.configMap: kanidm-ca`: il chart unisce la CA ai certificati pubblici
   (YouTube e LRCLIB restano raggiungibili).

3. **Installazione e verifica**:

   ```sh
   helm upgrade --install portyfy ./charts/portyfy -n portyfy -f values-prod.yaml
   helm test portyfy -n portyfy
   kubectl -n portyfy logs deploy/portyfy -f
   ```

4. **Kanidm**: la redirect URI deve essere esattamente
   `https://portyfy.example.com/api/auth/callback` (il chart la ricorda nelle note
   dell'installazione).

Note:

- i PVC creati dal chart hanno `helm.sh/resource-policy: keep`: un `helm uninstall` non
  cancella database né musica;
- con NFS l'opzione `fsGroup` non cambia i permessi: il server NFS deve consentire la
  scrittura all'UID scelto;
- gestione GitOps: il chart funziona così com'è con Argo CD o Flux (HelmRelease).

## 3. Backup e ripristino

Il **database** (`data/portyfy.db`) contiene utenti, playlist, preferiti, cronologia, testi
e impostazioni dei brani. Portyfy ne fa un **backup automatico** ogni
`PORTYFY_BACKUP_INTERVAL_HOURS` ore (24) e conserva gli ultimi `PORTYFY_BACKUP_KEEP` (7).
Il backup usa l'API di SQLite, quindi è coerente anche ad app accesa, e viene verificato.
Dalla pagina **Stato** (menu degli amministratori) si crea un backup al volo e si scaricano
quelli esistenti.

Di default i backup finiscono in `data/backups`, sullo stesso disco del database: per un
vero backup indica un altro disco con `PORTYFY_BACKUP_PATH` (in Helm:
`persistence.backup.enabled`) o copia periodicamente quella cartella altrove.

La **musica** va salvata a parte (di solito è già sul NAS). Copertine e cache di
transcodifica si ricreano da sole e si possono escludere.

Ripristino:

```sh
docker compose stop                     # oppure: kubectl scale deploy/portyfy --replicas=0
cp backups/portyfy-20261205-031700-000000.db data/portyfy.db
rm -f data/portyfy.db-wal data/portyfy.db-shm
docker compose start                    # oppure: --replicas=1
```

## 4. Aggiornamenti

- **Docker Compose**: `git pull && docker compose up -d --build` (oppure aggiorna il tag in
  `PORTYFY_IMAGE`). **Helm**: aggiorna `image.tag` o la versione del chart e rilancia
  `helm upgrade`.
- Lo schema del database si aggiorna da solo all'avvio (nuove colonne). Fai comunque un
  backup dalla pagina Stato prima di un aggiornamento importante.
- **yt-dlp** va tenuto aggiornato, perché YouTube cambia spesso: la CI ricostruisce
  l'immagine ogni settimana. La versione in uso si vede nella pagina Stato e in quella dei
  download.
- Aggiornando da una versione precedente alla 1.0 con Docker Compose: il container non gira
  più come root, quindi le cartelle create in passato possono appartenere a root.
  Sistemale una volta con `sudo chown -R 1000:1000 music data` (o con i tuoi `PUID`/`PGID`).

## 5. Monitoraggio

- `GET /api/health` restituisce `{"status": "ok", "version": ...}`, usato da healthcheck
  Docker e probe Kubernetes.
- Log: una riga per richiesta (metodo, percorso, stato, durata, `request_id`) più gli
  eventi dell'applicazione. Con `PORTYFY_LOG_FORMAT=json` sono righe JSON pronte per
  Loki/Elasticsearch. Ogni risposta ha l'intestazione `X-Request-ID`, che si ritrova nei log.
- La pagina **Stato** mostra versioni, spazio libero, dimensione del database e della
  cache, attività in corso e backup.

## 6. Sicurezza

- Intestazioni di sicurezza attive di default (`PORTYFY_SECURITY_HEADERS`):
  Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, HSTS quando
  `PORTYFY_PUBLIC_URL` è in https.
- Limite di richieste per IP: login (`PORTYFY_RATE_LIMIT_AUTH`, 20/min), ricerche su YouTube
  e LRCLIB (`PORTYFY_RATE_LIMIT_EXPENSIVE`, 60/min).
- Lo streaming e le copertine servono solo file dentro le cartelle configurate (controllo
  contro il path traversal).
- Il container gira senza privilegi; in Kubernetes anche con file system in sola lettura,
  senza capability e con profilo seccomp `RuntimeDefault`.
