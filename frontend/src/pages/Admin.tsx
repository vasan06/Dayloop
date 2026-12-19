import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, BarChart3, History, LogOut, RefreshCw, Trash2, Users, UserPlus, Search, Edit3, ChevronLeft, ChevronRight, CheckSquare, BookOpen, CalendarClock, FolderKanban, MessageSquare, Repeat, Menu, SlidersHorizontal } from "lucide-react";
import { Logo } from "../components/Shell";
import { Modal } from "../components/ui";
import AdminMemberRecords from "../components/AdminMemberRecords";
import { AxisBars } from "../components/InteractiveCharts";
import { shortDate } from "../lib/format";
import { apiRequest, ApiRequestError } from "../lib/api";
import { firebaseAuth } from "../lib/firebase";
import { onAuthStateChanged } from "firebase/auth";
import "../styles/admin.css";

type Counts={users:number;active_sessions:number;tasks:number;habits:number;projects:number;notes:number;feedback:number};
const metrics = [
  ["users", "Workspace users", Users],
  ["active_sessions", "Active in last 15 min", CalendarClock],
  ["tasks", "Tasks", CheckSquare],
  ["habits", "Habits", Repeat],
  ["projects", "Projects", FolderKanban],
  ["notes", "Notes", BookOpen],
  ["feedback", "Feedback", MessageSquare],
] as const;
const sections = [
  ["users", "Users", "Find a member and open their workspace.", Users],
  ["overview", "Overview", "Workspace activity and usage at a glance.", BarChart3],
  ["feedback", "Feedback", "Review feedback received from the workspace.", Activity],
  ["audit", "Audit", "Recent actions taken from the admin workspace.", History],
] as const;

type Point={day:string;users?:number;tasks?:number;changes?:number};
type Overview={counts:Counts;user_creations:Point[];task_creations:Point[];activity?:Point[];recent?:{entity:string;count:number}[];generated_at?:string};
type UserRow={
  id:string;display_name:string|null;username:string|null;email:string|null;role:string|null;age:number|null;timezone:string;is_owner:boolean;
  created_at:string;last_seen_at:string|null;admin_disabled:boolean;
  tasks_created:number;tasks_deleted:number;tasks_completed:number;habits_created:number;habits_archived:number;
  projects_created:number;projects_archived:number;notes_created:number;notes_deleted:number;events_created:number;feedback_count:number;
};
type UsersPage={items:UserRow[];total:number;page:number;limit:number};
type Feedback={id:string;message:string;page:string;created_at:string};
type Audit={id:string;action:string;target_type:string;reason_code?:string;created_at:string};
type ResultPage<T>={items:T[];total:number};
const activityNames:Record<string,string>={tasks:"Tasks",habits:"Habits",habit_entries:"Habit check-ins",note_pages:"Notes",tracker_definitions:"Trackers",tracker_entries:"Tracker entries"};
type Editor={mode:"create"|"edit";id?:string;name:string;email:string;role:string};
const roles=[["school_student","School student"],["student","Student"],["working","Working professional"],["freelancer","Freelancer"],["entrepreneur","Entrepreneur"],["organization","Organization"],["educator","Educator"],["other","Other"]];
const userLabel=(user:UserRow)=>user.display_name||user.username||user.email||"Unnamed account";
const emptyEditor:Editor={mode:"create",name:"",email:"",role:"other"};
async function adminFetch<T>(path:string,init:RequestInit={}):Promise<T>{
  await firebaseAuth?.authStateReady();
  try{return await apiRequest<T>("/admin"+path,init);}catch(e){if(e instanceof ApiRequestError&&typeof e.details==="string")throw new Error(e.details);throw e;}
}
function MiniBars({points,field}:{points:Point[];field:"users"|"tasks"|"changes"}){
  return <AxisBars labels={points.map(point=>shortDate(point.day))} values={points.map(point=>point[field]??0)}
    yLabel={field==="users"?"Users created":field==="tasks"?"Tasks created":"Workspace changes"} height={170}/>;
}
function MemberStatus({user}:{user:UserRow}) {
  const status = user.is_owner ? "Owner" : user.admin_disabled ? "Disabled" : "Active";
  return <span className={"admin-status "+status.toLowerCase()}>{status}</span>;
}
export default function Admin(){
  const navigate=useNavigate();
  const [authorized,setAuthorized]=useState(false);
  const activeOwner=useRef<string|null>(null);
  const [error,setError]=useState("");
  const [overview,setOverview]=useState<Overview|null>(null);
  const [users,setUsers]=useState<UserRow[]>([]);
  const [feedback,setFeedback]=useState<Feedback[]>([]);
  const [menuOpen,setMenuOpen]=useState(false),[filtersOpen,setFiltersOpen]=useState(false);
  const menuToggle=useRef<HTMLButtonElement>(null);
  const sectionNav=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!menuOpen)return;
    const dismissOutside=(event:PointerEvent)=>{
      if(!(event.target instanceof Node)||menuToggle.current?.contains(event.target)||sectionNav.current?.contains(event.target))return;
      setMenuOpen(false);
    };
    const dismissWithEscape=(event:KeyboardEvent)=>{
      if(event.key!=="Escape"||!menuToggle.current?.getClientRects().length)return;
      event.preventDefault();
      setMenuOpen(false);
      menuToggle.current.focus();
    };
    document.addEventListener("pointerdown",dismissOutside);
    document.addEventListener("keydown",dismissWithEscape);
    return()=>{
      document.removeEventListener("pointerdown",dismissOutside);
      document.removeEventListener("keydown",dismissWithEscape);
    };
  },[menuOpen]);
  const [audit,setAudit]=useState<Audit[]>([]);
  const [tab,setTab]=useState<(typeof sections)[number][0]>("users");
  const [page,setPage]=useState(1),[total,setTotal]=useState(0);
  const [search,setSearch]=useState(""),[query,setQuery]=useState("");
  const [loading,setLoading]=useState(false),[working,setWorking]=useState(false);
  const [actionError,setActionError]=useState("");
  const actionPending=useRef(false);
  const [editor,setEditor]=useState<Editor|null>(null);
  const [removing,setRemoving]=useState<UserRow|null>(null);
  const [confirm,setConfirm]=useState("");
  const [userStatus,setUserStatus]=useState("all"),[auditRange,setAuditRange]=useState(""),[auditAction,setAuditAction]=useState("all");
  const [feedbackRange,setFeedbackRange]=useState(""),[feedbackSearch,setFeedbackSearch]=useState(""),[feedbackSource,setFeedbackSource]=useState("");
  const [days,setDays]=useState(14),[refresh,setRefresh]=useState(0);
  const [listPage,setListPage]=useState(1),[listTotal,setListTotal]=useState(0);
  const [memberId,setMemberId]=useState<string|null>(null);
  const member=users.find(user=>user.id===memberId);
  const detailHeading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(memberId)detailHeading.current?.focus()},[memberId]);
  function backToDirectory(){setMemberId(null);requestAnimationFrame(()=>document.getElementById("admin-member-"+memberId)?.focus())}
  const [checking,setChecking]=useState(true),[accessRetry,setAccessRetry]=useState(0);
  const [checkedAt,setCheckedAt]=useState<number|null>(null);
  useEffect(()=>{
    try{sessionStorage.removeItem("dayloop:admin-key")}catch{}
    const controller=new AbortController();
    setChecking(true);setError("");
    void adminFetch<{allowed:boolean}>("/access",{signal:controller.signal,cache:"no-store"})
      .then(result=>{if(!controller.signal.aborted){activeOwner.current=firebaseAuth?.currentUser?.uid??null;setAuthorized(result.allowed)}})
      .catch(reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:"Admin access failed")})
      .finally(()=>{if(!controller.signal.aborted)setChecking(false)});
    const unsubscribe=firebaseAuth&&onAuthStateChanged(firebaseAuth,user=>{
      if(activeOwner.current&&user?.uid!==activeOwner.current){
        controller.abort();activeOwner.current=null;setChecking(false);setAuthorized(false);setOverview(null);
        setUsers([]);setFeedback([]);setAudit([]);setEditor(null);setRemoving(null);setMemberId(null);
      }
    });
    return()=>{controller.abort();unsubscribe?.()};
  },[accessRetry]);
  useEffect(()=>{
    if(!authorized)return;
    const controller=new AbortController();
    let inFlight=false;
    let timer:number|undefined;
    function scheduleOverview(){
      window.clearTimeout(timer);
      if(tab==="overview"&&!controller.signal.aborted&&!document.hidden){
        timer=window.setTimeout(visibleRefresh,25000);
      }
    }
    async function load(){
      if(inFlight)return;
      inFlight=true;setLoading(true);
      const init={signal:controller.signal,cache:"no-store" as const};
      try {
        if(tab==="overview"){
          const data=await adminFetch<Overview>("/overview?days="+days,init);
          if(!controller.signal.aborted){setOverview(data);setCheckedAt(Date.now())}
        }else if(tab==="users"){
          const data=await adminFetch<UsersPage>("/users?limit=50&page="+page+"&search="+encodeURIComponent(query)+(userStatus==="all"?"":"&status="+userStatus),init);
          if(!controller.signal.aborted){setUsers(data.items);setTotal(data.total);if(page>1&&data.total<=(page-1)*50)setPage(Math.max(1,Math.ceil(data.total/50)))}
        }else if(tab==="feedback"||tab==="audit"){
          const url="/"+tab+"?limit=20&page="+listPage+(tab==="audit"?((auditRange?"&days="+auditRange:"")+(auditAction==="all"?"":"&action="+auditAction)):((feedbackRange?"&days="+feedbackRange:"")+(feedbackSource?"&source="+encodeURIComponent(feedbackSource):"")));
          if(tab==="feedback"){
            const data=await adminFetch<ResultPage<Feedback>>(url,init);
            if(!controller.signal.aborted){setFeedback(data.items);setListTotal(data.total);if(listPage>1&&data.total<=(listPage-1)*20)setListPage(Math.max(1,Math.ceil(data.total/20)))}
          }else{
            const data=await adminFetch<ResultPage<Audit>>(url,init);
            if(!controller.signal.aborted){setAudit(data.items);setListTotal(data.total);if(listPage>1&&data.total<=(listPage-1)*20)setListPage(Math.max(1,Math.ceil(data.total/20)))}
          }
        }
        if(!controller.signal.aborted)setError("");
      }catch(reason){
        if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:"Could not refresh this section.");
      }finally{inFlight=false;if(!controller.signal.aborted){setLoading(false);scheduleOverview()}}
    }
    function visibleRefresh(){window.clearTimeout(timer);if(!document.hidden)void load()}
    setError("");setLoading(false);if(tab==="overview")visibleRefresh();else void load();
    if(tab==="overview")document.addEventListener("visibilitychange",visibleRefresh);
    return()=>{controller.abort();if(timer!==undefined)window.clearTimeout(timer);document.removeEventListener("visibilitychange",visibleRefresh)};
  },[authorized,tab,days,query,userStatus,page,listPage,auditRange,auditAction,feedbackRange,feedbackSource,refresh]);
  function selectTab(next:typeof tab){
    const moveFocus=menuOpen&&Boolean(menuToggle.current?.getClientRects().length);
    setMenuOpen(false);setTab(next);setError("");setActionError("");setListPage(1);setListTotal(0);setMemberId(null);
    if(moveFocus)requestAnimationFrame(()=>detailHeading.current?.focus());
  }
  async function execute(work:()=>Promise<unknown>,close?:()=>void){
    if(actionPending.current)return;
    actionPending.current=true;setWorking(true);setActionError("");
    try{await work();close?.();setRefresh(n=>n+1);}
    catch(reason){setActionError(reason instanceof Error?reason.message:"Unable to save changes.")}
    finally{actionPending.current=false;setWorking(false)}
  }
  const updateAccess=(user:UserRow)=>execute(()=>adminFetch("/users/"+user.id,{method:"PATCH",body:JSON.stringify({admin_disabled:!user.admin_disabled})}));
  function saveEditor(){
    if(!editor)return;
    void execute(()=>adminFetch(editor.mode==="create"?"/users":"/users/"+editor.id,{method:editor.mode==="create"?"POST":"PATCH",body:JSON.stringify({display_name:editor.name,role:editor.role,...(editor.mode==="create"?{email:editor.email}:{})})}),()=>setEditor(null));
  }
  if(!authorized)return <main className="admin-login"><section><Logo light={false}/><div className="admin-login-copy"><div className="mono">DAYLOOP CONTROL</div><h1>Admin workspace</h1><p>{checking?"Verifying your signed-in account…":"Administrator access is restricted to the verified owner."}</p></div>{error&&<p role="alert" className="err">{error}</p>}{!checking&&error&&<button className="btn" onClick={()=>setAccessRetry(n=>n+1)}>Retry</button>}<Link className="btn ghost" to="/settings">Back to DayLoop</Link></section></main>;
  const section = sections.find(([id]) => id === tab) ?? sections[0];
  return <div className="admin-shell admin-v2"><header className="admin-topbar">
    <button ref={menuToggle} type="button" className="admin-refresh admin-menu-toggle" aria-label="Admin menu" aria-expanded={menuOpen} aria-controls="admin-v2-nav" onClick={()=>setMenuOpen(v=>!v)}><Menu aria-hidden="true"/></button>
    <div className="admin-brand"><Logo light={false}/><small>ADMIN</small></div>
    <nav ref={sectionNav} id="admin-v2-nav" data-open={menuOpen} aria-label="Admin navigation">{sections.map(([id,label,,Icon])=><button type="button" className={tab===id?"on":""} aria-current={tab===id?"page":undefined} key={id} onClick={()=>selectTab(id)}><Icon aria-hidden="true"/><span>{label}</span></button>)}</nav>
    <button className="admin-logout" aria-label="Close admin" onClick={()=>navigate("/settings",{replace:true})}><LogOut aria-hidden="true"/><span>Close admin</span></button>
  </header>
    <main>
    <header className="admin-page-header">
      {tab==="users"&&member&&<button type="button" className="admin-refresh admin-back" aria-label="Back to members" onClick={backToDirectory}><ChevronLeft aria-hidden="true"/><span>Back to members</span></button>}
      <div className="admin-page-title"><h1 ref={detailHeading} tabIndex={-1}>{member?userLabel(member):section[1]}</h1>{tab!=="users"&&<p>{section[2]}</p>}</div>
      <button className="admin-refresh admin-icon-refresh" aria-label="Refresh" title="Refresh" aria-busy={loading} disabled={loading} onClick={()=>setRefresh(n=>n+1)}><RefreshCw aria-hidden="true"/></button>
    </header>
      {error&&<p role="alert" className="err">{error}</p>}{actionError&&!editor&&!removing&&<p role="alert" className="err">{actionError}</p>}
      {tab==="overview"&&<>
        <section className="admin-filters admin-overview-filters" aria-label="Overview filters"><div>
          <small role="status"><span className={error?"admin-offline-dot":"admin-live-dot"}/>{error?"Refresh failed":checkedAt?"Auto-refreshes every 25 seconds while visible":"Waiting for first snapshot"}
          {checkedAt&&<> · <time dateTime={overview?.generated_at??new Date(checkedAt).toISOString()}>Updated {new Date(overview?.generated_at??checkedAt).toLocaleTimeString()}</time></>}</small></div>
          <div className="admin-range" role="group" aria-label="Activity range">{[7,14,30,90].map(value=><button type="button" key={value} aria-pressed={days===value} onClick={()=>setDays(value)}>{value}d</button>)}</div>
        </section>
        {overview?<><div className="admin-stats">{metrics.map(([key,label,Icon])=><article key={key}>
          <span className="admin-feature-icon" aria-hidden="true"><Icon/></span><div><span>{label}</span><b>{overview.counts[key] ?? 0}</b></div>
        </article>)}</div>
        <div className="admin-grid">
          <section><p className="admin-eyebrow">Recent activity · UTC</p><h2>Workspace changes</h2><MiniBars points={overview.activity??[]} field="changes"/><p className="mute sm">Counts changes received by DayLoop from tasks, habits, notes and trackers. Offline activity appears after it syncs.</p></section>
          <section><p className="admin-eyebrow">Last 60 minutes</p><h2>Activity by module</h2><div className="admin-live-list">{overview.recent?.length?overview.recent.map(item=><div key={item.entity}><span>{activityNames[item.entity]??"Workspace updates"}</span><b>{item.count}</b></div>):<p className="mute">No synced changes in the last hour.</p>}</div></section>
          <section><h2>User creation</h2><MiniBars points={overview.user_creations} field="users"/></section>
          <section><h2>Task creation</h2><MiniBars points={overview.task_creations} field="tasks"/></section>
        </div></>:<p className="admin-empty">No workspace snapshot yet.</p>}
      </>}
      {tab==="users"&&<div className="admin-member-layout" data-detail={Boolean(member)}>
      <section className="admin-directory-panel" aria-label="Member directory">
        <form className="admin-directory-toolbar" onSubmit={event=>{event.preventDefault();setPage(1);setQuery(search.trim())}}>
          <label className="admin-search"><Search size={16}/><input aria-label="Search users" placeholder="Find member" value={search} maxLength={200} onChange={event=>setSearch(event.target.value)}/><button type="submit" className="admin-search-submit" aria-label="Search" title="Search">Go</button></label>
          <button type="button" className="admin-refresh admin-filter-toggle" aria-label="Filters" aria-expanded={filtersOpen} aria-controls="member-filters" onClick={()=>setFiltersOpen(x=>!x)}><SlidersHorizontal aria-hidden="true"/>{userStatus!=="all"&&<span className="admin-filter-dot" aria-hidden="true"/>}</button>
          <button type="button" className="admin-primary admin-create-user" aria-label="Create user" onClick={()=>{setActionError("");setEditor({...emptyEditor})}}><UserPlus aria-hidden="true"/></button>
          <div className="admin-member-filters" id="member-filters" hidden={!filtersOpen}><label>Account status<select aria-label="Account status" value={userStatus} onChange={event=>{setPage(1);setUserStatus(event.target.value)}}><option value="all">All accounts</option><option value="active">Active</option><option value="disabled">Disabled</option></select></label></div>
        </form>
        <div className="admin-member-count" role="status">{total} {total===1?"member":"members"}</div>
        <ul className="admin-directory" aria-label="Workspace members">{users.map(user=><li key={user.id}>
          <button type="button" className="admin-directory-row" aria-label={"Open workspace for "+userLabel(user)} aria-pressed={memberId===user.id} id={"admin-member-"+user.id} onClick={()=>{setActionError("");setMemberId(user.id)}}>
            <span aria-hidden="true" className="admin-avatar">{userLabel(user).slice(0,1).toUpperCase()}</span>
            <span className="admin-directory-name"><b>{userLabel(user)}</b><small>{user.email||user.username||"No email address"}</small></span>
            <MemberStatus user={user}/><ChevronRight aria-hidden="true"/>
          </button>
        </li>)}</ul>
        {!users.length&&!loading&&<p className="admin-empty">No matching workspace members.</p>}
        {(page>1||total>50)&&<div className="admin-pagination"><button className="admin-refresh" disabled={loading||page<=1} onClick={()=>setPage(p=>p-1)}><ChevronLeft/>Previous</button><span>Page {page} of {Math.max(1,Math.ceil(total/50))}</span><button className="admin-refresh" disabled={loading||page*50>=total} onClick={()=>setPage(p=>p+1)}>Next<ChevronRight/></button></div>}
      </section>
      {member&&<section className="admin-member-detail" aria-label="Member details">
        <section className="admin-account" aria-label="Member account">
          <div className="admin-account-id"><small>{member.email||"No email address"}</small><MemberStatus user={member}/></div>
          {!member.is_owner&&<details>
            <summary>Account actions</summary>
            <div className="admin-member-actions">
              <button className="admin-refresh" disabled={working} onClick={()=>{setActionError("");setEditor({mode:"edit",id:member.id,name:member.display_name||member.username||"",email:member.email||"",role:member.role||"other"})}}><Edit3 size={15}/>Edit account</button>
              <button className={member.admin_disabled?"admin-enable":"admin-disable"} disabled={working} onClick={()=>void updateAccess(member)}>{member.admin_disabled?"Enable":"Disable"}</button>
              <button className="admin-disable" disabled={working||!member.email} onClick={()=>{setRemoving(member);setConfirm("");setActionError("")}}><Trash2 size={15}/>Delete account</button>
            </div>
          </details>}
        </section>
        <AdminMemberRecords key={member.id} memberId={member.id} refreshSignal={refresh} fetchAdmin={adminFetch}/>
      </section>}
      </div>}
      {tab==="feedback"&&<><form className="admin-filters admin-feedback-filters" onSubmit={event=>{event.preventDefault();setListPage(1);setFeedbackSource(feedbackSearch.trim())}}>
        <label>Period<select value={feedbackRange} onChange={event=>{setListPage(1);setFeedbackRange(event.target.value)}}><option value="">All dates</option>{[7,30,90].map(n=><option key={n} value={n}>Last {n} days</option>)}</select></label>
        <label>Feedback source<input type="search" placeholder="Page name or path" maxLength={120} value={feedbackSearch} onChange={event=>setFeedbackSearch(event.target.value)}/></label>
        <button type="submit" className="admin-refresh">Search feedback</button>
        {(feedbackSource||feedbackRange)&&<button type="button" className="admin-refresh" onClick={()=>{setFeedbackSource("");setFeedbackSearch("");setFeedbackRange("");setListPage(1)}}>Clear filters</button>}
      </form><div className="admin-feedback">{feedback.map(item=><article key={item.id}><div><b>Feedback</b><small>{new Date(item.created_at).toLocaleString()} · {item.page}</small></div><p>{item.message}</p><button disabled={working} aria-label="Delete feedback" onClick={()=>void execute(()=>adminFetch("/feedback/"+item.id,{method:"DELETE"}))}><Trash2/></button></article>)}{!feedback.length&&!loading&&!error&&<p className="admin-empty">{feedbackSource||feedbackRange?"No feedback matches these filters.":"No feedback yet."}</p>}</div></>}
      {tab==="audit"&&<><div className="admin-filters">
        <label>Period<select value={auditRange} onChange={event=>{setListPage(1);setAuditRange(event.target.value)}}><option value="">All dates</option>{[7,30,90].map(n=><option key={n} value={n}>Last {n} days</option>)}</select></label>
        <label>Action<select value={auditAction} onChange={event=>{setListPage(1);setAuditAction(event.target.value)}}><option value="all">All actions</option>{["create","update","delete","archive","restore"].map(action=><option value={action} key={action}>{action}</option>)}</select></label>
      </div><div className="audit-list">{audit.map(item=><article key={item.id}><time>{new Date(item.created_at).toLocaleString()}</time><b>{item.action} · {item.target_type}</b><small>{item.reason_code?.replace(/_/g," ")||"Account or system action"}</small></article>)}{!audit.length&&!loading&&!error&&<p className="admin-empty">{auditRange||auditAction!=="all"?"No actions match these filters.":"No admin actions recorded yet."}</p>}</div></>}
      {(tab==="feedback"||tab==="audit")&&(listPage>1||listTotal>20)&&<div className="admin-pagination"><button className="admin-refresh" disabled={loading||listPage<=1} onClick={()=>setListPage(n=>n-1)}><ChevronLeft/>Previous</button><span>Page {listPage} of {Math.max(1,Math.ceil(listTotal/20))}</span><button className="admin-refresh" disabled={loading||listPage*20>=listTotal} onClick={()=>setListPage(n=>n+1)}>Next<ChevronRight/></button></div>}
    </main>
    {editor&&<Modal title={editor.mode==="create"?"Create workspace account":"Edit workspace account"} onClose={()=>{if(!working)setEditor(null)}}><form className="admin-editor" onSubmit={event=>{event.preventDefault();saveEditor()}}>
      <label className="field">Display name<input required maxLength={80} value={editor.name} onChange={e=>setEditor({...editor,name:e.target.value})}/></label>
      <label className="field">Email<input type="email" required disabled={editor.mode==="edit"} value={editor.email} onChange={e=>setEditor({...editor,email:e.target.value})}/></label>
      <label className="field">Profile role<select value={editor.role} onChange={e=>setEditor({...editor,role:e.target.value})}>{roles.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      {editor.mode==="create"&&<p className="mute sm">The new member sets their own password through the standard password reset or signs in using their Google identity. No password is shared with the administrator.</p>}
      {actionError&&<p role="alert" className="err">{actionError}</p>}<button className="btn pri" disabled={working}>{working?"Saving…":editor.mode==="create"?"Create account":"Save changes"}</button>
    </form></Modal>}
    {removing&&<Modal title="Permanently delete account" onClose={()=>{if(!working)setRemoving(null)}}><form className="admin-editor" onSubmit={event=>{event.preventDefault();void execute(()=>adminFetch("/users/"+removing.id,{method:"DELETE",body:JSON.stringify({confirmation:confirm,email:removing.email})}),()=>{setRemoving(null);setMemberId(null)})}}>
      <p><b>{userLabel(removing)}</b> · {removing.email}</p><p className="mute">This permanently removes the selected account and its workspace. A recent sign-in is required; other members are not affected.</p>
      <label className="field">Type DELETE<input value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="off"/></label>{actionError&&<p className="err" role="alert">{actionError}</p>}
      <button className="btn bad" disabled={working||confirm!=="DELETE"}>{working?"Requesting…":"Permanently delete"}</button>
    </form></Modal>}
  </div>;
}
