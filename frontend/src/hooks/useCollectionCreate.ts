import { useRef } from "react";
import { useNewParam } from "./useNewParam";

// The workspace remembers drafts across route changes. Close only after a successful write.
export function useCollectionCreate() {
  const [isNew, closeNew, showNew] = useNewParam();
  const saving = useRef(false);
  async function submit(save: () => Promise<unknown>, after?: () => void) {
    if (saving.current) return;
    saving.current = true;
    try {
      await save();
      closeNew();
      after?.();
    } catch { /* The mutation error is rendered alongside the retained draft. */ }
    finally { saving.current = false; }
  }
  return { isNew, closeNew: () => closeNew(), showNew, submit };
}
