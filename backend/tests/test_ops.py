import json
import logging
import sqlite3

from app.ops.logging_setup import JsonFormatter, request_id
from app.ops.security import RateLimiter

from .conftest import login

# --- backup ---------------------------------------------------------------------------


def test_backup_create_list_download_delete(client, library):
    login(client, "alice")
    client.post("/api/playlists", json={"name": "Da salvare"})
    r = client.post("/api/admin/backups")
    assert r.status_code == 201, r.text
    name = r.json()["name"]
    assert [b["name"] for b in client.get("/api/admin/backups").json()] == [name]

    data = client.get(f"/api/admin/backups/{name}")
    assert data.status_code == 200
    path = client.app.state.settings.backup_dir / "copy.db"
    path.write_bytes(data.content)
    with sqlite3.connect(path) as con:  # il backup è un database valido e completo
        assert con.execute("select name from playlists").fetchall() == [("Da salvare",)]

    assert client.get("/api/admin/backups/..%2Fportyfy.db").status_code == 404
    assert client.get("/api/admin/backups/secret_key").status_code == 404
    assert client.delete(f"/api/admin/backups/{name}").status_code == 204
    assert client.get("/api/admin/backups").json() == []

    login(client, "bob")
    assert client.get("/api/admin/backups").status_code == 403
    assert client.post("/api/admin/backups").status_code == 403


def test_backup_retention(client):
    m = client.app.state.backups
    m.keep = 2
    names = [m.create().name for _ in range(4)]
    assert [b.name for b in m.list()] == names[:-3:-1]


# --- stato ------------------------------------------------------------------------------


def test_status_page(client, library):
    login(client, "alice")
    client.post("/api/library/scan")
    for _ in range(100):
        if not client.get("/api/library/status").json()["running"]:
            break
    st = client.get("/api/admin/status").json()
    assert st["version"] and st["auth_mode"] == "mock"
    assert st["library"]["tracks"] == 3 and st["library"]["users"] >= 1
    assert st["storage"]["music"]["free"] > 0
    assert st["storage"]["database_bytes"] > 0
    assert st["ffmpeg"]
    assert st["jobs"]["downloads"]["active"] == 0
    assert st["backups"]["latest"] is None
    login(client, "bob")
    assert client.get("/api/admin/status").status_code == 403


def test_health_has_version(client):
    assert client.get("/api/health").json()["version"]


# --- hardening --------------------------------------------------------------------------


def test_security_headers_and_request_id(client):
    r = client.get("/api/health")
    assert "default-src 'self'" in r.headers["content-security-policy"]
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "strict-transport-security" not in r.headers  # sviluppo in http
    assert len(r.headers["x-request-id"]) == 16
    assert (
        client.get("/api/health", headers={"x-request-id": "abc-123"}).headers["x-request-id"]
        == "abc-123"
    )


def test_hsts_with_https(settings, lrclib):
    from fastapi.testclient import TestClient

    from app.main import create_app

    settings.public_url = "https://portyfy.example.com"
    with TestClient(create_app(settings, lyrics_provider=lrclib)) as c:
        assert c.get("/api/health").headers["strict-transport-security"].startswith("max-age")


def test_login_rate_limit(client):
    client.app.state.settings.rate_limit_auth = 3
    for _ in range(3):
        assert client.post("/api/auth/mock/login", json={"username": "bob"}).status_code == 200
    r = client.post("/api/auth/mock/login", json={"username": "bob"})
    assert r.status_code == 429 and int(r.headers["retry-after"]) >= 1
    client.app.state.rate_limiter.reset()
    assert client.post("/api/auth/mock/login", json={"username": "bob"}).status_code == 200


def test_rate_limiter_window():
    rl = RateLimiter()
    assert rl.check("k", 2, window=0.2) is None
    assert rl.check("k", 2, window=0.2) is None
    assert rl.check("k", 2, window=0.2) is not None
    assert rl.check("other", 2, window=0.2) is None
    assert rl.check("k", 0) is None  # 0 = nessun limite


def test_stream_path_traversal(client, library):
    login(client, "alice")
    client.post("/api/library/scan")
    for _ in range(100):
        if not client.get("/api/library/status").json()["running"]:
            break
    secret = client.app.state.settings.data_dir / "segreto.txt"
    secret.write_text("non deve uscire")
    with client.app.state.session_factory() as db:
        from app.models import Track

        t = db.query(Track).first()
        t.path = "../data/segreto.txt"
        db.commit()
        tid = t.id
    assert secret.exists()
    assert client.get(f"/api/tracks/{tid}/stream").status_code == 404


# --- log ----------------------------------------------------------------------------------


def test_json_log_format():
    token = request_id.set("req1")
    try:
        rec = logging.makeLogRecord(
            {"name": "portyfy.http", "levelname": "INFO", "msg": "GET %s", "args": ("/x",)}
        )
        rec.status = 200
        line = json.loads(JsonFormatter().format(rec))
    finally:
        request_id.reset(token)
    assert line["message"] == "GET /x" and line["status"] == 200
    assert line["request_id"] == "req1" and line["level"] == "INFO"


def test_requests_are_logged(client, caplog):
    with caplog.at_level(logging.INFO, logger="portyfy.http"):
        client.get("/api/auth/config")
        client.get("/api/health")  # escluso: troppo frequente
    msgs = [r.getMessage() for r in caplog.records if r.name == "portyfy.http"]
    assert any(m.startswith("GET /api/auth/config 200") for m in msgs)
    assert not any("/api/health" in m for m in msgs)
