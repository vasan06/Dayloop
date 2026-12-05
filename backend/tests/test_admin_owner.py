from uuid import uuid4
import time

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from fastapi import FastAPI

from app.features.admin import owner, routes


def test_admin_requires_verified_owner_and_existing_key(monkeypatch):
    configured_email = "owner@example.test"
    account_id = uuid4()
    settings = {"admin_owner_email": configured_email, "admin_key": "test-only-key"}
    monkeypatch.setattr(owner, "get_settings", lambda: settings)
    monkeypatch.setattr(routes, "get_settings", lambda: settings)
    claims = {"uid": "synthetic", "email": "other@example.test", "email_verified": True, "auth_time": time.time()}
    monkeypatch.setattr(owner, "verify_firebase_id_token", lambda _: claims)
    monkeypatch.setattr(owner, "fetch_one", lambda *args: {"id": account_id, "admin_disabled": False})
    monkeypatch.setattr(routes, "fetch_one", lambda *args: {"total": 1})
    monkeypatch.setattr(routes, "fetch_all", lambda *args: [{"id": account_id, "display_name": "Synthetic owner"}])
    application = FastAPI()
    application.include_router(routes.router)
    client = TestClient(application)
    headers = {"Authorization": "Bearer synthetic-token", "X-DayLoop-Admin-Key": "test-only-key"}
    assert client.get("/admin/users", headers={"X-DayLoop-Admin-Key": "test-only-key"}).status_code == 401
    assert client.get("/admin/users", headers=headers).status_code == 403
    claims.update(email=configured_email, email_verified=False)
    assert client.get("/admin/users", headers=headers).status_code == 403
    claims.update(email_verified=True)
    assert client.get("/admin/users", headers={**headers, "X-DayLoop-Admin-Key": "incorrect"}).status_code == 401
    result = client.get("/admin/users", headers=headers)
    assert result.status_code == 200
    assert result.json()["items"][0]["display_name"] == "Synthetic owner"
    assert result.json()["total"] == 1
    monkeypatch.setattr(owner, "fetch_one", lambda *args: {"id": account_id, "admin_disabled": True})
    assert client.get("/admin/users", headers=headers).status_code == 403


def test_owner_deletion_protected_before_any_identity_operation(monkeypatch):
    account_id = uuid4()
    monkeypatch.setattr(routes, "require_admin", lambda _: None)
    with pytest.raises(HTTPException) as exc:
        routes.remove_user(account_id, {"confirmation": "DELETE", "email": "owner@example.test"}, {"id": account_id, "auth_time": time.time()}, "synthetic")
    assert exc.value.status_code == 403
