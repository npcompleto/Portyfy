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
