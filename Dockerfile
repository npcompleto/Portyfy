FROM node:22-alpine AS frontend
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*
# yt-dlp usa un runtime JavaScript (Deno) per le verifiche di YouTube
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno
WORKDIR /app
COPY backend/pyproject.toml ./
COPY backend/app ./app
RUN pip install --no-cache-dir .
COPY --from=frontend /src/dist ./static

# utente senza privilegi; UID/GID modificabili (devono poter scrivere /music e /data)
ARG UID=1000
ARG GID=1000
RUN groupadd --gid "${GID}" portyfy \
    && useradd --uid "${UID}" --gid "${GID}" --home-dir /home/portyfy --create-home portyfy \
    && mkdir -p /music /data \
    && chown portyfy:portyfy /music /data

ENV PORTYFY_MUSIC_DIR=/music \
    PORTYFY_DATA_DIR=/data \
    PORTYFY_FRONTEND_DIST=/app/static \
    PYTHONUNBUFFERED=1 \
    XDG_CACHE_HOME=/tmp/.cache \
    DENO_DIR=/tmp/.cache/deno
# IP dei proxy di cui fidarsi per X-Forwarded-For (restringere se l'app è esposta direttamente)
ENV FORWARDED_ALLOW_IPS="*"
USER portyfy
VOLUME ["/music", "/data"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
