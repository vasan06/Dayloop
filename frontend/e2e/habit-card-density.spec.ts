import { expect, test } from "playwright/test";

for (const width of [320, 390]) test(`habit cards restore the full layout and equal spacing at ${width}px`, async ({page}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({width,height:820});
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  const items = ["pending","completed","skipped"].map((status,index)=>({
    id:String(index),name:`Habit ${index}`,timezone:"UTC",today_status:status,
    completed_today:status==="completed",current_streak:0,consistency_30d:20,
    scheduled_days_30d:30,measurement_type:"boolean",schedule_type:"daily",
  }));
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    return route.fulfill({json:path.endsWith("/profile")?{item:{username:"tester",age:25,role:"working",tour_completed:true}}:{items:path.endsWith("/habits")?items:[]}});
  });
  await page.goto("/habits");
  const cards=page.locator(".habit-feed .habit-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.locator(".habit-status-rail")).toHaveCount(0, {timeout:1500});
  await expect(cards.getByText("Skipped today")).toBeVisible();
  await expect(cards.getByRole("button",{name:"Undo completion"})).toBeVisible();
  const layout=await cards.evaluateAll(nodes=>nodes.map(node=>{
    const rect=node.getBoundingClientRect();
    const style=getComputedStyle(node);
    return {top:rect.top,bottom:rect.bottom,overflow:node.scrollWidth>node.clientWidth,
      padding:style.padding,rowGap:style.rowGap,statusHeight:node.querySelector(".habit-status-line")?.clientHeight};
  }));
  expect(layout.map(({padding,rowGap,statusHeight})=>({padding,rowGap,statusHeight}))).toEqual(
    Array.from({length:3},()=>({padding:"14px",rowGap:"9px",statusHeight:34})),
  );
  expect(layout.every(card=>!card.overflow),JSON.stringify(layout)).toBeTruthy();
  await expect(cards.filter({hasText:"Habit 0"}).getByRole("button",{name:"Check in",exact:true})).toBeVisible();
  for (const name of ["Habit 1","Habit 2"]) {
    await expect(cards.filter({hasText:name}).getByRole("button",{name:"Edit check-in",exact:true})).toBeVisible();
  }
  const commentBox=await cards.first().getByRole("button",{name:"Entries & comments"}).boundingBox();
  for (const name of ["Check in"]) {
    const action = await cards.first().getByRole("button", { name, exact: true }).boundingBox();
    expect(action!.y).toBeCloseTo(commentBox!.y, 1);
  }
  const actionMetrics = await cards.first().locator(".habit-card-actions button").evaluateAll(buttons =>
    buttons.map(button => ({font: parseFloat(getComputedStyle(button).fontSize), fits: button.scrollWidth <= button.clientWidth})));
  expect(actionMetrics).toHaveLength(2);
  expect(actionMetrics.every(({font, fits}) => font >= 12 && fits)).toBeTruthy();
  const progressBox=await cards.first().getByRole("button",{name:"View progress"}).boundingBox();
  expect(progressBox!.y).toBeGreaterThanOrEqual(commentBox!.y+commentBox!.height);
  expect(layout[1].top-layout[0].bottom).toBeCloseTo(12, 1);
  expect(layout[2].top-layout[1].bottom).toBeCloseTo(12, 1);
  await cards.first().getByRole("button",{name:"View progress"}).click();
  await expect(cards.first().getByRole("button",{name:"Hide progress"})).toHaveAttribute("aria-expanded","true");
  await cards.first().getByRole("button",{name:"Entries & comments"}).click();
  await expect(page.getByRole("dialog",{name:"Entries & comments"})).toBeVisible();
});
