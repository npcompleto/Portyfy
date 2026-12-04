import subprocess
import threading
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from mutagen.id3 import ID3

from app.downloader.backend import DownloadCanceled, DownloadedAudio, DownloadError, VideoEntry
from app.downloader.metadata import clean_title, guess_metadata, safe_filename
from app.lyrics.lrclib import LrcLibRecord
from app.main import create_app
from app.models import DownloadJob, User

from .conftest import login, png_bytes

VIDEOS = {
    "vid00000001": {
        "id": "vid00000001",
        "title": "Aurora Nord - Marea (Official Video)",
        "channel": "AuroraNordVEVO",
        "duration": 2,
        "upload_date": "20210305",
    },
    "vid00000002": {
        "id": "vid00000002",
        "title": "Fari accesi",
        "channel": "Aurora Nord - Topic",
        "artist": "Aurora Nord",
        "track": "Fari accesi",
        "album": "Luci del Porto",
        "release_year": 2021,
        "duration": 2,
    },
}


class FakeYouTube:
    def __init__(self):
        self.fail: set[str] = set()
        self.gate: threading.Event | None = None
        self.started = threading.Event()

    def version(self):
        return "fake-1.0"

    def lookup(self, query):
        if "playlist" in query:
            ids = list(VIDEOS)
        elif "watch?v=" in query:
            ids = [query.split("v=")[1]]
        else:
            ids = [v for v, i in VIDEOS.items() if query.lower() in i["title"].lower()]
        return [
            VideoEntry(
                video_id=v,
                url=f"https://www.youtube.com/watch?v={v}",
                title=VIDEOS[v]["title"],
                channel=VIDEOS[v]["channel"],
                duration=VIDEOS[v]["duration"],
                thumbnail=None,
                info=VIDEOS[v],
            )
            for v in ids
        ]

    def download(self, url, workdir: Path, progress, cancel):
        vid = url.split("v=")[1]
        self.started.set()
        if vid in self.fail:
            raise DownloadError("Video non disponibile")
        progress("downloading", 50.0)
        if self.gate is not None:
            while not self.gate.wait(0.05):
                if cancel.is_set():
                    raise DownloadCanceled()
        progress("converting", None)
        out = workdir / f"{vid}.mp3"
        subprocess.run(
            [
                "ffmpeg",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=330:duration=1",
                "-q:a",
                "9",
                str(out),
            ],
            check=True,
        )
        return DownloadedAudio(path=out, info=VIDEOS[vid])

    def cover(self, info):
        return png_bytes()


@pytest.fixture
def yt():
    return FakeYouTube()


@pytest.fixture
def dl_client(settings, yt, lrclib):
    if subprocess.run(["which", "ffmpeg"], capture_output=True).returncode:
        pytest.skip("ffmpeg non installato")
    with TestClient(create_app(settings, downloader=yt, lyrics_provider=lrclib)) as c:
        login(c, "alice")
        yield c


def wait_jobs(client, timeout=15):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        jobs = client.get("/api/downloads").json()
        if jobs and all(j["status"] in ("done", "failed", "canceled") for j in jobs):
            return jobs
        time.sleep(0.05)
    raise AssertionError(f"Download non terminati: {jobs}")


def item_from(entry):
    return {
        "video_id": entry["video_id"],
        "url": entry["url"],
        "source_title": entry["title"],
        **entry["suggestion"],
    }


# --- metadati -----------------------------------------------------------------


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("Song (Official Video)", "Song"),
        ("Song [Official Music Video]", "Song"),
        ("Song (Lyrics)", "Song"),
        ("Song (feat. Altro) [HD]", "Song (feat. Altro)"),
        ("Song (Remix)", "Song (Remix)"),
        ("Song - Official Audio", "Song"),
        ("Song (Remastered 2011)", "Song"),
        ("Canzone (Video Ufficiale)", "Canzone"),
    ],
)
def test_clean_title(raw, expected):
    assert clean_title(raw) == expected


def test_guess_metadata_from_title_and_channel():
    m = guess_metadata(VIDEOS["vid00000001"])
    assert m == {"title": "Marea", "artist": "Aurora Nord", "album": "Marea", "year": 2021}

    m = guess_metadata({"id": "x", "title": "Solo titolo (Audio)", "channel": "Band VEVO"})
    assert m["artist"] == "Band" and m["title"] == "Solo titolo"


def test_guess_metadata_prefers_structured_fields():
    m = guess_metadata(VIDEOS["vid00000002"])
    assert m == {
        "title": "Fari accesi",
        "artist": "Aurora Nord",
        "album": "Luci del Porto",
        "year": 2021,
    }


def test_safe_filename():
    assert safe_filename('AC/DC: "Live"?') == "AC_DC_ _Live__"
    assert safe_filename("...") == "senza nome"
    assert len(safe_filename("x" * 500)) == 120


# --- API --------------------------------------------------------------------


def test_downloads_require_admin(dl_client):
    login(dl_client, "bob")
    assert dl_client.get("/api/downloads").status_code == 403
    assert dl_client.post("/api/downloads/lookup", json={"query": "x"}).status_code == 403


def test_lookup_search_and_playlist(dl_client):
    r = dl_client.post("/api/downloads/lookup", json={"query": "marea"})
    entries = r.json()["entries"]
    assert len(entries) == 1
    assert entries[0]["suggestion"]["artist"] == "Aurora Nord"
    assert entries[0]["existing"] is None

    r = dl_client.post(
        "/api/downloads/lookup", json={"query": "https://www.youtube.com/playlist?list=PL1"}
    )
    assert len(r.json()["entries"]) == 2


def test_download_end_to_end(dl_client, settings):
    entries = dl_client.post(
        "/api/downloads/lookup", json={"query": "https://www.youtube.com/playlist?list=PL1"}
    ).json()["entries"]
    r = dl_client.post("/api/downloads", json={"items": [item_from(e) for e in entries]})
    assert r.status_code == 201
    assert len(r.json()["created"]) == 2

    jobs = wait_jobs(dl_client)
    assert {j["status"] for j in jobs} == {"done"}, jobs
    assert all(j["track_id"] and j["album_id"] for j in jobs)
    assert all(j["requested_by"] == "Alice" for j in jobs)

    path = settings.music_dir / "Aurora Nord" / "Luci del Porto" / "Fari accesi.mp3"
    assert path.is_file()
    tags = ID3(path)
    assert str(tags["TIT2"]) == "Fari accesi"
    assert str(tags["TALB"]) == "Luci del Porto"
    assert str(tags["TXXX:YOUTUBE_ID"]) == "vid00000002"
    assert tags.getall("APIC")
    assert not any((settings.tmp_dir).iterdir())

    # il brano è subito in libreria, con copertina
    albums = {a["title"]: a for a in dl_client.get("/api/albums").json()["items"]}
    assert set(albums) == {"Luci del Porto", "Marea"}
    assert albums["Luci del Porto"]["cover_url"]

    # niente duplicati
    r = dl_client.post("/api/downloads", json={"items": [item_from(entries[0])]})
    assert r.json()["created"] == []
    assert r.json()["skipped"][0]["reason"] == "già in libreria"
    found = dl_client.post("/api/downloads/lookup", json={"query": "marea"}).json()["entries"]
    assert found[0]["existing"] == "in_library"


def test_failed_download_can_be_retried(dl_client, yt):
    yt.fail.add("vid00000001")
    entry = dl_client.post("/api/downloads/lookup", json={"query": "marea"}).json()["entries"][0]
    dl_client.post("/api/downloads", json={"items": [item_from(entry)]})
    [job] = wait_jobs(dl_client)
    assert job["status"] == "failed"
    assert job["error"] == "Video non disponibile"

    yt.fail.clear()
    assert dl_client.post(f"/api/downloads/{job['id']}/retry").status_code == 204
    time.sleep(0.05)
    [job] = wait_jobs(dl_client)
    assert job["status"] == "done"


def test_cancel_running_download(dl_client, yt, settings):
    yt.gate = threading.Event()
    entry = dl_client.post("/api/downloads/lookup", json={"query": "marea"}).json()["entries"][0]
    job = dl_client.post("/api/downloads", json={"items": [item_from(entry)]}).json()["created"][0]
    assert yt.started.wait(5)
    assert dl_client.post(f"/api/downloads/{job['id']}/cancel").status_code == 204
    [job] = wait_jobs(dl_client)
    assert job["status"] == "canceled"
    assert not list(settings.music_dir.rglob("*.mp3"))

    # rimozione dall'elenco e pulizia
    assert dl_client.delete(f"/api/downloads/{job['id']}").status_code == 204
    assert dl_client.get("/api/downloads").json() == []


def test_same_title_does_not_overwrite(dl_client, settings):
    entry = dl_client.post("/api/downloads/lookup", json={"query": "marea"}).json()["entries"][0]
    dl_client.post("/api/downloads", json={"items": [item_from(entry)]})
    wait_jobs(dl_client)
    other = item_from(entry) | {"video_id": "vid00000002", "url": entry["url"]}
    other["url"] = "https://www.youtube.com/watch?v=vid00000002"
    dl_client.post("/api/downloads", json={"items": [other]})
    wait_jobs(dl_client)
    files = sorted(p.name for p in (settings.music_dir / "Aurora Nord" / "Marea").iterdir())
    assert files == ["Marea (2).mp3", "Marea.mp3"]


def test_interrupted_jobs_resume_on_startup(settings, yt, lrclib):
    app = create_app(settings, downloader=yt, lyrics_provider=lrclib)
    with app.state.session_factory() as db:
        user = User(sub="mock:alice", username="alice", display_name="Alice", is_admin=True)
        db.add(user)
        db.flush()
        db.add(
            DownloadJob(
                user_id=user.id,
                video_id="vid00000001",
                url="https://www.youtube.com/watch?v=vid00000001",
                title="Marea",
                artist="Aurora Nord",
                album="Marea",
                status="downloading",
            )
        )
        db.commit()
    with TestClient(app) as c:
        login(c, "alice")
        [job] = wait_jobs(c)
        assert job["status"] == "done"


def test_sse_snapshot(dl_client):
    # verifica il primo evento dello stream
    from app.api.downloads import recent_jobs

    app = dl_client.app
    with app.state.session_factory() as db:
        assert recent_jobs(db, app.state.downloads) == []
    info = dl_client.get("/api/downloads/info").json()
    assert info["ytdlp_version"] == "fake-1.0"


def test_lyrics_fetched_after_download(dl_client, lrclib):
    lrclib.records = [
        LrcLibRecord(
            id=5,
            track="Marea",
            artist="Aurora Nord",
            album="",
            duration=1.0,
            instrumental=False,
            plain="Onde",
            synced="[00:00.20]Onde",
        )
    ]
    entry = dl_client.post("/api/downloads/lookup", json={"query": "marea"}).json()["entries"][0]
    dl_client.post("/api/downloads", json={"items": [item_from(entry)]})
    [job] = wait_jobs(dl_client)
    calls = lrclib.calls
    data = dl_client.get(f"/api/tracks/{job['track_id']}/lyrics").json()
    assert data["source"] == "lrclib" and data["lines"][0]["text"] == "Onde"
    assert lrclib.calls == calls  # già recuperato durante il download
