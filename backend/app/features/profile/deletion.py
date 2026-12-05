"""Durable, owner-only account erasure. Firebase credentials never leave the API host."""
import json
import logging
import os
import shutil
import time
from functools import lru_cache

from fastapi import HTTPException
from firebase_admin import auth, credentials, initialize_app

from app.core.auth import lock_identity, uid_hash
from app.core.config import get_settings
from app.core.database import get_connection
from app.features.attachments.routes import resolve_storage_path

logger = logging.getLogger("dayloop.account-deletions")


def configured() -> bool:
    return bool(os.getenv("FIREBASE_ADMIN_CREDENTIALS_JSON", "").strip())


@lru_cache(maxsize=1)
def admin_app():
    raw = os.getenv("FIREBASE_ADMIN_CREDENTIALS_JSON", "")
    if not raw:
        raise RuntimeError("Firebase Admin credentials are not configured.")
    info = json.loads(raw)
    project = get_settings()["firebase_project_id"]
    if not project or info.get("project_id") != project:
        raise RuntimeError("Firebase Admin credential project does not match DayLoop.")
    return initialize_app(credentials.Certificate(info), {"projectId": project}, name="dayloop-deletion")


def verify_deletion_ready(uid: str) -> None:
    # Fail closed before any database writes if credentials are unavailable.
    try:
        app = admin_app()
        try:
            auth.get_user(uid, app=app)
        except auth.UserNotFoundError:
            pass
    except Exception:
        raise HTTPException(503, "Account deletion is not available right now. No data was deleted.")


def request_deletion(uid: str) -> str:
    with get_connection() as connection:
        lock_identity(connection, uid)
        existing = connection.execute(
            "SELECT completed_at FROM account_deletions WHERE uid_hash=%s", (uid_hash(uid),)
        ).fetchone()
        if existing:
            return "completed" if existing["completed_at"] else "pending"
        owner = connection.execute("SELECT id FROM users WHERE firebase_uid=%s FOR UPDATE", (uid,)).fetchone()
        owner_id = owner["id"] if owner else None
        connection.execute(
            "INSERT INTO account_deletions(uid_hash,firebase_uid,user_id) VALUES (%s,%s,%s)",
            (uid_hash(uid), uid, owner_id),
        )
        if owner_id:
            connection.execute("DELETE FROM users WHERE id=%s", (owner_id,))
            connection.execute("DELETE FROM sync_change_log WHERE user_id=%s", (owner_id,))
    return "pending"


def process_one_deletion() -> bool:
    with get_connection() as connection:
        row = connection.execute(
            "SELECT uid_hash,firebase_uid,user_id,attempts FROM account_deletions "
            "WHERE completed_at IS NULL AND next_attempt_at<=now() "
            "ORDER BY requested_at LIMIT 1 FOR UPDATE SKIP LOCKED"
        ).fetchone()
        if not row:
            return False
        try:
            if row["user_id"]:
                folder = resolve_storage_path(str(row["user_id"]))
                if folder.exists():
                    shutil.rmtree(folder)
            if not configured():
                raise RuntimeError("Firebase Admin cleanup is not configured.")
            try:
                auth.delete_user(row["firebase_uid"], app=admin_app())
            except auth.UserNotFoundError:
                pass  # Idempotent retry after an interrupted response.
        except Exception:
            logger.warning("Account cleanup failed; a durable retry remains queued.")
            delay = min(3600, 30 * 2 ** min(row["attempts"], 7))
            connection.execute(
                "UPDATE account_deletions SET attempts=attempts+1,next_attempt_at=now()+(%s * interval '1 second') WHERE uid_hash=%s",
                (delay, row["uid_hash"]),
            )
        else:
            connection.execute(
                "UPDATE account_deletions SET completed_at=now(),firebase_uid=NULL,user_id=NULL WHERE uid_hash=%s",
                (row["uid_hash"],),
            )
        return True


def run_deletion_worker() -> None:
    while True:
        try:
            time.sleep(1 if process_one_deletion() else 15)
        except Exception:
            logger.warning("Account cleanup worker failed; retrying.")
            time.sleep(30)
