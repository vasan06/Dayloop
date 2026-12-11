from __future__ import annotations

import hashlib
import re
import time
from threading import Lock

import jwt
import requests
from cryptography import x509
from fastapi import Header, HTTPException, status

from app.core.config import get_settings

_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
_CERT_REFRESH_INTERVAL = 30.0
_CERT_LOCK = Lock()
_CERT_CACHE: dict[str, object] = {
    "expires_at": 0.0, "next_attempt_at": 0.0, "certs": {},
}


def _ensure_enabled(user: dict | None) -> dict:
    if not user:
        raise HTTPException(status_code=401, detail="User account was not found.")
    if user.get("admin_disabled"):
        raise HTTPException(status_code=403, detail="This DayLoop account has been disabled by an administrator.")
    return user


def _firebase_signing_cert(kid: str) -> str:
    with _CERT_LOCK:
        now = time.monotonic()
        certs = _CERT_CACHE["certs"]
        fresh = now < _CERT_CACHE["expires_at"]
        if fresh and kid in certs:
            return certs[kid]
        if now < _CERT_CACHE["next_attempt_at"]:
            raise ValueError("Firebase signing key was not found.")
        # Bound refresh attempts (including failures), but still allow key rotation.
        _CERT_CACHE["next_attempt_at"] = now + _CERT_REFRESH_INTERVAL
        response = requests.get(_CERTS_URL, timeout=5)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict) or not data or not all(
            isinstance(value, str) and value for value in data.values()
        ):
            raise ValueError("Firebase returned invalid signing certificates.")
        max_age = 300
        for part in response.headers.get("Cache-Control", "").split(","):
            part = part.strip()
            if part.startswith("max-age="):
                try:
                    max_age = max(0, int(part.split("=", 1)[1]))
                except ValueError:
                    pass
        # If Google's certificates expire earlier, let a normal refresh occur
        # after expiry, without allowing sub-second repeated lookups.
        _CERT_CACHE["certs"] = data
        if max_age:
            _CERT_CACHE["next_attempt_at"] = now + min(_CERT_REFRESH_INTERVAL, max_age)
        _CERT_CACHE["expires_at"] = now + max_age
        if kid not in data:
            raise ValueError("Firebase signing key was not found.")
        return data[kid]


def verify_firebase_id_token(token: str) -> dict:
    project_id = get_settings()["firebase_project_id"]
    if not project_id:
        raise RuntimeError("FIREBASE_PROJECT_ID is required for Firebase authentication.")
    header = jwt.get_unverified_header(token)
    if header.get("alg") != "RS256":
        raise ValueError("Firebase ID token must use RS256.")
    kid = header.get("kid")
    if not isinstance(kid, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,128}", kid):
        raise ValueError("Firebase ID token key ID is invalid.")
    cert = _firebase_signing_cert(kid)

    # Google publishes X.509 certificates, not bare public keys.
    # PyJWT needs the public key extracted from the certificate.
    public_key = x509.load_pem_x509_certificate(cert.encode("utf-8")).public_key()

    claims = jwt.decode(
        token,
        public_key,
        algorithms=["RS256"],
        audience=project_id,
        issuer=f"https://securetoken.google.com/{project_id}",
        options={"require": ["exp", "iat", "aud", "iss", "sub"]},
        leeway=30,
    )
    subject = str(claims.get("sub") or "")
    if not subject or len(subject) > 128:
        raise ValueError("Firebase ID token subject is invalid.")
    claims["uid"] = subject
    return claims


def uid_hash(uid: str) -> str:
    return hashlib.sha256(uid.encode("utf-8")).hexdigest()


def lock_identity(connection, uid: str) -> None:
    # Serialize account provisioning with permanent deletion.
    connection.execute("SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))", (uid,))


def get_current_user(
    authorization: str | None = Header(default=None),
    x_dayloop_dev_user: str | None = Header(default=None),
    x_dayloop_dev_email: str | None = Header(default=None),
    x_dayloop_dev_name: str | None = Header(default=None),
) -> dict:
    settings = get_settings()
    if settings["auth_mode"] == "development" and settings["app_env"] == "development":
        if not x_dayloop_dev_user:
            raise HTTPException(status_code=401, detail="Local development identity is missing.")
        from app.core.database import fetch_one
        return _ensure_enabled(fetch_one(
            "INSERT INTO users (firebase_uid,email,display_name,last_seen_at) VALUES (%s,%s,%s,now()) "
            "ON CONFLICT (firebase_uid) DO UPDATE SET "
            "email=COALESCE(EXCLUDED.email,users.email),"
            "display_name=COALESCE(users.display_name,EXCLUDED.display_name),last_seen_at=now() "
            "RETURNING id,firebase_uid,admin_disabled",
            (
                f"local:{x_dayloop_dev_user}",
                x_dayloop_dev_email or f"{x_dayloop_dev_user}@local.dayloop",
                x_dayloop_dev_name or "Local DayLoop user",
            ),
        ))
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="A Firebase ID token is required.",
        )
    try:
        claims = verify_firebase_id_token(authorization[7:])
    except Exception as error:
        detail = "The Firebase ID token is invalid or expired."
        if settings["app_env"] == "development":
            detail = f"{detail} ({type(error).__name__}: {error})"
        raise HTTPException(status_code=401, detail=detail) from error

    return sync_firebase_account(claims)


def sync_firebase_account(claims: dict, *, designated_owner_email: str | None = None) -> dict:
    """Upsert a trusted Firebase identity while respecting disabled and deleted accounts."""
    from app.core.database import get_connection
    with get_connection() as connection:
        if designated_owner_email:
            lock_identity(connection, "dayloop:designated-owner:" + designated_owner_email)
            conflict = connection.execute(
                "SELECT 1 FROM users WHERE lower(btrim(email))=%s AND firebase_uid<>%s "
                "AND firebase_uid NOT LIKE 'local:%%' LIMIT 1",
                (designated_owner_email, claims["uid"]),
            ).fetchone()
            if conflict:
                raise HTTPException(409, "Owner access does not match the existing Firebase identity.")
        lock_identity(connection, claims["uid"])
        if connection.execute("SELECT 1 FROM account_deletions WHERE uid_hash=%s", (uid_hash(claims["uid"]),)).fetchone():
            raise HTTPException(410, "This DayLoop account has been permanently deleted or is awaiting final cleanup.")
        return _ensure_enabled(connection.execute(
            "INSERT INTO users (firebase_uid,email,display_name,last_seen_at) VALUES (%s,%s,%s,now()) "
            "ON CONFLICT (firebase_uid) DO UPDATE SET email=EXCLUDED.email,"
            "display_name=COALESCE(users.display_name,EXCLUDED.display_name),last_seen_at=now() "
            "RETURNING id,firebase_uid,admin_disabled",
            (claims["uid"], claims.get("email"), claims.get("name")),
        ).fetchone())
