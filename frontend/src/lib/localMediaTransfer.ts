import { ZipWriter } from "@zip.js/zip.js";
import {canPickFolder, folderStatus, importMedia, importMediaStreams, isAndroidLocal, listMedia, listMediaFolders, localExportWriter, streamMedia} from "./localMedia";
import {decodeLocalMediaBackup} from "./localMediaBackup";
import {mediaCsv, readMediaZip, writeMediaFolder, writeMediaZip, type ArchiveMediaEntry} from "./localMediaArchive";

type Bytes=Uint8Array<ArrayBuffer>;
type Format="zip"|"files"|"csv";
const fallbackLimit=100*1024*1024;
function startDownload(blob:Blob,filename:string){
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement("a");anchor.href=url;anchor.download=filename;
  document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
function captureDestination(type:string,limit:number){
  const parts:BlobPart[]=[];
  let total=0;
  const stream=new WritableStream<Bytes>({
    write(data){total+=data.byteLength;if(total>limit)throw new Error("Choose a backup folder to export a larger library.");parts.push(data);},
    abort(){parts.length=0;}
  });
  return {stream,finish:(name:string)=>startDownload(new Blob(parts,{type}),name)};
}

export async function exportLocalMedia(scope:string,format:Format):Promise<string>{
  const rows=await listMedia(scope);
  const byId=new Map(rows.map(entry=>[entry.id,entry]));
  const folders=await listMediaFolders(scope);
  const entries=rows.map(({id,name,mime,size,targets,addedAt,folder})=>({id,name,mime,size,targets,addedAt,folder:folder||undefined}));
  const manifest={scope,entries,folders};
  const stamp=new Date().toISOString().slice(0,10);
  const open=(entry:ArchiveMediaEntry)=>streamMedia(scope,byId.get(entry.id)!);
  const fn=format==="csv"?"media-index-"+stamp+".csv":format==="files"?"media-originals-"+stamp+".zip":"DayLoop-media-"+stamp+".zip";
  if(format==="csv"&&!isAndroidLocal){startDownload(mediaCsv(entries),fn);return "CSV file list download started.";}
  const write=async(sink:WritableStream<Bytes>)=>{
    if(format==="csv"){await mediaCsv(entries).stream().pipeTo(sink);return;}
    if(format==="zip"){await writeMediaZip(sink,manifest,open);return;}
    // Keep original names and subfolders, but leave DayLoop attachment metadata out of this archive.
    // Validate the names and potential collisions before producing file data.
    const zip=new ZipWriter(sink,{zip64:true,level:0,useWebWorkers:false});
    await writeMediaFolder(manifest,open,async path=>{await zip.add(path.join("/")+"/",undefined,{directory:true});},
      async(path,data)=>{await zip.add(path.join("/"),data);});
    await zip.close();
  };
  if((await folderStatus(scope,"backup")).available){
    const dest=await localExportWriter(scope,format==="csv"?"csv":"zip");
    try{await write(dest.stream);return "Saved in your backup folder: "+dest.name;}
    catch(error){await dest.discard();throw error;}
  }
  if(isAndroidLocal)throw new Error("Choose a device backup folder before exporting.");
  if(rows.reduce((sum,entry)=>sum+entry.size,0)>fallbackLimit)throw new Error("Choose a backup folder to export a larger library.");
  const dest=captureDestination("application/zip",fallbackLimit+4*1024*1024);
  await write(dest.stream);
  dest.finish(fn);
  return format==="zip"?"ZIP backup download started.":"Original files ZIP download started.";
}
export async function restoreLocalMedia(scope:string,archive:File):Promise<number>{
  const header=new Uint8Array(await archive.slice(0,4).arrayBuffer());
  if(header[0]!==0x50||header[1]!==0x4b){
    const legacy=await decodeLocalMediaBackup(scope,archive);
    await importMedia(scope,legacy);return legacy.length;
  }
  const zip=await readMediaZip(archive,scope);
  try{
    if(!canPickFolder()&&zip.manifest.entries.some(entry=>entry.size>fallbackLimit)){
      throw new Error("To restore a large original, use DayLoop on Android or a browser with device folder support.");
    }
    const {entries,folders}=zip.manifest;
    await importMediaStreams(scope,entries.map(entry=>({...entry,open:async()=>zip.open(entry) as ReadableStream<Bytes>})),folders);
    return entries.length;
  }finally{await zip.close();}
}
