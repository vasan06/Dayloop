import { expect, test } from "playwright/test";

test("large opaque local originals support rename, duplicate, replacement and removal", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("dayloop:local-access", "true");
    Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: undefined });
  });
  await page.goto("/");
  const result = await page.evaluate(async () => {
    const path = "/src/lib/localMedia.ts";
    const m = await import(path);
    const scope = await m.localMediaScope("local-device");
    const other = await m.localMediaScope("other-test-account");
    const target = m.localTarget({ kind: "note", id: "fixture-1" });
    const big = new Blob([new Uint8Array((25 * 1024 + 1024) * 1024), new Uint8Array([11, 23])]);
    await m.importMedia(scope, [{ name: "Raw interview.mkv", mime: "", targets: [target], blob: big }]);
    const [first] = await m.listMedia(scope);
    const limited = await m.readMedia(scope, first, 1024).then(() => false, () => true);
    await m.renameMedia(scope, first.id, "Renamed interview.mkv");
    const dup = await m.duplicateMedia(scope, first.id);
    const reader = m.streamMedia(scope, dup).getReader();
    let total = 0;
    let tail:number[] = [];
    try {
      for (;;) {
        const r = await reader.read();
        if (r.done) break;
        total += r.value.length;
        tail = [...r.value.slice(-2)];
      }
    } finally {reader.releaseLock();}
    await m.replaceMedia(scope, first.id, new File(["replace"], "Minutes.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
    const replacement = (await m.listMedia(scope)).find((e:any) => e.id === first.id);
    const crossAccountRejected = await m.removeMedia(other, first.id).then(() => false, () => true);
    await m.removeMedia(scope, dup.id);
    return { limited, name: replacement.name, links: replacement.targets, duplicateLinks: dup.targets,
      matched: total === big.size, tail, nextSize: replacement.size, crossAccountRejected, remaining: (await m.listMedia(scope)).length };
  });
  expect(result).toEqual({ limited: true, name: "Renamed interview.mkv", links: ["note:fixture-1"], duplicateLinks: [],
    matched: true, tail: [11, 23], nextSize: 7, crossAccountRejected: true, remaining: 1 });
});
