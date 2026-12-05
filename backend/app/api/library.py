import logging
import mimetypes
import time
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from ..auth.deps import current_user, require_admin
from ..db import get_db
from ..library.covers import save_cover
from ..library.radio import build_radio
from ..library.tagedit import TagWriteError, write_cover, write_tags
from ..library.transcode import QUALITIES, TranscodeError, Transcoder
from ..models import Album, Artist, Track, User
from .schemas import (
    AlbumDetail,
    AlbumEdit,
    AlbumOut,
    ArtistDetail,
    ArtistOut,
    Gain,
    Page,
    Ref,
    SearchResult,
    TrackEdit,
    TrackOut,
)

log = logging.getLogger(__name__)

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
        bitrate=t.bitrate,
        gain=Gain(
            track_gain=t.rg_track_gain,
            track_peak=t.rg_track_peak,
            album_gain=t.rg_album_gain,
            album_peak=t.rg_album_peak,
        )
        if t.rg_track_gain is not None or t.rg_album_gain is not None
        else None,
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


def _track_file(request: Request, track: Track) -> Path:
    music_dir: Path = request.app.state.settings.music_dir.resolve()
    path = (music_dir / track.path).resolve()
    if not path.is_relative_to(music_dir) or not path.is_file():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File non disponibile")
    return path


@router.get("/tracks/{track_id}/stream")
def stream_track(
    track_id: int,
    request: Request,
    quality: Literal["original", "normal", "low"] = "original",
    db: Session = Depends(get_db),
):
    track = db.get(Track, track_id)
    if track is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Brano non trovato")
    path = _track_file(request, track)
    kbps = QUALITIES.get(quality)
    # niente transcodifica se il file è già un MP3 leggero
    lighter = path.suffix.lower() == ".mp3" and track.bitrate and track.bitrate <= (kbps or 0) + 8
    if kbps and not lighter:
        transcoder: Transcoder = request.app.state.transcoder
        try:
            out = transcoder.get(path, f"{track.id}_{int(track.mtime or 0)}", kbps)
        except TranscodeError as exc:
            log.warning("Transcodifica fallita per %s: %s", track.path, exc)
        else:
            return FileResponse(out, media_type="audio/mpeg")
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
        "loudness": request.app.state.loudness.status_dict(),
        "loudness_missing": db.scalar(
            select(func.count()).select_from(Track).where(Track.rg_track_gain.is_(None))
        ),
    }


@router.post(
    "/library/scan", status_code=status.HTTP_202_ACCEPTED, dependencies=[Depends(require_admin)]
)
def library_scan(request: Request):
    started = request.app.state.scanner.start_background()
    return {"started": started}


@router.post(
    "/library/loudness",
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(require_admin)],
)
def library_loudness(request: Request):
    """Analizza il volume dei brani privi di ReplayGain (serve ffmpeg)."""
    return {"started": request.app.state.loudness.start()}


# --- Editor di metadati (admin) ---------------------------------------------


def _write_and_reimport(request: Request, files: list[Path], changes: dict) -> list[int]:
    for f in files:
        try:
            write_tags(f, changes)
        except TagWriteError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    return request.app.state.scanner.reimport(files)


@router.patch("/tracks/{track_id}", response_model=TrackOut, dependencies=[Depends(require_admin)])
def edit_track(track_id: int, body: TrackEdit, request: Request, db: Session = Depends(get_db)):
    track = _get_track(db, track_id)
    changes = body.model_dump(include=body.model_fields_set)
    if not changes:
        return track_out(track)
    for key in ("title", "artist", "album"):
        if key in changes and not (changes[key] or "").strip():
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"'{key}' obbligatorio")
    changes = {k: v.strip() if isinstance(v, str) else v for k, v in changes.items()}
    path = _track_file(request, track)
    db.close()
    _write_and_reimport(request, [path], changes)
    db.expire_all()
    return track_out(_get_track(db, track_id))


@router.patch("/albums/{album_id}", dependencies=[Depends(require_admin)])
def edit_album(album_id: int, body: AlbumEdit, request: Request, db: Session = Depends(get_db)):
    """Riscrive i tag di tutti i brani; ritorna l'id dell'album (può cambiare)."""
    album = db.get(Album, album_id)
    if album is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Album non trovato")
    changes = body.model_dump(include=body.model_fields_set)
    for key in ("title", "artist"):
        if key in changes and not (changes[key] or "").strip():
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"'{key}' obbligatorio")
    mapped = {
        {"title": "album", "artist": "album_artist"}.get(k, k): v.strip()
        if isinstance(v, str)
        else v
        for k, v in changes.items()
    }
    tracks = list(db.scalars(select(Track).where(Track.album_id == album_id)))
    if not mapped or not tracks:
        return {"album_id": album_id}
    files = [_track_file(request, t) for t in tracks]
    first_id = tracks[0].id
    db.close()
    _write_and_reimport(request, files, mapped)
    db.expire_all()
    return {"album_id": db.get(Track, first_id).album_id}


@router.put("/albums/{album_id}/cover", dependencies=[Depends(require_admin)])
async def replace_cover(album_id: int, request: Request, db: Session = Depends(get_db)):
    """Sostituisce la copertina (corpo = immagine) e la incorpora nei file che la supportano."""
    data = await request.body()
    if not data or len(data) > 15 * 1024 * 1024:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Immagine mancante o troppo grande"
        )
    album = db.get(Album, album_id)
    if album is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Album non trovato")
    covers_dir: Path = request.app.state.settings.covers_dir
    name = f"album_{album.id}_{int(time.time())}.jpg"
    if not save_cover(data, covers_dir / name):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Immagine non valida")
    jpeg = (covers_dir / name).read_bytes()
    embedded = 0
    for t in db.scalars(select(Track).where(Track.album_id == album_id)):
        try:
            if write_cover(_track_file(request, t), jpeg):
                embedded += 1
        except (TagWriteError, HTTPException):
            log.warning("Copertina non incorporata in %s", t.path, exc_info=True)
    old = album.cover
    album.cover = name
    db.commit()
    if old and old != name:
        (covers_dir / old).unlink(missing_ok=True)
    return {"cover_url": cover_url(album), "embedded": embedded}


# --- Radio ----------------------------------------------------------------------


@router.get("/radio", response_model=list[TrackOut])
def radio(
    track_id: int | None = None,
    artist_id: int | None = None,
    genre: str | None = Query(None, max_length=200),
    limit: int = Query(50, ge=1, le=200),
    exclude: str | None = Query(None, description="id separati da virgola"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if track_id is None and artist_id is None and not genre:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Serve un brano, artista o genere"
        )
    skip = {int(x) for x in (exclude or "").split(",") if x.strip().isdigit()}
    ids = build_radio(
        db,
        user.id,
        track_id=track_id,
        artist_id=artist_id,
        genre=genre,
        limit=limit,
        exclude=skip,
    )
    tracks = {t.id: t for t in db.scalars(_track_query().where(Track.id.in_(ids))).unique()}
    return [track_out(tracks[i]) for i in ids if i in tracks]
