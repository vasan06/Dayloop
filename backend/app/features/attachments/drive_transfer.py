"""Optional owner-directed transfers. OAuth credentials and upload URLs remain server-side."""

import base64
import hashlib
import json
import os
import re
import secrets
from urllib.parse import parse_qs, urlencode, urlsplit

import requests
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import PlainTextResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool

from app.core.auth import get_current_user
from app.core.database import execute, fetch_one, get_connection

router = APIRouter(prefix="/drive", tags=["media"])
SCOPE = "https://www.googleapis.com/auth/drive.file"
DRIVE = "https://www.googleapis.com/drive/v3"
CHUNK = 1024 * 1024
MAX_SIZE = 5 * 1024**4
COPY_TAG = "dayloop-local-copy-v1"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"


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
def consent(response: Response, user: dict = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    client, _, redirect, _ = config()
    state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    )
    execute("DELETE FROM drive_transfer_consent WHERE expires_at<=now()")
    execute(
        "INSERT INTO drive_transfer_consent(user_id,state,verifier,expires_at) VALUES (%s,%s,%s,now()+interval '10 minutes') "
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


@router.get("/callback", response_class=PlainTextResponse, responses={200: {"description": "One-time confirmation code"}})
def callback(code: str, state: str, response: Response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    _, _, redirect, key = config()
    row = fetch_one(
        "SELECT verifier FROM drive_transfer_consent WHERE state=%s AND expires_at>now() AND confirmation IS NULL",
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
        "UPDATE drive_transfer_consent SET confirmation=%s,refresh_token=%s,drive_owner=%s "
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
            "DELETE FROM drive_transfer_consent WHERE user_id=%s AND confirmation=%s AND expires_at>now() RETURNING *",
            (user["id"], digest(str(payload.get("confirmation", "")).strip())),
        ).fetchone()
        if not row:
            raise HTTPException(400, "Confirmation code is invalid or expired.")
        db.execute(
            "INSERT INTO drive_transfer_connections VALUES (%s,%s,%s) ON CONFLICT(user_id) DO UPDATE SET "
            "drive_owner=EXCLUDED.drive_owner,refresh_token=EXCLUDED.refresh_token",
            (user["id"], row["drive_owner"], row["refresh_token"]),
        )
    return {"connected": True}


@router.delete("/connect")
def disconnect(user: dict = Depends(get_current_user)):
    with get_connection() as db:
        db.execute("DELETE FROM drive_transfer_consent WHERE user_id=%s", (user["id"],))
        db.execute("DELETE FROM drive_transfer_connections WHERE user_id=%s", (user["id"],))
    return {"connected": False}


def connection(owner):
    return fetch_one(
        "SELECT drive_owner,refresh_token FROM drive_transfer_connections WHERE user_id=%s",
        (owner,),
    )


def require_connection(owner):
    record = connection(owner)
    if not record:
        raise HTTPException(409, "Connect your Google Drive first.")
    return record


def drive_headers(record):
    _, _, _, key = config()
    grant = token(refresh_token=decrypt_refresh_token(key, record["refresh_token"]), grant_type="refresh_token")
    return {"Authorization": "Bearer " + grant["access_token"]}


@router.get("/status")
def status(response: Response, user: dict = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    configured = not _configuration()[1]
    return {"available": configured, "connected": configured and bool(connection(user["id"]))}


def workspace_tag(owner):
    return digest(COPY_TAG + ":" + str(owner))


def upload_url(value):
    try:
        url = urlsplit(value)
        if (
            url.scheme == "https" and url.netloc == "www.googleapis.com"
            and url.path == "/upload/drive/v3/files" and not url.fragment
            and parse_qs(url.query).get("upload_id")
        ):
            return value
    except (TypeError, ValueError, AttributeError):
        pass
    raise HTTPException(502, "Google Drive did not return a valid upload session.")


def upload_range(offset, length, size):
    if size == 0 and offset == 0 and length == 0:
        return "bytes */0"
    if not 0 <= offset < size or length != min(CHUNK, size - offset):
        raise HTTPException(400, "Invalid Drive transfer offset or chunk size.")
    return f"bytes {offset}-{offset+length-1}/{size}"


def resume_offset(value, size):
    if value is None:
        return 0
    match = re.fullmatch(r"bytes=0-([0-9]{1,16})", value)
    if not match or int(match[1]) >= size:
        raise HTTPException(502, "Google Drive could not verify the transfer offset.")
    return int(match[1]) + 1


def seal_session(owner, account, location, size):
    _, _, _, key = config()
    data = {"owner": str(owner), "account": account, "url": upload_url(location), "size": size}
    return Fernet(key).encrypt(json.dumps(data).encode()).decode()


def open_session(value, owner, account):
    _, _, _, key = config()
    try:
        data = json.loads(Fernet(key).decrypt(value.encode(), ttl=6 * 60 * 60))
        if data["owner"] == str(owner) and data["account"] == account:
            return data
    except (InvalidToken, ValueError, KeyError, TypeError, UnicodeError):
        pass
    raise HTTPException(404, "This transfer is no longer available. Start a new copy.")


def transfer_request(method, url, **kwargs):
    try:
        return requests.request(method, url, timeout=(5, 30), allow_redirects=False, **kwargs)
    except requests.RequestException:
        raise HTTPException(502, "Google Drive could not be reached.") from None


def new_session(payload, owner, record):
    name = payload.get("name")
    size = payload.get("size")
    mime = payload.get("mime")
    if (
        not isinstance(name, str) or not name.strip() or len(name) > 255
        or any(ord(ch) < 32 or ch in "/\\" for ch in name)
        or type(size) is not int or not 0 < size <= MAX_SIZE
    ):
        raise HTTPException(400, "File name or size is invalid for Drive.")
    if not isinstance(mime, str) or not re.fullmatch(r"[A-Za-z0-9!#$&^_.+-]+/[A-Za-z0-9!#$&^_.+-]+", mime):
        mime = "application/octet-stream"
    headers = drive_headers(record) | {"X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(size)}
    with transfer_request(
        "POST", UPLOAD, params={"uploadType": "resumable", "fields": "id,size"}, headers=headers,
        json={"name": name, "mimeType": mime, "appProperties": {"dayloopTransfer": workspace_tag(owner)}},
    ) as upload:
        if upload.status_code not in (200, 201):
            raise HTTPException(409, "Drive could not start the copy. Check consent and available space.")
        return seal_session(owner, record["drive_owner"], upload.headers.get("Location"), size)


@router.post("/copy")
def start_copy(payload: dict, response: Response, user: dict = Depends(get_current_user)):
    response.headers["Cache-Control"] = "no-store"
    owner = user["id"]
    return {"session": new_session(payload, owner, require_connection(owner))}


def push_chunk(data, offset, body, probe=False):
    size = data["size"]
    headers = {
        "Content-Range": f"bytes */{size}" if probe else upload_range(offset, len(body), size),
        "Content-Type": "application/octet-stream",
    }
    with transfer_request("PUT", upload_url(data["url"]), headers=headers, data=body) as upload:
        if upload.status_code in (200, 201):
            return {"complete": True, "offset": size}
        if upload.status_code == 308:
            return {"complete": False, "offset": resume_offset(upload.headers.get("Range"), size)}
        if upload.status_code in (404, 410):
            raise HTTPException(409, "The Drive transfer expired. Start a new copy.")
        if upload.status_code == 429 or upload.status_code >= 500:
            raise HTTPException(502, "Drive could not finish this chunk.")
        raise HTTPException(409, "Drive could not save the copy. Check available space and consent.")


@router.put("/copy/chunk")
async def copy_chunk(
    request: Request, response: Response, offset: int = 0, probe: bool = False,
    user: dict = Depends(get_current_user),
):
    response.headers["Cache-Control"] = "no-store"
    session = request.headers.get("X-DayLoop-Drive-Transfer", "")
    if not session or len(session) > 8192:
        raise HTTPException(400, "Missing or invalid Drive transfer.")
    owner = user["id"]
    record = await run_in_threadpool(require_connection, owner)
    data = open_session(session, owner, record["drive_owner"])
    body = bytearray()
    if not probe:
        async for piece in request.stream():
            if len(body) + len(piece) > CHUNK:
                raise HTTPException(413, "Drive transfer chunks must be no larger than 1 MiB.")
            body.extend(piece)
    return await run_in_threadpool(push_chunk, data, offset, bytes(body), probe)


@router.get("/copies")
def list_copies(response: Response, cursor: str = "", user: dict = Depends(get_current_user)):
    owner = user["id"]
    response.headers["Cache-Control"] = "no-store"
    if len(cursor) > 2048:
        raise HTTPException(400, "Invalid page cursor.")
    params = {"q": f"trashed = false and appProperties has {{ key='dayloopTransfer' and value='{workspace_tag(owner)}' }}",
              "fields": "nextPageToken,files(id,name,mimeType,size,md5Checksum)", "pageSize": "40", "orderBy": "modifiedTime desc"}
    if cursor:
        params["pageToken"] = cursor
    result = google("GET", DRIVE + "/files",
                    params=params, headers=drive_headers(require_connection(owner)))
    return {"items": result.get("files", []), "cursor": result.get("nextPageToken")}


def verified_original(remote, size, checksum):
    sent = 0
    tail = b""
    fingerprint = hashlib.md5(usedforsecurity=False)
    try:
        for chunk in remote.iter_content(chunk_size=256 * 1024):
            sent += len(chunk)
            if sent > size:
                raise OSError("Drive original changed during download.")
            fingerprint.update(chunk)
            if tail:
                yield tail
            tail = chunk
        if sent != size or fingerprint.hexdigest() != checksum:
            raise OSError("Drive original did not match the requested copy.")
        if tail:
            yield tail
    finally:
        remote.close()


@router.get("/copies/{file_id}/original")
def get_copy_original(file_id: str, checksum: str, user: dict = Depends(get_current_user)):
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,180}", file_id) or not re.fullmatch(r"[a-f0-9]{32}", checksum):
        raise HTTPException(400, "Invalid Drive copy selection.")
    head = drive_headers(require_connection(user["id"]))
    file_url = DRIVE + "/files/" + file_id
    metadata = google("GET", file_url, params={"fields": "appProperties,size,md5Checksum"}, headers=head)
    size = int(metadata.get("size", -1))
    if metadata.get("appProperties", {}).get("dayloopTransfer") != workspace_tag(user["id"]) or not 0 <= size <= MAX_SIZE:
        raise HTTPException(404, "This DayLoop Drive copy is not available.")
    if metadata.get("md5Checksum") != checksum:
        raise HTTPException(409, "This copy changed in Drive. Refresh the list and import it again.")
    remote = transfer_request("GET", file_url, params={"alt": "media"},
                              headers=head | {"Accept-Encoding": "identity"}, stream=True)
    if remote.status_code != 200:
        remote.close()
        raise HTTPException(409, "Drive could not open this original.")

    # Hold back the final bytes until the original matches the selected Drive copy.
    # A mismatch ends the HTTP body early, so local storage aborts the import.
    return StreamingResponse(verified_original(remote, size, checksum), media_type="application/octet-stream",
                             headers={"Cache-Control": "no-store", "Content-Length": str(size)})
