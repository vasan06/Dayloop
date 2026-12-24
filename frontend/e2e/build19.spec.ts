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
for(const width of [360,412,1280]) test("fixed collection geometry and priority cards "+width, async({page})=>{
  await page.setViewportSize({width,height:850});
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(()=>{localStorage.setItem("dayloop:task-view","matrix");localStorage.setItem("dayloop:habit-view","grid");});
  await page.goto("/settings#interface");
  for (const name of ["Task view","Habit view"]) await expect(page.getByRole("group",{name,exact:true})).toHaveCount(0);
  for(const [route,item] of [["/tasks","[data-task-id]"],["/habits","[data-habit-id]"]]){
    await page.goto(route);
    const cards=page.locator(item);
    await expect(cards).toHaveCount(4);
    const boxes=await cards.evaluateAll(nodes=>nodes.map(node=>{
      const b=node.getBoundingClientRect();return {x:b.x,width:b.width,y:b.y,bottom:b.bottom};
    }));
    expect(boxes.every(box=>box.x>=0&&box.x+box.width<=width+1)).toBe(true);
    if (route === "/habits" && width >= 901) {
      // The fixed desktop layout now uses responsive columns, not a user-selectable view.
      expect(boxes.some((box, index) => index > 0 && Math.abs(box.y - boxes[0].y) < 1 && box.x > boxes[0].x)).toBe(true);
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        const overlaps = a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 &&
          a.y < b.bottom - 1 && b.y < a.bottom - 1;
        expect(overlaps, "desktop habit cards must not overlap").toBe(false);
      }
    } else expect(boxes.every((box,index)=>!index||boxes[index-1].bottom<=box.y+1)).toBe(true);
    if(route==="/tasks"){
      const labels=await page.locator(".task-card-badge").allTextContents();
      expect(labels.sort()).toEqual(["High","Low","Normal","Urgent"]);
      const colors=await page.locator(".task-list-row").evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).boxShadow));
      expect(new Set(colors).size).toBe(4);
      await expect(page.getByText(/Overdue ·/)).toHaveCount(1);
    } else await expect(page.locator(".habit-reminder-mark")).toHaveCount(1);
  }
  if (width < 800) {
    await page.getByRole("button",{name:"Browse",exact:true}).click();
    await page.getByRole("button",{name:"Streak history",exact:true}).click();
  } else await page.getByRole("button",{name:/Open streak panel/}).click();
  const layouts=page.getByRole("group",{name:"Streak layout"});
  await expect(layouts.getByRole("button",{name:"Matrix"})).toBeVisible();
  await layouts.getByRole("button",{name:"Matrix"}).click();
  await expect(layouts.getByRole("button",{name:"Matrix"})).toHaveAttribute("aria-pressed","true");
  await expect(layouts.getByRole("button",{name:"List"})).toBeVisible();
});
test("profile theme toggle is icon only",async({page})=>{
  await page.goto("/tasks");
  await page.getByRole("button",{name:"Open profile menu"}).click();
  const menu=page.getByRole("group",{name:"Account menu"});
  await expect(menu.locator(".profile-theme-toggle")).toBeVisible();
  await expect(menu.locator(".profile-theme-toggle")).toHaveText("");
  await expect(menu.getByText("Switch account",{exact:true})).toHaveCount(0);
});
