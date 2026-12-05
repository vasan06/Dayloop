type Event = { habit_id: string | null; event_type: string; event_date: string };
type Habit = { habit_id: string; name: string };
type Status = "Continued" | "Failed" | "Missed";
type Range = { status: Status; start: string; end: string; count: number };
const statusOf = (s: string): Status | undefined =>
  ["started","continued","resumed","completed"].includes(s) ? "Continued" : s === "failed" ? "Failed" : s === "missed" ? "Missed" : undefined;
const nextDay = (day: string) => new Date(Date.parse(day+"T00:00:00Z")+86400000).toISOString().slice(0,10);
const format = (day: string) => new Date(day+"T00:00:00Z").toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
export function groupStreakDates(events: Event[]): Range[] {
  const ranges: Range[] = [];
  const sorted = [...events].sort((a,b)=>a.event_date.localeCompare(b.event_date));
  for (const e of sorted) {
    const status = statusOf(e.event_type), day = e.event_date.slice(0,10);
    if (!status || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) continue;
    const last = ranges[ranges.length-1];
    if (last?.status === status && last.end === day) continue;
    if (last?.status === status && nextDay(last.end) === day) { last.end=day; last.count++; }
    else ranges.push({status,start:day,end:day,count:1});
  }
  return ranges.reverse();
}
export default function StreakTimeline({ events, habits }: { events: Event[]; habits: Habit[] }) {
  const groups = habits.map((habit) => ({
    ...habit, ranges: groupStreakDates(events.filter((event) => event.habit_id === habit.habit_id)),
  })).filter((habit) => habit.ranges.length)
    .sort((left, right) => right.ranges[0].end.localeCompare(left.ranges[0].end) || left.name.localeCompare(right.name));
  const outcomes: Status[] = ["Continued", "Failed", "Missed"];
  return <section className="streak-timeline" aria-label="Streak timeline">
    {!groups.length && <small className="mute">No recorded streak ranges available.</small>}
    {groups.map((habit) => <details key={habit.habit_id} className="streak-range-group">
      <summary className="streak-range-name">{habit.name} · {habit.ranges.length} {habit.ranges.length === 1 ? "range" : "ranges"}</summary>
      {outcomes.map((status) => {
        const ranges = habit.ranges.filter((range) => range.status === status);
        return ranges.length > 0 && <section key={status} aria-label={status}>
          <b>{status}</b>
          <ul>
            {ranges.map(({ start, end, count }) => <li key={start} className="sm">
              {format(start)}{start !== end ? " – " + format(end) : ""} · {count} {count === 1 ? "day" : "days"}
            </li>)}
          </ul>
        </section>;
      })}
    </details>)}
  </section>;
}
