import { expect, test } from "playwright/test";

test("habit calendar distinguishes scheduled outcomes at the habit timezone's midnight", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.clock.setFixedTime(new Date("2026-12-13T20:00:00Z")); // Monday in Kolkata, Sunday UTC
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const habit = { id: "walk", name: "Walk", created_at: "2026-12-07T14:00:00Z", timezone: "Asia/Kolkata", schedule_type: "weekly", schedule_config: { weekdays: [0, 1, 2, 3, 4] }, current_streak: 0, consistency_30d: 30, scheduled_days_30d: 5 };
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", display_name: "Reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/habits")) return route.fulfill({ json: { items: [habit] } });
    if (path.endsWith("/walk/entries")) return route.fulfill({ json: { items: [
      { entry_date: "2026-12-07", status: "completed" },
      { entry_date: "2026-12-08", status: "skipped" },
      { entry_date: "2026-12-10", status: "failed" },
    ] } });
    return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
  });
  await page.goto("/habits");
  await page.getByRole("button", { name: "View progress" }).click();
  const day = (n: number, state: string) => page.getByRole("button", { name: new RegExp(`^Walk, (?:Dec ${n}|${n} Dec), ${state}$`) });
  for (const [n, state] of [[4, "Not scheduled"], [7, "Done"], [8, "Skipped"], [9, "Missed"], [10, "Missed"], [13, "Not scheduled"], [14, "In progress"], [15, "Future"]] as const) {
    await expect(day(n, state)).toBeVisible();
  }
  await day(9, "Missed").click();
  await expect(day(9, "Missed")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("list", { name: "Heatmap legend" })).toBeVisible();
  await expect(page.locator(".habit-status-rail")).toHaveCSS("background-color", "rgb(97, 152, 247)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
