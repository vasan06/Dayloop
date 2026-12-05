from fastapi import APIRouter, Depends, Header, HTTPException, Query
from uuid import UUID
import json
import secrets
import re
import time
from firebase_admin import auth
from app.features.profile.deletion import admin_app, request_deletion, verify_deletion_ready

from app.core.config import get_settings
from app.core.database import fetch_all, fetch_one, get_connection
from app.features.admin.owner import require_owner

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_owner)])


def require_admin(x_dayloop_admin_key: str | None = Header(default=None)) -> None:
    expected = get_settings().get("admin_key", "")
    if not expected:
        raise HTTPException(status_code=503, detail="Admin access is not configured.")
    if not x_dayloop_admin_key or not secrets.compare_digest(x_dayloop_admin_key, expected):
        raise HTTPException(status_code=401, detail="Invalid admin key.")


@router.get("/overview")
def overview(_: None = Header(default=None, alias="X-Ignored"), x_dayloop_admin_key: str | None = Header(default=None)) -> dict:
    require_admin(x_dayloop_admin_key)
    counts = fetch_one(
        "SELECT "
        "(SELECT COUNT(*) FROM users) AS users,"
        "(SELECT COUNT(*) FROM users WHERE last_seen_at > now()-interval '15 minutes') AS active_sessions,"
        "(SELECT COUNT(*) FROM tasks WHERE deleted_at IS NULL) AS tasks,"
        "(SELECT COUNT(*) FROM habits WHERE archived_at IS NULL) AS habits,"
        "(SELECT COUNT(*) FROM projects WHERE archived_at IS NULL) AS projects,"
        "(SELECT COUNT(*) FROM note_pages WHERE deleted_at IS NULL) AS notes,"
        "(SELECT COUNT(*) FROM user_feedback) AS feedback"
    )
    creations = fetch_all(
        "SELECT day::date, COALESCE(COUNT(u.id),0) AS users FROM generate_series(current_date-13,current_date,interval '1 day') day "
        "LEFT JOIN users u ON u.created_at::date=day::date GROUP BY day ORDER BY day"
    )
    activity = fetch_all(
        "SELECT day::date, COALESCE(COUNT(t.id),0) AS tasks FROM generate_series(current_date-13,current_date,interval '1 day') day "
        "LEFT JOIN tasks t ON t.created_at::date=day::date GROUP BY day ORDER BY day"
    )
    return {"counts": counts, "user_creations": creations, "task_creations": activity}


@router.get("/users")
def users(
    x_dayloop_admin_key: str | None = Header(default=None),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=100),
    search: str = Query("", max_length=200),
) -> dict:
    require_admin(x_dayloop_admin_key)
    term = "%" + search.strip() + "%"
    where = " WHERE (COALESCE(u.display_name,'') ILIKE %s OR COALESCE(u.username,'') ILIKE %s OR COALESCE(u.email,'') ILIKE %s)"
    params = (term, term, term)
    total = fetch_one("SELECT COUNT(*) AS total FROM users u" + where, params)["total"]
    items = fetch_all(
        "SELECT u.id,u.display_name,u.username,u.email,u.role,u.age,u.timezone,"
        "u.created_at,u.last_seen_at,u.admin_disabled,"
        "(lower(u.email)=%s) AS is_owner,"
        "(SELECT COUNT(*) FROM tasks t WHERE t.user_id=u.id) AS tasks_created,"
        "(SELECT COUNT(*) FROM tasks t WHERE t.user_id=u.id AND t.deleted_at IS NOT NULL) AS tasks_deleted,"
        "(SELECT COUNT(*) FROM tasks t WHERE t.user_id=u.id AND t.status='completed' AND t.deleted_at IS NULL) AS tasks_completed,"
        "(SELECT COUNT(*) FROM habits h WHERE h.user_id=u.id) AS habits_created,"
        "(SELECT COUNT(*) FROM habits h WHERE h.user_id=u.id AND h.archived_at IS NOT NULL) AS habits_archived,"
        "(SELECT COUNT(*) FROM projects p WHERE p.user_id=u.id) AS projects_created,"
        "(SELECT COUNT(*) FROM projects p WHERE p.user_id=u.id AND p.archived_at IS NOT NULL) AS projects_archived,"
        "(SELECT COUNT(*) FROM note_pages n WHERE n.user_id=u.id) AS notes_created,"
        "(SELECT COUNT(*) FROM note_pages n WHERE n.user_id=u.id AND n.deleted_at IS NOT NULL) AS notes_deleted,"
        "(SELECT COUNT(*) FROM calendar_events e WHERE e.user_id=u.id) AS events_created,"
        "(SELECT COUNT(*) FROM user_feedback f WHERE f.user_id=u.id) AS feedback_count "
        "FROM users u" + where + " ORDER BY u.created_at DESC,u.id DESC LIMIT %s OFFSET %s",
        (get_settings()["admin_owner_email"], *params, limit, (page-1)*limit),
    )
    return {"items": items, "total": total, "page": page, "limit": limit}


@router.patch("/users/{user_id}")
def update_user(user_id: UUID, payload: dict, x_dayloop_admin_key: str | None = Header(default=None)) -> dict:
    require_admin(x_dayloop_admin_key)
    allowed_roles = {"school_student","student","working","freelancer","entrepreneur","organization","educator","other"}
    updates = []
    params = []
    if "admin_disabled" in payload:
        if type(payload["admin_disabled"]) is not bool:
            raise HTTPException(422, "Invalid account status.")
        updates.append("admin_disabled=%s")
        params.append(payload["admin_disabled"])
    if "role" in payload:
        role = payload["role"]
        if not isinstance(role, str) or role not in allowed_roles:
            raise HTTPException(422, "Unsupported role.")
        updates.append("role=%s")
        params.append(role)
    if "display_name" in payload:
        name = payload["display_name"]
        if not isinstance(name,str) or not name.strip() or len(name.strip())>80:
            raise HTTPException(422, "Name must contain 1 to 80 characters.")
        updates.append("display_name=%s")
        params.append(name.strip())
    if not updates:
        raise HTTPException(422, "No supported user fields supplied.")
    with get_connection() as connection:
        current = connection.execute("SELECT id,email FROM users WHERE id=%s FOR UPDATE", (user_id,)).fetchone()
        if not current:
            raise HTTPException(404, "User not found.")
        if str(current.get("email") or "").casefold() == get_settings()["admin_owner_email"]:
            raise HTTPException(403, "The administrator account is protected.")
        item = connection.execute(
            f"UPDATE users SET {','.join(updates)},updated_at=now() WHERE id=%s RETURNING id,display_name,role,admin_disabled,last_seen_at",
            (*params, user_id),
        ).fetchone()
        connection.execute(
            "INSERT INTO admin_audit_log(action,target_type,target_id,detail) VALUES ('update','user',%s,%s::jsonb)",
            (str(user_id), json.dumps({key:payload[key] for key in ("display_name","role","admin_disabled") if key in payload})),
        )
    return {"item": item}


@router.post("/users", status_code=201)
def create_user(payload: dict, x_dayloop_admin_key: str | None = Header(default=None)) -> dict:
    require_admin(x_dayloop_admin_key)
    email = payload.get("email")
    name = payload.get("display_name")
    role = payload.get("role", "other")
    if not isinstance(email,str) or len(email)>254 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email.strip()):
        raise HTTPException(422, "Enter a valid email address.")
    if not isinstance(name,str) or not name.strip() or len(name.strip())>80:
        raise HTTPException(422, "Enter a name of 1 to 80 characters.")
    if not isinstance(role,str) or role not in {"school_student","student","working","freelancer","entrepreneur","organization","educator","other"}:
        raise HTTPException(422, "Choose a valid role.")
    email, name = email.strip().casefold(), name.strip()
    if email == get_settings()["admin_owner_email"]:
        raise HTTPException(409, "The administrator account already exists.")
    try:
        app = admin_app()
    except Exception as error:
        raise HTTPException(503, "Account provisioning is unavailable until Firebase Admin is configured.") from error
    try:
        identity = auth.create_user(email=email, display_name=name, app=app)
    except auth.EmailAlreadyExistsError as error:
        raise HTTPException(409, "This email already has a Firebase account. Existing accounts have not been changed.") from error
    except Exception as error:
        raise HTTPException(503, "Firebase could not create the account.") from error
    # The owner never receives or sets the user's password. The user can
    # establish their own password through the standard password reset flow.
    with get_connection() as connection:
        item = connection.execute(
            "INSERT INTO users(firebase_uid,email,display_name,role) VALUES (%s,%s,%s,%s) "
            "ON CONFLICT(firebase_uid) DO UPDATE SET role=COALESCE(users.role,EXCLUDED.role) "
            "RETURNING id,email,display_name,role",
            (identity.uid,email,name,role),
        ).fetchone()
        connection.execute(
            "INSERT INTO admin_audit_log(action,target_type,target_id) VALUES ('create','user',%s)",
            (str(item["id"]),),
        )
    return {"item":item}


@router.delete("/users/{user_id}", status_code=202)
def remove_user(
    user_id: UUID,
    payload: dict,
    owner: dict = Depends(require_owner),
    x_dayloop_admin_key: str | None = Header(default=None),
) -> dict:
    require_admin(x_dayloop_admin_key)
    if str(owner["id"]) == str(user_id):
        raise HTTPException(403, "The administrator account is protected.")
    if not 0 <= time.time()-float(owner.get("auth_time",0)) <= 300:
        raise HTTPException(403, "Sign in again before permanently deleting a user.")
    row = fetch_one("SELECT id,email,firebase_uid FROM users WHERE id=%s", (user_id,))
    if not row:
        raise HTTPException(404, "User not found.")
    if str(row.get("email") or "").casefold() == get_settings()["admin_owner_email"]:
        raise HTTPException(403, "The administrator account is protected.")
    if payload.get("confirmation") != "DELETE" or payload.get("email") != row.get("email"):
        raise HTTPException(422, "The confirmation must match the selected account.")
    verify_deletion_ready(row["firebase_uid"])
    status = request_deletion(row["firebase_uid"])
    fetch_one(
        "INSERT INTO admin_audit_log(action,target_type,target_id) VALUES ('delete','user',%s) RETURNING id",
        (str(user_id),),
    )
    return {"status":status}


@router.get("/feedback")
def feedback(x_dayloop_admin_key: str | None = Header(default=None)) -> dict:
    require_admin(x_dayloop_admin_key)
    return {"items": fetch_all(
        "SELECT f.id,f.message,f.page,f.created_at FROM user_feedback f "
        "ORDER BY f.created_at DESC LIMIT 250"
    )}


@router.delete("/feedback/{feedback_id}", status_code=204)
def delete_feedback(feedback_id: str, x_dayloop_admin_key: str | None = Header(default=None)):
    require_admin(x_dayloop_admin_key)
    fetch_one("DELETE FROM user_feedback WHERE id=%s RETURNING id", (feedback_id,))
    fetch_one(
        "INSERT INTO admin_audit_log(action,target_type,target_id) VALUES ('delete','feedback',%s) RETURNING id",
        (feedback_id,),
    )
    return None


@router.get("/audit")
def audit(x_dayloop_admin_key: str | None = Header(default=None)) -> dict:
    require_admin(x_dayloop_admin_key)
    return {"items": fetch_all("SELECT * FROM admin_audit_log ORDER BY created_at DESC LIMIT 250")}
