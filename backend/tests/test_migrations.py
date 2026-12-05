import sqlite3

from app.db import make_engine


def test_old_database_gets_new_columns(tmp_path):
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.executescript(
        """
        CREATE TABLE tracks (id INTEGER PRIMARY KEY, path VARCHAR UNIQUE, title VARCHAR,
            artist_id INTEGER, album_id INTEGER, track_no INTEGER, disc_no INTEGER,
            duration FLOAT, genre VARCHAR, year INTEGER, mtime FLOAT, size INTEGER,
            added_at DATETIME);
        INSERT INTO tracks (id, path, title, artist_id, album_id, duration, mtime, size)
            VALUES (1, 'a.mp3', 'A', 1, 1, 10, 0, 0);
        """
    )
    con.close()
    make_engine(f"sqlite:///{path}")
    con = sqlite3.connect(path)
    cols = {row[1] for row in con.execute("PRAGMA table_info(tracks)")}
    assert {"bitrate", "rg_track_gain", "rg_album_peak"} <= cols
    assert con.execute("SELECT title, rg_track_gain FROM tracks").fetchall() == [("A", None)]
    con.close()


def test_tracks_from_older_versions_are_reread(client, library):
    from app.library.scanner import scan_library
    from app.models import Track

    app = client.app
    s = app.state.settings
    with app.state.session_factory() as db:
        assert scan_library(db, s.music_dir, s.covers_dir).added == 3
        for t in db.query(Track):
            t.bitrate = None  # come un database creato prima della fase 6
        db.commit()
        result = scan_library(db, s.music_dir, s.covers_dir)
        assert (result.updated, result.unchanged) == (3, 0)
        assert all(t.bitrate for t in db.query(Track))
        assert scan_library(db, s.music_dir, s.covers_dir).unchanged == 3
