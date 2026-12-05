import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Activity, BarChart3, History, LogOut, RefreshCw, Trash2, Users, UserPlus, Search, Edit3, ChevronLeft, ChevronRight } from "lucide-react";
import { Logo } from "../components/Shell";
import { Modal } from "../components/ui";
import { AxisBars } from "../components/InteractiveCharts";
import { shortDate } from "../lib/format";
import { apiRequest, ApiRequestError } from "../lib/api";
import { firebaseAuth } from "../lib/firebase";
import { onAuthStateChanged } from "firebase/auth";
import "../styles/admin.css";

type Counts={users:number;active_sessions:number;tasks:number;habits:number;projects:number;notes:number;feedback:number};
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
async function adminFetch<T>(path:string,key:string,init:RequestInit={}):Promise<T>{
  await firebaseAuth?.authStateReady();
  const headers=new Headers(init.headers);
  headers.set("X-DayLoop-Admin-Key",key);
  try{return await apiRequest<T>("/admin"+path,{...init,headers});}catch(e){if(e instanceof ApiRequestError&&typeof e.details==="string")throw new Error(e.details);throw e;}
}
function MiniBars({points,field}:{points:Point[];field:"users"|"tasks"}){
  return <AxisBars labels={points.map(point=>shortDate(point.day))} values={points.map(point=>point[field]??0)}
    yLabel={field==="users"?"Users created":"Tasks created"} height={170}/>;
}
function MetricPair({created,removed,label}:{created:number;removed:number;label:string}){
  return <div className="activity-pair"><span><b>{created}</b><small>{label}</small></span><span><b>{removed}</b><small>{label==="Habits"||label==="Projects"?"archived":"deleted"}</small></span></div>;
}
export default function Admin(){
  const [adminKey,setAdminKey]=useState("");
  const activeOwner=useRef<string|null>(null);
  const [draft,setDraft]=useState("");
  const [error,setError]=useState("");
  const [overview,setOverview]=useState<Overview|null>(null);
  const [users,setUsers]=useState<UserRow[]>([]);
  const [feedback,setFeedback]=useState<Feedback[]>([]);
  const [audit,setAudit]=useState<Audit[]>([]);
  const [tab,setTab]=useState<"overview"|"users"|"feedback"|"audit">("overview");
  const [page,setPage]=useState(1),[total,setTotal]=useState(0);
  const [search,setSearch]=useState(""),[query,setQuery]=useState("");
  const [loading,setLoading]=useState(false),[working,setWorking]=useState(false);
  const [actionError,setActionError]=useState("");
  const [editor,setEditor]=useState<Editor|null>(null);
  const [removing,setRemoving]=useState<UserRow|null>(null);
  const [confirm,setConfirm]=useState("");
  const path=(p=page,q=query)=>"/users?limit=50&page="+p+"&search="+encodeURIComponent(q);
  async function load(key=adminKey){
    setError("");setLoading(true);
    try{
      const [o,u,f,a]=await Promise.all([adminFetch<Overview>("/overview",key),adminFetch<UsersPage>(path(),key),adminFetch<{items:Feedback[]}>("/feedback",key),adminFetch<{items:Audit[]}>("/audit",key)]);
      activeOwner.current=firebaseAuth?.currentUser?.uid??null;setOverview(o);setUsers(u.items);setTotal(u.total);setFeedback(f.items);setAudit(a.items);setAdminKey(key);
    }catch(reason){setError(reason instanceof Error?reason.message:"Admin access failed");setOverview(null);setAdminKey("");}
    finally{setLoading(false);}
  }
  useEffect(()=>{
    try{sessionStorage.removeItem("dayloop:admin-key")}catch{}
    if(!firebaseAuth)return;
    return onAuthStateChanged(firebaseAuth,user=>{
      if(activeOwner.current&&user?.uid!==activeOwner.current){
        activeOwner.current=null;setAdminKey("");setDraft("");setOverview(null);setUsers([]);setFeedback([]);setAudit([]);
      }
    });
  },[]);
  useEffect(()=>{
    if(!adminKey)return;
    let alive=true;setLoading(true);
    void adminFetch<UsersPage>(path(),adminKey).then(data=>{if(alive){setUsers(data.items);setTotal(data.total)}})
      .catch(reason=>{if(alive)setError(reason instanceof Error?reason.message:"Unable to load users.")})
      .finally(()=>{if(alive)setLoading(false)});
    return()=>{alive=false};
  },[page,query]);
  async function execute(work:()=>Promise<unknown>,close?:()=>void){
    if(working)return;
    setWorking(true);setActionError("");
    try{await work();close?.();await load();}
    catch(reason){setActionError(reason instanceof Error?reason.message:"Unable to save changes.")}
    finally{setWorking(false)}
  }
  const updateAccess=(user:UserRow)=>execute(()=>adminFetch("/users/"+user.id,adminKey,{method:"PATCH",body:JSON.stringify({admin_disabled:!user.admin_disabled})}));
  function saveEditor(){
    if(!editor)return;
    void execute(()=>adminFetch(editor.mode==="create"?"/users":"/users/"+editor.id,adminKey,{method:editor.mode==="create"?"POST":"PATCH",body:JSON.stringify({display_name:editor.name,role:editor.role,...(editor.mode==="create"?{email:editor.email}:{})})}),()=>setEditor(null));
  }
  if(!overview)return <main className="admin-login"><section><Logo light={false}/><div className="admin-login-copy"><div className="mono">DAYLOOP CONTROL</div><h1>Admin workspace</h1><p>Sign in to the verified administrator account, then use your separate admin key.</p></div>
    <form onSubmit={event=>{event.preventDefault();void load(draft)}}><label>Admin key<input type="password" required autoComplete="off" value={draft} onChange={e=>setDraft(e.target.value)}/></label>{error&&<p role="alert" className="err">{error}</p>}<button disabled={loading}>{loading?"Opening…":"Open admin"}</button></form><Link className="btn ghost" to="/">Back to DayLoop</Link></section></main>;
  const tabs=[["overview",BarChart3],["users",Users],["feedback",Activity],["audit",History]] as const;
  return <div className="admin-shell"><aside><div className="admin-brand"><Logo light={false}/><small>CONTROL CENTER</small></div>
    <nav aria-label="Admin navigation">{tabs.map(([name,Icon])=><button className={tab===name?"on":""} key={name} onClick={()=>setTab(name)}><Icon/>{name}</button>)}</nav>
    <button className="admin-logout" onClick={()=>{setAdminKey("");setDraft("");setOverview(null);setUsers([]);setFeedback([]);setAudit([])}}><LogOut/>Close admin</button></aside>
    <main><header><div><div className="mono">DAYLOOP / CONTROL CENTER</div><h1>{tab[0].toUpperCase()+tab.slice(1)}</h1></div><button className="admin-refresh" disabled={loading} onClick={()=>void load()}><RefreshCw/>{loading?"Loading…":"Refresh"}</button></header>
      {error&&<p role="alert" className="err">{error}</p>}{actionError&&!editor&&!removing&&<p role="alert" className="err">{actionError}</p>}
      {tab==="overview"&&<><div className="admin-stats">{Object.entries(overview.counts).map(([name,value])=><article key={name}><span>{name.replace(/_/g," ")}</span><b>{value}</b></article>)}</div><div className="admin-grid"><section><h2>User creation · 14 days</h2><MiniBars points={overview.user_creations} field="users"/></section><section><h2>Task creation · 14 days</h2><MiniBars points={overview.task_creations} field="tasks"/></section></div></>}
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
      {tab==="feedback"&&<div className="admin-feedback">{feedback.map(item=><article key={item.id}><div><b>Feedback</b><small>{new Date(item.created_at).toLocaleString()} · {item.page}</small></div><p>{item.message}</p><button disabled={working} aria-label="Delete feedback" onClick={()=>void execute(()=>adminFetch("/feedback/"+item.id,adminKey,{method:"DELETE"}))}><Trash2/></button></article>)}{!feedback.length&&<p className="admin-empty">No feedback yet.</p>}</div>}
      {tab==="audit"&&<div className="audit-list">{audit.map(item=><article key={item.id}><time>{new Date(item.created_at).toLocaleString()}</time><b>{item.action} · {item.target_type}</b><small>{users.find(user=>user.id===item.target_id)?.display_name||"Account or system action"}</small></article>)}{!audit.length&&<p className="admin-empty">No admin actions yet.</p>}</div>}
    </main>
    {editor&&<Modal title={editor.mode==="create"?"Create workspace account":"Edit workspace account"} onClose={()=>{if(!working)setEditor(null)}}><form className="admin-editor" onSubmit={event=>{event.preventDefault();saveEditor()}}>
      <label className="field">Display name<input required maxLength={80} value={editor.name} onChange={e=>setEditor({...editor,name:e.target.value})}/></label>
      <label className="field">Email<input type="email" required disabled={editor.mode==="edit"} value={editor.email} onChange={e=>setEditor({...editor,email:e.target.value})}/></label>
      <label className="field">Profile role<select value={editor.role} onChange={e=>setEditor({...editor,role:e.target.value})}>{roles.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      {editor.mode==="create"&&<p className="mute sm">The new member sets their own password through the standard password reset or signs in using their Google identity. No password is shared with the administrator.</p>}
      {actionError&&<p role="alert" className="err">{actionError}</p>}<button className="btn pri" disabled={working}>{working?"Saving…":editor.mode==="create"?"Create account":"Save changes"}</button>
    </form></Modal>}
    {removing&&<Modal title="Permanently delete account" onClose={()=>{if(!working)setRemoving(null)}}><form className="admin-editor" onSubmit={event=>{event.preventDefault();void execute(()=>adminFetch("/users/"+removing.id,adminKey,{method:"DELETE",body:JSON.stringify({confirmation:confirm,email:removing.email})}),()=>setRemoving(null))}}>
      <p><b>{userLabel(removing)}</b> · {removing.email}</p><p className="mute">This permanently removes the selected account and its workspace. A recent sign-in is required; other members are not affected.</p>
      <label className="field">Type DELETE<input value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="off"/></label>{actionError&&<p className="err" role="alert">{actionError}</p>}
      <button className="btn bad" disabled={working||confirm!=="DELETE"}>{working?"Requesting…":"Permanently delete"}</button>
    </form></Modal>}
  </div>;
}
