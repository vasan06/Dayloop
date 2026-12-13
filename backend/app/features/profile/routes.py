import math
import re
import time
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel
from psycopg.errors import UniqueViolation

from app.core.auth import get_current_user, verify_firebase_id_token
from app.core.database import fetch_one, get_connection
from app.features.profile.deletion import request_deletion
from app.schemas.inputs import ProfileFields
from app.services.streaks import validate_timezone

router = APIRouter(prefix="/profile", tags=["profile"])
ALLOWED_ROLES = {"school_student", "student", "working", "freelancer", "entrepreneur", "organization", "educator", "other"}


@router.get("")
def get_profile(user: dict = Depends(get_current_user)) -> dict:
    return {"item": fetch_one(
        "SELECT email,display_name,username,age,role,photo_url,timezone,"
        " onboarding_completed,tour_completed,shortcut_guide_eligible FROM users WHERE id=%s",
        (user["id"],),
    )}


@router.put("")
def update_profile(payload: ProfileFields, user: dict = Depends(get_current_user)) -> dict:
    username = str(payload.get("username", "")).strip().lower()
    name = str(payload.get("display_name", username)).strip() or username
    role = str(payload.get("role", "")).strip()
    age = payload["age"]
    if not re.fullmatch(r"[a-z0-9_]{3,24}", username):
        raise HTTPException(status_code=422, detail="Username must be 3ÔÇô24 letters, numbers or underscores.")
    if role not in ALLOWED_ROLES:
        raise HTTPException(status_code=422, detail="Choose a valid role.")
    if not name or len(name) > 80:
        raise HTTPException(status_code=422, detail="Enter your name (up to 80 characters).")
    updates = ["display_name=%s", "username=%s", "age=%s", "role=%s"]
    parameters: list = [name, username, age, role]
    if "timezone" in payload:
        timezone = payload["timezone"].strip()
        if len(timezone) > 64:
            raise HTTPException(status_code=422, detail="Choose a valid IANA timezone.")
        updates.append("timezone=%s")
        parameters.append(validate_timezone(timezone))
    if "onboarding_completed" in payload:
        updates.append("onboarding_completed=%s")
        parameters.append(payload["onboarding_completed"])
    if "tour_completed" in payload:
        updates.append("tour_completed=%s")
        parameters.append(payload["tour_completed"])
    parameters.append(user["id"])
    try:
        item = fetch_one(
            f"UPDATE users SET {','.join(updates)},updated_at=now() "
            "WHERE id=%s RETURNING email,display_name,username,age,role,photo_url,timezone,"
            "onboarding_completed,tour_completed,shortcut_guide_eligible",
            tuple(parameters),
        )
    except UniqueViolation as error:
        raise HTTPException(status_code=409, detail="That username is already taken.") from error
    return {"item": item}

class ShortcutGuideOpen(BaseModel):
    session_id: UUID


@router.post("/shortcut-guide-open")
def record_shortcut_guide_open(payload: ShortcutGuideOpen, response: Response, user: dict = Depends(get_current_user)) -> dict:
    response.headers["Cache-Control"] = "no-store"
    user_id = user["id"]
    with get_connection() as db:
        profile = db.execute(
            "SELECT shortcut_guide_eligible FROM users WHERE id=%s FOR UPDATE", (user_id,),
        ).fetchone()
        if not profile:
            return {"show": False}
        events = db.execute(
            "SELECT count(*) AS total, coalesce(bool_or(session_id=%s),false) AS seen FROM shortcut_guide_opens WHERE user_id=%s",
            (payload.session_id, user_id),
        ).fetchone()
        if events["seen"]:
            return {"show": True}
        if not profile["shortcut_guide_eligible"] or events["total"] >= 10:
            return {"show": False}
        db.execute("INSERT INTO shortcut_guide_opens(user_id,session_id) VALUES (%s,%s)", (user_id, payload.session_id))
        if events["total"] == 9:
            db.execute("UPDATE users SET shortcut_guide_eligible=false WHERE id=%s", (user_id,))
        return {"show": True}


@router.post("/account-deletion", status_code=202)
def delete_account(payload: dict, authorization: str | None = Header(default=None)) -> dict:
    if payload.get("confirmation") != "DELETE":
        raise HTTPException(422, "Type DELETE to confirm permanent account deletion.")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in to delete your account.")
    try:
        claims = verify_firebase_id_token(authorization[7:])
        uid = claims["uid"]
        age = time.time() - float(claims.get("auth_time", 0))
    except Exception:
        raise HTTPException(401, "Invalid authentication.") from None
    if not math.isfinite(age) or not -30 <= age <= 300:
        raise HTTPException(403, "Sign in again before deleting your account.")
    return {"status": request_deletion(uid)}
