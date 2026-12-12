from uuid import uuid4
import time

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from fastapi import FastAPI

from app.features.admin import owner, routes


def test_admin_requires_verified_owner_without_separate_key(monkeypatch):
    configured_email = "owner@example.test"
    account_id = uuid4()
    settings = {"admin_owner_email": configured_email, "admin_key": "test-only-key"}
    monkeypatch.setattr(owner, "get_settings", lambda: settings)
    monkeypatch.setattr(routes, "get_settings", lambda: settings)
    claims = {"uid": "synthetic", "email": "other@example.test", "email_verified": True, "auth_time": time.time()}
    monkeypatch.setattr(owner, "verify_firebase_id_token", lambda _: claims)
    monkeypatch.setattr(owner, "fetch_one", lambda *args: {"id": account_id, "email": configured_email, "admin_disabled": False})
    monkeypatch.setattr(routes, "fetch_one", lambda *args: {"total": 1})
    monkeypatch.setattr(routes, "fetch_all", lambda *args: [{"id": account_id, "display_name": "Synthetic owner"}])
    application = FastAPI()
    application.include_router(routes.router)
    client = TestClient(application)
    headers = {"Authorization": "Bearer synthetic-token"}
    assert client.get("/admin/users", headers={"X-DayLoop-Admin-Key": "test-only-key"}).status_code == 401
    assert client.get("/admin/users", headers=headers).status_code == 403
    claims.update(email=configured_email, email_verified=False)
    response = client.get("/admin/users", headers=headers)
    assert response.status_code == 403
    assert "Verify the administrator account" in response.json()["detail"]
    claims.update(email_verified=True)
    assert client.get("/admin/access", headers=headers).json() == {"allowed": True}
    result = client.get("/admin/users", headers=headers)
    assert result.status_code == 200
    assert result.json()["items"][0]["display_name"] == "Synthetic owner"
    assert result.json()["total"] == 1
    monkeypatch.setattr(owner, "fetch_one", lambda *args: {"id": account_id, "admin_disabled": True})
    assert client.get("/admin/users", headers=headers).status_code == 403


def test_owner_deletion_protected_before_any_identity_operation(monkeypatch):
    account_id = uuid4()
    with pytest.raises(HTTPException) as exc:
        routes.remove_user(account_id, {"confirmation": "DELETE", "email": "owner@example.test"}, {"id": account_id, "auth_time": time.time()})
    assert exc.value.status_code == 403


@pytest.mark.parametrize("stored_email", [None, "outdated@example.test"])
def test_verified_owner_can_open_admin_without_a_current_server_profile(monkeypatch, stored_email):
    account = {"id": uuid4(), "admin_disabled": False}
    claims = {"uid": "owner-uid", "email": "OWNER@example.test", "email_verified": True}
    monkeypatch.setattr(owner, "get_settings", lambda: {"admin_owner_email": "owner@example.test"})
    monkeypatch.setattr(owner, "verify_firebase_id_token", lambda token: claims)
    monkeypatch.setattr(
        owner, "fetch_one", lambda *_: {**account, "email": stored_email} if stored_email else None,
    )
    synchronized = []
    monkeypatch.setattr(owner, "sync_firebase_account", lambda identity, **options: synchronized.append((identity, options)) or account)
    assert owner.require_owner("Bearer signed-session")["id"] == account["id"]
    assert synchronized == [(claims, {"designated_owner_email": "owner@example.test"})]

    claims["email_verified"] = False
    synchronized.clear()
    with pytest.raises(HTTPException) as error:
        owner.require_owner("Bearer signed-session")
    assert error.value.status_code == 403
    assert not synchronized


def test_another_firebase_uid_cannot_take_over_the_existing_owner(monkeypatch):
    claims = {"uid": "unrelated-owner-uid", "email": "owner@example.test", "email_verified": True}
    monkeypatch.setattr(owner, "get_settings", lambda: {"admin_owner_email": "owner@example.test"})
    monkeypatch.setattr(owner, "verify_firebase_id_token", lambda token: claims)
    monkeypatch.setattr(owner, "fetch_one", lambda *_: {"id": None, "conflicting_owner": True})
    monkeypatch.setattr(owner, "sync_firebase_account", lambda *_args, **_kwargs: pytest.fail("Do not update an owner conflict"))
    with pytest.raises(HTTPException) as error:
        owner.require_owner("Bearer signed-session")
    assert error.value.status_code == 409


def test_owner_access_keeps_existing_firebase_uid_in_postgres(monkeypatch):
    import os

    from app.core.config import get_settings
    from app.core.database import execute, fetch_one

    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    configured_email = f"{uuid4()}@example.test"
    verified_uid = str(uuid4())
    unrelated_uid = str(uuid4())
    claims = {"uid": verified_uid, "email": configured_email, "email_verified": True}
    monkeypatch.setitem(get_settings(), "database_url", url)
    monkeypatch.setitem(get_settings(), "admin_owner_email", configured_email)
    monkeypatch.setattr(owner, "verify_firebase_id_token", lambda _token: claims)
    application = FastAPI()
    application.include_router(routes.router)
    client = TestClient(application)
    headers = {"Authorization": "Bearer signed-session"}
    try:
        assert client.get("/admin/access", headers=headers).json() == {"allowed": True}
        original = fetch_one("SELECT id,email FROM users WHERE firebase_uid=%s", (verified_uid,))
        assert original["email"] == configured_email
        execute("UPDATE users SET email='stale@example.test' WHERE id=%s", (original["id"],))
        assert client.get("/admin/access", headers=headers).status_code == 200
        assert fetch_one("SELECT email FROM users WHERE id=%s", (original["id"],))["email"] == configured_email
        assert client.get("/admin/overview", headers=headers).status_code == 200
        claims["uid"] = unrelated_uid
        assert client.get("/admin/access", headers=headers).status_code == 409
        assert fetch_one("SELECT id FROM users WHERE firebase_uid=%s", (unrelated_uid,)) is None
    finally:
        execute("DELETE FROM users WHERE firebase_uid IN (%s,%s)", (verified_uid, unrelated_uid))


def test_drive_deployment_diagnostics_require_verified_owner_and_never_return_values(monkeypatch):
    from cryptography.fernet import Fernet

    configured_email = "owner@example.test"
    claims = {"uid": "test-owner", "email": "other@example.test", "email_verified": True}
    monkeypatch.setattr(owner, "get_settings", lambda: {"admin_owner_email": configured_email})
    monkeypatch.setattr(owner, "verify_firebase_id_token", lambda _: claims)
    monkeypatch.setattr(owner, "fetch_one", lambda *_: {"id": uuid4(), "email": configured_email, "admin_disabled": False})
    monkeypatch.setenv("DAYLOOP_DRIVE_CLIENT_ID", "test-client-private")
    monkeypatch.setenv("DAYLOOP_DRIVE_CLIENT_SECRET", "test-secret-private")
    monkeypatch.setenv("DAYLOOP_DRIVE_REDIRECT_URI", "https://private-api.example.test/api/v1/drive/callback")
    monkeypatch.setenv("DAYLOOP_DRIVE_ENCRYPTION_KEY", "test-invalid-private-key")
    application = FastAPI()
    application.include_router(routes.router)
    client = TestClient(application)
    path = "/admin/integrations/drive"
    headers = {"Authorization": "Bearer signed-test-session"}
    assert client.get(path).status_code == 401
    assert client.get(path, headers=headers).status_code == 403
    claims.update(email=configured_email, email_verified=False)
    assert client.get(path, headers=headers).status_code == 403
    claims.update(email_verified=True)
    result = client.get(path, headers=headers)
    assert result.status_code == 200
    assert result.headers["Cache-Control"] == "no-store"
    assert result.json() == {
        "status": "setup_required",
        "checks": [
            {"name": "DAYLOOP_DRIVE_CLIENT_ID", "status": "configured"},
            {"name": "DAYLOOP_DRIVE_CLIENT_SECRET", "status": "configured"},
            {"name": "DAYLOOP_DRIVE_REDIRECT_URI", "status": "configured"},
            {"name": "DAYLOOP_DRIVE_ENCRYPTION_KEY", "status": "invalid"},
        ],
    }
    for value in ("test-secret-private", "test-client-private", "private-api.example.test", "test-invalid-private-key"):
        assert value not in result.text
    key = Fernet.generate_key().decode()
    monkeypatch.setenv("DAYLOOP_DRIVE_ENCRYPTION_KEY", key)
    result = client.get(path, headers=headers)
    assert result.json()["status"] == "ready_for_consent"
    assert key not in result.text
