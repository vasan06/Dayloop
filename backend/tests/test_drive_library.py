import io
import os
from email.parser import BytesParser
from email.policy import default
from urllib.parse import parse_qs, urlparse
from uuid import uuid4

import pytest
from cryptography.fernet import Fernet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

from app.core.auth import get_current_user
from app.core.database import execute, fetch_one
from app.features.attachments import drive


def test_preview_is_smaller_and_never_executes_markup():
    original = io.BytesIO()
    Image.new("RGB", (800, 600)).save(original, "BMP")
    assert drive.thumbnail(original.getvalue()) is None
    assert drive.thumbnail(b"<svg><script>anything</script></svg>") is None
    original = io.BytesIO()
    Image.effect_noise((800, 600), 70).save(original, "PNG")
    assert 0 < len(drive.thumbnail(original.getvalue())) < len(original.getvalue())


def test_drive_consent_originals_and_owner_isolated_links(monkeypatch):
    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    from app.core.config import get_settings

    monkeypatch.setitem(get_settings(), "database_url", url)
    owner, other = uuid4(), uuid4()
    for uid in [owner, other]:
        execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (uid, str(uid)))
    users = {"id": owner}
    app = FastAPI()
    app.include_router(drive.router)
    app.dependency_overrides[get_current_user] = lambda: users.copy()
    client = TestClient(app)
    calls = []
    original = bytes(range(256)) + b"<html>sample</html>"

    def google(method, url, **kwargs):
        calls.append((method, url))
        if url.endswith("/token"):
            return {
                "scope": drive.SCOPE,
                "refresh_token": "private-test-refresh",
                "access_token": "test-access",
            }
        if url.endswith("/about"):
            return {"user": {"permissionId": "test-drive-owner"}}
        if url.endswith("/generateIds"):
            return {"ids": ["original-id"]}
        assert method == "POST" and url.endswith("/files")
        assert kwargs["headers"]["Authorization"] == "Bearer test-access"
        msg = BytesParser(policy=default).parsebytes(
            ("Content-Type: " + kwargs["headers"]["Content-Type"] + "\r\n\r\n").encode()
            + kwargs["data"]
        )
        assert msg.get_payload()[1].get_payload(decode=True) == original
        return {"id": "original-id"}

    monkeypatch.setattr(drive, "google", google)
    monkeypatch.setattr(drive, "config", lambda: config)
    config = [
        "client",
        "secret",
        "https://dayloop.invalid/api/v1/drive/callback",
        Fernet.generate_key(),
    ]
    try:
        consent = client.post("/drive/consent").json()["url"]
        query = parse_qs(urlparse(consent).query)
        assert query["scope"] == [drive.SCOPE] and query["code_challenge_method"] == ["S256"]
        assert (
            client.get("/drive/callback", params={"state": "wrong", "code": "code"}).status_code
            == 400
        )
        callback = client.get(
            "/drive/callback", params={"state": query["state"][0], "code": "code"}
        )
        confirmation = callback.text.split()[-1]
        users["id"] = other
        assert client.post("/drive/connect", json={"confirmation": confirmation}).status_code == 400
        users["id"] = owner
        assert client.post("/drive/connect", json={"confirmation": confirmation}).status_code == 200
        assert client.post("/drive/connect", json={"confirmation": confirmation}).status_code == 400
        assert (
            fetch_one("SELECT refresh_token FROM drive_connections WHERE user_id=%s", (owner,))[
                "refresh_token"
            ]
            != "private-test-refresh"
        )
        data = {"operation": str(uuid4())}

        def upload():
            return client.post(
                "/drive/library", data=data, files={"file": ("example.html", original, "text/html")}
            )

        media = upload().json()["item"]["id"]
        assert upload().json()["item"]["id"] == media
        assert len([u for m, u in calls if m == "POST" and u.endswith("/files")]) == 1
        for kind, table in [("task", "tasks"), ("note", "note_pages")]:
            target = fetch_one(
                f"INSERT INTO {table}(user_id,title) VALUES (%s,'Sample') RETURNING id", (owner,)
            )["id"]
            path = f"/drive/links/{kind}/{target}/{media}"
            assert client.put(path, params={"attached": "true"}).status_code == 200
            listing = client.get(
                "/drive/library", params={"kind": kind, "target": str(target)}
            ).json()
            assert listing["items"][0]["attached"] and not listing["items"][0]["preview"]
            users["id"] = other
            assert client.put(path, params={"attached": "false"}).status_code == 404
            assert client.get("/drive/library").json()["items"] == []
            users["id"] = owner
            assert client.put(path, params={"attached": "false"}).status_code == 200
        assert client.delete("/drive/connect").status_code == 200
        assert not client.get("/drive/library").json()["connected"]
        assert all(method != "DELETE" for method, _ in calls)
    finally:
        execute("DELETE FROM users WHERE id IN (%s,%s)", (owner, other))


def test_original_quality_returns_identical_image_and_rejects_changed_type(monkeypatch):
    from unittest.mock import MagicMock
    import base64
    from fastapi import HTTPException

    image = io.BytesIO()
    Image.new("RGB", (825, 610)).save(image, "PNG")
    original = image.getvalue()
    key = Fernet.generate_key()
    monkeypatch.setattr(drive, "config", lambda: ("client", "secret", "redirect", key))
    row = {
        "file_id": "original",
        "refresh_token": Fernet(key).encrypt(b"temporary-test-token").decode(),
    }
    monkeypatch.setattr(drive, "fetch_one", lambda query, args: row)
    monkeypatch.setattr(drive, "token", lambda **kwargs: {"access_token": "mock"})
    response = MagicMock()
    response.__enter__.return_value = response
    response.status_code = 200
    monkeypatch.setattr(drive.requests, "get", lambda *args, **kwargs: response)
    response.iter_content.return_value = [original]
    result = drive.original_image(uuid4(), {"id": uuid4()})
    assert result["mime"] == "image/png" and base64.b64decode(result["data"]) == original
    response.iter_content.return_value = [b"<html><script>sample</script></html>"]
    with pytest.raises(HTTPException) as error:
        drive.original_image(uuid4(), {"id": uuid4()})
    assert error.value.status_code == 415


def test_drive_readiness_is_checked_before_consent(monkeypatch):
    for suffix in ("CLIENT_ID", "CLIENT_SECRET", "REDIRECT_URI", "ENCRYPTION_KEY"):
        monkeypatch.delenv("DAYLOOP_DRIVE_" + suffix, raising=False)
    app = FastAPI()
    app.include_router(drive.router)
    app.dependency_overrides[get_current_user] = lambda: {"id": uuid4()}
    client = TestClient(app)

    assert client.get("/drive/library").json() == {"configured": False, "connected": False, "items": []}
    assert client.post("/drive/consent").status_code == 503
    assert len(drive.configuration_issues()) == 4

    monkeypatch.setenv("DAYLOOP_DRIVE_CLIENT_ID", "placeholder-client")
    monkeypatch.setenv("DAYLOOP_DRIVE_CLIENT_SECRET", "private-placeholder-secret")
    monkeypatch.setenv("DAYLOOP_DRIVE_REDIRECT_URI", "https://dayloop.example.test/wrong-path")
    monkeypatch.setenv("DAYLOOP_DRIVE_ENCRYPTION_KEY", "invalid-key")
    issues = drive.configuration_issues()
    assert {key for key, _ in issues} == {"DAYLOOP_DRIVE_REDIRECT_URI", "DAYLOOP_DRIVE_ENCRYPTION_KEY"}
    assert "private-placeholder-secret" not in str(issues)
    assert client.get("/drive/library").json()["configured"] is False

    monkeypatch.setenv("DAYLOOP_DRIVE_REDIRECT_URI", "https://dayloop.example.test/api/v1/drive/callback")
    monkeypatch.setenv("DAYLOOP_DRIVE_ENCRYPTION_KEY", Fernet.generate_key().decode())
    monkeypatch.setattr(drive, "fetch_one", lambda *_: None)
    assert drive.configuration_issues() == []
    assert client.get("/drive/library").json() == {"configured": True, "connected": False, "items": []}
