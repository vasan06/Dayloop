from datetime import date, timedelta

from app.features.habits.metrics import normalize_zero_target_entries
from app.features.habits.routes import validate_entry


def test_explicit_decline_overrides_automatic_zero_target_pass():
    today = date.today()
    yesterday = today - timedelta(days=1)
    habit = {"target_value": 0, "target_type": "at_most", "measurement_type": "quantity",
             "timezone": "UTC", "daily_note_required": False, "schedule_type": "daily"}
    status, value, note = validate_entry(habit, yesterday, {"status": "missed", "value": 0})
    existing = [{"entry_date": yesterday, "status": status, "value": value, "note": note}]
    result = normalize_zero_target_entries(habit, existing, today)
    assert next(entry for entry in result if entry["entry_date"] == yesterday)["status"] == "missed"
    assert any(entry["status"] == "completed" for entry in result if entry["entry_date"] < yesterday)
