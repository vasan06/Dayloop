import os
from uuid import uuid4

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.features.profile import routes


def test_shortcut_guide_counts_only_ten_unique_opens_for_each_new_user(monkeypatch):
    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set DAYLOOP_TEST_POSTGRES_URL to a migrated PostgreSQL test database.")
    new, existing, other = uuid4(), uuid4(), uuid4()
    with psycopg.connect(url) as c:
        for uid, eligible in [(new, True), (existing, False), (other, True)]:
            c.execute("INSERT INTO users(id,firebase_uid,shortcut_guide_eligible) VALUES (%s,%s,%s)", (uid, str(uid), eligible))
    monkeypatch.setattr(routes, "get_connection", lambda: psycopg.connect(url, row_factory=dict_row))
    app = FastAPI()
    app.include_router(routes.router)
    owner = new
    app.dependency_overrides[routes.get_current_user] = lambda: {"id": owner}
    client = TestClient(app)
    path = "/profile/shortcut-guide-open"
    try:
        opens = [str(uuid4()) for _ in range(11)]
        assert client.post(path, json={"session_id": "bad"}).status_code == 422
        for i, session_id in enumerate(opens):
            r = client.post(path, json={"session_id": session_id})
            assert r.status_code == 200
            assert r.headers["Cache-Control"] == "no-store"
            assert r.json()["show"] is (i < 10)
        assert client.post(path, json={"session_id": opens[9]}).json()["show"] is True
        with psycopg.connect(url) as c:
            assert c.execute("SELECT shortcut_guide_eligible FROM users WHERE id=%s", (new,)).fetchone() == (False,)
            assert c.execute("SELECT count(*) FROM shortcut_guide_opens WHERE user_id=%s", (new,)).fetchone() == (10,)
        owner = existing
        assert client.post(path, json={"session_id": opens[10]}).json()["show"] is False
        owner = other
        assert client.post(path, json={"session_id": opens[0]}).json()["show"] is True
    finally:
        with psycopg.connect(url) as c:
            c.execute("DELETE FROM users WHERE id IN (%s,%s,%s)", (new, existing, other))
