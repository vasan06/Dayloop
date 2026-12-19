import {useEffect,useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {UserRound} from "lucide-react";
import {activeLocalOwner} from "../lib/localMedia";
import {Modal} from "./ui";
import "../styles/profile-art.css";

type Appearance={art:number;photo?:Blob;tone?:"original"|"warm"|"cool"};
const defaultChoice:Appearance={art:4,tone:"original"};
let database:Promise<IDBDatabase>|undefined;
function db(){
  return database??=new Promise((resolve,reject)=>{
    const req=indexedDB.open("dayloop-profile-art",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("appearance");
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>{database=undefined;reject(req.error);};
  });
}
async function access(owner:string,value?:Appearance):Promise<Appearance>{
  if(!owner)return defaultChoice;
  const handle=await db();
  return new Promise((resolve,reject)=>{
    const tx=handle.transaction("appearance",value?"readwrite":"readonly");
    const store=tx.objectStore("appearance"), req=value?store.put(value,owner):store.get(owner);
    tx.oncomplete=()=>resolve(value??req.result??defaultChoice);
    tx.onabort=()=>reject(tx.error??new Error("Local storage is unavailable."));
  });
}
const key=(owner:string)=>["identity-appearance",owner] as const;
function useAppearance(){
  const owner=activeLocalOwner();
  const data=useQuery({queryKey:key(owner),queryFn:()=>access(owner),enabled:!!owner,staleTime:Infinity});
  return {owner,appearance:data.data??defaultChoice,loaded:data.isSuccess,loadError:data.isError,retry:()=>{void data.refetch();}};
}
function ImageView({appearance,owner}:{appearance:Appearance;owner:string}){
  const [image,setImage]=useState<{owner:string;photo:Blob;url:string}>();
  useEffect(()=>{
    if(!appearance.photo)return;
    const url=URL.createObjectURL(appearance.photo);
    setImage({owner,photo:appearance.photo,url});
    return ()=>URL.revokeObjectURL(url);
  },[appearance.photo,owner]);
  return image&&image.owner===owner&&image.photo===appearance.photo?
    <img alt="" src={image.url}/>:<span className="identity-neutral"><UserRound aria-hidden="true"/></span>;
}
export default function IdentityAvatar({className=""}:{className?:string}){
  const {owner,appearance}=useAppearance();
  return <span aria-hidden="true" data-tone={"original"} className={"identity-avatar identity-art "+className}><ImageView owner={owner} appearance={appearance}/></span>;
}
async function makePhoto(file:File):Promise<Blob>{
  if(!/^image\/(jpeg|png|webp)$/.test(file.type)||file.size>12*1024*1024)throw new Error("Choose a JPG, PNG or WebP photo up to 12 MiB.");
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const ascii=(i:number,n:number)=>String.fromCharCode(...header.slice(i,i+n));
  const valid=file.type==="image/jpeg"?header[0]===255&&header[1]===216&&header[2]===255:
    file.type==="image/png"?header[0]===137&&ascii(1,3)==="PNG"&&header[4]===13&&header[5]===10&&header[6]===26&&header[7]===10:
    ascii(0,4)==="RIFF"&&ascii(8,4)==="WEBP";
  if(!valid)throw new Error("This file is not a supported photo.");
  const img=await createImageBitmap(file);
  try{
    if(!img.width||!img.height||img.width*img.height>36_000_000)throw new Error("Choose a smaller photo.");
    const canvas=document.createElement("canvas");canvas.width=canvas.height=384;
    const ctx=canvas.getContext("2d");
    if(!ctx)throw new Error("This device could not process the photo.");
    const size=Math.min(img.width,img.height);
    ctx.fillStyle="#f5f3ed";ctx.fillRect(0,0,384,384);
    ctx.drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,384,384);
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("The photo could not be saved.")),"image/jpeg",.88));
  }finally{img.close();}
}
export function AvatarEditor(){
  const appearance=useAppearance();
  return <Editor key={appearance.owner} {...appearance}/>;
}
function Editor({owner,appearance,loaded,loadError,retry}:{owner:string;appearance:Appearance;loaded:boolean;loadError:boolean;retry:()=>void}){
  const client=useQueryClient(), input=useRef<HTMLInputElement>(null);
  const [draft,setDraft]=useState<Appearance|null>(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [notice,setNotice]=useState("");
  async function save(value:Appearance){
    setBusy(true);setError("");
    try{
      if(!owner||owner!==activeLocalOwner())return;
      const {art,photo,tone}=value;
      const saved=await access(owner,{art,photo,tone});
      if(owner===activeLocalOwner()){client.setQueryData(key(owner),saved);setDraft(null);setNotice("Profile image saved on this device.");}
    }catch{setError("Could not save the profile image. Please try again.");}
    finally{setBusy(false);}
  }
  return <div className="profile-art-entry"><button type="button" className="btn" disabled={!owner||!loaded} onClick={()=>{setError("");setNotice("");setDraft(appearance);}}>Change profile image</button>
    {owner&&loadError&&<div className="profile-art-uploads">
      <p className="mute sm" role="alert">Could not load your saved profile image.</p>
      <button type="button" className="btn sm" onClick={retry}>Retry loading profile image</button>
    </div>}
    {notice&&<p role="status" className="mute sm">{notice}</p>}
    {draft&&<Modal title="Profile image" className="profile-art-dialog" onClose={()=>{if(!busy)setDraft(null);}}>
      <p className="mute">Use your own photo or keep the default profile placeholder. Your selection stays on this device.</p>
      <div className="profile-art-preview"><span className="profile-art-sample" data-tone={"original"}><ImageView appearance={draft} owner={owner}/></span><div><strong>{draft.photo?"Your photo":"Default profile"}</strong><small>Preview in your profile and menu</small></div></div>
      <div className="profile-art-uploads"><button type="button" className="btn" disabled={busy} onClick={()=>input.current?.click()}>{draft.photo?"Replace photo":"Upload photo"}</button>
      {draft.photo&&<button type="button" className="btn ghost" disabled={busy} onClick={()=>setDraft({...draft,photo:undefined})}>Remove photo</button>}</div>
      <input ref={input} type="file" hidden aria-label="Choose a profile photo" accept="image/jpeg,image/png,image/webp" onChange={async e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(!file)return;
        setBusy(true);setError("");
        try {const photo=await makePhoto(file);if(owner===activeLocalOwner())setDraft({...draft,photo});}
        catch(e){setError(e instanceof Error?e.message:"The photo could not be loaded.");}
        finally{setBusy(false);}
      }}/>
      {error&&<p role="alert" className="err">{error}</p>}
      <div className="profile-art-footer"><button type="button" className="btn pri profile-art-save" onClick={()=>void save(draft)} disabled={busy}>{busy?"Working…":"Save profile image"}</button></div>
    </Modal>}
  </div>;
}
