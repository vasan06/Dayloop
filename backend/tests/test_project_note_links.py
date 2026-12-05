import os
from uuid import uuid4

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.features.notes import routes


def test_project_note_link_enforces_owner_and_survives_rename(monkeypatch):
    url = os.environ.get("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set DAYLOOP_TEST_POSTGRES_URL to a migrated PostgreSQL test database.")
    owner, other, project = uuid4(), uuid4(), uuid4()
    with psycopg.connect(url) as connection:
        for uid in (owner, other):
            connection.execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (uid, str(uid)))
        connection.execute("INSERT INTO projects(id,user_id,name) VALUES (%s,%s,'Alpha')", (project, owner))
    current = other
    app = FastAPI()
    app.include_router(routes.router)
    app.dependency_overrides[routes.get_current_user] = lambda: {"id": current}

    def fetch_one(query, params):
        with psycopg.connect(url, row_factory=dict_row) as conn:
            return conn.execute(query, params).fetchone()

    def fetch_all(query, params):
        with psycopg.connect(url, row_factory=dict_row) as conn:
            return conn.execute(query, params).fetchall()

    monkeypatch.setattr(routes, "fetch_one", fetch_one)
    monkeypatch.setattr(routes, "fetch_all", fetch_all)
    monkeypatch.setattr(routes, "get_connection", lambda: psycopg.connect(url, row_factory=dict_row))
    client = TestClient(app)
    payload = {"title": "Project documentation", "project_id": str(project)}
    try:
        assert client.post("/notes", json=payload).status_code == 404
        current = owner
        assert client.post("/notes", json={**payload, "project_id": "invalid"}).status_code == 422
        created = client.post("/notes", json=payload)
        assert created.status_code == 201
        item = created.json()["item"]
        assert item["project_id"] == str(project)
        assert client.put(f"/notes/{item['id']}/blocks", json={"blocks": [{"type": "todo", "content": {"text": "A", "checked": True}}]}).status_code == 200
        with psycopg.connect(url) as conn:
            conn.execute("UPDATE projects SET name='Renamed' WHERE id=%s", (project,))
        assert client.get("/notes").json()["items"][0]["project_id"] == str(project)
        assert client.get(f"/notes/{item['id']}").json()["blocks"][0]["content"]["checked"] is True
        current = other
        assert client.get(f"/notes/{item['id']}").status_code == 404
        assert client.get("/notes").json()["items"] == []
    finally:
        with psycopg.connect(url) as conn:
            conn.execute("DELETE FROM users WHERE id IN (%s,%s)", (owner, other))
            conn.execute("DELETE FROM sync_change_log WHERE user_id IN (%s,%s)", (owner, other))
