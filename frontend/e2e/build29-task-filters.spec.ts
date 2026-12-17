import {expect,test} from "playwright/test";

test("Tasks defaults to open, uses themed selections, and keeps completed rails moving",async({page})=>{
  await page.setViewportSize({width:320,height:800});
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  const items=[
    ["open","Open example","in_progress","p"],
    ["done","Completed example","completed","q"],
    ["cancel","Cancelled example","cancelled","p"],
  ].map(([id,title,status,project_id])=>({id,title,status,project_id,priority:"high",parent_task_id:null,due_at:null}));
  await page.route("**/api/v1/**",route=>{
    const p=new URL(route.request().url()).pathname;
    if(p.endsWith("/profile"))return route.fulfill({json:{item:{username:"tester",age:25,role:"working",tour_completed:true}}});
    if(p.endsWith("/tasks"))return route.fulfill({json:{items}});
    if(p.endsWith("/projects"))return route.fulfill({json:{items:[{id:"p",name:"Personal"},{id:"q",name:"Work"}]}});
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/tasks");
  const rows=page.locator(".task-list-row");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Open example");
  await page.getByRole("button",{name:"Project: All projects"}).click();
  const project=page.getByRole("dialog",{name:"Choose project"});
  await expect(project).toBeVisible();
  expect(await project.getByRole("button",{name:"Work",exact:true}).evaluate(el=>getComputedStyle(el).borderTopColor)).not.toBe("rgba(0, 0, 0, 0)");
  expect(await project.evaluate(el=>getComputedStyle(el).backdropFilter)).toContain("blur");
  await project.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  const geometry = await project.evaluate(el => {
    const box = el.getBoundingClientRect();
    return { midpoint: box.top + box.height / 2, center: innerHeight / 2,
      left: box.left, right: box.right, width: innerWidth };
  });
  expect(Math.abs(geometry.midpoint - geometry.center)).toBeLessThan(20);
  expect(geometry.left).toBeGreaterThan(0);
  expect(geometry.right).toBeLessThan(geometry.width);
  await page.keyboard.press("Escape");
  await expect(project).toBeHidden();
  await expect(page.getByRole("button",{name:"Project: All projects"})).toBeFocused();
  await page.getByRole("button",{name:"Project: All projects"}).click();
  await project.getByRole("button",{name:"Work",exact:true}).click();
  await expect(rows).toHaveCount(0);
  await page.getByRole("button",{name:"Project: Work"}).click();
  await project.getByRole("button",{name:"All projects",exact:true}).click();
  await page.getByRole("button",{name:"Filters: Open"}).click();
  const filter=page.getByRole("dialog",{name:"Filter tasks"});
  await filter.getByRole("button",{name:/^Completed/}).click();
  await expect(rows.first()).toContainText("Completed example");
  const animation=()=>rows.first().evaluate(el=>getComputedStyle(el,"::after").animationName);
  await page.emulateMedia({reducedMotion:"no-preference"});
  expect(await animation()).toBe("task-rail-travel");
  await page.emulateMedia({reducedMotion:"reduce"});
  expect(await animation()).toBe("none");
  await page.getByRole("button",{name:"Filters: Completed"}).click();
  await filter.getByRole("button",{name:/^Cancelled/}).click();
  await expect(rows.first()).toHaveAttribute("data-task-status","cancelled");
  await page.getByRole("button",{name:/Status for Cancelled example/}).click();
  await expect(page.getByRole("dialog",{name:"Change status"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
