import { expect, test } from "playwright/test";

test("Habit progress uses quantity-based blue, cross-hatched skips and mild red misses", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date("2026-12-12T12:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  const habit = { id: "walk", name: "Walk", timezone: "UTC", today_status: "completed",
    completed_today: true, schedule_type: "daily", current_streak: 1, consistency_30d: 50,
    scheduled_days_30d: 6, created_at: "2026-12-07T12:00:00Z",
    measurement_type: "quantity", target_value: 10, target_type: "at_least" };
  const entries = [
    ["07", "completed", 10], ["08", "completed", 13], ["09", "completed", 20],
    ["10", "skipped", null], ["11", "missed", 0], ["12", "failed", 3],
  ].map(([date, status, value]) => ({ entry_date: "2026-12-" + date, status, value }));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "tester", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/habits")) return route.fulfill({ json: { items: [habit] } });
    if (path.endsWith("/walk/entries")) return route.fulfill({ json: { items: entries } });
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/habits");
  await page.getByRole("button", { name: "View progress" }).click();
  const cells = page.locator(".habit-history-panel .heat-cell");
  await expect(cells.nth(6).locator("i")).toHaveClass("l1");
  await expect(cells.nth(7).locator("i")).toHaveClass("l2");
  await expect(cells.nth(8).locator("i")).toHaveClass("l4");
  const colours = await cells.nth(6).locator("i").evaluate(el => {
    const strong = el.parentElement!.parentElement!.querySelector("i.l4")!;
    return [getComputedStyle(el).backgroundColor, getComputedStyle(strong).backgroundColor];
  });
  expect(colours[0]).not.toBe(colours[1]);
  await expect(cells.nth(9).locator("i")).toHaveCSS("background-image", /45deg.*-45deg/);
  await expect(cells.nth(10).locator("i")).toHaveCSS("background-color", "rgb(235, 149, 155)");
  await expect(cells.nth(11).locator("i")).toHaveCSS("background-color", "rgb(235, 149, 155)");
  await expect(cells.nth(11)).toHaveAttribute("aria-current", "date");
});

test("at-most habits reward smaller values and unscored completions stay mild", async ({ page }) => {
  await page.goto("/");
  const levels = await page.evaluate(async () => {
    const modulePath = "/src/lib/habitStatus.ts";
    const { habitHeatLevel } = await import(modulePath);
    const goal = { measurement_type: "duration", target_type: "at_most", target_value: 10 };
    return [
      habitHeatLevel(goal, "done", 10), habitHeatLevel(goal, "done", 7),
      habitHeatLevel(goal, "done", 4), habitHeatLevel(goal, "done", 0),
      habitHeatLevel(goal, "missed", 11),
      habitHeatLevel({ ...goal, measurement_type: "boolean" }, "done", 99),
      habitHeatLevel({ ...goal, target_value: 0 }, "done", 0),
      habitHeatLevel(goal, "done", null),
    ];
  });
  expect(levels).toEqual([1, 2, 3, 4, 0, 1, 1, 1]);
});
