import { expect, test } from "playwright/test";

const profile = { username: "tester", display_name: "Tester", age: 30, role: "working", tour_completed: true };
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: profile } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { combined: { current: 0 }, habits: [], events: [] } });
    if (path.endsWith("/notifications/center")) return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
    return route.fulfill({ json: { items: [] } });
  });
});

test("startup shares profile query and admin remains a separate key-gated workspace", async ({ page }) => {
  let profileRequests = 0;
  await page.route("**/api/v1/profile", (route) => {
    profileRequests++;
    return route.fulfill({ json: { item: profile } });
  });
  await page.route("**/api/v1/admin/**", (route) => {
    expect(route.request().headers()["x-dayloop-admin-key"]).toBe("wrong-key");
    return route.fulfill({ status: 403, json: { detail: "Admin access denied" } });
  });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open admin workspace" })).toBeVisible();
  expect(profileRequests).toBe(1);
  await page.getByRole("link", { name: "Open admin workspace" }).click();
  await expect(page.getByRole("heading", { name: "Admin workspace" })).toBeVisible();
  await page.getByLabel("Admin key").fill("wrong-key");
  await page.getByRole("button", { name: "Open admin" }).click();
  await expect(page.getByText("Admin access denied")).toBeVisible();
  await page.getByRole("link", { name: "Back to DayLoop" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("combined chart shows every day and mobile selection stays below the chart", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  const series = Array.from({ length: 7 }, (_, i) => ({
    day: "2026-11-" + (24+i), completed: i + 1, skipped: 0, scheduled: 7, active: i + 1, streaking: 0, completion_rate: Math.round((i+1)/7*100),
  }));
  await page.route("**/api/v1/habits/insights?*", route => route.fulfill({ json: { series } }));
  await page.goto("/habits");
  const card = page.locator(".habit-combined-card");
  const chart = card.getByRole("slider");
  await expect(chart).toBeVisible();
  await expect(card.locator(".habit-chart-stats")).toContainText("28");
  const width = await chart.evaluate(el => el.getBoundingClientRect().width);
  expect(width).toBeLessThanOrEqual(390);
  expect(await card.locator(".chart-scroll-region").evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBeTruthy();
  await chart.focus();
  await chart.press("Home");
  const detail = card.locator(".chart-inspect-region .plot-detail-below");
  await expect(detail).toContainText("Completed · 1");
  // Compare both rectangles in the same animation frame, not two separate
  // protocol calls while the card entrance transform is still running.
  await expect.poll(()=>card.evaluate(el=>{
    const plot=el.querySelector("svg[role=slider]")!.getBoundingClientRect();
    const info=el.querySelector(".plot-detail-below")!.getBoundingClientRect();
    return info.top>=plot.bottom-1;
  })).toBeTruthy();
  await card.getByRole("button", { name: "Completion rate", exact: true }).click();
  await expect(detail).toContainText("Completion rate · 14%");
  await expect(detail).not.toContainText("Completed · 1");
  await detail.getByRole("button", { name: "Clear chart selection" }).click();
  await expect(detail).toHaveCount(0);
});

test("task uses shared blocks, preserves existing metadata and saves checkbox state", async ({ page }) => {
  const task = { id: "task-1", title: "Prepare", description: "", status: "not_started", priority: "normal", due_at: null, project_id: null, completed_at: null, created_at: "2026-11-30T12:00:00Z", updated_at: "2026-11-30T12:00:00Z" };
  let blocks = [{ type: "todo", content: { text: "First step", checked: false, legacy: "keep" } }];
  await page.route("**/api/v1/tasks", route => route.fulfill({ json: { items: [task] } }));
  await page.route("**/api/v1/tasks/task-1/notes", route => {
    if (route.request().method() === "PUT") blocks = route.request().postDataJSON().blocks;
    return route.fulfill({ json: { items: blocks, updated_at: "2026-11-30T12:00:00Z" } });
  });
  await page.goto("/tasks/task-1");
  const editor = page.locator(".embedded-note-editor");
  await expect(editor.getByLabel("Note block 1")).toHaveValue("First step");
  await editor.getByRole("checkbox", { name: "Mark to-do complete" }).check();
  await editor.getByRole("button", { name: "Save notes" }).click();
  await expect(editor.getByRole("status")).toContainText("All changes saved");
  expect(blocks[0].content).toEqual({ text: "First step", checked: true, legacy: "keep" });
  await page.reload();
  await expect(editor.getByRole("checkbox", { name: "Mark to-do complete" })).toBeChecked();
});

test("project note opens its exact page, not the first note", async ({ page }) => {
  const project = { id: "project-1", name: "Alpha", status: "active", description: "", banner_key: "aurora", icon_key: "briefcase", created_at: "2026-11-30T12:00:00Z", updated_at: "2026-11-30T12:00:00Z" };
  const note = { id: "note-1", project_id: project.id, title: "Alpha notes", created_at: project.created_at, updated_at: project.updated_at };
  await page.route("**/api/v1/projects", route => route.fulfill({ json: { items: [project] } }));
  await page.route("**/api/v1/notes", route => route.fulfill({ json: { items: [{...note, id: "unrelated", project_id: null, title: "Other"}, note] } }));
  await page.route("**/api/v1/notes/note-1", route => route.fulfill({ json: { item: note, blocks: [] } }));
  await page.goto("/projects/project-1");
  await page.getByRole("link", { name: /Alpha notes/ }).click();
  await expect(page).toHaveURL(/\/notes\?open=note-1$/);
  await expect(page.getByLabel("Note title")).toHaveValue("Alpha notes");
});
