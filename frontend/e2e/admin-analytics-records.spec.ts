import { expect, test } from "playwright/test";

test("Admin polls the visible overview, pages queues and archives a selected member record",async({page})=>{
  await page.setViewportSize({width:320,height:760});
  await page.clock.install();
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  const calls: string[]=[];
  let archived=false;
  let releaseRange!:()=>void;
  const rangeGate = new Promise<void>(resolve=>{releaseRange=resolve});
  let firstRange=true;
  await page.route("**/api/v1/**",async route=>{
    const request=route.request(),url=new URL(request.url());
    const path=url.pathname.split("/admin")[1];
    if(path)calls.push(path+url.search);
    if(path==="/access")return route.fulfill({json:{allowed:true}});
    if(path==="/overview"&&url.searchParams.get("days")==="30"&&firstRange){firstRange=false;await rangeGate;}
    if(path==="/overview")return route.fulfill({json:{counts:{users:2},user_creations:[],task_creations:[],activity:[],recent:[{entity:"tasks",count:4}]}});
    if(path==="/users")return route.fulfill({json:{items:[{
      id:"00000000-0000-0000-0000-000000000001",display_name:"Member One",email:"member@example.test",
      is_owner:false,created_at:"2026-12-01",
    }],total:1}});
    if(path==="/audit")return route.fulfill({json:{items:[{id:"audit-1",action:"archive",target_type:"tasks",reason_code:"member_request",created_at:"2026-12-15T09:00:00Z"}],total:1}});
    if(path==="/feedback")return route.fulfill({json:{items:[],total:25}});
    if(path?.includes("/records/tasks")){
      if(request.method()==="POST"){
        expect(request.postDataJSON()).toEqual({reason_code:"member_request"});
        archived=path.endsWith("/archive");
        return route.fulfill({json:{status:"ok"}});
      }
      const show=archived===(url.searchParams.get("archived")==="true");
      return route.fulfill({json:{items:show?[{id:"task-1",label:"Member task",status:"not_started",priority:"normal"}]:[],total:show?1:0}});
    }
    if(url.pathname.endsWith("/profile"))return route.fulfill({json:{item:{username:"owner",display_name:"Owner",age:30,role:"working",tour_completed:true}}});
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  });
  await page.goto("/admin");
  await expect(page.getByRole("heading",{name:"Users",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Open workspace for Member One"})).toBeVisible();
  expect(calls).toEqual(["/access","/users?limit=50&page=1&search="]);
  if(process.env.DAYLOOP_ADMIN_PREVIEW_DIR)await page.screenshot({path:process.env.DAYLOOP_ADMIN_PREVIEW_DIR+"/dayloop-admin-v2-320.png",fullPage:true});
  await expect(page.getByRole("button",{name:"Delete account"})).toHaveCount(0);
  await page.getByRole("button",{name:"Admin menu"}).click();
  await page.getByRole("button",{name:"Overview",exact:true}).click();
  await expect(page.getByText("Activity by module")).toBeVisible();
  await expect(page.getByText(/Auto-refreshes every 25 seconds/)).toBeVisible();
  expect(calls).toEqual(["/access","/users?limit=50&page=1&search=","/overview?days=14"]);
  await page.getByRole("button",{name:"30d"}).click();
  await expect.poll(()=>calls.filter(path=>path==="/overview?days=30").length).toBe(1);
  await page.clock.fastForward(26000);
  expect(calls.filter(path=>path==="/overview?days=30")).toHaveLength(1);
  releaseRange();
  await expect(page.getByRole("button",{name:"Refresh",exact:true})).toBeEnabled();
  await page.clock.fastForward(26000);
  await expect.poll(()=>calls.filter(path=>path==="/overview?days=30").length).toBe(2);
  await page.getByRole("button",{name:"Admin menu"}).click();
  await page.getByRole("button",{name:"Feedback",exact:true}).click();
  await page.getByRole("button",{name:"Next",exact:true}).click();
  await expect.poll(()=>calls.includes("/feedback?limit=20&page=2")).toBeTruthy();
  await page.getByLabel("Period").selectOption("7");
  await page.getByLabel("Feedback source").fill("/plans_100%");
  await page.getByRole("button",{name:"Search feedback"}).click();
  await expect.poll(()=>calls.includes("/feedback?limit=20&page=1&days=7&source=%2Fplans_100%25")).toBeTruthy();
  await page.getByRole("button",{name:"Clear filters"}).click();
  await expect(page.getByLabel("Feedback source")).toHaveValue("");
  await page.clock.fastForward(26000);
  expect(calls.filter(path=>path==="/overview?days=30")).toHaveLength(2);
  await page.getByRole("button",{name:"Admin menu"}).click();
  await page.getByRole("button",{name:"Users",exact:true}).click();
  await page.getByRole("button",{name:"Open workspace for Member One"}).click();
  await expect(page.getByRole("heading",{name:"Member One"})).toBeVisible();
  const activeTaskReads=()=>calls.filter(path=>path.includes("/records/tasks?") && path.endsWith("archived=false")).length;
  await expect.poll(activeTaskReads).toBeGreaterThan(0);
  const beforeRefresh=activeTaskReads();
  await page.getByRole("button",{name:"Refresh",exact:true}).click();
  await expect.poll(activeTaskReads).toBeGreaterThan(beforeRefresh);
  const moduleButton=page.getByRole("group",{name:"Record type"}).getByRole("button",{name:"Tasks"});
  await expect.poll(async()=>Math.round((await moduleButton.boundingBox())!.height)).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("region",{name:"Member directory"})).toBeHidden();
  await page.setViewportSize({width:1280,height:820});
  await expect(page.getByRole("region",{name:"Member directory"})).toBeVisible();
  if(process.env.DAYLOOP_ADMIN_PREVIEW_DIR)await page.screenshot({path:process.env.DAYLOOP_ADMIN_PREVIEW_DIR+"/dayloop-admin-v2-1280.png",fullPage:true});
  await page.setViewportSize({width:320,height:760});
  await page.getByRole("button",{name:"Archive",exact:true}).click();
  await expect(page.getByRole("button",{name:"Archive record"})).toBeDisabled();
  await page.getByLabel("Audit reason").selectOption("member_request");
  await page.getByRole("button",{name:"Archive record"}).click();
  await expect(page.getByText("Record archived.",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"Archived by admin"}).click();
  await page.getByRole("button",{name:"Restore",exact:true}).click();
  await page.getByLabel("Audit reason").selectOption("member_request");
  await page.getByRole("button",{name:"Restore record"}).click();
  await expect(page.getByText("Record restored.",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Back to members"}).click();
  await expect(page.getByRole("button",{name:"Open workspace for Member One"})).toBeFocused();
  await page.getByRole("button",{name:"Filters"}).click();
  await page.getByLabel("Account status").selectOption("disabled");
  await expect.poll(()=>calls.includes("/users?limit=50&page=1&search=&status=disabled")).toBeTruthy();
  await page.getByRole("button",{name:"Admin menu"}).click();
  await page.getByRole("button",{name:"Audit",exact:true}).click();
  await expect(page.getByText("member request",{exact:true})).toBeVisible();
  await page.getByLabel("Period").selectOption("7");
  await page.getByLabel("Action").selectOption("archive");
  await expect.poll(()=>calls.includes("/audit?limit=20&page=1&days=7&action=archive")).toBeTruthy();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
