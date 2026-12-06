import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "../lib/api";
import { Link } from "react-router-dom";
import { LayoutTemplate, Palette, Play, Type, LayoutDashboard, CheckSquare, Repeat, Wallet, Bell, Search } from "lucide-react";
import { Card, CardHead, PageHead } from "../components/ui";
import OfflineRecovery from "../components/OfflineRecovery";
import { alertPermission, deadlinePreferences, setDeadlinePreferences, notificationSound, requestAlertPermission, setNotificationSound, showAlert, type NotificationSound } from "../lib/notifications";
import { toast } from "../lib/toast";
import { setTheme, useTheme } from "../hooks/useTheme";

import { useCollectionView } from "../hooks/useCollectionView";
import ReleaseInfo from "../components/ReleaseInfo";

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

function CollectionSetting({ collection }: { collection: "task" | "habit" }) {
  const [view, change] = useCollectionView(collection);
  const label = collection === "task" ? "Task view" : "Habit view";
  return <div className="settings-section">
    <b>{label}</b>
    <div className="collection-views" role="group" aria-label={label}>
      {(["grid", "matrix"] as const).map(mode =>
        <button key={mode} type="button" aria-pressed={view === mode} onClick={() => change(mode)}>
          {mode === "grid" ? "Grid" : "Matrix"}
        </button>)}
    </div>
  </div>;
}

export default function Settings(){
  const theme=useTheme();
  const adminAccess=useQuery({queryKey:["admin-access"],queryFn:()=>apiRequest<{allowed:boolean}>("/admin/access"),retry:false,staleTime:0,refetchOnMount:"always"});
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
    <PageHead title="Settings" sub="Shape the workspace around how you like to work" />
    <div className="settings-layout">
      <OfflineRecovery />
      <Card><CardHead title="About DayLoop" /><div className="settings-section"><ReleaseInfo about /></div></Card>
      {adminAccess.data?.allowed===true&&!adminAccess.isError&&<Card><CardHead title="Administration" /><p className="mute sm">Manage DayLoop using your verified owner account.</p><Link className="btn sm" to="/admin">Open admin workspace</Link></Card>}
      <Card className="settings-main">
        <CardHead title="Appearance" />
        <div className="settings-section">
          <div className="settings-label"><Palette className="ic"/><span><b>Color mode</b><small>Choose the surface mode. Every preset has a matching light and dark palette.</small></span></div>
          <div className="choice-grid three">{(["system","light","dark"] as const).map((item)=><button key={item} className={theme===item?"choice-card active":"choice-card"} onClick={()=>setTheme(item)}><i className={"theme-preview "+item}/><b>{item[0].toUpperCase()+item.slice(1)}</b></button>)}</div>
        </div>
        <div className="settings-section">
          <div className="settings-label"><Type className="ic"/><span><b>Workspace presets</b><small>Preset changes apply immediately and preserve the selected light/dark mode.</small></span></div>
          <div className="preset-grid preset-matrix" role="group" aria-label="Theme presets">{PRESETS.map((item)=><button key={item.id} className={preset===item.id?"preset active":"preset"} aria-pressed={preset===item.id} onClick={()=>setPreset(item.id)}><i className={"preset-swatch "+item.id}/><span><b>{item.name}</b><small>{item.hint}</small></span><span className="preset-mini"><i/><i/><i/></span></button>)}</div>
        </div>
      </Card>

      <Card className="settings-side">
        <CardHead title="Interface behavior" />
        <CollectionSetting collection="task" />
        <CollectionSetting collection="habit" />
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
          <div className="settings-label"><LayoutTemplate className="ic"/><span><b>Density</b><small>See the difference before choosing it.</small></span></div>
          <div className="density-options">{(["compact","comfortable","spacious"] as Density[]).map((item)=><button key={item} onClick={()=>setDensity(item)} className={density===item?"density-choice active":"density-choice"}><span className={"density-preview "+item}><i/><i/><i/></span><b>{item[0].toUpperCase()+item.slice(1)}</b></button>)}</div>
        </div>
        <div className="settings-section">
          <div className="settings-label"><span><b>Motion</b><small>Full is expressive, Subtle keeps only useful transitions, Reduced removes almost all motion.</small></span></div>
          <div className="motion-options">{(["full","subtle","reduce"] as Motion[]).map((item)=><button key={item} className={motion===item?"motion-choice active":"motion-choice"} onClick={()=>setMotion(item)}><span className={"motion-dot "+item}/><b>{item==="reduce"?"Reduced":item[0].toUpperCase()+item.slice(1)}</b></button>)}</div>
          <button className="btn sm motion-replay" onClick={()=>setPreviewKey((v)=>v+1)}><Play className="ic"/>Replay motion</button>
          <div key={previewKey} className="motion-preview"><span/><span/><span/></div>
        </div>
      </Card>

      <Card className="settings-preview-card">
        <CardHead mono="LIVE PREVIEW" title="Workspace sample" />
        <div className="settings-live-preview phone-preview" aria-label="Mobile workspace preview">
          <div className="preview-phone-header"><strong>dayloop</strong><span><Search size={15}/><Bell size={15}/></span></div>
          <section className="preview-phone-content"><small>YOUR WORKSPACE</small><h3>Good morning</h3><div className="preview-phone-metrics"><div><small>Tasks</small><b>04</b></div><div><small>Habits</small><b>03</b></div></div><div className="preview-phone-task"><CheckSquare size={17}/><span><b>Plan your day</b><small>Today</small></span><i/></div><div className="preview-phone-task"><Repeat size={17}/><span><b>Daily routine</b><small>2 of 3 done</small></span><i/></div></section>
          <nav className="preview-phone-dock" aria-label="Preview navigation">{[LayoutDashboard,CheckSquare,Repeat,Wallet].map((Icon,i)=><span key={i}><Icon size={19}/></span>)}</nav>
        </div>
      </Card>
    </div>
  </>;
}
