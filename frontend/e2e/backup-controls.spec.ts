import { expect, test } from "playwright/test";

for (const width of [320, 1366]) {
  test(`storage explains recovery boundaries and adapts at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem("dayloop:local-access", "true");
      localStorage.setItem("dl-theme", "light");
      Object.defineProperty(window, "showDirectoryPicker", { configurable: true, value: undefined });
    });
    await page.route("**/api/v1/**", route => {
      if (new URL(route.request().url()).pathname.endsWith("/profile")) return route.fulfill({ json: { item: { username: "backup-review", display_name: "Review", age: 25, role: "working", tour_completed: true } } });
      return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
    });
    await page.goto("/settings#storage");
    const server = page.getByRole("region", { name: "Weekly server backup" });
    await expect(server.getByText("Status not reported", { exact: true })).toBeVisible();
    await expect(server.getByText("Sunday, 03:30 IST", { exact: true })).toBeVisible();
    await expect(server.getByRole("button")).toHaveCount(0);
    await expect(server.getByRole("switch")).toHaveCount(0);
    await page.getByText("Local media and backups", { exact: true }).click();
    await page.getByText("Local media backup", { exact: true }).click();
    const panel = page.getByRole("region", { name: "Export and restore local media" });
    await expect(panel.getByRole("radio", { name: /ZIP archive/ })).toBeChecked();
    await expect(panel.getByRole("button", { name: "Export media" })).toBeDisabled();
    await expect(panel.getByLabel("Restore a backup (adds copies)")).toBeEnabled();
    await expect(panel.getByText("Browser download", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
