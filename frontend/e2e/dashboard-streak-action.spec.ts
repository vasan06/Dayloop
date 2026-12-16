import {expect,test} from "playwright/test";

test("dashboard opens the all-habits streak from a themed mobile header action",async({page})=>{
  await page.setViewportSize({width:320,height:800});
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"tester",age:25,role:"working",tour_completed:true}}});
    if(path.endsWith("/streaks/overview"))return route.fulfill({json:{today:"2026-12-12",combined:{current:3},habits:[],events:[],longest:5}});
    if(path.endsWith("/habits"))return route.fulfill({json:{items:[{id:"walk",name:"Walk",current_streak:12}]}});
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/");
  const action=page.getByRole("button",{name:"All-habits streak: 3 days. Open streak history"});
  await expect(action).toBeVisible({timeout:12000});
  await expect(action).toHaveCSS("animation-name","none");
  expect(await action.evaluate(el=>Math.max(...getComputedStyle(el).transitionDuration.split(",").map(v=>parseFloat(v))))).toBeLessThan(0.01);
  await expect(page.getByRole("button",{name:"Open calendar"})).toHaveCSS("background-image",/linear-gradient/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await action.click();
  await expect(page.getByRole("dialog",{name:"Streak overview"})).toBeVisible();
});
