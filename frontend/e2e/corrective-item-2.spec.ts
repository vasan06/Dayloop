import { expect,test } from "playwright/test";
for(const width of [360,412]) for(const theme of ["light","dark"]){
  test(`streak sheet ${width} ${theme}`,async({page})=>{
    await page.setViewportSize({width,height:800});
    await page.addInitScript(t=>{localStorage.setItem("dayloop:local-access","true");localStorage.setItem("dl-theme",t)},theme);
    await page.route("**/api/v1/**",route=>{
      const path=new URL(route.request().url()).pathname;
      if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
      if(path.endsWith("/streaks/overview"))return route.fulfill({json:{today:"2026-12-05",combined:{current:2},longest:3,habits:Array.from({length:31},(_,i)=>({habit_id:String(i),name:i===0?"Sleep":"Habit "+i,current:i===0?2:0,best:i===0?3:0,created_day:"2026-11-01",schedule_type:"daily",active_today:true})),events:[{habit_id:"0",event_type:"failed",event_date:"2026-12-01",reason:"Late night"},{habit_id:"0",event_type:"resumed",event_date:"2026-12-02"},{habit_id:"0",event_type:"skipped",event_date:"2026-12-03"},{habit_id:"0",event_type:"continued",event_date:"2026-12-04"}]}});
      if(path.endsWith("/notifications/center"))return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
      return route.fulfill({json:{items:[]}});
    });
    await page.goto("/habits");
    await page.getByRole("button",{name:"Browse",exact:true}).click();
    await page.getByRole("button",{name:"Streak history",exact:true}).click();
    const sheet=page.getByRole("dialog",{name:"Streak overview"});
    await expect(sheet.locator(".streak-overview-row")).toHaveCount(31);
    await sheet.getByRole("button",{name:/Sleep/}).click();
    await expect(sheet.locator(".streak-day")).toHaveCount(30);
    await sheet.getByRole("button",{name:/Dec 1: Failed|1 Dec: Failed/}).click();
    await expect(sheet.getByRole("status")).toContainText("Failed");
    await expect(sheet.locator(".streak-day-detail").getByText("Late night",{exact:true})).toBeVisible();
    expect(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
    expect(await sheet.locator(".streak-day-grid").evaluateAll(grids=>grids.every(grid=>{const parent=grid.getBoundingClientRect();return Array.from(grid.children).every(cell=>{const b=cell.getBoundingClientRect();return b.left>=parent.left-1&&b.right<=parent.right+1;})}))).toBeTruthy();
    await page.screenshot({path:`docs/screenshots/item-2-${width}-${theme}.png`});
    await sheet.getByRole("button",{name:"90 days"}).click();
    await expect(sheet.locator(".streak-day")).toHaveCount(90);
    await sheet.getByRole("button",{name:"All",exact:true}).click();
    await expect(sheet.locator("details[open]")).toHaveCount(0);
    await sheet.getByRole("button",{name:/^Habit 1 0 Best/}).click();
    await expect(sheet.locator(".streak-expanded")).toHaveCount(1);
  });
}
