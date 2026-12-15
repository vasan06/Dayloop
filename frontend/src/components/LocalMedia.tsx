import {useEffect,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {apiRequest} from "../lib/api";
import {activeLocalOwner,createMediaFolder,listMediaFolders,moveMediaToFolder,canPickFolder,chooseFolder,folderStatus,importMedia,isAndroidLocal,linkMedia,listMedia,localMediaScope,localTarget,readMedia,saveLocalBackup,type ImportItem,type MediaEntry,type Target} from "../lib/localMedia";
import {decodeLocalMediaBackup,encodeLocalMediaBackup} from "../lib/localMediaBackup";
import {File, FileAudio, Film, Folder, Images, Maximize2, Minimize2, Paperclip, Search, Upload} from "lucide-react";
import {Modal} from "./ui";
import "../styles/local-media.css";

type Folder={name?:string;available:boolean};
type Legacy={id:string;name:string;file_id:string};
type Preview={name:string;mime:string;url:string;id:string};
type NoteOption={id:string;title:string};
const imagePreview=/^image\/(png|jpeg|gif|webp|avif|bmp)$/i;
function Thumbnail({scope,item}:{scope:string;item:MediaEntry}) {
  const node=useRef<HTMLSpanElement>(null);
  const [url,setUrl]=useState("");
  useEffect(()=>{
    if(!imagePreview.test(item.mime)||!node.current)return;
    let url="",active=true;
    function load(){void readMedia(scope,item).then(blob=>{if(active){url=URL.createObjectURL(blob);setUrl(url);}}).catch(()=>{});}
    const observer=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(records=>{
      if(records.some(record=>record.isIntersecting)){observer?.disconnect();load();}
    },{rootMargin:"100px"});
    if(observer)observer.observe(node.current);else load();
    return ()=>{active=false;observer?.disconnect();if(url)URL.revokeObjectURL(url);};
  },[item,scope]);
  const Icon=item.mime.startsWith("video/")?Film:item.mime.startsWith("audio/")?FileAudio:item.mime.startsWith("image/")?Images:File;
  return <span className="media-tile-thumb" ref={node}>{url?<img src={url} alt="" loading="lazy"/>:<Icon aria-hidden="true"/>}</span>;
}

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
export default function LocalMedia({target,notes=[]}:{target?:Target;notes?:NoteOption[]}) {
  return <MediaLibrary key={activeLocalOwner()} target={target} notes={notes}/>;
}
export function LocalMediaStorage(){
  return <MediaLibrary key={activeLocalOwner()} storage notes={[]}/>;
}
function MediaLibrary({target,notes,storage=false}:{target?:Target;notes:NoteOption[];storage?:boolean}) {
  const owner=activeLocalOwner(), targetKey=target?localTarget(target):"";
  const [open,setOpen]=useState(false);
  const [folders,setFolders]=useState<string[]>([]);
  const [path,setPath]=useState("");
  const [folderName,setFolderName]=useState("");
  const [creating,setCreating]=useState(false);
  const [moveFolder,setMoveFolder]=useState<string|null>(null);
  const [scope,setScope]=useState("");
  const [rows,setRows]=useState<MediaEntry[]>([]);
  const [media,setMedia]=useState<Folder>({available:false});
  const [backup,setBackup]=useState<Folder>({available:false});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [search,setSearch]=useState("");
  const [attachedOnly,setAttachedOnly]=useState(false);
  const [type,setType]=useState("all");
  const [maximized,setMaximized]=useState(false);
  const [selectedNote,setSelectedNote]=useState("");
  const [noteSearch,setNoteSearch]=useState("");
  const [page,setPage]=useState(1);
  const upload=useRef<HTMLInputElement>(null);
  const [preview,setPreview]=useState<Preview|null>(null);
  const supportsFolder=canPickFolder();
  useEffect(()=>{if(!open)return;let active=true;
    void localMediaScope(owner).then(async key=>{
      const [entries,mediaFolder,backupFolder,categories]=await Promise.all([listMedia(key),folderStatus(key,"media"),storage?folderStatus(key,"backup"):Promise.resolve({available:false}),listMediaFolders(key)]);
      if(active){setScope(key);setRows(entries);setMedia(mediaFolder);setBackup(backupFolder);setFolders(categories);}
    }).catch(()=>{if(active)setError("Local storage could not open.");});
    return ()=>{active=false;};
  },[owner,open,storage]);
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
  const matching=rows.filter(r=>(!!target||(r.folder??"")===path)&&r.name.toLowerCase().includes(search.trim().toLowerCase())
    &&(type==="all"|| (type==="other"?!/^(image|video|audio)\//.test(r.mime):r.mime.startsWith(type+"/")))
    &&(!attachedOnly||r.targets.includes(targetKey)));
  const visible=matching.slice(0,page*24);
  const disabled=busy||!scope;
  const canImport=!disabled&&(!supportsFolder||media.available);
  const status=<>{busy&&<p role="status">Working with local storage…</p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<p role="alert" className="err">{error}</p>}</>;
  const folder=supportsFolder?<div className="media-actions">
    <button className="btn sm" type="button" disabled={disabled} onClick={()=>pick("media")}>{media.available?"Media folder":"Choose media folder"}</button>
    <small>{media.available?media.name:"Pick a folder on this device"}</small>
  </div>:<p className="mute sm">Files stay in this browser. Back them up before clearing site data.</p>;
  if(storage)return <details className="media-storage" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Local media and backups</summary>
    {open&&<>{folder}
      {storage&&<details className="media-backup">
        <summary>Local media backup</summary>
        <p className="mute sm">Includes original files and their task/note links. Gallery folder organization and other workspace data are not included. Keep a copy on a different device if you want protection from phone loss.</p>
        {supportsFolder&&<div className="media-actions"><button className="btn sm" type="button" disabled={disabled} onClick={()=>pick("backup")}>Choose backup folder</button><small>{backup.name}</small></div>}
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
      <LegacyExport/>{status}</>}
  </details>;
  return <>
    <button className="btn media-launch" type="button" onClick={()=>{setOpen(true);setAttachedOnly(Boolean(target));}}>
      {target?<Paperclip aria-hidden="true"/>:<Images aria-hidden="true"/>}{target?"Local attachments":"Media library"}
    </button>
    {open&&<Modal title={target?"Local attachments":"Media library"} className={maximized?"media-modal media-maximized":"media-modal"} onClose={()=>{
      if(preview){setPreview(null);setMaximized(false);}else setOpen(false);
    }}>
      {preview?<div className="media-viewer">
        <div className="media-actions"><button className="btn sm" type="button" onClick={()=>{setPreview(null);setMaximized(false);}}>Back to gallery</button>
          <button className="btn sm" type="button" onClick={()=>setMaximized(!maximized)}>{maximized?<Minimize2 aria-hidden="true"/>:<Maximize2 aria-hidden="true"/>}{maximized?"Restore size":"Maximize preview"}</button>
        </div>
        <h3>{preview.name}</h3>
        {imagePreview.test(preview.mime)?<img src={preview.url} alt={preview.name}/>
          :/^video\/(mp4|webm)$/.test(preview.mime)?<video controls src={preview.url}/>
          :/^audio\/(mpeg|mp4|wav|ogg|webm)$/.test(preview.mime)?<audio controls src={preview.url}/>
          :<p className="mute">This format has no in-app preview. The original is unchanged.</p>}
        {!isAndroidLocal?<a className="btn" href={preview.url} download={preview.name}>Download original</a>:<p className="mute sm">The original is in your selected device folder.</p>}
        {!target&&<details className="media-move"><summary>Move to folder</summary>
          <fieldset className="media-note-picker"><legend>Choose destination</legend>
            <div className="media-note-list">{["",...folders].map(destination=><label className="media-note-choice" key={destination}>
              <input type="radio" name="media-move-destination" checked={moveFolder===destination} onChange={()=>setMoveFolder(destination)}/><span>{destination||"Media library root"}</span>
            </label>)}</div>
            <button type="button" className="btn pri" disabled={disabled||moveFolder===null} onClick={()=>{if(moveFolder!==null)act(async()=>{
              await moveMediaToFolder(scope,preview.id,moveFolder);await reload();setPath(moveFolder);setPreview(null);setMaximized(false);setNotice("File moved in the gallery. Original kept in place.");
            });}}>Move file</button>
          </fieldset>
        </details>}
        {!target&&notes.length>0&&<form className="media-actions" onSubmit={event=>{event.preventDefault();
          if(!notes.some(note=>note.id===selectedNote))return;
          act(async()=>{await linkMedia(scope,preview.id,localTarget({kind:"note",id:selectedNote}),true);await reload();setNotice("Attached to note on this device.");});
        }}>
          <fieldset className="media-note-picker"><legend>Attach to an existing note</legend>
            <label className="field">Find a note<input type="search" value={noteSearch} onChange={e=>setNoteSearch(e.target.value)} placeholder="Search note titles"/></label>
            <div className="media-note-list">{notes.filter(note=>note.title.toLowerCase().includes(noteSearch.trim().toLowerCase())).map(note=>
              <label className="media-note-choice" key={note.id}><input type="radio" name="media-linked-note" checked={selectedNote===note.id} onChange={()=>setSelectedNote(note.id)}/><span>{note.title}</span></label>
            )}</div>
            {!notes.some(note=>note.title.toLowerCase().includes(noteSearch.trim().toLowerCase()))&&<p className="mute">No matching notes.</p>}
            <button className="btn pri" disabled={disabled||!selectedNote}>Attach to note</button>
          </fieldset>
        </form>}
      </div>:<>
        <p className="mute sm">Originals and links stay on this device. They don’t sync across devices.</p>
        <div className="media-toolbar">{folder}
          <button className="btn pri" type="button" disabled={!canImport} onClick={()=>upload.current?.click()}><Upload aria-hidden="true"/>{target?"Import and attach":"Import files"}</button>
          <input ref={upload} type="file" multiple hidden aria-label="Import original files" onChange={e=>{
            const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value="";
            if(files.length)act(async()=>{await importMedia(scope,files.map(file=>({name:file.name,mime:file.type,targets:target?[targetKey]:[],blob:file,folder:target?undefined:path})));await reload();setNotice(`${files.length} original(s) saved locally.`);});
          }}/>
        </div>
        {!target&&<section className="media-folders" aria-label="Gallery folders">
          <nav className="media-actions" aria-label="Folder path">
            <button type="button" className="btn sm" disabled={!path} onClick={()=>{setPath("");setPage(1);}}>Media root</button>
            {path&&path.split("/").map((segment,index,parts)=><button className="btn sm" type="button" key={parts.slice(0,index+1).join("/")} aria-current={index===parts.length-1?"location":undefined} onClick={()=>{setPath(parts.slice(0,index+1).join("/"));setPage(1);}}>{segment}</button>)}
          </nav>
          <button type="button" className="btn sm" disabled={disabled} aria-expanded={creating} onClick={()=>setCreating(!creating)}>New folder</button>
          {creating&&<form className="media-actions" onSubmit={event=>{event.preventDefault();act(async()=>{const folder=await createMediaFolder(scope,path,folderName);setFolders(await listMediaFolders(scope));setPath(folder);setPage(1);setFolderName("");setCreating(false);});}}>
            <label className="field">Folder name<input value={folderName} maxLength={60} required onChange={event=>setFolderName(event.target.value)}/></label>
            <button className="btn pri" disabled={disabled}>Create folder</button>
          </form>}
          <div className="media-actions">{folders.filter(folder=>folder.slice(0,Math.max(folder.lastIndexOf("/"),0))===path).map(folder=>
            <button key={folder} className="btn sm media-folder" type="button" onClick={()=>{setPath(folder);setPage(1);}}><Folder aria-hidden="true"/>{folder.slice(folder.lastIndexOf("/")+1)}</button>
          )}</div>
        </section>}
        <div className="media-filters"><label className="field">Search files<span className="media-search"><Search aria-hidden="true"/><input type="search" placeholder="File name" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></span></label>
          <div className="media-type-filters" role="group" aria-label="File type">
            {([["all","All files"],["image","Images"],["video","Videos"],["audio","Audio"],["other","Other"]] as const).map(([key,label])=>
              <button className="btn sm" type="button" key={key} aria-pressed={type===key} onClick={()=>{setType(key);setPage(1);}}>{label}</button>
            )}
          </div>
        </div>
        {target&&<label className="media-toggle"><input type="checkbox" checked={attachedOnly} onChange={e=>{setAttachedOnly(e.target.checked);setPage(1);}}/> Show attached only</label>}
        {!visible.length&&<div className="media-empty"><Images aria-hidden="true"/><b>{rows.length?"No matching files":"No local files yet"}</b><small>{rows.length?"Try different filters.":"Import up to 25 MiB per file."}</small></div>}
        <ul className="media-gallery">{visible.map(item=>{
          const attached=item.targets.includes(targetKey);
          return <li key={item.id}><button className="media-tile" type="button" disabled={disabled} aria-label={`Preview ${item.name}`} onClick={()=>act(async()=>{
            const blob=await readMedia(scope,item);setSelectedNote("");setNoteSearch("");setMoveFolder(null);setPreview({id:item.id,name:item.name,mime:item.mime,url:URL.createObjectURL(blob)});
          })}><Thumbnail scope={scope} item={item}/><span><strong>{item.name}</strong><small>{(item.size/1048576).toFixed(2)} MiB{attached?" · Attached":""}</small></span></button>
          {target&&<button type="button" className="btn sm" disabled={disabled} aria-label={`${attached?"Detach":"Attach"} ${item.name}`} onClick={()=>act(async()=>{await linkMedia(scope,item.id,targetKey,!attached);await reload();})}>{attached?"Detach":"Attach"}</button>}</li>;
        })}</ul>
        {visible.length<matching.length&&<button type="button" className="btn" onClick={()=>setPage(page+1)}>Show more files</button>}
      </>}
      {status}
    </Modal>}
  </>;
}
