import { expect, test } from "playwright/test";

test("select a past date, edit its saved values, and confirm deletion only for saved entries", async ({page}) => {
  await page.setViewportSize({width:320,height:820});
  await page.clock.setFixedTime(new Date("2026-12-19T10:00:00Z"));
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  const old = "2026-12-12";
  const item = {entry_date:old, status:"completed", value:7, note:"Park circuit"};
  const writes: {method:string; date:string; payload:unknown}[] = [];
  await page.route("**/api/v1/**", async route=>{
    const request=route.request();
    const {pathname:path,searchParams}=new URL(request.url());
    if(path.endsWith("/profile")) return route.fulfill({json:{item:{username:"tester",age:25,role:"working",tour_completed:true}}});
    if(path.endsWith("/habits")) return route.fulfill({json:{items:[{id:"walk",name:"Walk",created_at:"2026-12-01T10:00:00Z",timezone:"Asia/Kolkata",today_status:"pending",current_streak:0,consistency_30d:20,scheduled_days_30d:30,measurement_type:"quantity",schedule_type:"daily"}]}});
    if(path.endsWith("/walk/entries")) return route.fulfill({json:{items:searchParams.get("entry_date")===old?[item]:[]}});
    if(path.includes("/walk/entries/")) {
      writes.push({method:request.method(),date:path.split("/").at(-1)!,payload:request.postDataJSON()});
      return route.fulfill(request.method()==="DELETE"?{status:204}:{json:{item}});
    }
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/habits");
  const card=page.locator(".habit-card");
  await card.getByRole("button",{name:"Check in",exact:true}).click();
  let dialog=page.getByRole("dialog",{name:"Log Walk"});
  await expect(dialog.getByRole("button",{name:"Save",exact:true})).toHaveCount(0);
  await expect(dialog.getByLabel("Amount")).toHaveCount(0);
  await dialog.getByRole("button",{name:/^Skip/}).click();
  await expect(dialog.getByLabel("Why are you skipping this day?")).toBeVisible();
  await expect(dialog.getByLabel("Amount")).toHaveCount(0);
  await dialog.getByRole("button",{name:/^Decline/}).click();
  await expect(dialog.getByLabel("Why are you skipping this day?")).toHaveCount(0);
  await dialog.getByRole("button",{name:/^Input/}).click();
  await expect(dialog.getByLabel("Amount")).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Delete entry"})).toHaveCount(0);
  await dialog.getByLabel("Entry date").fill("2026-12-11");
  await expect(dialog.getByText("Past date · Declined (no saved check-in)")).toBeVisible();
  await expect(dialog.getByRole("button",{name:"Save entry"})).toHaveCount(0);
  await expect(dialog.getByRole("button",{name:"Delete entry"})).toHaveCount(0);
  expect(writes).toHaveLength(0);
  await dialog.getByLabel("Entry date").fill(old);
  await expect(dialog.getByText("Past date · Editing a saved check-in")).toBeVisible();
  await expect(dialog.getByLabel("Amount")).toHaveValue("7");
  await expect(dialog.getByLabel("Note")).toHaveValue("Park circuit");
  await dialog.getByLabel("Amount").fill("8");
  await dialog.getByRole("button",{name:"Save changes"}).click();
  await expect(dialog).toHaveCount(0);
  expect(writes).toEqual([{method:"PUT",date:old,payload:{status:"completed",value:8,note:"Park circuit"}}]);
  await card.getByRole("button",{name:"Check in",exact:true}).click();
  await dialog.getByLabel("Entry date").fill(old);
  await dialog.getByRole("button",{name:"Delete entry"}).click();
  expect(writes).toHaveLength(1);
  await dialog.getByRole("button",{name:"Confirm delete"}).click();
  await expect(dialog).toHaveCount(0);
  expect(writes[1]).toMatchObject({method:"DELETE",date:old});
});

test("automatic decline excludes current, future, unscheduled, unknown and zero-target habit days", async ({page}) => {
  await page.goto("/");
  const states = await page.evaluate(async () => {
    const { habitDayStatus } = await import(/* @vite-ignore */ "/src/lib/habitStatus.ts");
    const today = "2026-12-14";
    const past = new Date(2026, 11, 11, 12);
    const base = {created_at:"2026-12-01T10:00:00Z", timezone:"Asia/Kolkata", schedule_type:"daily", target_value:4, measurement_type:"quantity"};
    return [
      habitDayStatus(base, past, today),
      habitDayStatus(base, new Date(2026, 11, 14, 12), today),
      habitDayStatus(base, new Date(2026, 11, 15, 12), today),
      habitDayStatus({...base, schedule_type:"weekly",schedule_config:{weekdays:[0]}}, past, today),
      habitDayStatus({...base,target_value:0}, past, today),
      habitDayStatus(base, past, today, undefined, false),
      habitDayStatus(base, past, today,"failed"),
      habitDayStatus(base, past, today,"skipped"),
    ];
  });
  expect(states).toEqual(["declined","progress","future","off","done","unknown","missed","skipped"]);
});

test("a dated check-in cannot change dates while save or delete is pending", async ({page}) => {
  await page.setViewportSize({width:320,height:820});
  await page.clock.setFixedTime(new Date("2026-12-19T10:00:00Z"));
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  const old = "2026-12-12";
  const item = {entry_date:old,status:"completed",value:7,note:"Park circuit"};
  let releaseSave!: () => void;
  const pendingSave = new Promise<void>(done => {releaseSave = done;});
  let releaseDelete!: () => void;
  const pendingDelete = new Promise<void>(done => {releaseDelete = done;});
  const attempts: string[] = [];
  await page.route("**/api/v1/**", async route => {
    const request = route.request();
    const {pathname:path,searchParams}=new URL(request.url());
    if(path.endsWith("/profile")) return route.fulfill({json:{item:{username:"tester",age:25,role:"working",tour_completed:true}}});
    if(path.endsWith("/habits")) return route.fulfill({json:{items:[{id:"walk",name:"Walk",created_at:"2026-12-01T10:00:00Z",timezone:"Asia/Kolkata",today_status:"pending",current_streak:0,consistency_30d:20,scheduled_days_30d:30,measurement_type:"quantity",schedule_type:"daily"}]}});
    if(path.endsWith("/walk/entries")) return route.fulfill({json:{items:searchParams.get("entry_date")===old?[item]:[]}});
    if(path.endsWith("/walk/entries/"+old) && request.method()==="PUT") {
      attempts.push("save");
      await pendingSave;
      return route.fulfill({status:409,json:{detail:"Try saving again."}});
    }
    if(path.endsWith("/walk/entries/"+old) && request.method()==="DELETE") {
      attempts.push("delete");
      await pendingDelete;
      return route.fulfill({status:204});
    }
    return route.fulfill({json:{items:[]}});
  });
  try {
    await page.goto("/habits");
    await page.locator(".habit-card").getByRole("button",{name:"Check in",exact:true}).click();
    const dialog = page.getByRole("dialog",{name:"Log Walk"});
    const date = dialog.getByLabel("Entry date");
    await date.fill(old);
    await dialog.getByLabel("Amount").fill("8");
    await dialog.getByRole("button",{name:"Save changes"}).click();
    await expect.poll(() => attempts).toEqual(["save"]);
    await expect(date).toBeDisabled();
    releaseSave();
    await expect(dialog.getByRole("alert")).toHaveText("Try saving again.");
    await expect(date).toBeEnabled();
    await expect(date).toHaveValue(old);
    await expect(dialog.getByLabel("Amount")).toHaveValue("8");
    await dialog.getByRole("button",{name:"Delete entry"}).click();
    await dialog.getByRole("button",{name:"Confirm delete"}).click();
    await expect.poll(() => attempts).toEqual(["save","delete"]);
    await expect(date).toBeDisabled();
    releaseDelete();
    await expect(dialog).toHaveCount(0);
  } finally {
    releaseSave();
    releaseDelete();
  }
});
