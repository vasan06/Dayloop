import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const bundle = await build({
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
  entryPoints: ["src/lib/localMediaBackup.ts"], bundle: true, write: false, format: "esm",
});
const { encodeLocalMediaBackup: encode, decodeLocalMediaBackup: decode } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const scope = "a".repeat(64);
const item = { name: "Tamil தமிழ்.png", mime: "image/png", targets: ["task:abc-12", "note:z_3"],
  blob: new Blob([new Uint8Array([0, 255, 195, 128, 13, 10])]) };

test("round trips names, links, file boundaries and exact original bytes", async () => {
  const backup = encode(scope, [item, { ...item, name: "binary", mime: "", targets: [], blob: new Blob([Uint8Array.of(9)]) }]);
  const [first, second] = await decode(scope, backup);
  assert.equal(first.name, item.name);
  assert.equal(first.mime, item.mime);
  assert.equal(first.blob.type, item.mime);
  assert.deepEqual(first.targets, item.targets);
  assert.deepEqual(await first.blob.bytes(), await item.blob.bytes());
  assert.deepEqual(await second.blob.bytes(), Uint8Array.of(9));
  assert.deepEqual(await decode(scope, encode(scope, [])), []);
});

test("rejects foreign scope, missing bytes and trailing bytes", async () => {
  const backup = encode(scope, [item]);
  await assert.rejects(decode("b".repeat(64), backup), /different DayLoop account/);
  await assert.rejects(decode(scope, backup.slice(0, -1)), /truncated/);
  await assert.rejects(decode(scope, new Blob([backup, "extra"])), /unexpected data/);
});

test("rejects invalid manifest, file names, link targets, MIME and limits", async () => {
  const archive = (header, payload = item.blob) => {
    const json = Buffer.from(JSON.stringify(header));
    const prefix = Buffer.from("DLMB0000");
    prefix.writeUInt32BE(json.length, 4);
    return new Blob([prefix, json, payload]);
  };
  const valid = { name: item.name, mime: item.mime, targets: item.targets, size: item.blob.size };
  for (const bad of [{ name: "../file" }, { mime: "garbage" }, { size: -1 }, { size: 0.5 },
    { size: 25 * 1024 * 1024 + 1 }, { targets: ["project:x"] }, { targets: ["note:x", "note:x"] }]) {
    await assert.rejects(decode(scope, archive({ version: 1, scope, entries: [{ ...valid, ...bad }] })));
  }
  await assert.rejects(decode(scope, archive({ version: 2, scope, entries: [valid] })));
  await assert.rejects(decode(scope, archive({ version: 1, scope, entries: Array(101).fill(valid) })));
  await assert.rejects(decode(scope, archive({ version: 1, scope,
    entries: Array(5).fill({ ...valid, size: 25 * 1024 * 1024 }) })), /100 MiB/);
  assert.throws(() => encode(scope, Array(101).fill(item)));
  assert.throws(() => encode("plain-user-id", [item]));
  assert.throws(() => encode(scope, [{ ...item, targets: ["task:../path"] }]));
});
