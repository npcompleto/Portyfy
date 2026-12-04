"""Scrittura dei tag ID3 e della copertina nei file MP3 scaricati."""

import io
import logging

import httpx
from mutagen.id3 import APIC, ID3, TALB, TDRC, TIT2, TPE1, TPE2, TXXX, WOAS, ID3NoHeaderError
from PIL import Image

log = logging.getLogger(__name__)


def fetch_square_cover(url: str | None, size: int = 800) -> bytes | None:
    """Scarica la miniatura e la ritaglia al centro in formato quadrato (JPEG)."""
    if not url:
        return None
    try:
        r = httpx.get(url, timeout=20, follow_redirects=True)
        r.raise_for_status()
        with Image.open(io.BytesIO(r.content)) as img:
            img = img.convert("RGB")
            w, h = img.size
            side = min(w, h)
            left, top = (w - side) // 2, (h - side) // 2
            img = img.crop((left, top, left + side, top + side))
            if side > size:
                img = img.resize((size, size), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=90)
            return buf.getvalue()
    except Exception:
        log.warning("Copertina non scaricabile da %s", url, exc_info=True)
        return None


def write_tags(
    path,
    *,
    title: str,
    artist: str,
    album: str,
    year: int | None,
    source_url: str,
    video_id: str,
    cover: bytes | None,
) -> None:
    try:
        tags = ID3(path)
    except ID3NoHeaderError:
        tags = ID3()
    tags.delall("APIC")
    tags.add(TIT2(encoding=3, text=title))
    tags.add(TPE1(encoding=3, text=artist))
    tags.add(TPE2(encoding=3, text=artist))
    tags.add(TALB(encoding=3, text=album))
    if year:
        tags.add(TDRC(encoding=3, text=str(year)))
    tags.add(WOAS(url=source_url))
    tags.add(TXXX(encoding=3, desc="YOUTUBE_ID", text=video_id))
    if cover:
        tags.add(APIC(encoding=3, mime="image/jpeg", type=3, desc="Cover", data=cover))
    tags.save(path, v2_version=3)
