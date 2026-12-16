import { expect, test } from "playwright/test";

test("an owner can recheck access after server configuration and open administration", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  let ownerAllowed = false;
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"owner",display_name:"Owner",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/admin/access")) return ownerAllowed
      ? route.fulfill({json:{allowed:true}})
      : route.fulfill({status:503,json:{detail:"The administrator identity is not configured."}});
    if (path.endsWith("/admin/overview")) return route.fulfill({json:{counts:{users:1},user_creations:[],task_creations:[]}});
    if (path.endsWith("/admin/users")) return route.fulfill({json:{items:[],total:1,page:1,limit:50}});
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  });
  await page.goto("/settings");
  await page.getByRole("link",{name:/^Administration/}).click();
  await expect(page.getByText("Owner access is not configured on this DayLoop API server.")).toBeVisible();
  await expect(page.getByRole("link",{name:"Open admin workspace"})).toHaveCount(0);
  ownerAllowed = true;
  await page.getByRole("button",{name:"Check admin access again"}).click();
  await page.getByRole("link",{name:"Open admin workspace"}).click();
  await expect(page.getByRole("navigation",{name:"Admin navigation"})).toBeVisible();
});
