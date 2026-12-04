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

ENV PORTYFY_MUSIC_DIR=/music \
    PORTYFY_DATA_DIR=/data \
    PORTYFY_FRONTEND_DIST=/app/static
VOLUME ["/music", "/data"]
EXPOSE 8000
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
