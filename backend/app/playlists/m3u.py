"""Import/export di playlist in formato M3U/M3U8."""

import re
from dataclasses import dataclass
from pathlib import PurePosixPath, PureWindowsPath

from ..models import Track


@dataclass
class M3UItem:
    path: str
    title: str | None = None  # "Artista - Titolo" dalla riga #EXTINF
    duration: int | None = None


def export_m3u(name: str, tracks: list[Track]) -> str:
    """Percorsi relativi alla cartella musicale: la playlist funziona anche altrove."""
    lines = ["#EXTM3U", f"#PLAYLIST:{name}"]
    for t in tracks:
        lines.append(f"#EXTINF:{round(t.duration)},{t.artist.name} - {t.title}")
        lines.append(t.path)
    return "\n".join(lines) + "\n"


_EXTINF = re.compile(r"#EXTINF:\s*(-?\d+)[^,]*,(.*)")


def parse_m3u(text: str) -> tuple[str | None, list[M3UItem]]:
    name = None
    items: list[M3UItem] = []
    pending: tuple[int | None, str | None] = (None, None)
    for raw in text.replace("\r", "").split("\n"):
        line = raw.strip().lstrip("﻿")
        if not line:
            continue
        if line.startswith("#PLAYLIST:"):
            name = line.removeprefix("#PLAYLIST:").strip() or None
        elif m := _EXTINF.match(line):
            dur = int(m.group(1))
            pending = (dur if dur >= 0 else None, m.group(2).strip() or None)
        elif line.startswith("#"):
            continue
        else:
            items.append(M3UItem(path=line, title=pending[1], duration=pending[0]))
            pending = (None, None)
    return name, items


def _norm(s: str) -> str:
    return re.sub(r"\s+", " ", s).strip().casefold()


def _parts(path: str) -> tuple[str, ...]:
    if re.match(r"^[A-Za-z]:\\", path) or "\\" in path:
        parts = PureWindowsPath(path).parts
    else:
        parts = PurePosixPath(path.removeprefix("file://")).parts
    return tuple(p.casefold() for p in parts if p not in ("/", "\\", ".", ""))


class TrackMatcher:
    """Abbina le righe di una M3U ai brani della libreria."""

    def __init__(self, tracks: list[Track]):
        # chiave ambigua (es. "01.mp3" in più cartelle) -> None, cioè non utilizzabile
        self.by_suffix: dict[tuple[str, ...], Track | None] = {}
        self.by_name: dict[str, Track | None] = {}
        for t in tracks:
            parts = tuple(p.casefold() for p in PurePosixPath(t.path).parts)
            # ultimi 1..3 componenti del percorso: copre percorsi assoluti di altri sistemi
            for n in (3, 2, 1):
                key = parts[-n:]
                self.by_suffix[key] = None if key in self.by_suffix else t
            name = _norm(f"{t.artist.name} - {t.title}")
            self.by_name[name] = None if name in self.by_name else t

    def match(self, item: M3UItem) -> Track | None:
        parts = _parts(item.path)
        for n in (3, 2, 1):
            if len(parts) >= n and (t := self.by_suffix.get(parts[-n:])):
                return t
        if item.title and (t := self.by_name.get(_norm(item.title))):
            return t
        return None
