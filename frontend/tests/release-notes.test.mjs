import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const release = JSON.parse(readFileSync(new URL("../../release.json", import.meta.url), "utf8"));

test("every release has its own nonempty notes and the latest entry matches the product version", () => {
  assert.match(release.version, /^\d+\.\d+\.\d+$/);
  assert.ok(Number.isInteger(release.build) && release.build > 0);
  assert.ok(Array.isArray(release.releases) && release.releases.length > 0);
  assert.equal(release.releases[0].version, release.version);
  const versions = new Set();
  for (const entry of release.releases) {
    assert.match(entry.version, /^\d+\.\d+\.\d+$/);
    assert.ok(!versions.has(entry.version), "Duplicate release: " + entry.version);
    versions.add(entry.version);
    assert.ok(typeof entry.status === "string" && entry.status.trim());
    assert.ok(Array.isArray(entry.changes) && entry.changes.length > 0, "Missing notes: " + entry.version);
    for (const change of entry.changes) {
      assert.ok(typeof change === "string" && change.trim().length > 0, "Empty note: " + entry.version);
    }
  }
  if (release.releases.length > 1) {
    assert.notDeepEqual(release.releases[0].changes, release.releases[1].changes, "Latest notes must not simply repeat the previous release");
  }
});
