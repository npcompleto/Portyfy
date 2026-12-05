"""Transcodifica al volo (MP3 a bitrate ridotto) con cache su disco."""

import logging
import shutil
import subprocess
import threading
from collections import defaultdict
from pathlib import Path

log = logging.getLogger(__name__)

QUALITIES = {"normal": 160, "low": 96}


class TranscodeError(Exception):
    pass


class Transcoder:
    def __init__(self, cache_dir: Path, max_mb: int):
        self.cache_dir = cache_dir
        self.max_bytes = max_mb * 1024 * 1024
        self._locks: defaultdict[str, threading.Lock] = defaultdict(threading.Lock)
        self._guard = threading.Lock()

    @staticmethod
    def available() -> bool:
        return shutil.which("ffmpeg") is not None

    def get(self, source: Path, key: str, kbps: int, timeout: float = 300) -> Path:
        """Ritorna il file transcodificato (lo crea se manca). `key` identifica la versione."""
        if not self.available():
            raise TranscodeError("ffmpeg non disponibile")
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        dest = self.cache_dir / f"{key}_{kbps}k.mp3"
        with self._guard:
            lock = self._locks[dest.name]
        with lock:
            if dest.is_file():
                dest.touch()  # ultimo utilizzo, per la pulizia LRU
                return dest
            tmp = dest.with_suffix(".part")
            cmd = [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                str(source),
                "-map",
                "0:a:0",
                "-vn",
                "-map_metadata",
                "-1",
                "-c:a",
                "libmp3lame",
                "-b:a",
                f"{kbps}k",
                "-f",
                "mp3",
                str(tmp),
            ]
            try:
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
            except (OSError, subprocess.TimeoutExpired) as exc:
                tmp.unlink(missing_ok=True)
                raise TranscodeError(str(exc)) from exc
            if proc.returncode != 0 or not tmp.is_file():
                tmp.unlink(missing_ok=True)
                raise TranscodeError(proc.stderr.strip()[-300:] or "ffmpeg fallito")
            tmp.replace(dest)
        self._prune(keep=dest)
        return dest

    def _prune(self, keep: Path) -> None:
        files = [f for f in self.cache_dir.glob("*.mp3") if f != keep]
        total = sum(f.stat().st_size for f in files) + keep.stat().st_size
        if total <= self.max_bytes:
            return
        for f in sorted(files, key=lambda f: f.stat().st_mtime):
            size = f.stat().st_size
            f.unlink(missing_ok=True)
            total -= size
            if total <= self.max_bytes:
                break

    def invalidate(self, prefix: str) -> None:
        for f in self.cache_dir.glob(f"{prefix}_*.mp3"):
            f.unlink(missing_ok=True)
