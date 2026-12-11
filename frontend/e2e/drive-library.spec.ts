import { expect, test } from "playwright/test";

test("attach a library document to a note and open its original", async ({page}) => {
  const note = {id:"sample", title:"Meeting", created_at:"2026-12-01", updated_at:"2026-12-01"};
  let attached = false;
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/notes")) return route.fulfill({json:{items:[note]}});
    if (path.endsWith("/notes/sample")) return route.fulfill({json:{item:note,blocks:[]}});
    if (path.endsWith("/drive/library")) return route.fulfill({json:{connected:true,items:[{id:"doc",file_id:"original",name:"Agenda.pdf",attached}]}});
    if (path.endsWith("/drive/links/note/sample/doc")) {
      attached = new URL(route.request().url()).searchParams.get("attached")==="true";
      return route.fulfill({json:{attached}});
    }
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  });
  await page.goto("/notes?open=sample");
  await page.getByText("Drive attachments",{exact:true}).click();
  await page.getByRole("button",{name:"Attach Agenda.pdf"}).click();
  await expect(page.getByRole("link",{name:"Open original in Drive"})).toHaveAttribute("href","https://drive.google.com/open?id=original");
  await page.getByRole("button",{name:"Detach Agenda.pdf"}).click();
  await expect(page.getByRole("button",{name:"Attach Agenda.pdf"})).toBeVisible();
});

test("Drive reports a missing deployment setup without exposing other server errors", async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/drive/library")) return route.fulfill({json:{connected:false,items:[]}});
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  });
  let tries = 0;
  await page.route("**/api/v1/drive/consent",route=>route.fulfill({status:503,json:{detail:++tries===1
    ? "Google Drive connection is not configured on this deployment." : "Internal database error"}}));
  await page.goto("/notes");
  await page.getByText("Media library",{exact:true}).click();
  await page.getByRole("button",{name:"Connect Google Drive"}).click();
  await expect(page.getByRole("alert").filter({hasText:"Google Drive hasn’t been set up on this DayLoop server."})).toBeVisible();
  await page.getByRole("button",{name:"Connect Google Drive"}).click();
  await expect(page.getByRole("alert").filter({hasText:"DayLoop is temporarily unavailable."})).toBeVisible();
  await expect(page.getByText("Internal database error")).toHaveCount(0);
});

test("filter a Drive library and preview and download the original file", async ({ page }) => {
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/drive/library")) return route.fulfill({json:{connected:true,items:[
      {id:"doc",file_id:"file-doc",name:"Agenda.pdf",attached:false},
      {id:"image",file_id:"file-image",name:"Sketch.png",image_type:"image/png",preview:"cHJldmlldw==",attached:false},
      {id:"video",file_id:"file-video",name:"Field clip.mp4",attached:false}
    ]}});
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  });
  await page.goto("/notes");
  await page.getByText("Media library",{exact:true}).click();
  await page.getByLabel("File type").selectOption("Documents");
  await expect(page.getByText("1 of 3 files")).toBeVisible();
  await page.getByRole("button",{name:"Preview Agenda.pdf"}).click();
  const preview = page.getByRole("dialog",{name:"Preview: Agenda.pdf"});
  await expect(preview.getByRole("link",{name:"Preview in Drive"})).toHaveAttribute("href","https://drive.google.com/file/d/file-doc/view");
  await expect(preview.getByRole("link",{name:"Download original"})).toHaveAttribute("href","https://drive.google.com/uc?export=download&id=file-doc");
  await preview.getByRole("button",{name:"Close",exact:true}).click();
  await page.getByLabel("File type").selectOption("All file types");
  await page.getByLabel("Search files").fill("sketch");
  await page.getByRole("button",{name:"Preview Sketch.png"}).click();
  await expect(page.getByRole("dialog",{name:"Preview: Sketch.png"}).getByRole("img",{name:"Sketch.png"})).toBeVisible();
});

test("Drive preflight blocks setup before opening Google and can be rechecked", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  let configured = false;
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/drive/library")) return route.fulfill({json:{configured,connected:false,items:[]}});
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  });
  await page.goto("/notes");
  await page.getByText("Media library",{exact:true}).click();
  await expect(page.getByRole("alert")).toContainText("Google Drive hasn’t been set up");
  await expect(page.getByRole("button",{name:"Connect Google Drive"})).toHaveCount(0);
  configured = true;
  await page.getByRole("button",{name:"Check Drive availability"}).click();
  await expect(page.getByRole("button",{name:"Connect Google Drive"})).toBeVisible();
});
