import { Capacitor, registerPlugin } from "@capacitor/core";
import { firebaseAuth } from "./firebase";

export const MAX_MEDIA = 25 * 1024 * 1024;
export type Target = {kind:"note"|"task"; id:string};
type Purpose = "media" | "backup";
type Where = "directory" | "browser";
export type MediaEntry = {id:string; name:string; mime:string; size:number; where:Where; targets:string[]; addedAt:number; blob?:Blob; folder?:string};
type FileHandle = {getFile():Promise<File>; createWritable():Promise<{write(data:Blob):Promise<void>;close():Promise<void>;abort():Promise<void>}>};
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
async function updateCatalog(scope:string, edit:(entries:MediaEntry[])=>MediaEntry[]) {
  const connection=await openDB();
  return new Promise<void>((resolve,reject)=>{
    const t=connection.transaction("vault","readwrite");
    const store=t.objectStore("vault"), key=catalog(scope), req=store.get(key);
    req.onsuccess=()=>{try {store.put(edit(req.result??[]),key);} catch(e) {reject(e);t.abort();}};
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
async function writeFile(scope:string,purpose:Purpose,name:string,blob:Blob) {
  if (native) {
    try {
      for(let off=0;off<blob.size;off+=chunk) {
        const data=base64(new Uint8Array(await blob.slice(off,off+chunk).arrayBuffer()));
        await plugin.writeChunk({scope,purpose,name,data,offset:off});
      }
    } catch(error) {await plugin.removeFile({scope,purpose,name}).catch(()=>{});throw error;}
    return;
  }
  const folder=await requireFolder(scope,purpose);
  const file=await folder.getFileHandle(name,{create:true});
  const writer=await file.createWritable();
  try {await writer.write(blob);await writer.close();}
  catch(error) {await writer.abort().catch(()=>{});await folder.removeEntry(name).catch(()=>{});throw error;}
}
async function deleteFile(scope:string,purpose:Purpose,name:string) {
  if(native) await plugin.removeFile({scope,purpose,name});
  else await (await requireFolder(scope,purpose)).removeEntry(name);
}
export function saveLocalBackup(scope:string,blob:Blob) {
  const name=crypto.randomUUID()+".dayloop";
  return writeFile(scope,"backup",name,blob).then(()=>name);
}
export async function readMedia(scope:string,entry:MediaEntry) {
  if(entry.where==="browser" && entry.blob) return entry.blob;
  const name=entry.id+".media";
  if(!native) {
    const file=await (await (await requireFolder(scope,"media")).getFileHandle(name)).getFile();
    if(file.size!==entry.size) throw new Error("The local original changed. Restore a backup or import it again.");
    return new Blob([file],{type:entry.mime});
  }
  const parts:Uint8Array<ArrayBuffer>[]=[];
  let off=0;
  while(off<entry.size) {
    const response=await plugin.readChunk({scope,purpose:"media",name,offset:off,limit:Math.min(chunk,entry.size-off)});
    const bytes=Uint8Array.from(atob(response.data),c=>c.charCodeAt(0));
    if(!bytes.length || off+bytes.length>entry.size || (response.eof!==(off+bytes.length===entry.size))) throw new Error("The local original changed or could not be read.");
    parts.push(bytes);off+=bytes.length;
  }
  return new Blob(parts,{type:entry.mime});
}
export type ImportItem={name:string;mime:string;targets:string[];blob:Blob;folder?:string};
export async function importMedia(scope:string,items:ImportItem[]) {
  if(items.some(i=>i.blob.size<=0 || i.blob.size>MAX_MEDIA)) throw new Error("Select nonempty files up to 25 MiB each.");
  const where:Where=canPickFolder()?"directory":"browser";
  if(where==="directory" && !(await folderStatus(scope,"media")).available) throw new Error("Choose or reconnect your media folder first.");
  const newEntries:MediaEntry[]=[];
  try {
    for(const i of items) {
      const entry:MediaEntry={id:crypto.randomUUID(),name:i.name.slice(0,255),mime:i.mime||"application/octet-stream",size:i.blob.size,where,targets:[...new Set(i.targets)],addedAt:Date.now(),folder:i.folder};
      if(where==="directory") await writeFile(scope,"media",entry.id+".media",i.blob);
      else entry.blob=i.blob;
      newEntries.push(entry);
    }
    await updateCatalog(scope,old=>[...old,...newEntries]);
  } catch(error) {
    if(where==="directory") await Promise.allSettled(newEntries.map(e=>deleteFile(scope,"media",e.id+".media")));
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
