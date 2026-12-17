import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/profileCollections.ts", import.meta.url), "utf8").catch(error => {
  if (error.code === "ENOENT") return "";
  throw error;
});
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
});
const { collectionArtwork = [], profileArtCategories = [] } = await import(
  "data:text/javascript;base64," + Buffer.from(outputText).toString("base64")
);
test("adds 144 distinct compositions across eight avatar collections", () => {
  assert.equal(profileArtCategories.length, 8);
  assert.equal(collectionArtwork.length, 144);
  assert.equal(new Set(collectionArtwork.map(art => art.name)).size, 144);
  assert.equal(new Set(collectionArtwork.map(art =>
    art.source.slice(art.source.indexOf("</defs>")).replace(/#[a-f0-9]+/gi, "#color")
  )).size, 144);
  for (const art of collectionArtwork) {
    assert.match(art.source, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 160 160">/);
    assert(!/<(?:script|image|foreignObject)\b|\b(?:href|on\w+)=/i.test(art.source));
    assert(profileArtCategories.includes(art.category));
  }
  for (const [category, legacy] of Object.entries({
    Animals: 6, Nature: 6, Abstract: 2, Gadgets: 2, Space: 0, Architecture: 0, Botanicals: 0, Ocean: 0,
  })) {
    assert.equal(collectionArtwork.filter(art => art.category === category).length + legacy, 20, category);
  }
});
