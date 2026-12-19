import { expect, test } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/notifications/center")) return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
    if (path.endsWith("/streaks/overview")) return route.fulfill({json:{combined:{current:0},longest:0,habits:[],events:[]}});
    if (path.endsWith("/finance/summary")) return route.fulfill({json:{month:"2026-12",income:0,expenses:0,net:0,spending_by_category:[]}});
    if (path.endsWith("/insights")) return route.fulfill({json:{series:[]}});
    return route.fulfill({json:{items:[]}});
  });
});
for (const width of [360,1280]) {
  test("workspace page layout at "+width+"px", async ({page}) => {
    await page.setViewportSize({width,height:800});
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(error.message));
    for(const route of ["/","/tasks","/projects","/habits","/calendar","/finance","/transactions","/budgets","/notes","/analytics","/profile","/settings","/trackers"]){
      await page.goto(route);
      const main=page.locator("main").first();
      await expect(main).toBeVisible();
      await expect(page.locator(".boot")).toHaveCount(0);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2),route).toBeTruthy();
    }
    expect(errors).toEqual([]);
  });
}
test("filter survives route navigation",async({page})=>{
  await page.goto("/tasks");
  await page.getByRole("textbox",{name:"Filter tasks"}).fill("Study");
  await page.locator("nav[aria-label=Primary]").getByRole("link",{name:"Habits",exact:true}).click();
  await page.locator("nav[aria-label=Primary]").getByRole("link",{name:"Tasks",exact:true}).click();
  await expect(page.getByRole("textbox",{name:"Filter tasks"})).toHaveValue("Study");
});
test("cyclic swipe wraps through tracker and dashboard in both areas",async({page})=>{
  await page.setViewportSize({width:390,height:800});
  await page.goto("/trackers");
  const swipe=async(selector:string,from:number,to:number)=>{
    await page.locator(selector).first().evaluate((element,coords)=>{
      const point=(x:number)=>new Touch({identifier:0,target:element,clientX:x,clientY:200});
      element.dispatchEvent(new TouchEvent("touchstart",{bubbles:true,touches:[point(coords.from)]}));
      element.dispatchEvent(new TouchEvent("touchend",{bubbles:true,changedTouches:[point(coords.to)]}));
    },{from,to});
  };
  await expect(page.locator("main")).toBeVisible();
  await swipe("main",280,100);
  await expect(page).toHaveURL(/\/$/);
  await swipe("nav[aria-label=Primary]",100,280);
  await expect(page).toHaveURL(/\/trackers$/);
});


test("duration trackers record manually without timer controls",async({page})=>{
  const tracker={id:"reading",name:"Reading",metric_type:"duration",frequency:"daily",unit:"minutes"};
  let entries:Record<string,unknown>[]=[];
  await page.route("**/api/v1/trackers",route=>route.fulfill({json:{items:[tracker]}}));
  await page.route("**/api/v1/trackers/reading/entries",route=>{
    if(route.request().method()==="POST"){
      const entry={id:"entry-1",recorded_at:new Date().toISOString(),...route.request().postDataJSON()};
      entries=[entry];return route.fulfill({json:{item:entry}});
    }
    return route.fulfill({json:{items:entries}});
  });
  await page.goto("/trackers");
  await page.getByRole("button",{name:"Record entry"}).click();
  const dialog=page.getByRole("dialog",{name:"Record · Reading"});
  await expect(dialog).toBeVisible({timeout:3000});
  await expect(dialog.getByRole("button",{name:/Stopwatch|Countdown|Timer/})).toHaveCount(0);
  await dialog.getByRole("spinbutton",{name:"Value (minutes) *",exact:true}).fill("12.5");
  await dialog.getByLabel("Note",{exact:true}).fill("Read a chapter");
  await dialog.getByRole("button",{name:"Record",exact:true}).click();
  await expect(dialog).toHaveCount(0);
  expect(entries[0]).toMatchObject({numeric_value:12.5,notes:"Read a chapter"});
  await page.getByRole("button",{name:"Record entry"}).click();
  await expect(dialog.getByRole("spinbutton",{name:"Value (minutes) *",exact:true})).toHaveValue("");
});


test("admin members expose names and guarded CRUD on a small screen",async({page})=>{
  await page.setViewportSize({width:360,height:800});
  let users=[
    {id:"owner",display_name:"Review Owner",email:"owner@example.test",username:"owner",role:"working",timezone:"UTC",is_owner:true,admin_disabled:false,created_at:"2026-12-01",tasks_created:2,tasks_deleted:0,habits_created:0,habits_archived:0,projects_created:0,projects_archived:0,notes_created:0,notes_deleted:0},
    {id:"member",display_name:"Review Member",email:"member@example.test",username:"member",role:"student",timezone:"UTC",is_owner:false,admin_disabled:false,created_at:"2026-12-01",tasks_created:1,tasks_deleted:0,habits_created:0,habits_archived:0,projects_created:0,projects_archived:0,notes_created:0,notes_deleted:0}
  ];
  await page.route("**/api/v1/admin/**",async route=>{
    const url=new URL(route.request().url()),method=route.request().method();
    expect(route.request().headers()["x-dayloop-admin-key"]).toBeUndefined();
    if(url.pathname.endsWith("/access"))return route.fulfill({json:{allowed:true}});
    if(url.pathname.endsWith("/overview"))return route.fulfill({json:{counts:{users:users.length,active_sessions:1},user_creations:[],task_creations:[]}});
    if(url.pathname.endsWith("/users")&&method==="POST"){users.push({...users[1],...route.request().postDataJSON(),id:"new-user"});return route.fulfill({json:{item:users[2]}});}
    if(url.pathname.endsWith("/users"))return route.fulfill({json:{items:users,total:users.length,page:1,limit:50}});
    if(url.pathname.includes("/users/")){
      const id=url.pathname.split("/").pop();
      if(method==="PATCH"){users=users.map(user=>user.id===id?{...user,...route.request().postDataJSON()}:user);return route.fulfill({json:{item:users.find(user=>user.id===id)}});}
      if(method==="DELETE"){expect(route.request().postDataJSON()).toMatchObject({confirmation:"DELETE",email:"member@example.test"});users=users.filter(user=>user.id!==id);return route.fulfill({json:{status:"pending"}});}
    }
    return route.fulfill({json:{items:[]}});
  });
  await page.goto("/settings");
  await page.getByRole("link",{name:/^Administration/}).click();
  await page.getByRole("link",{name:"Open admin workspace"}).click();
  await page.getByRole("button",{name:"Admin menu"}).click();
  await expect(page.getByRole("navigation",{name:"Admin navigation"})).toBeVisible();
  await expect(page.getByLabel("Admin key")).toHaveCount(0);
  await page.getByRole("button",{name:"Users",exact:true}).click();
  const workspace=(name:string)=>page.getByRole("button",{name:"Open workspace for "+name,exact:true});
  await workspace("Review Owner").click();
  const account=page.getByRole("region",{name:"Member account"});
  await expect(account).toBeVisible();
  await expect(account.getByText("Account actions")).toHaveCount(0);
  await page.getByRole("button",{name:"Back to members"}).click();
  await workspace("Review Member").click();
  await account.getByText("Account actions").click();
  await account.getByRole("button",{name:"Edit account"}).click();
  await page.getByLabel("Display name").fill("Updated Member");
  await page.getByRole("button",{name:"Save changes"}).click();
  await expect(page.getByRole("heading",{name:"Updated Member"})).toBeVisible();
  await account.getByRole("button",{name:"Disable",exact:true}).click();
  await expect(account.getByRole("button",{name:"Enable",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Back to members"}).click();
  await page.getByRole("button",{name:"Create user"}).click();
  await page.getByLabel("Display name").fill("New Member");
  await page.getByLabel("Email",{exact:true}).fill("new@example.test");
  await page.getByRole("button",{name:"Create account",exact:true}).click();
  await expect(workspace("New Member")).toBeVisible();
  await workspace("Updated Member").click();
  await account.getByText("Account actions").click();
  await account.getByRole("button",{name:"Delete account",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Permanently delete account"});
  await expect(dialog.getByRole("button",{name:"Permanently delete",exact:true})).toBeDisabled();
  await dialog.getByLabel("Type DELETE").fill("DELETE");
  await dialog.getByRole("button",{name:"Permanently delete",exact:true}).click();
  await expect(workspace("Updated Member")).toHaveCount(0);
  await expect(workspace("New Member")).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBeTruthy();
});
