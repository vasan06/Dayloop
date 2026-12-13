"""Administrative support actions. Member scope is checked in every query."""
import json
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from app.core.database import get_connection
from app.features.admin.owner import require_owner

router = APIRouter(dependencies=[Depends(require_owner)])
Kind = Literal["tasks", "habits", "notes", "trackers"]

# SQL identifiers are constants, never caller input. Express the limited edit surface here.
RECORDS = {
    "tasks": ("tasks", "title", "deleted_at", 240, ("status", "priority")),
    "habits": ("habits", "name", "archived_at", 120, ("question",)),
    "notes": ("note_pages", "title", "deleted_at", 240, ()),
    "trackers": ("tracker_definitions", "name", "archived_at", 120, ("unit",)),
}
PARENTS = {"tasks": "parent_task_id", "notes": "parent_page_id"}


class Reason(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reason_code: Literal["member_request", "support_correction", "workspace_maintenance"]


class RecordChange(Reason):
    label: str = Field(min_length=1, max_length=240)
    status: Literal["inbox", "not_started", "in_progress", "waiting", "completed", "cancelled"] | None = None
    priority: Literal["low", "normal", "high", "urgent"] | None = None
    question: str | None = Field(default=None, max_length=240)
    unit: str | None = Field(default=None, max_length=32)


def required(cursor, message="Record not found for this member."):
    item = cursor.fetchone()
    if not item:
        raise HTTPException(404, message)
    return item


def audit(connection, owner, user_id, record_id, kind, action, reason):
    metadata = {"actor_id": str(owner["id"]), "member_id": str(user_id), "reason_code": reason}
    connection.execute(
        "INSERT INTO admin_audit_log(action,target_type,target_id,detail) VALUES (%s,%s,%s,%s::jsonb)",
        (action, kind, str(record_id), json.dumps(metadata)),
    )


@router.get("/users/{user_id}/records/{kind}")
def list_records(
    user_id: UUID, kind: Kind, response: Response, page: int = Query(1, ge=1, le=10000),
    limit: int = Query(20, ge=1, le=50), archived: bool = False,
):
    table, label, hidden, _, fields = RECORDS[kind]
    columns = ",".join([f"r.id,r.{label} AS label,r.created_at"] + [f"r.{field}" for field in fields])
    condition = f"r.user_id=%s AND r.{hidden} IS NULL"
    args = (user_id,)
    if archived:
        condition = (
            f"r.user_id=%s AND EXISTS (SELECT 1 FROM admin_workspace_archives a WHERE "
            f"a.user_id=r.user_id AND a.kind=%s AND a.record_id=r.id AND a.archived_at=r.{hidden})"
        )
        args = (user_id, kind)
    response.headers["Cache-Control"] = "no-store"
    with get_connection() as connection:
        required(connection.execute("SELECT id FROM users WHERE id=%s", (user_id,)), "Member not found.")
        total = connection.execute(f"SELECT count(*) AS total FROM {table} r WHERE {condition}", args).fetchone()["total"]
        items = connection.execute(
            f"SELECT {columns} FROM {table} r WHERE {condition} ORDER BY r.created_at DESC,r.id DESC LIMIT %s OFFSET %s",
            (*args, limit, (page-1)*limit),
        ).fetchall()
    return {"items": items, "total": total, "page": page, "limit": limit}


def ensure_unique_habit(connection, user_id, name, record_id):
    if connection.execute(
        "SELECT id FROM habits WHERE user_id=%s AND lower(name)=lower(%s) AND archived_at IS NULL "
        "AND (%s::uuid IS NULL OR id<>%s)", (user_id, name, record_id, record_id),
    ).fetchone():
        raise HTTPException(409, "This member already has an active habit with that name.")


def change_record(user_id, kind, payload, owner, record_id=None):
    table, label, hidden, max_length, extras = RECORDS[kind]
    value = payload.label.strip()
    fields = payload.model_dump(exclude_unset=True, exclude={"reason_code", "label"})
    if not value or len(value) > max_length or "\x00" in value or fields.keys() - set(extras):
        raise HTTPException(422, "Invalid fields for this record type.")
    if any(item is not None and "\x00" in item for item in fields.values()):
        raise HTTPException(422, "Record text contains an invalid character.")
    if any(fields.get(key) is None for key in fields if key in {"status", "priority"}):
        raise HTTPException(422, "Task status and priority cannot be empty.")
    if "question" in fields:
        fields["question"] = (fields["question"] or "").strip()
    if "unit" in fields:
        fields["unit"] = (fields["unit"] or "").strip() or None
    values = {label: value, **fields}
    columns = ",".join([f"id,{label} AS label,created_at", *extras])
    with get_connection() as connection:
        required(connection.execute("SELECT id FROM users WHERE id=%s FOR UPDATE", (user_id,)), "Member not found.")
        if kind == "habits":
            ensure_unique_habit(connection, user_id, value, record_id)
        if record_id is None:
            if kind == "trackers":
                values["metric_type"] = "number"
            value_args = ["%s"] * len(values)
            if kind == "tasks" and fields.get("status") == "completed":
                values["completed_at"] = None
                value_args.append("now()")
            item = required(connection.execute(
                f"INSERT INTO {table}(user_id,{','.join(values)}) VALUES (%s,{','.join(value_args)}) RETURNING {columns}",
                (user_id, *(v for k,v in values.items() if k != "completed_at")),
            ))
            if kind == "habits":
                connection.execute("INSERT INTO habit_schedules(habit_id,schedule_type) VALUES (%s,'daily')", (item["id"],))
        else:
            updates = [f"{key}=%s" for key in values]
            if kind != "trackers":
                updates.append("updated_at=now()")
            if kind == "tasks" and "status" in fields:
                updates.append("completed_at=COALESCE(completed_at,now())" if fields["status"] == "completed" else "completed_at=NULL")
            item = required(connection.execute(
                f"UPDATE {table} SET {','.join(updates)} WHERE id=%s AND user_id=%s AND {hidden} IS NULL RETURNING {columns}",
                (*values.values(), record_id, user_id),
            ))
        audit(connection, owner, user_id, item["id"], kind, "update" if record_id else "create", payload.reason_code)
    return {"item": item}


@router.post("/users/{user_id}/records/{kind}", status_code=201)
def create_record(user_id: UUID, kind: Kind, payload: RecordChange, owner: dict = Depends(require_owner)):
    return change_record(user_id, kind, payload, owner)


@router.patch("/users/{user_id}/records/{kind}/{record_id}")
def update_record(user_id: UUID, kind: Kind, record_id: UUID, payload: RecordChange, owner: dict = Depends(require_owner)):
    return change_record(user_id, kind, payload, owner, record_id)


@router.post("/users/{user_id}/records/{kind}/{record_id}/{action}")
def archive_or_restore(
    user_id: UUID, kind: Kind, record_id: UUID, action: Literal["archive", "restore"], payload: Reason,
    owner: dict = Depends(require_owner),
):
    table, label, hidden, _, _ = RECORDS[kind]
    parent = PARENTS.get(kind)
    touch = ",updated_at=now()" if kind != "trackers" else ""
    with get_connection() as connection:
        required(connection.execute("SELECT id FROM users WHERE id=%s FOR UPDATE", (user_id,)), "Member not found.")
        item = required(connection.execute(
            f"SELECT id,{label} AS label,{hidden} AS marker" + (f",{parent} AS parent" if parent else "") +
            f" FROM {table} WHERE id=%s AND user_id=%s FOR UPDATE", (record_id, user_id),
        ))
        if action == "archive":
            if item["marker"] is not None:
                raise HTTPException(409, "Record is already archived.")
            if parent and connection.execute(
                f"SELECT id FROM {table} WHERE {parent}=%s AND user_id=%s AND {hidden} IS NULL LIMIT 1", (record_id,user_id),
            ).fetchone():
                raise HTTPException(409, "Archive the active child records first.")
            marker = required(connection.execute(
                f"UPDATE {table} SET {hidden}=now(){touch} WHERE id=%s AND user_id=%s RETURNING {hidden} AS marker",
                (record_id,user_id),
            ))["marker"]
            connection.execute(
                "INSERT INTO admin_workspace_archives(user_id,kind,record_id,archived_at) VALUES (%s,%s,%s,%s) "
                "ON CONFLICT(user_id,kind,record_id) DO UPDATE SET archived_at=EXCLUDED.archived_at",
                (user_id,kind,record_id,marker),
            )
        else:
            required(connection.execute(
                "SELECT archived_at FROM admin_workspace_archives WHERE user_id=%s AND kind=%s AND record_id=%s AND archived_at=%s",
                (user_id,kind,record_id,item["marker"]),
            ), "This record was not archived from Admin.")
            if item.get("parent") and not connection.execute(
                f"SELECT id FROM {table} WHERE id=%s AND user_id=%s AND {hidden} IS NULL", (item["parent"],user_id),
            ).fetchone():
                raise HTTPException(409, "Restore the parent record first.")
            if kind == "habits":
                ensure_unique_habit(connection, user_id, item["label"], record_id)
            connection.execute(f"UPDATE {table} SET {hidden}=NULL{touch} WHERE id=%s AND user_id=%s", (record_id,user_id))
            connection.execute(
                "DELETE FROM admin_workspace_archives WHERE user_id=%s AND kind=%s AND record_id=%s", (user_id,kind,record_id),
            )
        audit(connection, owner, user_id, record_id, kind, action, payload.reason_code)
    return {"status": "archived" if action == "archive" else "restored"}
