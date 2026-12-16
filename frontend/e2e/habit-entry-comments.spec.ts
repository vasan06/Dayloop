import { expect, test } from "playwright/test";

const day = "2026-12-12";
const habit = { id: "walk", name: "Walk", timezone: "UTC", today_status: "skipped", completed_today: false, schedule_type: "daily", daily_note_required: false, current_streak: 0, consistency_30d: 0, scheduled_days_30d: 30 };

test("edit saved habit comments without changing the check-in, from progress and Streak History", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(day + "T12:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  let comment = "I was away.";
  let writes = 0;
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const checkIn = () => ({ entry_date: day, value: 4, note: comment, status: "skipped" });
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", display_name: "Reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/habits")) return route.fulfill({ json: { items: [habit] } });
    if (path.endsWith("/walk/entries")) return route.fulfill({ json: { items: [checkIn()] } });
    if (path.endsWith("/" + day + "/note")) {
      expect(request.method()).toBe("PATCH");
      expect(Object.keys(request.postDataJSON())).toEqual(["note"]);
      writes++;
      if (writes === 1) return route.fulfill({ status: 409, json: { detail: "Couldn't save the comment" } });
      comment = request.postDataJSON().note;
      return route.fulfill({ json: { item: checkIn() } });
    }
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: {
      today: day,
      combined: { current: 0 },
      habits: [{ habit_id: habit.id, name: habit.name, current: 0, created_day: "2026-12-01", active_today: true, schedule_type: "daily" }],
      events: [{ habit_id: habit.id, event_type: "skipped", event_date: day, reason: comment, recorded: true, note_required: true }],
    } });
    return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
  });

  await page.goto("/habits");
  await page.getByRole("button", { name: "Entries & comments" }).click();
  await page.getByRole("button", { name: "Edit comment for " + day }).click();
  let field = page.getByRole("textbox", { name: "Comment" });
  await expect(field).toHaveValue(comment);
  await field.fill("Returned late.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't save the comment" })).toBeVisible();
  await expect(field).toHaveValue("Returned late.");
  await page.getByRole("button", { name: "Save comment" }).click();
  await expect(field).toHaveCount(0);
  await expect(page.getByText("Returned late.", { exact: true })).toBeVisible();
  await expect(page.getByText("Skipped today", { exact: true })).toBeVisible();

  await page.getByRole("dialog", { name: "Entries & comments" }).getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Browse", exact: true }).click();
  await page.getByRole("button", { name: "Streak history", exact: true }).click();
  await page.getByRole("button", { name: /Walk.*Best/ }).click();
  await page.getByRole("button", { name: /12 Dec: Skipped|Dec 12: Skipped/ }).click();
  const history = page.getByRole("region", { name: "Walk history" });
  await expect(history.getByText("Returned late.", { exact: true })).toBeVisible();
  await history.getByRole("button", { name: "Edit comment for " + day }).click();
  field = history.getByRole("textbox", { name: "Comment" });
  await expect(field).toHaveValue("Returned late.");
  await field.fill("");
  await expect(history.getByRole("button", { name: "Save comment" })).toBeDisabled();
  await field.fill("Updated from Streak History.");
  await history.getByRole("button", { name: "Save comment" }).click();
  await expect(history.getByText("Updated from Streak History.", { exact: true })).toBeVisible();
  expect(writes).toBe(3);
});

test("remove an optional comment without deleting the saved habit entry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(day + "T12:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  let entry = { entry_date: day, value: 4, note: "Morning walk.", status: "completed" };
  let writes = 0;
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/habits")) return route.fulfill({ json: { items: [{ ...habit, today_status: "completed", completed_today: true }] } });
    if (path.endsWith("/walk/entries")) return route.fulfill({ json: { items: [entry] } });
    if (path.includes("/walk/entries/")) {
      expect(request.method()).toBe("PATCH");
      expect(path).toContain("/" + day + "/note");
      expect(request.postDataJSON()).toEqual({ note: "" });
      writes++;
      if (writes === 1) return route.fulfill({ status: 409, json: { detail: "Couldn't remove the comment" } });
      entry = { ...entry, note: "" };
      return route.fulfill({ json: { item: entry } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/habits");
  await page.getByRole("button", { name: "Entries & comments" }).click();
  const records = page.getByRole("dialog", { name: "Entries & comments" });
  const comment = records.getByText("Morning walk.", { exact: true });
  await expect(comment).toBeVisible();
  const remove = records.getByRole("button", { name: "Remove comment for " + day });
  await remove.click();
  const confirmation = page.getByRole("dialog", { name: "Remove this comment?" });
  await confirmation.getByRole("button", { name: "Cancel" }).click();
  await expect(comment).toBeVisible();
  expect(writes).toBe(0);
  await remove.click();
  await confirmation.getByRole("button", { name: "Remove comment" }).click();
  await expect(confirmation.getByRole("alert")).toHaveText("Couldn't remove the comment");
  await confirmation.getByRole("button", { name: "Remove comment" }).click();
  await expect(confirmation).toBeHidden();
  await expect(comment).toHaveCount(0);
  await expect(records.getByText("Completed", { exact: true })).toBeVisible();
  await expect(records.getByText("4", { exact: true })).toBeVisible();
  await expect(records.getByRole("button", { name: "Add comment for " + day })).toBeVisible();
  expect(writes).toBe(2);
});
