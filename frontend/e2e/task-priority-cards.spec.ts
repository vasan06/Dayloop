import { expect, test } from "playwright/test";

const cases = [
  ["urgent", "not_started", "Urgent"],
  ["high", "in_progress", "High"],
  ["normal", "not_started", "Normal"],
  ["low", "not_started", "Low"],
  ["urgent", "cancelled", "Cancelled"],
  ["urgent", "completed", "Completed"],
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
    await expect(rows).toHaveCount(cases.length);
    await expect(rows.last()).toHaveAttribute("data-task-status", "completed");
    const colors = new Set<string>();
    for (const [i, [priority, status, label]] of cases.entries()) {
      const card = page.locator(`[data-task-id="${i}"]`);
      await expect(card.locator(".task-card-badge")).toHaveText(label);
      await expect(card.locator(".task-card-art svg")).toHaveAttribute("aria-hidden", "true");
      await expect(card.getByRole("link")).toBeVisible();
      const badge = (await card.locator(".task-card-badge").boundingBox())!;
      const title = (await card.getByRole("link").boundingBox())!;
      const meta = (await card.locator(".task-list-meta").boundingBox())!;
      expect(Math.abs(badge.x - title.x)).toBeLessThanOrEqual(1);
      expect(title.y).toBeGreaterThanOrEqual(badge.y + badge.height - 1);
      expect(meta.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
      for (const name of [/^Toggle /, /^Edit /, /^Delete /]) await expect(card.getByRole("button", { name })).toBeVisible();
      await expect(card.getByRole("button", { name: /^Toggle / })).toHaveAttribute("aria-pressed", String(status === "completed"));
      const style = await card.evaluate((node) => {
        const computed = getComputedStyle(node);
        return { border: computed.borderTopColor, ink: computed.getPropertyValue("--task-ink").trim(), fits: node.scrollWidth <= node.clientWidth + 1 };
      });
      expect(style.fits).toBe(true);
      if (status !== "cancelled") colors.add(style.border);
      if (priority === "urgent" && status === "not_started") expect(style.ink).toBe(theme === "light" ? "#851831" : "#ffc0cb");
    }
    expect(colors.size).toBe(5);
    await expect(rows.last().locator(".task-list-title b")).toHaveCSS("text-decoration-line", "line-through");
    if (theme !== "system-dark") {
      test.setTimeout(60_000);
      await page.locator(".task-collection").screenshot({ path: testInfo.outputPath(`cards-${theme}.png`) });
      const surfaces = new Set<string>();
      for (const preset of ["default", "paper", "calm", "mono", "ocean", "sunset", "forest", "lavender", "terracotta", "slate", "rosewood", "sandstone"]) {
        await page.evaluate((preset) => localStorage.setItem("dayloop:appearance-preset", preset), preset);
        await page.reload();
        if (preset !== "default") await expect(page.locator("html")).toHaveAttribute("data-preset", preset);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(rows).toHaveCount(cases.length);
        const colors = await rows.evaluateAll((nodes) => nodes.map((node) => {
          const style = getComputedStyle(node);
          return { surface: style.backgroundImage, edge: style.borderTopColor };
        }));
        surfaces.add(colors[2].surface);
        if (preset === "mono") expect(new Set(colors.map((color) => color.edge)).size).toBe(1);
        else expect(new Set(colors.map((color) => color.edge)).size).toBe(cases.length);
        await expect(rows.locator(".task-card-badge")).toHaveText(cases.map(([, , label]) => label));
        if (preset === "forest" || preset === "lavender" || preset === "mono") {
          await page.locator(".task-collection").screenshot({ path: testInfo.outputPath(`cards-${preset}-${theme}.png`) });
        }
      }
      expect(surfaces.size).toBeGreaterThanOrEqual(8);
    }
  });
}
