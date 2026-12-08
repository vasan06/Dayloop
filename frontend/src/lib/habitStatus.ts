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
