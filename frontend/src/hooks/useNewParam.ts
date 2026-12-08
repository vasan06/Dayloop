import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useWorkspaceState } from "./useWorkspaceState";

type Close = (after?: (params: URLSearchParams) => void) => void;

/** Keep drafts across workspace pages, but only a new URL request can reopen a closed form. */
export function useNewParam(value = "1"): [boolean, Close, () => void] {
  const [params, setParams] = useSearchParams();
  const requested = params.get("new") === value;
  const [stored, setStored] = useWorkspaceState("create:" + value, requested);
  const dismissed = useRef(false);
  const mounted = useRef(false);
  const updateParams = useRef(setParams);
  updateParams.current = setParams;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!requested) dismissed.current = false;
    else if (!dismissed.current) setStored(true);
  }, [requested]);
  const close: Close = (after) => {
    dismissed.current = true;
    setStored(false);
    if (!mounted.current) return;
    updateParams.current((previous) => {
      const next = new URLSearchParams(previous);
      if (next.get("new") === value) next.delete("new");
      after?.(next);
      return next;
    }, { replace: true });
  };
  const show = () => {
    dismissed.current = false;
    setStored(true);
    updateParams.current((previous) => {
      const next = new URLSearchParams(previous);
      next.set("new", value);
      return next;
    }, { replace: true });
  };
  return [stored || (requested && !dismissed.current), close, show];
}
