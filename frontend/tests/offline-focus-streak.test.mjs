import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const today = new Intl.DateTimeFormat("en-CA",{timeZone:"UTC"}).format(new Date());
const todayAt = today + "T08:00:00Z";
const history = {
  timezone:"UTC", today, combined:{current:5}, longest:5,
  habits:[{habit_id:"walk",name:"Walk",current:1,created_day:"2026-01-01",schedule_type:"daily",weekdays:[],last_update:today,today_status:null}],
  events:[{habit_id:"walk",event_date:"2026-01-01",event_type:"started"}],
};
const output = await build({
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
  entryPoints: ["src/lib/mobileDerived.ts"],
  bundle: true, write: false, format: "esm",
  plugins: [{
    name:"mock-streak-cache",
    setup(builder) {
      builder.onResolve({filter:/^\.\/mobileData$/}, () => ({path:"mobileData",namespace:"streak-cache"}));
      builder.onLoad({filter:/.*/,namespace:"streak-cache"}, () => ({
        contents: `export const cachedResponse = async path => globalThis.__streakCache[path] ?? null;`,
      }));
    },
  }],
});
const { deriveOffline } = await import("data:text/javascript;base64," + Buffer.from(output.outputFiles[0].text).toString("base64"));

test("offline streak preserves matching cached history and shows a queued same-day check-in", async () => {
  globalThis.__streakCache = {
    "/habits/streaks/overview":history,
    "/habits":{items:[{id:"walk",name:"Walk",created_at:todayAt,timezone:"UTC",schedule_type:"daily",today_status:"completed"}]},
    "/habits/walk/entries":{items:[{entry_date:today,status:"completed"}]},
  };
  const result=await deriveOffline("/habits/streaks/overview");
  assert.equal(result.focus_history_available,true);
  assert.deepEqual(result.events,history.events);
  assert.equal(result.habits[0].today_status,"completed");
  assert.equal((await deriveOffline("/habits/streaks/overview",true)).focus_history_available,false);
});

test("offline streak reports unavailable history rather than guessing after midnight", async () => {
  globalThis.__streakCache = {
    "/habits/streaks/overview":{...history,today:"2026-01-01",habits:[{...history.habits[0],last_update:"2026-01-01",today_status:"completed"}]},
    "/habits":{items:[{id:"walk",name:"Walk",timezone:"UTC",schedule_type:"daily",today_status:"completed"}]},
  };
  const result=await deriveOffline("/habits/streaks/overview");
  assert.equal(result.today,today);
  assert.equal(result.focus_history_available,false);
  assert.equal(result.habits[0].today_status,null);
});
