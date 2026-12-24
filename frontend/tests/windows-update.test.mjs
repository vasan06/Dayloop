import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const out = await build({absWorkingDir:fileURLToPath(new URL('..',import.meta.url)),entryPoints:['src/lib/windowsUpdateProgress.ts'],bundle:true,write:false,format:'esm'});
const {advanceDownload,downloadPercent}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
test('Windows download stays indeterminate without a total and accumulates chunks',()=>{
  let state=advanceDownload(null,{event:'Started',data:{}});
  state=advanceDownload(state,{event:'Progress',data:{chunkLength:400}});
  assert.deepEqual(state,{received:400,total:null});
  assert.equal(downloadPercent(state),null);
});
test('Windows download reports bounded percentages and rejects invalid chunks',()=>{
  let state=advanceDownload(null,{event:'Started',data:{contentLength:1000}});
  state=advanceDownload(state,{event:'Progress',data:{chunkLength:400}});
  assert.equal(downloadPercent(state),40);
  assert.deepEqual(advanceDownload(state,{event:'Progress',data:{chunkLength:-400}}),state);
  assert.equal(downloadPercent(advanceDownload(state,{event:'Progress',data:{chunkLength:1000}})),100);
});
