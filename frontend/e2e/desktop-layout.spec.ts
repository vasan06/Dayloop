import { test, expect, type Page } from "playwright/test";

const habits = ["pending", "completed", "skipped"].map((status, index) => ({
  id: String(index), name: ["Read 20 pages", "Morning walk", "Drink water"][index],
  timezone: "UTC", today_status: status, completed_today: status === "completed",
  current_streak: 3, consistency_30d: 70, scheduled_days_30d: 30,
  measurement_type: "boolean", schedule_type: "daily",
}));

async function sampleWorkspace(page: Page, width = 1366) {
  await page.setViewportSize({ width, height: 768 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    localStorage.setItem("dayloop:local-access", "true");
    localStorage.setItem("dl-theme", "light");
  });
  await page.route("**/api/v1/**", route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const today = new Date().toISOString().slice(0, 10);
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "preview", display_name: "Preview Workspace", email: "preview@example.test", age: 25, role: "working", tour_completed: true } } });
    if (path.endsWith("/habits")) return route.fulfill({ json: { items: habits } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { today, combined: { current: 2 }, longest: 5, events: [], habits: habits.map(h => ({ habit_id: h.id, name: h.name, current: 3, active_today: true })) } });
    if (path.endsWith("/insights/overview")) {
      const days = Number(url.searchParams.get("days")) || 7;
      return route.fulfill({ json: { days, series: Array.from({ length: days }, (_, i) => ({
        day: new Date(Date.now() - (days - i - 1) * 86400000).toISOString().slice(0, 10),
        tasks_completed: i % 4, tasks_created: 5, habits_done: i % 3, income: 0,
        expenses: i * 30, spending_by_category: [{ label: "Meals", value: i * 30 }],
      })) } });
    }
    if (path.endsWith("/finance/summary")) return route.fulfill({ json: { month: today.slice(0, 7), currency: "INR", income: 10000, expenses: 3500, net: 6500, spending_by_category: [] } });
    if (path.endsWith("/projects")) return route.fulfill({ json: { items: [1, 2, 3].map(i => ({ id: "p" + i, name: "Project " + i, description: "A real project with readable details", status: "active", due_date: today, banner_key: "aurora", icon_key: "briefcase" })) } });
    return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
  });
}

test("desktop release notes open only from the sidebar brand", async ({ page }) => {
  await sampleWorkspace(page);
  await page.goto("/");
  const brand = page.locator(".rail .release-trigger-logo");
  await expect(brand).toBeVisible();
  await expect(page.locator(".desktop-release")).toBeHidden();
  await brand.click();
  await expect(page.getByRole("dialog", { name: "What's new in DayLoop" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(brand).toBeFocused();
});

test("desktop habits and preferences use balanced columns rather than stretched rows", async ({ page }) => {
  await sampleWorkspace(page);
  await page.goto("/habits");
  const cards = page.locator(".habit-feed .habit-card");
  await expect(cards).toHaveCount(3);
  const boxes = await cards.evaluateAll(nodes => nodes.map(n => {
    const r = n.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, right: r.right, bottom: r.bottom };
  }));
  expect(boxes[0].y).toBeCloseTo(boxes[1].y, 0);
  expect(boxes[1].x - boxes[0].right).toBeCloseTo(16, 0);
  expect(boxes[0].width).toBeCloseTo(boxes[1].width, 0);
  await cards.first().getByRole("button", { name: "Input", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const dialog = await page.getByRole("dialog").boundingBox();
  expect(dialog!.x + dialog!.width / 2).toBeCloseTo(683, 0);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  for (const [route, name] of [["/profile", "Profile menu"], ["/settings", "Settings menu"]] as const) {
    await page.goto(route);
    const groups = page.getByRole("navigation", { name }).locator("section");
    await expect(groups).toHaveCount(2);
    const first = await groups.nth(0).boundingBox(), second = await groups.nth(1).boundingBox();
    expect(first!.y).toBeCloseTo(second!.y, 0);
    expect(second!.x - (first!.x + first!.width)).toBeCloseTo(16, 0);
  }
});

test("compact desktop calendar reserves usable space for both agenda panels", async ({ page }) => {
  await sampleWorkspace(page, 1024);
  await page.goto("/calendar");
  await expect(page.getByRole("heading", { name: "Calendar", exact: true })).toBeVisible();
  const add = page.getByRole("button", { name: "Add an event to this day" });
  await expect(add).toBeVisible();
  expect(await add.evaluate(n => n.scrollWidth <= n.clientWidth + 1)).toBeTruthy();
  const calendar = await page.locator(".cal-calendar-card").boundingBox();
  const agenda = await page.locator(".cal-agenda-card").boundingBox();
  expect(agenda!.y).toBeGreaterThanOrEqual(calendar!.y + calendar!.height + 15);
});

test("phone-sized browser retains original one-column habits and header logo", async ({ page }) => {
  await sampleWorkspace(page, 390);
  await page.goto("/habits");
  const cards = page.locator(".habit-feed .habit-card");
  await expect(cards).toHaveCount(3);
  const first = await cards.nth(0).boundingBox(), next = await cards.nth(1).boundingBox();
  expect(next!.x).toBeCloseTo(first!.x, 0);
  expect(next!.y - (first!.y + first!.height)).toBeCloseTo(12, 0);
  await expect(page.locator(".mobile-header-brand .release-trigger-logo")).toBeVisible();
  await expect(page.locator(".rail .release-trigger-logo")).toBeHidden();
});

test("desktop voice actions show a development lock without starting recording", async ({ page }) => {
  await sampleWorkspace(page);
  await page.addInitScript(() => {
    const scope = window as Window & { SpeechRecognition?: unknown; speechStarted?: boolean };
    scope.speechStarted = false;
    scope.SpeechRecognition = class { start() { scope.speechStarted = true; } };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Quick actions (locked)", exact: true }).click({ timeout: 5000 });
  const dialog = page.getByRole("dialog", { name: "Voice actions" });
  await expect(dialog.getByText("Under development", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Use microphone" })).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & { speechStarted?: boolean }).speechStarted)).toBe(false);
  await dialog.getByRole("button", { name: "Got it" }).click();
  await expect(dialog).toHaveCount(0);
});
