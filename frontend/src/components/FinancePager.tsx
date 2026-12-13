import { useState } from "react";

const pageSize = 10;

export function useFinancePage<T>(items: T[], scope: string) {
  const [selection, setSelection] = useState({ scope, index: 0 });
  const last = Math.max(0, Math.ceil(items.length / pageSize) - 1);
  const current = selection.scope === scope ? Math.min(last, selection.index) : 0;
  if (selection.scope !== scope || selection.index !== current) setSelection({ scope, index: current });
  const start = current * pageSize;
  return {
    rows: items.slice(start, start + pageSize),
    start, count: items.length, end: Math.min(items.length, start + pageSize),
    current, last,
    go: (index: number) => setSelection({ scope, index: Math.max(0, Math.min(index, last)) }),
  };
}

export function FinancePager({ label, start, end, count, current, last, go }: {
  label: string; start: number; end: number; count: number; current: number; last: number; go: (index: number) => void;
}) {
  if (last === 0) return null;
  return <nav className="finance-pager" aria-label={label}>
    <button className="btn sm" type="button" disabled={current === 0} onClick={() => go(current - 1)}>Previous</button>
    <span className="num" aria-live="polite">{start + 1}–{end} of {count}</span>
    <button className="btn sm" type="button" disabled={current >= last} onClick={() => go(current + 1)}>Next</button>
  </nav>;
}
