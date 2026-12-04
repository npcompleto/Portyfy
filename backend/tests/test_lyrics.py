import time
from datetime import timedelta

import pytest
from mutagen.id3 import ID3, USLT

from app.library.scanner import scan_library
from app.lyrics.lrc import LyricLine, parse, to_lrc
from app.lyrics.lrclib import LrcLibRecord
from app.lyrics.service import best_match
from app.models import Lyrics

from .conftest import login

SYNCED = "[00:00.50]Prima riga\n[00:01.20]Seconda riga"


def rec(
    id,
    artist,
    track,
    duration=1.0,
    synced=SYNCED,
    plain="Prima riga\nSeconda riga",
    instrumental=False,
):
    return LrcLibRecord(
        id=id,
        track=track,
        artist=artist,
        album="Primo",
        duration=duration,
        instrumental=instrumental,
        plain=plain,
        synced=synced,
    )


# --- formato LRC ----------------------------------------------------------------


def test_parse_lrc_with_metadata_repeats_and_offset():
    text = (
        "[ar:Band]\n[ti:Alba]\n[offset:500]\n"
        "[00:10.00][00:30.00]Ritornello\n"
        "[00:05.5]Strofa <00:06.00>con <00:06.50>parole\n"
        "\n[01:02.345]Fine"
    )
    p = parse(text)
    assert p.synced
    assert [(round(line.time, 3), line.text) for line in p.lines] == [
        (5.0, "Strofa con parole"),
        (9.5, "Ritornello"),
        (29.5, "Ritornello"),
        (61.845, "Fine"),
    ]


def test_parse_plain_text():
    p = parse("Riga uno\r\n\r\nRiga due\n")
    assert not p.synced and p.lines == []
    assert p.plain == "Riga uno\n\nRiga due"


def test_to_lrc_roundtrip():
    lines = [LyricLine(0.5, "a"), LyricLine(65.257, "b")]
    assert to_lrc(lines) == "[00:00.50]a\n[01:05.26]b"
    assert [round(line.time, 2) for line in parse(to_lrc(lines)).lines] == [0.5, 65.26]


def test_best_match_prefers_close_synced():
    records = [
        rec(1, "A", "T", duration=200, synced=None),
        rec(2, "A", "T", duration=203),
        rec(3, "A", "T", duration=260),
    ]
    assert best_match(records, 201).id == 2
    assert best_match(records, 400) is None


# --- API ------------------------------------------------------------------------


@pytest.fixture
def lib_client(client, library):
    app = client.app
    with app.state.session_factory() as db:
        scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)
    login(client)
    return client


def track_id(client, title):
    tracks = client.get("/api/tracks").json()["items"]
    return next(t["id"] for t in tracks if t["title"] == title)


def test_lyrics_from_lrclib_are_cached(lib_client, lrclib):
    lrclib.records = [rec(10, "Band", "Alba")]
    tid = track_id(lib_client, "Alba")
    data = lib_client.get(f"/api/tracks/{tid}/lyrics").json()
    assert data["found"] and data["source"] == "lrclib" and data["synced"]
    assert [line["text"] for line in data["lines"]] == ["Prima riga", "Seconda riga"]
    assert data["lrclib_id"] == 10
    calls = lrclib.calls
    lib_client.get(f"/api/tracks/{tid}/lyrics")
    assert lrclib.calls == calls  # servito dalla cache


def test_lrclib_search_fallback_by_duration(lib_client, lrclib):
    # durata diversa di 5 s: /api/get non lo trova, la ricerca sì
    lrclib.records = [rec(11, "Band", "Alba", duration=6.0)]
    tid = track_id(lib_client, "Alba")
    assert lib_client.get(f"/api/tracks/{tid}/lyrics").json()["lrclib_id"] == 11


def test_not_found_is_remembered_but_errors_are_not(lib_client, lrclib, client):
    tid = track_id(lib_client, "Alba")
    lrclib.down = True
    data = lib_client.get(f"/api/tracks/{tid}/lyrics").json()
    assert not data["found"] and data["error"]
    lrclib.down = False
    assert not lib_client.get(f"/api/tracks/{tid}/lyrics").json()["found"]
    calls = lrclib.calls
    assert not lib_client.get(f"/api/tracks/{tid}/lyrics").json()["found"]
    assert lrclib.calls == calls  # "non trovato" in cache

    # dopo 7 giorni si riprova
    with client.app.state.session_factory() as db:
        row = db.get(Lyrics, tid)
        row.updated_at = row.updated_at - timedelta(days=8)
        db.commit()
    lrclib.records = [rec(12, "Band", "Alba")]
    assert lib_client.get(f"/api/tracks/{tid}/lyrics").json()["found"]


def test_local_sources_priority(lib_client, lrclib, library):
    lrclib.records = [rec(10, "Band", "Alba")]
    tid = track_id(lib_client, "Alba")
    audio = library / "Band/Primo/01.mp3"

    tags = ID3(audio)
    tags.add(USLT(encoding=3, lang="ita", desc="", text="Testo nei tag"))
    tags.save(audio)
    data = lib_client.get(f"/api/tracks/{tid}/lyrics").json()
    assert data["source"] == "embedded" and data["plain"] == "Testo nei tag"

    audio.with_suffix(".lrc").write_text("[00:00.10]Dal file .lrc", encoding="utf-8")
    data = lib_client.get(f"/api/tracks/{tid}/lyrics").json()
    assert data["source"] == "lrc_file" and data["lines"][0]["text"] == "Dal file .lrc"
    assert lrclib.calls == 0

    # la modifica manuale vince su tutto
    data = lib_client.put(f"/api/tracks/{tid}/lyrics", json={"text": "Mio testo"}).json()
    assert data["source"] == "manual" and data["plain"] == "Mio testo"

    # reset: torna al file
    data = lib_client.delete(f"/api/tracks/{tid}/lyrics").json()
    assert data["source"] == "lrc_file"


def test_search_link_and_offset(lib_client, lrclib):
    lrclib.records = [
        rec(20, "Band", "Alba", duration=1.0),
        rec(21, "Band", "Alba live", duration=90, synced=None, plain="Dal vivo"),
    ]
    tid = track_id(lib_client, "Alba")
    found = lib_client.get(f"/api/tracks/{tid}/lyrics/search").json()
    assert [c["id"] for c in found] == [20, 21]
    assert found[0]["synced"] and not found[1]["synced"]
    assert found[1]["preview"] == "Dal vivo"

    data = lib_client.post(f"/api/tracks/{tid}/lyrics/link", json={"lrclib_id": 21}).json()
    assert data["source"] == "manual" and data["lrclib_id"] == 21 and not data["synced"]
    r = lib_client.post(f"/api/tracks/{tid}/lyrics/link", json={"lrclib_id": 999})
    assert r.status_code == 404

    assert (
        lib_client.put(f"/api/tracks/{tid}/lyrics/offset", json={"offset_ms": -300}).status_code
        == 204
    )
    assert lib_client.get(f"/api/tracks/{tid}/lyrics").json()["offset_ms"] == -300


def test_offset_on_local_lyrics(lib_client, library):
    (library / "Band/Primo/01.lrc").write_text("[00:00.10]Riga", encoding="utf-8")
    tid = track_id(lib_client, "Alba")
    lib_client.put(f"/api/tracks/{tid}/lyrics/offset", json={"offset_ms": 250})
    data = lib_client.get(f"/api/tracks/{tid}/lyrics").json()
    assert data["source"] == "lrc_file" and data["offset_ms"] == 250


def test_save_lrc_files_option(lib_client, library, client):
    client.app.state.settings.lyrics_save_files = True
    tid = track_id(lib_client, "Alba")
    lib_client.put(f"/api/tracks/{tid}/lyrics", json={"text": SYNCED})
    assert (library / "Band/Primo/01.lrc").read_text(encoding="utf-8").strip() == SYNCED


def test_fetch_missing(lib_client, lrclib, client):
    lrclib.records = [rec(30, "Band", "Alba"), rec(31, "Altro", "Notte_100%")]
    login(client, "bob")
    assert client.post("/api/lyrics/fetch-missing").status_code == 403
    login(client, "alice")
    assert client.post("/api/lyrics/fetch-missing").json() == {"started": True}
    deadline = time.monotonic() + 10
    while (status := client.get("/api/lyrics/status").json())["running"]:
        assert time.monotonic() < deadline
        time.sleep(0.05)
    assert status["total"] == 3 and status["done"] == 3 and status["found"] == 2
    # la seconda volta non c'è più niente da cercare
    with client.app.state.session_factory() as db:
        assert client.app.state.lyrics.missing_track_ids(db) == []


def test_lyrics_deleted_with_track(lib_client, lrclib, library, client):
    lrclib.records = [rec(10, "Band", "Alba")]
    tid = track_id(lib_client, "Alba")
    lib_client.get(f"/api/tracks/{tid}/lyrics")
    (library / "Band/Primo/01.mp3").unlink()
    app = client.app
    with app.state.session_factory() as db:
        scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)
        assert db.get(Lyrics, tid) is None
