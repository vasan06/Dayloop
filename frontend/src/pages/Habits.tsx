import "../styles/habit-history.css";
import { habitIconKey, habitIconOptions } from "../lib/habitIcons";
import { ProjectIcon } from "../components/ProjectIcon";
import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useSearchParams as useNotificationParams } from "react-router-dom";
import { useEffect as useNotificationEffect } from "react";
import { useId, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { apiRequest } from "../lib/api";
import { Flame, Plus, Trash2, CheckCircle2, Circle, CalendarClock, CalendarCheck, ClipboardList, PencilLine, CircleMinus, CalendarX, ChevronRight, Check } from "lucide-react";
import { Card, CardHead, ConfirmModal, Empty, ErrorBox, FormModal, Modal, PageHead, Progress, Skeleton, confetti, type FieldDef } from "../components/ui";
import { HabitEntryNote } from "../components/HabitEntryNote";
import { MonthNavigation, useHistoryMonth } from "../components/MonthNavigation";
import { HabitProgressChart, Heatmap } from "../components/charts";
import { useClearHabitEntry, useCheckHabit, useCreateHabit, useDeleteHabit, useHabitEntries, useHabitInsights, useHabits, useUpdateHabit } from "../hooks/data";
import { useCollectionCreate } from "../hooks/useCollectionCreate";
import { addDays, isoDate } from "../lib/format";
import { habitToday, habitBucket, habitDayStatus, habitDayLabels, habitHeatLevel } from "../lib/habitStatus";
import type { Habit, HabitEntry } from "../lib/types";

type CheckInOutcome = "completed" | "skipped" | "missed";

// Some cached and older clients use "pending" for the absence of a check-in.
function hasRecordedCheckIn(habit: Habit) {
  const state = habit.today_status;
  return Boolean(habit.completed_today || state === "completed" || state === "skipped" || state === "missed" || state === "failed");
}

type CheckInFormProps = { habit: Habit; entry?: HabitEntry; date?: string; onClose: () => void };
function useCheckInActions() {
  return { check: useCheckHabit(), clearEntry: useClearHabitEntry() };
}

function HistoricalCheckIn(props: CheckInFormProps) {
  const actions = useCheckInActions();
  return <CheckInForm {...props} {...actions} />;
}

function CheckInForm({ habit, entry, date, onClose, check, clearEntry }:
  CheckInFormProps & ReturnType<typeof useCheckInActions>) {
  const fieldId = useId();
  const [confirmClear, setConfirmClear] = useState(false);
  const selectedDate = date ?? entry?.entry_date.slice(0, 10) ?? habitToday(habit);
  const busy = check.isPending || clearEntry.isPending;
  const isToday = selectedDate === habitToday(habit);
  const [outcome, setOutcome] = useState<CheckInOutcome | null>(entry?.status === "missed" || entry?.status === "skipped" ? entry.status : entry ? "completed" : null);
  const [value, setValue] = useState(entry?.value == null ? "" : String(entry.value));
  const [note, setNote] = useState(entry?.status === "skipped" ? "" : entry?.note ?? "");
  const [skipReason, setSkipReason] = useState(entry?.status === "skipped" ? entry.note ?? "" : "");
  const [validation, setValidation] = useState<string | null>(null);
  const takesAmount = habit.measurement_type === "quantity" || habit.measurement_type === "duration";
  const needsNote = habit.daily_note_required || habit.measurement_type === "text";
  return <form className="habit-check-in" aria-label={entry ? "Edit historical check-in" : "Log habit check-in"} aria-busy={busy} onSubmit={e => {
    e.preventDefault();
    if (busy || !outcome || confirmClear) return;
    setValidation(null);
    if (outcome === "skipped" && !skipReason.trim()) return setValidation("Enter a reason for skipping this day.");
    if (outcome === "completed" && needsNote && !note.trim()) return setValidation("Enter a note for this check-in.");
    check.mutate({
      id: habit.id, date: selectedDate, status: outcome,
      value: outcome === "missed" ? 0 : outcome === "completed" && takesAmount ? Number(value) : null,
      note: (outcome === "skipped" ? skipReason : note).trim() || undefined,
    }, { onSuccess: result => { if (!entry && selectedDate === habitToday(habit) && result.item?.status === "completed") confetti(); onClose(); } });
  }}>
    <div className="habit-check-in-choice" role="group" aria-labelledby={fieldId + "-choice"}>
      <h3 id={fieldId + "-choice"}>Choose an action</h3>
      {([
        ["completed", "Input", "Record what you did.", PencilLine],
        ["skipped", "Skip", "Exclude this day and add a reason.", CircleMinus],
        ["missed", "Decline", "Mark this day as not completed.", CalendarX],
      ] as const).map(([key, label, hint, Icon]) => {
        const active = outcome === key;
        return <div key={key} className="habit-check-in-option" data-active={active}>
          <button type="button" aria-expanded={active} aria-controls={fieldId + "-" + key}
            aria-label={label} aria-describedby={fieldId + "-" + key + "-hint"} disabled={busy || confirmClear}
            className="habit-check-in-trigger" onClick={() => { check.reset(); setValidation(null); setOutcome(active ? null : key); }}>
            <Icon size={18} aria-hidden="true" />
            <span><strong>{label}</strong><small id={fieldId + "-" + key + "-hint"}>{hint}</small></span>
            {active ? <Check size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          </button>
          <div id={fieldId + "-" + key} hidden={!active} className="habit-check-in-fields">
            {active && key === "completed" && takesAmount && <div className="field">
              <label htmlFor={fieldId + "-amount"}>{habit.unit ? `Amount (${habit.unit})` : "Amount"}</label>
              <input id={fieldId + "-amount"} type="number" min={0} step="0.01" required value={value}
                disabled={busy} onChange={e => setValue(e.target.value)} />
            </div>}
            {active && (key === "skipped" || Boolean(entry) || !isToday || (key === "completed" && needsNote)) && <div className="field">
              <label htmlFor={fieldId + "-note"}>{key === "skipped" ? "Why are you skipping this day?" : isToday && key === "completed" && needsNote ? "What did you do?" : "Note"}</label>
              <textarea id={fieldId + "-note"} required={key === "skipped" || (key === "completed" && needsNote)}
                value={key === "skipped" ? skipReason : note} disabled={busy}
                onChange={e => key === "skipped" ? setSkipReason(e.target.value) : setNote(e.target.value)} />
            </div>}
            {active && key !== "skipped" && !entry && isToday && !(key === "completed" && (takesAmount || needsNote)) &&
              <p className="mute">{key === "completed" ? "Save to mark this habit as complete." : "You can change this later from Entries."}</p>}
          </div>
        </div>;
      })}
    </div>
    {(validation || check.error) && <p role="alert">{validation ?? check.error?.message}</p>}
    {clearEntry.error && <p role="alert">{clearEntry.error.message}</p>}
    {entry && confirmClear && <div className="field">
      <p>Delete the saved check-in for {selectedDate}?</p>
      <div className="row wrap">
        <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { clearEntry.reset(); setConfirmClear(false); }}>Keep entry</button>
        <button type="button" className="btn sm danger" disabled={busy} onClick={() => clearEntry.mutate({ id: habit.id, date: selectedDate }, { onSuccess: onClose })}>Confirm delete</button>
      </div>
    </div>}
    <div className="habit-check-in-footer">
      {entry && !confirmClear && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => setConfirmClear(true)}>Delete entry</button>}
      <button type="button" className="btn sm ghost" onClick={onClose} disabled={busy}>Cancel</button>
      {outcome && !confirmClear && <button className="btn sm pri" disabled={busy}>{check.isPending ? "Saving…" : entry ? "Save changes" : isToday ? "Save" : "Save entry"}</button>}
    </div>
  </form>;
}

function DatedCheckIn({ habit, onClose }: { habit: Habit; onClose: () => void }) {
  const today = habitToday(habit);
  const [date, setDate] = useState(today);
  const actions = useCheckInActions();
  const busy = actions.check.isPending || actions.clearEntry.isPending;
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;
  const entries = useQuery({
    queryKey: ["habit-entries", habit.id, date],
    queryFn: () => apiRequest<{ items: HabitEntry[] }>(`/habits/${habit.id}/entries?entry_date=${date}`).then(r => r.items),
    enabled: valid,
    refetchOnMount: "always",
  });
  const entry = entries.data?.find(item => item.entry_date.slice(0, 10) === date);
  const id = useId();
  const dayStatus = valid ? habitDayStatus(habit, new Date(date + "T12:00:00"), today, entry?.status) : "unknown";
  const unsavedStatus = dayStatus === "declined" ? "Declined (no saved check-in)"
    : dayStatus === "done" ? "Target met automatically (no saved check-in)"
    : dayStatus === "off" ? "Not scheduled (no saved check-in)" : "No saved check-in";
  return <Modal title={`Log ${habit.name}`} className="habit-check-in-dialog" onClose={() => { if (!busy) onClose(); }}>
    <div className="field habit-check-in-date">
      <label htmlFor={id}>Entry date</label>
      <input id={id} type="date" value={date} max={today} required disabled={busy} onChange={e => {
        if (busy) return;
        actions.check.reset();
        actions.clearEntry.reset();
        setDate(e.target.value);
      }} />
    </div>
    {!valid ? <p role="status">Choose today or an earlier date.</p> : entries.isFetching && !entries.data
      ? <p role="status">Checking for a saved entry…</p> : entries.isError
      ? <ErrorBox error={entries.error} retry={() => void entries.refetch()} /> : entries.data && <>
        <p className="mute sm" role="status">{date < today ? "Past date" : "Today"} · {entry ? "Editing a saved check-in" : unsavedStatus}</p>
        <CheckInForm key={date + (entry ? ":saved" : ":new")} habit={habit} entry={entry} date={date} onClose={onClose} {...actions} />
      </>}
  </Modal>;
}

function HabitHistory({ habit, today, entriesOnly = false }: { habit: Habit; today: string; entriesOnly?: boolean }) {
  const entries = useHabitEntries(habit.id);
  const month = useHistoryMonth(today);
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const days = Array.from({ length: month.end.getDate() }, (_, index) => addDays(month.start, index));
  const recorded = entries.data ?? [];
  const byDate = new Map(recorded.map(entry => [entry.entry_date.slice(0, 10), entry]));
  // The entries endpoint returns at most the latest 366 records.
  const oldest = recorded.length >= 366 ? [...byDate.keys()].sort()[0] : undefined;
  const states = days.map(day => {
    const date = isoDate(day);
    return habitDayStatus(habit, day, today, byDate.get(date)?.status, !oldest || date >= oldest);
  });
  if (entries.isLoading) return <Skeleton rows={2} />;
  if (entries.isError) return <ErrorBox error={entries.error} retry={() => void entries.refetch()} />;
  const rows = (entries.data ?? []).filter(entry => entry.entry_date.slice(0, 7) === month.key).sort((a,b) => b.entry_date.localeCompare(a.entry_date));
  return <>
    <MonthNavigation month={month} context="habit" />
    {!entriesOnly && <Heatmap name={habit.name} cells={states.map((state, index) => habitHeatLevel(habit, state, byDate.get(isoDate(days[index]))?.value))}
      cellStates={states} currentIndex={days.findIndex(day => isoDate(day) === today)} startWeekday={month.start.getDay()}
      tips={days.map((day, index) => `${day.toLocaleDateString(undefined, { day: "numeric", month: "short" })}\n${habitDayLabels[states[index]]}`)} />}
    {entriesOnly && !rows.length && <Empty title="No recorded entries this month" hint="Use the month controls to check earlier dates." />}
    {entriesOnly && rows.map(entry => {
      const date = entry.entry_date.slice(0, 10);
      const status = { completed: "Completed", skipped: "Skipped", missed: "Declined", failed: "Target not reached" }[entry.status];
      return <div className="habit-record" key={date}>
        <div className="habit-record-head">
          <time dateTime={date}>{new Date(date + "T12:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</time>
          <span className="habit-record-outcome" data-outcome={entry.status}>{status}</span>
        </div>
        {entry.value != null && <small className="mute">{entry.value}{habit.unit ? " " + habit.unit : ""}</small>}
        {editingDate === date ? <HistoricalCheckIn habit={habit} entry={entry} onClose={() => setEditingDate(null)} /> : <>
        <button className="btn sm ghost" type="button" aria-label={`Edit check-in for ${date}`}
          onClick={() => setEditingDate(date)}>Edit check-in</button>
        <HabitEntryNote id={habit.id} date={date} note={entry.note}
          required={entry.status === "skipped" || (entry.status === "completed" && (habit.daily_note_required || habit.measurement_type === "text"))} />
        </>}
      </div>;
    })}
  </>;
}

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const parseWeekdays = (value: string) => [...new Set(value.toLowerCase().split(/[\s,]+/).map((token) => WEEKDAYS.indexOf(token.slice(0, 3))).filter((day) => day >= 0))];
const parseMonthDays = (value: string) => [...new Set(value.split(/[\s,]+/).map(Number).filter((day) => Number.isInteger(day) && day >= 1 && day <= 31))];

function frequencyOf(habit: Habit): string {
  if (habit.schedule_type === "daily") return "daily";
  const days = habit.schedule_config?.weekdays ?? [];
  if (days.join(",") === "0,1,2,3,4") return "weekdays";
  if (days.join(",") === "5,6") return "weekends";
  return "custom";
}

const usesMeasurement = (v: Record<string, string>) => v.measurement_type === "quantity" || v.measurement_type === "duration";
const monthlyReminder = (v: Record<string, string>) => v.reminder === "monthly_once" || v.reminder === "monthly_twice";

function habitFields(): FieldDef[] {
  return [
    { section: "Basics", name: "name", label: "Title", required: true, placeholder: "Read, walk, drink water…" },
    { section: "Basics", name: "icon", label: "Habit icon", type: "select", options: habitIconOptions },
    { section: "Basics", name: "question", label: "Question", placeholder: "Did you complete it today?", required: true },
    { section: "Basics", name: "description", label: "What it is and why", type: "textarea" },
    { section: "Check-in", name: "measurement_type", label: "Type", type: "select", options: [["boolean", "Checklist / Yes–No"], ["quantity", "Measurable"], ["duration", "Measurable duration"], ["text", "Text / note"]] },
    { section: "Check-in", name: "unit", label: "Unit", type: "select", options: [["", "None"], ["number", "Number"], ["todo", "Todo list"], ["alphabets", "Alphabets"], ["minutes", "Minutes"], ["pages", "Pages"], ["custom", "Other"]], visibleWhen: usesMeasurement },
    { section: "Check-in", name: "target_value", label: "Target value", type: "number", step: "0.01", min: 0, half: true, visibleWhen: usesMeasurement },
    { section: "Check-in", name: "target_type", label: "Target", type: "select", options: [["at_least", "At least"], ["at_most", "At most"]], half: true, visibleWhen: usesMeasurement },
    { section: "Check-in", name: "daily_note_required", label: "Daily note", type: "select", options: [["no", "Optional"], ["yes", "Required"]], visibleWhen: v => v.measurement_type !== "text" },
    { section: "Schedule", name: "frequency", label: "Frequency", type: "select", options: [["daily", "Every day"], ["weekdays", "Monday–Friday"], ["weekends", "Saturday and Sunday"], ["custom", "Custom weekdays"]] },
    { section: "Schedule", name: "custom_weekdays", label: "Custom weekdays", placeholder: "Mon, Wed, Fri", required: true, visibleWhen: v => v.frequency === "custom" },
    { section: "Schedule", name: "reminder", label: "Reminder", type: "select", options: [["none", "None"], ["daily", "Daily"], ["monthly_once", "Monthly once"], ["monthly_twice", "Monthly twice"], ["custom", "Custom weekdays"]] },
    { section: "Schedule", name: "reminder_time", label: "Reminder time", type: "time", visibleWhen: v => v.reminder !== "none" },
    { section: "Schedule", name: "reminder_days", label: "Monthly day(s)", placeholder: "1, 15", required: true, visibleWhen: monthlyReminder },
    { section: "Schedule", name: "reminder_weekdays", label: "Reminder weekdays", placeholder: "Tue, Thu", required: true, visibleWhen: v => v.reminder === "custom" },
  ];
}

function habitPayload(v: Record<string, string>) {
  const customDays = parseWeekdays(v.custom_weekdays || "");
  const scheduleDays = v.frequency === "weekdays" ? [0, 1, 2, 3, 4] : v.frequency === "weekends" ? [5, 6] : customDays;
  const scheduleType = v.frequency === "daily" ? "daily" : v.frequency === "custom" ? "custom" : "weekly";
  const reminder: Record<string, unknown> = { type: v.reminder || "none" };
  if (v.reminder && v.reminder !== "none") reminder.time = v.reminder_time || "09:00";
  if (v.reminder === "monthly_once" || v.reminder === "monthly_twice") reminder.days = parseMonthDays(v.reminder_days || "");
  if (v.reminder === "custom") reminder.weekdays = parseWeekdays(v.reminder_weekdays || "");
  return {
    name: v.name.trim(),
    question: v.question.trim(),
    description: v.description,
    measurement_type: v.measurement_type,
    target_value: usesMeasurement(v) && v.target_value ? Number(v.target_value) : null,
    target_type: usesMeasurement(v) ? v.target_type : "at_least",
    unit: usesMeasurement(v) ? v.unit || null : null,
    schedule_type: scheduleType,
    schedule_config: scheduleType === "daily" ? {} : { weekdays: scheduleDays },
    frequency_config: { icon: v.icon, type: v.frequency, weekdays: scheduleDays },
    reminder_config: reminder,
    daily_note_required: v.daily_note_required === "yes",
  };
}

function habitInitial(habit: Habit): Record<string, string> {
  const reminder = habit.reminder_config ?? {};
  const reminderDays = Array.isArray(reminder.days) ? reminder.days.join(", ") : "";
  const reminderWeekdays = Array.isArray(reminder.weekdays)
    ? reminder.weekdays.map((day) => WEEKDAYS[Number(day)]).filter(Boolean).join(", ")
    : "";
  return {
    name: habit.name,
    icon: habitIconKey(habit.id, habit.frequency_config?.icon),
    question: habit.question,
    description: habit.description,
    measurement_type: habit.measurement_type,
    unit: habit.unit ?? "",
    target_value: habit.target_value == null ? "" : String(habit.target_value),
    target_type: habit.target_type,
    frequency: frequencyOf(habit),
    custom_weekdays: (habit.schedule_config?.weekdays ?? []).map((day) => WEEKDAYS[day]).filter(Boolean).join(", "),
    reminder: String(reminder.type ?? "none"),
    reminder_time: String(reminder.time ?? "09:00"),
    reminder_days: reminderDays,
    reminder_weekdays: reminderWeekdays,
    daily_note_required: habit.daily_note_required ? "yes" : "no",
  };
}

export default function Habits() {
  const [notificationParams] = useNotificationParams();
  const highlightedHabit = notificationParams.get("highlight");
  useNotificationEffect(() => {
    if (!highlightedHabit) return;
    const reveal = () => {
      const element = document.getElementById("habit-" + highlightedHabit);
      if (!element) return false;
      element.scrollIntoView({ block: "center", behavior: "smooth" });
      return true;
    };
    if (reveal()) return;
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [highlightedHabit]);

  const habits = useHabits();
  const insights = useHabitInsights(7);
  const create = useCreateHabit();
  const clear = useClearHabitEntry();
  const remove = useDeleteHabit();
  const update = useUpdateHabit();
  const { isNew, closeNew, showNew, submit } = useCollectionCreate();
  const [deleting, setDeleting] = useState<Habit | null>(null);
  const [logging, setLogging] = useWorkspaceState<Habit | null>("logging", null);
  const [editing, setEditing] = useWorkspaceState<Habit | null>("editing", null);
  const [commentHabit, setCommentHabit] = useState<Habit | null>(null);
  const [historyOpen, setHistoryOpen] = useWorkspaceState<Set<string>>("historyOpen", () => new Set());
  const records = habits.data ?? [];
  // Older deployed APIs may omit today_status; use the actual daily entry in that case.
  const entryQueries = useQueries({ queries: records.map(h => ({
    queryKey: ["habit-entries", h.id],
    queryFn: () => apiRequest<{ items: HabitEntry[] }>(`/habits/${h.id}/entries`).then(r => r.items),
    enabled: h.today_status === undefined,
  })) });
  const resolved = records.map((h, i) => {
    if (h.today_status !== undefined) return h;
    const today = habitToday(h);
    const entry = entryQueries[i].data?.find(e => e.entry_date.slice(0, 10) === today);
    return { ...h, today_status: entry?.status ?? null, completed_today: entry ? entry.status === "completed" : h.completed_today };
  });
  const reminderOrder = (h: Habit) => {
    const r = h.reminder_config ?? {};
    if (!r.type || r.type === "none") return 2;
    const now = new Date();
    const weekday = (now.getDay() + 6) % 7;
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const today = r.type === "daily" || (r.type === "custom" && Array.isArray(r.weekdays) && r.weekdays.includes(weekday)) ||
      ((r.type === "monthly_once" || r.type === "monthly_twice") && Array.isArray(r.days) && r.days.some(d => Math.min(Number(d), last) === now.getDate()));
    return today ? 0 : 1;
  };
  const isDone = (h: Habit) => habitBucket(h) === 2;
  const list = [...resolved].sort((a, b) =>
    habitBucket(a) - habitBucket(b) ||
    reminderOrder(a) - reminderOrder(b) ||
    String(a.reminder_config?.time ?? "99:99").localeCompare(String(b.reminder_config?.time ?? "99:99")) || a.id.localeCompare(b.id));
  const done = list.filter(isDone).length;

  return (
    <>
      <PageHead title="Habits" sub={list.length ? `${done} of ${list.length} done today` : "Small things, done daily"}><button className="btn pri" onClick={() => { create.reset(); showNew(); }}><Plus className="ic" />New habit</button></PageHead>
      {habits.isLoading ? <Card><Skeleton rows={4} /></Card> : habits.isError ? <ErrorBox error={habits.error} retry={() => void habits.refetch()} /> : list.length === 0 ? <Card><Empty title="No habits yet" hint="Pick one small habit and check in daily to build a streak." action={<button className="btn pri sm" onClick={() => { create.reset(); showNew(); }}>Create habit</button>} /></Card> : (
        <div className="habit-feed">{list.map((h, i) => (
          <Card key={h.id} i={i} className={`habit-card ${highlightedHabit===h.id?"notification-highlight":""}`} data-habit-status={h.today_status ?? (h.completed_today ? "completed" : "pending")} data-habit-id={h.id}><span id={"habit-" + h.id} aria-hidden="true" />
            <div className="row sb habit-identity"><button type="button" className="habit-name" onClick={() => { update.reset(); setEditing(h); }} aria-label={`Edit ${h.name}`}><span className="matrix-habit-icon" data-icon={habitIconKey(h.id, h.frequency_config?.icon)}><ProjectIcon iconKey={habitIconKey(h.id, h.frequency_config?.icon)} /></span><h3>{h.name}</h3></button><div className="row"><span className="pill md"><Flame className="ic" style={{ width: 12, height: 12 }} />{h.current_streak}d</span><button className="iconbtn" aria-label={`Archive ${h.name}`} onClick={() => { remove.reset(); setDeleting(h); }}><Trash2 className="ic" style={{ width: 14, height: 14 }} /></button></div></div>
            <p className="mute sm" style={{ margin: "4px 0 12px" }}>{h.description || (h.schedule_type === "daily" ? "Every day" : "Scheduled days")}</p>
            <div className="habit-status-line">{isDone(h) ? (
              <button type="button" className="habit-outcome habit-undo" aria-label="Undo completion" title="Undo today's completion"
                disabled={clear.isPending} onClick={() => clear.mutate({id:h.id,date:habitToday(h)})}>
                <CheckCircle2 size={15}/><span>Completed today</span>
              </button>
            ) : <span className="habit-outcome" role="status"><Circle size={15}/><span>{h.today_status==="skipped"?"Skipped today":h.today_status==="failed"?"Target not reached":h.today_status==="missed"?"Declined today":"Pending today"}</span></span>}{habitBucket(h)===0&&reminderOrder(h)===0&&<span className="habit-reminder-mark"><CalendarClock size={13}/>Due today</span>}</div>
            <div className="habit-detail-progress"><Progress value={h.consistency_30d} label={h.name + " consistency"} detail={`${Math.round(h.consistency_30d * h.scheduled_days_30d / 100)} of ${h.scheduled_days_30d} eligible days completed in the last 30 days. Skipped days are excluded.`} />
            <div className="row sb sm mute" style={{ margin: "8px 0 12px" }}><span>30-day consistency</span><b className="num">{h.consistency_30d}%</b></div></div>
            <div className="habit-actions habit-card-actions">
              <button type="button" className="btn pri" aria-haspopup="dialog" onClick={() => setLogging(h)}>
                <CalendarCheck size={16} aria-hidden="true" />{hasRecordedCheckIn(h) ? "Edit check-in" : "Check in"}
              </button>
              <button type="button" className="btn habit-entries-trigger" aria-label="Entries &amp; comments" aria-haspopup="dialog" onClick={() => setCommentHabit(h)}>
                <ClipboardList size={16} aria-hidden="true" />Entries
              </button>
            </div>
            <button type="button" className="habit-history-toggle" aria-expanded={historyOpen.has(h.id)} onClick={() => setHistoryOpen((current) => { const next = new Set(current); next.has(h.id) ? next.delete(h.id) : next.add(h.id); return next; })}>{historyOpen.has(h.id) ? "Hide progress" : "View progress"}</button>
            {historyOpen.has(h.id) && <div className="habit-history-panel"><HabitHistory habit={h} today={habitToday(h)} /></div>}
          </Card>
        ))}</div>
      )}
      {clear.error && <p role="alert">{clear.error.message}</p>}
      <Card className="s12 habit-combined-card"><CardHead mono="All habits" title="Combined progress" />{insights.isError ? <ErrorBox error={insights.error} retry={() => void insights.refetch()} /> : insights.isLoading ? <Skeleton rows={3} /> : insights.data?.series?.some((point) => point.completed || point.skipped || point.scheduled || point.active) ? <HabitProgressChart points={insights.data.series} /> : <Empty title="No habit activity yet" hint="Check in a habit to start the combined chart." />}</Card>
      {commentHabit && <Modal title="Entries & comments" className="habit-entries-dialog" onClose={() => setCommentHabit(null)}>
        <p className="habit-record-desc">{commentHabit.name} · Saved check-ins</p>
        <HabitHistory habit={commentHabit} today={habitToday(commentHabit)} entriesOnly />
      </Modal>}
      {isNew && <FormModal title="New habit" busy={create.isPending} error={create.error} onClose={closeNew}
        initial={{ measurement_type: "boolean", target_type: "at_least", frequency: "daily", reminder: "none", reminder_time: "09:00", daily_note_required: "no" }}
        fields={habitFields()}
        onSubmit={(v) => submit(() => create.mutateAsync(habitPayload(v)))} />}
      {editing && <FormModal title="Edit habit" submit="Save changes" busy={update.isPending} error={update.error} onClose={() => setEditing(null)}
        initial={habitInitial(editing)}
        fields={habitFields()}
        onSubmit={(v) => update.mutate({ id: editing.id, ...habitPayload(v) }, { onSuccess: () => setEditing(null) })} />}
      {logging && <DatedCheckIn habit={logging} onClose={() => setLogging(null)} />}
      {deleting && <ConfirmModal title="Archive habit?" body={`“${deleting.name}” will be archived. Your history is kept.`} confirm="Archive" busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutateAsync(deleting.id)} onClose={() => setDeleting(null)} />}
    </>
  );
}
