type Positioned = { id: string; sort_position?: number | null };
export function sortProjects<T extends Positioned>(projects: readonly T[]): T[] {
  return [...projects].sort((a, b) => {
    const x = a.sort_position ?? Infinity, y = b.sort_position ?? Infinity;
    return x === y ? 0 : x < y ? -1 : 1;
  });
}

export function moveProject(ids: readonly string[], id: string, delta: -1 | 1): string[] {
  const next = [...ids], at = next.indexOf(id), target = at + delta;
  if (at < 0 || target < 0 || target >= next.length) return next;
  [next[at], next[target]] = [next[target], next[at]];
  return next;
}
