from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from ..auth.deps import current_user, require_admin
from ..db import get_db
from ..lyrics.lrclib import LyricsServiceError
from ..lyrics.service import LyricsResult, LyricsService
from ..models import Album, Track
from ..ops.security import rate_limit

router = APIRouter(prefix="/api", tags=["lyrics"], dependencies=[Depends(current_user)])


class LineOut(BaseModel):
    time: float
    text: str


class LyricsOut(BaseModel):
    track_id: int
    found: bool
    source: str | None
    synced: bool
    instrumental: bool
    lines: list[LineOut]
    plain: str
    raw: str
    offset_ms: int
    lrclib_id: int | None
    error: str | None


class CandidateOut(BaseModel):
    id: int
    track: str
    artist: str
    album: str
    duration: float
    instrumental: bool
    synced: bool
    preview: str


class TextIn(BaseModel):
    text: str = Field(max_length=100_000)


class LinkIn(BaseModel):
    lrclib_id: int


class OffsetIn(BaseModel):
    offset_ms: int = Field(ge=-60_000, le=60_000)


def get_service(request: Request) -> LyricsService:
    return request.app.state.lyrics


def _track(db: Session, track_id: int) -> Track:
    track = db.scalars(
        select(Track)
        .options(joinedload(Track.artist), joinedload(Track.album).joinedload(Album.artist))
        .where(Track.id == track_id)
    ).first()
    if track is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Brano non trovato")
    return track


def lyrics_out(track_id: int, r: LyricsResult) -> LyricsOut:
    p = r.parsed
    return LyricsOut(
        track_id=track_id,
        found=r.found,
        source=r.source,
        synced=bool(p and p.synced),
        instrumental=r.instrumental,
        lines=[LineOut(time=line.time, text=line.text) for line in p.lines] if p else [],
        plain=p.plain if p else "",
        raw=r.raw,
        offset_ms=r.offset_ms,
        lrclib_id=r.lrclib_id,
        error=r.error,
    )


@router.get("/tracks/{track_id}/lyrics", response_model=LyricsOut)
def get_lyrics(
    track_id: int, db: Session = Depends(get_db), svc: LyricsService = Depends(get_service)
):
    return lyrics_out(track_id, svc.resolve(db, _track(db, track_id)))


@router.get(
    "/tracks/{track_id}/lyrics/search",
    response_model=list[CandidateOut],
    dependencies=[Depends(rate_limit("lyrics", "rate_limit_expensive"))],
)
def search_lyrics(
    track_id: int,
    q: str | None = Query(None, max_length=300),
    db: Session = Depends(get_db),
    svc: LyricsService = Depends(get_service),
):
    track = _track(db, track_id)
    query = q or f"{track.artist.name} {track.title}"
    try:
        records = svc.search(query)
    except LyricsServiceError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    # i più vicini per durata per primi
    records.sort(key=lambda r: (abs(r.duration - track.duration), r.synced is None))
    return [
        CandidateOut(
            id=r.id,
            track=r.track,
            artist=r.artist,
            album=r.album,
            duration=r.duration,
            instrumental=r.instrumental,
            synced=bool(r.synced),
            preview=" / ".join((r.plain or "").strip().splitlines()[:2]),
        )
        for r in records[:20]
    ]


@router.put("/tracks/{track_id}/lyrics", response_model=LyricsOut)
def set_lyrics(
    track_id: int,
    body: TextIn,
    db: Session = Depends(get_db),
    svc: LyricsService = Depends(get_service),
):
    return lyrics_out(track_id, svc.set_text(db, _track(db, track_id), body.text))


@router.post("/tracks/{track_id}/lyrics/link", response_model=LyricsOut)
def link_lyrics(
    track_id: int,
    body: LinkIn,
    db: Session = Depends(get_db),
    svc: LyricsService = Depends(get_service),
):
    try:
        result = svc.link(db, _track(db, track_id), body.lrclib_id)
    except LyricsServiceError as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc)) from exc
    if result is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Testo non trovato su LRCLIB")
    return lyrics_out(track_id, result)


@router.put("/tracks/{track_id}/lyrics/offset", status_code=status.HTTP_204_NO_CONTENT)
def set_offset(
    track_id: int,
    body: OffsetIn,
    db: Session = Depends(get_db),
    svc: LyricsService = Depends(get_service),
):
    svc.set_offset(db, _track(db, track_id), body.offset_ms)


@router.delete("/tracks/{track_id}/lyrics", response_model=LyricsOut)
def reset_lyrics(
    track_id: int, db: Session = Depends(get_db), svc: LyricsService = Depends(get_service)
):
    return lyrics_out(track_id, svc.reset(db, _track(db, track_id)))


@router.get("/lyrics/status")
def lyrics_status(svc: LyricsService = Depends(get_service)):
    return svc.bulk_status()


@router.post(
    "/lyrics/fetch-missing",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_admin)],
)
def fetch_missing(svc: LyricsService = Depends(get_service)):
    return {"started": svc.start_fetch_missing()}
