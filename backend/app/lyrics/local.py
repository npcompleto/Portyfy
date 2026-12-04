"""Testi presenti accanto al file audio (.lrc) o incorporati nei tag."""

import logging
from pathlib import Path

import mutagen
from mutagen.id3 import ID3, USLT

from .lrc import LyricLine, to_lrc

log = logging.getLogger(__name__)


def lrc_path(audio: Path) -> Path:
    return audio.with_suffix(".lrc")


def read_lrc_file(audio: Path) -> str | None:
    for candidate in (lrc_path(audio), audio.with_suffix(".LRC"), audio.with_suffix(".txt")):
        if candidate.is_file():
            try:
                text = candidate.read_text(encoding="utf-8-sig", errors="replace").strip()
            except OSError:
                continue
            if text:
                return text
    return None


def read_embedded(audio: Path) -> str | None:
    try:
        f = mutagen.File(audio)
    except Exception:
        return None
    if f is None or f.tags is None:
        return None
    tags = f.tags
    try:
        if hasattr(tags, "getall"):  # ID3
            sylt = tags.getall("SYLT")
            if sylt and sylt[0].text:
                # SYLT: [(testo, ms), ...] con formato tempo in millisecondi (format=2)
                frame = sylt[0]
                if frame.format == 2:
                    lines = [LyricLine(time=ms / 1000, text=t.strip()) for t, ms in frame.text]
                    return to_lrc(lines)
            for frame in tags.getall("USLT"):
                if frame.text and frame.text.strip():
                    return frame.text.strip()
            return None
        for key in ("lyrics", "LYRICS", "unsyncedlyrics", "UNSYNCEDLYRICS", "\xa9lyr"):
            value = tags.get(key)
            if value:
                text = str(value[0]).strip()
                if text:
                    return text
    except Exception:
        log.debug("Testo incorporato non leggibile in %s", audio, exc_info=True)
    return None


def write_lrc_file(audio: Path, text: str) -> None:
    lrc_path(audio).write_text(text.strip() + "\n", encoding="utf-8")


def embed_in_mp3(audio: Path, text: str) -> bool:
    """Scrive il testo (LRC o semplice) nel tag USLT di un MP3."""
    if audio.suffix.lower() != ".mp3":
        return False
    tags = ID3(audio)
    tags.delall("USLT")
    tags.add(USLT(encoding=3, lang="ita", desc="", text=text))
    tags.save(audio, v2_version=3)
    return True
