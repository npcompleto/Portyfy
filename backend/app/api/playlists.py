"""Playlist personali (normali e intelligenti), import/export M3U."""

import re
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import Response
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth.deps import current_user
from ..db import get_db
from ..models import Playlist, PlaylistEntry, Track, User, utcnow
from ..playlists.m3u import TrackMatcher, export_m3u, parse_m3u
from ..playlists.smart import SmartRules, build_query
from .library import _track_query, cover_url, track_out
from .schemas import TrackOut

router = APIRouter(prefix="/api/playlists", tags=["playlists"])


class PlaylistOut(BaseModel):
    id: int
    name: str
    description: str
    smart: bool
    rules: SmartRules | None
    track_count: int
    duration: float
    covers: list[str]
    updated_at: datetime


class EntryOut(BaseModel):
    entry_id: int | None
    added_at: datetime | None
    track: TrackOut


class PlaylistDetail(PlaylistOut):
    entries: list[EntryOut]


class PlaylistIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    rules: SmartRules | None = None
    track_ids: list[int] = Field(default_factory=list, max_length=5000)


class PlaylistPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    rules: SmartRules | None = None


class AddTracks(BaseModel):
    track_ids: list[int] = Field(min_length=1, max_length=5000)
    # posizione d'inserimento (default: in fondo)
    position: int | None = Field(default=None, ge=0)


class MoveEntry(BaseModel):
    to: int = Field(ge=0)


class ImportIn(BaseModel):
    content: str = Field(max_length=5_000_000)
    name: str | None = Field(default=None, max_length=200)


class ImportOut(BaseModel):
    playlist: PlaylistOut
    matched: int
    unmatched: list[str]


def _get(db: Session, user: User, playlist_id: int) -> Playlist:
    pl = db.get(Playlist, playlist_id)
    # le playlist altrui risultano inesistenti
    if pl is None or pl.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Playlist non trovata")
    return pl


def _rules(pl: Playlist) -> SmartRules | None:
    if not pl.rules:
        return None
    try:
        return SmartRules.model_validate(pl.rules)
    except ValidationError:
        return None


def _tracks(db: Session, pl: Playlist) -> list[tuple[PlaylistEntry | None, Track]]:
    rules = _rules(pl)
    if rules:
        ids = list(db.scalars(build_query(rules, pl.user_id).with_only_columns(Track.id)))
        by_id = {t.id: t for t in db.scalars(_track_query().where(Track.id.in_(ids))).unique()}
        return [(None, by_id[i]) for i in ids if i in by_id]
    entries = list(
        db.scalars(
            select(PlaylistEntry)
            .where(PlaylistEntry.playlist_id == pl.id)
            .order_by(PlaylistEntry.position)
        )
    )
    by_id = {
        t.id: t
        for t in db.scalars(
            _track_query().where(Track.id.in_({e.track_id for e in entries}))
        ).unique()
    }
    return [(e, by_id[e.track_id]) for e in entries if e.track_id in by_id]


def _summary(db: Session, pl: Playlist, items=None) -> PlaylistOut:
    items = _tracks(db, pl) if items is None else items
    covers: list[str] = []
    seen: set[int] = set()
    for _, t in items:
        if t.album_id not in seen and t.album.cover:
            seen.add(t.album_id)
            covers.append(cover_url(t.album))
            if len(covers) == 4:
                break
    return PlaylistOut(
        id=pl.id,
        name=pl.name,
        description=pl.description,
        smart=pl.rules is not None,
        rules=_rules(pl),
        track_count=len(items),
        duration=sum(t.duration for _, t in items),
        covers=covers,
        updated_at=pl.updated_at,
    )


def _detail(db: Session, pl: Playlist) -> PlaylistDetail:
    items = _tracks(db, pl)
    return PlaylistDetail(
        **_summary(db, pl, items).model_dump(),
        entries=[
            EntryOut(
                entry_id=e.id if e else None,
                added_at=e.added_at if e else None,
                track=track_out(t),
            )
            for e, t in items
        ],
    )


def _renumber(db: Session, pl: Playlist, ordered: list[PlaylistEntry]) -> None:
    for i, e in enumerate(ordered):
        e.position = i
    pl.updated_at = utcnow()


def _ordered(db: Session, pl: Playlist) -> list[PlaylistEntry]:
    return list(
        db.scalars(
            select(PlaylistEntry)
            .where(PlaylistEntry.playlist_id == pl.id)
            .order_by(PlaylistEntry.position, PlaylistEntry.id)
        )
    )


def _valid_track_ids(db: Session, ids: list[int]) -> list[int]:
    existing = set(db.scalars(select(Track.id).where(Track.id.in_(set(ids)))))
    return [i for i in ids if i in existing]


# --- endpoint ------------------------------------------------------------------------


@router.get("", response_model=list[PlaylistOut])
def list_playlists(user: User = Depends(current_user), db: Session = Depends(get_db)):
    pls = db.scalars(
        select(Playlist)
        .where(Playlist.user_id == user.id)
        .order_by(Playlist.updated_at.desc(), Playlist.id.desc())
    )
    return [_summary(db, pl) for pl in pls]


@router.post("", response_model=PlaylistDetail, status_code=status.HTTP_201_CREATED)
def create_playlist(
    body: PlaylistIn, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    pl = Playlist(
        user_id=user.id,
        name=body.name.strip(),
        description=body.description.strip(),
        rules=body.rules.model_dump() if body.rules else None,
    )
    db.add(pl)
    db.flush()
    if not body.rules:
        for i, tid in enumerate(_valid_track_ids(db, body.track_ids)):
            db.add(PlaylistEntry(playlist_id=pl.id, track_id=tid, position=i))
    db.commit()
    return _detail(db, pl)


@router.get("/{playlist_id}", response_model=PlaylistDetail)
def get_playlist(
    playlist_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    return _detail(db, _get(db, user, playlist_id))


@router.patch("/{playlist_id}", response_model=PlaylistDetail)
def update_playlist(
    playlist_id: int,
    body: PlaylistPatch,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    pl = _get(db, user, playlist_id)
    if body.name is not None:
        pl.name = body.name.strip()
    if body.description is not None:
        pl.description = body.description.strip()
    if body.rules is not None:
        if pl.rules is None:
            raise HTTPException(status.HTTP_409_CONFLICT, "Non è una playlist intelligente")
        pl.rules = body.rules.model_dump()
    pl.updated_at = utcnow()
    db.commit()
    return _detail(db, pl)


@router.delete("/{playlist_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_playlist(
    playlist_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    db.delete(_get(db, user, playlist_id))
    db.commit()


def _require_regular(pl: Playlist) -> None:
    if pl.rules is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "I brani di una playlist intelligente seguono le regole"
        )


@router.post("/{playlist_id}/tracks", response_model=PlaylistDetail)
def add_tracks(
    playlist_id: int,
    body: AddTracks,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    pl = _get(db, user, playlist_id)
    _require_regular(pl)
    ordered = _ordered(db, pl)
    new = [
        PlaylistEntry(playlist_id=pl.id, track_id=tid, position=0)
        for tid in _valid_track_ids(db, body.track_ids)
    ]
    if not new:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Brani non trovati")
    db.add_all(new)
    at = len(ordered) if body.position is None else min(body.position, len(ordered))
    _renumber(db, pl, ordered[:at] + new + ordered[at:])
    db.commit()
    return _detail(db, pl)


@router.delete("/{playlist_id}/entries/{entry_id}", response_model=PlaylistDetail)
def remove_entry(
    playlist_id: int,
    entry_id: int,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    pl = _get(db, user, playlist_id)
    ordered = _ordered(db, pl)
    entry = next((e for e in ordered if e.id == entry_id), None)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Brano non presente nella playlist")
    db.delete(entry)
    _renumber(db, pl, [e for e in ordered if e.id != entry_id])
    db.commit()
    return _detail(db, pl)


@router.post("/{playlist_id}/entries/{entry_id}/move", response_model=PlaylistDetail)
def move_entry(
    playlist_id: int,
    entry_id: int,
    body: MoveEntry,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    pl = _get(db, user, playlist_id)
    ordered = _ordered(db, pl)
    entry = next((e for e in ordered if e.id == entry_id), None)
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Brano non presente nella playlist")
    ordered.remove(entry)
    ordered.insert(min(body.to, len(ordered)), entry)
    _renumber(db, pl, ordered)
    db.commit()
    return _detail(db, pl)


@router.get("/{playlist_id}/m3u")
def export_playlist(
    playlist_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    pl = _get(db, user, playlist_id)
    body = export_m3u(pl.name, [t for _, t in _tracks(db, pl)])
    filename = re.sub(r"[^\w\- ]", "_", pl.name).strip() or "playlist"
    return Response(
        body,
        media_type="audio/x-mpegurl; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}.m3u8"'},
    )


@router.post("/import", response_model=ImportOut, status_code=status.HTTP_201_CREATED)
def import_playlist(
    body: ImportIn, user: User = Depends(current_user), db: Session = Depends(get_db)
):
    m3u_name, items = parse_m3u(body.content)
    if not items:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Nessun brano nel file M3U")
    tracks = list(db.scalars(_track_query()).unique())
    matcher = TrackMatcher(tracks)
    matched, unmatched = [], []
    for item in items:
        t = matcher.match(item)
        if t:
            matched.append(t.id)
        else:
            unmatched.append(item.title or item.path)
    name = (body.name or m3u_name or "Playlist importata").strip()
    pl = Playlist(user_id=user.id, name=name, description="Importata da M3U")
    db.add(pl)
    db.flush()
    for i, tid in enumerate(matched):
        db.add(PlaylistEntry(playlist_id=pl.id, track_id=tid, position=i))
    db.commit()
    return ImportOut(playlist=_summary(db, pl), matched=len(matched), unmatched=unmatched)
