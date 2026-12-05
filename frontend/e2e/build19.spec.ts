import { expect, test } from "playwright/test";
test.beforeEach(async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**",route=>{
    const p=new URL(route.request().url()).pathname;
    if(p.endsWith("/profile"))return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
    if(p.endsWith("/streaks/overview"))return route.fulfill({json:{combined:{current:0},habits:[],events:[]}});
    if(p.endsWith("/notifications/center"))return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
    if(p.endsWith("/tasks"))return route.fulfill({json:{items:["low","urgent","normal","high"].map((priority,i)=>({id:String(i),title:"Task "+priority,priority,status:"not_started",due_at:i===0?"2020-01-01T00:00:00Z":null,parent_task_id:null,project_id:null}))}});
    if(p.endsWith("/habits"))return route.fulfill({json:{items:Array.from({length:4},(_,i)=>({id:String(i),name:"Habit "+i,timezone:"UTC",measurement_type:"boolean",today_status:null,current_streak:0,consistency_30d:0,scheduled_days_30d:30,description:"Habit details",reminder_config:{type:i===0?"daily":"none"}}))}});
    return route.fulfill({json:{items:[]}});
  });
});
for(const width of [360,412,1280])test("distinct layouts and priority surfaces "+width,async({page})=>{
  await page.setViewportSize({width,height:850});
  for(const [route,selector,label] of [["/tasks",".task-collection","Task view"],["/habits",".habit-grid","Habit view"]]){
    await page.goto(route);
    const group=page.getByRole("group",{name:label});
    const collection=page.locator(selector).first();
    const sizes:number[]=[];
    for(const mode of ["List","Grid","Matrix"]){
      await group.getByRole("button",{name:mode,exact:true}).click();
      await expect(collection).toBeVisible();
      await expect(collection.locator(".priority-surface")).toHaveCount(4);
      sizes.push(await collection.locator(".priority-surface").first().evaluate(el=>el.getBoundingClientRect().height));
      expect(await collection.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBeTruthy();
    }
    expect(new Set(sizes.map(Math.round)).size).toBeGreaterThan(1);
    await expect(collection.locator(route==="/tasks"?".deadline-overdue":".priority-high")).toHaveCount(1);
  }
});
test("profile theme toggle is icon only",async({page})=>{
  await page.goto("/tasks");
  await page.getByRole("button",{name:"Open profile menu"}).click();
  const menu=page.getByRole("group",{name:"Account menu"});
  await expect(menu.locator(".profile-theme-toggle")).toBeVisible();
  await expect(menu.locator(".profile-theme-toggle")).toHaveText("");
  await expect(menu.getByText("Switch account",{exact:true})).toHaveCount(0);
});
