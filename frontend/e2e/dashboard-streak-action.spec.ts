import {expect,test} from "playwright/test";

test("mobile Search shares a configurable streak on every main page", async ({page})=>{
  await page.setViewportSize({width:320,height:800});
  await page.clock.setFixedTime(new Date("2026-12-11T12:00:00Z"));
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  let waterComplete = false;
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"tester",age:25,role:"working",tour_completed:true}}});
    if(path.endsWith("/streaks/overview"))return route.fulfill({json:{
      timezone:"UTC", today:"2026-12-11", combined:{current:9}, longest:9,
      habits:[
        {habit_id:"walk",name:"Walk",current:2,created_day:"2026-12-10",schedule_type:"daily",last_update:"2026-12-11",today_status:"completed"},
        {habit_id:"water",name:"Water",current:1,created_day:"2026-12-10",schedule_type:"daily",last_update:"2026-12-11",today_status:waterComplete ? "completed" : null},
        {habit_id:"study",name:"Study",current:0,created_day:"2026-12-10",schedule_type:"daily",last_update:"2026-12-11",today_status:"missed"},
      ],
      events:[{habit_id:"walk",event_type:"started",event_date:"2026-12-10"},{habit_id:"water",event_type:"started",event_date:"2026-12-10"}],
    }});
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/");
  const search=page.getByRole("button",{name:"Open command palette"});
  const start=page.getByRole("button",{name:"Choose streak habits",exact:true});
  await expect(start).toBeVisible({timeout:12000});
  expect(await search.evaluate(el=>el.nextElementSibling?.classList.contains("header-streak-action"))).toBe(true);
  await start.click();
  const dialog=page.getByRole("dialog",{name:"Choose streak habits"});
  await dialog.getByRole("checkbox",{name:"Walk"}).check();
  await dialog.getByRole("checkbox",{name:"Water"}).check();
  await dialog.getByRole("button",{name:"Save selection"}).click();
  await expect(page.getByRole("button",{name:"Streak habits: 1 day. Edit selection"})).toHaveAttribute("data-active","false");
  waterComplete=true;
  await page.goto("/settings");
  const action=page.getByRole("button",{name:"Streak habits: 2 days. Edit selection"});
  await expect(action).toHaveAttribute("data-active","true");
  await expect(action).toHaveCSS("animation-name","none");
  expect(await action.evaluate(el=>Math.max(...getComputedStyle(el).transitionDuration.split(",").map(parseFloat)))).toBeLessThan(0.01);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await action.click();
  await expect(dialog.getByRole("checkbox",{name:"Walk"})).toBeChecked();
  await expect(dialog.getByRole("checkbox",{name:"Study"})).not.toBeChecked();
  await dialog.getByRole("button",{name:"View streak history"}).click();
  await expect(page.getByRole("dialog",{name:"Streak overview"})).toBeVisible();
});
