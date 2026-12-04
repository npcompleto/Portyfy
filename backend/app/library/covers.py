"""Estrazione delle copertine (incorporate nei file o immagini nella cartella)."""

import base64
import io
import logging
from pathlib import Path

import mutagen
from mutagen.flac import Picture
from PIL import Image

log = logging.getLogger(__name__)

FOLDER_COVER_NAMES = ("cover", "folder", "front", "album", "artwork")
IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp")
COVER_SIZE = 600


def embedded_cover(path: Path) -> bytes | None:
    try:
        audio = mutagen.File(path)
    except Exception:
        return None
    if audio is None:
        return None

    pictures = getattr(audio, "pictures", None)  # FLAC
    if pictures:
        return pictures[0].data

    tags = audio.tags
    if tags is None:
        return None
    if hasattr(tags, "getall"):  # ID3
        apic = tags.getall("APIC")
        if apic:
            return apic[0].data
    try:
        covr = tags.get("covr")  # MP4
        if covr:
            return bytes(covr[0])
        blocks = tags.get("metadata_block_picture")  # Ogg Vorbis / Opus
        if blocks:
            return Picture(base64.b64decode(blocks[0])).data
    except Exception:
        log.debug("Copertina non leggibile in %s", path, exc_info=True)
    return None


def folder_cover(directory: Path) -> bytes | None:
    try:
        candidates = sorted(p for p in directory.iterdir() if p.suffix.lower() in IMAGE_EXTS)
    except OSError:
        return None
    for name in FOLDER_COVER_NAMES:
        for p in candidates:
            if p.stem.lower() == name:
                return p.read_bytes()
    return None


def save_cover(data: bytes, dest: Path) -> bool:
    try:
        with Image.open(io.BytesIO(data)) as img:
            img = img.convert("RGB")
            img.thumbnail((COVER_SIZE, COVER_SIZE))
            dest.parent.mkdir(parents=True, exist_ok=True)
            img.save(dest, "JPEG", quality=88)
        return True
    except Exception:
        log.warning("Immagine di copertina non valida per %s", dest, exc_info=True)
        return False
