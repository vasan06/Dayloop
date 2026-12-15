import os
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.features.admin import owner, routes


def test_record_endpoints_fail_closed(monkeypatch):
    application = FastAPI()
    application.include_router(routes.router)
    client = TestClient(application)
    monkeypatch.setattr(owner, "get_settings", lambda: {"admin_owner_email": "owner@example.test"})
    monkeypatch.setattr(owner, "verify_firebase_id_token", lambda _: {"email": "different@example.test", "email_verified": True})
    endpoint = f"/admin/users/{uuid4()}/records/tasks"
    assert client.get(endpoint).status_code == 401
    assert client.post(endpoint, headers={"Authorization": "Bearer sample"}, json={"label": "Task", "reason_code": "member_request"}).status_code == 403
    assert client.delete(endpoint + f"/{uuid4()}", headers={"Authorization": "Bearer sample"}).status_code == 405


def test_admin_archive_restore_is_scoped_and_audited(monkeypatch):
    from app.core.config import get_settings
    from app.core.database import execute, fetch_one

    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    operator, member, other = [uuid4() for _ in range(3)]
    monkeypatch.setitem(get_settings(), "database_url", url)
    application = FastAPI()
    application.include_router(routes.router)
    application.dependency_overrides[owner.require_owner] = lambda: {"id": operator}
    client = TestClient(application)
    paths = [f"/admin/users/{user}/records" for user in (member, other)]
    try:
        for user in (operator, member, other):
            execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (user, str(user)))
        for kind in ("tasks", "habits", "notes", "trackers"):
            path = f"{paths[0]}/{kind}"
            wrong = f"{paths[1]}/{kind}"
            response = client.post(path, json={"label": "Synthetic private label", "reason_code": "member_request"})
            assert response.status_code == 201, response.text
            record = response.json()["item"]["id"]
            assert client.patch(wrong + "/" + record, json={"label": "Wrong user", "reason_code": "member_request"}).status_code == 404
            assert client.patch(path + "/" + record, json={"label": "Edited label"}).status_code == 422
            assert client.patch(path + "/" + record, json={"label": "Edited label", "reason_code": "support_correction"}).status_code == 200
            assert client.post(path + "/" + record + "/archive", json={"reason_code": "member_request"}).status_code == 200
            assert client.get(path).json()["total"] == 0
            assert client.get(path + "?archived=true").json()["items"][0]["id"] == record
            assert client.post(wrong + "/" + record + "/restore", json={"reason_code": "member_request"}).status_code == 404
            assert client.post(path + "/" + record + "/restore", json={"reason_code": "member_request"}).status_code == 200
            assert client.get(path).json()["items"][0]["label"] == "Edited label"
            detail = fetch_one("SELECT detail FROM admin_audit_log WHERE target_id::text=%s AND action='restore'", (record,))["detail"]
            assert detail == {"actor_id": str(operator), "member_id": str(member), "reason_code": "member_request"}
    finally:
        execute("DELETE FROM admin_audit_log WHERE detail->>'actor_id'=%s", (str(operator),))
        execute("DELETE FROM users WHERE id IN (%s,%s,%s)", (operator, member, other))


def test_admin_overview_audit_and_filters_against_postgres(monkeypatch):
    from app.core.config import get_settings
    from app.core.database import execute, fetch_one

    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Requires migrated test PostgreSQL")
    operator, member, feedback_id = [uuid4() for _ in range(3)]
    monkeypatch.setitem(get_settings(), "database_url", url)
    application = FastAPI()
    application.include_router(routes.router)
    application.dependency_overrides[owner.require_owner] = lambda: {"id": operator}
    client = TestClient(application)
    try:
        execute("INSERT INTO users(id,firebase_uid,display_name,admin_disabled) VALUES (%s,%s,%s,true)", (member,str(member),str(member)))
        execute("INSERT INTO user_feedback(id,user_id,message,page) VALUES (%s,%s,%s,%s)", (feedback_id,member,"Private feedback body","/plans_100%"))
        assert client.get("/admin/users",params={"status":"disabled","search":str(member)}).json()["total"] == 1
        assert client.get("/admin/users",params={"status":"active","search":str(member)}).json()["total"] == 0
        before = client.get("/admin/overview?days=7").json()
        assert len(before["activity"]) == 7
        record = client.post(f"/admin/users/{member}/records/tasks",json={"label":"Private task title","reason_code":"member_request"})
        assert record.status_code == 201, record.text
        after = client.get("/admin/overview?days=7").json()
        assert after["activity"][-1]["changes"] == before["activity"][-1]["changes"] + 1
        assert "Private task title" not in str(after)
        assert client.get("/admin/audit?days=17").status_code == 422
        audit = client.get("/admin/audit?days=7&action=create").json()
        assert any(item["target_type"] == "tasks" and item["reason_code"] == "member_request" for item in audit["items"])
        assert all(item["action"] == "create" for item in audit["items"])
        assert "Private task title" not in str(audit)
        query = client.get("/admin/feedback", params={"days": 7, "source": "PLANS_100%", "limit": 1}).json()
        assert query["total"] == 1 and query["items"][0]["id"] == str(feedback_id)
        assert "user_id" not in query["items"][0]
        assert client.get("/admin/feedback?source=%25%25").json()["total"] == 0
        assert client.get("/admin/feedback?days=17").status_code == 422
        execute("UPDATE user_feedback SET created_at=now()-interval '8 days' WHERE id=%s", (feedback_id,))
        assert client.get("/admin/feedback",params={"source":"plans_100%","days":7}).json()["total"] == 0
        assert client.delete(f"/admin/feedback/{feedback_id}").status_code == 204
        assert client.delete(f"/admin/feedback/{feedback_id}").status_code == 404
        assert fetch_one("SELECT count(*) AS total FROM admin_audit_log WHERE target_id=%s", (str(feedback_id),))["total"] == 1
    finally:
        execute("DELETE FROM admin_audit_log WHERE detail->>'actor_id'=%s", (str(operator),))
        execute("DELETE FROM users WHERE id=%s", (member,))
