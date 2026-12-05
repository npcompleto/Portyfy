"""Backup del database SQLite (contiene utenti, playlist, preferiti, cronologia, testi)."""

import logging
import re
import sqlite3
import threading
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

log = logging.getLogger(__name__)

NAME_RE = re.compile(r"^portyfy-\d{8}-\d{6}-\d{6}\.db$")


@dataclass
class BackupInfo:
    name: str
    size: int
    created_at: str


class BackupManager:
    def __init__(self, db_path: Path, backup_dir: Path, keep: int, interval_hours: float):
        self.db_path = db_path
        self.backup_dir = backup_dir
        self.keep = max(1, keep)
        self.interval = interval_hours * 3600
        self.last_error: str | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def create(self) -> BackupInfo:
        """Copia coerente del database (API di backup di SQLite, sicura con l'app attiva)."""
        with self._lock:
            self.backup_dir.mkdir(parents=True, exist_ok=True)
            # nome con i microsecondi: unico e ordinabile alfabeticamente
            stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S-%f")
            dest = self.backup_dir / f"portyfy-{stamp}.db"
            tmp = dest.with_suffix(".part")
            src = sqlite3.connect(self.db_path)
            try:
                out = sqlite3.connect(tmp)
                try:
                    src.backup(out)
                    ok = out.execute("PRAGMA integrity_check").fetchone()[0]
                finally:
                    out.close()
            finally:
                src.close()
            if ok != "ok":
                tmp.unlink(missing_ok=True)
                raise RuntimeError(f"Verifica del backup fallita: {ok}")
            tmp.replace(dest)
            info = self._info(dest)
            self._prune()
            log.info("Backup del database creato: %s", dest.name)
            return info

    def _prune(self) -> None:
        for old in self.list()[self.keep :]:
            (self.backup_dir / old.name).unlink(missing_ok=True)

    @staticmethod
    def _info(path: Path) -> BackupInfo:
        st = path.stat()
        created = datetime.fromtimestamp(st.st_mtime, UTC).isoformat(timespec="seconds")
        return BackupInfo(name=path.name, size=st.st_size, created_at=created)

    def list(self) -> list[BackupInfo]:
        if not self.backup_dir.is_dir():
            return []
        files = [p for p in self.backup_dir.iterdir() if NAME_RE.match(p.name)]
        return [self._info(p) for p in sorted(files, key=lambda p: p.name, reverse=True)]

    def path(self, name: str) -> Path | None:
        """Percorso di un backup esistente (None se il nome non è valido)."""
        if not NAME_RE.match(name):
            return None
        p = self.backup_dir / name
        return p if p.is_file() else None

    def delete(self, name: str) -> bool:
        p = self.path(name)
        if p is None:
            return False
        p.unlink()
        return True

    # --- pianificazione ---------------------------------------------------------

    def start(self) -> None:
        if self.interval <= 0 or self._thread:
            return
        self._thread = threading.Thread(target=self._loop, name="backup", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _due_in(self) -> float:
        latest = self.list()
        if not latest:
            return 60.0  # primo backup poco dopo l'avvio
        age = datetime.now(UTC).timestamp() - (self.backup_dir / latest[0].name).stat().st_mtime
        return max(60.0, self.interval - age)

    def _loop(self) -> None:
        while not self._stop.wait(self._due_in()):
            try:
                self.create()
                self.last_error = None
            except Exception as exc:  # il prossimo tentativo tra un'ora
                self.last_error = str(exc)
                log.exception("Backup automatico fallito")
                if self._stop.wait(3600):
                    break
