import { useSyncExternalStore } from "react";

type Collection = "task" | "habit";
type View = "grid" | "matrix";
const fallback = new Map<Collection, View>();

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("dayloop:collection-view", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("dayloop:collection-view", listener);
  };
}

export function useCollectionView(collection: Collection) {
  const key = `dayloop:${collection}-view`;
  const read = (): View => {
    let saved: string | null | undefined = fallback.get(collection);
    try { saved = localStorage.getItem(key) ?? saved; } catch { /* Session only. */ }
    return saved === "matrix" || saved === "compact" ? "matrix" : "grid";
  };
  const view = useSyncExternalStore(subscribe, read);
  function change(next: View) {
    fallback.set(collection, next);
    try { localStorage.setItem(key, next); } catch { /* Session only. */ }
    window.dispatchEvent(new Event("dayloop:collection-view"));
  }
  return [view, change] as const;
}
