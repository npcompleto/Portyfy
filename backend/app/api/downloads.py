import asyncio
import json
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth.deps import require_admin
from ..db import get_db
from ..downloader.backend import DownloadError
from ..downloader.manager import FINISHED, DownloadManager, NewDownload
from ..downloader.metadata import guess_metadata
from ..models import DownloadJob, Track, User
from ..ops.security import rate_limit

router = APIRouter(
    prefix="/api/downloads", tags=["downloads"], dependencies=[Depends(require_admin)]
)


class Suggestion(BaseModel):
    title: str
    artist: str
    album: str
    year: int | None


class LookupEntry(BaseModel):
    video_id: str
    url: str
    title: str
    channel: str
    duration: float | None
    thumbnail: str | None
    suggestion: Suggestion
    existing: str | None = None


class LookupRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)


class LookupResponse(BaseModel):
    entries: list[LookupEntry]


class DownloadItem(BaseModel):
    video_id: str = Field(min_length=1, max_length=64)
    url: str = Field(min_length=1, max_length=500)
    title: str = Field(min_length=1, max_length=300)
    artist: str = Field(min_length=1, max_length=300)
    album: str = Field(default="", max_length=300)
    year: int | None = Field(default=None, ge=1000, le=3000)
    source_title: str = ""
    thumbnail: str | None = None


class EnqueueRequest(BaseModel):
    items: list[DownloadItem] = Field(min_length=1, max_length=500)


class JobOut(BaseModel):
    id: int
    video_id: str
    url: str
    source_title: str
    thumbnail: str | None
    title: str
    artist: str
    album: str
    year: int | None
    status: str
    progress: float | None
    error: str | None
    track_id: int | None
    album_id: int | None
    requested_by: str
    created_at: datetime
    finished_at: datetime | None


class EnqueueResponse(BaseModel):
    created: list[JobOut]
    skipped: list[dict]


def get_manager(request: Request) -> DownloadManager:
    return request.app.state.downloads


def jobs_out(db: Session, manager: DownloadManager, jobs: list[DownloadJob]) -> list[JobOut]:
    track_ids = [j.track_id for j in jobs if j.track_id]
    albums = (
        dict(db.execute(select(Track.id, Track.album_id).where(Track.id.in_(track_ids))).all())
        if track_ids
        else {}
    )
    user_ids = {j.user_id for j in jobs}
    names = (
        dict(db.execute(select(User.id, User.display_name).where(User.id.in_(user_ids))).all())
        if user_ids
        else {}
    )
    return [
        JobOut(
            id=j.id,
            video_id=j.video_id,
            url=j.url,
            source_title=j.source_title,
            thumbnail=j.thumbnail,
            title=j.title,
            artist=j.artist,
            album=j.album,
            year=j.year,
            status=j.status,
            progress=100.0 if j.status == "done" else manager.progress.get(j.id),
            error=j.error,
            track_id=j.track_id,
            album_id=albums.get(j.track_id) if j.track_id else None,
            requested_by=names.get(j.user_id, "?"),
            created_at=j.created_at,
            finished_at=j.finished_at,
        )
        for j in jobs
    ]


def recent_jobs(db: Session, manager: DownloadManager, limit: int = 100) -> list[JobOut]:
    jobs = list(db.scalars(select(DownloadJob).order_by(DownloadJob.id.desc()).limit(limit)))
    return jobs_out(db, manager, jobs)


@router.get("/info")
def downloader_info(request: Request):
    manager = get_manager(request)
    try:
        version = manager.backend.version()
    except Exception:
        version = "non disponibile"
    return {
        "ytdlp_version": version,
        "concurrency": manager.settings.download_concurrency,
        "format": "mp3",
    }


@router.post(
    "/lookup",
    response_model=LookupResponse,
    dependencies=[Depends(rate_limit("lookup", "rate_limit_expensive"))],
)
def lookup(
    body: LookupRequest,
    db: Session = Depends(get_db),
    manager: DownloadManager = Depends(get_manager),
):
    try:
        entries = manager.backend.lookup(body.query)
    except DownloadError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    out = []
    for e in entries:
        existing = manager.find_existing(db, e.video_id)
        out.append(
            LookupEntry(
                video_id=e.video_id,
                url=e.url,
                title=e.title,
                channel=e.channel,
                duration=e.duration,
                thumbnail=e.thumbnail,
                suggestion=Suggestion(**guess_metadata(e.info)),
                existing=("in_library" if existing.status == "done" else "queued")
                if existing
                else None,
            )
        )
    return LookupResponse(entries=out)


@router.post("", response_model=EnqueueResponse, status_code=status.HTTP_201_CREATED)
def enqueue(
    body: EnqueueRequest,
    request: Request,
    db: Session = Depends(get_db),
    manager: DownloadManager = Depends(get_manager),
    user: User = Depends(require_admin),
):
    items = [NewDownload(**i.model_dump()) for i in body.items]
    created, skipped = manager.enqueue(db, user.id, items)
    return EnqueueResponse(created=jobs_out(db, manager, created), skipped=skipped)


@router.get("", response_model=list[JobOut])
def list_jobs(db: Session = Depends(get_db), manager: DownloadManager = Depends(get_manager)):
    return recent_jobs(db, manager)


def _get_job(db: Session, job_id: int) -> DownloadJob:
    job = db.get(DownloadJob, job_id)
    if job is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Download non trovato")
    return job


@router.post("/{job_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
def cancel(job_id: int, db: Session = Depends(get_db), m: DownloadManager = Depends(get_manager)):
    m.cancel(db, _get_job(db, job_id))


@router.post("/{job_id}/retry", status_code=status.HTTP_204_NO_CONTENT)
def retry(job_id: int, db: Session = Depends(get_db), m: DownloadManager = Depends(get_manager)):
    job = _get_job(db, job_id)
    if job.status not in ("failed", "canceled"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Solo i download falliti o annullati")
    m.retry(db, job)


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove(job_id: int, db: Session = Depends(get_db), m: DownloadManager = Depends(get_manager)):
    m.remove(db, _get_job(db, job_id))


@router.post("/clear", status_code=status.HTTP_204_NO_CONTENT)
def clear_finished(db: Session = Depends(get_db), m: DownloadManager = Depends(get_manager)):
    for job in db.scalars(select(DownloadJob).where(DownloadJob.status.in_(FINISHED))):
        db.delete(job)
    db.commit()
    m._notify()


@router.get("/events")
async def events(request: Request):
    """Server-Sent Events: invia l'elenco aggiornato dei download a ogni cambiamento."""
    manager = get_manager(request)
    session_factory = request.app.state.session_factory

    def snapshot() -> str:
        with session_factory() as db:
            data = [j.model_dump(mode="json") for j in recent_jobs(db, manager)]
        return f"event: jobs\ndata: {json.dumps(data)}\n\n"

    async def stream():
        version = manager.version
        yield await asyncio.to_thread(snapshot)
        idle = 0.0
        while not await request.is_disconnected():
            await asyncio.sleep(0.5)
            if manager.version != version:
                version = manager.version
                idle = 0
                yield await asyncio.to_thread(snapshot)
            else:
                idle += 0.5
                if idle >= 15:
                    idle = 0
                    yield ": keep-alive\n\n"

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
