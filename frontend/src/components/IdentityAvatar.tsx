import {useEffect,useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {activeLocalOwner} from "../lib/localMedia";
import {Modal} from "./ui";
import "../styles/profile-art.css";

const artwork = [{"name":"Terracotta dusk","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#f5dcc8\"/><circle cx=\"153\" cy=\"61\" r=\"37\" fill=\"#df744b\"/><path d=\"M0 91Q49 67 94 99T240 88V140H0Z\" fill=\"#43585c\"/><path d=\"M0 115Q68 76 140 114t100-7v33H0Z\" fill=\"#213d3c\"/><path d=\"M0 129Q85 106 125 127t115-7v20H0Z\" fill=\"#819081\"/><path d=\"M14 33h35m-18 6h45\" stroke=\"#fff3e6\" stroke-width=\"2\" stroke-linecap=\"round\"/></svg>"},{"name":"Blue tide","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#d3e3df\"/><circle cx=\"184\" cy=\"34\" r=\"17\" fill=\"#f4e1aa\"/><path d=\"M0 72Q48 45 97 83T240 59v81H0Z\" fill=\"#619a9e\"/><path d=\"M0 103q56-46 115-1t125-13v51H0Z\" fill=\"#146471\"/><path d=\"M0 130q55-39 124-9t116-3v22H0Z\" fill=\"#203f59\"/><path d=\"M8 106q55-41 106-7t106-2\" fill=\"none\" stroke=\"#cfebe5\" stroke-width=\"3\"/></svg>"},{"name":"Fern house","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#e7e5ba\"/><circle cx=\"182\" cy=\"32\" r=\"47\" fill=\"#d2d698\"/><path d=\"M87 145Q118 82 174 18M124 84Q96 39 64 42q2 35 60 42m16-24q25-36 54-25-4 27-54 25M103 109Q63 60 41 75q4 30 62 34m14-17q47-36 73-16-19 28-73 16m-25 34q38-24 66-10-21 23-66 10\" fill=\"#41765e\" stroke=\"#315942\" stroke-width=\"3\"/></svg>"},{"name":"Moon ridge","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#283457\"/><circle cx=\"169\" cy=\"52\" r=\"30\" fill=\"#e6d7f7\"/><circle cx=\"180\" cy=\"39\" r=\"26\" fill=\"#283457\"/><path d=\"M0 104l37-35 26 23 42-45 69 60 29-30 37 28v35H0Z\" fill=\"#757eab\"/><path d=\"M0 116l64-19 62 26 42-18 72 13v22H0Z\" fill=\"#182844\"/><path d=\"M58 24v13m-6-6h12m146 28v9m-5-5h10\" stroke=\"#e6d7f7\" stroke-linecap=\"round\"/></svg>"}];
const defaultChoice={art:0};
type Appearance={art:number;photo?:Blob};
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
  return {owner,appearance:data.data??defaultChoice};
}
function Artwork({index}:{index:number}){
  const selected=artwork[index]??artwork[0];
  return <img alt="" src={"data:image/svg+xml,"+encodeURIComponent(selected.source)} />;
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
    <img alt="" src={image.url}/>:<Artwork index={appearance.art}/>;
}
export default function IdentityAvatar({className=""}:{className?:string}){
  const {owner,appearance}=useAppearance();
  return <span aria-hidden="true" className={"identity-avatar identity-art "+className}><ImageView owner={owner} appearance={appearance}/></span>;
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
export function AvatarEditor(){const {owner,appearance}=useAppearance();return <Editor key={owner} owner={owner} appearance={appearance}/>;}
function Editor({owner,appearance}:{owner:string;appearance:Appearance}){
  const client=useQueryClient(), input=useRef<HTMLInputElement>(null);
  const [draft,setDraft]=useState<Appearance|null>(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [notice,setNotice]=useState("");
  async function save(value:Appearance){
    setBusy(true);setError("");
    try{
      if(!owner||owner!==activeLocalOwner())return;
      const saved=await access(owner,value);
      if(owner===activeLocalOwner()){client.setQueryData(key(owner),saved);setDraft(null);setNotice("Profile image saved on this device.");}
    }catch{setError("Could not save the profile image. Please try again.");}
    finally{setBusy(false);}
  }
  return <div className="profile-art-entry"><button type="button" className="btn" disabled={!owner} onClick={()=>{setError("");setNotice("");setDraft(appearance);}}>Change profile image</button>
    {notice&&<p role="status" className="mute sm">{notice}</p>}
    {draft&&<Modal title="Profile image" className="profile-art-dialog" onClose={()=>{if(!busy)setDraft(null);}}>
      <p className="mute">Pick an illustration or use your own photo. Your selection stays on this device.</p>
      <div className="profile-art-preview"><ImageView appearance={draft} owner={owner}/><div><strong>{draft.photo?"Your photo":artwork[draft.art]?.name}</strong><small>Preview in your profile and menu</small></div></div>
      <div className="profile-art-uploads"><button type="button" className="btn" disabled={busy} onClick={()=>input.current?.click()}>{draft.photo?"Replace photo":"Upload photo"}</button>
      {draft.photo&&<button type="button" className="btn ghost" disabled={busy} onClick={()=>setDraft({art:draft.art})}>Remove photo</button>}</div>
      <input ref={input} type="file" hidden aria-label="Choose a profile photo" accept="image/jpeg,image/png,image/webp" onChange={async e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(!file)return;
        setBusy(true);setError("");
        try {const photo=await makePhoto(file);if(owner===activeLocalOwner())setDraft({...draft,photo});}
        catch(e){setError(e instanceof Error?e.message:"The photo could not be loaded.");}
        finally{setBusy(false);}
      }}/>
      <h3>Illustration collection</h3>
      <div className="profile-art-options">{artwork.map((item,index)=><button key={item.name} type="button" disabled={busy} aria-pressed={!draft.photo&&draft.art===index} onClick={()=>setDraft({art:index})}><Artwork index={index}/><span>{item.name}</span></button>)}</div>
      {error&&<p role="alert" className="err">{error}</p>}
      <button type="button" className="btn pri profile-art-save" onClick={()=>void save(draft)} disabled={busy}>{busy?"Working…":"Save profile image"}</button>
    </Modal>}
  </div>;
}
