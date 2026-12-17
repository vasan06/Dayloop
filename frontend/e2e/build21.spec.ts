import { expect, test } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", display_name: "Reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { combined: {current: 0}, habits: [], events: [] } });
    if (path.endsWith("/notifications/center")) return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
    return route.fulfill({json: {items: []}});
  });
});

for (const entity of ["task","habit"] as const) test(entity + " creation retains errors, saves once and closes", async ({page}) => {
  const path = "/" + entity + "s";
  const records: Record<string, unknown>[] = [];
  let attempts = 0;
  await page.route("**/api/v1" + path, async route => {
    if (route.request().method() === "GET") return route.fulfill({json: {items: records}});
    attempts++;
    if (attempts === 1) return route.fulfill({status:409,json:{detail:"Choose another title"}});
    const item = {id:"sample", timezone:"UTC", today_status:null, ...route.request().postDataJSON()};
    records.push(item);
    return route.fulfill({status:201,json:{item}});
  });
  await page.goto(path + "?new=1");
  const dialog = page.getByRole("dialog",{name:"New "+entity});
  const save = dialog.getByRole("button",{name:"Save",exact:true});
  await save.click();
  expect(attempts).toBe(0);
  await dialog.getByLabel("Title").fill("Reading");
  if (entity === "habit") {
    await dialog.getByLabel("Question").fill("Read today?");
    await dialog.getByLabel("Habit icon").selectOption("book");
  }
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Choose another title");
  await expect(dialog.getByLabel("Title")).toHaveValue("Reading");
  await dialog.locator("form").evaluate(form => {form.requestSubmit(); form.requestSubmit();});
  await expect(dialog).toHaveCount(0);
  expect(attempts).toBe(2);
  expect(records).toHaveLength(1);
  await page.reload();
  await expect(dialog).toHaveCount(0);
  if (entity === "habit") {
    await expect(page.locator('[data-icon="book"]')).toBeVisible();
    await page.getByRole("button",{name:"Edit Reading"}).click();
    await expect(page.getByLabel("Habit icon")).toHaveValue("book");
  }
});

test("task completion and undo in the fixed feed", async ({page}) => {
  const records = ["high","low"].map((priority,i)=>({id:String(i),title:"Task "+i,priority,status:"not_started"}));
  await page.route("**/api/v1/tasks",route=>route.fulfill({json:{items:records}}));
  await page.route("**/api/v1/tasks/0",route=>{
    Object.assign(records[0],route.request().postDataJSON());
    return route.fulfill({json:{item:records[0]}});
  });
  await page.goto("/tasks");
  await page.getByRole("button",{name:"Filters: Open"}).click();
  await page.getByRole("dialog",{name:"Filter tasks"}).getByRole("button",{name:/^All 2/}).click();
  const first = page.locator("[data-task-id]").first();
  await expect(first).toHaveAttribute("data-task-id","0");
  const toggle = page.getByRole("button",{name:"Toggle Task 0"});
  await toggle.click();
  await expect(first).toHaveAttribute("data-task-id","1");
  await toggle.click();
  await expect(first).toHaveAttribute("data-task-id","0");
});

test("mobile Browse, Finance and account header", async ({page}) => {
  await page.setViewportSize({width:360,height:800});
  await page.goto("/finance");
  await expect(page.getByRole("region",{name:"Transactions"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Spending"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Open calendar"})).toBeVisible();
  await page.getByRole("button",{name:"Browse",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Browse workspace"});
  await expect(dialog).toBeVisible();
  for (const name of ["Calendar","Transactions","Budgets"]) await expect(dialog.getByRole("link",{name,exact:true})).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Open profile menu"}).click();
  const menu = page.getByRole("group",{name:"Account menu"});
  await expect(menu.locator(".identity-avatar")).toBeVisible();
  await expect(menu.locator(".profile-menu-name-line b")).toHaveText("Reviewer");
  await expect(menu.locator(".profile-menu-heading > button:last-child")).toBeVisible();
});

test("dark mode uses near-black surfaces and legible text in every preset",async ({page})=>{
  await page.goto("/settings#appearance");
  const presets=page.getByRole("group",{name:"Theme presets"}).getByRole("button");
  const light=await page.locator("html").evaluate(el=>getComputedStyle(el).getPropertyValue("--card"));
  await page.getByRole("button",{name:"Dark",exact:true}).click();
  for(let i=0;i<await presets.count();i++){
    await presets.nth(i).click();
    const colors=await page.locator("html").evaluate(el=>{
      const css=getComputedStyle(el);
      return ["--bg","--card","--ink","--mute"].map(key=>css.getPropertyValue(key).trim());
    });
    expect(colors).toEqual(["#07080a","#121418","#f4f5f8","#b6bcc8"]);
  }
  await presets.first().click();
  await page.getByRole("button",{name:"Light",exact:true}).click();
  expect(await page.locator("html").evaluate(el=>getComputedStyle(el).getPropertyValue("--card"))).toBe(light);
});

test("today's habits sort pending, unsuccessful, then completed; undo brings it back", async ({page}) => {
  const live = [
    {id:"a",name:"Morning walk",today_status:null,completed_today:false},
    {id:"b",name:"Read",today_status:null,completed_today:false},
    {id:"c",name:"Run",today_status:"failed",completed_today:true},
    {id:"d",name:"Plan",today_status:"skipped",completed_today:false},
    {id:"e",name:"Stretch",today_status:"completed",completed_today:true},
  ].map(row=>({timezone:"UTC",current_streak:0,consistency_30d:0,scheduled_days_30d:30,measurement_type:"boolean",...row}));
  await page.route("**/api/v1/habits", route=>route.fulfill({json:{items:live}}));
  await page.route("**/api/v1/habits/a/entries/**", route=>{
    const row=live[0];
    if (route.request().method()==="DELETE"){
      row.today_status=null;row.completed_today=false;
      return route.fulfill({status:204});
    }
    row.today_status="completed";row.completed_today=true;
    return route.fulfill({json:{item:{status:row.today_status,entry_date:route.request().url().split("/").at(-1)}}});
  });
  await page.goto("/habits");
  const cards=page.locator("[data-habit-id]");
  const order=()=>cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute("data-habit-id")));
  await expect.poll(order).toEqual(["a","b","c","d","e"]);
  const card=page.locator('[data-habit-id="a"]');
  await card.getByRole("button",{name:"Input",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Log Morning walk"});
  await dialog.getByRole("button",{name:"Save",exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(order).toEqual(["b","c","d","a","e"]);
  await card.getByRole("button",{name:"Undo completion"}).click();
  await expect.poll(order).toEqual(["a","b","c","d","e"]);
});

test("illustrations and local photo uploads preserve the profile name", async ({ page }) => {
  await page.setViewportSize({width:320,height:720});
  // Delay only the profile database after an explicit reload, even on a fast runner.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("hold-profile-appearance") !== "yes") return;
    const original = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) {
      const request = version === undefined ? original.call(this, name) : original.call(this, name, version);
      if (name === "dayloop-profile-art") {
        Object.defineProperty(request, "onsuccess", {
          set(callback: (event: Event) => void) {
            request.addEventListener("success", (event) => {
              if (sessionStorage.getItem("hold-profile-appearance") !== "yes") callback.call(request, event);
              else addEventListener("release-profile-appearance", () => callback.call(request, event), { once: true });
            }, { once: true });
          }
        });
      }
      return request;
    };
  });
  await page.route("**/api/v1/profile", route=>route.fulfill({json:{item:{
    display_name:"Alex Morgan", username:"alexm", age:30, role:"working", tour_completed:true,
  }}}));
  await page.goto("/finance");
  const trigger=page.getByRole("button",{name:"Open profile menu"});
  const avatar=trigger.locator(".identity-avatar");
  await expect(avatar).toBeVisible();
  await expect(avatar.locator("text")).toHaveCount(0);
  await expect(avatar.locator("img")).toHaveAttribute("src",/^data:image\/svg\+xml,/);
  await expect(avatar).toHaveAttribute("aria-hidden", "true");
  const box=(await trigger.boundingBox())!;
  expect(box.x+box.width).toBeLessThanOrEqual(320);
  await trigger.click();
  const menu = page.getByRole("group",{name:"Account menu"});
  await expect(menu.locator(".identity-avatar")).toBeVisible();
  await expect(menu.locator(".profile-menu-name-line b")).toHaveText("Alex Morgan");
  await page.goto("/profile#details");
  await expect(page.locator(".profile-summary .identity-avatar")).toBeVisible();
  await expect(page.locator(".profile-summary b")).toHaveText("Alex Morgan");
  const edit=page.getByRole("button",{name:"Change profile image"});
  const open=()=>edit.click();
  const dlg=page.getByRole("dialog",{name:"Profile image"});
  const save=async()=>{
    await dlg.getByRole("button",{name:"Save profile image"}).click();
    await expect(page.getByText("Profile image saved on this device.",{exact:true})).toBeVisible();
    await expect(dlg).toBeHidden();
  };
  await open();
  await expect(dlg.getByRole("button",{name:"Amber fox"})).toBeVisible();
  await dlg.getByRole("button",{name:"Moonlit owl"}).click();
  await expect(dlg.getByRole("group",{name:"Avatar shape"})).toHaveCount(0);
  await expect(dlg.locator(".profile-art-options button")).toHaveCount(20);
  await dlg.getByRole("button",{name:"Cool",exact:true}).click();
  await save();
  await page.reload();
  const applied=page.locator(".profile-summary .identity-avatar");
  await expect(applied).toHaveCSS("border-radius","50%");
  await expect(applied).toHaveAttribute("data-tone","cool");
  await open();
  await expect(dlg.getByRole("button",{name:"Moonlit owl"})).toHaveAttribute("aria-pressed","true");
  await dlg.getByRole("button",{name:"Nature",exact:true}).click();
  await dlg.getByRole("button",{name:"Blue tide"}).click();
  await expect(dlg.getByRole("button",{name:"Blue tide"})).toHaveAttribute("aria-pressed","true");
  await save();
  await page.evaluate(() => sessionStorage.setItem("hold-profile-appearance", "yes"));
  await page.reload();
  await expect(edit).toBeDisabled();
  await expect(dlg).toBeHidden();
  await page.evaluate(() => {
    sessionStorage.removeItem("hold-profile-appearance");
    dispatchEvent(new Event("release-profile-appearance"));
  });
  await open();
  await expect(dlg.getByRole("button",{name:"Blue tide"})).toHaveAttribute("aria-pressed","true");
  await dlg.getByRole("button",{name:"Abstract",exact:true}).click();
  await expect(dlg.getByRole("button",{name:"Glass singularity"})).toBeVisible({timeout:2000});
  await dlg.getByRole("button",{name:"Gadgets",exact:true}).click();
  await expect(dlg.getByRole("button",{name:"Orbital receiver"})).toBeVisible();
  await dlg.getByRole("searchbox",{name:"Find an illustration"}).fill("Prism camera");
  await expect(dlg.locator(".profile-art-options button")).toHaveCount(1);
  const gadget=dlg.getByRole("button",{name:"Prism camera"});
  await gadget.click();
  const art=await gadget.locator("img").getAttribute("src");
  await save();
  await page.reload();
  await expect(applied.locator("img")).toHaveAttribute("src",art!);
  await open();
  await expect(gadget).toHaveAttribute("aria-pressed","true");
  await dlg.getByLabel("Choose a profile photo").setInputFiles({name:"fake.png",mimeType:"image/png",buffer:Buffer.from("<svg/>")});
  await expect(dlg.getByRole("alert")).toHaveText("This file is not a supported photo.");
  await dlg.getByLabel("Choose a profile photo").evaluate(async (input:HTMLInputElement)=>{
    const canvas=document.createElement("canvas");
    canvas.width=16;canvas.height=24;
    const ctx=canvas.getContext("2d")!;ctx.fillStyle="#568";ctx.fillRect(0,0,16,24);
    const blob=await new Promise<Blob>(resolve=>canvas.toBlob(data=>resolve(data!),"image/png"));
    const files=new DataTransfer();files.items.add(new File([blob],"photo.png",{type:"image/png"}));
    input.files=files.files;input.dispatchEvent(new Event("change",{bubbles:true}));
  });
  await expect(dlg.getByText("Your photo",{exact:true})).toBeVisible();
  await save();
  await page.reload();
  await expect(page.locator(".profile-summary .identity-avatar img")).toHaveAttribute("src",/^blob:/);
  await open();
  await dlg.getByRole("button",{name:"Remove photo"}).click();
  await save();
  await expect(page.locator(".profile-summary .identity-avatar img")).toHaveAttribute("src",/^data:image\//);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});
