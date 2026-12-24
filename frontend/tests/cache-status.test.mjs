import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCacheRead, cachedReadReasons } from "../src/lib/cacheStatus.ts";

test("a failed previous finance month does not keep a warning after the active month loads", () => {
  let state = applyCacheRead({}, {path:"/finance/summary?month=2026-01", sequence:1, stale:true, reason:"server"});
  assert.deepEqual(cachedReadReasons(state,"/finance"), ["server"]);
  state = applyCacheRead(state, {path:"/finance/summary?month=2026-02", sequence:2, stale:false});
  assert.deepEqual(cachedReadReasons(state,"/finance"), []);
  state = applyCacheRead(state, {path:"/finance/summary?month=2026-01", sequence:1, stale:true, reason:"server"});
  assert.deepEqual(cachedReadReasons(state,"/finance"), []);
});
test("a different habit history selection supersedes the old selection, not unrelated resources", () => {
  let state = applyCacheRead({}, {path:"/habits/a/entries?entry_date=2026-12-20", sequence:1, stale:true, reason:"pending"});
  state = applyCacheRead(state, {path:"/habits", sequence:2, stale:true, reason:"offline"});
  state = applyCacheRead(state, {path:"/habits/b/entries?entry_date=2026-12-21", sequence:3, stale:false});
  assert.deepEqual(cachedReadReasons(state,"/habits"), ["offline"]);
  assert.deepEqual(cachedReadReasons(state,"/finance"), []);
});
