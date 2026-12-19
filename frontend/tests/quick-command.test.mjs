import { test } from "node:test";
import assert from "node:assert/strict";
import { parseQuickCommand } from "../src/lib/quickCommand.ts";
test("only explicit navigation and task drafts are recognized", () => {
  assert.deepEqual(parseQuickCommand(" Open Habits. "), {kind:"navigate", route:"/habits", label:"Habits"});
  assert.deepEqual(parseQuickCommand("show streak history"), {kind:"streak"});
  assert.deepEqual(parseQuickCommand("Add task: Get Milk"), {kind:"task", title:"Get Milk"});
  assert.equal(parseQuickCommand("delete all tasks"), null);
  assert.equal(parseQuickCommand("add task"), null);
});
