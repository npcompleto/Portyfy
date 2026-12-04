"""Risoluzione dei testi: modifica manuale > file .lrc > tag del file > LRCLIB."""

import logging
import threading
import time
from dataclasses import asdict, dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, sessionmaker

from ..config import Settings
from ..models import Album, Lyrics, Track, utcnow
from .local import read_embedded, read_lrc_file, write_lrc_file
from .lrc import ParsedLyrics, parse
from .lrclib import LrcLibRecord, LyricsProvider, LyricsServiceError

log = logging.getLogger(__name__)

NOT_FOUND_TTL = timedelta(days=7)
MAX_DURATION_DIFF = 10  # secondi di tolleranza per accettare un risultato di ricerca


@dataclass
class LyricsResult:
    found: bool
    source: str | None = None  # manual | lrclib | lrc_file | embedded
    raw: str = ""
    parsed: ParsedLyrics | None = None
    instrumental: bool = False
    offset_ms: int = 0
    lrclib_id: int | None = None
    error: str | None = None


@dataclass
class BulkStatus:
    running: bool = False
    total: int = 0
    done: int = 0
    found: int = 0
    error: str | None = None
    finished_at: str | None = None


def _aware(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def best_match(records: list[LrcLibRecord], duration: float) -> LrcLibRecord | None:
    """Sceglie il risultato con durata compatibile, preferendo i testi sincronizzati."""
    candidates = [
        r
        for r in records
        if (r.synced or r.plain or r.instrumental)
        and (not duration or not r.duration or abs(r.duration - duration) <= MAX_DURATION_DIFF)
    ]
    if not candidates:
        return None
    return min(candidates, key=lambda r: (r.synced is None, abs(r.duration - duration)))


class LyricsService:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        settings: Settings,
        provider: LyricsProvider,
    ):
        self.session_factory = session_factory
        self.settings = settings
        self.provider = provider
        self.bulk = BulkStatus()
        self._bulk_lock = threading.Lock()

    # --- utilità -------------------------------------------------------------

    def audio_path(self, track: Track) -> Path:
        return self.settings.music_dir / track.path

    @staticmethod
    def _result(source: str, raw: str, row: Lyrics | None, **extra) -> LyricsResult:
        return LyricsResult(
            found=True,
            source=source,
            raw=raw,
            parsed=parse(raw) if raw else None,
            offset_ms=row.offset_ms if row else 0,
            **extra,
        )

    def _row(self, db: Session, track_id: int) -> Lyrics:
        row = db.get(Lyrics, track_id)
        if row is None:
            row = Lyrics(track_id=track_id, source="none")
            db.add(row)
        return row

    def _save_file(self, track: Track, text: str) -> None:
        if not self.settings.lyrics_save_files or not text:
            return
        try:
            write_lrc_file(self.audio_path(track), text)
        except OSError:
            log.warning("Impossibile scrivere il file .lrc per %s", track.path, exc_info=True)

    # --- lettura ---------------------------------------------------------------

    def resolve(self, db: Session, track: Track, allow_remote: bool = True) -> LyricsResult:
        row = db.get(Lyrics, track.id)
        if row and row.source == "manual":
            return self._result(
                "manual", row.text, row, instrumental=row.instrumental, lrclib_id=row.lrclib_id
            )

        path = self.audio_path(track)
        if text := read_lrc_file(path):
            return self._result("lrc_file", text, row)
        if text := read_embedded(path):
            return self._result("embedded", text, row)

        if row and row.source == "lrclib":
            return self._result(
                "lrclib", row.text, row, instrumental=row.instrumental, lrclib_id=row.lrclib_id
            )
        if row and row.source == "none" and utcnow() - _aware(row.updated_at) < NOT_FOUND_TTL:
            return LyricsResult(found=False, offset_ms=row.offset_ms)
        if not allow_remote:
            return LyricsResult(found=False, offset_ms=row.offset_ms if row else 0)

        try:
            record = self._lookup_remote(track)
        except LyricsServiceError as exc:
            return LyricsResult(found=False, offset_ms=row.offset_ms if row else 0, error=str(exc))
        row = self._row(db, track.id)
        self._apply_record(row, record)
        db.commit()
        if record is None:
            return LyricsResult(found=False, offset_ms=row.offset_ms)
        self._save_file(track, row.text)
        return self._result(
            "lrclib", row.text, row, instrumental=row.instrumental, lrclib_id=row.lrclib_id
        )

    def _lookup_remote(self, track: Track) -> LrcLibRecord | None:
        artist, title = track.artist.name, track.title
        record = self.provider.get(artist, title, track.album.title, track.duration)
        if record:
            return record
        return best_match(self.provider.search(f"{artist} {title}"), track.duration)

    @staticmethod
    def _apply_record(row: Lyrics, record: LrcLibRecord | None) -> None:
        row.updated_at = utcnow()
        if record is None:
            row.source, row.text, row.lrclib_id, row.instrumental = "none", "", None, False
            return
        row.source = "lrclib"
        row.text = record.synced or record.plain or ""
        row.lrclib_id = record.id
        row.instrumental = record.instrumental

    def search(self, query: str) -> list[LrcLibRecord]:
        return self.provider.search(query)

    # --- modifiche -------------------------------------------------------------

    def set_text(self, db: Session, track: Track, text: str) -> LyricsResult:
        row = self._row(db, track.id)
        row.source, row.text, row.lrclib_id, row.instrumental = "manual", text.strip(), None, False
        row.updated_at = utcnow()
        db.commit()
        self._save_file(track, row.text)
        return self.resolve(db, track, allow_remote=False)

    def link(self, db: Session, track: Track, record_id: int) -> LyricsResult | None:
        record = self.provider.get_by_id(record_id)
        if record is None:
            return None
        row = self._row(db, track.id)
        self._apply_record(row, record)
        # una scelta esplicita vale più di file e tag
        row.source = "manual"
        row.lrclib_id = record.id
        db.commit()
        self._save_file(track, row.text)
        return self.resolve(db, track, allow_remote=False)

    def set_offset(self, db: Session, track: Track, offset_ms: int) -> None:
        row = db.get(Lyrics, track.id)
        if row is None:
            row = Lyrics(track_id=track.id, source="local")
            db.add(row)
        row.offset_ms = offset_ms
        db.commit()

    def reset(self, db: Session, track: Track) -> LyricsResult:
        """Dimentica modifiche e cache: il testo viene cercato di nuovo."""
        row = db.get(Lyrics, track.id)
        if row:
            db.delete(row)
            db.commit()
        return self.resolve(db, track)

    # --- in background -----------------------------------------------------------

    def _load(self, db: Session, track_id: int) -> Track | None:
        return db.scalars(
            select(Track)
            .options(joinedload(Track.artist), joinedload(Track.album).joinedload(Album.artist))
            .where(Track.id == track_id)
        ).first()

    def fetch_for_track(self, track_id: int) -> None:
        """Cerca il testo di un brano senza propagare errori (es. dopo un download)."""
        try:
            with self.session_factory() as db:
                track = self._load(db, track_id)
                if track:
                    self.resolve(db, track)
        except Exception:
            log.warning("Ricerca testo fallita per il brano %s", track_id, exc_info=True)

    def missing_track_ids(self, db: Session) -> list[int]:
        rows = {r.track_id: r for r in db.scalars(select(Lyrics))}
        now = utcnow()
        ids = []
        for track_id in db.scalars(select(Track.id).order_by(Track.id)):
            row = rows.get(track_id)
            if row is None or row.source == "local":
                ids.append(track_id)
            elif row.source == "none" and now - _aware(row.updated_at) >= NOT_FOUND_TTL:
                ids.append(track_id)
        return ids

    def start_fetch_missing(self) -> bool:
        with self._bulk_lock:
            if self.bulk.running:
                return False
            self.bulk = BulkStatus(running=True)
        threading.Thread(target=self._fetch_missing, name="lyrics-fetch", daemon=True).start()
        return True

    def _fetch_missing(self, pause: float = 0.2) -> None:
        status = self.bulk
        failures = 0
        try:
            with self.session_factory() as db:
                ids = self.missing_track_ids(db)
                status.total = len(ids)
                for track_id in ids:
                    track = self._load(db, track_id)
                    if track:
                        result = self.resolve(db, track)
                        if result.found:
                            status.found += 1
                        if result.error:
                            failures += 1
                            if failures >= 3:
                                status.error = result.error
                                break
                        else:
                            failures = 0
                            if result.source == "lrclib" or not result.found:
                                time.sleep(pause)
                    status.done += 1
        except Exception as exc:
            log.exception("Recupero testi interrotto")
            status.error = str(exc)
        finally:
            status.running = False
            status.finished_at = utcnow().isoformat()

    def bulk_status(self) -> dict:
        return asdict(self.bulk)
