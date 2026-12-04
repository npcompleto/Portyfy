from app.library.scanner import scan_library

from .conftest import login


def _scan(client):
    app = client.app
    with app.state.session_factory() as db:
        return scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)


def test_scan_reads_tags_and_covers(client, library):
    result = _scan(client)
    assert result.added == 3 and not result.errors
    login(client)

    albums = {a["title"]: a for a in client.get("/api/albums").json()["items"]}
    assert set(albums) == {"Primo", "Secondo"}
    assert albums["Primo"]["artist"]["name"] == "Band"
    assert albums["Primo"]["track_count"] == 2
    assert albums["Primo"]["cover_url"]
    assert albums["Secondo"]["cover_url"] is None

    detail = client.get(f"/api/albums/{albums['Primo']['id']}").json()
    assert [t["title"] for t in detail["tracks"]] == ["Alba", "Tramonto"]
    assert detail["tracks"][1]["artist"]["name"] == "Band feat. Ospite"
    assert detail["tracks"][0]["year"] == 2020

    cover = client.get(albums["Primo"]["cover_url"])
    assert cover.status_code == 200
    assert cover.headers["content-type"] == "image/jpeg"


def test_rescan_is_incremental_and_removes_missing(client, library):
    _scan(client)
    again = _scan(client)
    assert again.unchanged == 3 and again.added == 0

    (library / "Altro/Secondo/01.mp3").unlink()
    result = _scan(client)
    assert result.removed == 1
    login(client)
    names = [a["name"] for a in client.get("/api/artists").json()["items"]]
    assert "Altro" not in names
    assert {a["title"] for a in client.get("/api/albums").json()["items"]} == {"Primo"}


def test_stream_supports_range(client, library):
    _scan(client)
    login(client)
    track = client.get("/api/tracks").json()["items"][0]
    full = client.get(track["stream_url"])
    assert full.status_code == 200
    assert full.headers["content-type"] == "audio/mpeg"
    assert full.headers.get("accept-ranges") == "bytes"

    part = client.get(track["stream_url"], headers={"Range": "bytes=10-19"})
    assert part.status_code == 206
    assert part.content == full.content[10:20]


def test_search(client, library):
    _scan(client)
    login(client)
    res = client.get("/api/search", params={"q": "band alba"}).json()
    assert [t["title"] for t in res["tracks"]] == ["Alba"]

    res = client.get("/api/search", params={"q": "100%"}).json()
    assert [t["title"] for t in res["tracks"]] == ["Notte_100%"]

    res = client.get("/api/search", params={"q": "secondo"}).json()
    assert [a["title"] for a in res["albums"]] == ["Secondo"]

    res = client.get("/api/search", params={"q": "ospite"}).json()
    assert [a["name"] for a in res["artists"]] == ["Band feat. Ospite"]
    assert res["artists"][0]["cover_url"]  # copertina dagli album dei suoi brani


def test_artist_detail(client, library):
    _scan(client)
    login(client)
    band = next(a for a in client.get("/api/artists").json()["items"] if a["name"] == "Band")
    detail = client.get(f"/api/artists/{band['id']}").json()
    assert [a["title"] for a in detail["albums"]] == ["Primo"]
    assert len(detail["tracks"]) == 2


def test_status(client, library):
    login(client)
    data = client.get("/api/library/status").json()
    assert data["running"] is False
