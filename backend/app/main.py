import logging
import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from starlette.middleware.sessions import SessionMiddleware

from . import __version__
from .api.admin import router as admin_router
from .api.downloads import router as downloads_router
from .api.library import router as library_router
from .api.lyrics import router as lyrics_router
from .api.me import router as me_router
from .api.playlists import router as playlists_router
from .auth.routes import build_oauth
from .auth.routes import router as auth_router
from .config import Settings, get_settings
from .db import make_engine, make_session_factory
from .downloader.backend import DownloaderBackend, YtDlpBackend
from .downloader.manager import DownloadManager
from .library.loudness import LoudnessAnalyzer
from .library.scanner import LibraryScanner
from .library.transcode import Transcoder
from .lyrics.lrclib import LrcLibClient, LyricsProvider
from .lyrics.service import LyricsService
from .ops.backup import BackupManager
from .ops.logging_setup import RequestLogMiddleware, configure_logging
from .ops.security import RateLimiter, SecurityHeadersMiddleware, security_headers

log = logging.getLogger("portyfy")


def create_app(
    settings: Settings | None = None,
    downloader: DownloaderBackend | None = None,
    lyrics_provider: LyricsProvider | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, settings.log_format)
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.covers_dir.mkdir(parents=True, exist_ok=True)
    settings.music_dir.mkdir(parents=True, exist_ok=True)

    engine = make_engine(settings.database_url)
    session_factory = make_session_factory(engine)
    scanner = LibraryScanner(session_factory, settings.music_dir, settings.covers_dir)
    lyrics = LyricsService(
        session_factory, settings, lyrics_provider or LrcLibClient(settings.lrclib_url)
    )
    loudness = LoudnessAnalyzer(session_factory, settings.music_dir)
    transcoder = Transcoder(settings.transcode_dir, settings.transcode_cache_mb)
    backups = BackupManager(
        settings.data_dir / "portyfy.db",
        settings.backup_dir,
        settings.backup_keep,
        settings.backup_interval_hours,
    )

    def after_download(track_id: int) -> None:
        if settings.loudness_analyze_after_download:
            try:
                loudness.analyze_track(track_id)
            except Exception:
                log.warning("Analisi del volume fallita per %s", track_id, exc_info=True)
        if settings.lyrics_fetch_after_download:
            lyrics.fetch_for_track(track_id)

    downloads = DownloadManager(
        session_factory,
        settings,
        scanner,
        downloader or YtDlpBackend(settings),
        on_imported=after_download,
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        log.info(
            "Portyfy %s avviato (auth=%s, musica=%s)",
            __version__,
            settings.auth_mode,
            settings.music_dir,
        )
        if settings.scan_on_startup:
            scanner.start_background()
        downloads.start()
        backups.start()
        yield
        backups.stop()
        downloads.shutdown()
        engine.dispose()

    app = FastAPI(title="Portyfy", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.state.session_factory = session_factory
    app.state.scanner = scanner
    app.state.downloads = downloads
    app.state.lyrics = lyrics
    app.state.loudness = loudness
    app.state.transcoder = transcoder
    app.state.backups = backups
    app.state.rate_limiter = RateLimiter()
    app.state.oauth = build_oauth(settings)

    app.add_middleware(
        SessionMiddleware,
        secret_key=settings.resolved_secret_key(),
        session_cookie="portyfy_session",
        max_age=settings.session_max_age,
        same_site="lax",
        https_only=settings.cookie_secure,
    )

    app.include_router(auth_router)
    app.include_router(library_router)
    app.include_router(downloads_router)
    app.include_router(lyrics_router)
    app.include_router(me_router)
    app.include_router(playlists_router)
    app.include_router(admin_router)

    # middleware: l'ultimo aggiunto è il più esterno
    if settings.security_headers:
        app.add_middleware(
            SecurityHeadersMiddleware,
            headers=security_headers(settings.public_url.startswith("https://")),
        )
    app.add_middleware(RequestLogMiddleware, enabled=settings.log_requests)

    @app.get("/api/health", tags=["system"])
    def health():
        return {"status": "ok", "version": __version__}

    if settings.frontend_dist and settings.frontend_dist.is_dir():
        _mount_frontend(app, settings.frontend_dist.resolve())

    return app


def _mount_frontend(app: FastAPI, dist: Path) -> None:
    """Serve la SPA compilata; le rotte sconosciute ricadono su index.html."""
    index = dist / "index.html"
    mimetypes.add_type("application/manifest+json", ".webmanifest")
    # file che devono aggiornarsi subito (il service worker e il manifest della PWA)
    no_cache = {"sw.js", "manifest.webmanifest"}

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(404)
        candidate = (dist / full_path).resolve()
        if full_path and candidate.is_relative_to(dist) and candidate.is_file():
            headers = {"Cache-Control": "no-cache"} if full_path in no_cache else None
            return FileResponse(candidate, headers=headers)
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
