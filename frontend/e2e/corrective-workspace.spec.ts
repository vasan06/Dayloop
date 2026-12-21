import { expect, test } from "playwright/test";
const profile = {username:"tester", display_name:"Tester", age:30, role:"working", tour_completed:true};
test.beforeEach(async ({page})=>{
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**",r=>{
    const p=new URL(r.request().url()).pathname;
    return r.fulfill({json:p.endsWith("/profile")?{item:profile}:p.endsWith("/streaks/overview")?{combined:{current:0},habits:[],events:[]}:p.endsWith("/notifications/center")?{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}:{items:[]}});
  });
});
test("original themes persist and preserve independent color mode",async({page})=>{
  await page.setViewportSize({width:360,height:800});
  await page.goto("/settings#appearance");
  await page.getByRole("button",{name:"Dark",exact:true}).click();
  const colors = new Set<string>();
  for(const [id,name] of [["forest","Forest"],["lavender","Lavender"],["paper","Paper"],["calm","Calm"],["mono","Mono"],["ocean","Ocean"],["sunset","Sunset"],["terracotta","Terracotta"],["slate","Slate"],["rosewood","Rosewood"],["sandstone","Sandstone"]]){
    await page.getByRole("button",{name:new RegExp("^"+name)}).click();
    await expect(page.locator("html")).toHaveAttribute("data-preset",id);
    await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
    colors.add(await page.locator("html").evaluate(el=>getComputedStyle(el).getPropertyValue("--acc").trim()));
  }
  expect(colors.size).toBeGreaterThan(3);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-preset","sandstone");
  await page.screenshot({path:"docs/screenshots/corrective-themes-360-dark.png",fullPage:true});
  await page.getByRole("button",{name:"Light",exact:true}).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme","light");
  await page.screenshot({path:"docs/screenshots/corrective-themes-360-light.png",fullPage:true});
});
test("advanced tracker creation exposes duration frequency unit and target",async({page})=>{
  await page.goto("/trackers");
  await page.getByRole("button",{name:"New tracker",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"New tracker"});
  await dialog.getByLabel("Name").fill("Reading");
  await dialog.getByRole("button", { name: /^Type:/ }).click();
  await dialog.getByRole("button", { name: "Yes / No", exact: true }).click();
  await expect(dialog.getByLabel("Unit")).toHaveCount(0);
  await expect(dialog.getByLabel("Target")).toHaveCount(0);
  await dialog.getByRole("button", { name: /^Type:/ }).click();
  await dialog.getByRole("button", { name: "Duration", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Type: Duration" })).toBeFocused();
  await dialog.getByRole("button", { name: /^Frequency:/ }).click();
  await dialog.getByRole("button", { name: "Weekly", exact: true }).click();
  await dialog.getByLabel("Unit").fill("minutes");
  await dialog.getByLabel("Target").fill("90");
  await expect(dialog.getByLabel("Target")).toHaveValue("90");
});
test("legacy layout preference is ignored and habit history remains accessible",async({page})=>{
  await page.setViewportSize({width:412,height:800});
  await page.route("**/api/v1/habits",r=>r.fulfill({json:{items:[{id:"walk",name:"Walk",timezone:"UTC",measurement_type:"boolean",today_status:null,current_streak:0,consistency_30d:0,scheduled_days_30d:30}]}}));
  await page.addInitScript(()=>localStorage.setItem("dayloop:habit-view","list"));
  await page.goto("/habits");
  await expect(page.locator(".habit-feed")).toBeVisible();
  await page.reload();
  await expect(page.locator(".habit-feed")).toBeVisible();
  await page.getByRole("button",{name:"View progress"}).click();
  await expect(page.locator(".habit-history-panel")).toBeVisible();
  await page.screenshot({path:"docs/screenshots/corrective-habits-412.png",fullPage:true});
});
test("project note edit opens embedded shared editor",async({page})=>{
  const project={id:"p",name:"Alpha",status:"active",description:"",banner_key:"aurora",icon_key:"briefcase",created_at:"2026-11-30T12:00:00Z",updated_at:"2026-11-30T12:00:00Z"};
  const note={id:"n",project_id:"p",title:"Alpha notes",created_at:project.created_at,updated_at:project.updated_at};
  await page.route("**/api/v1/projects",r=>r.fulfill({json:{items:[project]}}));
  await page.route("**/api/v1/notes",r=>r.fulfill({json:{items:[note]}}));
  await page.route("**/api/v1/notes/n",r=>r.fulfill({json:{item:note,blocks:[]}}));
  await page.goto("/projects/p");
  await page.getByRole("button",{name:"Edit note Alpha notes"}).click();
  const dialog=page.getByRole("dialog",{name:"Project note"});
  await expect(dialog.getByLabel("Note title")).toHaveValue("Alpha notes");
  await expect(dialog.getByRole("button",{name:"Save notes"})).toBeVisible();
});
