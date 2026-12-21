import { expect, test } from "playwright/test";

test("new task choices have separate themed cards and fit a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.endsWith("/profile")
      ? { item: { username: "tester", age: 25, role: "working", tour_completed: true } }
      : { items: path.endsWith("/projects") ? [{ id: "p", name: "A project with a long title" }] : [] } });
  });
  await page.goto("/tasks");
  await page.getByRole("button", { name: "New task", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  const trigger = dialog.getByRole("button", { name: /^Project:/ });
  await trigger.click();
  const options = dialog.getByRole("group", { name: "Project options" });
  const selected = options.getByRole("button", { name: "No project", exact: true });
  const another = options.getByRole("button", { name: "A project with a long title" });
  await expect(selected).toHaveAttribute("aria-pressed","true");
  await expect(another).toHaveCSS("border-top-width","1px");
  await expect(another).toHaveCSS("border-top-style","solid");
  await expect(another).not.toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  expect(await another.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  const fills = await Promise.all([selected,another].map(item => item.evaluate(el => getComputedStyle(el).backgroundColor)));
  expect(fills[0]).not.toBe(fills[1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await another.click();
  await expect(trigger).toHaveAccessibleName("Project: A project with a long title");
  await expect(trigger).toBeFocused();
  await expect(options).toBeHidden();
});
