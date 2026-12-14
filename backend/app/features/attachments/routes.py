import os
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, Response

from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import fetch_all, fetch_one

router = APIRouter(prefix="/attachments", tags=["attachments"])

def get_storage_root() -> Path:
    configured = Path(get_settings()["attachment_root"])
    root = configured if configured.is_absolute() else Path(__file__).resolve().parents[3] / configured
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def resolve_storage_path(relative_path: str) -> Path:
    root = get_storage_root()
    target = (root / relative_path).resolve()
    try:
        target.relative_to(root)
    except ValueError as error:
        raise HTTPException(status_code=404, detail="Attachment not found.") from error
    return target


@router.get("")
def list_attachments(user: dict = Depends(get_current_user)) -> dict:
    return {
        "items": fetch_all(
            "SELECT id,original_name,mime_type,size_bytes,source_type,source_id,created_at "
            "FROM attachments WHERE user_id=%s AND deleted_at IS NULL ORDER BY created_at DESC",
            (user["id"],),
        )
    }


@router.post("", deprecated=True)
def upload_attachment(user: dict = Depends(get_current_user)) -> dict:
    # Legacy files remain readable and removable. New uploads never fall back to server disk.
    raise HTTPException(status_code=410, detail="New attachments are device-local. Open Notes → Media library.")


@router.get("/legacy-drive", deprecated=True)
def legacy_drive_export(response: Response, user: dict = Depends(get_current_user)) -> dict:
    # Owner-only migration links. Do not fetch Drive, decrypt tokens or reveal previews.
    response.headers["Cache-Control"] = "no-store"
    return {"items": fetch_all(
        "SELECT id,name,file_id FROM drive_media WHERE user_id=%s AND ready "
        "ORDER BY created_at DESC,id",
        (user["id"],),
    )}


@router.get("/{attachment_id}")
def download_attachment(attachment_id: UUID, user: dict = Depends(get_current_user)) -> FileResponse:
    item = fetch_one(
        "SELECT original_name,storage_path,mime_type FROM attachments "
        "WHERE id=%s AND user_id=%s AND deleted_at IS NULL",
        (attachment_id, user["id"]),
    )
    if not item:
        raise HTTPException(status_code=404, detail="Attachment not found.")
    target = resolve_storage_path(item["storage_path"])
    if not target.is_file():
        raise HTTPException(
            status_code=404, detail="Attachment file is missing from local storage."
        )
    return FileResponse(target, media_type=item["mime_type"], filename=item["original_name"])


@router.delete("/{attachment_id}", status_code=204)
def delete_attachment(attachment_id: UUID, user: dict = Depends(get_current_user)) -> Response:
    item = fetch_one(
        "UPDATE attachments SET deleted_at=now() WHERE id=%s AND user_id=%s "
        "AND deleted_at IS NULL RETURNING storage_path",
        (attachment_id, user["id"]),
    )
    if not item:
        raise HTTPException(status_code=404, detail="Attachment not found.")
    target = resolve_storage_path(item["storage_path"])
    if target.is_file():
        os.remove(target)
    return Response(status_code=204)
