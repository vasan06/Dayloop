import { useMemo, useState } from "react";
import { ChevronDown, Flame, BookOpen, Dumbbell, Droplets, Moon, Heart, Brain, Footprints, Coffee, Target, Music, Code, Leaf } from "lucide-react";

import { AxisBars } from "./InteractiveCharts";

type Event = { habit_id: string | null; event_type: string; event_date: string; streak_length?: number; reason?: string };
type Habit = { habit_id: string; name: string; current: number; start?: string | null; last_update?: string; best?: number; created_day?: string; schedule_type?: string; weekdays?: number[]; color?: string | null; active_today?: boolean; today_status?: string | null };
type Status = "completed" | "failed" | "missed" | "skipped" | "unscheduled" | "future" | "pending";
const completed = (event: Event) => ["started","continued","resumed","completed"].includes(event.event_type);
const step = (day: string, n: number) => new Date(Date.parse(day+"T00:00:00Z")+n*86400000).toISOString().slice(0,10);
const fmt = (day: string) => new Date(day+"T00:00:00Z").toLocaleDateString(undefined,{day:"numeric",month:"short",timeZone:"UTC"});
const iso = () => new Date().toLocaleDateString("en-CA",{timeZone:"Asia/Kolkata"});
const habitIcons = [Target, BookOpen, Dumbbell, Droplets, Moon, Heart, Brain, Footprints, Coffee, Music, Code, Leaf];
function habitIcon(name:string,id:string) {
  const words=name.toLowerCase();
  if(/read|book|study/.test(words)) return BookOpen;
  if(/gym|workout|exercise|lift/.test(words)) return Dumbbell;
  if(/water|drink/.test(words)) return Droplets;
  if(/sleep/.test(words)) return Moon;
  if(/walk|run|steps/.test(words)) return Footprints;
  if(/code|program/.test(words)) return Code;
  if(/meditat|mind/.test(words)) return Brain;
  return habitIcons[Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0)%habitIcons.length];
}
const marks: Record<Status,string> = {completed:"\u2713",failed:"\u00d7",missed:"\u25cb",skipped:"/",unscheduled:"",future:"",pending:"\u00b7"};
const labels: Record<Status,string> = {completed:"Completed",failed:"Failed",missed:"Missed",skipped:"Skipped",unscheduled:"Not scheduled",future:"Future",pending:"Pending today"};
function status(habit: Habit, day: string, today: string, entry?: Event): Status {
  if(day>today) return "future";
  if(entry) return completed(entry) ? "completed" : entry.event_type==="skipped" ? "skipped" : entry.event_type==="failed" ? "failed" : "missed";
  if(habit.created_day && day<habit.created_day) return "unscheduled";
  if(!habit.created_day) return "unscheduled";
  if(habit.schedule_type!=="daily" && !(habit.weekdays??[]).includes((new Date(day+"T00:00:00Z").getUTCDay()+6)%7)) return "unscheduled";
  return day===today?"pending":"missed";
}
function runs(events: Event[]) {
  const result: {days:string[];broken?:string}[]=[];
  let current: string[]=[];
  for(const e of [...events].sort((a,b)=>a.event_date.localeCompare(b.event_date))){
    if(completed(e)){if(!current.includes(e.event_date))current.push(e.event_date);}
    else if(e.event_type!=="skipped" && current.length){result.push({days:current,broken:e.event_date});current=[];}
  }
  if(current.length)result.push({days:current});
  return result;
}
function History({habit,events,today}:{habit:Habit;events:Event[];today:string}){
  const [period,setPeriod]=useState<"30"|"90"|"all">("30");
  const [selected,setSelected]=useState<string|null>(null);
  const byDate=useMemo(()=>new Map(events.map(e=>[e.event_date,e])),[events]);
  const streaks=useMemo(()=>runs(events),[events]);
  const best=streaks.reduce<typeof streaks[number]|undefined>((a,b)=>!a||b.days.length>a.days.length?b:a,undefined);
  const current=streaks[streaks.length-1];
  const bestDays=new Set(best?.days??[]);
  const currentDays=new Set(current&&!current.broken?current.days:[]);
  const start=period==="all"?(habit.created_day??events.map(e=>e.event_date).sort()[0]??today):step(today,1-Number(period));
  const days:string[]=[];
  for(let d=start;d<=today;d=step(d,1))days.push(d);
  const months=new Map<string,string[]>();
  for(const d of days){const k=d.slice(0,7);months.set(k,[...(months.get(k)??[]),d]);}
  const renderDays=(values:string[])=> <div className="streak-day-grid">{["M","T","W","T","F","S","S"].map((day,i)=><span key={"weekday"+i} className="streak-weekday" aria-hidden="true">{day}</span>)}{values.map((d,i)=>{
    const state=status(habit,d,today,byDate.get(d));
    return <button type="button" key={d} className={`streak-day state-${state} ${currentDays.has(d)?"is-current":""} ${bestDays.has(d)?"is-best":""}`} aria-label={fmt(d)+": "+labels[state]+(bestDays.has(d)?", best run":"")} aria-pressed={selected===d} style={i===0?{gridColumnStart:(new Date(d+"T00:00:00Z").getUTCDay()+6)%7+1}:undefined} title={fmt(d)+": "+labels[state]} onClick={()=>setSelected(d)}>
      <span className="sr-only">{fmt(d)}: {labels[state]}</span>
    </button>;
  })}</div>;
  return <section className="streak-expanded" aria-label={habit.name+" history"}>
    <div className="streak-period" role="group" aria-label="History period">{(["30","90","all"] as const).map(p=><button key={p} aria-pressed={period===p} onClick={()=>{setPeriod(p);setSelected(null);}}>{p==="all"?"All":p+" days"}</button>)}</div>
    {[...months].reverse().map(([month,values])=><details key={period+":"+month} className="streak-month" open={period!=="all"}><summary>{new Date(month+"-01T00:00:00Z").toLocaleDateString(undefined,{month:"long",year:"numeric",timeZone:"UTC"})}</summary>{renderDays(values)}</details>)}
    {selected&&<div role="status" className="streak-day-detail"><b>{fmt(selected)} - {labels[status(habit,selected,today,byDate.get(selected))]}</b>{byDate.get(selected)?.reason&&<p>{byDate.get(selected)?.reason}</p>}</div>}
    <div className="streak-legend">{(["completed","failed","skipped","pending"] as Status[]).map(s=><span key={s}><i className={"state-"+s}/>{labels[s]}</span>)}</div>
  </section>;
}
export default function StreakTimeline({events,habits,combined,longest,today}:{events:Event[];habits:Habit[];combined:number;longest:number;today?:string}){
  const [expanded,setExpanded]=useState<string|null>(null);
  const [view,setView]=useState<"list"|"matrix">(()=>localStorage.getItem("dayloop:streak-view")==="matrix"?"matrix":"list");
  const dates=Array.from({length:14},(_,i)=>step(today??iso(),i-13));
  const entriesByDate=new Map<string,Set<string>>();
  for(const e of events) if(e.habit_id&&completed(e)){if(!entriesByDate.has(e.event_date))entriesByDate.set(e.event_date,new Set());entriesByDate.get(e.event_date)!.add(e.habit_id);}
  return <section className="streak-overview" aria-label="Streak overview">
    <div className="streak-stat-row"><div><small>Combined streak</small><strong>{combined}</strong><small>days</small></div><div><small>Longest streak</small><strong>{longest}</strong><small>days</small></div><div><small>Active today</small><strong>{habits.filter(h=>h.active_today).length}</strong><small>habits</small></div></div>
    <p className="mute sm">Rest days and skips preserve a run without increasing its count.</p>
    {!habits.length&&<p className="mute">Create a habit to start a streak.</p>}
    {habits.length>0&&<section className="streak-combined-chart"><h3>Combined habit activity</h3><AxisBars labels={dates.map(fmt)} values={dates.map(day=>entriesByDate.get(day)?.size??0)} yLabel="Habits completed" height={170}/></section>}
    <div className="habit-view-controls" role="group" aria-label="Streak layout">{(["list","matrix"] as const).map(mode=><button className="btn sm" key={mode} aria-pressed={view===mode} onClick={()=>{setView(mode);localStorage.setItem("dayloop:streak-view",mode);}}>{mode==="list"?"List":"Matrix"}</button>)}</div>
    <div className={"streak-layout-"+view}>{habits.map(h=>{const Icon=habitIcon(h.name,h.habit_id);return <div className="streak-overview-item" key={h.habit_id}>
      <button className="streak-overview-row" aria-expanded={expanded===h.habit_id} onClick={()=>setExpanded(expanded===h.habit_id?null:h.habit_id)}><span className="streak-habit-icon"><Icon size={18}/></span><b>{h.name}</b><span className="streak-count"><strong><Flame size={16}/>{h.current}</strong><small>Best {h.best??Math.max(h.current,...runs(events.filter(e=>e.habit_id===h.habit_id)).map(r=>r.days.length))}</small></span><ChevronDown size={16}/></button>
      {expanded===h.habit_id&&<History key={h.habit_id} habit={h} events={events.filter(e=>e.habit_id===h.habit_id)} today={h.last_update??today??iso()}/>}
    </div>})}</div>
  </section>;
}
