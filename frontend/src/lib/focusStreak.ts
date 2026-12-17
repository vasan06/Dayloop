interface FocusHabit {
  habit_id: string;
  created_day?: string;
  schedule_type?: string;
  weekdays?: number[];
  today_status?: string | null;
  last_update?: string | null;
}
interface FocusEvent {
  habit_id: string | null;
  event_date: string;
  event_type: string;
}
const DAY_MS = 86_400_000;
const completions = new Set(["started", "continued", "resumed", "completed"]);

function dayNumber(value?: string | null) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? Date.parse(value) / DAY_MS : NaN;
}
function scheduled(habit: FocusHabit, day: number) {
  return !habit.schedule_type || habit.schedule_type === "daily" ||
    habit.weekdays?.includes(((day + 3) % 7 + 7) % 7) === true; // Monday = 0, as on the server.
}

export function calculateFocusStreak(
  habits: FocusHabit[], events: FocusEvent[], selection: string[], today?: string, historyAvailable = true,
): { days: number | null; active: boolean } {
  const selected = new Set(selection);
  const current = dayNumber(today);
  const tracking = habits.filter(habit => selected.has(habit.habit_id));
  if (!tracking.length || !Number.isFinite(current)) return { days: null, active: false };

  // The workspace's date anchors the combined streak; each habit's
  // statuses are only considered for that same calendar date.
  const byHabit = new Map<string, Set<number>>();
  for (const event of events) {
    if (!event.habit_id || !selected.has(event.habit_id) || !completions.has(event.event_type)) continue;
    if (!byHabit.has(event.habit_id)) byHabit.set(event.habit_id, new Set());
    byHabit.get(event.habit_id)!.add(dayNumber(event.event_date));
  }
  const isDue = (habit: FocusHabit, date: number) => {
    const created = dayNumber(habit.created_day);
    return (!Number.isFinite(created) || created <= date) && scheduled(habit, date);
  };
  const dueToday = tracking.filter(habit => isDue(habit, current));
  const active = dueToday.length > 0 && dueToday.every(habit => {
    if (dayNumber(habit.last_update) === current) return habit.today_status === "completed";
    return byHabit.get(habit.habit_id)?.has(current) === true;
  });

  // The overview already lists every completed scheduled day, including
  // auto-passed zero-target days. A missing past check-in is not a completion.
  if (!historyAvailable || tracking.some(habit => !Number.isFinite(dayNumber(habit.created_day)))) {
    return { days: null, active };
  }
  const start = Math.min(...tracking.map(habit => dayNumber(habit.created_day)));
  let days = active ? 1 : 0;
  // Until today ends, pending check-ins do not erase the run earned so far.
  for (let date = current - 1; date >= start; date--) {
    const due = tracking.filter(habit => isDue(habit, date));
    if (!due.length) continue;
    if (!due.every(habit => byHabit.get(habit.habit_id)?.has(date))) break;
    days++;
  }
  return { days, active };
}

type SelectionStorage = Pick<Storage, "getItem" | "setItem">;
const selectionKey = (identity: string) => "dayloop:focus-streak:" + identity;
function uniqueIds(values: unknown): string[] {
  return Array.isArray(values) ? [...new Set(values.filter((id): id is string => typeof id === "string" && id.length > 0))] : [];
}
export function loadFocusSelection(identity: string, storage?: SelectionStorage): string[] {
  if (!identity) return [];
  try { return uniqueIds(JSON.parse((storage ?? localStorage).getItem(selectionKey(identity)) ?? "[]")); }
  catch { return []; }
}
export function saveFocusSelection(identity: string, values: string[], storage?: SelectionStorage): boolean {
  if (!identity) return false;
  try { (storage ?? localStorage).setItem(selectionKey(identity), JSON.stringify(uniqueIds(values))); return true; }
  catch { return false; }
}
