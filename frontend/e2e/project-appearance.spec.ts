import { expect, test } from "playwright/test";

test("project icon tiles do not overlap and cover categories work on desktop and mobile", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", async route => {
    const path = new URL(route.request().url()).pathname;
    await route.fulfill({ json: path.endsWith("/profile")
      ? { item: { username: "tester", age: 25, role: "working", tour_completed: true, display_name: "Tester" } }
      : { items: [] } });
  });
  for (const width of [1200, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/projects");
    await page.getByRole("button", { name: "New project", exact: true }).click();
    const tiles = page.locator(".project-icon-tile");
    await expect(tiles).toHaveCount(163);
    const layout = await tiles.evaluateAll(nodes => {
      const rects = nodes.map(n => n.getBoundingClientRect());
      return { minHeight: Math.min(...rects.map(r => r.height)), overlap: rects.some((a,i) => rects.slice(i+1).some(b => a.left < b.right-1 && a.right > b.left+1 && a.top < b.bottom-1 && a.bottom > b.top+1)) };
    });
    expect(layout.minHeight).toBeGreaterThanOrEqual(70);
    expect(layout.overlap).toBe(false);
    await page.getByLabel("Search project icons").fill("rocket");
    await expect(tiles).toHaveCount(1);
    await tiles.first().click();
    await expect(tiles.first()).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("group", { name: "Cover categories" }).getByRole("button", { name: "Gradients" }).click();
    await expect(page.getByRole("button", { name: "Dawn Layers" })).toBeVisible();
    await page.locator(".project-cover-choice").first().click();
    await expect(page.locator(".project-cover-choice").first()).toHaveAttribute("aria-pressed","true");
  }
});

test("project title, actions and gauge remain on untinted artwork in both themes", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  let banner = "studio-bauhaus";
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "tester", age: 25, role: "working", tour_completed: true, display_name: "Tester" } } });
    if (path.endsWith("/projects")) return route.fulfill({ json: { items: [{ id: "cover", name: "Cover sample", description: "Readable description", status: "active", banner_key: banner, due_date: "2030-10-01", icon_key: "briefcase" }] } });
    return route.fulfill({ json: { items: [] } });
  });
  const combinations = [{ mode: "light", width: 1200, key: "studio-bauhaus" }, { mode: "dark", width: 390, key: "studio-paper" }];
  let previousInk: string | undefined;
  for (const { mode, width, key } of combinations) {
    banner = key;
    await page.setViewportSize({ width, height: 880 });
    await page.addInitScript(theme => localStorage.setItem("dl-theme", theme), mode);
    await page.goto("/projects/cover");
    const hero = page.locator(".project-detail-hero");
    await expect(hero.getByRole("heading", { name: "Cover sample" })).toBeVisible();
    await expect(hero.getByRole("button", { name: "Edit project" })).toBeVisible();
    await expect(hero.getByRole("button", { name: "Archive" })).toBeVisible();
    await expect(hero.getByText(/Deadline:/)).toBeVisible();
    const gauge = hero.getByRole("button", { name: "Inspect Completed, 0%" });
    await expect(gauge).toBeVisible();
    await gauge.click();
    await expect(hero.getByText(/No tasks. Project status is active/)).toBeVisible();
    const styles = await hero.evaluate(el => ({
      artwork: getComputedStyle(el).backgroundImage,
      localBacking: getComputedStyle(el.querySelector(".project-hero-copy")!).backgroundColor,
      ink: getComputedStyle(el.querySelector("h1")!).color,
      noOverflow: el.scrollWidth <= el.clientWidth + 1,
    }));
    expect(styles.artwork).toMatch(/^url\(/);
    expect(styles.localBacking).not.toBe("rgba(0, 0, 0, 0)");
    expect(styles.ink).not.toBe(previousInk);
    expect(styles.noOverflow).toBe(true);
    previousInk = styles.ink;
  }
});
