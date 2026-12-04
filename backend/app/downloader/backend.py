"""Accesso a YouTube tramite yt-dlp (isolato dietro un'interfaccia per i test)."""

import re
import threading
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from ..config import Settings

ProgressCallback = Callable[[str, float | None], None]
"""callback(fase, percentuale 0..100 o None)"""


class DownloadCanceled(Exception):
    pass


class DownloadError(Exception):
    pass


@dataclass
class VideoEntry:
    video_id: str
    url: str
    title: str
    channel: str
    duration: float | None
    thumbnail: str | None
    info: dict


@dataclass
class DownloadedAudio:
    path: Path
    info: dict


class DownloaderBackend(Protocol):
    def lookup(self, query: str) -> list[VideoEntry]: ...

    def download(
        self, url: str, workdir: Path, progress: ProgressCallback, cancel: threading.Event
    ) -> DownloadedAudio: ...

    def cover(self, info: dict) -> bytes | None: ...

    def version(self) -> str: ...


_URL_RE = re.compile(r"^https?://", re.IGNORECASE)


def is_url(text: str) -> bool:
    return bool(_URL_RE.match(text.strip()))


def thumbnail_of(info: dict) -> str | None:
    if info.get("thumbnail"):
        return info["thumbnail"]
    thumbs = [t for t in info.get("thumbnails") or [] if t.get("url")]
    if thumbs:
        best = max(thumbs, key=lambda t: (t.get("width") or 0) * (t.get("height") or 0))
        return best["url"]
    vid = info.get("id")
    return f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if vid else None


def _clean_error(exc: Exception) -> str:
    msg = re.sub(r"\x1b\[[0-9;]*m", "", str(exc))
    return msg.removeprefix("ERROR: ").strip()[:500]


class YtDlpBackend:
    def __init__(self, settings: Settings):
        self.settings = settings

    def _base_opts(self) -> dict:
        opts: dict = {"quiet": True, "no_warnings": True, "noprogress": True, "noplaylist": True}
        if self.settings.ytdlp_cookies_file:
            opts["cookiefile"] = str(self.settings.ytdlp_cookies_file)
        return opts

    def cover(self, info: dict) -> bytes | None:
        from .tagging import fetch_square_cover

        return fetch_square_cover(thumbnail_of(info))

    def version(self) -> str:
        from yt_dlp.version import __version__

        return __version__

    def lookup(self, query: str) -> list[VideoEntry]:
        from yt_dlp import YoutubeDL
        from yt_dlp.utils import DownloadError as YtError

        query = query.strip()
        target = (
            query if is_url(query) else (f"ytsearch{self.settings.download_search_results}:{query}")
        )
        opts = self._base_opts() | {
            "skip_download": True,
            "extract_flat": "in_playlist",
            "playlistend": self.settings.download_max_playlist,
        }
        try:
            with YoutubeDL(opts) as ydl:
                info = ydl.extract_info(target, download=False)
        except YtError as exc:
            raise DownloadError(_clean_error(exc)) from exc
        if info is None:
            return []
        raw = info.get("entries") if "entries" in info else [info]
        entries = []
        for e in raw or []:
            if not e or not e.get("id"):
                continue
            entries.append(
                VideoEntry(
                    video_id=e["id"],
                    url=e.get("webpage_url")
                    or (e.get("url") if is_url(e.get("url") or "") else None)
                    or f"https://www.youtube.com/watch?v={e['id']}",
                    title=e.get("title") or e["id"],
                    channel=e.get("channel") or e.get("uploader") or "",
                    duration=e.get("duration"),
                    thumbnail=thumbnail_of(e),
                    info=e,
                )
            )
        return entries

    def download(
        self, url: str, workdir: Path, progress: ProgressCallback, cancel: threading.Event
    ) -> DownloadedAudio:
        from yt_dlp import YoutubeDL
        from yt_dlp.utils import DownloadCancelled
        from yt_dlp.utils import DownloadError as YtError

        def on_progress(d: dict) -> None:
            if cancel.is_set():
                raise DownloadCancelled("Annullato")
            if d.get("status") == "downloading":
                total = d.get("total_bytes") or d.get("total_bytes_estimate")
                pct = (d.get("downloaded_bytes", 0) / total * 100) if total else None
                progress("downloading", pct)

        def on_postprocess(d: dict) -> None:
            if cancel.is_set():
                raise DownloadCancelled("Annullato")
            if d.get("status") == "started" and d.get("postprocessor") == "ExtractAudio":
                progress("converting", None)

        opts = self._base_opts() | {
            "format": "bestaudio/best",
            "outtmpl": str(workdir / "%(id)s.%(ext)s"),
            "progress_hooks": [on_progress],
            "postprocessor_hooks": [on_postprocess],
            "postprocessors": [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": self.settings.download_mp3_quality,
                }
            ],
        }
        try:
            with YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
        except DownloadCancelled as exc:
            raise DownloadCanceled() from exc
        except YtError as exc:
            if cancel.is_set():
                raise DownloadCanceled() from exc
            raise DownloadError(_clean_error(exc)) from exc
        path = workdir / f"{info['id']}.mp3"
        if not path.exists():
            found = sorted(workdir.glob("*.mp3"))
            if not found:
                raise DownloadError("Conversione in MP3 non riuscita")
            path = found[0]
        return DownloadedAudio(path=path, info=info)
