import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)), platform: "node",
  entryPoints: ["src/lib/localMediaArchive.ts"], bundle: true, write: false, format: "esm",
});
const { writeMediaZip, readMediaZip, mediaCsv, writeMediaFolder } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const scope = "d".repeat(64);
const original = new Blob([Uint8Array.of(0, 255, 195, 128, 13, 10)]);
const entry = { id:"item-1", name:"தமிழ்.bin", mime:"application/octet-stream", targets:["task:test-1","note:test_2"],
  size:original.size, addedAt:1700000000000, folder:"Work/Originals" };
const manifest = {scope, folders:["Work","Work/Originals","Empty"], entries:[entry]};
const open = () => original.stream();
async function zip(data = manifest, get = open) {
  const chunks = [];
  await writeMediaZip(new WritableStream({write(bytes) {chunks.push(bytes.slice());}}), data, get);
  return new Blob(chunks);
}

test("ZIP64 round-trips original bytes, empty folders, hierarchy and links", async () => {
  const backup = await zip();
  assert.equal(await backup.slice(0, 2).text(), "PK");
  const bytes = Buffer.from(await backup.arrayBuffer());
  assert.notEqual(bytes.indexOf(Buffer.from([0x50,0x4b,0x06,0x06])), -1);
  const loaded = await readMediaZip(backup, scope);
  assert.deepEqual(loaded.manifest, manifest);
  assert.deepEqual(await new Response(loaded.open(loaded.manifest.entries[0])).bytes(), await original.bytes());
  await loaded.close();
  await assert.rejects(readMediaZip(backup, "e".repeat(64)), /different DayLoop account/);
  await assert.rejects(readMediaZip(backup.slice(0, -30), scope));
});

test("rejects traversal, inconsistent metadata and changed size", async () => {
  for (const update of [{name:"../evil.html"}, {folder:"Work/../Outside"}, {targets:["admin:1"]}, {size:7}]) {
    await assert.rejects(zip({...manifest,entries:[{...entry,...update}]}));
  }
  await assert.rejects(zip(manifest, () => new Blob([Uint8Array.of(1)]).stream()));
  await assert.rejects(zip({...manifest,folders:["Work/Originals"]}));
});

test("original folder export retains names and rejects collisions before writing", async () => {
  const created = [], files = [];
  const mk = async path => created.push(path);
  const write = async (path, bytes) => files.push([path, await new Response(bytes).bytes()]);
  await writeMediaFolder(manifest,open,mk,write);
  assert.deepEqual(created,[["Work"],["Empty"],["Work","Originals"]]);
  assert.deepEqual(files,[[["Work","Originals","தமிழ்.bin"],await original.bytes()]]);
  await assert.rejects(writeMediaFolder({...manifest,entries:[entry,{...entry,id:"other"}]}, open, mk, write), /same folder export name/);
});
test("CSV exports link metadata and neutralizes formula injection", async () => {
  const text = await mediaCsv([{...entry,name:"=SUM(1,2)"}]).text();
  assert.match(text, /"'=SUM\(1,2\)"/);
  assert.match(text, /task:test-1; note:test_2/);
});

test("a corrupted member errors before a streaming restore may commit it", async () => {
  const clean = await zip();
  const buffer = Buffer.from(await clean.arrayBuffer());
  const offset = buffer.indexOf(Buffer.from(await original.arrayBuffer()));
  assert.ok(offset >= 0);
  buffer[offset + 1] ^= 255;
  const loaded = await readMediaZip(new Blob([buffer]), scope);
  await assert.rejects(new Response(loaded.open(loaded.manifest.entries[0])).arrayBuffer());
  await loaded.close();
});
