import { expect, test } from "playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({ json: { item: { username: "reviewer", display_name: "Reviewer", age: 30, role: "working", tour_completed: true } } });
    if (path.endsWith("/streaks/overview")) return route.fulfill({ json: { combined: {current: 0}, habits: [], events: [] } });
    if (path.endsWith("/notifications/center")) return route.fulfill({ json: { items: [], tasks: [], events: [], upcoming: [], native_habits: [] } });
    if (path.endsWith("/finance/summary")) return route.fulfill({ json: { month: "2026-12", currency: "INR", income: 0, expenses: 0, net: 0, spending_by_category: [] } });
    return route.fulfill({json: {items: []}});
  });
});

test("Finance has inline Transactions and Spending; aliases and swipes open the right route", async ({ page }) => {
  await page.goto("/transactions?from=bookmark");
  await expect(page).toHaveURL(/\/finance\?from=bookmark#transactions$/);
  await expect(page.getByRole("heading", { name: "Finance", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Transactions", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Spending", exact: true }).getByRole("heading", { name: "Budgets", exact: true })).toBeVisible();
  await page.goto("/budgets");
  await expect(page).toHaveURL(/\/finance#spending$/);
  await page.goto("/spending");
  await expect(page).toHaveURL(/\/finance#spending$/);

  const swipe = async (dir: 1 | -1) => {
    await page.locator("main").evaluate((el, dir) => {
      const point = (x: number) => new Touch({ identifier: 0, target: el, clientX: x, clientY: 200 });
      el.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [point(dir === 1 ? 280 : 100)] }));
      el.dispatchEvent(new TouchEvent("touchend", { bubbles: true, changedTouches: [point(dir === 1 ? 100 : 280)] }));
    }, dir);
  };
  await swipe(1);
  await expect(page).toHaveURL(/\/projects$/);
  await swipe(-1);
  await expect(page).toHaveURL(/\/finance$/);
  await swipe(-1);
  await expect(page).toHaveURL(/\/habits$/);
});

test("successful Finance transaction create/delete closes; failures keep the dialog and values", async ({ page }) => {
  const records: Record<string, unknown>[] = [];
  let saves = 0;
  let deletes = 0;
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({ json: { items: records } }));
  await page.route("**/api/v1/finance/transactions", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { items: records } });
    saves++;
    if (saves === 1) return route.fulfill({ status: 422, json: { detail: "Check your values" } });
    const item = { ...route.request().postDataJSON(), id: "coffee" };
    records.push(item);
    return route.fulfill({ status: 201, json: { item } });
  });
  await page.route("**/api/v1/finance/transactions/coffee", route => {
    deletes++;
    if (deletes === 1) return route.fulfill({ status: 409, json: { detail: "Please retry" } });
    records.length = 0;
    return route.fulfill({ json: { status: "deleted" } });
  });

  await page.goto("/finance?new=1");
  const create = page.getByRole("dialog", { name: "Add transaction" });
  await create.getByLabel("Amount (INR)").fill("5.50");
  await create.getByLabel("Description").fill("Coffee");
  const save = create.getByRole("button", { name: "Save transaction" });
  await save.click();
  await expect(create.getByRole("alert")).toHaveText("Check your values");
  await expect(create.getByLabel("Amount (INR)")).toHaveValue("5.50");
  await create.locator("form").evaluate(form => { form.requestSubmit(); form.requestSubmit(); });
  await expect(create).toHaveCount(0);
  expect(saves).toBe(2);
  await expect(page).toHaveURL(/\/finance$/);
  const remove = page.getByRole("button", { name: "Delete transaction Coffee" });
  await page.getByRole("button", { name: "Transaction actions: Coffee" }).click();
  await remove.click();
  const confirm = page.getByRole("dialog", { name: "Delete transaction?" });
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirm.getByRole("alert")).toHaveText("Please retry");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(remove).toHaveCount(0);
});

test("budget and savings create dialogs only close after a successful save", async ({ page }) => {
  for (const collection of ["budgets", "savings"]) {
    let saves = 0;
    await page.route("**/api/v1/finance/" + collection, route => {
      if (route.request().method() === "GET") return route.fulfill({ json: { items: [] } });
      saves++;
      return saves === 1
        ? route.fulfill({ status: 409, json: { detail: "Please try again" } })
        : route.fulfill({ status: 201, json: { item: { id: collection } } });
    });
  }
  await page.goto("/finance");
  for (const [trigger, title, amount, submit] of [
    ["New budget", "New budget", "Spending Limit (₹) *", "Create budget"],
    ["Savings goal", "New savings goal", "Target (₹) *", "Save"],
  ]) {
    await page.getByRole("button", { name: trigger, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: title });
    const name = dialog.getByRole("textbox").first();
    await name.fill("New limit");
    await dialog.getByLabel(amount, { exact: true }).fill("150");
    const action = dialog.getByRole("button", { name: submit, exact: true });
    await action.click();
    await expect(dialog.getByRole("alert")).toHaveText("Please try again");
    await expect(name).toHaveValue("New limit");
    await action.click();
    await expect(dialog).toHaveCount(0);
  }
});

test("changing transaction currency uses the matching Finance summary and list", async ({ page }) => {
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({ json: { items: [
    { id: "inr", transaction_type: "income", currency: "INR", description: "Indian salary", amount: 4000, transaction_date: "2026-12-08" },
    { id: "usd", transaction_type: "income", currency: "USD", description: "US invoice", amount: 150, transaction_date: "2026-12-08" },
  ] } }));
  let requestedCurrency = "";
  await page.route("**/api/v1/finance/summary?*", route => {
    requestedCurrency = new URL(route.request().url()).searchParams.get("currency") ?? "INR";
    const income = requestedCurrency === "USD" ? 150 : 4000;
    return route.fulfill({ json: { month: "2026-12", currency: requestedCurrency, income, expenses: 0, net: income, spending_by_category: [] } });
  });
  await page.goto("/finance");
  await expect(page.getByText("Indian salary")).toBeVisible();
  await page.getByLabel("Transaction currency").selectOption("USD");
  await expect(page.getByText("US invoice")).toBeVisible();
  await expect(page.getByText("Indian salary")).toHaveCount(0);
  await expect(page.getByText("Income · USD")).toBeVisible();
  await expect.poll(() => requestedCurrency).toBe("USD");
});

test("UPI requires a named account and Cash omits it", async ({page})=>{
  await page.route("**/api/v1/finance/upi-accounts", route=>route.fulfill({json:{items:[{id:"account",name:"Daily spending"}]}}));
  let payload: Record<string,unknown> = {};
  await page.route("**/api/v1/finance/transactions",route=>{
    payload=route.request().postDataJSON() || {};
    return route.fulfill({json:{item:payload}});
  });
  for (const method of ["upi","cash"]) {
    await page.goto("/finance?new=1");
    const form=page.getByRole("dialog", {name:"Add transaction"});
    await form.getByLabel("Amount (INR)").fill("12");
    await form.getByRole("radio",{name:"UPI"}).check();
    const account=form.getByRole("radio",{name:"Daily spending"});
    await expect(account).toHaveAttribute("required","");
    await account.check();
    if(method==="cash") await form.getByRole("radio",{name:"Cash"}).check();
    await form.getByRole("button",{name:"Save transaction"}).click();
    await expect(form).toHaveCount(0);
    expect(payload.payment_method).toBe(method);
    expect(payload.upi_account_id).toBe(method==="upi" ? "account" : undefined);
  }
});

test("Settings manages UPI accounts and Finance uses them", async ({ page }) => {
  const items: Array<{id:string;name:string}> = [];
  await page.route("**/api/v1/finance/upi-accounts", route => {
    if (route.request().method() === "POST") {
      const item = { id: "daily", name: route.request().postDataJSON().name };
      items.push(item);
      return route.fulfill({ status: 201, json: { item } });
    }
    return route.fulfill({ json: { items } });
  });
  await page.route("**/api/v1/finance/upi-accounts/daily", route => {
    items.length = 0;
    return route.fulfill({json:{status:"archived"}});
  });
  await page.goto("/settings#upi-accounts");
  const settings = page.getByRole("region", {name:"UPI accounts"});
  await settings.getByRole("button",{name:"Add account"}).click();
  const create = page.getByRole("dialog", {name:"Add UPI account"});
  await create.getByLabel("Account nickname").fill("Everyday");
  await create.getByRole("button",{name:"Save account"}).click();
  await expect(create).toHaveCount(0);
  await expect(settings.getByRole("button",{name:"Archive Everyday"})).toBeVisible();
  await page.goto("/finance?new=1");
  const form = page.getByRole("dialog",{name:"Add transaction"});
  await form.getByRole("radio",{name:"UPI",exact:true}).check();
  await expect(form.getByRole("radio",{name:"Everyday"})).toBeVisible();
  await page.goto("/settings#upi-accounts");
  await settings.getByRole("button",{name:"Archive Everyday"}).click();
  await expect(settings.getByText("No UPI accounts yet.")).toBeVisible();
});

test("every monthly transaction remains in page flow without a side-scroll pane", async ({ page }) => {
  await page.setViewportSize({width:320,height:700});
  const rows = Array.from({length:14}, (_,i) => ({
    id:String(i), transaction_type:"expense", transaction_date:"2026-12-11", currency:"INR",
    amount: 1000.25, description:"Transaction "+i+" "+("long-description-".repeat(9)),
    payment_method:"upi", upi_account_name:"Daily expenses",
  }));
  await page.route("**/api/v1/finance/transactions?*", route=>route.fulfill({json:{items:rows}}));
  await page.goto("/finance");
  const table = page.getByRole("table", {name:"Monthly transactions"});
  await expect(table.getByRole("row")).toHaveCount(15);
  const dimensions = await table.evaluate(el => ({table:el.clientWidth, content:el.scrollWidth, parent:el.parentElement!.clientWidth}));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.parent + 1);
});

test("ledger keeps all five columns aligned on phones and desktop", async ({ page }) => {
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({ json: { items: [
    { id:"a", transaction_type:"expense", transaction_date:"2026-12-11", currency:"INR", amount:1000.25, description:"Coffee", payment_method:"cash" },
    { id:"b", transaction_type:"income", transaction_date:"2026-12-10", currency:"INR", amount:50, description:"Refund" },
  ] } }));
  await page.goto("/finance");
  const table = page.getByRole("table",{name:"Monthly transactions"});
  for (const width of [320, 360, 412, 768, 1280]) {
    await page.setViewportSize({width,height:720});
    for (const name of ["Date","Description","Category","Amount","Actions"]) {
      await expect(table.getByRole("columnheader",{name,exact:true})).toBeVisible({timeout:3000});
    }
    const positions = await table.evaluate(el => ({
      head:getComputedStyle(el.querySelector("thead")!).display,
      table:getComputedStyle(el).display,
      row:getComputedStyle(el.querySelector("tbody tr")!).display,
      columns:[...el.querySelectorAll("thead th")].map((node, index) => {
        const header = node.getBoundingClientRect();
        return header.width > 0 && [...el.querySelectorAll("tbody tr")].every(row => {
          const cell = row.children[index].getBoundingClientRect();
          return Math.abs(cell.x - header.x) < 1 && Math.abs(cell.width - header.width) < 1;
        });
      }),
      viewportFits:document.documentElement.scrollWidth <= innerWidth + 1,
    }));
    expect(positions).toMatchObject({head:"table-header-group",table:"table",row:"table-row",viewportFits:true});
    expect(positions.columns).toEqual([true,true,true,true,true]);
  }
});

test("edit payment uses the compact ledger actions and retries without losing the selection", async ({ page }) => {
  await page.setViewportSize({width:320,height:680});
  const item = { id:"txn", transaction_type:"expense", transaction_date:"2026-12-11", currency:"INR", amount:12, description:"Bus ticket", payment_method:"cash" };
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({json:{items:[item]}}));
  await page.route("**/api/v1/finance/upi-accounts", route => route.fulfill({json:{items:[{id:"upi-1",name:"Everyday"}]}}));
  let attempts = 0;
  await page.route("**/api/v1/finance/transactions/txn", route => {
    attempts++;
    if (attempts === 1) return route.fulfill({status:409,json:{detail:"Retry payment update"}});
    Object.assign(item, route.request().postDataJSON());
    return route.fulfill({json:{item}});
  });
  await page.goto("/finance");
  const trigger = page.getByRole("button",{name:"Transaction actions: Bus ticket"});
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole("button",{name:"Edit payment method for Bus ticket"}).click();
  const edit = page.getByRole("dialog",{name:"Edit payment method"});
  await edit.getByRole("radio",{name:"UPI", exact:true}).check();
  await edit.getByRole("radio",{name:"Everyday"}).check();
  await edit.getByRole("button",{name:"Save payment method"}).click();
  await expect(edit.getByRole("alert")).toContainText("Retry payment update");
  await expect(edit.getByRole("radio",{name:"Everyday"})).toBeChecked();
  await edit.getByRole("button",{name:"Save payment method"}).click();
  await expect(edit).toHaveCount(0);
  await expect(page.getByText("UPI · Everyday")).toBeVisible();
  expect(attempts).toBe(2);
});
