"""Scrittura dei tag (editor di metadati dalla UI)."""

from pathlib import Path

import mutagen
from mutagen.flac import FLAC, Picture
from mutagen.id3 import APIC, ID3, ID3NoHeaderError
from mutagen.mp4 import MP4, MP4Cover

# campo API -> chiave "easy" di mutagen
FIELDS = {
    "title": "title",
    "artist": "artist",
    "album_artist": "albumartist",
    "album": "album",
    "track_no": "tracknumber",
    "disc_no": "discnumber",
    "year": "date",
    "genre": "genre",
}


class TagWriteError(Exception):
    pass


def write_tags(path: Path, changes: dict[str, str | int | None]) -> None:
    """Applica le modifiche; None (o stringa vuota) rimuove il tag."""
    try:
        audio = mutagen.File(path, easy=True)
    except Exception as exc:
        raise TagWriteError(f"File non leggibile: {exc}") from exc
    if audio is None:
        raise TagWriteError("Formato non supportato")
    if audio.tags is None:
        try:
            audio.add_tags()
        except Exception as exc:
            raise TagWriteError("Il formato non supporta i tag") from exc
    for field, value in changes.items():
        key = FIELDS[field]
        try:
            if value is None or value == "":
                if key in audio.tags:
                    del audio.tags[key]
            else:
                audio.tags[key] = [str(value)]
        except (KeyError, ValueError, TypeError) as exc:
            raise TagWriteError(f"Tag '{field}' non scrivibile in questo formato") from exc
    try:
        audio.save()
    except Exception as exc:
        raise TagWriteError(f"Salvataggio dei tag fallito: {exc}") from exc


def write_cover(path: Path, data: bytes, mime: str = "image/jpeg") -> bool:
    """Incorpora la copertina (MP3, FLAC, M4A). Ritorna False se il formato non è gestito."""
    ext = path.suffix.lower()
    try:
        if ext == ".mp3":
            try:
                tags = ID3(path)
            except ID3NoHeaderError:
                tags = ID3()
            tags.delall("APIC")
            tags.add(APIC(encoding=3, mime=mime, type=3, desc="Cover", data=data))
            tags.save(path)
        elif ext == ".flac":
            audio = FLAC(path)
            audio.clear_pictures()
            pic = Picture()
            pic.type, pic.mime, pic.data = 3, mime, data
            audio.add_picture(pic)
            audio.save()
        elif ext in (".m4a", ".mp4"):
            audio = MP4(path)
            fmt = MP4Cover.FORMAT_PNG if mime == "image/png" else MP4Cover.FORMAT_JPEG
            audio["covr"] = [MP4Cover(data, imageformat=fmt)]
            audio.save()
        else:
            return False
    except Exception as exc:
        raise TagWriteError(f"Scrittura della copertina fallita: {exc}") from exc
    return True
