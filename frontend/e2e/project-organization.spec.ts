import { expect, test } from "playwright/test";

test("favorite projects and save a custom order on mobile without losing it on reload", async ({page}) => {
  await page.setViewportSize({width:390,height:850});
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access","true"));
  let projects = ["Alpha","Beta","Gamma"].map((name, i) => ({
    id: String(i), name, status: "active", description: "", banner_key: "aurora", icon_key: "briefcase",
    due_date: null, is_favorite: false, sort_position: i,
  }));
  let reorderWrites = 0;
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const method = route.request().method();
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"tester", age:25, role:"working", tour_completed:true}}});
    if (path.endsWith("/projects/order") && method === "PUT") {
      reorderWrites++;
      const ids = route.request().postDataJSON().project_ids as string[];
      projects = ids.map((id, i) => ({...projects.find(p => p.id === id)!, sort_position:i}));
      return route.fulfill({json:{items:projects}});
    }
    if (path.endsWith("/projects/1") && method === "PATCH") {
      projects[1] = {...projects[1], ...route.request().postDataJSON()};
      return route.fulfill({json:{item:projects[1]}});
    }
    if (path.endsWith("/projects")) return route.fulfill({json:{items:projects}});
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/projects");
  const names = page.locator(".pc h3");
  await expect(names).toHaveText(["Alpha","Beta","Gamma"]);
  await page.getByRole("button",{name:"Favorite Beta"}).click();
  await expect(page.getByRole("button",{name:"Unfavorite Beta"})).toHaveAttribute("aria-pressed","true");
  await page.getByRole("button",{name:"Favorites",exact:true}).click();
  await expect(names).toHaveText(["Beta"]);
  await page.getByRole("button",{name:"All",exact:true}).click();
  await page.getByRole("button",{name:"Reorder projects"}).click();
  await page.getByRole("button",{name:"Move Gamma up"}).click();
  await page.getByRole("button",{name:"Move Gamma up"}).click();
  await expect(names).toHaveText(["Gamma","Alpha","Beta"]);
  expect(reorderWrites).toBe(0);
  await page.getByRole("button",{name:"Save order"}).click();
  await expect(page.getByRole("button",{name:"Reorder projects"})).toBeVisible();
  expect(reorderWrites).toBe(1);
  await page.reload();
  await expect(names).toHaveText(["Gamma","Alpha","Beta"]);
  await expect(page.getByRole("button",{name:"Unfavorite Beta"})).toBeVisible();
  expect(await page.locator(".pc").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
});
