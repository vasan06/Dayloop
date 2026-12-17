import { expect, test } from "playwright/test";

test.beforeEach(async ({page})=>{
  await page.setViewportSize({width:390,height:740});
  await page.addInitScript(()=>localStorage.setItem("dayloop:local-access","true"));
  await page.route("**/api/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    return route.fulfill({json:path.endsWith("/profile")?{item:{display_name:"Asha Dev",username:"asha",email:"asha@example.test",age:26,role:"working",tour_completed:true}}:{items:[]}});
  });
});

test("density and motion explain themselves using the same live card",async ({page})=>{
  await page.goto("/settings#interface");
  const sample=page.getByRole("region",{name:"Live layout preview"});
  const first=sample.getByText("Plan tomorrow").locator("..");
  await page.getByRole("button",{name:"Compact",exact:false}).click();
  await expect(sample).toHaveAttribute("data-sample-density","compact");
  const compact=(await first.boundingBox())!.height;
  await page.getByRole("button",{name:"Spacious",exact:false}).click();
  await expect(sample).toHaveAttribute("data-sample-density","spacious");
  expect((await first.boundingBox())!.height).toBeGreaterThan(compact);
  await page.getByRole("button",{name:"Reduced",exact:false}).click();
  await expect(sample).toHaveAttribute("data-sample-motion","reduce");
  await expect(page.locator("html")).toHaveAttribute("data-motion","reduce");
});

test("top controls leave on downward scroll and stick when scrolling back up",async ({page})=>{
  await page.goto("/settings#interface");
  const header=page.locator(".scroll-reactive-header");
  await expect(header.getByRole("button",{name:"Open command palette"})).toBeInViewport();
  await page.evaluate(()=>{
    const main=document.querySelector("main")!;
    const spacer=document.createElement("div");
    spacer.style.height="140vh";
    main.append(spacer);
    document.activeElement instanceof HTMLElement && document.activeElement.blur();
    window.scrollTo({top:650,behavior:"instant"});
  });
  await expect(header).toHaveAttribute("data-hidden","true");
  await expect(header).not.toBeInViewport();
  await page.evaluate(()=>window.scrollTo({top:500,behavior:"instant"}));
  await expect(header).toHaveAttribute("data-hidden","false");
  await expect(header.getByRole("button",{name:"Open command palette"})).toBeInViewport();
});
