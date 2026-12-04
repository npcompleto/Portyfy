import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from mutagen.id3 import APIC, ID3, TALB, TCON, TDRC, TIT2, TPE1, TPE2, TRCK

from app.config import Settings
from app.lyrics.lrclib import LrcLibRecord, LyricsServiceError
from app.main import create_app

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg non installato")


def make_mp3(
    path: Path,
    *,
    title: str,
    artist: str,
    album: str,
    track: int,
    album_artist: str | None = None,
    year: str = "2020",
    cover: bytes | None = None,
    seconds: float = 1.0,
) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            f"sine=frequency=440:duration={seconds}",
            "-q:a",
            "9",
            str(path),
        ],
        check=True,
    )
    tags = ID3()
    tags.add(TIT2(encoding=3, text=title))
    tags.add(TPE1(encoding=3, text=artist))
    tags.add(TALB(encoding=3, text=album))
    tags.add(TRCK(encoding=3, text=f"{track}/10"))
    tags.add(TDRC(encoding=3, text=year))
    tags.add(TCON(encoding=3, text="Rock"))
    if album_artist:
        tags.add(TPE2(encoding=3, text=album_artist))
    if cover:
        tags.add(APIC(encoding=3, mime="image/png", type=3, desc="Cover", data=cover))
    tags.save(path)
    return path


def png_bytes() -> bytes:
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (800, 800), (200, 30, 30)).save(buf, "PNG")
    return buf.getvalue()


class FakeLrcLib:
    """LRCLIB simulato: niente rete nei test."""

    def __init__(self, records: list[LrcLibRecord] | None = None):
        self.records = records or []
        self.calls = 0
        self.down = False

    def _check(self):
        self.calls += 1
        if self.down:
            raise LyricsServiceError("LRCLIB non raggiungibile")

    def get(self, artist, title, album, duration):
        self._check()
        for r in self.records:
            if (
                r.artist.casefold() == artist.casefold()
                and r.track.casefold() == title.casefold()
                and abs(r.duration - duration) <= 2
            ):
                return r
        return None

    def get_by_id(self, record_id):
        self._check()
        return next((r for r in self.records if r.id == record_id), None)

    def search(self, query):
        self._check()
        words = query.casefold().split()
        return [
            r for r in self.records if all(w in f"{r.artist} {r.track}".casefold() for w in words)
        ]


@pytest.fixture
def lrclib() -> FakeLrcLib:
    return FakeLrcLib()


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        auth_mode="mock",
        music_dir=tmp_path / "music",
        data_dir=tmp_path / "data",
        secret_key="test-secret",
        scan_on_startup=False,
    )


@pytest.fixture
def library(settings: Settings) -> Path:
    if shutil.which("ffmpeg") is None:
        pytest.skip("ffmpeg non installato")
    m = settings.music_dir
    cover = png_bytes()
    make_mp3(
        m / "Band/Primo/01.mp3", title="Alba", artist="Band", album="Primo", track=1, cover=cover
    )
    make_mp3(
        m / "Band/Primo/02.mp3",
        title="Tramonto",
        artist="Band feat. Ospite",
        album_artist="Band",
        album="Primo",
        track=2,
        cover=cover,
    )
    make_mp3(
        m / "Altro/Secondo/01.mp3",
        title="Notte_100%",
        artist="Altro",
        album="Secondo",
        track=1,
        year="2023",
    )
    (m / "Band/Primo/note.txt").write_text("non audio")
    return m


@pytest.fixture
def client(settings: Settings, lrclib: FakeLrcLib) -> TestClient:
    with TestClient(create_app(settings, lyrics_provider=lrclib)) as c:
        yield c


def login(client: TestClient, username: str = "bob") -> None:
    r = client.post("/api/auth/mock/login", json={"username": username})
    assert r.status_code == 200, r.text
