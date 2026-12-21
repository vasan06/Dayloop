import { expect, test } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({width: 390, height: 800});
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/streaks/overview")) return route.fulfill({json:{combined:{current:0},habits:[],events:[]}});
    if (path.endsWith("/tasks")) return route.fulfill({json:{items:[
      {id:"1",title:"Urgent demo task",status:"open",priority:"urgent",due_at:"2020-01-01T12:00:00Z"},
      {id:"2",title:"Upcoming demo task",status:"open",priority:"normal",due_at:"2050-01-01T12:00:00Z"},
    ]}});
    return route.fulfill({json:{items:[]}});
  });
});

test("release history shows three builds per page and About shows installed notes directly", async ({page}) => {
  await page.goto("/settings#about");
  await expect(page.getByRole("heading",{name:/current version/i})).toBeVisible();
  await expect(page.locator(".settings-section .release-trigger")).toHaveCount(0);
  await page.locator(".scroll-reactive-header").getByRole("button",{name:/release history/i}).first().click();
  const dialog=page.getByRole("dialog",{name:"What's new in DayLoop"});
  await expect(dialog.locator(".release-entry")).toHaveCount(3);
  const first=await dialog.locator(".release-entry").first().locator("b").innerText();
  await dialog.getByRole("button",{name:"Next release page"}).click();
  await expect(dialog.locator(".release-entry").first().locator("b")).not.toHaveText(first);
  await dialog.getByRole("button",{name:"Previous release page"}).click();
  await expect(dialog.locator(".release-entry").first().locator("b")).toHaveText(first);
});

test("dashboard arrows browse tasks without changing them", async ({page}) => {
  await page.goto("/");
  const card=page.locator(".nba");
  await expect(card.getByRole("heading",{name:"Urgent demo task"})).toBeVisible();
  await expect(card.getByRole("button",{name:"Previous suggested task"})).toBeDisabled();
  await card.getByRole("button",{name:"Next suggested task"}).click();
  await expect(card.getByRole("heading",{name:"Upcoming demo task"})).toBeVisible();
  await card.getByRole("button",{name:"Previous suggested task"}).click();
  await expect(card.getByRole("heading",{name:"Urgent demo task"})).toBeVisible();
});

test("sticky workspace controls do not have a full-width backing layer", async ({page}) => {
  await page.goto("/settings#about");
  const header=page.locator(".scroll-reactive-header");
  await expect(header.getByRole("button",{name:"Open command palette"})).toBeVisible();
  expect(await header.evaluate(el=>getComputedStyle(el,"::before").content)).toBe("none");
});

test("Tasks search and title allow comfortable touch without horizontal overflow", async ({page}) => {
  await page.setViewportSize({width:320,height:800});
  await page.goto("/tasks");
  const search=page.getByRole("textbox",{name:"Filter tasks"});
  const title=page.getByRole("link",{name:"Urgent demo task"});
  await expect(title).toBeVisible();
  await expect.poll(async()=>Math.round((await search.boundingBox())!.height)).toBeGreaterThanOrEqual(36);
  await expect.poll(async()=>Math.round((await title.boundingBox())!.height)).toBeGreaterThanOrEqual(32);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test("dashboard startup defers detailed Streak History code until it is opened", async ({page}) => {
  const downloads:string[]=[];
  page.on("request", request=> downloads.push(new URL(request.url()).pathname));
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Urgent demo task"})).toBeVisible();
  expect(downloads.filter(path=> path.endsWith("/StreakHistoryContent.tsx"))).toHaveLength(0);
  await page.getByRole("button",{name:/streak habits/i}).click();
  await page.getByRole("button",{name:"View streak history"}).click();
  await expect(page.getByRole("dialog",{name:"Streak overview"})).toBeVisible();
  await expect.poll(()=>downloads.filter(path=> path.endsWith("/StreakHistoryContent.tsx")).length).toBe(1);
});

test("task notification Input opens an edit draft without sending a write", async ({page}) => {
  let writes=0;
  page.on("request",request=> { if(["POST","PUT","PATCH","DELETE"].includes(request.method()) && request.url().includes("/api/v1/tasks")) writes++; });
  await page.goto("/tasks/1?notification=input");
  const dialog=page.getByRole("dialog",{name:"Edit task"});
  await expect(dialog.getByRole("textbox",{name:"Title *",exact:true})).toHaveValue("Urgent demo task");
  await dialog.getByRole("button",{name:"Cancel",exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/tasks\/1$/);
  expect(writes).toBe(0);
});

test("direct Admin launch honors system dark preference without visiting a workspace page first",async({page})=>{
  await page.emulateMedia({colorScheme:"dark"});
  await page.route("**/api/v1/admin/access", r=>r.fulfill({json:{allowed:true}}));
  await page.route("**/api/v1/admin/users?*", r=>r.fulfill({json:{items:[],total:0}}));
  await page.goto("/admin");
  await expect(page.getByRole("heading",{name:"Users",exact:true})).toBeVisible();
  const admin=page.locator(".admin-shell");
  await expect(admin).toHaveCSS("background-color","rgb(7, 8, 10)");
});

test("Finance places income and expenses side by side without losing amounts at 320px",async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.route("**/api/v1/finance/summary?*",route=>route.fulfill({json:{income:"999999999.99",expenses:"1234567.89",net:"998765432.10"}}));
  await page.goto("/finance");
  const metrics=page.getByRole("region",{name:"Monthly totals"}).locator(".finance-summary-card");
  await expect(metrics).toHaveCount(3);
  await expect(metrics.locator("dt")).toHaveText(["Income", "Expenses", "Balance"]);
  await expect(metrics.locator("dd")).toHaveText(["₹99,99,99,999.99", "₹12,34,567.89", "₹99,87,65,432.1"]);
  expect(await metrics.evaluateAll(parts=>parts.map(part=>Math.round(part.getBoundingClientRect().top))).then(([income,expenses,net])=>income===expenses&&net>expenses)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
