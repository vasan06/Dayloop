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
    const layouts:Record<string,{columns:number;firstRow:number;cardWidth:number;containerWidth:number}>={};
    for(const mode of ["List","Grid","Matrix"]){
      const control=group.getByRole("button",{name:mode,exact:true});
      await control.click();
      await expect(control).toHaveAttribute("aria-pressed","true");
      const modeClass=(route==="/tasks"?"collection-":"habit-view-")+mode.toLowerCase();
      await expect(collection).toHaveClass(new RegExp(modeClass));
      await expect(collection.locator(".priority-surface")).toHaveCount(4);
      const expected=mode==="List"?1:mode==="Grid"?(width>760?2:1):(width>=1100?4:width>760?3:2);
      await expect.poll(()=>collection.evaluate(el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length),{message:route+" "+mode+" column count"}).toBe(expected);
      // All measurements use layout coordinates in one evaluation, independent
      // of entrance animation transforms and platform-specific font metrics.
      const geometry=await collection.evaluate(el=>{
        const cards=Array.from(el.querySelectorAll<HTMLElement>(".priority-surface"));
        const first=cards[0];
        return {
          columns:getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length,
          firstRow:cards.filter(card=>Math.abs(card.offsetTop-first.offsetTop)<=1).length,
          cardWidth:first.offsetWidth,containerWidth:el.clientWidth,
          overflow:el.scrollWidth>el.clientWidth+2,
          overlaps:cards.some((card,i)=>cards.slice(i+1).some(other=>{
            // Grid children share the same offset parent; touching edges are OK.
            return card.offsetLeft<other.offsetLeft+other.offsetWidth-1&&card.offsetLeft+card.offsetWidth>other.offsetLeft+1&&card.offsetTop<other.offsetTop+other.offsetHeight-1&&card.offsetTop+card.offsetHeight>other.offsetTop+1;
          }))
        };
      });
      expect(geometry.firstRow,route+" "+mode+" first row").toBe(expected);
      expect(geometry.overflow,route+" "+mode+" overflow").toBe(false);
      expect(geometry.overlaps,route+" "+mode+" overlap").toBe(false);
      layouts[mode]=geometry;
      if(route==="/habits"){
        const description=collection.locator(".habit-card > p.mute").first();
        if(mode==="Matrix")await expect(description).toBeHidden();
        else await expect(description).toBeVisible();
      }
    }
    expect(layouts.List.cardWidth).toBeGreaterThan(layouts.Matrix.cardWidth);
    if(width>760)expect(layouts.List.cardWidth).toBeGreaterThan(layouts.Grid.cardWidth);
    expect(layouts.Grid.cardWidth).toBeGreaterThan(layouts.Matrix.cardWidth);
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
