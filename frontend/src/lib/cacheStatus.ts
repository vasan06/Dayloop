export type CacheReason = "pending" | "server" | "offline";
export type CacheReadEvent = { stale: boolean; path: string; sequence: number; reason?: CacheReason };
export type CacheReads = Record<string, { sequence: number; reason?: CacheReason }>;

// One displayed availability state for a resource, not every historical
// month, date or paging cursor ever visited in this workspace.
function resourceKey(path: string): string {
  return path.split("?")[0].replace(/^\/(habits|trackers)\/[^/]+\/entries$/, "/$1/entries");
}

export function applyCacheRead(previous: CacheReads, event: CacheReadEvent): CacheReads {
  if (!event.path || !Number.isSafeInteger(event.sequence)) return previous;
  const key = resourceKey(event.path);
  if ((previous[key]?.sequence ?? -1) > event.sequence) return previous;
  const next = { ...previous };
  delete next[key];
  next[key] = { sequence: event.sequence, ...(event.stale && event.reason ? { reason: event.reason } : {}) };
  // Retain a bounded watermark for late responses from abandoned filters.
  for (const old of Object.keys(next).slice(0, Math.max(0, Object.keys(next).length - 128))) delete next[old];
  return next;
}

export function cachedReadReasons(reads: CacheReads, pathname: string): CacheReason[] {
  const section = pathname.split("/")[1] || "";
  return Object.entries(reads).filter(([path]) => {
    if (!section) return /^\/(tasks|habits|insights|finance|calendar|projects)(\/|$)/.test(path);
    const scope = section === "streaks" ? "habits" : section === "analytics" ? "insights" : section;
    return path === "/" + scope || path.startsWith("/" + scope + "/");
  }).flatMap(([,state]) => state.reason ? [state.reason] : []);
}
