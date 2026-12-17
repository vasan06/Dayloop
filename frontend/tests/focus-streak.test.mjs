import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const output = await build({
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
  entryPoints: ["src/lib/focusStreak.ts"],
  bundle: true, write: false, format: "esm",
});
const { calculateFocusStreak, loadFocusSelection, saveFocusSelection } =
  await import("data:text/javascript;base64," + Buffer.from(output.outputFiles[0].text).toString("base64"));

const weekdayHabit = (id, weekdays, today_status, created_day = "2026-12-07") =>
  ({ habit_id: id, name: id, created_day, schedule_type: "weekly", weekdays, today_status, last_update: "2026-12-11" });
const logged = (habit_id, event_date, event_type = "continued") => ({ habit_id, event_date, event_type });

test("focus counts only days with due selected habits, preserving yesterday until today's due habits are done", () => {
  const walk = weekdayHabit("walk", [0, 2, 4], "completed");
  const water = weekdayHabit("water", [2, 4], null);
  const other = weekdayHabit("excluded", [4], "missed");
  const events = [logged("walk", "2026-12-07", "started"), logged("walk", "2026-12-09"), logged("water", "2026-12-09")];
  assert.deepEqual(calculateFocusStreak([walk, water, other], events, ["walk", "water"], "2026-12-11"), { days: 2, active: false });
  assert.deepEqual(calculateFocusStreak([walk, {...water,today_status:"completed"}, other], events, ["walk", "water"], "2026-12-11"), { days: 3, active: true });
});

test("only unscheduled days are neutral; skipped and missed scheduled targets break the run", () => {
  const walk = weekdayHabit("walk", [0, 2, 4], "completed");
  const events = [logged("walk", "2026-12-07", "started"), logged("walk", "2026-12-09", "skipped")];
  assert.deepEqual(calculateFocusStreak([walk], events, ["walk"], "2026-12-11"), { days: 1, active: true });
  assert.deepEqual(calculateFocusStreak([walk], events, ["missing-id"], "2026-12-11"), { days: null, active: false });
});

test("historical activity before a habit was created does not require it; stale current-day data never glows", () => {
  const walk = weekdayHabit("walk", [0, 2, 4], "completed");
  const water = weekdayHabit("water", [0, 2, 4], "completed", "2026-12-11");
  const events = [logged("walk", "2026-12-07", "started"), logged("walk", "2026-12-09")];
  assert.deepEqual(calculateFocusStreak([walk, water], events, ["walk", "water"], "2026-12-11"), { days: 3, active: true });
  assert.deepEqual(calculateFocusStreak([walk, water], events, ["walk", "water"], "2026-12-12"), { days: 0, active: false });
  assert.deepEqual(calculateFocusStreak([walk], events, ["walk"], "2026-12-11", false), { days: null, active: true });
});

test("a check-in in another timezone is matched to the exact workspace date", () => {
  const walk = weekdayHabit("walk", [4], "completed");
  const water = {...weekdayHabit("water", [4], "completed"),last_update:"2026-12-12"};
  assert.deepEqual(calculateFocusStreak([walk,water], [], ["walk","water"], "2026-12-11"), {days:0,active:false});
  assert.deepEqual(calculateFocusStreak([walk,water], [logged("water","2026-12-11")], ["walk","water"], "2026-12-11"), {days:1,active:true});
});

test("selection persists per identity without touching any other signed-in account", () => {
  const memory = new Map();
  const storage = { getItem: id => memory.get(id) ?? null, setItem: (id, value) => memory.set(id,value) };
  saveFocusSelection("first", ["walk", "walk", "water"], storage);
  assert.deepEqual(loadFocusSelection("first", storage), ["walk", "water"]);
  assert.deepEqual(loadFocusSelection("second", storage), []);
  saveFocusSelection("second", ["study"], storage);
  assert.deepEqual(loadFocusSelection("second", storage), ["study"]);
  assert.deepEqual(loadFocusSelection("first", storage), ["walk", "water"]);
});
