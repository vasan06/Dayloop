import {useEffect,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {apiRequest} from "../lib/api";
import {activeLocalOwner,canPickFolder,chooseFolder,folderStatus,importMedia,isAndroidLocal,linkMedia,listMedia,localMediaScope,localTarget,readMedia,saveLocalBackup,type ImportItem,type MediaEntry,type Target} from "../lib/localMedia";
import {decodeLocalMediaBackup,encodeLocalMediaBackup} from "../lib/localMediaBackup";
import {Modal} from "./ui";
import "../styles/local-media.css";

type Folder={name?:string;available:boolean};
type Legacy={id:string;name:string;file_id:string};
type Preview={name:string;mime:string;url:string};

function download(blob:Blob,name:string) {
  const url=URL.createObjectURL(blob);
  const link=document.createElement("a");
  link.href=url;link.download=name;
  document.body.append(link);link.click();link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function LegacyExport() {
  const [open,setOpen]=useState(false);
  const data=useQuery({queryKey:["legacy-media-export",activeLocalOwner()],enabled:open,queryFn:()=>apiRequest<{items:Legacy[]}>("/attachments/legacy-drive")});
  return <details onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>Export older attachments</summary>
    {open&&<>
      <p className="mute sm">Already stored in Drive? Download the original from your own Drive account, then import it into DayLoop. DayLoop no longer connects to Drive or uploads there.</p>
      {data.isLoading&&<p role="status">Loading older attachment links…</p>}
      {data.isError&&<p role="alert">Could not load your older attachment links. You can still open your own Drive directly.</p>}
      <ul>{data.data?.items.map(item=><li key={item.id}><a href={`https://drive.google.com/file/d/${encodeURIComponent(item.file_id)}/view`} target="_blank" rel="noreferrer">{item.name}</a></li>)}</ul>
      {data.data?.items.length===0&&<p className="mute">No older attachments found.</p>}
    </>}
  </details>;
}
export default function LocalMedia({target}:{target?:Target}) {
  return <MediaLibrary key={activeLocalOwner()} target={target}/>;
}
function MediaLibrary({target}:{target?:Target}) {
  const owner=activeLocalOwner(), targetKey=target?localTarget(target):"";
  const [open,setOpen]=useState(false);
  const [scope,setScope]=useState("");
  const [rows,setRows]=useState<MediaEntry[]>([]);
  const [media,setMedia]=useState<Folder>({available:false});
  const [backup,setBackup]=useState<Folder>({available:false});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [search,setSearch]=useState("");
  const [attachedOnly,setAttachedOnly]=useState(false);
  const [preview,setPreview]=useState<Preview|null>(null);
  const supportsFolder=canPickFolder();
  useEffect(()=>{if(!open)return;let active=true;
    void localMediaScope(owner).then(async key=>{
      const [entries,mediaFolder,backupFolder]=await Promise.all([listMedia(key),folderStatus(key,"media"),folderStatus(key,"backup")]);
      if(active){setScope(key);setRows(entries);setMedia(mediaFolder);setBackup(backupFolder);}
    }).catch(()=>{if(active)setError("Local storage could not open.");});
    return ()=>{active=false;};
  },[owner,open]);
  useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
  function act(fn:()=>Promise<void>) {
    setBusy(true);setError("");setNotice("");
    void fn().catch((e:unknown)=>{
      if(e instanceof DOMException && e.name==="AbortError")return;
      setError(e instanceof Error?e.message:"Local storage operation failed.");
    }).finally(()=>setBusy(false));
  }
  async function reload(){setRows(await listMedia(scope));}
  function pick(p:"media"|"backup"){
    act(async()=>{
      const selected=await chooseFolder(scope,p,p==="media"&&rows.some(e=>e.where==="directory"));
      (p==="media"?setMedia:setBackup)({name:selected.name,available:true});
    });
  }
  const visible=rows.filter(r=>r.name.toLowerCase().includes(search.trim().toLowerCase())&&(!attachedOnly||r.targets.includes(targetKey)));
  const disabled=busy||!scope;
  const canImport=!disabled&&(!supportsFolder||media.available);
  return <details className="card" onToggle={e=>{setOpen(e.currentTarget.open);if(!e.currentTarget.open)setPreview(null);}}>
    <summary>{target?"Local attachments":"Media library"}</summary>
    {open&&<>
      <p className="mute sm">Originals and links stay on this device. They do not sync to other devices.</p>
      {supportsFolder?<div className="drive-file-actions">
        <button className="btn sm" type="button" disabled={disabled} onClick={()=>pick("media")}>{media.available?"Media folder":"Choose media folder"}</button>
        <small>{media.available?media.name:media.name?"Folder permission needed":"Pick a folder on this device"}</small>
      </div>:<p className="mute sm">Folder access isn’t supported here. Imports stay in this browser; download a backup before clearing site data.</p>}
      <label className="field">{target?"Import and attach":"Import originals"} (up to 25 MiB each)
        <input type="file" multiple disabled={!canImport} onChange={e=>{
          const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value="";
          if(files.length)act(async()=>{await importMedia(scope,files.map(file=>({name:file.name,mime:file.type,targets:target?[targetKey]:[],blob:file})));await reload();setNotice(`${files.length} original(s) saved locally.`);});
        }}/>
      </label>
      <label className="field">Search files<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {target&&<label className="drive-attached"><input type="checkbox" checked={attachedOnly} onChange={e=>setAttachedOnly(e.target.checked)}/> Attached only</label>}
      {!visible.length&&<p className="mute">{rows.length?"No files match.":"No local media yet."}</p>}
      <ul className="drive-files">{visible.map(item=>{
        const attached=item.targets.includes(targetKey);
        return <li key={item.id}>
          <div className="drive-file-name"><strong>{item.name}</strong><small>{(item.size/1048576).toFixed(2)} MiB{attached?" · Attached":""}</small></div>
          <div className="drive-file-actions">
            <button type="button" className="btn sm" disabled={disabled} aria-label={`Preview ${item.name}`} onClick={()=>act(async()=>{const blob=await readMedia(scope,item);setPreview({name:item.name,mime:item.mime,url:URL.createObjectURL(blob)});})}>Preview</button>
            {target&&<button type="button" className="btn sm" disabled={disabled} aria-label={`${attached?"Detach":"Attach"} ${item.name}`} onClick={()=>act(async()=>{await linkMedia(scope,item.id,targetKey,!attached);await reload();})}>{attached?"Detach":"Attach"}</button>}
          </div>
        </li>;
      })}</ul>
      {!target&&<details>
        <summary>Local media backup</summary>
        <p className="mute sm">Includes original files and their task/note links, not your entire workspace. Keep a copy on a different device if you want protection from phone loss.</p>
        {supportsFolder&&<div className="drive-file-actions"><button className="btn sm" type="button" disabled={disabled} onClick={()=>pick("backup")}>Choose backup folder</button><small>{backup.name}</small></div>}
        <button className="btn" type="button" disabled={disabled||!rows.length||(isAndroidLocal&&!backup.available)} onClick={()=>act(async()=>{
          const items:ImportItem[]=[];
          for(const r of await listMedia(scope))items.push({name:r.name,mime:r.mime,targets:r.targets,blob:await readMedia(scope,r)});
          const archive=await encodeLocalMediaBackup(scope,items);
          if(backup.available){const filename=await saveLocalBackup(scope,archive);setNotice(`Local backup saved: ${filename}`);}
          else {download(archive,`DayLoop-media-${new Date().toISOString().slice(0,10)}.dayloop`);setNotice("Backup download started.");}
        })}>Save local backup</button>
        <label className="field">Restore a backup (adds copies)
          <input type="file" accept=".dayloop" disabled={!canImport} onChange={e=>{
            const file=e.currentTarget.files?.[0];e.currentTarget.value="";
            if(file)act(async()=>{const items=await decodeLocalMediaBackup(scope,file);await importMedia(scope,items);await reload();setNotice(`${items.length} original(s) restored.`);});
          }}/>
        </label>
      </details>}
      {!target&&<LegacyExport/>}
      {preview&&<Modal className="drive-preview-modal" title={`Preview: ${preview.name}`} onClose={()=>setPreview(null)}>
        {/^(image\/(png|jpeg|gif|webp|avif|bmp))$/.test(preview.mime)?<img className="drive-preview-image" src={preview.url} alt={preview.name}/>
        :/^(video\/(mp4|webm))$/.test(preview.mime)?<video className="drive-preview-image" controls src={preview.url}/>
        :/^(audio\/(mpeg|mp4|wav|ogg|webm))$/.test(preview.mime)?<audio controls src={preview.url}/>
        :<p className="mute">This file type is not previewed in-app.</p>}
        {!isAndroidLocal&&<a className="btn" href={preview.url} download={preview.name}>Download original</a>}
        {isAndroidLocal&&<p className="mute sm">The original is in your selected device folder.</p>}
      </Modal>}
      {busy&&<p role="status">Working with local storage…</p>}
      {notice&&<p role="status">{notice}</p>}
      {error&&<p role="alert" className="err">{error}</p>}
    </>}
  </details>;
}
