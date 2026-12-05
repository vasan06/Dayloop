import os
import time
from uuid import uuid4

import psycopg
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.core import auth as identity
from app.core import database
from app.features.profile import deletion, routes


def test_deletion_guards(monkeypatch):
    app = FastAPI()
    app.include_router(routes.router)
    client = TestClient(app)
    headers = {"Authorization": "Bearer synthetic"}
    called = []
    monkeypatch.setattr(routes, "request_deletion", lambda uid: called.append(uid))
    monkeypatch.setattr(routes, "verify_firebase_id_token", lambda token: {"uid": "test", "auth_time": time.time()-601})
    assert client.post("/profile/account-deletion", json={"confirmation": "DELETE"}).status_code == 401
    assert client.post("/profile/account-deletion", headers=headers, json={"confirmation": "delete"}).status_code == 422
    assert client.post("/profile/account-deletion", headers=headers, json={"confirmation": "DELETE"}).status_code == 403
    monkeypatch.setattr(routes, "verify_firebase_id_token", lambda token: {"uid": "test", "auth_time": time.time()})
    monkeypatch.delenv("FIREBASE_ADMIN_CREDENTIALS_JSON", raising=False)
    assert client.post("/profile/account-deletion", headers=headers, json={"confirmation": "DELETE"}).status_code == 503
    assert not called


def test_deletion_isolated_and_retryable(monkeypatch, tmp_path):
    url = os.environ.get("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set DAYLOOP_TEST_POSTGRES_URL to a migrated test database.")
    owner, other, project = uuid4(), uuid4(), uuid4()
    uid = str(owner)
    connect = lambda: psycopg.connect(url, row_factory=dict_row)
    monkeypatch.setattr(deletion, "get_connection", connect)
    monkeypatch.setattr(database, "get_connection", connect)
    monkeypatch.setattr(identity, "get_settings", lambda: {"auth_mode": "firebase", "app_env": "test"})
    monkeypatch.setattr(identity, "verify_firebase_id_token", lambda token: {"uid": uid})
    monkeypatch.setattr(routes, "verify_firebase_id_token", lambda token: {"uid": uid, "auth_time": time.time()})
    monkeypatch.setattr(routes, "verify_deletion_ready", lambda uid: None)
    monkeypatch.setattr(deletion, "configured", lambda: True)
    monkeypatch.setattr(deletion, "admin_app", lambda: object())
    monkeypatch.setattr(deletion, "resolve_storage_path", lambda path: tmp_path / path)
    folder = tmp_path / uid
    folder.mkdir()
    (folder / "attachment").write_text("synthetic")
    with connect() as conn:
        for user in (owner, other):
            conn.execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (user, str(user)))
        conn.execute("INSERT INTO projects(id,user_id,name) VALUES (%s,%s,'Project')", (project, owner))
        conn.execute("INSERT INTO tasks(user_id,project_id,title) VALUES (%s,%s,'Task')", (owner, project))
        conn.execute("INSERT INTO note_pages(user_id,project_id,title) VALUES (%s,%s,'Note')", (owner, project))
        conn.execute("INSERT INTO tasks(user_id,title) VALUES (%s,'Other task')", (other,))
    app = FastAPI()
    app.include_router(routes.router)
    client = TestClient(app)
    try:
        response = client.post("/profile/account-deletion", headers={"Authorization": "Bearer synthetic"}, json={"confirmation": "DELETE", "uid": str(other)})
        assert response.status_code == 202
        assert response.json()["status"] == "pending"
        with connect() as conn:
            assert conn.execute("SELECT id FROM users WHERE id=%s", (owner,)).fetchone() is None
            assert conn.execute("SELECT id FROM tasks WHERE user_id=%s", (other,)).fetchone()
            assert conn.execute("SELECT id FROM note_pages WHERE user_id=%s", (owner,)).fetchone() is None
            assert conn.execute("SELECT 1 FROM sync_change_log WHERE user_id=%s", (owner,)).fetchone() is None
        with pytest.raises(HTTPException) as exc:
            identity.get_current_user(authorization="Bearer synthetic")
        assert exc.value.status_code == 410
        def fail(*args, **kwargs):
            raise RuntimeError("synthetic service outage")
        monkeypatch.setattr(deletion.auth, "delete_user", fail)
        assert deletion.process_one_deletion()
        with connect() as conn:
            row = conn.execute("SELECT * FROM account_deletions WHERE uid_hash=%s", (identity.uid_hash(uid),)).fetchone()
            assert row["attempts"] == 1 and row["completed_at"] is None
            conn.execute("UPDATE account_deletions SET next_attempt_at=now() WHERE uid_hash=%s", (identity.uid_hash(uid),))
        deleted = []
        monkeypatch.setattr(deletion.auth, "delete_user", lambda uid, **kwargs: deleted.append(uid))
        assert deletion.process_one_deletion()
        assert deleted == [uid] and not folder.exists()
        assert deletion.request_deletion(uid) == "completed"
        with connect() as conn:
            row = conn.execute("SELECT * FROM account_deletions WHERE uid_hash=%s", (identity.uid_hash(uid),)).fetchone()
            assert row["firebase_uid"] is None and row["user_id"] is None
    finally:
        with connect() as conn:
            conn.execute("DELETE FROM users WHERE id IN (%s,%s)", (owner, other))
            conn.execute("DELETE FROM sync_change_log WHERE user_id IN (%s,%s)", (owner, other))
            conn.execute("DELETE FROM account_deletions WHERE uid_hash=%s", (identity.uid_hash(uid),))
