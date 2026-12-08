import { expect, test } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", display_name: "Reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { combined: { current: 0 }, habits: [], events: [] } });
    return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
  });
});

test("note creation retains its draft on failure and closes after a single successful retry", async ({ page }) => {
  const item = { id: "new-note", title: "Research ideas", updated_at: "2026-12-01T12:00:00Z", created_at: "2026-12-01T12:00:00Z" };
  let attempts = 0;
  await page.route("**/api/v1/notes", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { items: attempts > 1 ? [item] : [] } });
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 409, json: { detail: "Could not save your note" } });
    return route.fulfill({ status: 201, json: { item } });
  });
  await page.route("**/api/v1/notes/new-note", route => route.fulfill({ json: { item, blocks: [] } }));
  await page.goto("/notes?new=1&keep=1");
  const dialog = page.getByRole("dialog", { name: "New note" });
  await dialog.getByLabel("Title").fill(item.title);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Could not save your note");
  await expect(dialog.getByLabel("Title")).toHaveValue(item.title);
  await dialog.locator("form").evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(/\/notes\?keep=1&open=new-note$/);
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue(item.title);
  expect(attempts).toBe(2);
  await page.getByRole("button", { name: "New note", exact: true }).click();
  await expect(dialog.getByLabel("Title")).toHaveValue("");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});

test("archive confirmation remains open on failure and closes only after success", async ({ page }) => {
  const item = { id: "p1", name: "Garden", status: "active", description: "", banner_key: "aurora", icon_key: "briefcase" };
  let attempts = 0;
  await page.route("**/api/v1/projects", route => route.fulfill({ json: { items: attempts > 1 ? [] : [item] } }));
  await page.route("**/api/v1/projects/p1", route => {
    attempts++;
    if (attempts === 1) return route.fulfill({ status: 409, json: { detail: "Archive unavailable" } });
    return route.fulfill({ status: 204 });
  });
  await page.goto("/projects");
  await page.getByRole("button", { name: "Archive Garden" }).click();
  const dialog = page.getByRole("dialog", { name: "Archive project?" });
  const archive = dialog.getByRole("button", { name: "Archive", exact: true });
  await archive.click();
  await expect(dialog.getByRole("alert")).toContainText("Archive unavailable");
  await archive.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Garden" })).toHaveCount(0);
  expect(attempts).toBe(2);
});

test("saving a linked project note closes its editor after the write", async ({ page }) => {
  const date = "2026-12-01T12:00:00Z";
  const project = { id: "p", name: "Garden", status: "active", created_at: date, updated_at: date };
  const note = { id: "n", project_id: "p", title: "Garden notes", created_at: date, updated_at: date };
  let received: string | undefined;
  await page.route("**/api/v1/projects", route => route.fulfill({ json: { items: [project] } }));
  await page.route("**/api/v1/notes", route => route.fulfill({ json: { items: [note] } }));
  await page.route("**/api/v1/notes/n", route => route.fulfill({ json: { item: note, blocks: [] } }));
  await page.route("**/api/v1/notes/n/blocks", route => {
    received = route.request().postDataJSON().title;
    return route.fulfill({ json: {} });
  });
  await page.goto("/projects/p");
  await page.getByRole("button", { name: "Edit note Garden notes" }).click();
  const dialog = page.getByRole("dialog", { name: "Project note" });
  await expect(dialog.getByLabel("Note title")).toHaveValue(note.title);
  await dialog.getByLabel("Note title").fill("Planting notes");
  await dialog.getByRole("button", { name: "Save notes" }).click();
  await expect(dialog).toHaveCount(0);
  expect(received).toBe("Planting notes");
});
