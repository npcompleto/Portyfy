"""Endpoint di autenticazione.

- AUTH_MODE=mock: login simulato scegliendo un utente fittizio; crea la stessa sessione
  e passa dallo stesso provisioning (`upsert_user`) del flusso reale.
- AUTH_MODE=kanidm: OIDC Authorization Code + PKCE (S256) verso Kanidm.
"""

from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..config import Settings
from ..db import get_db
from ..models import User
from ..ops.security import rate_limit
from .deps import current_user
from .users import upsert_user

router = APIRouter(prefix="/api/auth", tags=["auth"])


class UserOut(BaseModel):
    id: int
    username: str
    display_name: str
    email: str | None
    is_admin: bool


class MockUserOut(BaseModel):
    username: str
    display_name: str
    is_admin: bool


class AuthConfig(BaseModel):
    mode: str
    mock_users: list[MockUserOut] = []


class MockLogin(BaseModel):
    username: str


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def build_oauth(settings: Settings) -> OAuth | None:
    if settings.auth_mode != "kanidm":
        return None
    if not settings.kanidm_url or not settings.kanidm_client_secret:
        raise RuntimeError("AUTH_MODE=kanidm richiede PORTYFY_KANIDM_URL e KANIDM_CLIENT_SECRET")
    oauth = OAuth()
    oauth.register(
        name="kanidm",
        client_id=settings.kanidm_client_id,
        client_secret=settings.kanidm_client_secret,
        server_metadata_url=settings.kanidm_metadata_url,
        client_kwargs={"scope": settings.kanidm_scopes, "code_challenge_method": "S256"},
    )
    return oauth


def _login_session(request: Request, user: User) -> None:
    request.session.clear()
    request.session["uid"] = user.id


@router.get("/config", response_model=AuthConfig)
def auth_config(settings: Settings = Depends(get_settings_dep)) -> AuthConfig:
    if settings.auth_mode == "mock":
        admin = settings.admin_group.lower()
        return AuthConfig(
            mode="mock",
            mock_users=[
                MockUserOut(
                    username=u.username,
                    display_name=u.display_name,
                    is_admin=admin in {g.lower() for g in u.groups},
                )
                for u in settings.mock_users
            ],
        )
    return AuthConfig(mode=settings.auth_mode)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)) -> User:
    return user


@router.post(
    "/mock/login",
    response_model=UserOut,
    dependencies=[Depends(rate_limit("auth", "rate_limit_auth"))],
)
def mock_login(
    body: MockLogin,
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> User:
    if settings.auth_mode != "mock":
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    mock = next((u for u in settings.mock_users if u.username == body.username), None)
    if mock is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Utente simulato inesistente")
    claims = {
        "sub": f"mock:{mock.username}",
        "preferred_username": mock.username,
        "name": mock.display_name,
        "email": f"{mock.username}@portyfy.local",
        "groups": mock.groups,
    }
    user = upsert_user(db, settings, claims)
    _login_session(request, user)
    return user


@router.get("/login", dependencies=[Depends(rate_limit("auth", "rate_limit_auth"))])
async def kanidm_login(request: Request, settings: Settings = Depends(get_settings_dep)):
    oauth: OAuth | None = request.app.state.oauth
    if oauth is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    redirect_uri = settings.public_url.rstrip("/") + "/api/auth/callback"
    return await oauth.kanidm.authorize_redirect(request, redirect_uri)


@router.get("/callback", dependencies=[Depends(rate_limit("auth", "rate_limit_auth"))])
async def kanidm_callback(
    request: Request,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
):
    oauth: OAuth | None = request.app.state.oauth
    if oauth is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND)
    try:
        token = await oauth.kanidm.authorize_access_token(request)
    except OAuthError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Login fallito: {exc.error}") from exc
    claims = dict(token.get("userinfo") or {})
    if "groups" not in claims:
        # alcuni setup espongono i gruppi solo da userinfo
        claims.update(await oauth.kanidm.userinfo(token=token))
    user = upsert_user(db, settings, claims)
    _login_session(request, user)
    return RedirectResponse("/", status_code=status.HTTP_302_FOUND)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request) -> None:
    request.session.clear()
