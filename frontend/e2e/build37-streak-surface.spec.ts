import { expect, test } from "playwright/test";

test("streak history uses workspace cards and fits small light and dark screens", async ({ page }) => {
  await page.setViewportSize({width: 320, height: 760});
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({json: path.endsWith("/profile")
      ? {item: {username:"tester",display_name:"Tester",age:30,role:"working",tour_completed:true}}
      : path.endsWith("/streaks/overview") ? {combined:{current:1},longest:2,today:"2026-12-21",events:[],habits:[{habit_id:"h",name:"Read",current:1,active_today:true}]} : {items:[]}});
  });
  await page.goto("/streaks");
  const surface = page.locator(".streak-history-surface");
  await expect(page.getByRole("heading",{name:"Streak history"})).toBeVisible();
  await expect(surface.getByRole("region",{name:"Streak overview"})).toBeVisible();
  await expect(surface).not.toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  await page.getByRole("button",{name:"Matrix",exact:true}).click();
  await expect(page.getByRole("button",{name:"Matrix",exact:true})).toHaveAttribute("aria-pressed","true");
  await page.locator("html").evaluate(element => { element.dataset.theme = "dark"; });
  await expect(surface).not.toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
