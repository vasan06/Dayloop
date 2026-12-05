import { useState } from "react";
import { isoDate } from "../lib/format";

export function useHistoryMonth(today = isoDate()) {
  const [offset, setOffset] = useState(0);
  const [year, month] = today.split("-").map(Number);
  const start = new Date(year, month - 1 - offset, 1);
  const end = new Date(year, month - offset, 0);
  return { start, end, label: start.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
    key: isoDate(start).slice(0, 7), offset, setOffset };
}

export function MonthNavigation({ month, context }: {
  month: ReturnType<typeof useHistoryMonth>; context: string;
}) {
  return <div className="row sb wrap" role="group" aria-label={`${context} month`}>
    <button type="button" className="btn sm" aria-label={`Previous ${context} month`}
      disabled={month.offset >= 11} onClick={() => month.setOffset(month.offset + 1)}>‹</button>
    <span aria-live="polite">{month.label}</span>
    <button type="button" className="btn sm" aria-label={`Next ${context} month`}
      disabled={month.offset === 0} onClick={() => month.setOffset(month.offset - 1)}>›</button>
  </div>;
}
