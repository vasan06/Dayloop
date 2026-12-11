import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "../lib/api";

type Media = { id: string; file_id: string; name: string; preview?: string; image_type?: string; attached: boolean };
type Target = { kind: "note" | "task"; id: string };
const libraryKey = ["drive-library"];

export default function DriveLibrary({ target }: { target?: Target }) {
  const [open, setOpen] = useState(false);
  const [original, setOriginal] = useState<{id:string;src:string} | null>(null);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const retry = useRef<{fileKey:string;operation:string} | null>(null);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...libraryKey, target?.kind, target?.id],
    enabled: open,
    queryFn: () => apiRequest<{ connected: boolean; items: Media[] }>("/drive/library" +
      (target ? "?" + new URLSearchParams({ kind: target.kind, target: target.id }) : "")),
  });
  const action = useMutation({
    mutationFn: (operation: () => Promise<unknown>) => operation(),
    onSuccess: () => client.invalidateQueries({ queryKey: libraryKey }),
  });
  function link(mediaId: string, attached: boolean) {
    if (!target) return Promise.resolve();
    return apiRequest(`/drive/links/${target.kind}/${encodeURIComponent(target.id)}/${encodeURIComponent(mediaId)}?attached=${attached}`, { method: "PUT" });
  }
  const busy = action.isPending;
  return <details className="card" onToggle={e => {setOpen(e.currentTarget.open); if (!e.currentTarget.open) setOriginal(null);}}>
    <summary>{target ? "Drive attachments" : "Media library"}</summary>
    {open && <>
      {query.isLoading && <p role="status">Loading library…</p>}
      {query.data && !query.data.connected && <>
        <button className="btn" disabled={busy} onClick={() => action.mutate(async () => {
          const result = await apiRequest<{url:string}>("/drive/consent", {method:"POST"});
          setUrl(result.url);
        })}>{url ? "Restart connection" : "Connect Google Drive"}</button>
        {url && <form onSubmit={e => { e.preventDefault(); action.mutate(async () => {
          await apiRequest("/drive/connect", { method:"POST", body:JSON.stringify({confirmation:code}) });
          setCode(""); setUrl("");
        }); }}>
          <a className="btn" href={url} target="_blank" rel="noreferrer">Continue with Google</a>
          <label className="field">Confirmation code from Google consent<input value={code} onChange={e=>setCode(e.target.value)} required autoComplete="off" /></label>
          <button className="btn" disabled={busy}>Finish connection</button>
        </form>}
      </>}
      {query.data?.connected && <>
        <label className="field">{target ? "Upload and attach" : "Upload original"} (up to 25 MiB)
          <input type="file" disabled={busy} onChange={e => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (file) action.mutate(async () => {
              if (file.size > 25*1024*1024) throw new Error("Maximum file size is 25 MiB.");
              const fileKey = JSON.stringify([file.name,file.size,file.lastModified]);
              if (retry.current?.fileKey !== fileKey) retry.current = {fileKey,operation:crypto.randomUUID()};
              const body = new FormData(); body.append("file",file); body.append("operation",retry.current.operation);
              const result = await apiRequest<{item:{id:string}}>("/drive/library", {method:"POST",body});
              await link(result.item.id,true);
              retry.current = null;
            });
          }}/>
        </label>
        {query.data.items.length === 0 && <p>Your library is empty.</p>}
        <ul>{query.data.items.map(item=><li key={item.id}>
          {original?.id === item.id && <figure><img style={{maxWidth:"100%",height:"auto"}} src={original.src} alt={item.name}/>
            <figcaption>Original quality</figcaption><button className="btn" onClick={()=>setOriginal(null)}>Close original</button></figure>}
          {item.image_type && original?.id !== item.id && <button className="btn" disabled={busy} onClick={()=>action.mutate(async ()=>{
            const image = await apiRequest<{mime:string;data:string}>("/drive/original/"+encodeURIComponent(item.id));
            if (!["image/jpeg","image/png","image/webp"].includes(image.mime)) throw new Error("Open this original in Drive.");
            setOriginal({id:item.id,src:"data:"+image.mime+";base64,"+image.data});
          })}>View original quality</button>}
          {item.preview && original?.id !== item.id && <img width="96" style={{maxWidth:"100%",height:"auto"}} alt="" loading="lazy" src={"data:image/jpeg;base64,"+item.preview}/>}
          <strong>{item.name}</strong>{" "}
          <a href={"https://drive.google.com/open?id="+encodeURIComponent(item.file_id)} target="_blank" rel="noreferrer">Open original in Drive</a>{" "}
          <a href={"https://drive.google.com/uc?export=download&id="+encodeURIComponent(item.file_id)} target="_blank" rel="noreferrer">Download original</a>
          {target && <button className="btn" disabled={busy} aria-label={(item.attached ? "Detach " : "Attach ")+item.name}
            onClick={()=>action.mutate(()=>link(item.id,!item.attached))}>{item.attached ? "Detach" : "Attach"}</button>}
        </li>)}</ul>
        {!target && <button className="btn" disabled={busy} onClick={()=>action.mutate(()=>apiRequest("/drive/connect",{method:"DELETE"}))}>Disconnect Drive</button>}
      </>}
      {(action.error || query.error) && <p role="alert">{(action.error || query.error)?.message}</p>}
    </>}
  </details>;
}
