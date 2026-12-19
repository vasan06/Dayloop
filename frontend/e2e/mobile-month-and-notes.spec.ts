import {expect,test} from "playwright/test";
test.beforeEach(async ({page})=>{
  await page.setViewportSize({width:320,height:750});
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    const note={id:"sample",title:"Meeting",created_at:"2026-12-01",updated_at:"2026-12-01"};
    if(path.endsWith("/profile"))return route.fulfill({json:{item:{display_name:"Reviewer",username:"reviewer",age:30,role:"working",tour_completed:true}}});
    if(path.endsWith("/notes"))return route.fulfill({json:{items:[note]}});
    if(path.endsWith("/notes/sample"))return route.fulfill({json:{item:note,blocks:[]}});
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[]}});
  });
});
test("month calendar uses a compact day matrix without changing week or day",async({page})=>{
  await page.goto("/calendar");
  await page.getByRole("button",{name:"Month",exact:true}).click();
  const matrix=page.getByRole("group",{name:"Dates in this month"});
  await expect(matrix).toBeVisible();
  const dateLabel=await matrix.getByRole("button",{pressed:false}).nth(9).getAttribute("aria-label");
  expect(dateLabel).toBeTruthy();
  const day=matrix.getByRole("button",{name:dateLabel!,exact:true});
  await day.click();
  await expect(day).toHaveAttribute("aria-pressed","true");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("button",{name:"Week",exact:true}).click();
  await expect(page.locator(".cal-week-view")).toBeVisible();
  await page.getByRole("button",{name:"Day",exact:true}).click();
  await expect(page.locator(".cal-day-view")).toBeVisible();
});
test("notes still open but no longer display media controls",async({page})=>{
  await page.goto("/notes?open=sample");
  await expect(page.locator(".note-editor")).toBeVisible();
  await expect(page.getByRole("button",{name:"Media library",exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Attachments",exact:true})).toHaveCount(0);
});
