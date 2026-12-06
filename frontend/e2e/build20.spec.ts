import {expect,test} from "playwright/test";
test.beforeEach(async({page})=>{
 await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
 await page.route("**/api/v1/**",route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
  if(path.endsWith("/admin/access"))return route.fulfill({status:403,json:{detail:"Not authorized"}});
  if(path.endsWith("/notifications/center"))return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  if(path.endsWith("/streaks/overview"))return route.fulfill({json:{combined:{current:0},habits:[],events:[]}});
  return route.fulfill({json:{items:[]}});
 });
});
test("mobile theme matrix and phone preview preserve the 12 themes",async({page})=>{
 await page.setViewportSize({width:360,height:800});
 await page.goto("/settings");
 const matrix=page.getByRole("group",{name:"Theme presets"});
 await expect(matrix.getByRole("button")).toHaveCount(12);
 expect(await matrix.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(3);
 const preview=page.locator(".phone-preview");
 await expect(preview).toBeVisible();
 expect(await preview.evaluate(el=>el.clientHeight>el.clientWidth&&el.scrollWidth<=el.clientWidth+2)).toBeTruthy();
 await expect(preview.locator(".preview-phone-dock")).toBeVisible();
 await page.getByRole("button",{name:"Open profile menu"}).click();
 const menu=page.getByRole("group",{name:"Account menu"});
 await expect(menu.locator(".identity-avatar")).toBeVisible();
 await expect(menu.locator(".profile-menu-heading > .profile-theme-toggle")).toBeVisible();
 await expect(page.getByRole("link",{name:"Open admin workspace"})).toHaveCount(0);
});
test("secondary swipe loop includes finance pages in both directions",async({page})=>{
 await page.setViewportSize({width:390,height:800});
 await page.goto("/finance");
 const swipe=async(selector:string,forward:boolean)=>{
   await page.locator(selector).first().evaluate((el,forward)=>{
    const point=(x:number)=>new Touch({identifier:0,target:el,clientX:x,clientY:200});
    el.dispatchEvent(new TouchEvent("touchstart",{bubbles:true,touches:[point(forward?280:100)]}));
    el.dispatchEvent(new TouchEvent("touchend",{bubbles:true,changedTouches:[point(forward?100:280)]}));
   },forward);
 };
 await expect(page.locator("main")).toBeVisible();
 await swipe("main",true);await expect(page).toHaveURL(/transactions$/);
 await swipe("nav[aria-label=Primary]",true);await expect(page).toHaveURL(/budgets$/);
 await swipe("main",false);await expect(page).toHaveURL(/transactions$/);
 await swipe("nav[aria-label=Primary]",false);await expect(page).toHaveURL(/finance$/);
});
test("habit completion keeps geometry and neutral surface",async({page})=>{
 await page.setViewportSize({width:390,height:850});
 let completed=false;
 const fixture=()=>[0,1].map(i=>({id:String(i),name:"Habit "+i,description:"Daily check-in",timezone:"UTC",measurement_type:"boolean",today_status:i===0&&completed?"completed":null,completed_today:i===0&&completed,current_streak:0,consistency_30d:0,scheduled_days_30d:30,reminder_config:{type:"daily"}}));
 await page.route("**/api/v1/habits",route=>route.fulfill({json:{items:fixture()}}));
 await page.route("**/api/v1/habits/0/entries/**",route=>{completed=route.request().method()!=="DELETE";return route.fulfill({json:{item:{id:"entry",habit_id:"0",status:"completed"}}});});
 await page.goto("/habits");
 const group=page.getByRole("group",{name:"Habit view"});
 for(const mode of ["Grid","Matrix"]){
  await page.goto("/settings");
  await group.getByRole("button",{name:mode,exact:true}).click();
  await page.goto("/habits");
  const card=page.locator('[data-habit-id="0"]');
  await expect(card).toBeVisible();
  const before=await card.evaluate(el=>({height:el.offsetHeight,width:el.offsetWidth,bg:getComputedStyle(el).backgroundColor}));
  await card.getByRole("button",{name:"Input",exact:true}).click();
  await page.getByRole("dialog",{name:"Log Habit 0"}).getByRole("button",{name:"Save",exact:true}).click();
  await expect(card).toContainText("Completed today");
  const after=await card.evaluate(el=>({height:el.offsetHeight,width:el.offsetWidth,bg:getComputedStyle(el).backgroundColor}));
  expect(after).toEqual(before);
  expect(await page.locator(".habit-grid [data-habit-id]").first().getAttribute("data-habit-id")).toBe("1");
  await card.getByRole("button",{name:"Undo completion"}).click();
  await expect(page.locator(".habit-grid [data-habit-id]").first()).toHaveAttribute("data-habit-id","0");
 }
});
