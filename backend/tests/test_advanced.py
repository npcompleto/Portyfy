import random
import subprocess
import time

import mutagen
import pytest
from mutagen.id3 import ID3, TXXX

from app.library.loudness import analyze, read_replaygain
from app.library.radio import build_radio
from app.library.scanner import scan_library

from .conftest import login, make_mp3, png_bytes


@pytest.fixture
def lib(client, library):
    app = client.app
    with app.state.session_factory() as db:
        scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)
    login(client, "alice")
    tracks = {t["title"]: t for t in client.get("/api/tracks").json()["items"]}
    return client, tracks


def _rescan(client):
    app = client.app
    with app.state.session_factory() as db:
        return scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)


# --- ReplayGain / volume ------------------------------------------------------------


def test_replaygain_tags_are_read(client, library):
    f = library / "Band/Primo/01.mp3"
    tags = ID3(f)
    tags.add(TXXX(encoding=3, desc="REPLAYGAIN_TRACK_GAIN", text="-6.50 dB"))
    tags.add(TXXX(encoding=3, desc="REPLAYGAIN_TRACK_PEAK", text="0.988"))
    tags.add(TXXX(encoding=3, desc="replaygain_album_gain", text="-7.1 dB"))
    tags.save(f)
    g = read_replaygain(f)
    assert (g.track_gain, g.track_peak, g.album_gain) == (-6.5, 0.988, -7.1)

    _rescan(client)
    login(client, "bob")
    by_title = {t["title"]: t for t in client.get("/api/tracks").json()["items"]}
    assert by_title["Alba"]["gain"]["track_gain"] == -6.5
    assert by_title["Alba"]["gain"]["album_gain"] == -7.1
    assert by_title["Alba"]["bitrate"] > 0
    assert by_title["Tramonto"]["gain"] is None


def test_ffmpeg_loudness_analysis(library):
    g = analyze(library / "Band/Primo/01.mp3")
    assert g is not None
    # sinusoide a ampiezza 1/8 (~ -21 LUFS): guadagno positivo di qualche dB
    assert -5 < g.track_gain < 10
    assert 0 < g.track_peak <= 1.2


def test_loudness_job_fills_missing(lib):
    client, _ = lib
    assert client.get("/api/library/status").json()["loudness_missing"] == 3
    login(client, "bob")
    assert client.post("/api/library/loudness").status_code == 403
    login(client, "alice")
    assert client.post("/api/library/loudness").json() == {"started": True}
    for _ in range(200):
        st = client.get("/api/library/status").json()
        if not st["loudness"]["running"]:
            break
        time.sleep(0.05)
    assert st["loudness"]["analyzed"] == 3
    assert st["loudness_missing"] == 0
    # una nuova scansione (file non modificati) non perde i valori misurati
    _rescan(client)
    assert client.get("/api/library/status").json()["loudness_missing"] == 0


# --- Editor di metadati ------------------------------------------------------------


def test_edit_track_writes_tags(lib):
    client, tracks = lib
    alba = tracks["Alba"]["id"]
    r = client.patch(
        f"/api/tracks/{alba}", json={"title": "Aurora", "genre": "Rock / Indie", "track_no": 7}
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert (body["id"], body["title"], body["genre"], body["track_no"]) == (
        alba,
        "Aurora",
        "Rock / Indie",
        7,
    )
    audio = mutagen.File(lib[0].app.state.settings.music_dir / "Band/Primo/01.mp3", easy=True)
    assert audio["title"] == ["Aurora"] and audio["genre"] == ["Rock / Indie"]

    # rimozione di un tag, validazione, permessi
    assert client.patch(f"/api/tracks/{alba}", json={"genre": None}).json()["genre"] is None
    assert client.patch(f"/api/tracks/{alba}", json={"title": "  "}).status_code == 422
    login(client, "bob")
    assert client.patch(f"/api/tracks/{alba}", json={"title": "X"}).status_code == 403


def test_edit_track_moves_album_and_cleans_orphans(lib):
    client, tracks = lib
    notte = tracks["Notte_100%"]
    old_album = notte["album"]["id"]
    r = client.patch(f"/api/tracks/{notte['id']}", json={"album": "Primo", "album_artist": "Band"})
    assert r.json()["album"]["id"] == tracks["Alba"]["album"]["id"]
    assert client.get(f"/api/albums/{old_album}").status_code == 404
    # l'artista resta (è ancora artista del brano)
    assert client.get(f"/api/artists/{notte['artist']['id']}").status_code == 200


def test_edit_album(lib):
    client, tracks = lib
    album_id = tracks["Alba"]["album"]["id"]
    r = client.patch(f"/api/albums/{album_id}", json={"title": "Primo (Remaster)", "year": 2024})
    assert r.status_code == 200, r.text
    new_id = r.json()["album_id"]
    album = client.get(f"/api/albums/{new_id}").json()
    assert album["title"] == "Primo (Remaster)" and album["year"] == 2024
    assert [t["title"] for t in album["tracks"]] == ["Alba", "Tramonto"]
    assert album["cover_url"]  # copertina ri-estratta dai file
    if new_id != album_id:
        assert client.get(f"/api/albums/{album_id}").status_code == 404


def test_replace_cover(lib):
    client, tracks = lib
    album_id = tracks["Notte_100%"]["album"]["id"]
    assert client.get(f"/api/albums/{album_id}").json()["cover_url"] is None
    r = client.put(
        f"/api/albums/{album_id}/cover", content=png_bytes(), headers={"content-type": "image/png"}
    )
    assert r.status_code == 200, r.text
    assert r.json()["embedded"] == 1
    assert client.get(r.json()["cover_url"]).headers["content-type"] == "image/jpeg"
    f = client.app.state.settings.music_dir / "Altro/Secondo/01.mp3"
    assert ID3(f).getall("APIC")
    assert client.put(f"/api/albums/{album_id}/cover", content=b"nope").status_code == 422


# --- Radio ---------------------------------------------------------------------------


def test_radio(lib):
    client, tracks = lib
    m = client.app.state.settings.music_dir
    for i in range(6):
        make_mp3(m / f"Band/Terzo/{i}.mp3", title=f"B{i}", artist="Band", album="Terzo", track=i)
    make_mp3(m / "Jazz/J/01.mp3", title="Swing", artist="Trio", album="J", track=1, year="1960")
    _rescan(client)
    tracks = {t["title"]: t for t in client.get("/api/tracks?limit=100").json()["items"]}
    client.patch(f"/api/tracks/{tracks['Swing']['id']}", json={"genre": "Jazz"})

    alba = tracks["Alba"]["id"]
    r = client.get(f"/api/radio?track_id={alba}&limit=5").json()
    assert r[0]["id"] == alba
    assert len(r) == 5 and len({t["id"] for t in r}) == 5

    with client.app.state.session_factory() as db:
        ids = build_radio(db, 1, track_id=alba, limit=20, rng=random.Random(1))
    title_of = {t["id"]: t["title"] for t in tracks.values()}
    titles = [title_of[i] for i in ids]
    # al massimo 3 brani dello stesso artista prima che arrivino gli altri,
    # gli altri brani della Band in coda
    assert sum(t.startswith("B") for t in titles[1:7]) == 3
    assert all(t.startswith("B") for t in titles[7:])
    assert set(titles) == set(tracks)  # poi riempie con il resto

    jazz = client.get("/api/radio?genre=jazz").json()
    assert [t["title"] for t in jazz] == ["Swing"]
    artist = client.get(f"/api/radio?artist_id={tracks['Alba']['artist']['id']}&limit=3").json()
    assert all(t["artist"]["name"].startswith("Band") for t in artist)
    assert client.get("/api/radio").status_code == 422
    ex = client.get(f"/api/radio?genre=jazz&exclude={tracks['Swing']['id']}").json()
    assert ex == []


# --- Transcodifica ---------------------------------------------------------------


def test_transcode_stream(lib, tmp_path):
    client, tracks = lib
    m = client.app.state.settings.music_dir
    make_mp3(m / "HQ/Alta/01.mp3", title="HQ", artist="HQ", album="Alta", track=1, seconds=3)
    # ricodifica a 320k per simulare un file pesante
    src = m / "HQ/Alta/01.mp3"
    hq = tmp_path / "hq.mp3"
    subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-y", "-i", str(src), "-b:a", "320k", str(hq)], check=True
    )
    hq.replace(src)
    _rescan(client)
    t = next(t for t in client.get("/api/tracks").json()["items"] if t["title"] == "HQ")
    assert t["bitrate"] >= 300

    orig = client.get(f"/api/tracks/{t['id']}/stream")
    low = client.get(f"/api/tracks/{t['id']}/stream?quality=low")
    assert low.status_code == 200 and low.headers["content-type"] == "audio/mpeg"
    assert len(low.content) < len(orig.content) / 2
    # la seconda richiesta usa la cache e supporta il Range
    part = client.get(f"/api/tracks/{t['id']}/stream?quality=low", headers={"Range": "bytes=0-9"})
    assert part.status_code == 206 and len(part.content) == 10
    assert len(list(client.app.state.settings.transcode_dir.glob("*.mp3"))) == 1

    # file già leggeri: si serve l'originale
    light = tracks["Alba"]["id"]
    a = client.get(f"/api/tracks/{light}/stream?quality=normal")
    b = client.get(f"/api/tracks/{light}/stream")
    assert a.content == b.content
    assert client.get(f"/api/tracks/{light}/stream?quality=bad").status_code == 422


# --- PWA -----------------------------------------------------------------------------


def test_pwa_files_served(settings, lrclib, tmp_path):
    from fastapi.testclient import TestClient

    from app.main import create_app

    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<html>app</html>")
    (dist / "sw.js").write_text("self.addEventListener('fetch', () => {});")
    (dist / "manifest.webmanifest").write_text('{"name": "Portyfy"}')
    (dist / "assets" / "app-123.js").write_text("console.log(1)")
    settings.frontend_dist = dist
    with TestClient(create_app(settings, lyrics_provider=lrclib)) as client:
        m = client.get("/manifest.webmanifest")
        assert m.headers["content-type"].startswith("application/manifest+json")
        assert m.headers["cache-control"] == "no-cache"
        assert client.get("/sw.js").headers["cache-control"] == "no-cache"
        assert "cache-control" not in client.get("/assets/app-123.js").headers
        assert client.get("/albums/3").text == "<html>app</html>"  # rotte della SPA
        assert client.get("/api/nope").status_code == 404
