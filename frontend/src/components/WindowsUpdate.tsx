import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { Update } from "@tauri-apps/plugin-updater";
import desktopRelease from "../../../desktop/release.json";
import { advanceDownload, downloadPercent, type DownloadState } from "../lib/windowsUpdateProgress";
import PendingUpdateNotes from "./PendingUpdateNotes";
import { Modal } from "./ui";

type State={ release:{version_name:string;notes:string}|null; currentVersion:string; mandatory:false; busy:boolean; ready:boolean; phase:string; progress:number|null; bytes:DownloadState|null; error:string; open:boolean; setOpen:(open:boolean)=>void; update:()=>Promise<void>; checkForUpdates:()=>Promise<void>; checking:boolean; status:string };
const Context=createContext<State|null>(null);
export const useWindowsUpdate=()=>useContext(Context);
export default function WindowsUpdate({children}:{children:ReactNode}) {
  // Never use native IPC in Android, the web site, or a Windows-mode browser test.
  const enabled=import.meta.env.VITE_DAYLOOP_DESKTOP==="1" && isTauri();
  const handle=useRef<Update|null>(null), locked=useRef(false), alive=useRef(true);
  const [release,setRelease]=useState<State['release']>(null), [open,setOpen]=useState(false), [checking,setChecking]=useState(false), [status,setStatus]=useState("Check for Windows updates."), [phase,setPhase]=useState(""), [error,setError]=useState(""), [busy,setBusy]=useState(false), [ready,setReady]=useState(false), [bytes,setBytes]=useState<DownloadState|null>(null), [currentVersion,setCurrentVersion]=useState(desktopRelease.version);
  const checkForUpdates=useCallback(async (announce=false)=>{
    if(!enabled||locked.current||handle.current) return;
    locked.current=true; setChecking(true); setStatus("Checking for updates…"); setError("");
    try {
      const {check}=await import("@tauri-apps/plugin-updater");
      const found=await check({timeout:15000});
      if(!alive.current){await found?.close();return;}
      if(found){handle.current=found;setCurrentVersion(found.currentVersion);setRelease({version_name:found.version,notes:found.body??""});setStatus("A Windows update is available.");if(announce)setOpen(true);}
      else setStatus("No newer signed update. Manual releases may also be available.");
    } catch { if(alive.current)setStatus("Signed update check unavailable. Retry or see manual Windows downloads."); }
    finally {locked.current=false;if(alive.current)setChecking(false);}
  },[enabled]);
  useEffect(()=>{
    alive.current=true;
    if(!enabled)return;
    const timer=window.setTimeout(()=>void checkForUpdates(true),800);
    return()=>{alive.current=false;window.clearTimeout(timer);const old=handle.current;handle.current=null;if(old&&!locked.current)void old.close().catch(()=>{});};
  },[enabled,checkForUpdates]);
  const update=async()=>{
    const selected=handle.current;
    if(!selected||locked.current)return;
    locked.current=true;setBusy(true);setError("");
    try{
      if(ready){setPhase("Installing");await selected.install({restartAfterInstall:true});return;}
      setPhase("Downloading");setBytes(null);
      await selected.download(event=>{if(!alive.current)return;if(event.event==='Finished')setPhase("Verifying");else setBytes(previous=>advanceDownload(previous,event));},{timeout:120000});
      if(alive.current){setReady(true);setPhase("Ready to install");}
    }catch{if(alive.current){setReady(false);setPhase("Failed");setError("Update could not be downloaded, verified or installed. Retry to fetch the signed package again.");}}
    finally{locked.current=false;if(alive.current)setBusy(false);else void selected.close().catch(()=>{});}
  };
  if(!enabled)return <>{children}</>;
  const state:State={release,currentVersion,mandatory:false,busy,ready,phase,progress:downloadPercent(bytes),bytes,error,open,setOpen,update,checkForUpdates:()=>checkForUpdates(false),checking,status};
  return <Context.Provider value={state}>{children}{open&&release&&<Modal title="DayLoop Windows update" onClose={()=>setOpen(false)} className="release-dialog"><PendingUpdateNotes platform="Windows" notes={release.notes} installed={state.currentVersion} next={release.version_name} phase={phase} progress={state.progress} bytes={bytes} error={error} busy={busy} ready={ready} onUpdate={()=>void update()}/></Modal>}</Context.Provider>;
}
