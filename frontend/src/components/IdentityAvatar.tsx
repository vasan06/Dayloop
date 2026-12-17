import {useEffect,useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {futureProfileArt} from "../lib/futureProfileArt";
import {collectionArtwork,profileArtCategories,type ProfileArtCategory} from "../lib/profileCollections";
import {activeLocalOwner} from "../lib/localMedia";
import {Modal} from "./ui";
import "../styles/profile-art.css";

const artwork: {name:string;source:string;category:ProfileArtCategory;sample?:number}[] = [{"name":"Terracotta dusk","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#f5dcc8\"/><circle cx=\"153\" cy=\"61\" r=\"37\" fill=\"#df744b\"/><path d=\"M0 91Q49 67 94 99T240 88V140H0Z\" fill=\"#43585c\"/><path d=\"M0 115Q68 76 140 114t100-7v33H0Z\" fill=\"#213d3c\"/><path d=\"M0 129Q85 106 125 127t115-7v20H0Z\" fill=\"#819081\"/><path d=\"M14 33h35m-18 6h45\" stroke=\"#fff3e6\" stroke-width=\"2\" stroke-linecap=\"round\"/></svg>","category":"Nature"},{"name":"Blue tide","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#d3e3df\"/><circle cx=\"184\" cy=\"34\" r=\"17\" fill=\"#f4e1aa\"/><path d=\"M0 72Q48 45 97 83T240 59v81H0Z\" fill=\"#619a9e\"/><path d=\"M0 103q56-46 115-1t125-13v51H0Z\" fill=\"#146471\"/><path d=\"M0 130q55-39 124-9t116-3v22H0Z\" fill=\"#203f59\"/><path d=\"M8 106q55-41 106-7t106-2\" fill=\"none\" stroke=\"#cfebe5\" stroke-width=\"3\"/></svg>","category":"Nature"},{"name":"Fern house","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#e7e5ba\"/><circle cx=\"182\" cy=\"32\" r=\"47\" fill=\"#d2d698\"/><path d=\"M87 145Q118 82 174 18M124 84Q96 39 64 42q2 35 60 42m16-24q25-36 54-25-4 27-54 25M103 109Q63 60 41 75q4 30 62 34m14-17q47-36 73-16-19 28-73 16m-25 34q38-24 66-10-21 23-66 10\" fill=\"#41765e\" stroke=\"#315942\" stroke-width=\"3\"/></svg>","category":"Nature"},{"name":"Moon ridge","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#283457\"/><circle cx=\"169\" cy=\"52\" r=\"30\" fill=\"#e6d7f7\"/><circle cx=\"180\" cy=\"39\" r=\"26\" fill=\"#283457\"/><path d=\"M0 104l37-35 26 23 42-45 69 60 29-30 37 28v35H0Z\" fill=\"#757eab\"/><path d=\"M0 116l64-19 62 26 42-18 72 13v22H0Z\" fill=\"#182844\"/><path d=\"M58 24v13m-6-6h12m146 28v9m-5-5h10\" stroke=\"#e6d7f7\" stroke-linecap=\"round\"/></svg>","category":"Nature"},{"name":"Amber fox","category":"Animals","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#ead8be\"/><circle cx=\"142\" cy=\"44\" r=\"39\" fill=\"#f3bc77\"/><path d=\"M0 120Q51 79 113 112t127-4v32H0\" fill=\"#52705d\"/><path d=\"M38 140q18-49 79-54 62 2 89 54\" fill=\"#97402c\"/><path d=\"M75 66l2-54 49 31 41-32 1 57q6 34-44 58-56-15-49-60\" fill=\"#bd5b34\"/><path d=\"M82 52l2-28 29 21m25-1 23-20-1 28\" fill=\"#efb793\"/><path d=\"M79 80q34-10 45 31 10-41 40-32-2 27-40 45-42-16-45-44\" fill=\"#f6e8cf\"/><path d=\"M97 76q7-4 13 1m28 0q6-5 13-1\" stroke=\"#432820\" stroke-width=\"3\" stroke-linecap=\"round\"/><path d=\"M117 103q7-4 14 0-5 10-14 0\" fill=\"#422d23\"/><path d=\"M18 137q5-26-5-41m11 41q11-25 8-41m187-7q-11 18-7 48\" fill=\"none\" stroke=\"#d8ad77\" stroke-width=\"3\"/></svg>"},{"name":"Moonlit owl","category":"Animals","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#283b59\"/><circle cx=\"142\" cy=\"47\" r=\"39\" fill=\"#ece0b8\"/><path d=\"M0 125l40-23 35 21 38-23 50 26 40-30 37 30v14H0\" fill=\"#536875\"/><path d=\"M68 136q-9-40 15-70l-4-25 22 14q21-13 42-1l19-13-2 25q27 30 16 70H68\" fill=\"#8b7775\"/><path d=\"M80 84q9-27 34-16l9 9 9-9q24-10 34 16-5 45-43 49-37-5-43-49\" fill=\"#ddc7a2\"/><circle cx=\"101\" cy=\"86\" r=\"11\" fill=\"#473847\"/><circle cx=\"144\" cy=\"86\" r=\"11\" fill=\"#473847\"/><circle cx=\"103\" cy=\"84\" r=\"3\" fill=\"#fff0ce\"/><circle cx=\"146\" cy=\"84\" r=\"3\" fill=\"#fff0ce\"/><path d=\"M115 98h16l-8 13Z\" fill=\"#cb8c56\"/><path d=\"M93 115q7 7 14 0m29 0q7 7 14 0\" stroke=\"#9f8a75\" stroke-width=\"2\" fill=\"none\"/><path d=\"M29 34h8m-4-4v8m171 4h11m-5-5v10\" stroke=\"#f0cd96\" stroke-linecap=\"round\"/></svg>"},{"name":"Meadow deer","category":"Animals","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#d8e2cd\"/><circle cx=\"135\" cy=\"60\" r=\"47\" fill=\"#efc679\"/><path d=\"M0 104q42-22 93 6t147-8v38H0\" fill=\"#78956f\"/><path d=\"M87 140q11-27 11-57l-28-11q-14-23 7-19l29 15q20-14 39 1l22-17q21-5 14 14l-31 20q0 33 9 54Z\" fill=\"#a86b48\"/><path d=\"M102 71l-5-29-16-20m16 20 5-16m-4 9-15 0m65 37 5-30 17-20m-17 20-5-18m4 10 14 0\" fill=\"none\" stroke=\"#624b39\" stroke-width=\"4\" stroke-linecap=\"round\"/><path d=\"M110 83q-9 23 13 38 21-12 17-37-18-13-30-1\" fill=\"#eed3ab\"/><path d=\"M110 91h.01m27 0h.01\" stroke=\"#423128\" stroke-linecap=\"round\" stroke-width=\"5\"/><path d=\"M117 109q6-4 12 0-4 7-12 0\" fill=\"#563d31\"/><path d=\"M25 140q3-31 14-38m-6 38q4-20 14-25m156 25q-5-25 9-46\" fill=\"none\" stroke=\"#eccc83\" stroke-width=\"3\"/></svg>"},{"name":"Garden koi","category":"Animals","source":"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 240 140\"><rect width=\"240\" height=\"140\" fill=\"#b9d6cb\"/><path d=\"M0 0h240v140H0Z\" fill=\"#337676\" opacity=\".57\"/><ellipse cx=\"122\" cy=\"86\" rx=\"91\" ry=\"43\" fill=\"none\" stroke=\"#b0d1bb\" opacity=\".55\" stroke-width=\"2\"/><ellipse cx=\"122\" cy=\"84\" rx=\"59\" ry=\"31\" fill=\"none\" stroke=\"#b0d1bb\" opacity=\".55\" stroke-width=\"2\"/><path d=\"M107 24q-18-9-23-21 32 4 43 16 54 1 54 38 0 26-32 39l-38 15q-21 8-42 4 12-23 48-36 34-12 38-22 5-24-36-18Z\" fill=\"#f6e5cd\"/><path d=\"M118 19q25 13 19 21l-11 0-11-12-11-4Zm25 6q37 4 39 32-8-10-24-14-11-8-15-18Zm-20 53q-35 9-52 31l14 6q9-15 45-24-2-9-7-13\" fill=\"#d87858\"/><path d=\"M173 60h.01m-12 14h.01\" stroke=\"#254745\" stroke-width=\"4\" stroke-linecap=\"round\"/><path d=\"M38 31q20-20 37-4l-10 9 13 2q-18 19-40-7m152 71q18-25 35-10l-12 10 9 2q-13 16-32-2\" fill=\"#557c58\"/><circle cx=\"198\" cy=\"36\" r=\"4\" fill=\"#f5ddaa\"/><circle cx=\"31\" cy=\"91\" r=\"4\" fill=\"#f5ddaa\"/></svg>"}];
// IndexedDB stores the numeric index. Append only, keeping saved selections intact.
const sampleNames:Partial<Record<ProfileArtCategory,readonly string[]>>={
  Animals:["Moonlit reeds fox","Aurora snow owl","Jade garden koi","Goldwing moth"],
  Nature:["Alpine red dawn","Mistwood falls","Clay and olive dunes","Lantern mushroom grove"],
  Gadgets:["Amber cassette","Copper lunar rover","Eclipse station","Tidal brass helmet"],
  Abstract:["Iridescent labyrinth","Ivory impossible stairs","Jade interlock mosaic","Violet paper spiral"],
};
const sampleCounts:Partial<Record<ProfileArtCategory,number>>={};
artwork.push(...futureProfileArt,...collectionArtwork.map(item=>{
  const sample=sampleCounts[item.category]??0;
  sampleCounts[item.category]=sample+1;
  const name=sampleNames[item.category]?.[sample];
  return name ? {...item,name,sample} : item;
}));
const illustratedChoices=artwork.map((item,index)=>({...item,index}));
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
function Artwork({index,lazy=false}:{index:number;lazy?:boolean}){
  const selected=artwork[index]??artwork[0];
  const [portrait,setPortrait] = useState<{index:number;src:string}>();
  useEffect(()=>{
    if(selected.sample===undefined)return;
    let mounted=true;
    const sample=selected.sample;
    void import("../lib/profileSampleArt").then(({default:portraits})=>{
      const src=portraits[selected.category]?.[sample]?.[1];
      if(mounted&&src)setPortrait({index,src});
    }).catch(()=>{/* A vector preview remains available when offline. */});
    return ()=>{mounted=false;};
  },[index,selected]);
  return <img alt="" src={portrait?.index===index?portrait.src:"data:image/svg+xml,"+encodeURIComponent(selected.source)} loading={lazy?"lazy":undefined} decoding="async"/>;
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
  return <span aria-hidden="true" data-tone={appearance.photo?"original":appearance.tone??"original"} className={"identity-avatar identity-art "+className}><ImageView owner={owner} appearance={appearance}/></span>;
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
  const [category,setCategory]=useState<ProfileArtCategory>("Animals");
  const [search,setSearch]=useState("");
  const term=search.trim().toLowerCase();
  const choices=illustratedChoices.filter(item=>term?item.name.toLowerCase().includes(term):item.category===category);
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
  return <div className="profile-art-entry"><button type="button" className="btn" disabled={!owner||!loaded} onClick={()=>{setError("");setNotice("");setSearch("");setCategory(artwork[appearance.art]?.category??"Animals");setDraft(appearance);}}>Change profile image</button>
    {owner&&loadError&&<div className="profile-art-uploads">
      <p className="mute sm" role="alert">Could not load your saved profile image.</p>
      <button type="button" className="btn sm" onClick={retry}>Retry loading profile image</button>
    </div>}
    {notice&&<p role="status" className="mute sm">{notice}</p>}
    {draft&&<Modal title="Profile image" className="profile-art-dialog" onClose={()=>{if(!busy)setDraft(null);}}>
      <p className="mute">Pick an illustration or use your own photo. Your selection stays on this device.</p>
      <div className="profile-art-preview"><span className="profile-art-sample" data-tone={draft.photo?"original":draft.tone??"original"}><ImageView appearance={draft} owner={owner}/></span><div><strong>{draft.photo?"Your photo":artwork[draft.art]?.name}</strong><small>Preview in your profile and menu</small></div></div>
      <div className="profile-art-uploads"><button type="button" className="btn" disabled={busy} onClick={()=>input.current?.click()}>{draft.photo?"Replace photo":"Upload photo"}</button>
      {draft.photo&&<button type="button" className="btn ghost" disabled={busy} onClick={()=>setDraft({...draft,photo:undefined})}>Remove photo</button>}</div>
      <input ref={input} type="file" hidden aria-label="Choose a profile photo" accept="image/jpeg,image/png,image/webp" onChange={async e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(!file)return;
        setBusy(true);setError("");
        try {const photo=await makePhoto(file);if(owner===activeLocalOwner())setDraft({...draft,photo});}
        catch(e){setError(e instanceof Error?e.message:"The photo could not be loaded.");}
        finally{setBusy(false);}
      }}/>
      <h3>Avatar library <span className="profile-art-total">{artwork.length} illustrations</span></h3>
      <label className="profile-art-search"><span>Find an illustration</span><input type="search" value={search} maxLength={60} placeholder="Search all collections" onChange={event=>setSearch(event.target.value)}/></label>
      <div className="profile-art-pills profile-art-categories" role="group" aria-label="Illustration categories">{profileArtCategories.map(group=><button key={group} className="profile-art-chip" type="button" aria-pressed={!term&&category===group} onClick={()=>{setSearch("");setCategory(group);}}>{group}</button>)}</div>
      {term&&<p className="mute sm" role="status">{choices.length} {choices.length===1?"match":"matches"}</p>}
      <div className="profile-art-options">{choices.map(({name,index})=><button key={index} className="profile-art-tile" type="button" disabled={busy} aria-pressed={!draft.photo&&draft.art===index} onClick={()=>setDraft({...draft,art:index,photo:undefined})}><Artwork index={index} lazy/><span>{name}</span></button>)}</div>
      <div className="profile-art-controls">
        {!draft.photo&&<div className="profile-art-pills" role="group" aria-label="Illustration colour tone"><strong>Tone</strong>
          {([["original","Original"],["warm","Warm"],["cool","Cool"]] as const).map(([tone,label])=><button key={tone} className="profile-art-chip" type="button" aria-pressed={(draft.tone??"original")===tone} onClick={()=>setDraft({...draft,tone})}>{label}</button>)}</div>}</div>
      {error&&<p role="alert" className="err">{error}</p>}
      <div className="profile-art-footer"><button type="button" className="btn pri profile-art-save" onClick={()=>void save(draft)} disabled={busy}>{busy?"Working…":"Save profile image"}</button></div>
    </Modal>}
  </div>;
}
