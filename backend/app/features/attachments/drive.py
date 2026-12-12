"""Private Drive library. The browser receives neither OAuth tokens nor client secrets."""

import base64
import hashlib
import io
import json
import os
import secrets
from urllib.parse import urlencode, urlsplit
from uuid import UUID, uuid4
from typing import Literal

import requests
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse
from PIL import Image, ImageOps

from app.core.auth import get_current_user
from app.core.database import execute, fetch_all, fetch_one, get_connection

router = APIRouter(prefix="/drive", tags=["media"])
SCOPE = "https://www.googleapis.com/auth/drive.file"
DRIVE = "https://www.googleapis.com/drive/v3"
LIMIT = 25 * 1024 * 1024
Kind = Literal["task", "note"]


_ENV_KEYS = ("CLIENT_ID", "CLIENT_SECRET", "REDIRECT_URI", "ENCRYPTION_KEY")
_NOT_CONFIGURED = "Google Drive connection is not configured on this deployment."


def _configuration():
    values = tuple(os.getenv("DAYLOOP_DRIVE_" + name, "").strip() for name in _ENV_KEYS)
    issues = [
        ("DAYLOOP_DRIVE_" + name, "missing")
        for name, value in zip(_ENV_KEYS, values, strict=True) if not value
    ]
    _, _, redirect, key = values
    if redirect:
        try:
            url = urlsplit(redirect)
            port = url.port
            development = os.getenv("DAYLOOP_ENV", "development").strip().lower() == "development"
            local_http = development and url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1", "::1"}
            if (
                (url.scheme != "https" and not local_http)
                or not url.hostname or url.username is not None or url.password is not None
                or url.query or url.fragment or url.path != "/api/v1/drive/callback"
                or any(char.isspace() for char in redirect) or port == 0
            ):
                raise ValueError
        except ValueError:
            issues.append(("DAYLOOP_DRIVE_REDIRECT_URI", "invalid callback URL"))
    if key:
        try:
            Fernet(key)
        except (TypeError, ValueError):
            issues.append(("DAYLOOP_DRIVE_ENCRYPTION_KEY", "invalid Fernet key"))
    return values, issues


def configuration_issues() -> list[tuple[str, str]]:
    """Server-operator diagnostics: safe variable names and statuses, never values."""
    return _configuration()[1]


def configuration_status() -> dict:
    """Describe validation results, without returning the underlying settings."""
    problems = dict(configuration_issues())
    checks = []
    for suffix in _ENV_KEYS:
        name = "DAYLOOP_DRIVE_" + suffix
        issue = problems.get(name)
        status = "missing" if issue == "missing" else "invalid" if issue else "configured"
        checks.append({"name": name, "status": status})
    return {"status": "setup_required" if problems else "ready_for_consent", "checks": checks}


def config():
    values, issues = _configuration()
    if issues:
        raise HTTPException(503, _NOT_CONFIGURED)
    return values


def decrypt_refresh_token(key, encrypted):
    try:
        return Fernet(key).decrypt(encrypted).decode("utf-8")
    except (InvalidToken, UnicodeError) as error:
        raise HTTPException(409, "Reconnect Google Drive to restore access to your originals.") from error


def google(method, url, **kwargs):
    try:
        response = requests.request(method, url, timeout=(5, 45), allow_redirects=False, **kwargs)
    except requests.RequestException:
        raise HTTPException(502, "Google Drive could not be reached.") from None
    if not 200 <= response.status_code < 300:
        raise HTTPException(
            409 if response.status_code in (400, 401, 403) else 502,
            "Google Drive declined the request. Check your connection and consent.",
        )
    return response.json()


def token(**fields):
    client, secret, _, _ = config()
    return google(
        "POST",
        "https://oauth2.googleapis.com/token",
        data={"client_id": client, "client_secret": secret, **fields},
    )


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


@router.post("/consent")
def consent(user: dict = Depends(get_current_user)):
    client, _, redirect, _ = config()
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    )
    execute("DELETE FROM drive_consent WHERE expires_at<=now()")
    execute(
        "INSERT INTO drive_consent(user_id,state,verifier,expires_at) VALUES (%s,%s,%s,now()+interval '10 minutes') "
        "ON CONFLICT(user_id) DO UPDATE SET state=EXCLUDED.state,verifier=EXCLUDED.verifier,"
        "expires_at=EXCLUDED.expires_at,confirmation=NULL,refresh_token=NULL,drive_owner=NULL",
        (user["id"], digest(state), verifier),
    )
    return {
        "url": "https://accounts.google.com/o/oauth2/v2/auth?"
        + urlencode(
            {
                "client_id": client,
                "redirect_uri": redirect,
                "response_type": "code",
                "access_type": "offline",
                "scope": SCOPE,
                "prompt": "select_account consent",
                "state": state,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
            }
        )
    }


@router.get("/callback", response_class=PlainTextResponse)
def callback(code: str, state: str):
    _, _, redirect, key = config()
    row = fetch_one(
        "SELECT verifier FROM drive_consent WHERE state=%s AND expires_at>now() AND confirmation IS NULL",
        (digest(state),),
    )
    if not row:
        raise HTTPException(400, "Consent expired. Start again in DayLoop.")
    grant = token(
        code=code,
        redirect_uri=redirect,
        code_verifier=row["verifier"],
        grant_type="authorization_code",
    )
    if SCOPE not in grant.get("scope", "").split() or not grant.get("refresh_token"):
        raise HTTPException(400, "Drive consent was incomplete. Start again in DayLoop.")
    account = google(
        "GET",
        DRIVE + "/about",
        params={"fields": "user(permissionId)"},
        headers={"Authorization": "Bearer " + grant["access_token"]},
    )["user"]["permissionId"]
    confirmation = secrets.token_urlsafe(12)
    updated = fetch_one(
        "UPDATE drive_consent SET confirmation=%s,refresh_token=%s,drive_owner=%s "
        "WHERE state=%s AND confirmation IS NULL AND expires_at>now() RETURNING user_id",
        (
            digest(confirmation),
            Fernet(key).encrypt(grant["refresh_token"].encode()).decode(),
            account,
            digest(state),
        ),
    )
    if not updated:
        raise HTTPException(400, "Consent expired.")
    return "Return to your DayLoop app and enter this confirmation code:\n\n" + confirmation


@router.post("/connect")
def connect(payload: dict, user: dict = Depends(get_current_user)):
    config()
    with get_connection() as db:
        row = db.execute(
            "DELETE FROM drive_consent WHERE user_id=%s AND confirmation=%s AND expires_at>now() RETURNING *",
            (user["id"], digest(str(payload.get("confirmation", "")).strip())),
        ).fetchone()
        if not row:
            raise HTTPException(400, "Confirmation code is invalid or expired.")
        db.execute(
            "INSERT INTO drive_connections VALUES (%s,%s,%s) ON CONFLICT(user_id) DO UPDATE SET "
            "drive_owner=EXCLUDED.drive_owner,refresh_token=EXCLUDED.refresh_token",
            (user["id"], row["drive_owner"], row["refresh_token"]),
        )
    return {"connected": True}


@router.delete("/connect")
def disconnect(user: dict = Depends(get_current_user)):
    with get_connection() as db:
        db.execute("DELETE FROM drive_consent WHERE user_id=%s", (user["id"],))
        db.execute("DELETE FROM drive_connections WHERE user_id=%s", (user["id"],))
    return {"connected": False}


def require_target(owner, kind, target):
    table = {"task": "tasks", "note": "note_pages"}[kind]
    if not fetch_one(
        f"SELECT id FROM {table} WHERE user_id=%s AND id=%s AND deleted_at IS NULL", (owner, target)
    ):
        raise HTTPException(404, "Attachment target unavailable.")


@router.get("/library")
def library(
    kind: Kind | None = None, target: UUID | None = None, user: dict = Depends(get_current_user)
):
    owner = user["id"]
    if (kind is None) != (target is None):
        raise HTTPException(422, "Specify both target and kind.")
    try:
        config()
    except HTTPException as error:
        if error.status_code != 503:
            raise
        return {"configured": False, "connected": False, "items": []}
    if kind:
        require_target(owner, kind, target)
    connection = fetch_one("SELECT drive_owner FROM drive_connections WHERE user_id=%s", (owner,))
    if not connection:
        return {"configured": True, "connected": False, "items": []}
    rows = fetch_all(
        "SELECT m.id,m.name,m.file_id,m.preview,m.image_type,EXISTS(SELECT 1 FROM drive_links l WHERE l.media_id=m.id "
        "AND l.kind=%s AND l.target=%s) AS attached FROM drive_media m WHERE user_id=%s AND drive_owner=%s AND ready "
        "ORDER BY created_at DESC",
        (kind, target, owner, connection["drive_owner"]),
    )
    return {"configured": True, "connected": True, "items": rows}


def image_type(content):
    try:
        with Image.open(io.BytesIO(content), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height <= 16_000_000:
                return Image.MIME.get(image.format)
    except (OSError, ValueError, Image.DecompressionBombError):
        pass
    return None


@router.get("/original/{media_id}")
def original_image(media_id: UUID, user: dict = Depends(get_current_user)):
    row = fetch_one(
        "SELECT m.file_id,c.refresh_token FROM drive_media m JOIN drive_connections c USING(user_id,drive_owner) "
        "WHERE m.id=%s AND m.user_id=%s AND m.ready AND m.image_type IS NOT NULL",
        (media_id, user["id"]),
    )
    if not row:
        raise HTTPException(404, "Image unavailable.")
    _, _, _, key = config()
    access = token(
        grant_type="refresh_token", refresh_token=decrypt_refresh_token(key, row["refresh_token"])
    )
    try:
        with requests.get(
            DRIVE + "/files/" + row["file_id"],
            params={"alt": "media"},
            headers={"Authorization": "Bearer " + access["access_token"]},
            stream=True,
            timeout=(5, 45),
            allow_redirects=False,
        ) as response:
            if response.status_code != 200:
                raise HTTPException(409, "Open the original in Drive to check its availability.")
            data = bytearray()
            for chunk in response.iter_content(65536):
                data.extend(chunk)
                if len(data) > LIMIT:
                    raise HTTPException(413, "Open this larger original in Drive.")
    except requests.RequestException:
        raise HTTPException(502, "Google Drive could not be reached.") from None
    mime = image_type(data)
    if not mime:
        raise HTTPException(415, "Open the current version of this file in Drive.")
    return {"mime": mime, "data": base64.b64encode(data).decode()}


def thumbnail(content):
    try:
        with Image.open(io.BytesIO(content), formats=["JPEG", "PNG", "WEBP"]) as image:
            if image.width * image.height > 16_000_000:
                return None
            image.thumbnail((480, 480))
            output = io.BytesIO()
            ImageOps.exif_transpose(image).convert("RGB").save(output, "JPEG", quality=72)
            data = output.getvalue()
            if len(data) < len(content) * 0.8:
                return base64.b64encode(data).decode()
    except (OSError, ValueError, Image.DecompressionBombError):
        pass
    return None


@router.post("/library", status_code=201)
def upload(
    operation: UUID = Form(...),
    file: UploadFile = File(...),
    user: dict = Depends(get_current_user),
):
    _, _, _, key = config()
    row = fetch_one(
        "SELECT drive_owner,refresh_token FROM drive_connections WHERE user_id=%s", (user["id"],)
    )
    if not row:
        raise HTTPException(409, "Connect your Drive first.")
    data = file.file.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise HTTPException(413, "Maximum file size is 25 MiB.")
    access = token(
        grant_type="refresh_token", refresh_token=decrypt_refresh_token(key, row["refresh_token"])
    )
    name = (file.filename or "Untitled")[:255]
    headers = {"Authorization": "Bearer " + access["access_token"]}
    checksum = hashlib.sha256(data).hexdigest()
    identity = (user["id"], row["drive_owner"], operation)
    saved = fetch_one(
        "SELECT id,file_id,checksum,ready FROM drive_media WHERE user_id=%s AND drive_owner=%s AND operation=%s",
        identity,
    )
    if not saved:
        new_id = google("GET", DRIVE + "/files/generateIds", params={"count": 1}, headers=headers)[
            "ids"
        ][0]
        saved = fetch_one(
            "INSERT INTO drive_media(user_id,drive_owner,operation,file_id,name,checksum,preview,image_type) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(user_id,drive_owner,operation) "
            "DO UPDATE SET operation=EXCLUDED.operation RETURNING id,file_id,checksum,ready",
            (*identity, new_id, name, checksum, thumbnail(data), image_type(data)),
        )
    if saved["checksum"] != checksum:
        raise HTTPException(409, "Upload content changed. Select the file again.")
    if saved["ready"]:
        return {"item": {"id": saved["id"]}}
    boundary = uuid4().hex
    mime = file.content_type or "application/octet-stream"
    if mime.startswith("application/vnd.google-apps."):
        mime = "application/octet-stream"
    # Encode original bytes as a separate multipart/related media part.
    header = (
        "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"
    ).encode()
    body = (
        header
        + json.dumps({"id": saved["file_id"], "name": name, "mimeType": mime}).encode()
        + ("\r\n--" + boundary + "\r\nContent-Type: application/octet-stream\r\n\r\n").encode()
        + data
        + ("\r\n--" + boundary + "--\r\n").encode()
    )
    try:
        google(
            "POST",
            "https://www.googleapis.com/upload/drive/v3/files",
            params={"uploadType": "multipart", "fields": "id"},
            data=body,
            headers={**headers, "Content-Type": "multipart/related; boundary=" + boundary},
        )
    except HTTPException as upload_error:
        # A timed-out or concurrent create may already have committed at Google.
        try:
            existing = google(
                "GET",
                DRIVE + "/files/" + saved["file_id"],
                params={"fields": "sha256Checksum,trashed"},
                headers=headers,
            )
        except HTTPException:
            raise upload_error
        if existing.get("trashed") or existing.get("sha256Checksum") != checksum:
            raise upload_error
    execute(
        "UPDATE drive_media SET ready=true WHERE id=%s AND user_id=%s", (saved["id"], user["id"])
    )
    return {"item": {"id": saved["id"]}}


@router.put("/links/{kind}/{target}/{media_id}")
def set_link(
    kind: Kind, target: UUID, media_id: UUID, attached: bool, user: dict = Depends(get_current_user)
):
    require_target(user["id"], kind, target)
    if not fetch_one(
        "SELECT m.id FROM drive_media m JOIN drive_connections c USING(user_id,drive_owner) "
        "WHERE m.user_id=%s AND m.id=%s AND m.ready",
        (user["id"], media_id),
    ):
        raise HTTPException(404, "Library file unavailable.")
    values = (user["id"], media_id, kind, target)
    if attached:
        execute("INSERT INTO drive_links VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING", values)
    else:
        execute(
            "DELETE FROM drive_links WHERE user_id=%s AND media_id=%s AND kind=%s AND target=%s",
            values,
        )
    return {"attached": attached}
