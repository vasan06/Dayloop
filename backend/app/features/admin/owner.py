"""Additional, fail-closed authorization for the administrative workspace."""
from fastapi import Header, HTTPException

from app.core.auth import sync_firebase_account, verify_firebase_id_token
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
    if str(claims.get("email") or "").strip().casefold() != owner_email:
        raise HTTPException(403, "This account does not have administrative access.")
    if claims.get("email_verified") is not True:
        raise HTTPException(403, "Verify the administrator account’s email address, then sign in again.")
    # The Android workspace may load exclusively from local data. Synchronize the
    # verified owner identity through the same path as ordinary authenticated API
    # requests, rather than requiring an earlier request to have created its row.
    account = fetch_one(
        "SELECT u.id,u.email,u.admin_disabled,EXISTS(SELECT 1 FROM users other "
        "WHERE lower(btrim(other.email))=identity.owner_email AND other.firebase_uid<>identity.uid "
        "AND other.firebase_uid NOT LIKE 'local:%%') AS conflicting_owner "
        "FROM (VALUES (%s,%s)) AS identity(uid,owner_email) "
        "LEFT JOIN users u ON u.firebase_uid=identity.uid",
        (claims["uid"], owner_email),
    )
    if account and account.get("conflicting_owner"):
        raise HTTPException(409, "Owner access does not match the existing Firebase identity.")
    if account and account["id"] and account["admin_disabled"]:
        raise HTTPException(403, "The administrator account is unavailable.")
    if account and account["id"] and str(account.get("email") or "").strip().casefold() == owner_email:
        owner_id = account["id"]
    else:
        owner_id = sync_firebase_account(claims, designated_owner_email=owner_email)["id"]
    return {"id": owner_id, "auth_time": claims.get("auth_time", 0)}
