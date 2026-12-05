"""Intestazioni di sicurezza e limitazione delle richieste."""

import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status


def security_headers(public_https: bool) -> list[tuple[bytes, bytes]]:
    csp = "; ".join(
        [
            "default-src 'self'",
            "script-src 'self'",
            # React imposta stili inline (colori dinamici, barre di avanzamento)
            "style-src 'self' 'unsafe-inline'",
            # anteprime di YouTube nella pagina dei download, copertine scelte in locale
            "img-src 'self' data: blob: https:",
            "media-src 'self' blob:",
            "connect-src 'self'",
            "font-src 'self' data:",
            "worker-src 'self'",
            "manifest-src 'self'",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'none'",
        ]
    )
    headers = {
        "content-security-policy": csp,
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "same-origin",
        "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
        "cross-origin-opener-policy": "same-origin",
    }
    if public_https:
        headers["strict-transport-security"] = "max-age=31536000"
    return [(k.encode(), v.encode()) for k, v in headers.items()]


class SecurityHeadersMiddleware:
    def __init__(self, app, headers: list[tuple[bytes, bytes]]):
        self.app = app
        self.headers = headers
        self.names = {k for k, _ in headers}

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def send_wrapper(message):
            if message["type"] == "http.response.start":
                existing = [h for h in message.get("headers", []) if h[0].lower() not in self.names]
                message["headers"] = existing + self.headers
            await send(message)

        await self.app(scope, receive, send_wrapper)


class RateLimiter:
    """Finestra scorrevole in memoria (un solo processo: va bene per Portyfy)."""

    def __init__(self):
        self._hits: defaultdict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window: float = 60.0) -> float | None:
        """None se la richiesta è ammessa, altrimenti i secondi da attendere."""
        if limit <= 0:
            return None
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and hits[0] <= now - window:
                hits.popleft()
            if len(hits) >= limit:
                return max(0.1, hits[0] + window - now)
            hits.append(now)
            if len(self._hits) > 10_000:  # pulizia delle chiavi inattive
                for k in [k for k, v in self._hits.items() if not v]:
                    del self._hits[k]
            return None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


def rate_limit(bucket: str, setting: str):
    """Dipendenza FastAPI: limita le richieste per IP (`setting` = nome del limite)."""

    def dependency(request: Request) -> None:
        limiter: RateLimiter = request.app.state.rate_limiter
        limit = getattr(request.app.state.settings, setting)
        client = request.client.host if request.client else "?"
        wait = limiter.check(f"{bucket}:{client}", limit)
        if wait is not None:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Troppe richieste, riprova tra poco",
                headers={"Retry-After": str(int(wait) + 1)},
            )

    return dependency
