"""Flusso Kanidm con un client OIDC finto (nessuna rete)."""

from types import SimpleNamespace

from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app

from .conftest import FakeLrcLib


class FakeKanidm:
    def __init__(self, userinfo):
        self.userinfo_claims = userinfo
        self.redirect_uri = None

    async def authorize_redirect(self, request, redirect_uri):
        self.redirect_uri = redirect_uri
        return RedirectResponse("https://idm.example.com/ui/oauth2?...")

    async def authorize_access_token(self, request):
        return {"access_token": "x", "userinfo": dict(self.userinfo_claims)}

    async def userinfo(self, token):
        return {}


def make_client(tmp_path, claims):
    s = Settings(
        auth_mode="mock",
        music_dir=tmp_path / "m",
        data_dir=tmp_path / "d",
        secret_key="x",
        scan_on_startup=False,
        public_url="https://portyfy.example.com",
    )
    app = create_app(s, lyrics_provider=FakeLrcLib())
    s.auth_mode = "kanidm"
    fake = FakeKanidm(claims)
    app.state.oauth = SimpleNamespace(kanidm=fake)
    return TestClient(app), fake


def test_kanidm_login_flow(tmp_path):
    claims = {
        "sub": "6f0a-uuid",
        "preferred_username": "papa@idm.example.com",
        "name": "Papà",
        "email": "papa@example.com",
        "groups": ["portyfy_admins@idm.example.com", "portyfy_users@idm.example.com"],
    }
    client, fake = make_client(tmp_path, claims)
    with client:
        r = client.get("/api/auth/login", follow_redirects=False)
        assert r.status_code in (302, 307)
        assert fake.redirect_uri == "https://portyfy.example.com/api/auth/callback"

        r = client.get("/api/auth/callback?code=abc&state=s", follow_redirects=False)
        assert r.status_code == 302 and r.headers["location"] == "/"
        me = client.get("/api/auth/me").json()
        assert me["username"] == "papa" and me["display_name"] == "Papà"
        assert me["is_admin"] is True
        # il login simulato è disabilitato in modalità kanidm
        assert client.post("/api/auth/mock/login", json={"username": "alice"}).status_code == 404


def test_kanidm_user_without_group(tmp_path):
    client, _ = make_client(tmp_path, {"sub": "u2", "preferred_username": "ospite", "groups": []})
    with client:
        r = client.get("/api/auth/callback?code=abc", follow_redirects=False)
        assert r.status_code == 403
        assert client.get("/api/auth/me").status_code == 401
