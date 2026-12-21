import { expect, test } from "playwright/test";

test("one dashboard date range updates historical charts without changing today's snapshots", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 320, height: 820 });
  await page.clock.setFixedTime(new Date("2026-12-21T12:00:00Z"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", (route) => {
    const req = new URL(route.request().url());
    if (req.pathname.endsWith("/profile")) return route.fulfill({ json: { item: { username: "tester", age: 25, role: "working", tour_completed: true } } });
    if (req.pathname.endsWith("/habits")) return route.fulfill({ json: { items: [{ id: "walk", name: "Walk", completed_today: true }] } });
    if (req.pathname.endsWith("/insights/overview")) {
      const days = Number(req.searchParams.get("days"));
      const series = Array.from({ length: days }, (_, i) => {
        const date = new Date(Date.UTC(2026, 11, 21 - (days - 1 - i))).toISOString().slice(0, 10);
        const latest = date === "2026-12-21";
        const earlier = date === "2026-11-29";
        return { day: date, tasks_completed: latest ? 1 : earlier ? 4 : 0, tasks_created: latest || earlier ? 5 : 0,
          habits_done: latest || earlier ? 1 : 0, income: 0, expenses: latest ? 15 : earlier ? 90 : 0,
          spending_by_category: latest ? [{ label: "Meals", value: 15 }] : earlier ? [{ label: "Travel", value: 90 }] : [] };
      });
      return route.fulfill({ json: { days, series } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const picker = page.getByRole("group", { name: "Dashboard chart range" });
  const heatCells = page.locator(".dashboard-heat-card .heat-cell");
  const ratios = page.locator(".axis-chart[role=slider]");
  const comparison = page.getByRole("row", { name: /Tasks completed/ });
  await expect(picker.getByRole("button", { name: "7 days", exact: true })).toHaveAttribute("aria-pressed", "true", { timeout: 25_000 });
  await expect(heatCells).toHaveCount(7);
  await expect(page.getByRole("button", { name: /Travel/ })).toHaveCount(0);
  await expect(comparison.getByRole("cell").nth(1)).toHaveText("1");
  await picker.getByRole("button", { name: "30 days", exact: true }).click();
  await expect(heatCells).toHaveCount(30);
  await expect(heatCells.first()).toBeVisible();
  await expect(heatCells.last()).toHaveAttribute("aria-current", "date");
  await expect(page.getByRole("button", { name: /Travel/ })).toBeVisible();
  await expect(comparison.getByRole("cell").nth(1)).toHaveText("5");
  await expect(page.getByRole("button", { name: "Inspect 1 of 1 habits done, 100%" })).toBeVisible();
  await expect(page.getByText("Daily net cash · last 30 days")).toBeVisible();
  await expect(ratios).toHaveCount(3);
  for (const slider of await ratios.all()) await expect(slider).toHaveAttribute("aria-valuemax", "30");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await picker.getByRole("button", { name: "7 days", exact: true }).click();
  await expect(heatCells).toHaveCount(7);
  await expect(comparison.getByRole("cell").nth(1)).toHaveText("1");
});
