from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

from app.core.auth import get_current_user
from app.core.database import fetch_all, fetch_one, get_connection
from app.schemas.inputs import ProjectFields

router = APIRouter(prefix="/projects", tags=["projects"])

PROJECT_LIST_SQL = (
    "SELECT p.*, COUNT(t.id) FILTER (WHERE t.deleted_at IS NULL) AS task_count "
    "FROM projects p LEFT JOIN tasks t ON t.project_id=p.id "
    "WHERE p.user_id=%s AND p.archived_at IS NULL GROUP BY p.id "
    "ORDER BY p.sort_position ASC NULLS LAST, p.updated_at DESC, p.id"
)


class ProjectOrder(BaseModel):
    project_ids: list[UUID] = Field(max_length=10000)


@router.get("")
def get_projects(user: dict = Depends(get_current_user)) -> dict:
    return {"items": fetch_all(PROJECT_LIST_SQL, (user["id"],))}

@router.put("/order")
def reorder_projects(payload: ProjectOrder, user: dict = Depends(get_current_user)) -> dict:
    ids = payload.project_ids
    if len(ids) != len(set(ids)):
        raise HTTPException(status_code=422, detail="Project order contains duplicate entries.")
    owner = user["id"]
    with get_connection() as db:
        existing = db.execute(
            "SELECT id FROM projects WHERE user_id=%s AND archived_at IS NULL ORDER BY id FOR UPDATE",
            (owner,),
        ).fetchall()
        if set(ids) != {row["id"] for row in existing}:
            raise HTTPException(status_code=409, detail="Projects have changed. Refresh and reorder again.")
        if ids:
            db.execute(
                "UPDATE projects p SET sort_position=positions.ordinality-1, updated_at=now() "
                "FROM unnest(%s::uuid[]) WITH ORDINALITY AS positions(id, ordinality) "
                "WHERE p.id=positions.id AND p.user_id=%s AND p.archived_at IS NULL "
                "AND p.sort_position IS DISTINCT FROM positions.ordinality-1",
                (ids, owner),
            )
        return {"items": db.execute(PROJECT_LIST_SQL, (owner,)).fetchall()}


@router.post("", status_code=201)
def post_project(payload: ProjectFields, user: dict = Depends(get_current_user)) -> dict:
    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 120:
        raise HTTPException(
            status_code=422, detail="Project name is required (maximum 120 characters)."
        )
    if payload.get("status", "active") not in {"active", "on_hold", "completed"}:
        raise HTTPException(status_code=422, detail="Unsupported project status.")
    project = fetch_one(
        "INSERT INTO projects (user_id,name,description,color,banner_key,icon_key,status,start_date,due_date,is_favorite) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *",
        (
            user["id"],
            name,
            payload.get("description", ""),
            payload.get("color", "persimmon"),
            payload.get("banner_key", "aurora"),
            payload.get("icon_key", "briefcase"),
            payload.get("status", "active"),
            payload.get("start_date"),
            payload.get("due_date"),
            payload.get("is_favorite", False),
        ),
    )
    return {"item": project}

@router.patch("/{project_id}")
def patch_project(project_id: UUID, payload: ProjectFields, user: dict = Depends(get_current_user)) -> dict:
    allowed = {"name", "description", "color", "banner_key", "icon_key", "status", "start_date", "due_date", "is_favorite"}
    changes = {key: value for key, value in payload.items() if key in allowed}
    if not changes:
        raise HTTPException(status_code=422, detail="No supported project fields were supplied.")
    if "name" in changes and (not str(changes["name"]).strip() or len(str(changes["name"])) > 120):
        raise HTTPException(status_code=422, detail="Project name must contain 1–120 characters.")
    if "status" in changes and changes["status"] not in {"active", "on_hold", "completed"}:
        raise HTTPException(status_code=422, detail="Unsupported project status.")
    assignments = ", ".join(f"{key}=%s" for key in changes)
    project = fetch_one(
        f"UPDATE projects SET {assignments}, updated_at=now() WHERE id=%s AND user_id=%s "
        "AND archived_at IS NULL RETURNING *",
        tuple(changes.values()) + (project_id, user["id"]),
    )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    return {"item": project}

@router.delete("/{project_id}", status_code=204)
def archive_project(project_id: UUID, user: dict = Depends(get_current_user)) -> Response:
    project = fetch_one(
        "UPDATE projects SET archived_at=now(), updated_at=now() "
        "WHERE id=%s AND user_id=%s AND archived_at IS NULL RETURNING id",
        (project_id, user["id"]),
    )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found.")
    return Response(status_code=204)
