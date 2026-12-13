import { createContext, useContext, useEffect, useState } from "react";
import { apiRequest } from "../lib/api";

const ShortcutGuide = createContext(false);
export const ShortcutGuideProvider = ShortcutGuide.Provider;
export const useShortcutGuide = () => useContext(ShortcutGuide);

// One client boot per identity: don't count route navigation, React remounts,
// or repeated network responses as new opens.
const opens = new Map<string, Promise<boolean>>();
export function useShortcutGuideOpen(identity: string, eligible: boolean) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(false);
    if (!eligible || !globalThis.crypto?.randomUUID) return;
    let request = opens.get(identity);
    if (!request) {
      request = apiRequest<{show:boolean}>("/profile/shortcut-guide-open", {
        method:"POST", cache:"no-store", body:JSON.stringify({session_id:crypto.randomUUID()}),
      }).then(response => response.show === true).catch(() => false);
      opens.set(identity,request);
    }
    let active = true;
    void request.then(value => { if (active) setShow(value); });
    return () => { active = false; };
  }, [identity,eligible]);
  return show;
}
