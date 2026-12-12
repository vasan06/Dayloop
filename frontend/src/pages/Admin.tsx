import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, BarChart3, History, LogOut, RefreshCw, Trash2, Users, UserPlus, Search, Edit3, ChevronLeft, ChevronRight, Cloud, ShieldCheck, CheckSquare, BookOpen, CalendarClock, FolderKanban, MessageSquare, Repeat } from "lucide-react";
import { Logo } from "../components/Shell";
import { Modal } from "../components/ui";
import AdminDriveIntegration, { type DriveReadiness } from "../components/AdminDriveIntegration";
import { AxisBars } from "../components/InteractiveCharts";
import { shortDate } from "../lib/format";
import { apiRequest, ApiRequestError } from "../lib/api";
import { firebaseAuth } from "../lib/firebase";
import { onAuthStateChanged } from "firebase/auth";
import "../styles/admin.css";

type Counts={users:number;active_sessions:number;tasks:number;habits:number;projects:number;notes:number;feedback:number};
const metrics = [
  ["users", "Workspace users", Users],
  ["active_sessions", "Active sessions", CalendarClock],
  ["tasks", "Tasks", CheckSquare],
  ["habits", "Habits", Repeat],
  ["projects", "Projects", FolderKanban],
  ["notes", "Notes", BookOpen],
  ["feedback", "Feedback", MessageSquare],
] as const;
const sections = [
  ["overview", "Overview", "Workspace activity and usage at a glance.", BarChart3],
  ["users", "Users", "Manage member access, roles, and activity.", Users],
  ["feedback", "Feedback", "Review feedback received from the workspace.", Activity],
  ["audit", "Audit", "Recent actions taken from the admin workspace.", History],
  ["integrations", "Integrations", "Manage server readiness for optional DayLoop features.", Cloud],
] as const;

type Point={day:string;users?:number;tasks?:number};
type Overview={counts:Counts;user_creations:Point[];task_creations:Point[]};
type UserRow={
  id:string;display_name:string|null;username:string|null;email:string|null;role:string|null;age:number|null;timezone:string;is_owner:boolean;
  created_at:string;last_seen_at:string|null;admin_disabled:boolean;
  tasks_created:number;tasks_deleted:number;tasks_completed:number;habits_created:number;habits_archived:number;
  projects_created:number;projects_archived:number;notes_created:number;notes_deleted:number;events_created:number;feedback_count:number;
};
type UsersPage={items:UserRow[];total:number;page:number;limit:number};
type Feedback={id:string;message:string;page:string;created_at:string};
type Audit={id:string;action:string;target_type:string;target_id:string|null;created_at:string};
type Editor={mode:"create"|"edit";id?:string;name:string;email:string;role:string};
const roles=[["school_student","School student"],["student","Student"],["working","Working professional"],["freelancer","Freelancer"],["entrepreneur","Entrepreneur"],["organization","Organization"],["educator","Educator"],["other","Other"]];
const userLabel=(user:UserRow)=>user.display_name||user.username||user.email||"Unnamed account";
const emptyEditor:Editor={mode:"create",name:"",email:"",role:"other"};
async function adminFetch<T>(path:string,init:RequestInit={}):Promise<T>{
  await firebaseAuth?.authStateReady();
  try{return await apiRequest<T>("/admin"+path,init);}catch(e){if(e instanceof ApiRequestError&&typeof e.details==="string")throw new Error(e.details);throw e;}
}
function MiniBars({points,field}:{points:Point[];field:"users"|"tasks"}){
  return <AxisBars labels={points.map(point=>shortDate(point.day))} values={points.map(point=>point[field]??0)}
    yLabel={field==="users"?"Users created":"Tasks created"} height={170}/>;
}
function MetricPair({created,removed,label}:{created:number;removed:number;label:string}){
  return <div className="activity-pair"><span><b>{created}</b><small>{label}</small></span><span><b>{removed}</b><small>{label==="Habits"||label==="Projects"?"archived":"deleted"}</small></span></div>;
}
export default function Admin(){
  const navigate=useNavigate();
  const [authorized,setAuthorized]=useState(false);
  const activeOwner=useRef<string|null>(null);
  const [error,setError]=useState("");
  const [overview,setOverview]=useState<Overview|null>(null);
  const [users,setUsers]=useState<UserRow[]>([]);
  const [feedback,setFeedback]=useState<Feedback[]>([]);
  const [audit,setAudit]=useState<Audit[]>([]);
  const [tab,setTab]=useState<(typeof sections)[number][0]>("overview");
  const [page,setPage]=useState(1),[total,setTotal]=useState(0);
  const [search,setSearch]=useState(""),[query,setQuery]=useState("");
  const [loading,setLoading]=useState(false),[working,setWorking]=useState(false);
  const [actionError,setActionError]=useState("");
  const actionPending=useRef(false);
  const [editor,setEditor]=useState<Editor|null>(null);
  const [removing,setRemoving]=useState<UserRow|null>(null);
  const [confirm,setConfirm]=useState("");
  const path=(p=page,q=query)=>"/users?limit=50&page="+p+"&search="+encodeURIComponent(q);
  async function load(){
    setError("");setLoading(true);
    try{
      const [o,u,f,a]=await Promise.all([adminFetch<Overview>("/overview"),adminFetch<UsersPage>(path()),adminFetch<{items:Feedback[]}>("/feedback"),adminFetch<{items:Audit[]}>("/audit")]);
      activeOwner.current=firebaseAuth?.currentUser?.uid??null;setOverview(o);setUsers(u.items);setTotal(u.total);setFeedback(f.items);setAudit(a.items);setAuthorized(true);
    }catch(reason){setError(reason instanceof Error?reason.message:"Admin access failed");setOverview(null);setAuthorized(false);setUsers([]);setFeedback([]);setAudit([]);}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    try{sessionStorage.removeItem("dayloop:admin-key")}catch{}
    void load();
    if(!firebaseAuth)return;
    return onAuthStateChanged(firebaseAuth,user=>{
      if(activeOwner.current&&user?.uid!==activeOwner.current){
        activeOwner.current=null;setAuthorized(false);setOverview(null);setUsers([]);setFeedback([]);setAudit([]);
      }
    });
  },[]);
  useEffect(()=>{
    if(!authorized)return;
    let alive=true;setLoading(true);
    void adminFetch<UsersPage>(path()).then(data=>{if(alive){setUsers(data.items);setTotal(data.total)}})
      .catch(reason=>{if(alive)setError(reason instanceof Error?reason.message:"Unable to load users.")})
      .finally(()=>{if(alive)setLoading(false)});
    return()=>{alive=false};
  },[page,query]);
  async function execute(work:()=>Promise<unknown>,close?:()=>void){
    if(actionPending.current)return;
    actionPending.current=true;setWorking(true);setActionError("");
    try{await work();close?.();await load();}
    catch(reason){setActionError(reason instanceof Error?reason.message:"Unable to save changes.")}
    finally{actionPending.current=false;setWorking(false)}
  }
  const updateAccess=(user:UserRow)=>execute(()=>adminFetch("/users/"+user.id,{method:"PATCH",body:JSON.stringify({admin_disabled:!user.admin_disabled})}));
  function saveEditor(){
    if(!editor)return;
    void execute(()=>adminFetch(editor.mode==="create"?"/users":"/users/"+editor.id,{method:editor.mode==="create"?"POST":"PATCH",body:JSON.stringify({display_name:editor.name,role:editor.role,...(editor.mode==="create"?{email:editor.email}:{})})}),()=>setEditor(null));
  }
  if(!overview)return <main className="admin-login"><section><Logo light={false}/><div className="admin-login-copy"><div className="mono">DAYLOOP CONTROL</div><h1>Admin workspace</h1><p>{loading?"Verifying your signed-in account…":"Administrator access is restricted to the verified owner."}</p></div>{error&&<p role="alert" className="err">{error}</p>}{!loading&&error&&<button className="btn" onClick={()=>void load()}>Retry</button>}<Link className="btn ghost" to="/settings">Back to DayLoop</Link></section></main>;
  const section = sections.find(([id]) => id === tab) ?? sections[0];
  return <div className="admin-shell"><aside className="admin-sidebar"><div className="admin-brand"><Logo light={false}/><small>CONTROL CENTER</small></div>
    <nav aria-label="Admin navigation">{sections.map(([id,label,,Icon])=><button type="button" className={tab===id?"on":""} aria-current={tab===id?"page":undefined} key={id} onClick={()=>setTab(id)}><Icon aria-hidden="true"/><span>{label}</span></button>)}</nav>
    <button className="admin-logout" onClick={()=>navigate("/settings",{replace:true})}><LogOut/>Close admin</button></aside>
    <main><header className="admin-page-header">
      <div><div className="admin-eyebrow"><ShieldCheck aria-hidden="true"/> Owner workspace</div><h1>{section[1]}</h1><p>{section[2]}</p></div>
      {tab!=="integrations"&&<button className="admin-refresh" disabled={loading} onClick={()=>void load()}><RefreshCw aria-hidden="true"/>{loading?"Loading…":"Refresh"}</button>}
    </header>
      {error&&<p role="alert" className="err">{error}</p>}{actionError&&!editor&&!removing&&<p role="alert" className="err">{actionError}</p>}
      {tab==="overview"&&<>
        <div className="admin-stats">{metrics.map(([key,label,Icon])=><article key={key}>
          <span className="admin-feature-icon" aria-hidden="true"><Icon/></span><div><span>{label}</span><b>{overview.counts[key] ?? 0}</b></div>
        </article>)}</div>
        <div className="admin-grid">
          <section><p className="admin-eyebrow">Last 14 days</p><h2>User creation</h2><MiniBars points={overview.user_creations} field="users"/></section>
          <section><p className="admin-eyebrow">Last 14 days</p><h2>Task creation</h2><MiniBars points={overview.task_creations} field="tasks"/></section>
        </div>
        <button type="button" className="admin-overview-link" onClick={() => setTab("integrations")}>
          <span className="admin-feature-icon"><Cloud aria-hidden="true"/></span><span><b>Google Drive setup</b><small>Check the API credentials and view provisioning steps.</small></span><ChevronRight aria-hidden="true"/>
        </button>
      </>}
      {tab==="integrations"&&<AdminDriveIntegration fetchStatus={(signal) => adminFetch<DriveReadiness>("/integrations/drive", {signal,cache:"no-store"})}/>}
      {tab==="users"&&<>
        <section className="admin-user-toolbar"><div><h2>Workspace members</h2><p>{total} accounts · Names, roles and activity</p></div><button className="admin-primary" onClick={()=>{setActionError("");setEditor({...emptyEditor})}}><UserPlus size={17}/>Create user</button>
        <form onSubmit={event=>{event.preventDefault();setPage(1);setQuery(search.trim())}}><label className="admin-search"><Search size={18}/><input aria-label="Search users" placeholder="Name, username or email" value={search} onChange={event=>setSearch(event.target.value)}/></label><button className="admin-refresh">Search</button></form></section>
        <div className="user-activity-list">{users.map(user=><article key={user.id} className="user-activity-card">
          <div className="user-activity-head"><div className="admin-member-identity"><span className="admin-avatar">{userLabel(user).slice(0,1).toUpperCase()}</span><div><b>{userLabel(user)}</b><small>{user.email||"No email address"}{user.username?" · @"+user.username:""}</small><small>{roles.find(([value])=>value===user.role)?.[1]||"Role not set"} · {user.timezone||"Timezone not set"}</small></div></div><span className={"admin-status "+(user.is_owner?"owner":user.admin_disabled?"disabled":"active")}>{user.is_owner?"Owner":user.admin_disabled?"Disabled":"Active"}</span></div>
          <div className="admin-member-meta"><span>Joined <b>{shortDate(user.created_at)}</b></span><span>Last active <b>{user.last_seen_at?new Date(user.last_seen_at).toLocaleString():"Not yet"}</b></span>{user.age!=null&&<span>Age <b>{user.age}</b></span>}</div>
          <div className="user-activity-metrics"><MetricPair created={user.tasks_created} removed={user.tasks_deleted} label="Tasks"/><MetricPair created={user.habits_created} removed={user.habits_archived} label="Habits"/><MetricPair created={user.projects_created} removed={user.projects_archived} label="Projects"/><MetricPair created={user.notes_created} removed={user.notes_deleted} label="Notes"/></div>
          <div className="admin-member-meta"><span>Completed tasks <b>{user.tasks_completed??0}</b></span><span>Events <b>{user.events_created??0}</b></span><span>Feedback <b>{user.feedback_count??0}</b></span></div>
          {!user.is_owner&&<div className="admin-member-actions">
            <button className="admin-refresh" disabled={working} onClick={()=>{setActionError("");setEditor({mode:"edit",id:user.id,name:user.display_name||user.username||"",email:user.email||"",role:user.role||"other"})}}><Edit3 size={15}/>Edit</button>
            <button className={user.admin_disabled?"admin-enable":"admin-disable"} disabled={working} onClick={()=>void updateAccess(user)}>{user.admin_disabled?"Enable":"Disable"}</button>
            <button className="admin-disable" disabled={working||!user.email} onClick={()=>{setRemoving(user);setConfirm("");setActionError("")}}><Trash2 size={15}/>Delete</button>
          </div>}
        </article>)}</div>
        {!users.length&&!loading&&<p className="admin-empty">No matching workspace members.</p>}
        <div className="admin-pagination"><button className="admin-refresh" disabled={loading||page<=1} onClick={()=>setPage(p=>p-1)}><ChevronLeft/>Previous</button><span>Page {page} of {Math.max(1,Math.ceil(total/50))}</span><button className="admin-refresh" disabled={loading||page*50>=total} onClick={()=>setPage(p=>p+1)}>Next<ChevronRight/></button></div>
      </>}
      {tab==="feedback"&&<div className="admin-feedback">{feedback.map(item=><article key={item.id}><div><b>Feedback</b><small>{new Date(item.created_at).toLocaleString()} · {item.page}</small></div><p>{item.message}</p><button disabled={working} aria-label="Delete feedback" onClick={()=>void execute(()=>adminFetch("/feedback/"+item.id,{method:"DELETE"}))}><Trash2/></button></article>)}{!feedback.length&&<p className="admin-empty">No feedback yet.</p>}</div>}
      {tab==="audit"&&<div className="audit-list">{audit.map(item=><article key={item.id}><time>{new Date(item.created_at).toLocaleString()}</time><b>{item.action} · {item.target_type}</b><small>{users.find(user=>user.id===item.target_id)?.display_name||"Account or system action"}</small></article>)}{!audit.length&&<p className="admin-empty">No admin actions yet.</p>}</div>}
    </main>
    {editor&&<Modal title={editor.mode==="create"?"Create workspace account":"Edit workspace account"} onClose={()=>{if(!working)setEditor(null)}}><form className="admin-editor" onSubmit={event=>{event.preventDefault();saveEditor()}}>
      <label className="field">Display name<input required maxLength={80} value={editor.name} onChange={e=>setEditor({...editor,name:e.target.value})}/></label>
      <label className="field">Email<input type="email" required disabled={editor.mode==="edit"} value={editor.email} onChange={e=>setEditor({...editor,email:e.target.value})}/></label>
      <label className="field">Profile role<select value={editor.role} onChange={e=>setEditor({...editor,role:e.target.value})}>{roles.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      {editor.mode==="create"&&<p className="mute sm">The new member sets their own password through the standard password reset or signs in using their Google identity. No password is shared with the administrator.</p>}
      {actionError&&<p role="alert" className="err">{actionError}</p>}<button className="btn pri" disabled={working}>{working?"Saving…":editor.mode==="create"?"Create account":"Save changes"}</button>
    </form></Modal>}
    {removing&&<Modal title="Permanently delete account" onClose={()=>{if(!working)setRemoving(null)}}><form className="admin-editor" onSubmit={event=>{event.preventDefault();void execute(()=>adminFetch("/users/"+removing.id,{method:"DELETE",body:JSON.stringify({confirmation:confirm,email:removing.email})}),()=>setRemoving(null))}}>
      <p><b>{userLabel(removing)}</b> · {removing.email}</p><p className="mute">This permanently removes the selected account and its workspace. A recent sign-in is required; other members are not affected.</p>
      <label className="field">Type DELETE<input value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="off"/></label>{actionError&&<p className="err" role="alert">{actionError}</p>}
      <button className="btn bad" disabled={working||confirm!=="DELETE"}>{working?"Requesting…":"Permanently delete"}</button>
    </form></Modal>}
  </div>;
}
