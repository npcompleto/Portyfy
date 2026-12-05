"""Playlist intelligenti: regole su metadati e abitudini di ascolto dell'utente."""

from datetime import timedelta
from typing import Literal

from pydantic import BaseModel, Field, model_validator
from sqlalchemy import Select, and_, exists, false, func, or_, select, true
from sqlalchemy.orm import aliased

from ..models import Album, Artist, LikedTrack, PlayEvent, Track, utcnow

TextField = Literal["title", "artist", "album", "genre"]
NumberField = Literal["year", "added_days", "plays", "last_played_days"]


class Rule(BaseModel):
    field: Literal[
        "title",
        "artist",
        "album",
        "genre",
        "year",
        "added_days",
        "plays",
        "last_played_days",
        "liked",
    ]
    op: Literal["contains", "not_contains", "is", "is_not", "gte", "lte"]
    value: str | int | bool

    @model_validator(mode="after")
    def check(self) -> "Rule":
        text = self.field in ("title", "artist", "album", "genre")
        if text and self.op not in ("contains", "not_contains", "is", "is_not"):
            raise ValueError(f"Operatore '{self.op}' non valido per '{self.field}'")
        if self.field == "liked" and self.op not in ("is", "is_not"):
            raise ValueError("Per 'liked' usa 'is' o 'is_not'")
        if not text and self.field != "liked":
            if self.op not in ("is", "gte", "lte"):
                raise ValueError(f"Operatore '{self.op}' non valido per '{self.field}'")
            try:
                self.value = int(self.value)
            except (TypeError, ValueError) as exc:
                raise ValueError(f"'{self.field}' richiede un numero") from exc
        if self.field == "liked":
            self.value = self.value in (True, "true", "1", 1)
        if text:
            self.value = str(self.value).strip()
            if not self.value:
                raise ValueError("Il valore non può essere vuoto")
        return self


class SmartRules(BaseModel):
    match: Literal["all", "any"] = "all"
    rules: list[Rule] = Field(min_length=1, max_length=20)
    sort: Literal["random", "recent", "plays", "title", "artist", "year"] = "random"
    limit: int | None = Field(default=50, ge=1, le=2000)


def _like(column, value: str):
    esc = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return column.ilike(f"%{esc}%", escape="\\")


def _num(column, op: str, value: int):
    return {"is": column == value, "gte": column >= value, "lte": column <= value}[op]


def build_query(rules: SmartRules, user_id: int) -> Select:
    album_artist = aliased(Artist)
    plays = (
        select(func.count(PlayEvent.id))
        .where(PlayEvent.user_id == user_id, PlayEvent.track_id == Track.id)
        .correlate(Track)
        .scalar_subquery()
    )
    last_played = (
        select(func.max(PlayEvent.played_at))
        .where(PlayEvent.user_id == user_id, PlayEvent.track_id == Track.id)
        .correlate(Track)
        .scalar_subquery()
    )
    liked = exists().where(LikedTrack.user_id == user_id, LikedTrack.track_id == Track.id)
    text_cols = {
        "title": [Track.title],
        "artist": [Artist.name, album_artist.name],
        "album": [Album.title],
        "genre": [Track.genre],
    }

    conds = []
    now = utcnow()
    for r in rules.rules:
        if r.field in text_cols:
            cols = text_cols[r.field]
            if r.op in ("contains", "not_contains"):
                c = or_(*(_like(col, r.value) for col in cols))
            else:
                c = or_(*(func.lower(col) == r.value.lower() for col in cols))
            if r.op in ("not_contains", "is_not"):
                c = ~func.coalesce(c, false())
            conds.append(c)
        elif r.field == "year":
            conds.append(_num(Track.year, r.op, r.value))
        elif r.field == "plays":
            conds.append(_num(plays, r.op, r.value))
        elif r.field == "added_days":
            # "aggiunti negli ultimi N giorni" (lte) / "da più di N giorni" (gte)
            since = now - timedelta(days=r.value)
            conds.append(Track.added_at >= since if r.op != "gte" else Track.added_at <= since)
        elif r.field == "last_played_days":
            # gte N: non ascoltati negli ultimi N giorni (anche mai ascoltati)
            since = now - timedelta(days=r.value)
            if r.op == "gte":
                conds.append(or_(last_played.is_(None), last_played <= since))
            else:
                conds.append(last_played >= since)
        elif r.field == "liked":
            want = r.value if r.op == "is" else not r.value
            conds.append(liked if want else ~liked)

    where = and_(true(), *conds) if rules.match == "all" else or_(false(), *conds)
    q = (
        select(Track)
        .join(Artist, Track.artist_id == Artist.id)
        .join(Album, Track.album_id == Album.id)
        .join(album_artist, Album.artist_id == album_artist.id)
        .where(where)
    )
    order = {
        "random": [func.random()],
        "recent": [Track.added_at.desc(), Track.id.desc()],
        "plays": [plays.desc(), func.lower(Track.title)],
        "title": [func.lower(Track.title)],
        "artist": [func.lower(Artist.name), Album.id, Track.disc_no, Track.track_no],
        "year": [Track.year.desc().nulls_last(), func.lower(Track.title)],
    }[rules.sort]
    q = q.order_by(*order)
    if rules.limit:
        q = q.limit(rules.limit)
    return q
