import { expect, test } from "playwright/test";

test("profile and settings lead to focused panels with navigable URLs", async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    return route.fulfill({json:path.endsWith("/profile")?{item:{display_name:"Asha Dev",username:"asha",email:"asha@example.test",age:26,role:"working",tour_completed:true}}:{items:[]}});
  });
  await page.goto("/profile");
  await expect(page.getByRole("navigation",{name:"Profile menu"})).toBeVisible();
  await expect(page.getByLabel("Display name",{exact:true})).toHaveCount(0);
  await page.getByRole("link",{name:/Personal information/}).click();
  await expect(page.getByLabel("Display name",{exact:true})).toHaveValue("Asha Dev");
  await expect(page.getByRole("heading",{name:"Personal information",exact:true,level:1})).toBeFocused();
  await page.getByRole("link",{name:"Back to Profile"}).click();
  await expect(page.getByRole("navigation",{name:"Profile menu"})).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("navigation",{name:"Settings menu"})).toBeVisible();
  await expect(page.getByRole("group",{name:"Theme presets"})).toHaveCount(0);
  await page.getByRole("link",{name:/Appearance/}).click();
  await expect(page.getByRole("group",{name:"Theme presets"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Appearance",exact:true})).toBeFocused();
  await page.goBack();
  await expect(page.getByRole("navigation",{name:"Settings menu"})).toBeVisible();
  await page.goto("/settings#upi-accounts");
  await expect(page.getByRole("region",{name:"UPI accounts"})).toBeVisible();
  await expect(page.getByRole("group",{name:"Theme presets"})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
