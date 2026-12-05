import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";

// In-memory UI drafts belong to the current WorkspaceSession QueryClient.
// A different account gets a different client, and logout releases the cache.
const states = new WeakMap<QueryClient, Map<string, unknown>>();
export function useWorkspaceState<T>(key:string, initial:T|(()=>T)): [T, Dispatch<SetStateAction<T>>, ()=>void] {
  const client=useQueryClient();
  const {pathname}=useLocation();
  let store=states.get(client);
  if(!store){store=new Map();states.set(client,store);}
  const scope=pathname+":"+key;
  const [value, setValue]=useState<T>(()=>store!.has(scope)?store!.get(scope) as T:typeof initial==="function"?(initial as ()=>T)():initial);
  const current=useRef(value);
  const update:Dispatch<SetStateAction<T>>=next=>{
    const resolved=typeof next==="function"?(next as (old:T)=>T)(current.current):next;
    current.current=resolved;
    store!.set(scope,resolved);
    setValue(resolved);
  };
  const clear=()=>{store!.delete(scope);};
  return [value,update,clear];
}
