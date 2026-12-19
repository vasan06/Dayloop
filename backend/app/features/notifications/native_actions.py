"""Restricted, single-use notification capabilities. No Firebase token is stored in native jobs."""
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from app.core.auth import get_current_user
from app.core.database import get_connection
from app.features.habits.routes import validate_entry
from app.services.streaks import timezone_for_stored_value

router = APIRouter(prefix="/notifications", tags=["notifications"])

def digest(ticket):
    return sha256(ticket.encode()).hexdigest()

def issue(conn, uid, device, kind, source, scheduled, source_at=None, habit_day=None):
    ticket = token_urlsafe(32)
    conn.execute(
        "INSERT INTO native_notification_actions(ticket_hash,user_id,device_id,source_type,source_id,scheduled_at,source_at,habit_day,expires_at) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        (digest(ticket),uid,device,kind,source,scheduled,source_at,habit_day,scheduled+timedelta(days=1)),
    )
    return ticket

@router.post("/native-tickets")
def issue_tickets(payload:dict, user:dict=Depends(get_current_user)):
    try:
        device=UUID(str(payload.get("device_id")))
    except (TypeError,ValueError):
        raise HTTPException(422,"Invalid device identifier.")
    items=payload.get("items")
    if not isinstance(items,list) or len(items)>50:
        raise HTTPException(422,"Provide up to 50 reminders.")
    now=datetime.now(UTC)
    uid=user["id"]
    result=[]
    with get_connection() as conn:
        conn.execute("DELETE FROM native_notification_actions WHERE user_id=%s AND expires_at<now()", (uid,))
        count=conn.execute("SELECT COUNT(*) AS count FROM native_notification_actions WHERE user_id=%s",(uid,)).fetchone()["count"]
        if count+len(items)>2000:
            raise HTTPException(429,"Too many outstanding notification actions.")
        for item in items:
            if not isinstance(item,dict):
                continue
            kind=item.get("source_type")
            try:
                source=UUID(str(item["source_id"]))
                scheduled=datetime.fromisoformat(str(item["scheduled_at"]))
                if scheduled.tzinfo is None or not now-timedelta(minutes=5)<=scheduled<=now+timedelta(days=30):
                    continue
            except (KeyError,TypeError,ValueError):
                continue
            if kind=="task":
                row=conn.execute("SELECT due_at FROM tasks WHERE id=%s AND user_id=%s AND deleted_at IS NULL AND status NOT IN ('completed','cancelled')",(source,uid)).fetchone()
                if not row or not row["due_at"]:
                    continue
                source_at=row["due_at"]
            elif kind=="event":
                row=conn.execute("SELECT start_at FROM calendar_events WHERE id=%s AND user_id=%s AND completed_at IS NULL",(source,uid)).fetchone()
                if not row:
                    continue
                source_at=row["start_at"]
            elif kind=="habit":
                row=conn.execute("SELECT timezone,measurement_type,daily_note_required FROM habits WHERE id=%s AND user_id=%s AND archived_at IS NULL",(source,uid)).fetchone()
                if not row:
                    continue
                source_at=None
            else:
                continue
            habit_day=scheduled.astimezone(timezone_for_stored_value(row["timezone"])).date() if kind=="habit" else None
            ticket=issue(conn,uid,device,kind,source,scheduled,source_at,habit_day)
            result.append({"key":str(item.get("key",""))[:300],"ticket":ticket,"measurement_type":row.get("measurement_type"),"note_required":bool(row.get("daily_note_required"))})
    return {"items":result}


@router.post("/native-tickets/revoke")
def revoke_tickets(payload:dict,user:dict=Depends(get_current_user)):
    try:
        device=UUID(str(payload.get("device_id")))
    except (TypeError,ValueError):
        raise HTTPException(422,"Invalid device identifier.")
    # Called during account transitions. Android additionally checks the local owner.
    with get_connection() as conn:
        conn.execute("DELETE FROM native_notification_actions WHERE user_id=%s AND device_id=%s",(user["id"],device))
    return {"saved":True}


def parse_minutes(value):
    try:
        minutes=int(str(value))
    except (ValueError,TypeError):
        raise HTTPException(422,"Enter a whole number of minutes.")
    if not 1<=minutes<=1440:
        raise HTTPException(422,"Enter between 1 and 1440 minutes.")
    return minutes


@router.post("/native-action")
def perform_action(payload:dict):
    ticket=payload.get("ticket")
    action=payload.get("action")
    value=payload.get("input","")
    if not isinstance(ticket,str) or len(ticket)!=43 or not isinstance(value,str) or len(value)>2000 or action not in ("complete","skip","decline","reschedule"):
        raise HTTPException(422,"Invalid notification action.")
    now=datetime.now(UTC)
    with get_connection() as conn:
        row=conn.execute("SELECT t.*,u.admin_disabled FROM native_notification_actions t JOIN users u ON u.id=t.user_id WHERE t.ticket_hash=%s FOR UPDATE OF t",(digest(ticket),)).fetchone()
        if not row or row["admin_disabled"] or row["expires_at"]<now:
            raise HTTPException(403,"This notification action has expired.")
        if action=="decline" and row["source_type"]!="habit":
            raise HTTPException(422,"Unsupported notification action.")
        if row["used_at"]:
            response={"saved":True}
            if row["result_at"] and action=="reschedule":
                next_at=row["result_at"]
                if next_at>now:
                    response.update(scheduled_at=next_at.astimezone(UTC).isoformat(),scheduled_at_ms=int(next_at.timestamp()*1000),ticket=issue(conn,row["user_id"],row["device_id"],row["source_type"],row["source_id"],next_at,next_at))
            return response
        if row["scheduled_at"]>now+timedelta(minutes=2):
            raise HTTPException(409,"This reminder is not due yet.")
        uid,source,kind=row["user_id"],row["source_id"],row["source_type"]
        next_at=None
        if kind=="task":
            task=conn.execute("SELECT status,due_at FROM tasks WHERE id=%s AND user_id=%s AND deleted_at IS NULL FOR UPDATE",(source,uid)).fetchone()
            if not task or task["status"]=="cancelled":
                raise HTTPException(404,"Task is no longer available.")
            if task["status"]=="completed":
                if action!="complete":
                    raise HTTPException(409,"Task is already complete.")
            elif task["due_at"]!=row["source_at"]:
                raise HTTPException(409,"This deadline has changed.")
            elif action=="complete":
                conn.execute("UPDATE tasks SET status='completed',completed_at=COALESCE(completed_at,now()),updated_at=now() WHERE id=%s AND user_id=%s",(source,uid))
            elif action=="reschedule":
                next_at=max(now,task["due_at"])+timedelta(minutes=parse_minutes(value))
                conn.execute("UPDATE tasks SET due_at=%s,updated_at=now() WHERE id=%s AND user_id=%s",(next_at,source,uid))
            else:
                raise HTTPException(422,"Unsupported task action.")
        elif kind=="event":
            event=conn.execute("SELECT start_at,end_at,completed_at FROM calendar_events WHERE id=%s AND user_id=%s FOR UPDATE",(source,uid)).fetchone()
            if not event:
                raise HTTPException(404,"Event is no longer available.")
            if event["completed_at"]:
                if action!="complete":
                    raise HTTPException(409,"Event is already complete.")
            elif event["start_at"]!=row["source_at"]:
                raise HTTPException(409,"This event has changed.")
            elif action=="complete":
                conn.execute("UPDATE calendar_events SET completed_at=COALESCE(completed_at,now()) WHERE id=%s AND user_id=%s",(source,uid))
            elif action=="reschedule":
                next_at=max(now,event["start_at"])+timedelta(minutes=parse_minutes(value))
                conn.execute("UPDATE calendar_events SET start_at=%s,end_at=%s WHERE id=%s AND user_id=%s",(next_at,next_at+(event["end_at"]-event["start_at"]),source,uid))
            else:
                raise HTTPException(422,"Unsupported event action.")
        elif kind=="habit" and action in ("complete","skip","decline"):
            habit=conn.execute("SELECT * FROM habits WHERE id=%s AND user_id=%s AND archived_at IS NULL FOR UPDATE",(source,uid)).fetchone()
            if not habit:
                raise HTTPException(404,"Habit is no longer available.")
            day=row["habit_day"]
            if not conn.execute("SELECT 1 FROM habit_entries WHERE habit_id=%s AND entry_date=%s",(source,day)).fetchone():
                note=value.strip()
                measurement=None
                if action=="complete" and habit["measurement_type"] in ("quantity","duration"):
                    measurement,_,note=note.partition("|")
                    measurement=measurement.strip()
                    note=note.strip()
                outcome={"complete":"completed","skip":"skipped","decline":"missed"}[action]
                if action=="decline":
                    note=""
                status,number,note=validate_entry(habit,day,{"status":outcome,"value":measurement,"note":note})
                conn.execute("INSERT INTO habit_entries(habit_id,entry_date,status,value,note) VALUES (%s,%s,%s,%s,%s) ON CONFLICT(habit_id,entry_date) DO NOTHING",(source,day,status,number,note))
        else:
            raise HTTPException(422,"Unsupported notification action.")
        conn.execute("UPDATE native_notification_actions SET used_at=now(),result_at=%s WHERE ticket_hash=%s",(next_at,digest(ticket)))
        response={"saved":True}
        if next_at:
            response.update(scheduled_at=next_at.astimezone(UTC).isoformat(),scheduled_at_ms=int(next_at.timestamp()*1000),ticket=issue(conn,uid,row["device_id"],kind,source,next_at,next_at))
    return response
