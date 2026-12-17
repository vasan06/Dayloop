import "../styles/interface-preview.css";
import { LocalMediaStorage } from "../components/LocalMedia";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, ApiRequestError } from "../lib/api";
import { firebaseAuth } from "../lib/firebase";
import { Link, useLocation } from "react-router-dom";
import { LayoutTemplate, Palette, Play, Type, LayoutDashboard, CheckSquare, Repeat, Wallet, Bell, Search, Archive, Info, ShieldCheck, SlidersHorizontal, HardDrive } from "lucide-react";
import { Card, CardHead, PageHead } from "../components/ui";
import UpiAccountSettings from "../components/UpiAccountSettings";
import OfflineRecovery from "../components/OfflineRecovery";
import { alertPermission, deadlinePreferences, setDeadlinePreferences, notificationSound, requestAlertPermission, setNotificationSound, showAlert, type NotificationSound } from "../lib/notifications";
import { toast } from "../lib/toast";
import { setTheme, useTheme } from "../hooks/useTheme";

import ReleaseInfo from "../components/ReleaseInfo";
import { PreferenceHeading, PreferencesMenu, type PreferenceItem } from "../components/PreferencesMenu";

type Preset = "default" | "paper" | "calm" | "mono" | "ocean" | "sunset" | "forest" | "lavender" | "terracotta" | "slate" | "rosewood" | "sandstone";
type Density = "compact" | "comfortable" | "spacious";
type Motion = "full" | "subtle" | "reduce";

const PRESETS: Array<{ id: Preset; name: string; hint: string }> = [
  { id: "default", name: "DayLoop", hint: "Cobalt + cool neutral" },
  { id: "paper", name: "Paper", hint: "Warm editorial neutral" },
  { id: "calm", name: "Calm", hint: "Teal productivity" },
  { id: "ocean", name: "Ocean", hint: "Blue + cyan contrast" },
  { id: "sunset", name: "Sunset", hint: "Coral + amber warmth" },
  { id: "mono", name: "Mono", hint: "Monochrome workspace" },
  { id: "forest", name: "Forest", hint: "Soft woodland green" },
  { id: "lavender", name: "Lavender", hint: "Muted violet and lilac" },
  { id: "terracotta", name: "Terracotta", hint: "Clay and warm earth" },
  { id: "slate", name: "Slate", hint: "Cool blue-grey" },
  { id: "rosewood", name: "Rosewood", hint: "Rose and berry" },
  { id: "sandstone", name: "Sandstone", hint: "Golden beige and ochre" },

];
const stored = <T extends string>(k:string,f:T):T=>{try{return(localStorage.getItem(k) as T)||f}catch{return f}};

const SETTINGS_GROUPS: { title:string; items:PreferenceItem[] }[] = [
  {title:"Workspace",items:[
    {key:"appearance",label:"Appearance",description:"Color mode, theme presets, and live preview",icon:Palette,tone:"violet"},
    {key:"interface",label:"Interface behavior",description:"Notifications, reminders, density, and motion",icon:SlidersHorizontal,tone:"blue"},
    {key:"upi-accounts",label:"UPI accounts",description:"Payment accounts used in Finance",icon:Wallet,tone:"mint"},
  ]},
  {title:"Device and app",items:[
    {key:"storage",label:"Storage",description:"Device folder, backups, restore, and optional Google Drive",icon:HardDrive,tone:"amber"},
    {key:"offline",label:"Offline recovery",description:"Recover and export offline workspace data",icon:Archive,tone:"blue"},
    {key:"about",label:"About DayLoop",description:"Version and release information",icon:Info,tone:"violet"},
  ]},
];
const ADMIN_ITEM:PreferenceItem={key:"administration",label:"Administration",description:"Owner access and workspace controls",icon:ShieldCheck,tone:"rose"};

export default function Settings(){
  const theme=useTheme();
  const {hash}=useLocation();
  const adminAccess=useQuery({
    queryKey:["admin-access"],
    queryFn: async()=> {
      await firebaseAuth?.authStateReady();
      return apiRequest<{allowed:boolean}>("/admin/access");
    },
    retry:false,staleTime:0,refetchOnMount:"always",
  });
  const [checkingAdmin,setCheckingAdmin]=useState(false);
  const [adminRefreshNote,setAdminRefreshNote]=useState("");
  const adminError=adminAccess.error instanceof ApiRequestError ? adminAccess.error : null;
  const adminSetupRequired=adminError?.status===503 && adminError.details==="The administrator identity is not configured.";
  const adminVerificationRequired=adminError?.status===403 && adminError.details==="Verify the administrator account’s email address, then sign in again.";
  const adminIdentityConflict=adminError?.status===409 && adminError.details==="Owner access does not match the existing Firebase identity.";
  const canOpenAdmin=adminAccess.data?.allowed===true && !adminAccess.isError;
  const showAdmin=adminAccess.data?.allowed===true || adminSetupRequired || adminVerificationRequired || adminIdentityConflict;
  const groups=showAdmin?[...SETTINGS_GROUPS,{title:"Owner tools",items:[ADMIN_ITEM]}]:SETTINGS_GROUPS;
  const panel=groups.flatMap(group=>group.items).find(item=>hash===("#"+item.key));
  async function refreshAdminAccess() {
    if (checkingAdmin) return;
    setCheckingAdmin(true);
    setAdminRefreshNote("");
    try {
      if (adminVerificationRequired) await firebaseAuth?.currentUser?.getIdToken(true);
      const result = await adminAccess.refetch({cancelRefetch:false});
      if (result.isError) setAdminRefreshNote("Access is still unavailable.");
    } catch {
      setAdminRefreshNote("Could not refresh your session. Sign in again and retry.");
    } finally {
      setCheckingAdmin(false);
    }
  }
  const [preset,setPreset]=useState<Preset>(()=>{const saved=stored<string>("dayloop:appearance-preset","default");return PRESETS.some(item=>item.id===saved)?saved as Preset:"default";});
  const [density,setDensity]=useState<Density>(()=>stored("dayloop:density","comfortable"));
  const [motion,setMotion]=useState<Motion>(()=>stored("dayloop:motion","full"));
  const [previewKey,setPreviewKey]=useState(0);
  const [deadlines,setDeadlines]=useState(deadlinePreferences);
  const [sound,setSound]=useState<NotificationSound>(notificationSound);
  const [notificationTesting,setNotificationTesting]=useState(false);
  async function testNotification() {
    if (notificationTesting) return;
    setNotificationTesting(true);
    try {
      const permission = await alertPermission() === "granted" ? "granted" : await requestAlertPermission();
      if (permission !== "granted") throw new Error("Enable notifications for DayLoop in your Android or browser settings.");
      await showAlert("DayLoop test", "Notifications are configured for this device.", `dayloop-test:${Date.now()}`);
      toast("Test notification sent. Check the Android notification shade.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Unable to send test notification.", "error");
    } finally {
      setNotificationTesting(false);
    }
  }

  useEffect(()=>{preset==="default"?document.documentElement.removeAttribute("data-preset"):document.documentElement.dataset.preset=preset;try{localStorage.setItem("dayloop:appearance-preset",preset)}catch{}},[preset]);
  useEffect(()=>{document.documentElement.dataset.density=density;try{localStorage.setItem("dayloop:density",density)}catch{}},[density]);
  useEffect(()=>{document.documentElement.dataset.motion=motion;try{localStorage.setItem("dayloop:motion",motion)}catch{};setPreviewKey((v)=>v+1)},[motion]);

  return <>
    {panel?<PreferenceHeading title={panel.label} description={panel.description} path="/settings" back="Settings"/>:
      <><PageHead title="Settings" sub="Shape the workspace around how you like to work" />
      <PreferencesMenu label="Settings menu" path="/settings" groups={groups}/></>}
    {panel&&<div className="settings-layout preferences-panel" data-preference-panel={panel.key}>
      {panel.key==="offline"&&<OfflineRecovery />}
      {panel.key==="upi-accounts"&&<UpiAccountSettings />}
      {panel.key==="storage"&&<Card><div className="settings-section"><LocalMediaStorage /></div></Card>}
      {panel.key==="about"&&<Card><div className="settings-section"><ReleaseInfo about /></div></Card>}
      {panel.key==="administration"&&<Card><CardHead title="Administration" />
        {canOpenAdmin ? <>
          <p className="mute sm">Manage DayLoop using your verified owner account.</p>
          <Link className="btn sm" to="/admin">Open admin workspace</Link>
        </> : <>
          <p role="status" className="mute sm">{adminSetupRequired
            ? "Owner access is not configured on this DayLoop API server."
            : adminVerificationRequired
              ? "Verify the email address for this account, then check access again."
              : adminIdentityConflict
                ? "This email is already associated with a different administrator account. Contact the DayLoop administrator."
                : "Could not confirm owner access."}</p>
          <button className="btn sm" type="button" disabled={checkingAdmin || adminAccess.isFetching} onClick={()=>void refreshAdminAccess()}>Check admin access again</button>
          {adminRefreshNote && <p role="status" className="mute sm">{adminRefreshNote}</p>}
        </>}
      </Card>}
      {panel.key==="appearance"&&<Card className="settings-main">
        <div className="settings-section">
          <div className="settings-label"><Palette className="ic"/><span><b>Color mode</b><small>Choose the surface mode. Every preset has a matching light and dark palette.</small></span></div>
          <div className="choice-grid three">{(["system","light","dark"] as const).map((item)=><button key={item} className={theme===item?"choice-card active":"choice-card"} onClick={()=>setTheme(item)}><i className={"theme-preview "+item}/><b>{item[0].toUpperCase()+item.slice(1)}</b></button>)}</div>
        </div>
        <div className="settings-section">
          <div className="settings-label"><Type className="ic"/><span><b>Workspace presets</b><small>Preset changes apply immediately and preserve the selected light/dark mode.</small></span></div>
          <div className="preset-grid preset-matrix" role="group" aria-label="Theme presets">{PRESETS.map((item)=><button key={item.id} className={preset===item.id?"preset active":"preset"} aria-pressed={preset===item.id} onClick={()=>setPreset(item.id)}><i className={"preset-swatch "+item.id}/><span><b>{item.name}</b><small>{item.hint}</small></span><span className="preset-mini"><i/><i/><i/></span></button>)}</div>
        </div>
      </Card>}

      {panel.key==="interface"&&<Card className="settings-side">
        <div className="settings-section"><div className="settings-label"><span><b>Notification sound</b><small>Android notification channels may retain their sound choice until changed in system settings.</small></span></div><div className="row wrap" style={{ gap: 8 }}>{(["dayloop","system","silent"] as const).map((choice) => <button key={choice} className={sound === choice ? "btn pri sm" : "btn sm"} onClick={() => { setSound(choice); setNotificationSound(choice); }}>{choice === "dayloop" ? "DayLoop chime" : choice === "system" ? "System sound" : "Silent"}</button>)}</div>
          <button className="btn sm" type="button" onClick={() => void testNotification()} disabled={notificationTesting} style={{ marginTop: 12 }}>
            {notificationTesting ? "Testing…" : "Send test notification"}
          </button>
        </div>
        <div className="settings-section">
          <div className="settings-label"><span><b>Task deadline reminders</b><small>Configure reminders on this device. The due-time alert remains enabled.</small></span></div>
          {(["before","after"] as const).map(kind => <label key={kind} className="deadline-setting"><span>{kind === "before" ? "Before deadline" : "After deadline"}</span><select value={deadlines[kind]} onChange={event => {const next={...deadlines,[kind]:Number(event.target.value)};try{setDeadlinePreferences(next);setDeadlines(next);}catch{toast("Could not save reminder settings.","error");}}}>{[0,5,15,30,60,120,1440].map(minutes=><option key={minutes} value={minutes}>{minutes===0?"Off":minutes===1440?"1 day":minutes>=60?`${minutes/60} hour${minutes===60?"":"s"}`:`${minutes} minutes`}</option>)}</select></label>)}
        </div>
        <div className="settings-section">
          <div className="settings-label"><LayoutTemplate className="ic"/><span><b>Layout spacing</b><small>Changes padding in workspace cards, lists, and forms.</small></span></div>
          <div className="interface-choice-grid" role="group" aria-label="Layout spacing">
            {([["compact","Compact","Fit more"],["comfortable","Standard","Default"],["spacious","Spacious","More room"]] as const).map(([value,label,hint])=><button type="button" key={value} onClick={()=>setDensity(value)} aria-pressed={density===value} className={density===value?"density-choice active":"density-choice"}><b>{label}</b><small>{hint}</small></button>)}
          </div>
          <div className="settings-label"><span><b>Motion</b><small>Changes how workspace cards and controls appear. Device reduced motion takes priority.</small></span></div>
          <div className="interface-choice-grid" role="group" aria-label="Motion">
            {([["full","Full","Slide + fade"],["subtle","Subtle","Gentle fade"],["reduce","Reduced","No motion"]] as const).map(([value,label,hint])=><button type="button" key={value} aria-pressed={motion===value} className={motion===value?"motion-choice active":"motion-choice"} onClick={()=>setMotion(value)}><b>{label}</b><small>{hint}</small></button>)}
          </div>
          <section className="interface-example" aria-label="Live layout preview" data-sample-density={density} data-sample-motion={motion}>
            <div className="interface-example-head"><b>Sample card</b><button className="btn sm" disabled={motion==="reduce"} type="button" onClick={()=>setPreviewKey(v=>v+1)}><Play className="ic"/>Replay motion</button></div>
            <div key={previewKey} className="interface-demo-run" data-motion-sample={motion}>
              <Card className="interface-demo-card">
                <div className="li"><CheckSquare className="ic"/><span>Plan tomorrow</span></div>
                <div className="li"><Repeat className="ic"/><span>Review today’s habits</span></div>
              </Card>
            </div>
          </section>
        </div>
      </Card>}

      {panel.key==="appearance"&&<Card className="settings-preview-card">
        <CardHead mono="LIVE PREVIEW" title="Workspace sample" />
        <div className="settings-live-preview phone-preview" aria-label="Mobile workspace preview">
          <div className="preview-phone-header"><strong>dayloop</strong><span><Search size={15}/><Bell size={15}/></span></div>
          <section className="preview-phone-content"><small>YOUR WORKSPACE</small><h3>Good morning</h3><div className="preview-phone-metrics"><div><small>Tasks</small><b>04</b></div><div><small>Habits</small><b>03</b></div></div><div className="preview-phone-task"><CheckSquare size={17}/><span><b>Plan your day</b><small>Today</small></span><i/></div><div className="preview-phone-task"><Repeat size={17}/><span><b>Daily routine</b><small>2 of 3 done</small></span><i/></div></section>
          <nav className="preview-phone-dock" aria-label="Preview navigation">{[LayoutDashboard,CheckSquare,Repeat,Wallet].map((Icon,i)=><span key={i}><Icon size={19}/></span>)}</nav>
        </div>
      </Card>}
    </div>}
  </>;
}
