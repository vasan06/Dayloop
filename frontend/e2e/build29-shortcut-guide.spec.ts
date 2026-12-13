import {expect,test} from "playwright/test";

test("only the Dashboard shortcut guide disappears after ten account opens",async({page})=>{
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  const sessions=new Map<string,number>();
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"tester",age:25,role:"working",tour_completed:true,shortcut_guide_eligible:true}}});
    if(path.endsWith("/profile/shortcut-guide-open")){
      const {session_id}=route.request().postDataJSON();
      if(!sessions.has(session_id))sessions.set(session_id,sessions.size+1);
      return route.fulfill({json:{show:sessions.get(session_id)!<=10}});
    }
    return route.fulfill({json:{items:[],series:[]}});
  });
  for(let open=1;open<=11;open++){
    await page.goto("/");
    await expect(page.locator('[data-tour="dashboard"]').first()).toBeVisible();
    const guide=page.getByRole("heading",{name:"Get comfortable"});
    if(open<11)await expect(guide).toBeVisible();
    else await expect(guide).toHaveCount(0);
    if(open===1){
      await page.locator('[data-tour="tasks"]').first().click();
      await page.locator('[data-tour="dashboard"]').first().click();
      await expect(guide).toBeVisible();
      expect(sessions.size).toBe(1);
    }
  }
  expect(sessions.size).toBe(11);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
