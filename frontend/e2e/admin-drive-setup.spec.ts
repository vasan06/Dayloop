import { expect, test } from "playwright/test";

test("owner can check Drive settings and use the themed Admin workspace at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 670 });
  await page.addInitScript(() => {
    localStorage.setItem("dayloop:local-access", "true");
    document.documentElement.dataset.theme = "dark";
    document.documentElement.dataset.preset = "forest";
  });
  let ready = false;
  let checks = 0;
  const longName = "Extraordinarily".repeat(8);
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"owner",display_name:"Owner",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/admin/access")) return route.fulfill({json:{allowed:true}});
    if (path.endsWith("/admin/overview")) return route.fulfill({json:{counts:{users:1,tasks:3},user_creations:[],task_creations:[]}});
    if (path.endsWith("/admin/users")) return route.fulfill({json:{items:[{
      id:"member",display_name:longName,username:"member",email:`${"long".repeat(35)}@example.test`,role:"working",timezone:"UTC",is_owner:false,
      created_at:"2026-12-01",last_seen_at:null,admin_disabled:false,
    }],total:1,page:1,limit:50}});
    if (path.endsWith("/admin/integrations/drive")) {
      checks += 1;
      return route.fulfill({json:{
        status: ready ? "ready_for_consent" : "setup_required",
        checks: ["CLIENT_ID","CLIENT_SECRET","REDIRECT_URI","ENCRYPTION_KEY"].map((key, index) => ({
          name: "DAYLOOP_DRIVE_"+key, status: ready ? "configured" : index === 2 ? "invalid" : "missing",
        })),
      }});
    }
    return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
  });
  const expectNoOverflow = () => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto("/admin");
  await expect(page.getByRole("heading",{name:"Users"})).toBeVisible();
  await page.getByRole("button",{name:"Overview",exact:true}).click();
  await expectNoOverflow();
  expect(checks).toBe(0);
  await page.getByRole("button",{name:"Google Drive setup"}).click();
  const drive = page.getByRole("region",{name:"Google Drive"});
  await expect(drive.getByRole("status")).toHaveText("Server setup required");
  await expect(drive.getByText("DAYLOOP_DRIVE_CLIENT_SECRET",{exact:true})).toBeVisible();
  await expect(drive.getByText("Invalid",{exact:true})).toHaveCount(1);
  await expect(drive.getByRole("link",{name:"Open Notes → Media Library"})).toHaveCount(0);
  await drive.getByRole("button",{name:"Show setup steps"}).click();
  await expect(drive.getByText("/api/v1/drive/callback",{exact:true})).toBeVisible();
  await expectNoOverflow();
  ready = true;
  await drive.getByRole("button",{name:"Check setup again"}).click();
  await expect(drive.getByRole("status")).toHaveText("Ready for Google consent");
  await expect(drive.getByRole("link",{name:"Open Notes → Media Library"})).toHaveAttribute("href","/notes");
  expect(checks).toBe(2);
  await page.getByRole("button",{name:"Users",exact:true}).click();
  await expect(page.getByText(longName,{exact:true})).toBeVisible();
  await expectNoOverflow();
  await page.setViewportSize({width:1280,height:800});
  await page.getByRole("button",{name:"Overview",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Overview"})).toBeVisible();
  await expectNoOverflow();
});
