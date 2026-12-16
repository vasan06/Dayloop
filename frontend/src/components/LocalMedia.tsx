import {useEffect,useRef,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {apiRequest} from "../lib/api";
import {activeLocalOwner,createMediaFolder,listMediaFolders,moveMediaToFolder,canPickFolder,chooseFolder,folderStatus,importMedia,isAndroidLocal,linkMedia,listMedia,localMediaScope,localTarget,type MediaEntry,type Target} from "../lib/localMedia";
import * as localEngine from "../lib/localMedia";
import {exportLocalMedia,restoreLocalMedia} from "../lib/localMediaTransfer";
import {File, FileAudio, Film, Folder, Images, LayoutGrid, List, MoreHorizontal, Maximize2, Minimize2, Paperclip, Search, Upload} from "lucide-react";
import DriveMedia from "./DriveMedia";
import {Modal} from "./ui";
import "../styles/local-media.css";

type Folder={name?:string;available:boolean};
type Legacy={id:string;name:string;file_id:string};
type Preview=MediaEntry & {url:string};
type NoteOption={id:string;title:string};
const imagePreview=/^image\/(png|jpeg|gif|webp|avif|bmp)$/i;
const supportedPreview=/^(video\/(mp4|webm)|audio\/(mpeg|mp4|wav|ogg|webm))$/i;
const MiB=1048576;
const engine=localEngine;
function fileKind(item:MediaEntry){return item.mime.startsWith("image/")?"Image":item.mime.startsWith("video/")?"Video":item.mime.startsWith("audio/")?"Audio":"File";}
function Thumbnail({scope,item}:{scope:string;item:MediaEntry}) {
  const node=useRef<HTMLSpanElement>(null);
  const [thumb,setThumb]=useState<{item:MediaEntry;url:string}|null>(null);
  useEffect(()=>{
    if(!imagePreview.test(item.mime)||item.size>2*MiB||!node.current)return;
    let url="",active=true;
    function load(){void engine.readMedia(scope,item,2*MiB).then(blob=>{if(active){url=URL.createObjectURL(blob);setThumb({item,url});}}).catch(()=>{});}
    const observer=typeof IntersectionObserver==="undefined"?null:new IntersectionObserver(records=>{
      if(records.some(record=>record.isIntersecting)){observer?.disconnect();load();}
    },{rootMargin:"100px"});
    if(observer)observer.observe(node.current);else load();
    return ()=>{active=false;observer?.disconnect();if(url)URL.revokeObjectURL(url);};
  },[item,scope]);
  const Icon=item.mime.startsWith("video/")?Film:item.mime.startsWith("audio/")?FileAudio:item.mime.startsWith("image/")?Images:File;
  return <span className="media-tile-thumb" ref={node}>{thumb?.item===item?<img src={thumb.url} alt="" loading="lazy"/>:<Icon aria-hidden="true"/>}</span>;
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
      <p className="mute sm">Already stored in Drive? Download the original from your own Drive account, then import it into DayLoop. Old attachment links are separate from new optional Drive copies.</p>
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
  const [exportFormat,setExportFormat]=useState<"zip"|"files"|"csv">("zip");
  const [backup,setBackup]=useState<Folder>({available:false});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [search,setSearch]=useState("");
  const [attachedOnly,setAttachedOnly]=useState(false);
  const [type,setType]=useState("all");
  const [grid,setGrid]=useState(false);
  const [fileActions,setFileActions]=useState<MediaEntry|null>(null);
  const [fileCommand,setFileCommand]=useState<"move"|"attach"|"drive"|null>(null);
  const [driveOpen,setDriveOpen]=useState(false);
  const [rename,setRename]=useState<string|null>(null);
  const [deleteConfirm,setDeleteConfirm]=useState(false);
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
  function showFile(item:MediaEntry){
    setSelectedNote("");setNoteSearch("");setMoveFolder(null);
    setFileActions(null);
    setPreview({...item,url:""});
    if((imagePreview.test(item.mime)||supportedPreview.test(item.mime))&&item.size<=8*MiB)act(async()=>{
      const blob=await engine.readMedia(scope,item,8*MiB);
      const url=URL.createObjectURL(blob);
      setPreview(current=>{
        if(current?.id!==item.id){URL.revokeObjectURL(url);return current;}
        return {...item,url};
      });
    });
  }
  function closeActions(){
    setFileActions(null);setFileCommand(null);setRename(null);setDeleteConfirm(false);
    setMoveFolder(null);setSelectedNote("");setNoteSearch("");
  }
  function openActions(item:MediaEntry){
    closeActions();setPreview(null);setMaximized(false);setFileActions(item);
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
        <p className="mute sm">Restore-ready ZIP includes originals, gallery folders and task/note links. Other workspace data is not included.</p>
        {supportsFolder&&<div className="media-actions"><button className="btn sm" type="button" disabled={disabled} onClick={()=>pick("backup")}>Choose backup folder</button><small>{backup.name}</small></div>}
        <fieldset className="media-export-formats"><legend>Export format</legend>
          {([["zip","ZIP archive","Originals, folders and links in one restorable backup."],
            ["files","Originals-only ZIP","Unchanged files in readable folders, without DayLoop attachment links."],
            ["csv","CSV inventory","Names, sizes, locations, and attachment links. No file contents."]] as const).map(([format,label,description])=><label key={format}>
              <input type="radio" name="media-export-format" checked={exportFormat===format} onChange={()=>setExportFormat(format)}/>
              <span><strong>{label}</strong><small>{description}</small></span>
            </label>)}
        </fieldset>
        {isAndroidLocal&&!backup.available&&<p className="mute sm">
          Choose a backup folder on this device before exporting.
        </p>}
        <button className="btn" type="button" disabled={disabled||!rows.length||(isAndroidLocal&&!backup.available)}
          onClick={()=>act(async()=>setNotice(await exportLocalMedia(scope,exportFormat)))}>Export media</button>
        <label className="field">Restore a backup (adds copies)
          <input type="file" accept=".zip,.dayloop" disabled={!canImport} onChange={e=>{
            const file=e.currentTarget.files?.[0];e.currentTarget.value="";
            if(file)act(async()=>{const count=await restoreLocalMedia(scope,file);await reload();setNotice(`${count} original(s) restored.`);});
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
      if(preview){setPreview(null);setMaximized(false);}else if(fileActions)closeActions();else if(driveOpen)setDriveOpen(false);else setOpen(false);
    }}>
      {fileActions?<section className="media-file-actions" aria-label="File actions">
        <button className="btn" type="button" onClick={closeActions}>Back to files</button>
        <h3>{fileActions.name}</h3>
        {fileCommand&&<button className="btn ghost" type="button" onClick={()=>setFileCommand(null)}>Back to actions</button>}
        {rename!==null?<form className="media-actions" onSubmit={event=>{event.preventDefault();act(async()=>{
          await engine.renameMedia(scope,fileActions.id,rename);await reload();closeActions();setNotice("File renamed.");
        });}}><label className="field">File name<input value={rename} onChange={event=>setRename(event.target.value)} maxLength={255} required/></label><button className="btn pri" disabled={disabled}>Save name</button></form>
        :deleteConfirm?<div role="group" aria-label="Confirm file removal"><p>Remove this DayLoop copy and its links? Files outside DayLoop are not deleted.</p>
          <button className="btn" type="button" onClick={()=>setDeleteConfirm(false)}>Cancel</button>
          <button className="btn pri" type="button" disabled={disabled} onClick={()=>act(async()=>{
            await engine.removeMedia(scope,fileActions.id);await reload();closeActions();setNotice("File removed from DayLoop.");
          })}>Delete file</button></div>
        :fileCommand==="drive"?<DriveMedia owner={owner} scope={scope} entry={fileActions} targets={[]} canImport={canImport} onImported={reload}/>
        :fileCommand==="move"?<div className="media-actions file-command-pane"><fieldset className="media-note-picker"><legend>Choose destination</legend>
            <div className="media-note-list">{["",...folders].filter(destination=>destination!==(fileActions.folder??"")).map(destination=><label className="media-note-choice" key={destination}>
              <input type="radio" name="media-move-destination" checked={moveFolder===destination} onChange={()=>setMoveFolder(destination)}/><span>{destination||"Media library root"}</span>
            </label>)}</div>
            <button type="button" className="btn pri" disabled={disabled||moveFolder===null} onClick={()=>{if(moveFolder!==null)act(async()=>{
              await moveMediaToFolder(scope,fileActions.id,moveFolder);await reload();setPath(moveFolder);closeActions();setNotice("File moved in the gallery. Original kept in place.");
            });}}>Move file</button>
          </fieldset></div>
        :fileCommand==="attach"?<form className="media-actions" onSubmit={event=>{event.preventDefault();
          if(!notes.some(note=>note.id===selectedNote))return;
          act(async()=>{await linkMedia(scope,fileActions.id,localTarget({kind:"note",id:selectedNote}),true);await reload();setFileCommand(null);setNotice("Attached to note on this device.");});
        }}>
          <fieldset className="media-note-picker"><legend>Attach to an existing note</legend>
            <label className="field">Find a note<input type="search" value={noteSearch} onChange={e=>setNoteSearch(e.target.value)} placeholder="Search note titles"/></label>
            <div className="media-note-list">{notes.filter(note=>note.title.toLowerCase().includes(noteSearch.trim().toLowerCase())).map(note=>
              <label className="media-note-choice" key={note.id}><input type="radio" name="media-linked-note" checked={selectedNote===note.id} onChange={()=>setSelectedNote(note.id)}/><span>{note.title}</span></label>
            )}</div>
            {!notes.some(note=>note.title.toLowerCase().includes(noteSearch.trim().toLowerCase()))&&<p className="mute">No matching notes.</p>}
            <button className="btn pri" disabled={disabled||!selectedNote}>Attach to note</button>
          </fieldset>
        </form>
        :<div className="media-file-command-list">
          <button className="btn" type="button" onClick={()=>setRename(fileActions.name)}>Rename</button>
          {!target&&folders.some(folder=>folder!==(fileActions.folder??""))||!target&&!!fileActions.folder
            ?<button className="btn" type="button" disabled={disabled} onClick={()=>{setMoveFolder(null);setFileCommand("move");}}>Move to folder</button>:null}
          {!target&&notes.length>0&&<button className="btn" type="button" disabled={disabled} onClick={()=>{setSelectedNote("");setNoteSearch("");setFileCommand("attach");}}>Attach to note</button>}
          {!target&&fileActions.size>0&&<button className="btn" type="button" disabled={disabled} onClick={()=>setFileCommand("drive")}>Copy to Drive</button>}
          <button className="btn" type="button" disabled={disabled} onClick={()=>act(async()=>{
            await engine.duplicateMedia(scope,fileActions.id);await reload();closeActions();setNotice("Copy created.");
          })}>Duplicate</button>
          <label className="field">Replace original<input type="file" disabled={disabled} onChange={event=>{
            const file=event.currentTarget.files?.[0];event.currentTarget.value="";
            if(file)act(async()=>{await engine.replaceMedia(scope,fileActions.id,file);await reload();closeActions();setNotice("Original replaced. Links kept.");});
          }}/></label>
          <button className="btn" type="button" onClick={()=>setDeleteConfirm(true)}>Delete</button>
        </div>}
      </section>:driveOpen?<section className="media-file-actions">
        <button className="btn" type="button" onClick={()=>setDriveOpen(false)}>Back to files</button>
        <DriveMedia owner={owner} scope={scope} folder={path} targets={[]} canImport={canImport} onImported={reload}/>
      </section>:preview?<div className="media-viewer">
        <div className="media-actions"><button className="btn sm" type="button" onClick={()=>{setPreview(null);setMaximized(false);}}>Back to gallery</button>
          <button className="btn sm" type="button" onClick={()=>setMaximized(!maximized)}>{maximized?<Minimize2 aria-hidden="true"/>:<Maximize2 aria-hidden="true"/>}{maximized?"Restore size":"Maximize preview"}</button>
        </div>
        <h3>{preview.name}</h3>
        {preview.url&&imagePreview.test(preview.mime)?<img src={preview.url} alt={preview.name}/>
          :preview.url&&/^video\/(mp4|webm)$/.test(preview.mime)?<video controls src={preview.url}/>
          :preview.url&&/^audio\/(mpeg|mp4|wav|ogg|webm)$/.test(preview.mime)?<audio controls src={preview.url}/>
          :<p className="mute">{busy?"Loading preview…":"No in-app preview for this type or file size."}</p>}
        {isAndroidLocal?<button type="button" className="btn" disabled={disabled} onClick={()=>act(()=>engine.openMediaExternally(scope,preview))}>Open with…</button>
        :<button type="button" className="btn" disabled={disabled} onClick={()=>act(async()=>download(await engine.getBrowserOriginal(scope,preview),preview.name))}>Download original</button>}
        <button className="btn" type="button" disabled={disabled} onClick={()=>openActions(preview)}>File actions</button>
      </div>:<>
        <div className="media-toolbar">
          <span className="media-location"><span aria-hidden="true"/>On device{media.available&&media.name?<> · {media.name}</>:null}</span>
          {!target&&<button type="button" className="btn" disabled={disabled} onClick={()=>setDriveOpen(true)}>Google Drive</button>}
          <button type="button" className="btn media-layout-toggle" aria-label={grid?"List layout":"Grid layout"} onClick={()=>setGrid(!grid)}>{grid?<List aria-hidden="true"/>:<LayoutGrid aria-hidden="true"/>}</button>
          <button className="btn pri" type="button" disabled={!canImport} onClick={()=>upload.current?.click()}><Upload aria-hidden="true"/>{target?"Import and attach":"Import files"}</button>
          <input ref={upload} type="file" multiple hidden aria-label="Import original files" onChange={e=>{
            const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value="";
            if(files.length)act(async()=>{await importMedia(scope,files.map(file=>({name:file.name,mime:file.type,targets:target?[targetKey]:[],blob:file,folder:target?undefined:path})));await reload();setNotice(`${files.length} original(s) saved locally.`);});
          }}/>
        </div>
        {supportsFolder&&!media.available&&<div className="media-setup">{folder}</div>}
        <div className="media-filters"><label className="field">Search files<span className="media-search"><Search aria-hidden="true"/><input type="search" placeholder="File name" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></span></label>
          <div className="media-type-filters" role="group" aria-label="File type">
            {([["all","All files"],["image","Images"],["video","Videos"],["audio","Audio"],["other","Other"]] as const).map(([key,label])=>
              <button className="btn sm" type="button" key={key} aria-pressed={type===key} onClick={()=>{setType(key);setPage(1);}}>{label}</button>
            )}
          </div>
        </div>
        {!target&&<section className="media-folders" aria-label="Gallery folders">
          <div className="media-folder-heading"><nav className="media-folder-path" aria-label="Folder path">
            <button type="button" className="btn sm" disabled={!path} onClick={()=>{setPath("");setPage(1);}}>Media root</button>
            {path&&path.split("/").map((segment,index,parts)=><button className="btn sm" type="button" key={parts.slice(0,index+1).join("/")} aria-current={index===parts.length-1?"location":undefined} onClick={()=>{setPath(parts.slice(0,index+1).join("/"));setPage(1);}}><span aria-hidden="true" className="media-crumb-divider">/</span>{segment}</button>)}
          </nav>
          <button type="button" className="btn sm" disabled={disabled} aria-expanded={creating} onClick={()=>setCreating(!creating)}>New folder</button></div>
          {creating&&<form className="media-actions" onSubmit={event=>{event.preventDefault();act(async()=>{const folder=await createMediaFolder(scope,path,folderName);setFolders(await listMediaFolders(scope));setPath(folder);setPage(1);setFolderName("");setCreating(false);});}}>
            <label className="field">Folder name<input value={folderName} maxLength={60} required onChange={event=>setFolderName(event.target.value)}/></label>
            <button className="btn pri" disabled={disabled}>Create folder</button>
          </form>}
          <div className="media-actions">{folders.filter(folder=>folder.slice(0,Math.max(folder.lastIndexOf("/"),0))===path).map(folder=>
            <button key={folder} className="btn sm media-folder" type="button" onClick={()=>{setPath(folder);setPage(1);}}><Folder aria-hidden="true"/>{folder.slice(folder.lastIndexOf("/")+1)}</button>
          )}</div>
        </section>}
        {target&&<label className="media-toggle"><input type="checkbox" checked={attachedOnly} onChange={e=>{setAttachedOnly(e.target.checked);setPage(1);}}/> Show attached only</label>}
        {!visible.length&&<div className="media-empty"><Images aria-hidden="true"/><b>{rows.length?"No matching files":"No local files yet"}</b><small>{rows.length?"Try different filters.":"Import files from this device."}</small></div>}
        <ul className={`media-gallery ${grid?"media-gallery-grid":"media-gallery-list"}`}>{visible.map(item=>{
          const attached=item.targets.includes(targetKey);
          return <li key={item.id}><button className="media-tile" type="button" disabled={disabled} aria-label={`Preview ${item.name}`} onClick={()=>showFile(item)}><Thumbnail scope={scope} item={item}/><span><strong>{item.name}</strong><small>{fileKind(item)} · {(item.size/MiB).toFixed(2)} MiB{attached?" · Attached":""}</small></span></button>
          <button type="button" className="btn media-more" disabled={disabled} aria-label={`Actions for ${item.name}`} onClick={()=>openActions(item)}><MoreHorizontal size={18} aria-hidden="true"/></button>
          {target&&<button type="button" className="btn sm" disabled={disabled} aria-label={`${attached?"Detach":"Attach"} ${item.name}`} onClick={()=>act(async()=>{await linkMedia(scope,item.id,targetKey,!attached);await reload();})}>{attached?"Detach":"Attach"}</button>}</li>;
        })}</ul>
        {visible.length<matching.length&&<button type="button" className="btn" onClick={()=>setPage(page+1)}>Show more files</button>}
      </>}
      {status}
    </Modal>}
  </>;
}
