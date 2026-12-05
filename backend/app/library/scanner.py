"""Scansione incrementale della cartella musicale."""

import logging
import os
import re
import threading
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path

import mutagen
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from ..models import Album, Artist, Track
from .covers import embedded_cover, folder_cover, save_cover
from .loudness import apply as apply_gain
from .loudness import read_replaygain

log = logging.getLogger(__name__)

AUDIO_EXTS = {".mp3", ".flac", ".m4a", ".mp4", ".aac", ".ogg", ".oga", ".opus", ".wav"}
UNKNOWN_ARTIST = "Artista sconosciuto"
UNKNOWN_ALBUM = "Album sconosciuto"


@dataclass
class TrackTags:
    title: str
    artist: str
    album_artist: str
    album: str
    track_no: int | None
    disc_no: int | None
    year: int | None
    genre: str | None
    duration: float
    bitrate: int | None = None


def _int_prefix(value: str | None) -> int | None:
    if not value:
        return None
    m = re.match(r"\s*(\d+)", value)
    return int(m.group(1)) if m else None


def _year(value: str | None) -> int | None:
    if not value:
        return None
    m = re.search(r"(\d{4})", value)
    return int(m.group(1)) if m else None


def read_tags(path: Path) -> TrackTags | None:
    audio = mutagen.File(path, easy=True)
    if audio is None:
        return None
    tags = audio.tags or {}

    def first(key: str) -> str | None:
        try:
            values = tags.get(key)
        except (KeyError, ValueError):
            return None
        if not values:
            return None
        v = str(values[0]).strip()
        return v or None

    artist = first("artist") or UNKNOWN_ARTIST
    return TrackTags(
        title=first("title") or path.stem,
        artist=artist,
        album_artist=first("albumartist") or artist,
        album=first("album") or UNKNOWN_ALBUM,
        track_no=_int_prefix(first("tracknumber")),
        disc_no=_int_prefix(first("discnumber")),
        year=_year(first("date") or first("year")),
        genre=first("genre"),
        duration=float(getattr(audio.info, "length", 0) or 0),
        bitrate=round(br / 1000) if (br := getattr(audio.info, "bitrate", 0)) else None,
    )


@dataclass
class ScanResult:
    added: int = 0
    updated: int = 0
    removed: int = 0
    unchanged: int = 0
    errors: list[str] = field(default_factory=list)
    seconds: float = 0


class _Cache:
    def __init__(self, db: Session):
        self.db = db
        self.artists: dict[str, Artist] = {}
        self.albums: dict[tuple[str, int], Album] = {}

    def artist(self, name: str) -> Artist:
        key = name.casefold()
        if key not in self.artists:
            a = self.db.scalar(select(Artist).where(Artist.name == name))
            if a is None:
                a = Artist(name=name)
                self.db.add(a)
                self.db.flush()
            self.artists[key] = a
        return self.artists[key]

    def album(self, title: str, artist: Artist, year: int | None) -> Album:
        key = (title.casefold(), artist.id)
        if key not in self.albums:
            al = self.db.scalar(
                select(Album).where(Album.title == title, Album.artist_id == artist.id)
            )
            if al is None:
                al = Album(title=title, artist_id=artist.id, year=year)
                self.db.add(al)
                self.db.flush()
            self.albums[key] = al
        al = self.albums[key]
        if al.year is None and year:
            al.year = year
        return al


def iter_audio_files(root: Path):
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = [d for d in dirnames if not d.startswith(".")]
        for name in filenames:
            if not name.startswith(".") and Path(name).suffix.lower() in AUDIO_EXTS:
                yield Path(dirpath) / name


def _import(
    db: Session,
    cache: _Cache,
    file: Path,
    rel: str,
    st: os.stat_result,
    track: Track | None,
    covers_dir: Path,
) -> bool | None:
    """Crea/aggiorna il brano: True se creato, False se aggiornato, None se illeggibile."""
    tags = read_tags(file)
    if tags is None:
        return None
    artist = cache.artist(tags.artist)
    album_artist = cache.artist(tags.album_artist)
    album = cache.album(tags.album, album_artist, tags.year)
    created = track is None
    if track is None:
        track = Track(path=rel)
        db.add(track)
    track.title = tags.title
    track.artist_id = artist.id
    track.album_id = album.id
    track.track_no = tags.track_no
    track.disc_no = tags.disc_no
    track.year = tags.year
    track.genre = tags.genre
    track.duration = tags.duration
    track.mtime = st.st_mtime
    track.size = st.st_size
    track.bitrate = tags.bitrate
    gain = read_replaygain(file)
    # i valori misurati con ffmpeg restano finché il file non porta tag propri
    if gain.track_gain is not None or created:
        apply_gain(track, gain)

    if album.cover is None:
        data = embedded_cover(file) or folder_cover(file.parent)
        name = f"album_{album.id}.jpg"
        if data and save_cover(data, covers_dir / name):
            album.cover = name
    return created


def import_file(db: Session, music_dir: Path, covers_dir: Path, file: Path) -> Track:
    """Importa (o aggiorna) un singolo file già presente in music_dir."""
    music_dir = music_dir.resolve()
    file = file.resolve()
    rel = file.relative_to(music_dir).as_posix()
    track = db.scalar(select(Track).where(Track.path == rel))
    if _import(db, _Cache(db), file, rel, file.stat(), track, covers_dir) is None:
        raise ValueError(f"Formato audio non riconosciuto: {rel}")
    db.commit()
    return db.scalar(select(Track).where(Track.path == rel))


def scan_library(db: Session, music_dir: Path, covers_dir: Path) -> ScanResult:
    started = time.monotonic()
    result = ScanResult()
    music_dir = music_dir.resolve()
    existing = {t.path: t for t in db.scalars(select(Track))}
    seen: set[str] = set()
    cache = _Cache(db)

    for file in iter_audio_files(music_dir):
        rel = file.relative_to(music_dir).as_posix()
        seen.add(rel)
        try:
            st = file.stat()
            track = existing.get(rel)
            # bitrate assente = brano importato da una versione precedente: si rilegge
            # una volta per acquisire bitrate e tag ReplayGain
            if (
                track
                and track.mtime == st.st_mtime
                and track.size == st.st_size
                and track.bitrate is not None
            ):
                result.unchanged += 1
                continue
            created = _import(db, cache, file, rel, st, track, covers_dir)
            if created is None:
                result.errors.append(f"{rel}: formato non riconosciuto")
            elif created:
                result.added += 1
            else:
                result.updated += 1
        except Exception as exc:  # un file rotto non deve fermare la scansione
            log.warning("Errore leggendo %s", rel, exc_info=True)
            result.errors.append(f"{rel}: {exc}")

    missing = [t.id for p, t in existing.items() if p not in seen]
    if missing:
        db.execute(delete(Track).where(Track.id.in_(missing)))
        result.removed = len(missing)
    db.flush()
    _remove_orphans(db, covers_dir)
    db.commit()
    result.seconds = round(time.monotonic() - started, 2)
    return result


def _remove_orphans(db: Session, covers_dir: Path) -> None:
    used_albums = select(Track.album_id).distinct()
    for album in db.scalars(select(Album).where(Album.id.not_in(used_albums))):
        if album.cover:
            (covers_dir / album.cover).unlink(missing_ok=True)
        db.delete(album)
    db.flush()
    used_artists = select(Track.artist_id).union(select(Album.artist_id))
    db.execute(delete(Artist).where(Artist.id.not_in(used_artists)))


class LibraryScanner:
    """Esegue le scansioni in un thread, una alla volta, e ne espone lo stato."""

    def __init__(self, session_factory: sessionmaker[Session], music_dir: Path, covers_dir: Path):
        self.session_factory = session_factory
        self.music_dir = music_dir
        self.covers_dir = covers_dir
        self._lock = threading.Lock()
        self.running = False
        self.last_result: ScanResult | None = None

    def status(self) -> dict:
        return {
            "running": self.running,
            "last_result": asdict(self.last_result) if self.last_result else None,
        }

    def run(self) -> ScanResult | None:
        if not self._lock.acquire(blocking=False):
            return None
        self.running = True
        try:
            with self.session_factory() as db:
                self.last_result = scan_library(db, self.music_dir, self.covers_dir)
            log.info("Scansione completata: %s", self.last_result)
            return self.last_result
        finally:
            self.running = False
            self._lock.release()

    def import_file(self, file: Path) -> int:
        """Importa un file attendendo l'eventuale scansione in corso. Ritorna l'id del brano."""
        with self._lock, self.session_factory() as db:
            return import_file(db, self.music_dir, self.covers_dir, file).id

    def reimport(self, files: list[Path]) -> list[int]:
        """Rilegge i file indicati (es. dopo una modifica dei tag) e pulisce gli orfani."""
        with self._lock, self.session_factory() as db:
            ids = [import_file(db, self.music_dir, self.covers_dir, f).id for f in files]
            _remove_orphans(db, self.covers_dir)
            db.commit()
            return ids

    def start_background(self) -> bool:
        if self.running:
            return False
        threading.Thread(target=self.run, name="library-scan", daemon=True).start()
        return True
