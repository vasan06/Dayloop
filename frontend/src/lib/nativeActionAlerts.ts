import { Capacitor, registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { firebaseAuth } from "./firebase";
import type { UpcomingAlert } from "./notifications";

type Ticket={key:string;ticket:string;measurement_type?:string;note_required?:boolean};
type NativeAlert={id:number;owner:string;kind:string;sourceId:string;ticket:string;measurement?:string;noteRequired:boolean;title:string;body:string;when:number;channelId:string;urgent:boolean;url:string};
const plugin=registerPlugin<{
  setOwner(options:{owner:string}):Promise<void>;
  clear():Promise<void>;
  replace(options:{items:NativeAlert[]}):Promise<void>;
  show(options:{alert:NativeAlert}):Promise<void>;
  consumeOpenPath():Promise<{path?:string}>;
}>("DayLoopNotifications");
const active=()=>Capacitor.getPlatform()==="android"&&Capacitor.isPluginAvailable("DayLoopNotifications");
let scheduledIds=new Set<number>();
let scheduledOwner:string|null=null;
const cache=new Map<string,{owner:string;when:number;ticket:Ticket}>();
function deviceId(){
  const key="dayloop:native-action-device";
  let value=localStorage.getItem(key);
  if(!value){value=crypto.randomUUID();localStorage.setItem(key,value);}
  return value;
}
function endpoint(){
  const base=String(import.meta.env.VITE_API_URL||"").replace(/\/+$/,"");
  const url=new URL(base+"/notifications/native-action");
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||url.pathname!=="/api/v1/notifications/native-action")throw new Error("Action endpoint unavailable");
  return url.href;
}
export async function setActionOwner(owner:string|null){
  if(!active())return;
  await plugin.setOwner({owner:owner??""});
  for(const [key,value] of cache)if(value.owner!==owner)cache.delete(key);
}
export async function clearActionAlerts(){
  if(!active())return;
  await plugin.clear();
  cache.clear();scheduledIds.clear();scheduledOwner=null;
  if(!firebaseAuth?.currentUser)return;
  // Best effort server revocation is device-specific; local work is already cancelled.
  try{
    const {apiRequest}=await import("./api");
    await apiRequest("/notifications/native-tickets/revoke",{method:"POST",body:JSON.stringify({device_id:deviceId()}),signal:AbortSignal.timeout(2000)});
  }catch{/* No network: old tickets expire and native owner checks deny use. */}
}
async function prepare(items:UpcomingAlert[],owner:string,channelId:string,idFor:(key:string)=>number):Promise<NativeAlert[]>{
  if(!active()||firebaseAuth?.currentUser?.uid!==owner)return [];
  const url=endpoint();
  await setActionOwner(owner);
  const candidates=items.filter(item=>item.sourceType&&item.sourceId);
  const missing=candidates.filter(item=>{const saved=cache.get(item.key);return !saved||saved.owner!==owner||saved.when!==item.when;});
  if(missing.length){
    const {apiRequest}=await import("./api");
    const result=await apiRequest<{items:Ticket[]}>("/notifications/native-tickets",{method:"POST",body:JSON.stringify({device_id:deviceId(),items:missing.map(item=>({key:item.key,source_type:item.sourceType,source_id:item.sourceId,scheduled_at:new Date(item.when).toISOString()}))})});
    if(firebaseAuth?.currentUser?.uid!==owner)return [];
    for(const ticket of result.items){const item=missing.find(value=>value.key===ticket.key);if(item)cache.set(ticket.key,{owner,when:item.when,ticket});}
  }
  const result:NativeAlert[]=[];
  for(const item of candidates){
    const saved=cache.get(item.key);
    if(!saved||saved.owner!==owner||saved.when!==item.when)continue;
    result.push({id:idFor(item.key),owner,kind:item.sourceType!,sourceId:item.sourceId!,ticket:saved.ticket.ticket,
      measurement:saved.ticket.measurement_type,noteRequired:Boolean(saved.ticket.note_required),title:item.title.slice(0,200),body:item.body.slice(0,500),when:item.when,
      channelId,urgent:item.priority==="urgent"||item.priority==="high",url});
  }
  for(const [key,value] of cache)if(value.when<Date.now()-86400000)cache.delete(key);
  return result;
}
export async function replaceActionAlerts(items:UpcomingAlert[],owner:string|null,channelId:string,idFor:(key:string)=>number):Promise<Set<number>>{
  if(!active()||!owner)return new Set();
  try{
    const alerts=await prepare(items,owner,channelId,idFor);
    if(firebaseAuth?.currentUser?.uid!==owner)return new Set();
    await plugin.replace({items:alerts});
    scheduledOwner=owner;scheduledIds=new Set(alerts.map(item=>item.id));return new Set(scheduledIds);
  }catch{
    // If the API is unavailable, leave existing native schedules intact; callers can
    // provide non-actionable fallback notifications for new reminders.
    return scheduledOwner===owner?new Set(items.map(item=>idFor(item.key)).filter(id=>scheduledIds.has(id))):new Set();
  }
}
export async function showActionAlert(item:UpcomingAlert,owner:string|null,channelId:string,idFor:(key:string)=>number):Promise<boolean>{
  if(!active()||!owner)return false;
  try{
    const [alert]=await prepare([item],owner,channelId,idFor);
    if(!alert||firebaseAuth?.currentUser?.uid!==owner)return false;
    await plugin.show({alert});
    return true;
  }catch{return false;}
}
export async function listenForNativeAlertOpen(onOpen:(path:string)=>void):Promise<()=>void>{
  if(!active())return ()=>{};
  const open=async()=>{try{const {path}=await plugin.consumeOpenPath();if(path)onOpen(path);}catch{/* No pending notification click. */}};
  const listener=await App.addListener("resume",()=>{void open();});
  const urlListener=await App.addListener("appUrlOpen",()=>{void open();});
  await open();
  return ()=>{void listener.remove(); void urlListener.remove();};
}
