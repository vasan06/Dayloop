import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/preferenceGlyphs.ts", import.meta.url), "utf8")
  .catch(error => { if (error.code === "ENOENT") return ""; throw error; });
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
});
const { preferenceGlyphs = {} } = await import(
  "data:text/javascript;base64," + Buffer.from(outputText).toString("base64")
);

test("each existing Profile and Settings destination retains its key and gets a unique solid glyph", () => {
  assert.deepEqual(Object.keys(preferenceGlyphs).sort(), [
    "about", "accounts", "administration", "appearance", "delete-account", "details",
    "interface", "offline", "security", "storage", "tour", "upi-accounts",
  ]);
  const paths = Object.values(preferenceGlyphs);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) assert.match(path, /^M[\d\s.,a-zA-Z-]+Z$/);
});
