import {test} from "node:test";
import assert from "node:assert/strict";
import {sortProjects, moveProject} from "../src/lib/projectOrganization.ts";
const rows=[{id:"a",sort_position:null},{id:"b",sort_position:1},{id:"c",sort_position:0}];
test("explicit order wins and new projects follow positioned projects",()=>{
  assert.deepEqual(sortProjects(rows).map(p=>p.id),["c","b","a"]);
  assert.deepEqual(rows.map(p=>p.id),["a","b","c"]);
});
test("moving is bounded and never mutates the original order",()=>{
  const ids=["a","b","c"];
  assert.deepEqual(moveProject(ids,"c",-1),["a","c","b"]);
  assert.deepEqual(moveProject(ids,"a",-1),ids);
  assert.deepEqual(ids,["a","b","c"]);
});
