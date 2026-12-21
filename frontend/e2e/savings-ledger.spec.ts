import { expect, test } from "playwright/test";

test("Savings is private until revealed and logs deposits and withdrawals separately at 320px", async ({ page }) => {
  test.slow(); // Workspace boot and the lazy Finance route can both be cold.
  await page.setViewportSize({ width: 320, height: 740 });
  await page.clock.setFixedTime(new Date("2026-12-21T12:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  const entries: Array<{ id: string; entry_type: string; amount: string; entry_date: string; note: string }> = [];
  const writes: string[] = [];
  const requestIds: string[] = [];
  let reads = 0;
  let failDeposit = true;
  await page.route("**/api/v1/**", route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== "GET") writes.push(path);
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", display_name: "Reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/finance/savings-ledger") && req.method() === "GET") {
      reads++;
      const total = entries.reduce((n, row) => n + Number(row.amount) * (row.entry_type === "deposit" ? 1 : -1), 0);
      return route.fulfill({ json: { balance: total.toFixed(2), items: entries, next_cursor: null } });
    }
    if (path.endsWith("/finance/savings-ledger") && req.method() === "POST") {
      const row = req.postDataJSON();
      requestIds.push(row.id);
      if (failDeposit) {
        failDeposit = false;
        return route.fulfill({ status: 503, json: { detail: "Test service unavailable" } });
      }
      entries.unshift(row);
      return route.fulfill({ status: 201, json: { item: row } });
    }
    if (path.includes("/finance/savings-ledger/") && req.method() === "DELETE") {
      const index = entries.findIndex(row => row.id === path.split("/").at(-1));
      entries.splice(index, 1);
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill({ json: { items: [] } });
  });
  await page.goto("/finance");
  const savings = page.getByRole("region", { name: "Savings ledger" });
  const reveal = savings.getByRole("button", { name: "Show savings" });
  await expect(reveal).toBeVisible({ timeout: 30_000 });
  await expect(savings.getByText("Savings balance")).toHaveCount(0);
  expect(reads).toBe(0);
  await reveal.click();
  await expect(savings.getByText("No savings entries")).toBeVisible();
  await savings.getByRole("button", { name: "Deposit" }).click();
  const deposit = page.getByRole("dialog", { name: "Record deposit" });
  await deposit.getByLabel("Amount").fill("125.50");
  await deposit.getByLabel("Note").fill("Trip fund");
  await deposit.getByRole("button", { name: "Save deposit" }).click();
  await expect(deposit.getByRole("alert")).toBeVisible();
  await expect(deposit.getByLabel("Amount")).toHaveValue("125.50");
  await deposit.getByRole("button", { name: "Save deposit" }).click();
  await expect(deposit).toHaveCount(0);
  expect(requestIds[1]).toBe(requestIds[0]);
  await expect(savings.getByText("Trip fund")).toBeVisible();
  await savings.getByRole("button", { name: "Withdrawal" }).click();
  const withdrawal = page.getByRole("dialog", { name: "Record withdrawal" });
  await withdrawal.getByLabel("Amount").fill("25.50");
  await withdrawal.getByRole("button", { name: "Save withdrawal" }).click();
  await expect(savings.getByText("₹100", { exact: true })).toBeVisible();
  await expect(savings.getByRole("list", { name: "Savings history" }).getByRole("listitem")).toHaveCount(2);
  expect(await savings.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await savings.getByRole("button", { name: "Remove deposit" }).click();
  await page.getByRole("dialog", { name: "Remove savings entry?" }).getByRole("button", { name: "Remove entry" }).click();
  await expect(savings.getByText("Trip fund")).toHaveCount(0);
  await savings.getByRole("button", { name: "Hide savings" }).click();
  await expect(reveal).toBeFocused();
  await expect(savings.getByText("Savings balance")).toHaveCount(0);
  await expect(savings.getByRole("list", { name: "Savings history" })).toHaveCount(0);
  expect(writes.every(path => path.startsWith("/api/v1/finance/savings-ledger"))).toBe(true);
  await reveal.click();
  await expect(savings.getByText("Savings balance")).toBeVisible();
  await page.reload();
  await expect(reveal).toBeVisible({ timeout: 30_000 });
  await expect(savings.getByText("Savings balance")).toHaveCount(0);
});
