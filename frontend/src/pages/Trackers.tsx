import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Card, ConfirmModal, Empty, ErrorBox, FormModal, Modal, PageHead, Skeleton, type FieldDef } from "../components/ui";
import { MonthNavigation, useHistoryMonth } from "../components/MonthNavigation";
import { Spark } from "../components/charts";
import { useAddTrackerEntry, useArchiveTracker, useCreateTracker, useTrackerEntries, useTrackers, useUpdateTracker, useUpdateTrackerEntry } from "../hooks/data";
import { useNewParam } from "../hooks/useNewParam";
import { num, shortDate, timeOf } from "../lib/format";
import { firebaseAuth } from "../lib/firebase";
import { nativeAlerts, scheduleDurationReminder, showAlert } from "../lib/notifications";
import { toast } from "../lib/toast";
import type { Tracker, TrackerEntry } from "../lib/types";

const typeLabels = { number: "Number", boolean: "Yes / No", duration: "Duration" };
const fields: FieldDef[] = [
  { name: "name", label: "Name", required: true },
  { name: "metric_type", label: "Type", type: "select", options: Object.entries(typeLabels), half: true },
  { name: "frequency", label: "Frequency", type: "select", options: [["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]], half: true },
  { name: "unit", label: "Unit", placeholder: "kg, L, hrs", half: true },
  { name: "target_value", label: "Target", type: "number", step: "0.001", half: true },
];

type TrackerActions = { onEdit: (canChangeType: boolean) => void; onArchive: () => void; onRecord: () => void; onEditEntry: (entry: TrackerEntry) => void };

function TrackerCard({ tracker, i, onEdit, onArchive, onRecord, onEditEntry }: TrackerActions & { tracker: Tracker; i: number }) {
  const entries = useTrackerEntries(tracker.id);
  const history = useHistoryMonth();
  const historyEntries = (entries.data ?? []).filter((entry) => {
    const date = new Date(entry.recorded_at);
    return date.getFullYear() === history.start.getFullYear() && date.getMonth() === history.start.getMonth();
  });
  const points = (entries.data ?? []).filter((entry) => entry.numeric_value != null).slice(0, 14).reverse();
  const last = points[points.length - 1];
  const format = (value: number) => tracker.metric_type === "boolean" ? (value ? "Yes" : "No") : [value, tracker.unit].filter((part) => part != null).join(" ");
  return <Card i={i}>
    <div className="row sb wrap"><h3>{tracker.name}</h3><span className="pill">{tracker.frequency}</span></div>
    <span className="mute sm">{typeLabels[tracker.metric_type]}{tracker.target_value != null && ` · Target ${format(num(tracker.target_value))}`}</span>
    {entries.isLoading ? <Skeleton rows={2} /> : entries.isError ? <ErrorBox error={entries.error} retry={() => void entries.refetch()} /> : <>
      <div className="big" style={{ margin: "10px 0 4px" }}>{last ? format(num(last.numeric_value)) : "—"}</div>
      <div className="mono">{last ? `Last recorded ${shortDate(last.recorded_at)}` : "No entries yet"}</div>
      <div style={{ margin: "12px 0", color: "var(--acc)" }}>{points.length > 1
        ? <Spark values={points.map((entry) => num(entry.numeric_value))} labels={points.map((entry) => `${shortDate(entry.recorded_at)}, ${timeOf(entry.recorded_at)}`)}
            name={tracker.name} format={format} compare={tracker.metric_type !== "boolean"} details={points.map((entry) => entry.notes)} w={220} h={44} />
        : <span className="mute sm">Record two entries to see a trend.</span>}</div>
      {entries.data && entries.data.length > 0 && <details>
        <summary>Entry history</summary>
        <MonthNavigation month={history} context="tracker" />
        {historyEntries.length === 0 && <p className="sm mute">No entries this month.</p>}
        <ul>{historyEntries.map((entry) => <li key={entry.id} className="li row wrap">
          <span>{shortDate(entry.recorded_at)} · {timeOf(entry.recorded_at)}</span>
          {entry.notes && <p className="tracker-entry-note mute sm">{entry.notes}</p>}
          <span>{entry.numeric_value == null ? "—" : format(num(entry.numeric_value))}</span>
          <button type="button" className="btn sm" onClick={() => onEditEntry(entry)} aria-label={`Edit entry from ${shortDate(entry.recorded_at)} at ${timeOf(entry.recorded_at)}`}>Edit entry</button>
        </li>)}</ul>
      </details>}
    </>}
    <div className="row wrap" style={{ marginTop: 12 }}>
      <button className="btn sm pri" onClick={onRecord}>Record entry</button>
      <button className="btn sm" aria-label={`Edit ${tracker.name}`} onClick={() => onEdit(entries.isSuccess && entries.data.length === 0)}>Edit</button>
      <button className="btn sm ghost" aria-label={`Archive ${tracker.name}`} onClick={onArchive}>Archive</button>
    </div>
  </Card>;
}

type ClockState={mode:"stopwatch"|"countdown"|"manual";minutes:string;seconds:string;elapsed:number;started:number|null;reminder:boolean;notes:string};
const clockDefault:ClockState={mode:"stopwatch",minutes:"25",seconds:"0",elapsed:0,started:null,reminder:false,notes:""};
const timeDisplay=(seconds:number)=>{const n=Math.max(0,Math.floor(seconds));return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(i=>String(i).padStart(2,"0")).join(":");};
function DurationSession({tracker,busy,error,onClose,onSave}:{tracker:Tracker;busy:boolean;error:Error|null;onClose:()=>void;onSave:(value:number,notes:string)=>Promise<unknown>}){
  const key="dayloop:duration:"+ (firebaseAuth?.currentUser?.uid??"local")+":"+tracker.id;
  const [state,setState]=useState<ClockState>(()=>{try{return {...clockDefault,...JSON.parse(sessionStorage.getItem(key)??"{}")};}catch{return clockDefault;}});
  const [now,setNow]=useState(Date.now);
  const [reminded,setReminded]=useState(false);
  const submitting=useRef(false);
  const update=(v:Partial<ClockState>)=>setState(old=>({...old,...v}));
  const minutes=Number(state.minutes),seconds=Number(state.seconds);
  const validDuration=Number.isInteger(minutes)&&minutes>=0&&minutes<=1440&&Number.isInteger(seconds)&&seconds>=0&&seconds<=59;
  const target=validDuration?minutes*60+seconds:0;
  const elapsed=state.elapsed+(state.started===null?0:Math.max(0,(now-state.started)/1000));
  const value=state.mode==="manual"?target:state.mode==="countdown"?Math.min(elapsed,target):elapsed;
  const done=state.mode==="countdown"&&target>0&&elapsed>=target;
  const remaining=state.mode==="countdown"?Math.max(0,target-elapsed):value;
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(timer);},[]);
  useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify(state));}catch{}},[key,state]);
  useEffect(()=>{if(done&&state.started!==null){update({elapsed:target,started:null});if(state.reminder&&!nativeAlerts&&!reminded){setReminded(true);void showAlert("Timer complete",tracker.name,"duration:"+tracker.id).catch(()=>toast("Timer complete"));}}},[done,state.started]);
  async function schedule(at:number|null){try{await scheduleDurationReminder(tracker.id,tracker.name,at);}catch(e){toast(e instanceof Error?e.message:"Reminder unavailable","error");}}
  function pause(){update({elapsed:value,started:null});void schedule(null);}
  function reset(){update({elapsed:0,started:null});setReminded(false);void schedule(null);}
  function start(){if(state.mode==="countdown"&&target<=value)return;const started=Date.now();setNow(started);update({started});if(state.reminder&&state.mode==="countdown")void schedule(started+(target-state.elapsed)*1000);}
  const unit=(tracker.unit??"min").toLowerCase();
  const converted=["s","sec","second","seconds"].includes(unit)?value:["h","hr","hrs","hour","hours"].includes(unit)?value/3600:value/60;
  async function saveSession(){
    if(busy||submitting.current)return;
    submitting.current=true;
    pause();
    try {
      await onSave(Number(converted.toFixed(3)),state.notes);
      try { sessionStorage.removeItem(key); } catch { /* session storage may be blocked */ }
      void schedule(null);onClose();
    } catch { /* The draft and mutation error remain visible for a retry. */ }
    finally { submitting.current=false; }
  }
  return <Modal title={"Duration · "+tracker.name} onClose={()=>{if(!submitting.current)onClose();}}>
    <div className="duration-panel">
      <div className="habit-view-controls" role="group" aria-label="Duration mode">{(["stopwatch","countdown","manual"] as const).map(mode=><button className="btn sm" disabled={state.started!==null} aria-pressed={state.mode===mode} key={mode} onClick={()=>{reset();update({mode});}}>{mode[0].toUpperCase()+mode.slice(1)}</button>)}</div>
      {state.mode!=="stopwatch"&&<div className="fr"><label className="field">Minutes<input type="number" min="0" max="1440" disabled={state.started!==null||state.elapsed>0} value={state.minutes} onChange={e=>update({minutes:e.target.value})}/></label><label className="field">Seconds<input type="number" min="0" max="59" disabled={state.started!==null||state.elapsed>0} value={state.seconds} onChange={e=>update({seconds:e.target.value})}/></label></div>}
      {state.mode!=="stopwatch"&&!validDuration&&<p role="alert">Enter 0–1440 whole minutes and 0–59 whole seconds.</p>}
      <div className="duration-clock" aria-live="off">{timeDisplay(remaining)}</div>
      {state.mode==="countdown"&&<label className="row"><input type="checkbox" checked={state.reminder} disabled={state.started!==null} onChange={e=>update({reminder:e.target.checked})}/>Notify when countdown ends</label>}
      {state.mode!=="manual"&&<div className="row wrap"><button className="btn pri" disabled={done||(state.mode==="countdown"&&target<=0)} onClick={state.started===null?start:pause}>{state.started===null?(state.elapsed>0?"Resume":"Start"):"Pause"}</button><button className="btn" onClick={reset}>Reset</button></div>}
      <label className="field">Session note<textarea value={state.notes} onChange={e=>update({notes:e.target.value})}/></label>
      {error&&<p role="alert">{error.message}</p>}
      <div className="row sb"><span className="mute sm">Records {tracker.unit||"minutes"} in history.</span><button className="btn pri" disabled={busy||!Number.isFinite(value)||value<=0||(state.mode!=="stopwatch"&&!validDuration)} onClick={()=>void saveSession()}>Save session</button></div>
    </div>
  </Modal>;
}
export default function Trackers() {
  const trackers = useTrackers();
  const create = useCreateTracker();
  const update = useUpdateTracker();
  const archive = useArchiveTracker();
  const add = useAddTrackerEntry();
  const updateEntry = useUpdateTrackerEntry();
  const [isNew, closeNew, showNew] = useNewParam();
  const [editing, setEditing] = useWorkspaceState<{ tracker: Tracker; canChangeType: boolean } | null>("editing", null);
  const [archiving, setArchiving] = useState<Tracker | null>(null);
  const [recording, setRecording] = useWorkspaceState<Tracker | null>("recording", null);
  const [entry, setEntry] = useWorkspaceState<TrackerEntry | null>("entry", null);
  const list = trackers.data ?? [];
  const closeForm = () => { create.reset(); update.reset(); if (editing) setEditing(null); else closeNew(); };
  const closeArchive = () => { archive.reset(); setArchiving(null); };
  const closeRecord = () => { add.reset(); updateEntry.reset(); setRecording(null); setEntry(null); };
  const submit = (values: Record<string, string>) => {
    const data = {
      name: values.name.trim(), metric_type: values.metric_type ?? editing?.tracker.metric_type ?? "number",
      frequency: values.frequency || "daily", unit: values.unit?.trim() || (values.metric_type === "duration" ? "min" : null), target_value: values.target_value || null,
    };
    if (editing) update.mutate({ id: editing.tracker.id, ...data }, { onSuccess: closeForm });
    else create.mutate(data, { onSuccess: closeForm });
  };
  return <>
    <PageHead title="Trackers" sub="Weight, water, spending and other measurements"><button className="btn pri" onClick={showNew}><Plus className="ic" />New tracker</button></PageHead>
    {trackers.isLoading ? <Card><Skeleton rows={4} /></Card> : trackers.isError ? <ErrorBox error={trackers.error} retry={() => void trackers.refetch()} />
      : list.length === 0 ? <Card><Empty title="No trackers yet" hint="Create a tracker to start recording measurements." action={<button className="btn pri sm" onClick={showNew}>Create tracker</button>} /></Card>
      : <div className="pc">{list.map((tracker, i) => <TrackerCard key={tracker.id} tracker={tracker} i={i}
          onRecord={() => { setEntry(null); setRecording(tracker); }} onEditEntry={(item) => { setEntry(item); setRecording(tracker); }} onArchive={() => setArchiving(tracker)} onEdit={(canChangeType) => setEditing({ tracker, canChangeType })} />)}</div>}
    {(isNew || editing) && <FormModal title={editing ? "Edit tracker" : "New tracker"} submit={editing ? "Save changes" : "Create tracker"}
      fields={fields.filter(field => !editing || editing.canChangeType || field.name !== "metric_type")}
      initial={editing ? Object.fromEntries(fields.map(({ name }) => [name, String(editing.tracker[name as keyof Tracker] ?? "")])) : { metric_type:"number",frequency:"daily" }}
      busy={create.isPending || update.isPending} error={editing ? update.error : create.error} onClose={closeForm} onSubmit={submit} />}
    {archiving && <ConfirmModal title="Archive tracker?" body={`“${archiving.name}” will be removed from this list. Its existing entries will be retained.`}
      confirm="Archive" busy={archive.isPending} error={archive.error} onConfirm={() => archive.mutate(archiving.id, { onSuccess: closeArchive })} onClose={closeArchive} />}
    {recording?.metric_type==="duration"&&!entry&&<DurationSession tracker={recording} busy={add.isPending} error={add.error} onClose={closeRecord} onSave={(numeric_value,notes)=>add.mutateAsync({id:recording.id,numeric_value,notes})}/>}
    {recording && (recording.metric_type!=="duration"||entry) && <FormModal title={`${entry ? "Edit entry" : "Record"} · ${recording.name}`} submit={entry ? "Save changes" : "Record"} busy={add.isPending || updateEntry.isPending} error={entry ? updateEntry.error : add.error} onClose={closeRecord}
      initial={entry ? { value: String(entry.numeric_value ?? ""), notes: entry.notes } : undefined}
      fields={[recording.metric_type === "boolean" ? { name: "value", label: "Value", type: "select", options: [["1", "Yes"], ["0", "No"]] }
        : { name: "value", label: `Value${recording.unit ? ` (${recording.unit})` : ""}`, type: "number", min: recording.metric_type === "duration" ? 0 : undefined, step: "0.001", required: true },
        { name: "notes", label: "Note", type: "textarea" }]}
      onSubmit={(values) => {
        const data = { numeric_value: Number(values.value), notes: values.notes };
        if (entry) updateEntry.mutate({ trackerId: recording.id, entryId: entry.id, ...data }, { onSuccess: closeRecord });
        else add.mutate({ id: recording.id, ...data }, { onSuccess: closeRecord });
      }} />}
  </>;
}
