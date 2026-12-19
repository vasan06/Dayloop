from datetime import UTC, datetime, timedelta
from uuid import uuid4
import os

import psycopg
import pytest
from fastapi import HTTPException
from psycopg.rows import dict_row

from app.features.notifications import native_actions as actions


def test_native_action_validation_precedes_database_access(monkeypatch):
    monkeypatch.setattr(actions, "get_connection", lambda: pytest.fail("Unexpected database access"))
    with pytest.raises(HTTPException) as error:
        actions.perform_action({"ticket": "invalid", "action": "complete"})
    assert error.value.status_code == 422
    for value in ("0", "-1", "1441", "1.5", "tomorrow"):
        with pytest.raises(HTTPException) as error:
            actions.parse_minutes(value)
        assert error.value.status_code == 422
    assert actions.parse_minutes("15") == 15


def test_native_actions_are_owner_scoped_and_idempotent(monkeypatch):
    url=os.getenv("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Isolated migrated PostgreSQL required.")
    connect=lambda:psycopg.connect(url,row_factory=dict_row)
    monkeypatch.setattr(actions,"get_connection",connect)
    owner,other,task,foreign,event,habit,decline_habit,device,device2=[uuid4() for _ in range(9)]
    now=datetime.now(UTC)
    def item(key,kind,source):
        return {"key":key,"source_type":kind,"source_id":str(source),"scheduled_at":now.isoformat()}
    try:
        with connect() as conn:
            for uid in (owner,other):
                conn.execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)",(uid,str(uid)))
            conn.execute("INSERT INTO tasks(id,user_id,title,due_at) VALUES (%s,%s,'Native task',%s),(%s,%s,'Foreign task',%s)",(task,owner,now,foreign,other,now))
            conn.execute("INSERT INTO calendar_events(id,user_id,title,start_at,end_at) VALUES (%s,%s,'Native event',%s,%s)",(event,owner,now,now+timedelta(hours=1)))
            conn.execute("INSERT INTO habits(id,user_id,name,measurement_type,target_value,daily_note_required,timezone) VALUES (%s,%s,'Native habit','quantity',10,true,'UTC'),(%s,%s,'Decline habit','quantity',10,true,'UTC')",(habit,owner,decline_habit,owner))
        items=[item("task","task",task),item("foreign","task",foreign),item("event","event",event),item("habit","habit",habit),item("decline","habit",decline_habit)]
        issued=actions.issue_tickets({"device_id":str(device),"items":items},{"id":owner})
        tickets={row["key"]:row["ticket"] for row in issued["items"]}
        assert set(tickets)=={"task","event","habit","decline"}
        with pytest.raises(HTTPException) as error:
            actions.perform_action({"ticket":tickets["task"],"action":"decline"})
        assert error.value.status_code == 422
        with pytest.raises(HTTPException) as error:
            actions.perform_action({"ticket":tickets["decline"],"action":"skip","input":"  "})
        assert error.value.status_code == 422
        decline={"ticket":tickets["decline"],"action":"decline"}
        assert actions.perform_action(decline)=={"saved":True}
        assert actions.perform_action(decline)=={"saved":True}
        task_payload={"ticket":tickets["task"],"action":"complete"}
        assert actions.perform_action(task_payload)=={"saved":True}
        assert actions.perform_action(task_payload)=={"saved":True}
        event_payload={"ticket":tickets["event"],"action":"reschedule","input":"15"}
        moved=actions.perform_action(event_payload)
        again=actions.perform_action(event_payload)
        assert moved["scheduled_at"]==again["scheduled_at"]
        assert moved["scheduled_at"].endswith("+00:00")
        with pytest.raises(HTTPException) as error:
            actions.perform_action({"ticket":tickets["habit"],"action":"complete","input":"not numeric"})
        assert error.value.status_code==422
        assert actions.perform_action({"ticket":tickets["habit"],"action":"complete","input":"12 | Walked"})=={"saved":True}
        second=actions.issue_tickets({"device_id":str(device2),"items":[item("next","event",event)]},{"id":owner})["items"][0]["ticket"]
        actions.revoke_tickets({"device_id":str(device)},{"id":owner})
        with connect() as conn:
            assert conn.execute("SELECT status FROM tasks WHERE id=%s",(task,)).fetchone()["status"]=="completed"
            assert conn.execute("SELECT status FROM tasks WHERE id=%s",(foreign,)).fetchone()["status"]=="not_started"
            dates=conn.execute("SELECT start_at,end_at FROM calendar_events WHERE id=%s",(event,)).fetchone()
            assert dates["end_at"]-dates["start_at"]==timedelta(hours=1)
            declined=conn.execute("SELECT status,value,note FROM habit_entries WHERE habit_id=%s",(decline_habit,)).fetchall()
            assert declined==[{"status":"missed","value":None,"note":""}]
            assert conn.execute("SELECT value,note FROM habit_entries WHERE habit_id=%s",(habit,)).fetchone()["note"]=="Walked"
            assert conn.execute("SELECT 1 FROM native_notification_actions WHERE ticket_hash=%s",(actions.digest(second),)).fetchone()
            assert not conn.execute("SELECT 1 FROM native_notification_actions WHERE device_id=%s",(device,)).fetchone()
    finally:
        with connect() as conn:
            conn.execute("DELETE FROM users WHERE id IN (%s,%s)",(owner,other))
            conn.execute("DELETE FROM sync_change_log WHERE user_id IN (%s,%s)",(owner,other))
