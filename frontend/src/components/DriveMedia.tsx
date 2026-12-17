import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {connectDrive,copyMediaToDrive,disconnectDrive,driveConsent,driveStatus,importDriveCopy,listDriveCopies,type DriveCopy} from "../lib/driveMedia";
import {isAndroidLocal,openDriveConsentInBrowser,type MediaEntry} from "../lib/localMedia";

export default function DriveMedia({owner,scope,entry,folder,targets,canImport,onImported,mode="transfer"}:{
  mode?:"setup"|"transfer";owner:string;scope:string;entry?:MediaEntry;folder?:string;targets:string[];canImport:boolean;onImported:()=>Promise<void>;
}) {
  const client=useQueryClient();
  const statusKey=["optional-media-drive",owner];
  const copiesKey=["optional-media-drive-copies",owner];
  const state=useQuery({queryKey:statusKey,queryFn:driveStatus,retry:false});
  const copies=useQuery({queryKey:copiesKey,queryFn:()=>listDriveCopies(),enabled:mode==="transfer"&&state.data?.connected===true&&!entry,retry:false});
  const [page,setPage]=useState<{items:DriveCopy[];cursor?:string|null}>();
  const [consentUrl,setConsentUrl]=useState("");
  const [code,setCode]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [progress,setProgress]=useState<{done:number;size:number}>();
  const [disconnect,setDisconnect]=useState(false);
  const [busy,setBusy]=useState(false);
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const run=async (work:(signal:AbortSignal)=>Promise<void>)=>{
    if(controller.current)return;
    const active=new AbortController();
    controller.current=active;setBusy(true);setError("");setNotice("");
    try{await work(active.signal);}
    catch(error){
      if(!active.signal.aborted)setError(error instanceof Error?error.message:"Drive is not available. Your local files are unchanged.");
    }finally{controller.current=null;setBusy(false);setProgress(undefined);}
  };
  const refresh=async()=>{
    setPage(undefined);
    await client.invalidateQueries({queryKey:statusKey});
    await client.invalidateQueries({queryKey:copiesKey});
  };
  if(state.isLoading)return <p role="status">Checking optional Drive access…</p>;
  if(state.isError)return <div role="region" aria-label="Google Drive">
    <p role="alert">Drive could not be reached. Local files still work offline.</p>
    <button type="button" className="btn" onClick={()=>void state.refetch()}>Retry Drive</button>
  </div>;
  if(!state.data?.available)return <p role="status">Google Drive is not configured on this deployment. Media stays on this device.</p>;
  return <section className="media-drive-pane" aria-label="Google Drive">
    <p className="mute sm">Copy selected files only. Your local library, links, and backups are not synced.</p>
    {!state.data.connected?(mode==="transfer"?
      <p>Connect your own Google Drive in <Link to="/settings#storage">Open Storage settings</Link> before copying or importing files.</p>:
      <form onSubmit={event=>{event.preventDefault();void run(async()=>{await connectDrive(code.trim());setConsentUrl("");setCode("");await refresh();});}}>
        {!consentUrl?<button type="button" className="btn" disabled={busy} onClick={()=>void run(async()=>{
          const {url}=await driveConsent();
          const parsed=new URL(url);
          if(parsed.origin!=="https://accounts.google.com"||parsed.pathname!=="/o/oauth2/v2/auth")throw new Error("Invalid Google consent link.");
          setConsentUrl(url);
        })}>Connect your Drive</button>:<>
          <p>Choose your own Google account, then paste the one-time code here.</p>
          {isAndroidLocal
            ?<button type="button" className="btn" disabled={busy} onClick={()=>void run(()=>openDriveConsentInBrowser(consentUrl))}>Open Google consent</button>
            :<a href={consentUrl} target="_blank" rel="noopener noreferrer">Open Google consent</a>}
          <label className="field">Confirmation code<input value={code} onChange={event=>setCode(event.target.value)} maxLength={128} autoComplete="off" required/></label>
          <button type="submit" className="btn pri" disabled={busy||!code.trim()}>Confirm connection</button>
        </>}
      </form>
    ):mode==="setup"?<>
      <p role="status">Your Drive is connected. Copy files or import copies from Media Library.</p>
      {disconnect?<div>
        <p>Disconnect your account? Copies in Drive and local originals will stay.</p>
        <button type="button" className="btn" disabled={busy} onClick={()=>setDisconnect(false)}>Keep connected</button>
        <button type="button" className="btn bad" disabled={busy} onClick={()=>void run(async()=>{await disconnectDrive();setDisconnect(false);await refresh();client.removeQueries({queryKey:copiesKey});})}>Disconnect</button>
      </div>:<button type="button" className="btn ghost" disabled={busy} onClick={()=>setDisconnect(true)}>Disconnect Drive</button>}
    </>:entry?<button type="button" className="btn pri" disabled={busy||!entry.size} onClick={()=>void run(async signal=>{
      setProgress({done:0,size:entry.size});
      await copyMediaToDrive(scope,entry,signal,done=>setProgress({done,size:entry.size}));
      if(!signal.aborted){setNotice("Copy saved to your Drive. The local original is unchanged.");void client.invalidateQueries({queryKey:copiesKey});}
    })}>Copy original</button>:<>
      <h3>DayLoop copies in your Drive</h3>
      <p className="mute sm">Import to: {["Media Library",...(folder?folder.split("/"):[])].join(" › ")}</p>
      {!canImport&&<p>Choose a media folder on this device before importing.</p>}
      {copies.isLoading&&<p role="status">Loading Drive copies…</p>}
      {copies.isError&&<div><p role="alert">Drive copies could not be loaded.</p><button type="button" className="btn" onClick={()=>void copies.refetch()}>Retry listing</button></div>}
      {copies.data&&!(page??copies.data).items.length&&<p>No DayLoop copies in this Drive yet.</p>}
      {(page??copies.data)?.items.length?<ul className="media-drive-list">{(page??copies.data)?.items.map(item=><li key={item.id}>
        <span>{item.name}</span>
        <button type="button" className="btn" disabled={busy||!canImport} aria-label={"Import "+item.name} onClick={()=>void run(async signal=>{
          const size=Number(item.size);
          setProgress({done:0,size});
          await importDriveCopy(scope,item,folder,targets,signal,done=>setProgress({done,size}));
          if(!signal.aborted){await onImported();setNotice("Original imported into this device’s Media Library.");}
        })}>Import</button>
      </li>)}</ul>:null}
      {(page??copies.data)?.cursor&&<button type="button" className="btn" disabled={busy} onClick={()=>void run(async()=>{
        const current=page??copies.data;
        if(!current?.cursor)return;
        const next=await listDriveCopies(current.cursor);
        setPage({...next,items:[...current.items,...next.items]});
      })}>Show more Drive copies</button>}
    </>}
    {progress&&<div className="media-drive-progress">
      <label>File transfer <progress max={Math.max(progress.size,1)} value={progress.done}/></label>
      <button type="button" className="btn ghost" onClick={()=>controller.current?.abort()}>Cancel transfer</button>
    </div>}
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
  </section>;
}
