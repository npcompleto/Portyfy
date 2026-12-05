"""Amministrazione: pagina di stato e backup."""

import functools
import platform
import shutil
import subprocess
import time
from dataclasses import asdict
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import __version__
from ..auth.deps import require_admin
from ..db import get_db
from ..downloader.manager import ACTIVE
from ..models import Album, Artist, DownloadJob, Lyrics, Playlist, Track, User
from ..ops.backup import BackupManager

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])

STARTED = time.time()


@functools.cache
def ffmpeg_version() -> str | None:
    if shutil.which("ffmpeg") is None:
        return None
    try:
        out = subprocess.run(
            ["ffmpeg", "-hide_banner", "-version"], capture_output=True, text=True, timeout=5
        ).stdout
    except (OSError, subprocess.TimeoutExpired):
        return None
    first = out.splitlines()[0] if out else ""
    return first.split(" ")[2] if first.startswith("ffmpeg version") else first or None


def _disk(path: Path) -> dict | None:
    try:
        u = shutil.disk_usage(path)
    except OSError:
        return None
    return {"path": str(path), "total": u.total, "used": u.used, "free": u.free}


def _dir_size(path: Path) -> int:
    if not path.is_dir():
        return 0
    return sum(f.stat().st_size for f in path.rglob("*") if f.is_file())


def _file_size(path: Path) -> int:
    return path.stat().st_size if path.is_file() else 0


@router.get("/status")
def system_status(request: Request, db: Session = Depends(get_db)):
    st = request.app.state
    s = st.settings
    db_file = s.data_dir / "portyfy.db"
    try:
        ytdlp = st.downloads.backend.version()
    except Exception:
        ytdlp = None
    count = lambda model: db.scalar(select(func.count()).select_from(model)) or 0  # noqa: E731
    jobs = dict(
        db.execute(select(DownloadJob.status, func.count()).group_by(DownloadJob.status)).all()
    )
    backups = st.backups.list()
    return {
        "version": __version__,
        "python": platform.python_version(),
        "ytdlp": ytdlp,
        "ffmpeg": ffmpeg_version(),
        "auth_mode": s.auth_mode,
        "uptime_seconds": int(time.time() - STARTED),
        "storage": {
            "music": _disk(s.music_dir),
            "data": _disk(s.data_dir),
            "database_bytes": _file_size(db_file) + _file_size(db_file.with_name("portyfy.db-wal")),
            "covers_bytes": _dir_size(s.covers_dir),
            "transcode_cache_bytes": _dir_size(s.transcode_dir),
            "transcode_cache_limit_bytes": s.transcode_cache_mb * 1024 * 1024,
            "backups_bytes": sum(b.size for b in backups),
        },
        "library": {
            "tracks": count(Track),
            "albums": count(Album),
            "artists": count(Artist),
            "users": count(User),
            "playlists": count(Playlist),
            "lyrics": db.scalar(
                select(func.count()).select_from(Lyrics).where(Lyrics.source != "none")
            )
            or 0,
            "duration_seconds": round(db.scalar(select(func.sum(Track.duration))) or 0),
        },
        "jobs": {
            "scan": st.scanner.status(),
            "downloads": {
                "active": sum(n for k, n in jobs.items() if k in ACTIVE),
                "by_status": jobs,
            },
            "lyrics": st.lyrics.bulk_status(),
            "loudness": st.loudness.status_dict(),
        },
        "backups": {
            "interval_hours": s.backup_interval_hours,
            "keep": s.backup_keep,
            "latest": asdict(backups[0]) if backups else None,
            "count": len(backups),
            "last_error": st.backups.last_error,
        },
    }


def _manager(request: Request) -> BackupManager:
    return request.app.state.backups


@router.get("/backups")
def list_backups(request: Request):
    return [asdict(b) for b in _manager(request).list()]


@router.post("/backups", status_code=status.HTTP_201_CREATED)
def create_backup(request: Request):
    try:
        return asdict(_manager(request).create())
    except Exception as exc:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR, f"Backup fallito: {exc}"
        ) from exc


@router.get("/backups/{name}")
def download_backup(name: str, request: Request):
    path = _manager(request).path(name)
    if path is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Backup non trovato")
    return FileResponse(path, media_type="application/vnd.sqlite3", filename=name)


@router.delete("/backups/{name}", status_code=status.HTTP_204_NO_CONTENT)
def delete_backup(name: str, request: Request):
    if not _manager(request).delete(name):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Backup non trovato")
