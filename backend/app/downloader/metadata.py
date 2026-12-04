"""Pulizia dei metadati dei video YouTube per ottenere artista e titolo plausibili."""

import re
import unicodedata

_NOISE_WORDS = (
    r"official(?:\s+(?:music|lyric|lyrics|audio|hd|4k))?\s*(?:video|audio|visuali[sz]er|clip)?"
    r"|(?:music|lyric|lyrics)\s+video|lyrics?|testo|audio(?:\s+ufficiale)?|video\s+ufficiale"
    r"|videoclip(?:\s+ufficiale)?|visuali[sz]er|hd|hq|4k|full\s+album|explicit"
    r"|(?:remastered|remaster)(?:\s+\d{4})?|\d{4}\s+remaster(?:ed)?"
)
# (Official Video), [Lyrics], 【HD】 ... ma non (feat. X) o (Remix)
_BRACKETED_NOISE = re.compile(rf"\s*[\(\[【]\s*(?:{_NOISE_WORDS})\s*[\)\]】]", re.IGNORECASE)
_TRAILING_NOISE = re.compile(rf"\s*[-|–—]\s*(?:{_NOISE_WORDS})\s*$", re.IGNORECASE)
_SEPARATORS = re.compile(r"\s+[-–—~|]\s+")
_CHANNEL_SUFFIX = re.compile(r"\s*(?:-\s*topic|vevo|official|music|tv)\s*$", re.IGNORECASE)


def clean_title(text: str) -> str:
    text = _BRACKETED_NOISE.sub("", text)
    text = _TRAILING_NOISE.sub("", text)
    text = re.sub(r"\s{2,}", " ", text)
    return text.strip(" -–—|\"'“”")


def clean_channel(channel: str) -> str:
    name = channel or ""
    for _ in range(2):
        name = _CHANNEL_SUFFIX.sub("", name).strip()
    # "ArtistVEVO" -> "Artist"
    name = re.sub(r"(?<=[a-z])VEVO$", "", name)
    return name.strip() or channel


def guess_metadata(info: dict) -> dict:
    """Suggerisce titolo/artista/album/anno da un dizionario info di yt-dlp."""
    raw_title = info.get("title") or ""
    channel = info.get("channel") or info.get("uploader") or ""

    # YouTube Music e i canali "Topic" forniscono metadati strutturati
    artist = info.get("artist") or info.get("creator")
    if not artist and info.get("artists"):
        artist = ", ".join(info["artists"])
    title = info.get("track")
    album = info.get("album")

    if not title:
        cleaned = clean_title(raw_title)
        parts = _SEPARATORS.split(cleaned, maxsplit=1)
        if len(parts) == 2 and not artist:
            artist, title = parts[0].strip(), clean_title(parts[1])
        elif len(parts) == 2 and artist and parts[0].strip().casefold() == artist.casefold():
            title = clean_title(parts[1])
        else:
            title = cleaned
    if not artist:
        artist = clean_channel(channel) or "Artista sconosciuto"

    year = info.get("release_year")
    if not year:
        date = info.get("release_date") or info.get("upload_date") or ""
        year = int(date[:4]) if len(date) >= 4 and date[:4].isdigit() else None

    title = title or raw_title or info.get("id") or "Senza titolo"
    return {
        "title": title,
        "artist": artist,
        # senza album esplicito il brano diventa un "singolo" con il proprio titolo
        "album": album or title,
        "year": year,
    }


_FORBIDDEN = re.compile(r'[\\/:*?"<>|\x00-\x1f]')


def safe_filename(name: str, max_len: int = 120) -> str:
    name = unicodedata.normalize("NFC", name)
    name = _FORBIDDEN.sub("_", name).strip().strip(".")
    name = re.sub(r"\s{2,}", " ", name)
    return name[:max_len].rstrip(" .") or "senza nome"
