import { isoDate } from "./format";
import type { Habit } from "./types";

export function habitToday(habit: Pick<Habit, "timezone">, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: habit.timezone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(now);
    return ["year", "month", "day"].map(key => parts.find(part => part.type === key)?.value).join("-");
  } catch {
    return isoDate(now);
  }
}

// A definitive non-success must outrank any stale legacy completed_today flag.
export function habitBucket(habit: Pick<Habit, "today_status" | "completed_today">): 0 | 1 | 2 {
  switch (habit.today_status) {
    case "completed": return 2;
    case "failed": case "missed": case "skipped": return 1;
    default: return habit.completed_today ? 2 : 0;
  }
}

export const habitDayLabels = {
  done: "Done",
  missed: "Missed",
  declined: "Declined",
  skipped: "Skipped",
  progress: "In progress",
  future: "Future",
  off: "Not scheduled",
  unknown: "History unavailable",
} as const;

export function habitDayStatus(
  habit: Pick<Habit, "created_at" | "timezone" | "schedule_type" | "schedule_config" | "target_value" | "measurement_type">,
  day: Date,
  today: string,
  status?: Habit["today_status"],
  historyAvailable = true,
): keyof typeof habitDayLabels {
  const date = isoDate(day);
  if (date > today) return "future";
  if (status === "completed") return "done";
  if (status === "skipped") return "skipped";
  if (status === "failed") return "missed";
  if (status === "missed") return "declined";
  const created = habit.created_at && habitToday(habit, new Date(habit.created_at));
  if (created && date < created) return "off";
  const schedule = habit.schedule_type ?? "daily";
  if (schedule !== "daily" && !habit.schedule_config?.weekdays?.includes((day.getDay() + 6) % 7)) return "off";
  if (date === today) return "progress";
  if (!created || !historyAvailable) return "unknown";
  if (habit.target_value != null && Number(habit.target_value) === 0 &&
      (habit.measurement_type === "quantity" || habit.measurement_type === "duration")) return "done";
  // A finished scheduled day without a saved entry is derived, not a write.
  return "declined";
}

// Boolean/text completions and zero targets have no meaningful overshoot ratio.
export function habitHeatLevel(
  habit: Pick<Habit, "measurement_type" | "target_type" | "target_value">,
  state: keyof typeof habitDayLabels,
  value?: number | null,
): number {
  if (state !== "done") return 0;
  const target = Number(habit.target_value);
  const actual = Number(value);
  if ((habit.measurement_type !== "quantity" && habit.measurement_type !== "duration") ||
      !Number.isFinite(target) || target <= 0 || value == null ||
      !Number.isFinite(actual) || actual < 0) return 1;

  // "At most" goals reward going under the limit, never going over it.
  const margin = (habit.target_type === "at_most" ? target - actual : actual - target) / target;
  return margin >= 1 ? 4 : margin >= .5 ? 3 : margin > 0 ? 2 : 1;
}
