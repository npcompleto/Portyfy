"""Coda dei download: esecuzione in thread, stato persistito nel DB, avanzamento in memoria."""

import logging
import shutil
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ..config import Settings
from ..library.scanner import LibraryScanner
from ..models import DownloadJob, utcnow
from .backend import DownloadCanceled, DownloaderBackend, DownloadError
from .metadata import safe_filename
from .tagging import write_tags

log = logging.getLogger(__name__)

ACTIVE = ("queued", "downloading", "converting", "tagging")
FINISHED = ("done", "failed", "canceled")


@dataclass
class NewDownload:
    video_id: str
    url: str
    title: str
    artist: str
    album: str
    year: int | None = None
    source_title: str = ""
    thumbnail: str | None = None


class DownloadManager:
    def __init__(
        self,
        session_factory: sessionmaker[Session],
        settings: Settings,
        scanner: LibraryScanner,
        backend: DownloaderBackend,
        on_imported: Callable[[int], None] | None = None,
    ):
        self.session_factory = session_factory
        self.settings = settings
        self.scanner = scanner
        self.backend = backend
        self.on_imported = on_imported
        self.executor = ThreadPoolExecutor(
            max_workers=max(1, settings.download_concurrency), thread_name_prefix="download"
        )
        self.progress: dict[int, float | None] = {}
        self.cancel_events: dict[int, threading.Event] = {}
        self._lock = threading.Lock()
        self._changed = threading.Condition()
        self.version = 0

    # --- ciclo di vita -------------------------------------------------------

    def start(self) -> None:
        """Rimette in coda i job interrotti da un riavvio e li avvia."""
        with self.session_factory() as db:
            jobs = list(db.scalars(select(DownloadJob).where(DownloadJob.status.in_(ACTIVE))))
            for job in jobs:
                job.status = "queued"
            db.commit()
            ids = [j.id for j in sorted(jobs, key=lambda j: j.id)]
        for job_id in ids:
            self._submit(job_id)

    def shutdown(self) -> None:
        for ev in list(self.cancel_events.values()):
            ev.set()
        self.executor.shutdown(wait=False, cancel_futures=True)

    # --- notifiche -------------------------------------------------------------

    def _notify(self) -> None:
        with self._changed:
            self.version += 1
            self._changed.notify_all()

    def wait_for_change(self, since: int, timeout: float) -> int:
        with self._changed:
            self._changed.wait_for(lambda: self.version != since, timeout=timeout)
            return self.version

    # --- operazioni ------------------------------------------------------------

    def find_existing(self, db: Session, video_id: str) -> DownloadJob | None:
        """Job attivo o completato (con brano ancora in libreria) per lo stesso video."""
        return db.scalar(
            select(DownloadJob)
            .where(
                DownloadJob.video_id == video_id,
                (DownloadJob.status.in_(ACTIVE))
                | ((DownloadJob.status == "done") & DownloadJob.track_id.is_not(None)),
            )
            .order_by(DownloadJob.id.desc())
        )

    def enqueue(
        self, db: Session, user_id: int, items: list[NewDownload]
    ) -> tuple[list[DownloadJob], list[dict]]:
        created, skipped = [], []
        for item in items:
            existing = self.find_existing(db, item.video_id)
            if existing:
                reason = "già in libreria" if existing.status == "done" else "già in coda"
                skipped.append({"video_id": item.video_id, "title": item.title, "reason": reason})
                continue
            job = DownloadJob(
                user_id=user_id,
                video_id=item.video_id,
                url=item.url,
                source_title=item.source_title,
                thumbnail=item.thumbnail,
                title=item.title.strip(),
                artist=item.artist.strip(),
                album=item.album.strip() or item.title.strip(),
                year=item.year,
            )
            db.add(job)
            db.flush()
            created.append(job)
        db.commit()
        for job in created:
            self._submit(job.id)
        self._notify()
        return created, skipped

    def cancel(self, db: Session, job: DownloadJob) -> None:
        if job.status not in ACTIVE:
            return
        ev = self.cancel_events.get(job.id)
        if ev:
            ev.set()  # il thread di lavoro segnerà il job come annullato
        if job.status == "queued":
            job.status = "canceled"
            job.finished_at = utcnow()
            db.commit()
        self._notify()

    def retry(self, db: Session, job: DownloadJob) -> None:
        if job.status not in ("failed", "canceled"):
            return
        job.status = "queued"
        job.error = None
        job.finished_at = None
        db.commit()
        self._submit(job.id)
        self._notify()

    def remove(self, db: Session, job: DownloadJob) -> None:
        if job.status in ACTIVE:
            self.cancel(db, job)
        db.delete(job)
        db.commit()
        self._notify()

    # --- esecuzione ------------------------------------------------------------

    def _submit(self, job_id: int) -> None:
        self.cancel_events[job_id] = threading.Event()
        self.executor.submit(self._run, job_id)

    def _set(self, job_id: int, **fields) -> None:
        with self.session_factory() as db:
            job = db.get(DownloadJob, job_id)
            if job is None:
                return
            for k, v in fields.items():
                setattr(job, k, v)
            db.commit()
        self._notify()

    def _progress(self, job_id: int, phase: str, pct: float | None) -> None:
        with self._lock:
            prev = self.progress.get(job_id)
            self.progress[job_id] = pct
        if phase == "converting":
            self._set(job_id, status="converting")
        elif pct is None or prev is None or abs(pct - prev) >= 1:
            self._notify()

    def _run(self, job_id: int) -> None:
        cancel = self.cancel_events.setdefault(job_id, threading.Event())
        with self.session_factory() as db:
            job = db.get(DownloadJob, job_id)
            if job is None or job.status != "queued" or cancel.is_set():
                self.cancel_events.pop(job_id, None)
                return
            job.status = "downloading"
            db.commit()
            snapshot = {
                c: getattr(job, c) for c in ("url", "video_id", "title", "artist", "album", "year")
            }
        self._notify()

        workdir = self.settings.tmp_dir / f"job_{job_id}"
        shutil.rmtree(workdir, ignore_errors=True)
        workdir.mkdir(parents=True)
        try:
            audio = self.backend.download(
                snapshot["url"], workdir, lambda ph, p: self._progress(job_id, ph, p), cancel
            )
            if cancel.is_set():
                raise DownloadCanceled()
            self._set(job_id, status="tagging")
            write_tags(
                audio.path,
                title=snapshot["title"],
                artist=snapshot["artist"],
                album=snapshot["album"],
                year=snapshot["year"],
                source_url=snapshot["url"],
                video_id=snapshot["video_id"],
                cover=self.backend.cover(audio.info),
            )
            dest = self._destination(snapshot["artist"], snapshot["album"], snapshot["title"])
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(audio.path, dest)
            track_id = self.scanner.import_file(dest)
            if self.on_imported:
                # es. ricerca del testo: non deve far fallire il download
                try:
                    self.on_imported(track_id)
                except Exception:
                    log.warning(
                        "Post-elaborazione fallita per il brano %s", track_id, exc_info=True
                    )
            self._set(job_id, status="done", track_id=track_id, finished_at=utcnow())
            log.info("Download completato: %s -> %s", snapshot["url"], dest)
        except DownloadCanceled:
            self._set(job_id, status="canceled", finished_at=utcnow())
        except DownloadError as exc:
            self._set(job_id, status="failed", error=str(exc), finished_at=utcnow())
        except Exception as exc:
            log.exception("Download %s fallito", job_id)
            self._set(job_id, status="failed", error=f"Errore interno: {exc}", finished_at=utcnow())
        finally:
            shutil.rmtree(workdir, ignore_errors=True)
            self.progress.pop(job_id, None)
            self.cancel_events.pop(job_id, None)

    def _destination(self, artist: str, album: str, title: str) -> Path:
        folder = self.settings.music_dir / safe_filename(artist) / safe_filename(album)
        base = safe_filename(title)
        dest = folder / f"{base}.mp3"
        n = 2
        while dest.exists():
            dest = folder / f"{base} ({n}).mp3"
            n += 1
        return dest
