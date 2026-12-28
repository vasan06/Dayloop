import { expect, test } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { combined: { current: 2 }, habits: [], events: [] } });
    return route.fulfill({ json: { items: [] } });
  });
});

test("Streak History is a swipe destination in both directions", async ({ page }) => {
  await page.goto("/calendar");
  const swipe = async (forward: boolean) => {
    await page.locator("main").evaluate((el, forward) => {
      const touch = (x: number) => new Touch({ identifier: 0, target: el, clientX: x, clientY: 180 });
      el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch(forward ? 270 : 100)] }));
      el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [touch(forward ? 100 : 270)] }));
    }, forward);
  };
  await expect(page.getByRole("button", { name: "Open calendar" })).toBeVisible();
  await swipe(true);
  await expect(page).toHaveURL(/\/streaks$/);
  await expect(page.getByRole("heading", { name: "Streak history", exact: true })).toBeVisible();
  await swipe(true);
  await expect(page).toHaveURL(/\/analytics$/);
  await swipe(false);
  await expect(page).toHaveURL(/\/streaks$/);
  await swipe(false);
  await expect(page).toHaveURL(/\/calendar$/);
});

test("Calendar tour step highlights the header, not Browse", async ({ page }) => {
  await page.route("**/api/v1/profile", route => route.fulfill({ json: { item: { username: "reviewer", age: 30, role: "working", tour_completed: false } } }));
  await page.goto("/");
  const tour = page.getByRole("dialog").filter({ has: page.locator(".dl-tour-card") });
  await expect(tour).toBeVisible();
  for (let i = 0; i < 9 && !(await tour.getByRole("heading", {name:"Calendar",exact:true}).count()); i++) {
    await tour.getByRole("button", {name:"Next"}).click();
  }
  await expect(tour.getByRole("heading", {name:"Calendar",exact:true})).toBeVisible();
  await expect(tour.getByText("Open the calendar from the top bar.", {exact:false})).toBeVisible();
  await expect(page.locator(".dl-tour-browse-panel")).toHaveCount(0);
  const calendar = await page.locator('button[aria-label="Open calendar"]').boundingBox();
  const ring = await page.locator(".dl-tour-ring").boundingBox();
  expect(calendar && ring && Math.abs(calendar.x + calendar.width / 2 - ring.x - ring.width / 2)).toBeLessThan(6);
});

test("tour follows the requested sequence and reveals the actual account menu", async ({ page }) => {
  await page.route("**/api/v1/profile", route => route.fulfill({ json: { item: { username: "reviewer", age: 30, role: "working", tour_completed: false } } }));
  await page.goto("/");
  const tour = page.getByRole("dialog").filter({ has: page.locator(".dl-tour-card") });
  const order = ["Dashboard","Tasks","Habits","Finance","Calendar","Profile","Settings","Feedback","Analytics","Notes","Projects","Streak history","Tracker"];
  for (const [index,title] of order.entries()) {
    await expect(tour.getByRole("heading", { name: title, exact: true })).toBeVisible();
    if (["Profile","Settings","Feedback"].includes(title)) {
      const target = page.locator('.profile-menu-portal [data-tour="' + title.toLowerCase() + '"]');
      await expect(target).toBeVisible();
      await expect(page.locator(".dl-tour-browse-panel")).toHaveCount(0);
      await expect.poll(async () => {
        const item = await target.boundingBox(), ring = await page.locator(".dl-tour-ring").boundingBox();
        return item && ring ? Math.abs(item.y + item.height/2 - ring.y - ring.height/2) : 1000;
      }).toBeLessThan(6);
    }
    if (index < order.length - 1) await tour.getByRole("button", { name:"Next" }).click();
  }
  await expect(page.locator(".profile-menu-portal")).toHaveCount(0);
});

test("starts dashboard task and habit fetches while dashboard code loads", async ({ page }) => {
  let allowDashboard!: () => void;
  const gate = new Promise<void>(resolve => { allowDashboard = resolve; });
  await page.route("**/src/pages/Dashboard.tsx", async route => {
    await gate;
    await route.continue();
  });
  const task = page.waitForRequest(request => new URL(request.url()).pathname === "/api/v1/tasks", {timeout:6000});
  const habit = page.waitForRequest(request => new URL(request.url()).pathname === "/api/v1/habits", {timeout:6000});
  try {
    await page.goto("/");
    await Promise.all([task,habit]);
  } finally {
    allowDashboard();
  }
});

test("phone voice beta is locked even if speech recognition exists", async ({ page }) => {
  let writes = 0;
  await page.addInitScript(() => {
    const scope = window as Window & { SpeechRecognition?: unknown; speechStarted?: boolean };
    scope.speechStarted = false;
    scope.SpeechRecognition = class { start() { scope.speechStarted = true; } };
  });
  await page.route("**/api/v1/tasks", async route => {
    if (route.request().method() === "POST") writes++;
    await route.fulfill({json:{items:[]}});
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Quick actions (locked)", exact:true }).click();
  const dialog = page.getByRole("dialog", {name:"Voice actions"});
  await expect(dialog.getByText("Under development", {exact:true})).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Use microphone"})).toHaveCount(0);
  expect(await page.evaluate(() => (window as Window & {speechStarted?: boolean}).speechStarted)).toBe(false);
  await dialog.getByRole("button",{name:"Got it"}).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toBe(0);
});
