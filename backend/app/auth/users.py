"""Provisioning utenti a partire dai claim OIDC (reali o simulati)."""

from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import Settings
from ..models import User, utcnow


def normalize_groups(raw: Any) -> set[str]:
    """Kanidm restituisce i gruppi come SPN (`gruppo@dominio`) o UUID: teniamo il nome."""
    if not raw:
        return set()
    if isinstance(raw, str):
        raw = [raw]
    return {str(g).split("@", 1)[0].lower() for g in raw}


def upsert_user(db: Session, settings: Settings, claims: dict[str, Any]) -> User:
    sub = claims.get("sub")
    if not sub:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Claim 'sub' mancante")

    groups = normalize_groups(claims.get("groups"))
    admin_group = settings.admin_group.lower()
    user_group = settings.user_group.lower()
    if not groups & {admin_group, user_group}:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"Accesso negato: l'utente non appartiene a '{settings.user_group}'",
        )

    username = claims.get("preferred_username") or claims.get("name") or sub
    username = str(username).split("@", 1)[0]
    display_name = claims.get("name") or username

    user = db.scalar(select(User).where(User.sub == sub))
    if user is None:
        user = User(sub=sub, username=username, display_name=display_name)
        db.add(user)
    user.username = username
    user.display_name = display_name
    user.email = claims.get("email")
    user.is_admin = admin_group in groups
    user.last_login_at = utcnow()
    db.commit()
    db.refresh(user)
    return user
