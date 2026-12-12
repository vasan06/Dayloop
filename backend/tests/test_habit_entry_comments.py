import os
from datetime import date
from uuid import uuid4

import psycopg
import pytest
from fastapi import HTTPException
from psycopg.rows import dict_row

from app.features.habits import routes


def test_comment_validation_preserves_the_requirement_for_existing_outcomes():
    habit = {"daily_note_required": True, "measurement_type": "quantity"}
    for status in ("completed", "skipped", "failed"):
        with pytest.raises(HTTPException) as exc:
            routes.validate_entry_note(habit, status, "  ")
        assert exc.value.status_code == 422
    assert routes.validate_entry_note(habit, "missed", "") == ""
    with pytest.raises(HTTPException) as invalid:
        routes.validate_entry_note(habit, "missed", None)
    assert invalid.value.status_code == 422


def test_comment_patch_preserves_saved_outcome_and_amount(monkeypatch):
    url = os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Isolated migrated PostgreSQL required.")
    owner, habit = uuid4(), uuid4()
    day = date(2026, 12, 1)
    with psycopg.connect(url) as conn:
        conn.execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)", (owner, str(owner)))
        conn.execute("INSERT INTO habits(id,user_id,name) VALUES (%s,%s,'Walk')", (habit, owner))
        conn.execute("INSERT INTO habit_entries(habit_id,entry_date,status,value,note) VALUES (%s,%s,'skipped',4,'Original comment')", (habit, day))
    monkeypatch.setattr(routes, "get_connection", lambda: psycopg.connect(url, row_factory=dict_row))
    try:
        result = routes.update_entry_note(habit, day, {"note": "Edited comment"}, {"id": owner})["item"]
        assert (result["entry_date"], result["status"], result["value"], result["note"]) == (day, "skipped", 4, "Edited comment")
        with pytest.raises(HTTPException) as required:
            routes.update_entry_note(habit, day, {"note": ""}, {"id": owner})
        assert required.value.status_code == 422
    finally:
        with psycopg.connect(url) as conn:
            conn.execute("DELETE FROM users WHERE id=%s", (owner,))
