import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useWorkspaceState } from "./useWorkspaceState";

/** Keep an open create form and its draft when moving between workspace pages. */
export function useNewParam(value = "1"): [boolean, () => void, () => void] {
  const [params,setParams]=useSearchParams();
  const requested=params.get("new")===value;
  const [stored,setStored]=useWorkspaceState("create:"+value,requested);
  useEffect(()=>{if(requested&&!stored)setStored(true);},[requested,stored]);
  const close=()=>{setStored(false);setParams(p=>{const next=new URLSearchParams(p);if(next.get("new")===value)next.delete("new");return next;},{replace:true});};
  const show=()=>{setStored(true);setParams(p=>{const next=new URLSearchParams(p);next.set("new",value);return next;},{replace:true});};
  return [requested||stored,close,show];
}
