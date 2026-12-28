import os
from uuid import uuid4

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.features.projects import routes


def test_favorites_and_order_are_persistent_and_owner_scoped(monkeypatch):
    url = os.environ.get("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set DAYLOOP_TEST_POSTGRES_URL to a migrated PostgreSQL test database.")
    owner, other = uuid4(), uuid4()
    a, b, c, foreign = uuid4(), uuid4(), uuid4(), uuid4()
    with psycopg.connect(url) as conn:
        for uid in (owner, other):
            conn.execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (uid, str(uid)))
        for pid, uid, name in ((a, owner, "A"), (b, owner, "B"), (c, owner, "C"), (foreign, other, "Other")):
            conn.execute("INSERT INTO projects(id,user_id,name) VALUES (%s,%s,%s)", (pid, uid, name))
    app = FastAPI()
    app.include_router(routes.router)
    app.dependency_overrides[routes.get_current_user] = lambda: {"id": owner}
    def connection():
        return psycopg.connect(url, row_factory=dict_row)
    def fetch_all(query, params):
        with connection() as conn:
            return conn.execute(query, params).fetchall()
    def fetch_one(query, params):
        with connection() as conn:
            return conn.execute(query, params).fetchone()
    monkeypatch.setattr(routes, "get_connection", connection, raising=False)
    monkeypatch.setattr(routes, "fetch_all", fetch_all)
    monkeypatch.setattr(routes, "fetch_one", fetch_one)
    client = TestClient(app)
    try:
        assert client.patch(f"/projects/{foreign}", json={"is_favorite": True}).status_code == 404
        assert client.patch(f"/projects/{b}", json={"is_favorite": True}).json()["item"]["is_favorite"] is True
        assert client.put("/projects/order", json={"project_ids":[str(c),str(a),str(foreign)]}).status_code == 409
        assert client.put("/projects/order", json={"project_ids":[str(a),str(a),str(c)]}).status_code == 422
        assert client.put("/projects/order", json={"project_ids":[str(c),str(a),str(b)]}).status_code == 200
        rows = client.get("/projects").json()["items"]
        assert [r["id"] for r in rows] == [str(c),str(a),str(b)]
        assert rows[-1]["is_favorite"] is True
        assert client.patch(f"/projects/{a}", json={"name": "Renamed"}).status_code == 200
        assert [r["id"] for r in client.get("/projects").json()["items"]] == [str(c),str(a),str(b)]
    finally:
        with psycopg.connect(url) as conn:
            conn.execute("DELETE FROM users WHERE id IN (%s,%s)", (owner, other))
            conn.execute("DELETE FROM sync_change_log WHERE user_id IN (%s,%s)", (owner, other))


def test_reorder_rejects_duplicate_and_foreign_ids_before_write(monkeypatch):
    from unittest.mock import MagicMock

    owner, first, second, foreign = uuid4(), uuid4(), uuid4(), uuid4()
    app = FastAPI()
    app.include_router(routes.router)
    app.dependency_overrides[routes.get_current_user] = lambda: {"id": owner}
    db = MagicMock()
    db.execute.return_value.fetchall.return_value = [{"id": first}, {"id": second}]
    db.__enter__.return_value = db
    monkeypatch.setattr(routes, "get_connection", lambda: db)
    client = TestClient(app)
    duplicate = client.put("/projects/order", json={"project_ids":[str(first),str(first)]})
    assert duplicate.status_code == 422
    db.execute.assert_not_called()
    foreign_order = client.put("/projects/order", json={"project_ids":[str(first),str(foreign)]})
    assert foreign_order.status_code == 409
    assert db.execute.call_count == 1
    assert db.execute.call_args.args[1] == (owner,)
    assert "FOR UPDATE" in db.execute.call_args.args[0]
