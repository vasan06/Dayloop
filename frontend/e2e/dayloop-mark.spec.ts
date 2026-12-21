import { expect, test } from "playwright/test";

test("Admin uses the original DayLoop mark and honours reduced motion", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/admin/overview")) return route.fulfill({ json: { counts: { users: 1 }, user_creations: [], task_creations: [] } });
    return route.fulfill({ json: path.endsWith("/profile")
      ? { item: { username: "tester", age: 25, role: "working", tour_completed: true, display_name: "Tester" } }
      : { items: [] } });
  });
  await page.goto("/admin");
  const mark = page.locator(".admin-login .dayloop-mark, .admin-brand .dayloop-mark").first();
  await expect(mark).toBeVisible();
  expect(await mark.evaluate(el => Array.from(el.querySelectorAll("circle"), circle => circle.getAttribute("fill")))).toEqual(["#0F1014", "none", "#FFFFFF"]);
  await expect(mark.locator(".dayloop-mark-ring")).toHaveCSS("animation-name", "dayloop-logo-spin");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(mark.locator(".dayloop-mark-ring")).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator("html").evaluate(root => { root.dataset.motion = "reduce"; });
  await expect(mark.locator(".dayloop-mark-ring")).toHaveCSS("animation-name", "none");
});
