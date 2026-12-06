import { useEffect, useRef } from "react";
import { useWorkspaceState } from "./useWorkspaceState";
import { useSearchParams } from "react-router-dom";

// Remember drafts across workspace navigation. Only a new URL request reopens a form.
export function useCollectionCreate() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("new") === "1";
  const [remembered, remember] = useWorkspaceState("create:1", requested);
  const saving = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (requested) remember(true);
  }, [requested]);
  function setOpen(open: boolean) {
    remember(open);
    if (!mounted.current) return;
    setParams(previous => {
      const next = new URLSearchParams(previous);
      if (open) next.set("new", "1");
      else next.delete("new");
      return next;
    }, { replace: true });
  }
  async function submit(save: () => Promise<unknown>, after?: () => void) {
    if (saving.current) return;
    saving.current = true;
    try {
      await save();
      setOpen(false);
      after?.();
    } catch { /* The mutation error is rendered alongside the retained draft. */ }
    finally { saving.current = false; }
  }
  return { isNew: requested || remembered, closeNew: () => setOpen(false), showNew: () => setOpen(true), submit };
}
