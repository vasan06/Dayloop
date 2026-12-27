"""Internal encrypted snapshot endpoint. Not part of browser/admin API."""
import logging
import os
from pathlib import Path
import tempfile
import threading
import time

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask

from app.core.config import get_settings
from app.core.database import get_connection
from .auth import verify_workflow_token
from .snapshot import BackupBusy, SnapshotFailure, build_snapshot, snapshot_stage

router = APIRouter()
log = logging.getLogger(__name__)
_guard = threading.Lock()
_used: dict[tuple[str, str], int] = {}
_export = threading.Lock()


@router.post("/internal/backups/snapshot", include_in_schema=False)
def export_snapshot(authorization: str | None = Header(default=None)):
    recipient = os.getenv("DAYLOOP_BACKUP_AGE_RECIPIENT", "").strip()
    if get_settings()["app_env"] != "production" or not recipient:
        raise HTTPException(404, "Backup endpoint disabled")
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(401, "Backup identity required")
    try:
        claims = verify_workflow_token(authorization[len("Bearer "):])
    except ValueError:
        raise HTTPException(401, "Backup identity rejected") from None
    run = (claims["run_id"], claims["run_attempt"])
    if not _export.acquire(blocking=False):
        raise HTTPException(409, "Backup already running")
    try:
        with _guard:
            now = time.time()
            for previous, expires in list(_used.items()):
                if expires < now:
                    del _used[previous]
            if run in _used or len(_used) >= 256:
                raise HTTPException(409, "Backup request already used")
            _used[run] = int(claims["exp"]) + 15
        temp = tempfile.TemporaryDirectory(prefix="dayloop-backup-")
        try:
            destination = Path(temp.name) / "DayLoop-snapshot.zip"
            with snapshot_stage("database_connection"):
                with get_connection() as connection:
                    build_snapshot(connection, destination, recipient)
            return FileResponse(destination, media_type="application/zip", filename=destination.name,
                                headers={"Cache-Control": "no-store", "Content-Encoding": "identity",
                                         "X-DayLoop-Backup-Format": "2"},
                                background=BackgroundTask(temp.cleanup))
        except BackupBusy:
            temp.cleanup()
            raise HTTPException(409, "Backup already running") from None
        except Exception as exc:
            temp.cleanup()
            # Only allowlisted stage/reason/table/SQLSTATE diagnostics. Never
            # log exception messages, SQL, tokens, records, keys or URLs.
            info = exc.diagnostics if isinstance(exc, SnapshotFailure) else SnapshotFailure(
                "database_connection", "internal_error"
            ).diagnostics
            log.warning("App backup export failed stage=%s reason=%s table=%s sqlstate=%s",
                        info["stage"], info["reason"], info.get("table", "-"), info.get("sqlstate", "-"))
            headers = {"X-DayLoop-Backup-" + name.title(): value for name, value in info.items()}
            raise HTTPException(503, "Encrypted snapshot unavailable", headers=headers) from None
    finally:
        _export.release()
