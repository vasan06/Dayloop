import { Capacitor, registerPlugin } from "@capacitor/core";
import { firebaseAuth } from "./firebase";

// Legacy backup v1 uses a 25 MiB format limit; local import does not.
export const MAX_MEDIA = 25 * 1024 * 1024;
export type Target = {kind:"note"|"task"; id:string};
type Purpose = "media" | "backup";
type Where = "directory" | "browser";
export type MediaEntry = {id:string; name:string; mime:string; size:number; where:Where; targets:string[]; addedAt:number; blob?:Blob; folder?:string; storageId?:string};
type FileHandle = {getFile():Promise<File>; createWritable():Promise<{write(data:Blob|Uint8Array<ArrayBuffer>):Promise<void>;close():Promise<void>;abort():Promise<void>}>};
type Directory = {name:string; getFileHandle(name:string, options?:{create:boolean}):Promise<FileHandle>; removeEntry(name:string):Promise<void>; isSameEntry(other:Directory):Promise<boolean>; queryPermission(o:{mode:"readwrite"}):Promise<PermissionState>};
type FSWindow = Window & { showDirectoryPicker?:(o:{mode:"readwrite";id:string})=>Promise<Directory> };
const native = Capacitor.getPlatform() === "android";
type Scope = {scope:string; purpose?:Purpose};
const plugin = registerPlugin<{
  pickDirectory(x:Scope & {preserveExisting?:boolean}):Promise<{name:string}>;
  status(x:Scope):Promise<{available:boolean;name?:string}>;
  writeChunk(x:Scope & {name:string;data:string;offset:number}):Promise<void>;
  readChunk(x:Scope & {name:string;offset:number;limit:number}):Promise<{data:string;eof:boolean}>;
  removeFile(x:Scope & {name:string}):Promise<void>;
  openDriveConsent(x:{url:string}):Promise<void>;
  viewFile(x:Scope & {name:string;mime:string}):Promise<void>;
}>("DayLoopLocalMedia");

let db:Promise<IDBDatabase> | undefined;
function openDB() {
  return db ??= new Promise<IDBDatabase>((resolve,reject) => {
    const req = indexedDB.open("dayloop-local-media-v1",1);
    req.onupgradeneeded = () => req.result.createObjectStore("vault");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {db=undefined;reject(req.error);};
  });
}
async function tx<T>(mode:IDBTransactionMode, action:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  const connection = await openDB();
  return new Promise<T>((resolve,reject) => {
    const t = connection.transaction("vault",mode);
    const req = action(t.objectStore("vault"));
    t.oncomplete = () => resolve(req.result);
    t.onabort = () => reject(t.error ?? new Error("Local storage operation was interrupted."));
  });
}
const get = <T>(key:string) => tx("readonly", s=>s.get(key) as IDBRequest<T|undefined>);
const set = <T>(key:string, value:T) => tx("readwrite", s=>s.put(value,key));
const drop = (key:string) => tx("readwrite",s=>s.delete(key));
const catalog = (scope:string) => `catalog:${scope}`;
const folderKey = (scope:string,purpose:Purpose) => `folder:${scope}:${purpose}`;
export const canPickFolder = () => native || !!(window as FSWindow).showDirectoryPicker;
export const isAndroidLocal = native;
export function activeLocalOwner() {
  return firebaseAuth?.currentUser?.uid ?? (import.meta.env.DEV && localStorage.getItem("dayloop:local-access")==="true" ? "local-device" : "");
}
export async function localMediaScope(owner:string) {
  if (!owner) throw new Error("Open a workspace before using local storage.");
  const data = await crypto.subtle.digest("SHA-256",new TextEncoder().encode("DayLoop local media v1:"+owner));
  return Array.from(new Uint8Array(data),n=>n.toString(16).padStart(2,"0")).join("");
}
export function localTarget(t:Target) {return t.kind+":"+t.id;}
export async function listMedia(scope:string) {return (await get<MediaEntry[]>(catalog(scope)) ?? []).slice().sort((a,b)=>b.addedAt-a.addedAt);}
async function updateCatalog(scope:string, edit:(entries:MediaEntry[])=>MediaEntry[], folders:string[] = []) {
  const connection=await openDB();
  return new Promise<void>((resolve,reject)=>{
    const t=connection.transaction("vault","readwrite");
    const store=t.objectStore("vault"), key=catalog(scope), req=store.get(key);
    req.onsuccess=()=>{
      try{
        const next=edit(req.result??[]);
        if(!folders.length){store.put(next,key);return;}
        const folderRequest=store.get(`media-categories:${scope}`);
        folderRequest.onsuccess=()=>{
          try{
            const existing:string[]=folderRequest.result??[], combined=new Map(existing.map(f=>[f.normalize("NFC").toLowerCase(),f]));
            for(const f of folders.slice().sort((a,b)=>a.split("/").length-b.split("/").length)){
              const parts=f.split("/"), label=parts.pop()!;
              const parent=parts.join("/");
              const storedParent=parent?combined.get(parent.normalize("NFC").toLowerCase()):"";
              if(storedParent===undefined)throw new Error("Backup folder parent is missing.");
              const path=storedParent?storedParent+"/"+label:label;
              if(!combined.has(path.normalize("NFC").toLowerCase()))combined.set(path.normalize("NFC").toLowerCase(),path);
            }
            if(combined.size>500)throw new Error("The restored library would exceed 500 folders.");
            store.put([...combined.values()],`media-categories:${scope}`);
            store.put(next.map(e=>e.folder?{...e,folder:combined.get(e.folder.normalize("NFC").toLowerCase())??e.folder}:e),key);
          }catch(error){reject(error);t.abort();}
        };
      }catch(error){reject(error);t.abort();}
    };
    t.oncomplete=()=>resolve();
    t.onabort=()=>reject(t.error??new Error("Local media catalog could not be updated."));
  });
}
export async function folderStatus(scope:string,purpose:Purpose) {
  if (native) return plugin.status({scope,purpose});
  const handle=await get<Directory>(folderKey(scope,purpose));
  return {name:handle?.name,available:!!handle && await handle.queryPermission({mode:"readwrite"})==="granted"};
}
export async function chooseFolder(scope:string,purpose:Purpose,preserveExisting:boolean) {
  // showDirectoryPicker must be called before any asynchronous catalog access.
  if (native) return plugin.pickDirectory({scope,purpose,preserveExisting});
  const win=window as FSWindow;
  if (!win.showDirectoryPicker) throw new Error("Folder selection is not supported here.");
  const selected=await win.showDirectoryPicker({mode:"readwrite",id:`dayloop-${purpose}`});
  const old=await get<Directory>(folderKey(scope,purpose));
  if (preserveExisting && old && !await selected.isSameEntry(old)) throw new Error("Choose your original media folder so existing files remain available.");
  await set(folderKey(scope,purpose),selected);
  return {name:selected.name};
}
async function requireFolder(scope:string,purpose:Purpose) {
  const handle=await get<Directory>(folderKey(scope,purpose));
  if (!handle || await handle.queryPermission({mode:"readwrite"})!=="granted") throw new Error("Choose or reconnect your local folder first.");
  return handle;
}
const chunk = 256 * 1024;
function base64(bytes:Uint8Array) {
  let s="";
  for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
}
type Bytes=Uint8Array<ArrayBuffer>;
const binary=(scope:string,id:string)=>`media-bytes:${scope}:${id}`;
const diskId=(entry:MediaEntry)=>entry.storageId??entry.id;
const diskName=(entry:MediaEntry)=>diskId(entry)+".media";
const failSpace=(error:unknown)=>{
  if(error instanceof DOMException&&error.name==="QuotaExceededError")return new Error("Not enough local space. Free space or choose another storage location.");
  return error;
};
function cleanName(raw:string) {
  const name=raw.trim().normalize("NFC");
  if(!name||name.length>255||/[\\/\u0000-\u001f\u007f]/.test(name)||name==="."||name==="..")throw new Error("Enter a valid file name of up to 255 characters.");
  return name;
}
function mediaFormat(name:string,type:string) {
  if(type&&type!=="application/octet-stream")return type;
  const suffix=name.split(".").pop()?.toLowerCase()??"";
  return ({pdf:"application/pdf",doc:"application/msword",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",xls:"application/vnd.ms-excel",xlsx:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",jpg:"image/jpeg",jpeg:"image/jpeg",png:"image/png",gif:"image/gif",avif:"image/avif",webp:"image/webp",mp4:"video/mp4",webm:"video/webm",mkv:"video/x-matroska",mp3:"audio/mpeg",wav:"audio/wav",txt:"text/plain",csv:"text/csv"} as Record<string,string>)[suffix]??"application/octet-stream";
}
async function deleteFile(scope:string,purpose:Purpose,name:string) {
  if(native) await plugin.removeFile({scope,purpose,name});
  else await (await requireFolder(scope,purpose)).removeEntry(name);
}
export async function localExportWriter(scope:string,extension:"dayloop"|"zip"|"csv") {
  const name=crypto.randomUUID()+"."+extension;
  if(native) {
    let offset=0;
    const stream=new WritableStream<Bytes>({
      async write(data){for(let i=0;i<data.length;i+=chunk){const part=data.subarray(i,i+chunk);await plugin.writeChunk({scope,purpose:"backup",name,data:base64(part),offset});offset+=part.length;}},
      async close(){if(offset===0)await plugin.writeChunk({scope,purpose:"backup",name,data:"",offset:0});},
      async abort(){await deleteFile(scope,"backup",name).catch(()=>{});}
    });
    return {name,stream,discard:()=>deleteFile(scope,"backup",name).catch(()=>{})};
  }
  const folder=await requireFolder(scope,"backup");
  const writer=await (await folder.getFileHandle(name,{create:true})).createWritable();
  const discard=async()=>{await writer.abort().catch(()=>{});await folder.removeEntry(name).catch(()=>{});};
  return {name,stream:new WritableStream<Bytes>({write:data=>writer.write(data),close:()=>writer.close(),abort:discard}),discard};
}
async function writeMediaStream(scope:string,name:string,source:ReadableStream<Bytes>,size:number) {
  const reader=source.getReader();
  let offset=0, writer:Awaited<ReturnType<FileHandle["createWritable"]>>|undefined;
  try {
    if(!native)writer=await (await (await requireFolder(scope,"media")).getFileHandle(name,{create:true})).createWritable();
    for(;;){
      const item=await reader.read(); if(item.done)break;
      if(offset+item.value.length>size)throw new Error("The source changed while copying.");
      if(writer){await writer.write(item.value);offset+=item.value.length;}
      else for(let i=0;i<item.value.length;i+=chunk){const part=item.value.subarray(i,i+chunk);await plugin.writeChunk({scope,purpose:"media",name,data:base64(part),offset});offset+=part.length;}
    }
    if(offset!==size)throw new Error("The source ended before all bytes were saved.");
    if(writer)await writer.close();
    else if(size===0)await plugin.writeChunk({scope,purpose:"media",name,data:"",offset:0});
  } catch(error) {
    await reader.cancel().catch(()=>{});await writer?.abort().catch(()=>{});await deleteFile(scope,"media",name).catch(()=>{});throw failSpace(error);
  } finally {reader.releaseLock();}
}
export async function saveLocalBackup(scope:string,blob:Blob) {
  const dest=await localExportWriter(scope,"dayloop");
  try{await blob.stream().pipeTo(dest.stream);return dest.name;}
  catch(error){await dest.discard();throw failSpace(error);}
}
async function localBlob(scope:string,entry:MediaEntry) {
  const blob=entry.where==="browser"?entry.blob??await get<Blob>(binary(scope,diskId(entry))):await (await (await requireFolder(scope,"media")).getFileHandle(diskName(entry))).getFile();
  if(!blob||blob.size!==entry.size)throw new Error("The local original changed or is unavailable.");
  return blob;
}
export function streamMedia(scope:string,entry:MediaEntry):ReadableStream<Bytes> {
  if(!native||entry.where==="browser"){
    let reader:ReadableStreamDefaultReader<Bytes>|undefined;
    return new ReadableStream<Bytes>({
      async start(){reader=(await localBlob(scope,entry)).stream().getReader();},
      async pull(ctrl){const result=await reader!.read();if(result.done){reader!.releaseLock();ctrl.close();}else ctrl.enqueue(result.value);},
      async cancel(reason){await reader?.cancel(reason);}
    });
  }
  let offset=0;
  return new ReadableStream<Bytes>({
    async pull(ctrl){
      if(offset===entry.size){ctrl.close();return;}
      const value=await plugin.readChunk({scope,purpose:"media",name:diskName(entry),offset,limit:Math.min(chunk,entry.size-offset)});
      const bytes=Uint8Array.from(atob(value.data),c=>c.charCodeAt(0));
      if(!bytes.length||offset+bytes.length>entry.size||value.eof!==(offset+bytes.length===entry.size))throw new Error("The local original changed or could not be read.");
      offset+=bytes.length;ctrl.enqueue(bytes);
    }
  });
}
export function getBrowserOriginal(scope:string,entry:MediaEntry) {
  if(native&&entry.where==="directory")return Promise.reject(new Error("Open the original with an Android app."));
  return localBlob(scope,entry);
}
export async function readMedia(scope:string,entry:MediaEntry,maxBytes=32*1024*1024) {
  if(entry.size>maxBytes)throw new Error("This file is too large for an inline preview. Open the original instead.");
  if(!native||entry.where==="browser"){const b=await localBlob(scope,entry);return b.slice(0,b.size,entry.mime);}
  return new Response(streamMedia(scope,entry),{headers:{"Content-Type":entry.mime}}).blob();
}
export function openDriveConsentInBrowser(url:string) {return plugin.openDriveConsent({url});}
export async function openMediaExternally(scope:string,entry:MediaEntry) {
  if(!native||entry.where!=="directory")throw new Error("Use Download original on this browser.");
  await plugin.viewFile({scope,purpose:"media",name:diskName(entry),mime:entry.mime});
}
export type ImportItem={name:string;mime:string;targets:string[];blob:Blob;folder?:string};
async function storeOriginal(scope:string,entry:MediaEntry,source:Blob|ReadableStream<Bytes>) {
  if(entry.where==="browser"){
    // A picker File can retain a handle to the source on disk. Persist independent
    // bytes before publishing a catalog entry; changing that source must not break this copy.
    const blob = source instanceof File
      ? await new Response(source.stream(), {headers: {"Content-Type": entry.mime}}).blob()
      : source instanceof Blob ? source : await new Response(source).blob();
    if(entry.size!==blob.size)throw new Error("The source changed while copying.");
    await set(binary(scope,diskId(entry)),blob);
  } else await writeMediaStream(scope,diskName(entry),source instanceof Blob?source.stream():source,entry.size);
}
async function cleanOriginal(scope:string,entry:MediaEntry) {
  if(entry.where==="browser"){if(!entry.blob)await drop(binary(scope,diskId(entry)));}
  else await deleteFile(scope,"media",diskName(entry));
}
export async function importMedia(scope:string,items:ImportItem[]) {
  const where:Where=canPickFolder()?"directory":"browser";
  if(where==="directory" && !(await folderStatus(scope,"media")).available) throw new Error("Choose or reconnect your media folder first.");
  const stored:MediaEntry[]=[];
  try{
    for(const item of items){
      const name=cleanName(item.name);
      const entry:MediaEntry={id:crypto.randomUUID(),name,mime:mediaFormat(name,item.mime),size:item.blob.size,where,targets:[...new Set(item.targets)],addedAt:Date.now(),folder:item.folder};
      await storeOriginal(scope,entry,item.blob);stored.push(entry);
    }
    await updateCatalog(scope,old=>[...old,...stored]);
  }catch(error){await Promise.allSettled(stored.map(e=>cleanOriginal(scope,e)));throw failSpace(error);}
}
export async function importMediaStreams(scope:string,items:(Omit<ImportItem,"blob">&{size:number;open:()=>Promise<ReadableStream<Bytes>>})[], folders:string[] = []) {
  const where:Where=canPickFolder()?"directory":"browser";
  if(where==="directory"&&!(await folderStatus(scope,"media")).available)throw new Error("Choose or reconnect your media folder first.");
  const stored:MediaEntry[]=[];
  try{
    for(const item of items){
      if(!Number.isSafeInteger(item.size)||item.size<0)throw new Error("Invalid file size.");
      const name=cleanName(item.name);
      const entry:MediaEntry={id:crypto.randomUUID(),name,mime:mediaFormat(name,item.mime),size:item.size,where,targets:[...new Set(item.targets)],addedAt:Date.now(),folder:item.folder};
      await storeOriginal(scope,entry,await item.open());stored.push(entry);
    }
    await updateCatalog(scope,old=>[...old,...stored],folders);
  }catch(error){await Promise.allSettled(stored.map(e=>cleanOriginal(scope,e)));throw failSpace(error);}
}
function requireEntry(items:MediaEntry[],id:string){const old=items.find(e=>e.id===id);if(!old)throw new Error("File is not in this library.");return old;}
export function renameMedia(scope:string,id:string,raw:string) {
  const name=cleanName(raw);
  return updateCatalog(scope,items=>{requireEntry(items,id);return items.map(e=>e.id===id?{...e,name}:e);});
}
export async function duplicateMedia(scope:string,id:string) {
  const old=requireEntry(await listMedia(scope),id), ext=old.name.lastIndexOf(".");
  const name=ext>0?old.name.slice(0,ext).slice(0,214)+" copy"+old.name.slice(ext).slice(0,35):old.name.slice(0,249)+" copy";
  const next:MediaEntry={...old,id:crypto.randomUUID(),storageId:undefined,blob:undefined,name,targets:[],addedAt:Date.now()};
  try{await storeOriginal(scope,next,old.where==="browser"?await localBlob(scope,old):streamMedia(scope,old));await updateCatalog(scope,items=>{requireEntry(items,id);return [...items,next];});return next;}
  catch(error){await cleanOriginal(scope,next).catch(()=>{});throw failSpace(error);}
}
export async function replaceMedia(scope:string,id:string,file:File) {
  const old=requireEntry(await listMedia(scope),id);
  const newType=mediaFormat(file.name,file.type);
  const next:MediaEntry={...old,storageId:crypto.randomUUID(),blob:undefined,size:file.size,mime:newType};
  try{await storeOriginal(scope,next,file);
    await updateCatalog(scope,items=>{const current=requireEntry(items,id);if(diskId(current)!==diskId(old))throw new Error("File changed. Try again.");
      return items.map(e=>e.id===id?{...e,storageId:next.storageId,blob:undefined,size:next.size,mime:newType}:e);});
  }catch(error){await cleanOriginal(scope,next).catch(()=>{});throw failSpace(error);}
  await cleanOriginal(scope,old).catch(()=>{});
}
export async function removeMedia(scope:string,id:string) {
  const old=requireEntry(await listMedia(scope),id);
  await updateCatalog(scope,items=>{if(diskId(requireEntry(items,id))!==diskId(old))throw new Error("File changed. Try again.");return items.filter(e=>e.id!==id);});
  try{await cleanOriginal(scope,old);}catch(error){
    await updateCatalog(scope,items=>items.some(e=>e.id===id)?items:[...items,old]);
    throw error;
  }
}
export function linkMedia(scope:string,id:string,target:string,linked:boolean) {
  return updateCatalog(scope,entries=>entries.map(e=>e.id!==id?e:{...e,targets:linked?[...new Set([...e.targets,target])]:e.targets.filter(t=>t!==target)}));
}

export async function listMediaFolders(scope:string):Promise<string[]> {
  return await get<string[]>(`media-categories:${scope}`) ?? [];
}
export async function createMediaFolder(scope:string,parent:string,raw:string) {
  const name=raw.trim(), path=parent?parent+"/"+name:name;
  if(!name||name.length>60||path.split("/").length>5||/[\\/\u0000-\u001f\u007f]/.test(name)||name==="."||name==="..") throw new Error("Use a folder name of 1–60 characters, up to five levels deep.");
  const connection=await openDB();
  return new Promise<string>((resolve,reject)=>{
    const transaction=connection.transaction("vault","readwrite");
    const store=transaction.objectStore("vault"), key=`media-categories:${scope}`, req=store.get(key);
    req.onsuccess=()=>{
      const paths:string[]=req.result??[];
      if(paths.length>=500||(parent&&!paths.includes(parent))||paths.some(existing=>existing.toLowerCase()===path.toLowerCase())){
        reject(new Error("That folder already exists, is unavailable, or the 500-folder limit was reached."));transaction.abort();return;
      }
      store.put([...paths,path],key);
    };
    transaction.oncomplete=()=>resolve(path);
    transaction.onabort=()=>reject(transaction.error??new Error("Could not create the folder."));
  });
}
export async function moveMediaToFolder(scope:string,id:string,folder:string) {
  if(folder&&!(await listMediaFolders(scope)).includes(folder))throw new Error("Choose an existing media folder.");
  return updateCatalog(scope,entries=>entries.map(entry=>entry.id===id?{...entry,folder}:entry));
}
