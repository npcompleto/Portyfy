"""Dati personali dell'utente: mi piace, album salvati, artisti seguiti, ascolti, player."""

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, joinedload

from ..auth.deps import current_user
from ..db import get_db
from ..models import (
    Album,
    Artist,
    FollowedArtist,
    LikedTrack,
    PlayerState,
    PlayEvent,
    SavedAlbum,
    Track,
    User,
    utcnow,
)
from .library import _albums_out, _artists_out, _track_query, track_out
from .schemas import AlbumOut, ArtistOut, TrackOut

router = APIRouter(prefix="/api/me", tags=["me"])

# un nuovo ascolto dello stesso brano viene ignorato se arriva entro questo intervallo
DUPLICATE_PLAY_WINDOW = timedelta(seconds=20)


class LibraryIds(BaseModel):
    tracks: list[int]
    albums: list[int]
    artists: list[int]


class HistoryItem(BaseModel):
    played_at: str
    track: TrackOut


class PlayIn(BaseModel):
    track_id: int


class TopTrack(BaseModel):
    track: TrackOut
    plays: int


class TopArtist(BaseModel):
    artist: ArtistOut
    plays: int


class Stats(BaseModel):
    days: int
    plays: int
    minutes: int
    top_tracks: list[TopTrack]
    top_artists: list[TopArtist]


class PlayerStateIO(BaseModel):
    track_ids: list[int] = Field(default_factory=list, max_length=5000)
    index: int = -1
    position: float = Field(default=0, ge=0)


class PlayerStateOut(BaseModel):
    tracks: list[TrackOut]
    index: int
    position: float


def _exists(db: Session, model, obj_id: int) -> None:
    if db.get(model, obj_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Elemento non trovato")


def _tracks_by_ids(db: Session, ids: list[int]) -> dict[int, Track]:
    if not ids:
        return {}
    rows = db.scalars(_track_query().where(Track.id.in_(set(ids)))).unique()
    return {t.id: t for t in rows}


# --- mi piace / salvati / seguiti --------------------------------------------------


@router.get("/library", response_model=LibraryIds)
def library_ids(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Id di brani, album e artisti preferiti: per mostrare i cuori nell'interfaccia."""
    return LibraryIds(
        tracks=list(db.scalars(select(LikedTrack.track_id).where(LikedTrack.user_id == user.id))),
        albums=list(db.scalars(select(SavedAlbum.album_id).where(SavedAlbum.user_id == user.id))),
        artists=list(
            db.scalars(select(FollowedArtist.artist_id).where(FollowedArtist.user_id == user.id))
        ),
    )


@router.get("/likes", response_model=list[TrackOut])
def liked_tracks(user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = (
        _track_query()
        .join(LikedTrack, LikedTrack.track_id == Track.id)
        .where(LikedTrack.user_id == user.id)
        .order_by(LikedTrack.created_at.desc())
    )
    return [track_out(t) for t in db.scalars(q).unique()]


def _toggle(db: Session, model, key: str, user_id: int, obj_id: int, on: bool) -> None:
    filt = (model.user_id == user_id, getattr(model, key) == obj_id)
    if on:
        if db.scalar(select(model).where(*filt)) is None:
            db.add(model(user_id=user_id, **{key: obj_id}))
    else:
        db.execute(delete(model).where(*filt))
    db.commit()


@router.put("/likes/{track_id}", status_code=status.HTTP_204_NO_CONTENT)
def like(track_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _exists(db, Track, track_id)
    _toggle(db, LikedTrack, "track_id", user.id, track_id, True)


@router.delete("/likes/{track_id}", status_code=status.HTTP_204_NO_CONTENT)
def unlike(track_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _toggle(db, LikedTrack, "track_id", user.id, track_id, False)


@router.get("/albums", response_model=list[AlbumOut])
def saved_albums(user: User = Depends(current_user), db: Session = Depends(get_db)):
    albums = db.scalars(
        select(Album)
        .options(joinedload(Album.artist))
        .join(SavedAlbum, SavedAlbum.album_id == Album.id)
        .where(SavedAlbum.user_id == user.id)
        .order_by(SavedAlbum.created_at.desc())
    ).unique()
    return _albums_out(db, list(albums))


@router.put("/albums/{album_id}", status_code=status.HTTP_204_NO_CONTENT)
def save_album(album_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _exists(db, Album, album_id)
    _toggle(db, SavedAlbum, "album_id", user.id, album_id, True)


@router.delete("/albums/{album_id}", status_code=status.HTTP_204_NO_CONTENT)
def unsave_album(album_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _toggle(db, SavedAlbum, "album_id", user.id, album_id, False)


@router.get("/artists", response_model=list[ArtistOut])
def followed_artists(user: User = Depends(current_user), db: Session = Depends(get_db)):
    artists = db.scalars(
        select(Artist)
        .join(FollowedArtist, FollowedArtist.artist_id == Artist.id)
        .where(FollowedArtist.user_id == user.id)
        .order_by(FollowedArtist.created_at.desc())
    )
    return _artists_out(db, list(artists))


@router.put("/artists/{artist_id}", status_code=status.HTTP_204_NO_CONTENT)
def follow(artist_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _exists(db, Artist, artist_id)
    _toggle(db, FollowedArtist, "artist_id", user.id, artist_id, True)


@router.delete("/artists/{artist_id}", status_code=status.HTTP_204_NO_CONTENT)
def unfollow(artist_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _toggle(db, FollowedArtist, "artist_id", user.id, artist_id, False)


# --- ascolti -------------------------------------------------------------------------


@router.post("/history", status_code=status.HTTP_204_NO_CONTENT)
def record_play(body: PlayIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _exists(db, Track, body.track_id)
    last = db.scalar(
        select(PlayEvent.played_at)
        .where(PlayEvent.user_id == user.id, PlayEvent.track_id == body.track_id)
        .order_by(PlayEvent.played_at.desc())
        .limit(1)
    )
    if last is not None:
        if last.tzinfo is None:
            last = last.replace(tzinfo=utcnow().tzinfo)
        if utcnow() - last < DUPLICATE_PLAY_WINDOW:
            return
    db.add(PlayEvent(user_id=user.id, track_id=body.track_id))
    db.commit()


@router.get("/history", response_model=list[HistoryItem])
def history(
    limit: int = Query(50, ge=1, le=500),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    events = list(
        db.scalars(
            select(PlayEvent)
            .where(PlayEvent.user_id == user.id)
            .order_by(PlayEvent.played_at.desc(), PlayEvent.id.desc())
            .limit(limit)
        )
    )
    tracks = _tracks_by_ids(db, [e.track_id for e in events])
    return [
        HistoryItem(played_at=e.played_at.isoformat(), track=track_out(tracks[e.track_id]))
        for e in events
        if e.track_id in tracks
    ]


@router.get("/recent", response_model=list[AlbumOut])
def recently_played_albums(
    limit: int = Query(12, ge=1, le=50),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    rows = db.execute(
        select(Track.album_id, func.max(PlayEvent.played_at).label("last"))
        .join(PlayEvent, PlayEvent.track_id == Track.id)
        .where(PlayEvent.user_id == user.id)
        .group_by(Track.album_id)
        .order_by(func.max(PlayEvent.played_at).desc())
        .limit(limit)
    ).all()
    ids = [r.album_id for r in rows]
    albums = {
        a.id: a
        for a in db.scalars(
            select(Album).options(joinedload(Album.artist)).where(Album.id.in_(ids))
        ).unique()
    }
    return _albums_out(db, [albums[i] for i in ids if i in albums])


@router.get("/stats", response_model=Stats)
def stats(
    days: int = Query(30, ge=1, le=3650),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    since = utcnow() - timedelta(days=days)
    base = (PlayEvent.user_id == user.id, PlayEvent.played_at >= since)
    plays, seconds = db.execute(
        select(func.count(PlayEvent.id), func.coalesce(func.sum(Track.duration), 0))
        .join(Track, Track.id == PlayEvent.track_id)
        .where(*base)
    ).one()

    top_tracks = db.execute(
        select(PlayEvent.track_id, func.count().label("n"))
        .where(*base)
        .group_by(PlayEvent.track_id)
        .order_by(func.count().desc(), func.max(PlayEvent.played_at).desc())
        .limit(10)
    ).all()
    tracks = _tracks_by_ids(db, [r.track_id for r in top_tracks])

    top_artists = db.execute(
        select(Track.artist_id, func.count().label("n"))
        .join(PlayEvent, PlayEvent.track_id == Track.id)
        .where(*base)
        .group_by(Track.artist_id)
        .order_by(func.count().desc())
        .limit(10)
    ).all()
    artists = {
        a.id: a
        for a in db.scalars(select(Artist).where(Artist.id.in_([r.artist_id for r in top_artists])))
    }
    artists_out = {a.id: a for a in _artists_out(db, list(artists.values()))}

    return Stats(
        days=days,
        plays=plays,
        minutes=round(seconds / 60),
        top_tracks=[
            TopTrack(track=track_out(tracks[r.track_id]), plays=r.n)
            for r in top_tracks
            if r.track_id in tracks
        ],
        top_artists=[
            TopArtist(artist=artists_out[r.artist_id], plays=r.n)
            for r in top_artists
            if r.artist_id in artists_out
        ],
    )


# --- ripresa dell'ascolto ---------------------------------------------------------


@router.get("/player", response_model=PlayerStateOut)
def get_player(user: User = Depends(current_user), db: Session = Depends(get_db)):
    state = db.get(PlayerState, user.id)
    if state is None or not state.track_ids:
        return PlayerStateOut(tracks=[], index=-1, position=0)
    by_id = _tracks_by_ids(db, state.track_ids)
    # i brani rimossi dalla libreria spariscono dalla coda: ricalcola l'indice
    current = state.track_ids[state.index] if 0 <= state.index < len(state.track_ids) else None
    kept = [(i, by_id[tid]) for i, tid in enumerate(state.track_ids) if tid in by_id]
    index = next((n for n, (i, _) in enumerate(kept) if i == state.index), -1)
    if index == -1 and kept:
        index = 0
    position = state.position if current in by_id else 0
    return PlayerStateOut(tracks=[track_out(t) for _, t in kept], index=index, position=position)


@router.put("/player", status_code=status.HTTP_204_NO_CONTENT)
def save_player(
    body: PlayerStateIO, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    state = db.get(PlayerState, user.id)
    if state is None:
        state = PlayerState(user_id=user.id)
        db.add(state)
    state.track_ids = body.track_ids
    state.index = body.index if -1 <= body.index < len(body.track_ids) else -1
    state.position = body.position
    state.updated_at = utcnow()
    db.commit()
