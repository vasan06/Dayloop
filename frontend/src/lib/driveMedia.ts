import {apiRequest, ApiRequestError} from "./api";
import {canPickFolder, importMediaStreams, streamMedia, type MediaEntry} from "./localMedia";

const UPLOAD_CHUNK = 1024 * 1024;
const DOWNLOAD_CHUNK = 512 * 1024;
export type DriveStatus = {available:boolean;connected:boolean};
export type DriveCopy = {id:string;name:string;mimeType:string;size:string;md5Checksum:string};
export type DriveCopies = {items:DriveCopy[];cursor?:string|null};
type Receipt = {complete:boolean;offset:number};

export const driveStatus = () => apiRequest<DriveStatus>("/drive/status");
export const driveConsent = () => apiRequest<{url:string}>("/drive/consent",{method:"POST"});
export const connectDrive = (confirmation:string) => apiRequest("/drive/connect",{method:"POST",body:JSON.stringify({confirmation})});
export const disconnectDrive = () => apiRequest("/drive/connect",{method:"DELETE"});
export const listDriveCopies = (cursor?:string) =>
  apiRequest<DriveCopies>("/drive/copies"+(cursor?"?cursor="+encodeURIComponent(cursor):""));

async function sendChunk(session:string, offset:number, value:Uint8Array<ArrayBuffer>|undefined, signal:AbortSignal) {
  return apiRequest<Receipt>("/drive/copy/chunk?offset="+offset+(value===undefined?"&probe=true":""), {
    method:"PUT", headers:{"X-DayLoop-Drive-Transfer":session,"Content-Type":"application/octet-stream"},body:value,signal,
  });
}

export async function copyMediaToDrive(scope:string, entry:MediaEntry, signal:AbortSignal, progress:(offset:number)=>void) {
  const result=await apiRequest<{session:string}>("/drive/copy", {
    method:"POST",body:JSON.stringify({name:entry.name,mime:entry.mime,size:entry.size}),signal,
  });
  const source=streamMedia(scope,entry).getReader();
  let carry:Uint8Array<ArrayBuffer>|undefined, offset=0;
  try {
    do {
      signal.throwIfAborted();
      const bytes=new Uint8Array(Math.min(UPLOAD_CHUNK,entry.size-offset));
      let filled=0;
      while (filled<bytes.length) {
        if(!carry?.length) {
          const next=await source.read();
          if(next.done)throw new Error("The original is no longer available at its recorded size.");
          carry=next.value;
        }
        const length=Math.min(carry.length,bytes.length-filled);
        bytes.set(carry.subarray(0,length),filled);
        carry=carry.subarray(length);
        filled+=length;
      }
      if (offset+bytes.length===entry.size && (carry?.length || !(await source.read()).done))
        throw new Error("The local original changed during transfer.");
      let receipt:Receipt;
      try {
        receipt=await sendChunk(result.session,offset,bytes,signal);
      } catch(error) {
        if(signal.aborted||!(error instanceof ApiRequestError)||![0,502,503,504].includes(error.status))throw error;
        receipt=await sendChunk(result.session,offset,undefined,signal);
        if(!receipt.complete&&receipt.offset===offset)receipt=await sendChunk(result.session,offset,bytes,signal);
      }
      if(receipt.offset!==offset+bytes.length||receipt.complete!==(receipt.offset===entry.size))
        throw new Error("Drive could not confirm the copied bytes. Check Drive before retrying.");
      offset=receipt.offset;
      progress(offset);
      if(receipt.complete)return;
    } while(offset<entry.size);
  } finally { await source.cancel().catch(()=>{}); source.releaseLock(); }
}

export async function importDriveCopy(scope:string, item:DriveCopy, folder:string|undefined, targets:string[],
                                      signal:AbortSignal, progress:(offset:number)=>void) {
  const size=Number(item.size);
  if (!Number.isSafeInteger(size)||size<0||!(/^[a-f0-9]{32}$/.test(item.md5Checksum)))throw new Error("Drive did not report a valid file size.");
  if(!canPickFolder()&&size>32*1024*1024)throw new Error("For a Drive copy over 32 MiB, use Android or a browser that supports device folders.");
  let offset=0;
  const open=async()=>new ReadableStream<Uint8Array<ArrayBuffer>>({
    async pull(controller) {
      signal.throwIfAborted();
      if(offset===size){controller.close();return;}
      const length=Math.min(DOWNLOAD_CHUNK,size-offset);
      const {data}=await apiRequest<{data:string}>(
        `/drive/copies/${encodeURIComponent(item.id)}/chunk?offset=${offset}&length=${length}&checksum=${encodeURIComponent(item.md5Checksum)}`,{signal},
      );
      const text=atob(data);
      if(text.length!==length)throw new Error("Drive did not return the full original.");
      const bytes=Uint8Array.from(text,ch=>ch.charCodeAt(0));
      offset+=bytes.length;
      progress(offset);
      controller.enqueue(bytes);
    },
  });
  await importMediaStreams(scope,[{name:item.name,mime:item.mimeType,size,targets,folder,open}]);
}
