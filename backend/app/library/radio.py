"""Radio: mix automatico di brani simili a un seme (brano, artista o genere)."""

import random
from collections import Counter
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Album, PlayEvent, Track, utcnow


def _norm(genre: str | None) -> set[str]:
    if not genre:
        return set()
    parts = genre.replace(";", "/").replace(",", "/").split("/")
    return {p.strip().lower() for p in parts if p.strip()}


def build_radio(
    db: Session,
    user_id: int,
    *,
    track_id: int | None = None,
    artist_id: int | None = None,
    genre: str | None = None,
    limit: int = 50,
    exclude: set[int] | None = None,
    rng: random.Random | None = None,
) -> list[int]:
    """Ritorna gli id dei brani, il seme (se brano) per primo."""
    rng = rng or random.Random()
    rows = db.execute(
        select(Track.id, Track.artist_id, Album.artist_id, Track.genre, Track.year).join(
            Album, Track.album_id == Album.id
        )
    ).all()
    if not rows:
        return []
    by_id = {r[0]: r for r in rows}

    seed_artists: set[int] = set()
    seed_genres: set[str] = set()
    seed_year: int | None = None
    if track_id is not None:
        seed = by_id.get(track_id)
        if seed is None:
            return []
        seed_artists = {seed[1], seed[2]}
        seed_genres = _norm(seed[3])
        seed_year = seed[4]
    if artist_id is not None:
        seed_artists = {artist_id}
        mine = [r for r in rows if artist_id in (r[1], r[2])]
        genres = Counter(g for r in mine for g in _norm(r[3]))
        seed_genres = {g for g, _ in genres.most_common(3)}
        years = sorted(r[4] for r in mine if r[4])
        seed_year = years[len(years) // 2] if years else None
    if genre:
        seed_genres = _norm(genre)

    since = utcnow() - timedelta(hours=3)
    recent = set(
        db.scalars(
            select(PlayEvent.track_id).where(
                PlayEvent.user_id == user_id, PlayEvent.played_at >= since
            )
        )
    )
    skip = (exclude or set()) | ({track_id} if track_id is not None else set())

    scored: list[tuple[float, int, int]] = []
    for tid, artist, album_artist, g, year in rows:
        if tid in skip:
            continue
        score = 0.0
        if seed_artists & {artist, album_artist}:
            score += 3
        if seed_genres and (shared := seed_genres & _norm(g)):
            score += 2 + 0.5 * (len(shared) - 1)
        if seed_year and year and abs(seed_year - year) <= 5:
            score += 1
        if genre and score == 0:
            continue  # radio di genere: solo brani del genere
        if tid in recent:
            score -= 2
        scored.append((score + rng.random() * 1.5, tid, artist))
    scored.sort(reverse=True)

    # al massimo 3 brani per artista prima di riempire con il resto
    result: list[int] = [track_id] if track_id is not None else []
    per_artist: Counter[int] = Counter()
    leftovers: list[int] = []
    for _score, tid, artist in scored:
        if len(result) >= limit:
            break
        if per_artist[artist] >= 3:
            leftovers.append(tid)
            continue
        per_artist[artist] += 1
        result.append(tid)
    result.extend(leftovers[: max(0, limit - len(result))])
    return result[:limit]
