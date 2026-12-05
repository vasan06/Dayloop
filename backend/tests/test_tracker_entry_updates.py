import os
from datetime import datetime, timezone
from uuid import uuid4

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.features.trackers import routes


def test_tracker_entry_edit_preserves_history_and_rejects_another_owner(monkeypatch):
    url = os.environ.get("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Set DAYLOOP_TEST_POSTGRES_URL to a migrated PostgreSQL test database.")
    owner, other_owner = uuid4(), uuid4()
    tracker, entry = uuid4(), uuid4()
    with psycopg.connect(url) as connection:
        for user in (owner, other_owner):
            connection.execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (user, str(user)))
        connection.execute(
            "INSERT INTO tracker_definitions(id,user_id,name,metric_type) VALUES (%s,%s,'Water','number')",
            (tracker, owner),
        )
        connection.execute(
            "INSERT INTO tracker_entries(id,tracker_id,recorded_at,numeric_value,text_value) "
            "VALUES (%s,%s,'2026-10-13T12:00:00Z',1,'legacy detail')",
            (entry, tracker),
        )

    app = FastAPI()
    app.include_router(routes.router)
    current_owner = other_owner
    app.dependency_overrides[routes.get_current_user] = lambda: {"id": current_owner}
    monkeypatch.setattr(routes, "get_connection", lambda: psycopg.connect(url, row_factory=dict_row))
    client = TestClient(app)
    path = f"/trackers/{tracker}/entries/{entry}"
    payload = {"numeric_value": 2, "notes": "Corrected"}
    try:
        assert client.put(path, json=payload).status_code == 404
        current_owner = owner
        assert client.put(f"/trackers/{tracker}/entries/{uuid4()}", json=payload).status_code == 404
        response = client.put(path, json=payload)
        assert response.status_code == 200
        item = response.json()["item"]
        assert item["id"] == str(entry)
        assert datetime.fromisoformat(item["recorded_at"]) == datetime(2026, 10, 13, 12, tzinfo=timezone.utc)
        assert float(item["numeric_value"]) == 2
        assert item["text_value"] == "legacy detail"
        assert item["notes"] == "Corrected"
    finally:
        with psycopg.connect(url) as connection:
            connection.execute("DELETE FROM users WHERE id IN (%s,%s)", (owner, other_owner))
