import mimetypes
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from ..auth.deps import current_user, require_admin
from ..db import get_db
from ..models import Album, Artist, Track
from .schemas import (
    AlbumDetail,
    AlbumOut,
    ArtistDetail,
    ArtistOut,
    Page,
    Ref,
    SearchResult,
    TrackOut,
)

router = APIRouter(prefix="/api", tags=["library"], dependencies=[Depends(current_user)])

AUDIO_MIME = {
    ".mp3": "audio/mpeg",
    ".flac": "audio/flac",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".aac": "audio/aac",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".opus": "audio/ogg",
    ".wav": "audio/wav",
}


def cover_url(album: Album) -> str | None:
    return f"/api/albums/{album.id}/cover?v={album.cover}" if album.cover else None


def track_out(t: Track) -> TrackOut:
    return TrackOut(
        id=t.id,
        title=t.title,
        artist=Ref(id=t.artist.id, name=t.artist.name),
        album=Ref(id=t.album.id, name=t.album.title),
        album_artist=Ref(id=t.album.artist.id, name=t.album.artist.name),
        track_no=t.track_no,
        disc_no=t.disc_no,
        duration=t.duration,
        year=t.year,
        genre=t.genre,
        cover_url=cover_url(t.album),
        stream_url=f"/api/tracks/{t.id}/stream",
    )


def album_out(a: Album, track_count: int = 0) -> AlbumOut:
    return AlbumOut(
        id=a.id,
        title=a.title,
        artist=Ref(id=a.artist.id, name=a.artist.name),
        year=a.year,
        cover_url=cover_url(a),
        track_count=track_count,
    )


def _track_query():
    return select(Track).options(
        joinedload(Track.artist), joinedload(Track.album).joinedload(Album.artist)
    )


TRACK_ORDER = (Track.disc_no.nulls_last(), Track.track_no.nulls_last(), Track.title)


def _album_counts(db: Session, album_ids: list[int]) -> dict[int, int]:
    if not album_ids:
        return {}
    rows = db.execute(
        select(Track.album_id, func.count())
        .where(Track.album_id.in_(album_ids))
        .group_by(Track.album_id)
    )
    return dict(rows.all())


def _albums_out(db: Session, albums: list[Album]) -> list[AlbumOut]:
    counts = _album_counts(db, [a.id for a in albums])
    return [album_out(a, counts.get(a.id, 0)) for a in albums]


def _artists_out(db: Session, artists: list[Artist]) -> list[ArtistOut]:
    if not artists:
        return []
    ids = [a.id for a in artists]
    counts = dict(
        db.execute(
            select(Album.artist_id, func.count())
            .where(Album.artist_id.in_(ids))
            .group_by(Album.artist_id)
        ).all()
    )
    # copertina rappresentativa: album più recente con copertina
    covers: dict[int, Album] = {}
    for al in db.scalars(
        select(Album)
        .where(Album.artist_id.in_(ids), Album.cover.is_not(None))
        .order_by(Album.year.desc().nulls_last())
    ):
        covers.setdefault(al.artist_id, al)
    # artisti presenti solo come "featuring": copertina dagli album dei loro brani
    missing = [i for i in ids if i not in covers]
    if missing:
        for t in db.scalars(
            select(Track).options(joinedload(Track.album)).where(Track.artist_id.in_(missing))
        ):
            if t.album.cover:
                covers.setdefault(t.artist_id, t.album)
    return [
        ArtistOut(
            id=a.id,
            name=a.name,
            cover_url=cover_url(covers[a.id]) if a.id in covers else None,
            album_count=counts.get(a.id, 0),
        )
        for a in artists
    ]


# --- Brani ----------------------------------------------------------------


@router.get("/tracks", response_model=Page[TrackOut])
def list_tracks(
    db: Session = Depends(get_db),
    sort: Literal["title", "artist", "recent"] = "title",
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
):
    q = _track_query()
    if sort == "recent":
        q = q.order_by(Track.added_at.desc(), Track.id.desc())
    elif sort == "artist":
        q = q.join(Track.artist).order_by(func.lower(Artist.name), Track.album_id, *TRACK_ORDER)
    else:
        q = q.order_by(func.lower(Track.title))
    total = db.scalar(select(func.count()).select_from(Track)) or 0
    items = db.scalars(q.limit(limit).offset(offset)).unique().all()
    return Page[TrackOut](items=[track_out(t) for t in items], total=total)


def _get_track(db: Session, track_id: int) -> Track:
    t = db.scalars(_track_query().where(Track.id == track_id)).first()
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Brano non trovato")
    return t


@router.get("/tracks/{track_id}", response_model=TrackOut)
def get_track(track_id: int, db: Session = Depends(get_db)):
    return track_out(_get_track(db, track_id))


@router.get("/tracks/{track_id}/stream")
def stream_track(track_id: int, request: Request, db: Session = Depends(get_db)):
    track = db.get(Track, track_id)
    if track is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Brano non trovato")
    music_dir: Path = request.app.state.settings.music_dir.resolve()
    path = (music_dir / track.path).resolve()
    if not path.is_relative_to(music_dir) or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File non disponibile")
    media_type = AUDIO_MIME.get(path.suffix.lower()) or mimetypes.guess_type(path.name)[0]
    # FileResponse gestisce le richieste HTTP Range (seek)
    return FileResponse(path, media_type=media_type or "application/octet-stream")


# --- Album ----------------------------------------------------------------


@router.get("/albums", response_model=Page[AlbumOut])
def list_albums(
    db: Session = Depends(get_db),
    sort: Literal["title", "artist", "recent", "year"] = "title",
    limit: int = Query(100, ge=1, le=1000),
    offset: int = Query(0, ge=0),
):
    q = select(Album).options(joinedload(Album.artist))
    if sort == "recent":
        q = q.order_by(Album.added_at.desc(), Album.id.desc())
    elif sort == "year":
        q = q.order_by(Album.year.desc().nulls_last(), func.lower(Album.title))
    elif sort == "artist":
        q = q.join(Album.artist).order_by(func.lower(Artist.name), Album.year)
    else:
        q = q.order_by(func.lower(Album.title))
    total = db.scalar(select(func.count()).select_from(Album)) or 0
    albums = list(db.scalars(q.limit(limit).offset(offset)).unique())
    return Page[AlbumOut](items=_albums_out(db, albums), total=total)


@router.get("/albums/{album_id}", response_model=AlbumDetail)
def get_album(album_id: int, db: Session = Depends(get_db)):
    album = db.scalars(
        select(Album).options(joinedload(Album.artist)).where(Album.id == album_id)
    ).first()
    if album is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Album non trovato")
    tracks = db.scalars(_track_query().where(Track.album_id == album_id).order_by(*TRACK_ORDER))
    items = [track_out(t) for t in tracks.unique()]
    base = album_out(album, len(items))
    return AlbumDetail(**base.model_dump(), tracks=items, duration=sum(t.duration for t in items))


@router.get("/albums/{album_id}/cover")
def album_cover(album_id: int, request: Request, db: Session = Depends(get_db)):
    album = db.get(Album, album_id)
    if album is None or not album.cover:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Copertina non disponibile")
    path = request.app.state.settings.covers_dir / album.cover
    if not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Copertina non disponibile")
    return FileResponse(
        path, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=604800"}
    )


# --- Artisti --------------------------------------------------------------


@router.get("/artists", response_model=Page[ArtistOut])
def list_artists(
    db: Session = Depends(get_db),
    limit: int = Query(200, ge=1, le=1000),
    offset: int = Query(0, ge=0),
):
    q = select(Artist).order_by(func.lower(Artist.name))
    total = db.scalar(select(func.count()).select_from(Artist)) or 0
    artists = list(db.scalars(q.limit(limit).offset(offset)))
    return Page[ArtistOut](items=_artists_out(db, artists), total=total)


@router.get("/artists/{artist_id}", response_model=ArtistDetail)
def get_artist(artist_id: int, db: Session = Depends(get_db)):
    artist = db.get(Artist, artist_id)
    if artist is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Artista non trovato")
    albums = list(
        db.scalars(
            select(Album)
            .options(joinedload(Album.artist))
            .where(Album.artist_id == artist_id)
            .order_by(Album.year.desc().nulls_last(), Album.title)
        ).unique()
    )
    tracks = db.scalars(
        _track_query()
        .where(or_(Track.artist_id == artist_id, Track.album.has(Album.artist_id == artist_id)))
        .order_by(Track.album_id, *TRACK_ORDER)
    ).unique()
    base = _artists_out(db, [artist])[0]
    return ArtistDetail(
        **base.model_dump(),
        albums=_albums_out(db, albums),
        tracks=[track_out(t) for t in tracks],
    )


# --- Ricerca --------------------------------------------------------------


@router.get("/search", response_model=SearchResult)
def search(
    q: str = Query(..., min_length=1, max_length=200),
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    terms = [t for t in q.split() if t]

    def matches(*cols):
        # ogni parola deve comparire in almeno una delle colonne
        conds = []
        for term in terms:
            esc = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            like = f"%{esc}%"
            conds.append(or_(*(c.ilike(like, escape="\\") for c in cols)))
        return conds

    tracks = db.scalars(
        _track_query()
        .join(Artist, Track.artist_id == Artist.id)
        .join(Album, Track.album_id == Album.id)
        .where(*matches(Track.title, Artist.name, Album.title))
        .order_by(func.lower(Track.title))
        .limit(limit)
    ).unique()
    albums = db.scalars(
        select(Album)
        .options(joinedload(Album.artist))
        .join(Album.artist)
        .where(*matches(Album.title, Artist.name))
        .order_by(func.lower(Album.title))
        .limit(limit)
    ).unique()
    artists = db.scalars(
        select(Artist).where(*matches(Artist.name)).order_by(func.lower(Artist.name)).limit(limit)
    )
    return SearchResult(
        tracks=[track_out(t) for t in tracks],
        albums=_albums_out(db, list(albums)),
        artists=_artists_out(db, list(artists)),
    )


# --- Gestione libreria -------------------------------------------------------


@router.get("/library/status")
def library_status(request: Request, db: Session = Depends(get_db)):
    return {
        **request.app.state.scanner.status(),
        "tracks": db.scalar(select(func.count()).select_from(Track)),
        "albums": db.scalar(select(func.count()).select_from(Album)),
        "artists": db.scalar(select(func.count()).select_from(Artist)),
    }


@router.post(
    "/library/scan", status_code=status.HTTP_202_ACCEPTED, dependencies=[Depends(require_admin)]
)
def library_scan(request: Request):
    started = request.app.state.scanner.start_background()
    return {"started": started}
