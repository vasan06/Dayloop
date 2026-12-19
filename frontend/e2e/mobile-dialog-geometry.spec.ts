import { expect, test } from "playwright/test";

const forms=[
  ["/tasks?new=1","New task"], ["/habits?new=1","New habit"], ["/finance?new=1","Add transaction"],
  ["/calendar?new=1","New event"], ["/projects?new=1","New project"], ["/notes?new=1","New note"],
  ["/trackers?new=1","New tracker"],
] as const;

for(const width of [320,390]){
  for(const colorScheme of ["light","dark"] as const){
    test(`creation dialogs stay reachable at ${width}px in ${colorScheme} mode`,async ({page})=>{
      test.setTimeout(85_000);
      await page.setViewportSize({width,height:620});
      await page.emulateMedia({colorScheme,reducedMotion:"reduce"});
      await page.addInitScript(()=> localStorage.setItem("dayloop:local-access","true"));
      await page.route("**/api/v1/**",route=>{
        const path=new URL(route.request().url()).pathname;
        if(path.endsWith("/profile"))return route.fulfill({json:{item:{username:"audit",age:30,role:"working",tour_completed:true}}});
        if(path.endsWith("/streaks/overview"))return route.fulfill({json:{habits:[],events:[],combined:{current:0}}});
        if(path.endsWith("/notifications/center"))return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
        return route.fulfill({json:{items:[]}});
      });
      for(const [path,name] of forms){
        await test.step(name,async()=>{
          await page.goto(path);
          const dialog=page.getByRole("dialog",{name,exact:true});
          await expect(dialog).toBeVisible({timeout:15000});
          await expect(dialog.getByRole("button",{name:"Close",exact:true})).toBeInViewport();
          if (name === "New project") {
            // Lazy picker contents can expand the form after its shell first renders.
            await expect(dialog.getByText(/Loading (covers|icons)/)).toHaveCount(0);
            await expect(dialog.getByRole("group",{name:"Cover categories"})).toBeVisible();
            await expect(dialog.getByRole("group",{name:"Icon categories"})).toBeVisible();
          }
          expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
          const submit=dialog.locator('button[type="submit"],form button:not([type])').last();
          await submit.scrollIntoViewIfNeeded();
          await expect(submit).toBeInViewport();
          const math=await dialog.evaluate(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:innerWidth-r.right}});
          expect(math.left).toBeGreaterThanOrEqual(0);
          expect(math.right).toBeGreaterThanOrEqual(0);
          await page.keyboard.press("Escape");
          await expect(dialog).toHaveCount(0);
        });
      }
    });
  }
}
