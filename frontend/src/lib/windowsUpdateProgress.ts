export type DownloadState = { received: number; total: number | null };
export type ProgressEvent = {event:'Started';data:{contentLength?:number}} | {event:'Progress';data:{chunkLength:number}} | {event:'Finished'};
export function advanceDownload(state:DownloadState|null,event:ProgressEvent):DownloadState {
  const previous = state ?? {received:0,total:null};
  if(event.event==='Started') {
    const length=event.data.contentLength;
    return {received:0,total:typeof length==='number' && Number.isFinite(length) && length>0 ? length : null};
  }
  if(event.event==='Progress' && Number.isFinite(event.data.chunkLength) && event.data.chunkLength>=0) return {...previous,received:previous.received+event.data.chunkLength};
  return previous;
}
export function downloadPercent(state:DownloadState|null):number|null {
  return state?.total ? Math.max(0,Math.min(100,Math.floor(state.received/state.total*100))) : null;
}
