import logging
import time

from app.core.database import get_connection
from app.features.habits.reminders import sync_habit_reminder
from app.services.streaks import timezone_for_stored_value

logger = logging.getLogger("dayloop.notifications")


def process_due_notifications(batch_size: int = 50) -> int:
    processed = 0
    with get_connection() as connection:
        jobs = connection.execute(
            "SELECT id,user_id,title,body,source_type,source_id,scheduled_at FROM notification_jobs "
            "WHERE channel='in_app' AND status='pending' AND scheduled_at<=now() "
            "ORDER BY scheduled_at LIMIT %s FOR UPDATE SKIP LOCKED",
            (batch_size,),
        ).fetchall()
        for job in jobs:
            if job["source_type"] == "task" and job["source_id"]:
                active = connection.execute(
                    "SELECT id FROM tasks WHERE id=%s AND user_id=%s AND deleted_at IS NULL "
                    "AND status NOT IN ('completed','cancelled') FOR SHARE",
                    (job["source_id"], job["user_id"]),
                ).fetchone()
                if not active:
                    connection.execute(
                        "UPDATE notification_jobs SET status='cancelled' WHERE id=%s",
                        (job["id"],),
                    )
                    continue
            habit = None
            if job["source_type"] == "event" and job["source_id"]:
                active = connection.execute(
                    "SELECT id FROM calendar_events WHERE id=%s AND user_id=%s AND completed_at IS NULL",
                    (job["source_id"], job["user_id"]),
                ).fetchone()
                if not active:
                    connection.execute("UPDATE notification_jobs SET status='cancelled' WHERE id=%s", (job["id"],))
                    continue
            if job["source_type"] == "habit" and job["source_id"]:
                habit = connection.execute(
                    "SELECT id,name,description,question,timezone,reminder_config FROM habits WHERE id=%s AND user_id=%s AND archived_at IS NULL",
                    (job["source_id"], job["user_id"]),
                ).fetchone()
                resolved = habit and connection.execute(
                    "SELECT 1 FROM habit_entries WHERE habit_id=%s AND entry_date=%s",
                    (job["source_id"], job["scheduled_at"].astimezone(timezone_for_stored_value(habit["timezone"])).date()),
                ).fetchone()
                if not habit or resolved:
                    connection.execute("UPDATE notification_jobs SET status='cancelled' WHERE id=%s", (job["id"],))
                    if habit:
                        sync_habit_reminder(connection, job["user_id"], habit)
                    continue
            click_path = {
                "habit": "/habits",
                "task": f"/tasks/{job['source_id']}" if job["source_id"] else "/tasks",
                "event": "/calendar",
            }.get(job["source_type"], "/")
            notification = connection.execute(
                "INSERT INTO notifications (user_id,title,body,source_type,source_id,scheduled_at,click_path) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id",
                (
                    job["user_id"], job["title"], job["body"], job["source_type"],
                    job["source_id"], job["scheduled_at"], click_path,
                ),
            ).fetchone()
            connection.execute(
                "UPDATE notification_jobs SET status='sent',attempt_count=attempt_count+1 WHERE id=%s",
                (job["id"],),
            )
            connection.execute(
                "INSERT INTO notification_deliveries (job_id,status,delivered_at) VALUES (%s,'sent',now())",
                (job["id"],),
            )
            if habit:
                sync_habit_reminder(connection, job["user_id"], habit)
            if not notification:
                raise RuntimeError("Notification insert did not return an identifier.")
            processed += 1
    return processed


def run_worker() -> None:
    while True:
        try:
            processed = process_due_notifications()
            time.sleep(1 if processed else 5)
        except Exception:
            logger.exception("Notification worker failed; retrying")
            time.sleep(10)


if __name__ == "__main__":
    run_worker()
