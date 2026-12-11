import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { App } from "@capacitor/app";
import { Modal } from "./ui";
import PendingUpdateNotes from "./PendingUpdateNotes";


type Release = {version_code:number;version_name:string;product_build?:number;apk_url:string;sha256:string;notes:string;force_update:boolean;min_supported_code:number};
type NativeUpdater = {
  canInstall(): Promise<{allowed:boolean}>;
  openInstallSettings(): Promise<void>;
  downloadAndVerify(options:{url:string;sha256:string;versionCode:number}):Promise<void>;
  installApk(options:{sha256:string;versionCode:number}):Promise<void>;
  addListener(event:"progress", callback:(p:{received:number;total:number;phase?:string})=>void):Promise<PluginListenerHandle>;
};
const updater = registerPlugin<NativeUpdater>("DayLoopUpdater");
const repository = String(import.meta.env.VITE_RELEASE_REPOSITORY || "vasan06/DayLoop");
const endpoint = "https://api.github.com/repos/" + repository + "/releases/latest";
const checkInterval = 5 * 60 * 1000;
export function eligibleRelease(row:Release, current:number, origin:string): boolean {
  try {
    const url=new URL(row.apk_url), base=new URL(origin);
    return Number.isSafeInteger(row.version_code)&&row.version_code>current &&
      typeof row.version_name==="string" && typeof row.notes==="string" &&
      /^[a-f0-9]{64}$/i.test(row.sha256)&&url.protocol==="https:"&&url.origin===base.origin &&
      url.pathname.toLowerCase().startsWith(base.pathname.replace(/\/$/,"").toLowerCase()+"/releases/download/") && url.pathname.endsWith("/DayLoop.apk")&&!url.username&&!url.password &&
      Number.isSafeInteger(row.min_supported_code)&&row.min_supported_code>0&&row.min_supported_code<=row.version_code;
  } catch {return false;}
}

type UpdateState = { release: Release | null; currentVersion: string; mandatory: boolean; busy: boolean; progress: number | null; error: string; ready: boolean; phase: string; open: boolean; setOpen: (open: boolean) => void; update: () => Promise<void> };
const UpdateContext = createContext<UpdateState | null>(null);
export const useAndroidUpdate = () => useContext(UpdateContext);
export default function AndroidUpdate({children}: {children: ReactNode}) {
  const [release,setRelease]=useState<Release|null>(null),[currentVersion,setCurrentVersion]=useState("");
  const [currentCode,setCurrentCode]=useState(0);
  const [open,setOpen]=useState(false),[phase,setPhase]=useState("");
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState<number|null>(null),[error,setError]=useState("");
  const [ready,setReady]=useState(false);
  const lastRelease=useRef(0),checking=useRef(false),running=useRef(false),lastCheck=useRef(0);
  useEffect(()=>{
    if(Capacitor.getPlatform()!=="android"||!/^[-\w.]+\/[-\w.]+$/.test(repository))return;
    checking.current=false;lastCheck.current=0;
    let alive=true;let resume:PluginListenerHandle|undefined,listener:PluginListenerHandle|undefined;
    async function check(force=false){
      if(!alive||checking.current||running.current||(!force&&Date.now()-lastCheck.current<checkInterval))return;
      checking.current=true;lastCheck.current=Date.now();
      try {
        const info=await App.getInfo(), code=Number(info.build);
        if(!alive||!Number.isSafeInteger(code)||code<1)return;
        if(alive){setCurrentVersion(info.version);setCurrentCode(code);if(lastRelease.current && code>=lastRelease.current){setRelease(null);setOpen(false);lastRelease.current=0;}}
        const response=await fetch(endpoint,{headers:{Accept:"application/vnd.github+json"},cache:"no-store",signal:AbortSignal.timeout(15000)});
        if(!response.ok)throw new Error("Update check unavailable");
        const published=await response.json();
        if(published.draft||published.prerelease||typeof published.body!=="string")return;
        const match=published.body.match(/<!-- dayloop-update:\s*([\s\S]*?)\s*-->/);
        let next:Release;
        if(match){next=JSON.parse(match[1]);}
        else {
          const asset=published.assets?.find((a:{name:string;browser_download_url:string})=>a.name==="update.json");
          if(!asset)return;
          const url=new URL(asset.browser_download_url);
          if(url.origin!=="https://github.com"||!url.pathname.toLowerCase().startsWith(("/"+repository+"/releases/download/").toLowerCase())||!url.pathname.endsWith("/update.json"))return;
          const meta=await fetch(url.href,{cache:"no-store",signal:AbortSignal.timeout(15000)});
          if(!meta.ok)return;
          next=await meta.json();
        }
        if(!published.assets?.some((a:{name:string;browser_download_url:string})=>a.name==="DayLoop.apk"&&a.browser_download_url===next.apk_url))return;
        if(alive&&next&&eligibleRelease(next,code,"https://github.com/"+repository)){
          if(lastRelease.current!==next.version_code){lastRelease.current=next.version_code;setReady(false);setError("");setPhase("");}
          setRelease(old=>old?.version_code===next.version_code?old:next);
          try {
            const key="dayloop:update-notified:"+next.version_code;
            if(!localStorage.getItem(key)&&(await LocalNotifications.checkPermissions()).display==="granted"){
              await LocalNotifications.createChannel({id:"dayloop-updates",name:"DayLoop updates",importance:3});
              await LocalNotifications.schedule({notifications:[{id:1900000001,title:"DayLoop update available",body:"Version "+next.version_name+" is ready to install.",channelId:"dayloop-updates",extra:{appUpdate:true}}]});
              localStorage.setItem(key,"1");
            }
          }catch{/* In-app update remains available when notifications are denied. */}
        }
      }catch{lastCheck.current=0;/* Retry on reconnect or next scheduled check. */}
      finally{checking.current=false;}
    }
    const manual=()=>{setOpen(true);void check(true);};
    const reconnect=()=>void check(true);
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible")void check();},15*60*1000);
    window.addEventListener("online",reconnect);
    window.addEventListener("dayloop:check-update",manual);
    let notice:PluginListenerHandle|undefined;
    void LocalNotifications.addListener("localNotificationActionPerformed",({notification})=>{if(notification.extra?.appUpdate)manual();}).then(h=>alive?notice=h:void h.remove()).catch(()=>{});
    void check();
    void App.addListener("resume",()=>{void check(true);}).then(h=>alive?resume=h:void h.remove()).catch(()=>{});
    void updater.addListener("progress",p=>{if(alive&&running.current){if(p.phase==="verifying")setPhase("Verifying");else setProgress(p.total>0?Math.min(100,Math.round(p.received/p.total*100)):null);}}).then(h=>alive?listener=h:void h.remove()).catch(()=>{});
    return()=>{alive=false;window.clearInterval(timer);window.removeEventListener("online",reconnect);window.removeEventListener("dayloop:check-update",manual);void notice?.remove();void resume?.remove();void listener?.remove();};
  },[]);
  async function update(){
    if(!release||running.current)return;
    running.current=true;setBusy(true);setError("");
    try {
      const params={sha256:release.sha256,versionCode:release.version_code};
      if(!ready){setPhase("Downloading");setProgress(0);await updater.downloadAndVerify({...params,url:release.apk_url});setReady(true);setPhase("Ready to install");return;}
      if(!(await updater.canInstall()).allowed){
        setError("Allow DayLoop to install updates in Android settings, then return and tap Install.");
        await updater.openInstallSettings();return;
      }
      setPhase("Installing");await updater.installApk(params);setPhase("Ready to install");
    }catch(e){setReady(false);setPhase("Failed");setError(e instanceof Error?e.message:String(e));}
    finally{running.current=false;setBusy(false);}
  }
  const mandatory=Boolean(release&&(release.force_update||currentCode<release.min_supported_code));
  return <UpdateContext.Provider value={{release,currentVersion,mandatory,busy,progress,error,ready,phase,open,setOpen,update}}>
    {children}
    {mandatory&&release&&<Modal title="DayLoop update required" onClose={()=>{}}>
      <div className="release-history">
        <p>Install the required update before continuing. Your workspace is preserved by an in-place Android update.</p>
        <div className="logo-update-versions"><span>Installed <b>v{currentVersion}</b></span><span>Required <b>v{release.version_name}</b></span></div>
        <PendingUpdateNotes notes={release.notes} />
        {phase&&<div role="status">{phase}{phase==="Downloading"&&progress!==null?" - "+progress+"%":""}</div>}
        {phase==="Downloading"&&<progress max={100} value={progress??undefined} aria-label="Download progress"/>}
        {error&&<p role="alert">{error}</p>}
        <button className="btn pri logo-update-action" disabled={busy} onClick={()=>void update()}>{busy?phase+"...":ready?"Install":phase==="Failed"?"Retry":"Update"}</button>
      </div>
    </Modal>}
  </UpdateContext.Provider>;
}
