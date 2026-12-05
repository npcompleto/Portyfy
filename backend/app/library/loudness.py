"""Volume dei brani: tag ReplayGain esistenti oppure analisi EBU R128 con ffmpeg."""

import logging
import re
import shutil
import subprocess
import threading
from dataclasses import asdict, dataclass
from pathlib import Path

import mutagen
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from ..models import Track, utcnow

log = logging.getLogger(__name__)

REFERENCE_LUFS = -18.0  # riferimento ReplayGain 2.0
_NUM = re.compile(r"[-+]?\d+(?:\.\d+)?")


@dataclass
class Gain:
    track_gain: float | None = None
    track_peak: float | None = None
    album_gain: float | None = None
    album_peak: float | None = None


def _num(value) -> float | None:
    if value is None:
        return None
    if isinstance(value, bytes):
        value = value.decode("utf-8", "ignore")
    if isinstance(value, list):
        value = value[0] if value else None
        return _num(value)
    m = _NUM.search(str(value))
    return float(m.group()) if m else None


def read_replaygain(path: Path) -> Gain:
    """Legge i tag ReplayGain (ID3 TXXX/RVA2, Vorbis/FLAC/Opus, MP4)."""
    g = Gain()
    try:
        f = mutagen.File(path)
    except Exception:
        return g
    if f is None or f.tags is None:
        return g
    tags = f.tags
    values: dict[str, object] = {}
    try:
        if hasattr(tags, "getall"):  # ID3
            for frame in tags.getall("TXXX"):
                values[frame.desc.lower()] = frame.text
            for frame in tags.getall("RVA2"):
                kind = frame.desc.lower()
                if kind in ("track", "album"):
                    values.setdefault(f"replaygain_{kind}_gain", frame.gain)
                    values.setdefault(f"replaygain_{kind}_peak", frame.peak)
        else:
            for key, val in tags.items():
                k = key.lower().removeprefix("----:com.apple.itunes:")
                values[k] = val
    except Exception:
        log.debug("Tag ReplayGain non leggibili in %s", path, exc_info=True)
        return g

    g.track_gain = _num(values.get("replaygain_track_gain"))
    g.track_peak = _num(values.get("replaygain_track_peak"))
    g.album_gain = _num(values.get("replaygain_album_gain"))
    g.album_peak = _num(values.get("replaygain_album_peak"))
    # Opus: R128_*_GAIN in Q7.8 rispetto a -23 LUFS
    if g.track_gain is None and (r128 := _num(values.get("r128_track_gain"))) is not None:
        g.track_gain = r128 / 256 + 5
    if g.album_gain is None and (r128 := _num(values.get("r128_album_gain"))) is not None:
        g.album_gain = r128 / 256 + 5
    return g


_INTEGRATED = re.compile(r"I:\s*(-?\d+(?:\.\d+)?)\s*LUFS")
_PEAK = re.compile(r"Peak:\s*(-?(?:\d+(?:\.\d+)?|inf))\s*dBFS")


def analyze(path: Path, timeout: float = 600) -> Gain | None:
    """Misura la loudness integrata (EBU R128) e il picco reale con ffmpeg."""
    if shutil.which("ffmpeg") is None:
        return None
    try:
        proc = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-nostats",
                "-i",
                str(path),
                "-map",
                "0:a:0",
                "-af",
                "ebur128=peak=true",
                "-f",
                "null",
                "-",
            ],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        log.warning("Analisi del volume fallita per %s", path, exc_info=True)
        return None
    out = proc.stderr
    summary = out[out.rfind("Summary:") :] if "Summary:" in out else out
    integrated = _INTEGRATED.findall(summary)
    if proc.returncode != 0 or not integrated:
        return None
    lufs = float(integrated[-1])
    if lufs <= -70:  # silenzio
        return Gain(track_gain=0.0, track_peak=0.0)
    peak = None
    if (peaks := _PEAK.findall(summary)) and peaks[-1] != "-inf":
        peak = round(10 ** (float(peaks[-1]) / 20), 6)
    return Gain(track_gain=round(REFERENCE_LUFS - lufs, 2), track_peak=peak)


def apply(track: Track, g: Gain) -> None:
    track.rg_track_gain = g.track_gain
    track.rg_track_peak = g.track_peak
    track.rg_album_gain = g.album_gain
    track.rg_album_peak = g.album_peak


@dataclass
class AnalysisStatus:
    running: bool = False
    total: int = 0
    done: int = 0
    analyzed: int = 0
    failed: int = 0
    finished_at: str | None = None


class LoudnessAnalyzer:
    """Completa il volume dei brani senza ReplayGain (in background, uno alla volta)."""

    def __init__(self, session_factory: sessionmaker[Session], music_dir: Path):
        self.session_factory = session_factory
        self.music_dir = music_dir
        self.status = AnalysisStatus()
        self._lock = threading.Lock()

    def analyze_track(self, track_id: int) -> bool:
        with self.session_factory() as db:
            track = db.get(Track, track_id)
            if track is None:
                return False
            path = self.music_dir / track.path
            g = read_replaygain(path)
            if g.track_gain is None:
                g = analyze(path)
            if g is None or g.track_gain is None:
                return False
            apply(track, g)
            db.commit()
            return True

    def start(self) -> bool:
        with self._lock:
            if self.status.running:
                return False
            self.status = AnalysisStatus(running=True)
        threading.Thread(target=self._run, name="loudness", daemon=True).start()
        return True

    def _run(self) -> None:
        st = self.status
        try:
            with self.session_factory() as db:
                ids = list(db.scalars(select(Track.id).where(Track.rg_track_gain.is_(None))))
            st.total = len(ids)
            for tid in ids:
                try:
                    if self.analyze_track(tid):
                        st.analyzed += 1
                    else:
                        st.failed += 1
                except Exception:
                    log.warning("Analisi del brano %s fallita", tid, exc_info=True)
                    st.failed += 1
                st.done += 1
        finally:
            st.running = False
            st.finished_at = utcnow().isoformat()

    def status_dict(self) -> dict:
        return asdict(self.status)
