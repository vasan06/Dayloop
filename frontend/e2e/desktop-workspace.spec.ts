import { test, expect } from "playwright/test";

test("PC workspace keeps desktop navigation, deep links and account menu usable", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"preview",display_name:"Preview Workspace",age:25,role:"working",tour_completed:true}}});
    if (path.endsWith("/streaks/overview")) return route.fulfill({json:{combined:{current:2},habits:[],events:[]}});
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/tasks");
  await expect(page.getByRole("heading",{name:"Tasks",exact:true})).toBeVisible();
  const nav = page.getByRole("navigation",{name:"Primary",exact:true});
  await expect(nav.getByRole("link",{name:"Dashboard",exact:true})).toBeVisible();
  await expect(nav.getByRole("link",{name:"Finance",exact:true})).toBeVisible();
  await nav.getByRole("link",{name:"Finance",exact:true}).click();
  await expect(page).toHaveURL(/\/finance$/);
  await page.reload();
  await expect(page.getByRole("heading",{name:"Finance",exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await nav.getByRole("button",{name:"Open profile menu",exact:true}).click();
  await expect(page.getByRole("group",{name:"Account menu"}).getByRole("button",{name:/Feedback/})).toBeVisible();
});
