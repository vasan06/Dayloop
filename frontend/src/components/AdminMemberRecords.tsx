import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Modal } from "./ui";

const modules = [["tasks","Tasks"],["habits","Habits"],["notes","Notes"],["trackers","Trackers"]] as const;
type Kind = typeof modules[number][0];
const reasons = [["member_request","Member request"],["support_correction","Support correction"],["workspace_maintenance","Workspace maintenance"]] as const;
type Reason = typeof reasons[number][0];
const taskStatuses = ["inbox","not_started","in_progress","waiting","completed","cancelled"];
const priorities = ["low","normal","high","urgent"];
type RecordRow = {id:string;label:string;status?:string;priority?:string;question?:string;unit?:string};
type Editor = {mode:"create"|"edit"|"archive"|"restore";record:RecordRow;reason:Reason|""};
type Props = {memberId:string;memberName:string;fetchAdmin:<T>(path:string,init?:RequestInit)=>Promise<T>;onBack:()=>void};
const readable = (value:string) => value.replace(/_/g," ");

export default function AdminMemberRecords({memberId,memberName,fetchAdmin,onBack}: Props) {
  const [kind,setKind] = useState<Kind>("tasks");
  const [archived,setArchived] = useState(false);
  const [page,setPage] = useState(1);
  const [refresh,setRefresh] = useState(0);
  const [items,setItems] = useState<RecordRow[]>([]);
  const [total,setTotal] = useState(0);
  const [error,setError] = useState("");
  const [saveError,setSaveError] = useState("");
  const [message,setMessage] = useState("");
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const pending = useRef<AbortController|null>(null);
  const [editor,setEditor] = useState<Editor|null>(null);
  const path = "/users/"+encodeURIComponent(memberId)+"/records/"+kind;
  const moduleLabel = modules.find(([key])=>key===kind)![1].slice(0,-1);
  useEffect(()=>()=>pending.current?.abort(),[]);
  useEffect(()=>{
    const controller = new AbortController();
    setItems([]);setError("");setLoading(true);
    void fetchAdmin<{items:RecordRow[];total:number}>(path+"?page="+page+"&limit=20&archived="+archived,{signal:controller.signal,cache:"no-store"})
      .then(data=>{
        if(controller.signal.aborted)return;
        setItems(data.items);setTotal(data.total);
        if(page>1&&data.total<=(page-1)*20)setPage(Math.max(1,Math.ceil(data.total/20)));
      })
      .catch(error=>{if(!controller.signal.aborted)setError(error instanceof Error?error.message:"Could not load records.")})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)});
    return()=>controller.abort();
  },[path,page,archived,refresh,fetchAdmin]);
  function open(mode:Editor["mode"],record:RecordRow={id:"",label:""}){
    setSaveError("");setMessage("");setEditor({mode,record,reason:""});
  }
  function resetList(){
    setItems([]);setLoading(true);setPage(1);setTotal(0);setMessage("");
  }
  async function save(){
    if(!editor?.reason||pending.current)return;
    const mutation=new AbortController();pending.current=mutation;setSaving(true);setSaveError("");
    const {mode,record,reason}=editor;
    const changing=mode==="create"||mode==="edit";
    const values = changing ? {
      label:record.label,
      ...(kind==="tasks"?{status:record.status??"not_started",priority:record.priority??"normal"}:{}),
      ...(kind==="habits"?{question:record.question??""}:{}),
      ...(kind==="trackers"?{unit:record.unit??""}:{}),
    } : {};
    try{
      await fetchAdmin(path+(mode==="create"?"":"/"+record.id)+(changing?"":"/"+mode),{
        method:mode==="edit"?"PATCH":"POST",signal:mutation.signal,body:JSON.stringify({reason_code:reason,...values}),
      });
      if(!mutation.signal.aborted){
        setEditor(null);setMessage(mode==="archive"?"Record archived. You can restore it anytime.":mode==="restore"?"Record restored.":"Record saved.");
        setRefresh(n=>n+1);
      }
    }catch(error){if(!mutation.signal.aborted)setSaveError(error instanceof Error?error.message:"Could not save the record.")}
    finally{pending.current=null;if(!mutation.signal.aborted)setSaving(false)}
  }
  return <section className="admin-records">
    <button type="button" className="admin-refresh" onClick={onBack}><ChevronLeft/>Back to members</button>
    <div className="admin-records-head"><div><p className="admin-eyebrow">Member workspace</p><h2>{memberName}</h2><small>Support changes are recorded in Audit. Note contents and history entries aren’t shown here.</small></div>
      {!archived&&<button type="button" className="admin-primary" onClick={()=>open("create")}>Create {moduleLabel.toLowerCase()}</button>}</div>
    <div className="admin-range" role="group" aria-label="Record type">{modules.map(([key,label])=><button type="button" key={key} aria-pressed={kind===key} onClick={()=>{if(kind!==key){resetList();setKind(key)}}}>{label}</button>)}</div>
    <div className="admin-range" role="group" aria-label="Record state">{([false,true] as const).map(value=><button type="button" key={String(value)} aria-pressed={archived===value} onClick={()=>{if(archived!==value){resetList();setArchived(value)}}}>{value?"Archived by admin":"Active"}</button>)}</div>
    {message&&<p role="status">{message}</p>}{error&&<p className="err" role="alert">{error} <button type="button" onClick={()=>setRefresh(n=>n+1)}>Retry</button></p>}
    {!error&&<div aria-busy={loading} className="admin-record-list">{items.map(record=><article key={record.id}>
      <div><b>{record.label}</b>{record.status&&<small>{readable(record.status)} · {record.priority}</small>}</div>
      <div>{!archived&&<button type="button" className="admin-refresh" onClick={()=>open("edit",record)}>Edit</button>}
        <button type="button" className="admin-refresh" onClick={()=>open(archived?"restore":"archive",record)}>{archived?"Restore":"Archive"}</button></div>
    </article>)}{!loading&&!items.length&&<p className="admin-empty">No {archived?"admin-archived":"active"} {moduleLabel.toLowerCase()} records.</p>}</div>}
    <div className="admin-pagination"><button type="button" className="admin-refresh" disabled={loading||page<=1} onClick={()=>setPage(n=>n-1)}><ChevronLeft/>Previous</button><span>Page {page} of {Math.max(1,Math.ceil(total/20))}</span><button type="button" className="admin-refresh" disabled={loading||page*20>=total} onClick={()=>setPage(n=>n+1)}>Next<ChevronRight/></button></div>
    {editor&&<Modal title={editor.mode[0].toUpperCase()+editor.mode.slice(1)+" "+moduleLabel.toLowerCase()} onClose={()=>{if(!saving)setEditor(null)}}>
      <form className="admin-editor" onSubmit={event=>{event.preventDefault();void save()}}>
        {editor.mode==="create"||editor.mode==="edit"?<>
          <label className="field">Name<input required maxLength={kind==="habits"||kind==="trackers"?120:240} value={editor.record.label} onChange={e=>setEditor({...editor,record:{...editor.record,label:e.target.value}})}/></label>
          {kind==="tasks"&&<>
            <label className="field">Status<select value={editor.record.status??"not_started"} onChange={e=>setEditor({...editor,record:{...editor.record,status:e.target.value}})}>{taskStatuses.map(value=><option key={value} value={value}>{readable(value)}</option>)}</select></label>
            <label className="field">Priority<select value={editor.record.priority??"normal"} onChange={e=>setEditor({...editor,record:{...editor.record,priority:e.target.value}})}>{priorities.map(value=><option key={value} value={value}>{value}</option>)}</select></label>
          </>}
          {kind==="habits"&&<label className="field">Question<input maxLength={240} value={editor.record.question??""} onChange={e=>setEditor({...editor,record:{...editor.record,question:e.target.value}})}/></label>}
          {kind==="trackers"&&<label className="field">Unit<input maxLength={32} value={editor.record.unit??""} onChange={e=>setEditor({...editor,record:{...editor.record,unit:e.target.value}})}/></label>}
        </>:<p><b>{editor.record.label}</b> · {editor.mode==="archive"?"Hide this record from the member’s active workspace.":"Return this record to the member’s active workspace."}</p>}
        <label className="field">Audit reason<select required value={editor.reason} onChange={e=>setEditor({...editor,reason:e.target.value as Editor["reason"]})}><option value="">Select a reason</option>{reasons.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
        {saveError&&<p className="err" role="alert">{saveError}</p>}<button type="submit" className="btn pri" disabled={saving||!editor.reason}>{saving?"Saving…":editor.mode==="archive"?"Archive record":editor.mode==="restore"?"Restore record":"Save record"}</button>
      </form>
    </Modal>}
  </section>;
}
