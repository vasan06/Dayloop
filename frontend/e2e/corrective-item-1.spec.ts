import { expect, test, type Locator } from "playwright/test";

const release = {
  version_code: 31, version_name: "1.2.0", product_build: 16,
  apk_url: "https://github.com/vasan06/Dayloop/releases/download/v1.2.0/DayLoop.apk",
  sha256: "4e522d72e1810bf348fe2a22cb3db90faf1e9807bdc2728f9123e0c0931f60a2",
  notes: "Tasks: Unified task and project note editing with project-linked pages.\n- Navigation: Improved mobile navigation.",
  force_update: false, min_supported_code: 1,
};

async function expectNotesLayout(dialog: Locator, notes: Locator) {
  // The entrance animation scales the dialog. Measure the settled layout,
  // with both rectangles read in the same frame.
  await dialog.evaluate(async el => {
    const entrance = el.getAnimations().filter(animation =>
      animation.effect && Number.isFinite(animation.effect.getComputedTiming().endTime)
    );
    await Promise.allSettled(entrance.map(animation => animation.finished));
  });
  const { inset, overflows } = await notes.evaluate(list => {
    const outline = list.closest(".pending-update")!.getBoundingClientRect();
    const row = list.querySelector("li")!.getBoundingClientRect();
    return { inset: row.left - outline.left, overflows: list.scrollWidth > list.clientWidth + 1 };
  });
  expect(inset).toBeGreaterThanOrEqual(16);
  expect(overflows).toBe(false);
}

for (const width of [320, 360, 412, 1280]) for (const theme of ["light", "dark"]) {
  test(`logo update UI at ${width}px ${theme}`, async ({ page }) => {
    if (theme === "dark") await page.emulateMedia({reducedMotion:"reduce"});
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript(({ theme }) => {
      localStorage.setItem("dayloop:local-access", "true");
      localStorage.setItem("dl-theme", theme);
      let attempts = 0;
      const advance = () => new Promise<void>(resolve => window.addEventListener("dayloop:test-transfer-step",()=>resolve(),{once:true}));
      const callbacks = new Map<string, (payload: unknown) => void>();
      const methods = (names: string[]) => names.map(name => ({name, rtype: name === "addListener" ? "callback" : "promise"}));
      Object.assign(window, {
        androidBridge: {},
        Capacitor: {
          PluginHeaders: [
            { name: "App", methods: methods(["getInfo","addListener","removeListener"]) },
            { name: "LocalNotifications", methods: methods(["checkPermissions","addListener","removeListener","registerActionTypes","getPending"]) },
            { name: "DayLoopUpdater", methods: methods(["canInstall","downloadAndVerify","installApk","addListener","removeListener"]) },
          ],
          nativeCallback(name: string, method: string, options: {eventName: string}, cb: (payload: unknown) => void) {
            if (method === "addListener") callbacks.set(name + ":" + options.eventName, cb);
            return name + ":" + options.eventName;
          },
          async nativePromise(name: string, method: string) {
            if(name === "App" && method === "getInfo") { const installed = localStorage.getItem("test-installed") === "31"; return {build:installed?"31":"28", version:installed?"1.2.0":"1.1.3", name:"DayLoop", id:"com.dayloop.app"}; }
            if(name === "LocalNotifications" && method === "checkPermissions") return {display:"denied"};
            if(name === "LocalNotifications" && method === "getPending") return {notifications:[]};
            if(name === "DayLoopUpdater" && method === "downloadAndVerify") {
              if(++attempts === 1){
                callbacks.get("DayLoopUpdater:progress")?.({received:10,total:0});
                await advance();
                callbacks.get("DayLoopUpdater:progress")?.({received:7*1024**2,total:14*1024**2});
                await advance();
                throw new Error("Synthetic network interruption");
              }
              callbacks.get("DayLoopUpdater:progress")?.({phase:"verifying",received:100,total:100});
              await advance();
            }
            if(name === "DayLoopUpdater" && method === "canInstall") return {allowed:true};
            return {};
          }
        }
      });
    }, {theme});
    let forced = false;
    await page.route("https://api.github.com/repos/**/releases/latest", route => route.fulfill({json:{draft:false,prerelease:false,body:"<!-- dayloop-update: "+JSON.stringify({...release,force_update:forced})+" -->",assets:[{name:"DayLoop.apk",browser_download_url:release.apk_url}]}, headers:{"access-control-allow-origin":"*"}}));
    await page.route("**/api/v1/**", route => {
      const path = new URL(route.request().url()).pathname;
      if(path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
      if(path.endsWith("/notifications/center")) return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
      return route.fulfill({json:{items:[]}});
    });
    await page.goto("/settings");
    const logo = width >= 900
      ? page.locator(".desktop-release").getByRole("button", {name:/release history, update available/})
      : page.getByRole("button",{name:"DayLoop logo, update available"});
    await expect(logo).toBeVisible();
    if (width < 900) await expect(logo.locator(".release-update-dot")).toBeVisible();
    const bar = page.locator(".main > .bar");
    const controls = bar.locator("button:visible");
    if (width < 900) expect(await controls.count()).toBe(6);
    await expect(bar.getByRole("button",{name:"Open calendar"})).toBeVisible();
    for(const control of await controls.all()) {
      const box = await control.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x+box!.width).toBeLessThanOrEqual(width);
      await control.click({trial:true});
    }
    await page.screenshot({path:`docs/screenshots/item-1-${width}-${theme}-dot.png`});
    await logo.click();
    const panel = page.getByRole("dialog",{name:"What's new in DayLoop"});
    await expect(panel).toBeVisible();
    await expect(panel).toContainText("v1.1.3");
    await expect(panel).toContainText("v1.2.0");
    const pending = panel.getByRole("region",{name:"DayLoop update"});
    const notes = pending.getByRole("list",{name:"New features"});
    await expect(notes.getByRole("listitem")).toHaveCount(2);
    await expect(notes.getByRole("listitem").first().locator("strong")).toHaveText("Tasks");
    await expectNotesLayout(panel, notes);
    await expect(panel.locator(".release-timeline .pending-update-notes")).toHaveCount(0);
    await page.screenshot({path:`docs/screenshots/item-1-${width}-${theme}-popover.png`});
    await panel.getByRole("button",{name:"Close"}).click();
    await expect(panel).toHaveCount(0);
    if (width < 900) await expect(logo.locator(".release-update-dot")).toBeVisible();
    await logo.click();
    await panel.getByRole("button",{name:"Update",exact:true}).click();
    await expect(panel.getByRole("status")).toContainText("Downloading");
    const barProgress = panel.getByRole("progressbar", {name:"Download progress"});
    await expect(barProgress).toHaveAttribute("data-state","indeterminate");
    expect(await barProgress.getAttribute("aria-valuenow")).toBeNull();
    if (theme === "dark") await expect(barProgress.locator("span")).toHaveCSS("animation-name","none");
    await page.evaluate(() => window.dispatchEvent(new Event("dayloop:test-transfer-step")));
    await expect(barProgress).toHaveAttribute("aria-valuenow","50");
    const percentLabel = panel.getByText("50%", {exact:true});
    await expect(percentLabel).toBeVisible();
    await expect(percentLabel).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    for (const side of ["top", "right", "bottom", "left"]) {
      await expect(percentLabel).toHaveCSS(`padding-${side}`, "0px");
      await expect(percentLabel).toHaveCSS(`margin-${side}`, "0px");
      await expect(percentLabel).toHaveCSS(`border-${side}-width`, "0px");
    }
    await expect(panel.getByRole("list",{name:"Update stages"}).locator("[aria-current=step]")).toHaveText("Download");
    await panel.getByText("Transfer details", {exact:true}).click();
    await expect(panel.getByText("7.0 MiB / 14.0 MiB", {exact:true})).toBeVisible();
    if (width === 412 && theme === "dark" && process.env.DAYLOOP_UPDATER_PREVIEW) {
      await panel.screenshot({path:process.env.DAYLOOP_UPDATER_PREVIEW,animations:"disabled"});
    }

    await page.evaluate(() => window.dispatchEvent(new Event("dayloop:test-transfer-step")));
    await expect(panel.getByRole("alert")).toContainText("Synthetic network interruption");
    await panel.getByRole("button",{name:"Retry"}).click();
    await expect(panel.getByRole("status")).toContainText("Verifying");
    await expect(barProgress).toHaveCount(0);
    await expect(panel.getByRole("list",{name:"Update stages"}).locator("[aria-current=step]")).toHaveText("Verify");
    await page.evaluate(() => window.dispatchEvent(new Event("dayloop:test-transfer-step")));
    await expect(panel.getByRole("status")).toContainText("Ready to install");
    await panel.getByRole("button",{name:"Install",exact:true}).click();
    await expect(panel.getByRole("status")).toContainText("Ready to install");
    await page.evaluate(() => { localStorage.setItem("test-installed","31"); window.dispatchEvent(new Event("dayloop:check-update")); });
    await expect(logo).toHaveCount(0);
    if (await panel.isVisible()) await panel.getByRole("button",{name:"Close"}).click();
    const normalLogo = page.locator(width >= 900 ? ".desktop-release .release-trigger" : ".mobile-header-brand .release-trigger-logo");
    await normalLogo.click();
    await expect(page.getByRole("dialog", {name:"What's new in DayLoop"})).toBeVisible();
    await page.getByRole("dialog", {name:"What's new in DayLoop"}).getByRole("button",{name:"Close"}).click();
    if(width===360 && theme==="light"){
      forced=true;
      await page.evaluate(() => { localStorage.removeItem("test-installed"); window.dispatchEvent(new Event("dayloop:check-update")); });
      const required = page.getByRole("dialog",{name:"DayLoop update required"});
      await expect(required).toBeVisible();
      const requiredNotes = required.getByRole("list",{name:"New features"});
      await expect(requiredNotes).toBeVisible();
      await expectNotesLayout(required, requiredNotes);
      await page.keyboard.press("Escape");
      await expect(required).toBeVisible();
    }
  });
}
