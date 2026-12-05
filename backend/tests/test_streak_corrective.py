from datetime import date, datetime, timezone
from app.services.streaks import streak_history, timezone_for_stored_value

def test_scheduled_days_skip_and_backdate():
    d = date.fromisoformat
    entries = [{"entry_date":d("2026-11-30"),"status":"completed"},
               {"entry_date":d("2026-12-02"),"status":"skipped"},
               {"entry_date":d("2026-12-04"),"status":"completed"}]
    result = streak_history(entries,"weekly",{"weekdays":[0,2,4]},d("2026-12-05"),start=d("2026-11-30"))
    assert len(result["current"]) == 2
    assert result["longest"] == 2
    entries[1]["status"] = "failed"
    assert len(streak_history(entries,"weekly",{"weekdays":[0,2,4]},d("2026-12-05"))["current"]) == 1
    entries[1]["status"] = "completed"
    assert len(streak_history(entries,"weekly",{"weekdays":[0,2,4]},d("2026-12-05"))["current"]) == 3

def test_missed_before_first_record_and_pending_today():
    d = date.fromisoformat
    result=streak_history([],"daily",{},d("2026-12-05"),start=d("2026-12-03"))
    assert [e["event_date"] for e in result["events"]]==[d("2026-12-03"),d("2026-12-04")]
    assert all(e["event_type"]=="missed" for e in result["events"])

def test_kolkata_midnight():
    instant=datetime(2026,12,4,18,30,tzinfo=timezone.utc)
    assert instant.astimezone(timezone_for_stored_value("Asia/Kolkata")).date()==date(2026,12,5)
