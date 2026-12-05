import os
from datetime import datetime, UTC, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo
import psycopg
import pytest
from psycopg.rows import dict_row
from app.features.notifications import routes

def test_resolved_sources_disappear_but_future_habit_reminders_remain(monkeypatch):
    url = os.environ.get("DAYLOOP_TEST_POSTGRES_URL")
    if not url:
        pytest.skip("Isolated PostgreSQL required")
    uid, task, event, habit = [uuid4() for _ in range(4)]
    now = datetime.now(UTC)
    day = now.astimezone(ZoneInfo("Asia/Kolkata")).date()
    def fetch_all(query, params):
        with psycopg.connect(url, row_factory=dict_row) as conn:
            return conn.execute(query, params).fetchall()
    monkeypatch.setattr(routes, "fetch_all", fetch_all)
    try:
        with psycopg.connect(url) as c:
            c.execute("INSERT INTO users(id,firebase_uid) VALUES (%s,%s)",(uid,str(uid)))
            c.execute("INSERT INTO tasks(id,user_id,title,status) VALUES (%s,%s,'Task','completed')",(task,uid))
            c.execute("INSERT INTO calendar_events(id,user_id,title,start_at,end_at,completed_at) VALUES (%s,%s,'Event',%s,%s,%s)",(event,uid,now,now,now))
            c.execute("INSERT INTO habits(id,user_id,name) VALUES (%s,%s,'Walk')",(habit,uid))
            c.execute("INSERT INTO habit_entries(habit_id,entry_date,status) VALUES (%s,%s,'completed')",(habit,day))
            for kind, source, title, at in [('task',task,'Completed task',now),('event',event,'Completed event',now),('habit',habit,'Today habit',now),('habit',habit,'Tomorrow habit',now+timedelta(days=1))]:
                c.execute("INSERT INTO notifications(user_id,title,source_type,source_id,scheduled_at) VALUES (%s,%s,%s,%s,%s)",(uid,title,kind,source,at))
                c.execute("INSERT INTO notification_jobs(user_id,title,source_type,source_id,scheduled_at) VALUES (%s,%s,%s,%s,%s)",(uid,title,kind,source,at))
        center=routes.notification_center({"id":uid})
        assert [n["title"] for n in center["items"]] == ["Tomorrow habit"]
        assert [n["title"] for n in center["upcoming"]] == ["Tomorrow habit"]
        assert [n["title"] for n in routes.get_notifications(user={"id":uid})["items"]] == ["Tomorrow habit"]
    finally:
        with psycopg.connect(url) as c:
            c.execute("DELETE FROM users WHERE id=%s",(uid,))
            c.execute("DELETE FROM sync_change_log WHERE user_id=%s",(uid,))
