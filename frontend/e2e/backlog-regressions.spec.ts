import { expect, test } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: {
      username: "tester", display_name: "Tester", age: 30, role: "working", tour_completed: true,
    } } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { combined: { current: 0 }, habits: [], events: [] } });
    if (path.startsWith("/api/v1/insights")) return route.fulfill({ json: {
      series: ["2026-11-30", "2026-12-01"].map((day) => ({
        day, tasks_created: 1, tasks_completed: 0, habits_done: 0, income: 0, expenses: 0,
      })),
    } });
    return route.fulfill({ json: { items: [] } });
  });
});

test("analytics labels show day numbers and a separate month caption", async ({ page }) => {
  await page.goto("/analytics");
  const chart = page.getByRole("slider", { name: /^Tasks completed and Tasks created/ });
  await expect(chart).toBeVisible();
  await expect(chart.locator("text").filter({ hasText: /^30$/ })).toHaveCount(1);
  await expect(chart.locator("text").filter({ hasText: /^November 2026 – December 2026$/ })).toHaveCount(1);
  await chart.focus();
  await chart.press("Home");
  await expect(chart).toHaveAttribute("aria-valuetext", /Nov/);
});

test("horizontal swipes move between adjacent tabs on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto("/tasks");
  const main = page.locator("main");
  await expect(main).toBeVisible();
  async function swipe(from: number, to: number, dy: number) {
    await main.evaluate((element, position) => {
      const point = (x: number, y: number) => new Touch({
        identifier: 0, target: element, clientX: x, clientY: y,
      });
      element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [point(position.from, 200)] }));
      element.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [point(position.to, 200 + position.dy)] }));
    }, { from, to, dy });
  }
  await swipe(280, 220, 150);
  await expect(page).toHaveURL(/\/tasks$/);
  await swipe(280, 100, 10);
  await expect(page).toHaveURL(/\/habits$/);
  await swipe(100, 280, 10);
  await expect(page).toHaveURL(/\/tasks$/);
});

test("editing a past tracker entry keeps its original date", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-11-04T12:00:00Z"));
  const tracker = { id: "tracker-1", name: "Water", metric_type: "number", frequency: "daily", unit: "L" };
  let entry = { id: "entry-1", recorded_at: "2026-10-13T12:00:00Z", numeric_value: 1, notes: "Morning" };
  await page.route("**/api/v1/trackers**", async (route) => {
    if (route.request().method() === "PUT") {
      const payload = route.request().postDataJSON();
      expect(payload).toEqual({ numeric_value: 2, notes: "Corrected" });
      entry = { ...entry, ...payload };
      return route.fulfill({ json: { item: entry } });
    }
    const url = new URL(route.request().url());
    if (url.searchParams.has("start")) {
      const { start, end, offset } = Object.fromEntries(url.searchParams);
      expect(Date.parse(end)).toBeGreaterThan(Date.parse(start));
      expect(offset).toBe("0");
      const isVisible = Date.parse(entry.recorded_at) >= Date.parse(start) && Date.parse(entry.recorded_at) < Date.parse(end);
      return route.fulfill({ json: { items: isVisible ? [entry] : [], next_offset: null } });
    }
    return route.fulfill({ json: { items: url.pathname.endsWith("/entries") ? [entry] : [tracker] } });
  });
  await page.goto("/trackers");
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: "Previous tracker month" }).click();
  await page.getByRole("button", { name: /^Edit entry from/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit entry · Water" });
  await dialog.getByRole("spinbutton").fill("2");
  await dialog.getByLabel("Note").fill("Corrected");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("2 L", { exact: true }).first()).toBeVisible();
  expect(entry.recorded_at).toBe("2026-10-13T12:00:00Z");
});

test("habit history can show the previous month and return to the current month", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-04T12:00:00Z"));
  await page.route("**/api/v1/habits", (route) => route.fulfill({ json: { items: [{
    id: "walk", name: "Walk", timezone: "UTC", measurement_type: "boolean", today_status: null,
    current_streak: 0, consistency_30d: 0, scheduled_days_30d: 30,
  }] } }));
  await page.route("**/api/v1/habits/walk/entries", (route) => route.fulfill({ json: { items: [
    { entry_date: "2026-11-29", status: "completed" },
  ] } }));
  await page.goto("/habits");
  await page.getByRole("button", { name: "View progress" }).click();
  await expect(page.getByText("December 2026")).toBeVisible();
  await page.getByRole("button", { name: "Previous habit month" }).click();
  await expect(page.getByText("November 2026")).toBeVisible();
  await expect(page.getByRole("button", { name: /Walk, Nov 29, Done/ })).toBeVisible();
  await page.getByRole("button", { name: "Next habit month" }).click();
  await expect(page.getByText("December 2026")).toBeVisible();
});

test("finance month navigation loads matching totals and transactions", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-04T12:00:00Z"));
  await page.route("**/api/v1/finance/**", (route) => {
    const url = new URL(route.request().url());
    const month = url.searchParams.get("month");
    if (url.pathname.endsWith("/summary")) return route.fulfill({ json: {
      month, income: month === "2026-11" ? 42 : 0, expenses: 0, net: 0, spending_by_category: [],
    } });
    if (url.pathname.endsWith("/transactions") && month === "2026-11") return route.fulfill({ json: { items: [{
      id: "payment", description: "November payment", transaction_type: "income", transaction_date: "2026-11-20", amount: 42, currency: "INR",
    }] } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/finance");
  await expect(page.getByRole("group", { name: "finance month" })).toContainText("December 2026");
  await page.getByRole("button", { name: "Previous finance month" }).click();
  await expect(page.getByRole("group", { name: "finance month" })).toContainText("November 2026");
  await expect(page.getByText("November payment")).toBeVisible();
  await page.getByRole("button", { name: "Next finance month" }).click();
  await expect(page.getByText("November payment")).toHaveCount(0);
});

test("streak history consolidates adjoining dates by outcome", async ({ page }) => {
  await page.route("**/api/v1/habits/streaks/overview", route => route.fulfill({json:{
    today:"2026-12-05",combined:{current:2},longest:2,
    habits:[{habit_id:"walk",name:"Walk",current:2,best:2,created_day:"2026-12-01",schedule_type:"daily",active_today:true}],
    events:[{habit_id:"walk",event_type:"continued",event_date:"2026-12-03"},{habit_id:"walk",event_type:"failed",event_date:"2026-12-01"},{habit_id:"walk",event_type:"resumed",event_date:"2026-12-02"}]
  }}));
  await page.goto("/habits");
  await page.getByRole("button",{name:/open streak panel/i}).click();
  const dialog=page.getByRole("dialog",{name:"Streak overview"});
  await dialog.getByRole("button",{name:/Walk/}).click();
  await expect(dialog.getByRole("heading", {name:"Combined habit activity"})).toBeVisible();
  await expect(dialog.locator(".streak-count")).toContainText("Best 2");
  await dialog.getByRole("button",{name:"Matrix",exact:true}).click();
  await expect(dialog.locator(".streak-layout-matrix")).toBeVisible();
  await expect(dialog.locator(".state-failed").first()).toBeVisible();
  await expect(dialog.locator(".streak-overview-row")).toHaveCount(1);
});

test("past habit entry offers skip and decline without changing its date", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-04T12:00:00Z"));
  await page.route("**/api/v1/habits", route => route.fulfill({ json: { items: [{
    id: "walk", name: "Walk", timezone: "UTC", measurement_type: "quantity", unit: "km",
    today_status: null, current_streak: 0, consistency_30d: 0, scheduled_days_30d: 30,
  }] } }));
  type Entry = { entry_date: string; status: string; value: number | null; note: string };
  let entry: Entry = { entry_date: "2026-12-02", status: "completed", value: 2, note: "Morning" };
  const changes: string[] = [];
  await page.route("**/api/v1/habits/walk/entries", route => route.fulfill({ json: { items: [entry] } }));
  await page.route("**/api/v1/habits/walk/entries/2026-12-02", route => {
    const payload = route.request().postDataJSON();
    expect(route.request().method()).toBe("PUT");
    changes.push(payload.status);
    entry = { ...entry, ...payload };
    return route.fulfill({ json: { item: entry } });
  });
  await page.goto("/habits");
  await page.getByRole("button", { name: "Entries & comments" }).click();
  const editor = page.getByRole("form", { name: "Edit historical check-in" });
  const edit = page.getByRole("button", { name: "Edit check-in for 2026-12-02" });
  await edit.click();
  await expect(page.getByLabel("Amount (km)")).toHaveValue("2");
  await editor.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByLabel("Why are you skipping this day?")).toBeFocused();
  expect(changes).toEqual([]);
  await page.getByLabel("Why are you skipping this day?").fill("Travel");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Skipped", { exact: true })).toBeVisible();
  await edit.click();
  await editor.getByRole("button", { name: "Decline", exact: true }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Declined", { exact: true })).toBeVisible();
  expect(changes).toEqual(["skipped", "missed"]);
  expect(entry.entry_date).toBe("2026-12-02");
});
