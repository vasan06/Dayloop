"""Additional, fail-closed authorization for the administrative workspace."""
from fastapi import Header, HTTPException

from app.core.auth import verify_firebase_id_token
from app.core.config import get_settings
from app.core.database import fetch_one


def require_owner(authorization: str | None = Header(default=None)) -> dict:
    owner_email = get_settings().get("admin_owner_email", "")
    if not owner_email:
        raise HTTPException(503, "The administrator identity is not configured.")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in to your authorized DayLoop account.")
    try:
        claims = verify_firebase_id_token(authorization[7:])
    except Exception as error:
        raise HTTPException(401, "Your authentication is invalid or expired.") from error
    if claims.get("email_verified") is not True or str(claims.get("email") or "").strip().casefold() != owner_email:
        raise HTTPException(403, "This account does not have administrative access.")
    account = fetch_one(
        "SELECT id,admin_disabled FROM users WHERE firebase_uid=%s AND lower(email)=%s",
        (claims["uid"], owner_email),
    )
    if not account or account["admin_disabled"]:
        raise HTTPException(403, "The administrator account is unavailable.")
    return {**account, "auth_time": claims.get("auth_time", 0)}
