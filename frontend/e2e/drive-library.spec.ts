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
