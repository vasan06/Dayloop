import { expect, test } from "playwright/test";

const cases = [
  ["urgent", "not_started", "Urgent"],
  ["high", "in_progress", "High"],
  ["normal", "not_started", "Normal"],
  ["low", "not_started", "Low"],
  ["urgent", "cancelled", "Urgent"],
  ["urgent", "completed", "Urgent"],
] as const;

for (const theme of ["light", "dark", "system-dark"] as const) {
  test(`task card identity in ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 1150 });
    await page.emulateMedia({ colorScheme: theme === "light" ? "light" : "dark" });
    await page.addInitScript((theme) => {
      localStorage.setItem("dayloop:local-access", "true");
      localStorage.setItem("dl-theme", theme === "system-dark" ? "system" : theme);
    }, theme);
    await page.route("**/api/v1/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "demo", display_name: "Demo", age: 30, role: "working", tour_completed: true } } });
      if (path.endsWith("/tasks")) return route.fulfill({ json: { items: cases.map(([priority, status], i) => ({
        id: String(i), title: ["Finish project report and share with the team", "Prepare team meeting slides", "Update documentation", "Organize workspace and files", "Cancel old booking", "Reply to client emails"][i],
        status, priority, parent_task_id: null, project_id: "demo", due_at: i === 1 ? "2030-12-10T12:00:00Z" : null,
      })) } });
      if (path.endsWith("/projects")) return route.fulfill({ json: { items: [{ id: "demo", name: "DayLoop" }] } });
      return route.fulfill({ json: { items: [] } });
    });
    await page.goto("/tasks");
    if (theme !== "system-dark") await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const rows = page.locator(".task-list-row");
    const showAll = async () => {
      const filter = page.getByRole("button", {name:"Filters: Open", exact:true});
      await filter.click();
      await page.getByRole("dialog",{name:"Filter tasks"}).getByRole("button",{name:/^All /}).click();
    };
    await showAll();
    await expect(rows).toHaveCount(cases.length);
    await expect(rows.last()).toHaveAttribute("data-task-status", "completed");
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [i, [, status, label]] of cases.entries()) {
      const card = page.locator(`[data-task-id="${i}"]`);
      await expect(card.locator(".task-card-badge")).toHaveText(label);
      await expect(card.locator(".task-card-badge svg, .task-priority-dot")).toHaveCount(0);
      await expect(card.getByRole("button", { name: /^Status for / })).toHaveAttribute("aria-haspopup", "dialog");
      await expect(card.getByRole("link")).toBeVisible();
      const badge = (await card.locator(".task-card-badge").boundingBox())!;
      const title = (await card.getByRole("link").boundingBox())!;
      const meta = (await card.locator(".task-list-meta").boundingBox())!;
      expect(Math.abs(badge.x - title.x)).toBeLessThanOrEqual(1);
      expect(title.y).toBeGreaterThanOrEqual(badge.y + badge.height - 1);
      expect(meta.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
      for (const name of [/^Toggle /, /^Edit /, /^Delete /]) await expect(card.getByRole("button", { name })).toBeVisible();
      await expect(card.getByRole("button", { name: /^Toggle / })).toHaveAttribute("aria-pressed", String(status === "completed"));
      expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
      await expect(card).toHaveCSS("animation-name", "none");
      expect(await card.evaluate(el => getComputedStyle(el, "::after").animationName)).toBe("none");
    }
    await expect(rows.last().locator(".task-list-title b")).toHaveCSS("text-decoration-line", "line-through");
    if (theme !== "system-dark") {
      test.setTimeout(60_000);
      await page.locator(".task-collection").screenshot({ path: testInfo.outputPath(`cards-${theme}.png`) });

      for (const preset of ["default", "paper", "calm", "mono", "ocean", "sunset", "forest", "lavender", "terracotta", "slate", "rosewood", "sandstone"]) {
        await page.evaluate((preset) => localStorage.setItem("dayloop:appearance-preset", preset), preset);
        await page.reload();
        await showAll();
        if (preset !== "default") await expect(page.locator("html")).toHaveAttribute("data-preset", preset);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(rows).toHaveCount(cases.length);
        const colors = await rows.evaluateAll((nodes) => nodes.map((node) => {
          const style = getComputedStyle(node);
          return { surface: style.backgroundImage, edge: style.boxShadow };
        }));
        expect(colors.every(color => color.surface === "none")).toBe(true);
        expect(new Set(colors.map((color) => color.edge)).size).toBeGreaterThanOrEqual(4);
        await expect(rows.locator(".task-card-badge")).toHaveText(cases.map(([, , label]) => label));
        if (preset === "forest" || preset === "lavender" || preset === "mono") {
          await page.locator(".task-collection").screenshot({ path: testInfo.outputPath(`cards-${preset}-${theme}.png`) });
        }
      }
      await page.emulateMedia({ reducedMotion: "no-preference" });
      const ring = (index: number) => rows.nth(index).evaluate(el => {
        const edge = getComputedStyle(el, "::after");
        return [edge.animationName, edge.animationIterationCount, edge.pointerEvents];
      });
      expect(await ring(0)).toEqual(["task-rail-travel", "infinite", "none"]);
      expect(await ring(1)).toEqual(["task-rail-travel", "infinite", "none"]);
      expect(await ring(2)).toEqual(["task-rail-travel", "infinite", "none"]);
      expect(await ring(3)).toEqual(["task-rail-travel", "infinite", "none"]);
      expect((await ring(4))[0]).toBe("none");
      expect((await ring(5))[0]).toBe("task-rail-travel");
      await page.locator("html").evaluate(el => {el.dataset.motion = "reduce";});
      expect((await ring(0))[0]).toBe("none");
      await expect(rows.locator(".task-priority-dot")).toHaveCount(0);
    }
  });
}

test("task progress updates in place, without replacing its priority", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  let status = "not_started";
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "demo", display_name: "Demo", age: 30, role: "working", tour_completed: true } } });
    const task = () => ({ id: "progress-example", title: "Ship it", status, priority: "high", parent_task_id: null, project_id: null, due_at: null });
    if (path.endsWith("/tasks")) return route.fulfill({ json: { items: [task()] } });
    if (path.endsWith("/tasks/progress-example") && route.request().method() === "PATCH") {
      const submitted = route.request().postDataJSON().status;
      if (submitted === "waiting") return route.fulfill({ status: 409, json: { detail: "Status update did not save." } });
      status = submitted;
      return route.fulfill({ json: { item: task() } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/tasks");
  const row = page.locator('[data-task-id="progress-example"]');
  const picker = row.getByRole("button", { name: /^Status for Ship it:/ });
  const choose = async (label: string) => { await picker.click(); await page.getByRole("dialog",{name:"Change status"}).getByRole("button",{name:label,exact:true}).click(); };
  await choose("In progress");
  await expect(row).toHaveAttribute("data-task-status", "in_progress");
  await page.getByRole("button",{name:"Filters: Open"}).click();
  await page.getByRole("dialog",{name:"Filter tasks"}).getByRole("button",{name:/^All /}).click();
  await choose("Done");
  await expect(row).toHaveAttribute("data-task-status", "completed");
  await expect(row.locator(".task-card-badge")).toHaveText("High");
  await expect(row.getByRole("button", { name: "Toggle Ship it" })).toHaveAttribute("aria-pressed", "true");
  await choose("Waiting");
  await expect(page.getByText("Status update did not save.")).toBeVisible();
  await expect(picker).toHaveAccessibleName("Status for Ship it: Done");
});
