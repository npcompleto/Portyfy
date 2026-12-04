from fastapi.testclient import TestClient

from app.auth.users import normalize_groups
from app.config import Settings
from app.main import create_app

from .conftest import FakeLrcLib, login


def test_requires_login(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/tracks").status_code == 401


def test_config_lists_mock_users(client):
    data = client.get("/api/auth/config").json()
    assert data["mode"] == "mock"
    users = {u["username"]: u for u in data["mock_users"]}
    assert users["alice"]["is_admin"] is True
    assert users["bob"]["is_admin"] is False


def test_mock_login_and_logout(client):
    login(client, "alice")
    me = client.get("/api/auth/me").json()
    assert me["username"] == "alice"
    assert me["is_admin"] is True
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_users_are_separate(client):
    login(client, "alice")
    alice_id = client.get("/api/auth/me").json()["id"]
    login(client, "bob")
    bob = client.get("/api/auth/me").json()
    assert bob["id"] != alice_id
    assert bob["is_admin"] is False


def test_unknown_mock_user(client):
    r = client.post("/api/auth/mock/login", json={"username": "mallory"})
    assert r.status_code == 404


def test_user_without_group_is_rejected(tmp_path):
    s = Settings(
        auth_mode="mock",
        music_dir=tmp_path / "m",
        data_dir=tmp_path / "d",
        secret_key="x",
        scan_on_startup=False,
        mock_users=[{"username": "ospite", "display_name": "Ospite", "groups": ["altro"]}],
    )
    with TestClient(create_app(s, lyrics_provider=FakeLrcLib())) as c:
        r = c.post("/api/auth/mock/login", json={"username": "ospite"})
        assert r.status_code == 403


def test_scan_requires_admin(client):
    login(client, "bob")
    assert client.post("/api/library/scan").status_code == 403
    login(client, "alice")
    assert client.post("/api/library/scan").status_code == 202


def test_kanidm_endpoints_disabled_in_mock_mode(client):
    assert client.get("/api/auth/login", follow_redirects=False).status_code == 404


def test_normalize_kanidm_groups():
    groups = normalize_groups(["Portyfy_Admins@idm.example.com", "portyfy_users"])
    assert groups == {"portyfy_admins", "portyfy_users"}
