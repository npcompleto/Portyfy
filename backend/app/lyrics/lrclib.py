"""Client per LRCLIB (https://lrclib.net), database pubblico di testi sincronizzati."""

from dataclasses import dataclass
from typing import Protocol

import httpx

USER_AGENT = "Portyfy/0.1 (self-hosted music player)"


class LyricsServiceError(Exception):
    """LRCLIB non raggiungibile o risposta inattesa (da non memorizzare come 'non trovato')."""


@dataclass
class LrcLibRecord:
    id: int
    track: str
    artist: str
    album: str
    duration: float
    instrumental: bool
    plain: str | None
    synced: str | None

    @classmethod
    def from_json(cls, d: dict) -> "LrcLibRecord":
        return cls(
            id=int(d["id"]),
            track=d.get("trackName") or d.get("name") or "",
            artist=d.get("artistName") or "",
            album=d.get("albumName") or "",
            duration=float(d.get("duration") or 0),
            instrumental=bool(d.get("instrumental")),
            plain=d.get("plainLyrics") or None,
            synced=d.get("syncedLyrics") or None,
        )


class LyricsProvider(Protocol):
    def get(self, artist: str, title: str, album: str, duration: float) -> LrcLibRecord | None: ...

    def get_by_id(self, record_id: int) -> LrcLibRecord | None: ...

    def search(self, query: str) -> list[LrcLibRecord]: ...


class LrcLibClient:
    def __init__(self, base_url: str = "https://lrclib.net", timeout: float = 15):
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout

    def _get(self, path: str, params: dict | None = None):
        try:
            r = httpx.get(
                f"{self.base_url}{path}",
                params=params,
                headers={"User-Agent": USER_AGENT},
                timeout=self.timeout,
                follow_redirects=True,
            )
        except httpx.HTTPError as exc:
            raise LyricsServiceError(f"LRCLIB non raggiungibile: {exc}") from exc
        if r.status_code == 404:
            return None
        if r.status_code >= 400:
            raise LyricsServiceError(f"LRCLIB ha risposto {r.status_code}")
        return r.json()

    def get(self, artist: str, title: str, album: str, duration: float) -> LrcLibRecord | None:
        params = {"artist_name": artist, "track_name": title, "duration": round(duration)}
        if album:
            params["album_name"] = album
        data = self._get("/api/get", params)
        return LrcLibRecord.from_json(data) if data else None

    def get_by_id(self, record_id: int) -> LrcLibRecord | None:
        data = self._get(f"/api/get/{record_id}")
        return LrcLibRecord.from_json(data) if data else None

    def search(self, query: str) -> list[LrcLibRecord]:
        data = self._get("/api/search", {"q": query}) or []
        return [LrcLibRecord.from_json(d) for d in data if d.get("id")]
