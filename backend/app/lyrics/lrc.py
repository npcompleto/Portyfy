"""Parsing e serializzazione del formato LRC (testi sincronizzati)."""

import re
from dataclasses import dataclass

_TIME = re.compile(r"\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]")
_META = re.compile(r"^\[(ar|ti|al|au|by|re|ve|length|offset|#):([^\]]*)\]\s*$", re.IGNORECASE)
_WORD_TIME = re.compile(r"<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>")


@dataclass
class LyricLine:
    time: float
    text: str


@dataclass
class ParsedLyrics:
    synced: bool
    lines: list[LyricLine]
    plain: str
    offset_ms: int = 0


def _seconds(minutes: str, seconds: str) -> float:
    return int(minutes) * 60 + float(seconds.replace(":", "."))


def parse(text: str) -> ParsedLyrics:
    """Interpreta un testo LRC; se non contiene timestamp lo tratta come testo semplice."""
    text = (text or "").replace("\r\n", "\n").replace("\r", "\n").strip("﻿")
    lines: list[LyricLine] = []
    plain_lines: list[str] = []
    offset = 0
    has_times = False

    for raw in text.split("\n"):
        meta = _META.match(raw.strip())
        if meta:
            if meta.group(1).lower() == "offset":
                try:
                    offset = int(meta.group(2).strip())
                except ValueError:
                    pass
            continue
        stamps = []
        pos = 0
        line = raw.strip()
        while m := _TIME.match(line, pos):
            stamps.append(_seconds(m.group(1), m.group(2)))
            pos = m.end()
        content = _WORD_TIME.sub("", line[pos:]).strip()
        if stamps:
            has_times = True
            for t in stamps:
                lines.append(LyricLine(time=t, text=content))
            plain_lines.append(content)
        else:
            plain_lines.append(line)

    if not has_times:
        plain = "\n".join(plain_lines).strip()
        return ParsedLyrics(synced=False, lines=[], plain=plain)

    lines.sort(key=lambda line: line.time)
    # nel formato LRC un offset positivo anticipa il testo
    if offset:
        for line in lines:
            line.time = max(0.0, line.time - offset / 1000)
    plain = "\n".join(line.text for line in lines).strip()
    return ParsedLyrics(synced=True, lines=lines, plain=plain)


def format_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    m, s = divmod(round(seconds * 100) / 100, 60)
    return f"{int(m):02d}:{s:05.2f}"


def to_lrc(lines: list[LyricLine]) -> str:
    return "\n".join(f"[{format_time(line.time)}]{line.text}" for line in lines)
