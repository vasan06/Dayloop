import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
const built = await build({absWorkingDir:fileURLToPath(new URL("..",import.meta.url)),entryPoints:["src/lib/scrollHeader.ts"],bundle:true,write:false,format:"esm"});
const {headerScroll} = await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
test("shared header uses direction and hysteresis, with the top always visible",()=>{
  assert.deepEqual(headerScroll({anchor:0,hidden:false},18,55),{anchor:18,hidden:false});
  assert.deepEqual(headerScroll({anchor:18,hidden:false},60,55),{anchor:60,hidden:true});
  assert.deepEqual(headerScroll({anchor:60,hidden:true},54,55),{anchor:60,hidden:true});
  assert.deepEqual(headerScroll({anchor:60,hidden:true},48,55),{anchor:48,hidden:false});
  assert.deepEqual(headerScroll({anchor:60,hidden:true},0,55),{anchor:0,hidden:false});
});
