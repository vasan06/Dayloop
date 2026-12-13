import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, apiRequest } from "../lib/api";
import { Modal } from "./ui";
import "../styles/drive-library.css";

type Media = { id: string; file_id: string; name: string; preview?: string; image_type?: string; attached: boolean };
type Target = { kind: "note" | "task"; id: string };
const libraryKey = ["drive-library"];
const types = ["All file types", "Images", "Documents", "Video", "Audio", "Other"] as const;
type FileFilter = typeof types[number];
function fileType(item: Media): Exclude<FileFilter, "All file types"> {
  const ext = item.name.includes(".") ? item.name.slice(item.name.lastIndexOf(".")+1).toLowerCase() : "";
  if (item.image_type || /^(png|jpe?g|gif|webp|avif|heic|svg|bmp|tiff?)$/.test(ext)) return "Images";
  if (/^(pdf|docx?|xlsx?|pptx?|txt|csv|md|odt|rtf)$/.test(ext)) return "Documents";
  if (/^(mp4|mov|webm|avi|mkv|m4v|mpeg|3gp)$/.test(ext)) return "Video";
  if (/^(mp3|wav|m4a|flac|aac|ogg|opus)$/.test(ext)) return "Audio";
  return "Other";
}
const driveView = (item: Media) => "https://drive.google.com/file/d/" + encodeURIComponent(item.file_id) + "/view";
const driveOpen = (item: Media) => "https://drive.google.com/open?id=" + encodeURIComponent(item.file_id);
const download = (item: Media) => "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(item.file_id);

export default function DriveLibrary({ target }: { target?: Target }) {
  const [open, setOpen] = useState(false);
  const [previewId, setPreviewId] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FileFilter>("All file types");
  const [onlyAttached, setOnlyAttached] = useState(false);
  const [order, setOrder] = useState("recent");
  const [original, setOriginal] = useState<{id:string;src:string} | null>(null);
  const [url, setUrl] = useState("");
  const [code, setCode] = useState("");
  const retry = useRef<{fileKey:string;operation:string} | null>(null);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...libraryKey, target?.kind, target?.id],
    enabled: open,
    queryFn: () => apiRequest<{ configured?: boolean; connected: boolean; items: Media[] }>("/drive/library" +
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
  const items = query.data?.items ?? [];
  const visible = items.filter(item => item.name.toLowerCase().includes(search.trim().toLowerCase())
    && (filter === "All file types" || filter === fileType(item)) && (!onlyAttached || item.attached));
  if (order === "name") visible.sort((a,b) => a.name.localeCompare(b.name));
  const previewItem = items.find(item => item.id === previewId);
  function closePreview() { setPreviewId(""); setOriginal(null); action.reset(); }
  const busy = action.isPending;
  const error = action.error || query.error;
  const unavailable = query.data?.configured === false;
  const missingSetup = error instanceof ApiRequestError && error.status === 503 &&
    error.details === "Google Drive connection is not configured on this deployment.";
  const setupMessage = "Google Drive hasn’t been set up on this DayLoop server. Contact the DayLoop administrator.";
  return <details className="card" onToggle={e => {setOpen(e.currentTarget.open); if (!e.currentTarget.open) {setPreviewId("");setOriginal(null);}}}>
    <summary>{target ? "Drive attachments" : "Media library"}</summary>
    {open && <>
      <p className="mute sm">Original files go to your connected Google Drive. There’s no other storage fallback.</p>
      {query.isLoading && <p role="status">Loading library…</p>}
      {unavailable && <>
        <p role="alert" className="err">{setupMessage}</p>
        <button className="btn" disabled={query.isFetching} type="button" onClick={()=>void query.refetch()}>
          Check Drive availability
        </button>
      </>}
      {query.data && !unavailable && !query.data.connected && <>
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
      {query.data?.connected && !unavailable && <>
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
        <div className="drive-filters">
          <label className="field">Search files<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search by file name" /></label>
          <label className="field">File type<select value={filter} onChange={e=>setFilter(e.target.value as FileFilter)}>
            {types.map(type=><option key={type}>{type}</option>)}
          </select></label>
          <label className="field">Sort files<select value={order} onChange={e=>setOrder(e.target.value)}>
            <option value="recent">Newest first</option><option value="name">Name A–Z</option>
          </select></label>
        </div>
        {target && <label className="drive-attached"><input type="checkbox" checked={onlyAttached} onChange={e=>setOnlyAttached(e.target.checked)} /> Attached only</label>}
        <p className="mute sm" role="status">{visible.length} of {items.length} files</p>
        {!visible.length && <p className="mute">{items.length ? "No files match these filters." : "Your library is empty."}</p>}
        <ul className="drive-files">{visible.map(item=><li key={item.id}>
          {item.preview && <img width="96" height="72" alt="" loading="lazy" src={"data:image/jpeg;base64,"+item.preview}/>}
          <div className="drive-file-name"><strong>{item.name}</strong><small>{fileType(item)}{item.attached ? " · Attached" : ""}</small></div>
          <div className="drive-file-actions">
            <button type="button" className="btn sm" aria-label={"Preview "+item.name} onClick={()=>{action.reset();setOriginal(null);setPreviewId(item.id);}}>Preview</button>
            <a className="btn sm" href={driveOpen(item)} target="_blank" rel="noreferrer">Open original in Drive</a>
            <a className="btn sm" href={download(item)} target="_blank" rel="noreferrer">Download original</a>
            {target && <button type="button" className="btn sm" disabled={busy} aria-label={(item.attached ? "Detach " : "Attach ")+item.name}
              onClick={()=>action.mutate(()=>link(item.id,!item.attached))}>{item.attached ? "Detach" : "Attach"}</button>}
          </div>
        </li>)}</ul>
        {previewItem && <Modal className="drive-preview-modal" title={"Preview: "+previewItem.name} onClose={() => {if (!busy) closePreview();}}>
          {original?.id===previewItem.id ? <figure className="drive-preview-image"><img src={original.src} alt={previewItem.name}/><figcaption>Original quality</figcaption></figure>
            : previewItem.preview ? <figure className="drive-preview-image"><img src={"data:image/jpeg;base64,"+previewItem.preview} alt={previewItem.name}/><figcaption>Compressed preview. Download keeps the original.</figcaption></figure>
            : <p className="mute">This file opens in Google Drive’s viewer. If Drive cannot preview this format, download the original.</p>}
          <div className="drive-file-actions">
            {previewItem.image_type && original?.id!==previewItem.id && <button type="button" className="btn" disabled={busy} onClick={()=>action.mutate(async ()=>{
              const image = await apiRequest<{mime:string;data:string}>("/drive/original/"+encodeURIComponent(previewItem.id));
              if (!["image/jpeg","image/png","image/webp"].includes(image.mime)) throw new Error("Open this original in Drive.");
              setOriginal({id:previewItem.id,src:"data:"+image.mime+";base64,"+image.data});
            })}>View original quality</button>}
            <a className="btn" href={driveView(previewItem)} target="_blank" rel="noreferrer">Preview in Drive</a>
            <a className="btn pri" href={download(previewItem)} target="_blank" rel="noreferrer">Download original</a>
          </div>
          {action.error && <p role="alert" className="err">{action.error.message}</p>}
        </Modal>}
        {!target && <button className="btn" disabled={busy} onClick={()=>action.mutate(()=>apiRequest("/drive/connect",{method:"DELETE"}))}>Disconnect Drive</button>}
      </>}
      {error && !previewItem && <p role="alert" className="err">{missingSetup ? setupMessage : error.message}</p>}
    </>}
  </details>;
}
