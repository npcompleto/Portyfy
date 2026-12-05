import time
from datetime import timedelta

import pytest

from app.library.scanner import scan_library
from app.models import PlayEvent
from app.playlists.m3u import parse_m3u

from .conftest import login


@pytest.fixture
def lib(client, library):
    app = client.app
    with app.state.session_factory() as db:
        scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)
    login(client, "bob")
    tracks = {t["title"]: t for t in client.get("/api/tracks").json()["items"]}
    return client, tracks


# --- mi piace / salvati / seguiti ------------------------------------------------


def test_likes_are_per_user(lib):
    client, tracks = lib
    alba = tracks["Alba"]["id"]
    assert client.put(f"/api/me/likes/{alba}").status_code == 204
    assert client.put(f"/api/me/likes/{alba}").status_code == 204  # idempotente
    assert [t["title"] for t in client.get("/api/me/likes").json()] == ["Alba"]
    assert client.get("/api/me/library").json()["tracks"] == [alba]

    login(client, "carla")
    assert client.get("/api/me/likes").json() == []
    login(client, "bob")
    assert client.delete(f"/api/me/likes/{alba}").status_code == 204
    assert client.get("/api/me/likes").json() == []
    assert client.put("/api/me/likes/9999").status_code == 404


def test_saved_albums_and_followed_artists(lib):
    client, tracks = lib
    album_id = tracks["Alba"]["album"]["id"]
    artist_id = tracks["Alba"]["artist"]["id"]
    client.put(f"/api/me/albums/{album_id}")
    client.put(f"/api/me/artists/{artist_id}")
    assert [a["title"] for a in client.get("/api/me/albums").json()] == ["Primo"]
    assert [a["name"] for a in client.get("/api/me/artists").json()] == ["Band"]
    ids = client.get("/api/me/library").json()
    assert ids["albums"] == [album_id] and ids["artists"] == [artist_id]
    client.delete(f"/api/me/albums/{album_id}")
    assert client.get("/api/me/albums").json() == []


def test_likes_removed_with_track(lib, library):
    client, tracks = lib
    client.put(f"/api/me/likes/{tracks['Alba']['id']}")
    (library / "Band/Primo/01.mp3").unlink()
    app = client.app
    with app.state.session_factory() as db:
        scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)
    assert client.get("/api/me/likes").json() == []


# --- ascolti e statistiche ---------------------------------------------------------


def test_history_recent_and_stats(lib):
    client, tracks = lib
    for title in ("Alba", "Tramonto", "Notte_100%"):
        assert (
            client.post("/api/me/history", json={"track_id": tracks[title]["id"]}).status_code
            == 204
        )
    # ascolto ripetuto entro pochi secondi: ignorato
    client.post("/api/me/history", json={"track_id": tracks["Alba"]["id"]})
    with client.app.state.session_factory() as db:
        db.add(
            PlayEvent(
                user_id=client.get("/api/auth/me").json()["id"], track_id=tracks["Alba"]["id"]
            )
        )
        db.commit()

    hist = client.get("/api/me/history").json()
    assert len(hist) == 4
    assert {h["track"]["title"] for h in hist} == {"Alba", "Tramonto", "Notte_100%"}
    recent = [a["title"] for a in client.get("/api/me/recent").json()]
    assert set(recent) == {"Primo", "Secondo"}

    stats = client.get("/api/me/stats").json()
    assert stats["plays"] == 4
    assert stats["top_tracks"][0]["track"]["title"] == "Alba"
    assert stats["top_tracks"][0]["plays"] == 2
    assert stats["top_artists"][0]["artist"]["name"] == "Band"

    login(client, "carla")
    assert client.get("/api/me/history").json() == []
    assert client.get("/api/me/stats").json()["plays"] == 0


# --- ripresa dell'ascolto ------------------------------------------------------------


def test_player_state_roundtrip(lib, library):
    client, tracks = lib
    ids = [tracks[t]["id"] for t in ("Alba", "Tramonto", "Notte_100%")]
    assert client.get("/api/me/player").json() == {"tracks": [], "index": -1, "position": 0}
    r = client.put("/api/me/player", json={"track_ids": ids, "index": 1, "position": 42.5})
    assert r.status_code == 204
    state = client.get("/api/me/player").json()
    assert [t["title"] for t in state["tracks"]] == ["Alba", "Tramonto", "Notte_100%"]
    assert state["index"] == 1 and state["position"] == 42.5

    # un brano rimosso dalla libreria esce dalla coda e l'indice si riallinea
    (library / "Band/Primo/01.mp3").unlink()
    app = client.app
    with app.state.session_factory() as db:
        scan_library(db, app.state.settings.music_dir, app.state.settings.covers_dir)
    state = client.get("/api/me/player").json()
    assert [t["title"] for t in state["tracks"]] == ["Tramonto", "Notte_100%"]
    assert state["index"] == 0 and state["position"] == 42.5

    login(client, "carla")
    assert client.get("/api/me/player").json()["tracks"] == []


# --- playlist --------------------------------------------------------------------------


def test_playlist_crud_and_order(lib):
    client, tracks = lib
    a, t, n = (tracks[x]["id"] for x in ("Alba", "Tramonto", "Notte_100%"))
    pl = client.post("/api/playlists", json={"name": "Viaggio", "track_ids": [a, t]}).json()
    assert pl["track_count"] == 2 and not pl["smart"]
    assert pl["covers"]  # mosaico dalle copertine degli album

    pl = client.post(f"/api/playlists/{pl['id']}/tracks", json={"track_ids": [n, a]}).json()
    assert [e["track"]["title"] for e in pl["entries"]] == [
        "Alba",
        "Tramonto",
        "Notte_100%",
        "Alba",
    ]
    pl = client.post(
        f"/api/playlists/{pl['id']}/tracks", json={"track_ids": [n], "position": 0}
    ).json()
    titles = [e["track"]["title"] for e in pl["entries"]]
    assert titles == ["Notte_100%", "Alba", "Tramonto", "Notte_100%", "Alba"]

    last = pl["entries"][-1]["entry_id"]
    pl = client.post(f"/api/playlists/{pl['id']}/entries/{last}/move", json={"to": 0}).json()
    assert [e["track"]["title"] for e in pl["entries"]][:2] == ["Alba", "Notte_100%"]

    first = pl["entries"][0]["entry_id"]
    pl = client.delete(f"/api/playlists/{pl['id']}/entries/{first}").json()
    assert pl["track_count"] == 4

    pl = client.patch(
        f"/api/playlists/{pl['id']}", json={"name": "Viaggio 2", "description": "estate"}
    ).json()
    assert pl["name"] == "Viaggio 2" and pl["description"] == "estate"
    assert [p["name"] for p in client.get("/api/playlists").json()] == ["Viaggio 2"]
    assert client.delete(f"/api/playlists/{pl['id']}").status_code == 204
    assert client.get("/api/playlists").json() == []


def test_playlists_are_private(lib):
    client, tracks = lib
    pl = client.post("/api/playlists", json={"name": "Di Bob"}).json()
    login(client, "carla")
    assert client.get("/api/playlists").json() == []
    assert client.get(f"/api/playlists/{pl['id']}").status_code == 404
    assert client.delete(f"/api/playlists/{pl['id']}").status_code == 404
    r = client.post(f"/api/playlists/{pl['id']}/tracks", json={"track_ids": [tracks["Alba"]["id"]]})
    assert r.status_code == 404


def test_smart_playlists(lib):
    client, tracks = lib
    client.put(f"/api/me/likes/{tracks['Tramonto']['id']}")
    client.post("/api/me/history", json={"track_id": tracks["Alba"]["id"]})

    def smart(rules, **kw):
        body = {"name": "Smart", "rules": {"rules": rules, "sort": "title", **kw}}
        r = client.post("/api/playlists", json=body)
        assert r.status_code == 201, r.text
        return [e["track"]["title"] for e in r.json()["entries"]]

    # "artist" cerca anche nell'artista dell'album
    assert smart([{"field": "artist", "op": "contains", "value": "band"}]) == ["Alba", "Tramonto"]
    assert smart([{"field": "year", "op": "gte", "value": 2021}]) == ["Notte_100%"]
    assert smart([{"field": "liked", "op": "is", "value": True}]) == ["Tramonto"]
    assert smart([{"field": "plays", "op": "gte", "value": 1}]) == ["Alba"]
    assert smart([{"field": "last_played_days", "op": "gte", "value": 30}]) == [
        "Notte_100%",
        "Tramonto",
    ]
    assert smart([{"field": "added_days", "op": "lte", "value": 7}], limit=2) == [
        "Alba",
        "Notte_100%",
    ]
    assert (
        smart(
            [
                {"field": "genre", "op": "is", "value": "rock"},
                {"field": "title", "op": "not_contains", "value": "o"},
            ]
        )
        == ["Alba"]
    )
    assert smart(
        [
            {"field": "album", "op": "is", "value": "secondo"},
            {"field": "liked", "op": "is", "value": True},
        ],
        match="any",
    ) == ["Notte_100%", "Tramonto"]

    # le regole si possono modificare; non si aggiungono brani a mano
    pl = client.get("/api/playlists").json()[0]
    r = client.post(f"/api/playlists/{pl['id']}/tracks", json={"track_ids": [1]})
    assert r.status_code == 409
    pl = client.patch(
        f"/api/playlists/{pl['id']}",
        json={"rules": {"rules": [{"field": "title", "op": "is", "value": "alba"}]}},
    ).json()
    assert [e["track"]["title"] for e in pl["entries"]] == ["Alba"]


def test_smart_rules_validation(lib):
    client, _ = lib
    bad = [
        {"field": "year", "op": "contains", "value": 2000},
        {"field": "year", "op": "gte", "value": "abc"},
        {"field": "title", "op": "contains", "value": "  "},
    ]
    for rule in bad:
        r = client.post("/api/playlists", json={"name": "x", "rules": {"rules": [rule]}})
        assert r.status_code == 422, rule


def test_m3u_export_and_import(lib):
    client, tracks = lib
    ids = [tracks[x]["id"] for x in ("Tramonto", "Alba")]
    pl = client.post("/api/playlists", json={"name": "Esporta", "track_ids": ids}).json()
    r = client.get(f"/api/playlists/{pl['id']}/m3u")
    assert r.status_code == 200
    assert 'filename="Esporta.m3u8"' in r.headers["content-disposition"]
    text = r.text
    assert text.splitlines()[:4] == [
        "#EXTM3U",
        "#PLAYLIST:Esporta",
        "#EXTINF:1,Band feat. Ospite - Tramonto",
        "Band/Primo/02.mp3",
    ]

    # import: percorsi relativi, assoluti di un altro sistema, solo EXTINF, sconosciuti
    content = (
        text
        + "#EXTINF:1,Altro - Notte_100%\nC:\\Users\\x\\Musica\\Altro\\Secondo\\01.mp3\n"
        + "#EXTINF:200,Sconosciuto - Niente\n/mnt/x/niente.mp3\n"
        + "#EXTINF:1,Band - Alba\nperso/chissà.mp3\n"
        + "/altrove/01.mp3\n"  # nome file ambiguo: non abbinato
    )
    r = client.post("/api/playlists/import", json={"content": content})
    assert r.status_code == 201, r.text
    data = r.json()
    assert data["playlist"]["name"] == "Esporta"
    assert data["matched"] == 4
    assert data["unmatched"] == ["Sconosciuto - Niente", "/altrove/01.mp3"]
    detail = client.get(f"/api/playlists/{data['playlist']['id']}").json()
    assert [e["track"]["title"] for e in detail["entries"]] == [
        "Tramonto",
        "Alba",
        "Notte_100%",
        "Alba",
    ]

    r = client.post("/api/playlists/import", json={"content": "#EXTM3U\n"})
    assert r.status_code == 422


def test_parse_m3u_basic():
    name, items = parse_m3u("﻿#EXTM3U\r\n#EXTINF:-1,Radio\r\nhttp://x\r\n\r\nfile.mp3\r\n")
    assert name is None
    assert [(i.path, i.title, i.duration) for i in items] == [
        ("http://x", "Radio", None),
        ("file.mp3", None, None),
    ]


def test_duplicate_play_window_allows_later_play(lib, monkeypatch):
    client, tracks = lib
    import app.api.me as me

    monkeypatch.setattr(me, "DUPLICATE_PLAY_WINDOW", timedelta(seconds=0.05))
    tid = tracks["Alba"]["id"]
    client.post("/api/me/history", json={"track_id": tid})
    time.sleep(0.1)
    client.post("/api/me/history", json={"track_id": tid})
    assert len(client.get("/api/me/history").json()) == 2
