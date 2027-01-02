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
    if (path.includes("/upi-passbook/")) return route.fulfill({ json: { started_month: "2026-01", opening: "0.00", deposit: "0.00", editable_deposit: "0.00", spending: "0.00", closing: "0.00" } });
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
  const entry = page.getByRole("button", { name: "Coffee", exact: true });
  await expect(page.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
  await entry.click();
  await page.getByRole("dialog", { name: "Transaction details" }).getByRole("button", {name:"Delete",exact:true}).click();
  const confirm = page.getByRole("dialog", { name: "Delete transaction?" });
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirm.getByRole("alert")).toHaveText("Please retry");
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(entry).toHaveCount(0);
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
  await expect(page.getByRole("region", {name:"Monthly totals"}).locator('[data-metric="income"] dd')).toHaveText("$150");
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

test("monthly transactions paginate without a side-scroll pane", async ({ page }) => {
  await page.setViewportSize({width:320,height:700});
  const rows = Array.from({length:14}, (_,i) => ({
    id:String(i), transaction_type:"expense", transaction_date:"2026-12-11", currency:"INR",
    amount: 1000.25, description:"Transaction "+i+" "+("long-description-".repeat(9)),
    payment_method:"upi", upi_account_name:"Daily expenses",
  }));
  await page.route("**/api/v1/finance/transactions?*", route=>route.fulfill({json:{items:rows}}));
  await page.goto("/finance");
  const table = page.getByRole("table", {name:"Monthly transactions"});
  await expect(table.getByRole("row")).toHaveCount(11);
  await page.getByRole("navigation", {name:"Transaction pages"}).getByRole("button", {name:"Next",exact:true}).click();
  await expect(table.getByRole("row")).toHaveCount(5);
  const dimensions = await table.evaluate(el => ({table:el.clientWidth, content:el.scrollWidth, parent:el.parentElement!.clientWidth}));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.parent + 1);
});

test("ledger keeps all four columns aligned on phones and desktop", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12));
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({ json: { items: [
    { id:"a", transaction_type:"expense", transaction_date:"2026-12-11", currency:"INR", amount:1000.25, description:"Coffee", payment_method:"cash" },
    { id:"b", transaction_type:"income", transaction_date:"2026-12-10", currency:"INR", amount:50, description:"Refund" },
  ] } }));
  await page.setViewportSize({width:320,height:720});
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.addInitScript(() => localStorage.setItem("dayloop:motion", "full"));
  await page.goto("/finance");
  const table = page.getByRole("table",{name:"Monthly transactions"});
  const search = page.getByRole("searchbox", { name: "Search transactions" });
  // Measure at the start of the entrance, not at whichever frame CI happens to sample.
  const entranceHeight = await search.evaluate(input => {
    const card = input.closest(".finance-ledger-card")!;
    const shell = card.closest(".main")!;
    const wasEntering = shell.classList.contains("enter");
    // Replay the real entrance even if loading the Finance route outlasted the shell transition.
    shell.classList.add("enter");
    try {
      const animation = card.getAnimations().find(effect => effect instanceof CSSAnimation);
      if (!animation) throw new Error("Ledger entrance animation is missing");
      const originalTime = animation.currentTime;
      try {
        animation.currentTime = 0;
        return input.getBoundingClientRect().height;
      } finally {
        animation.currentTime = originalTime;
      }
    } finally {
      if (!wasEntering) shell.classList.remove("enter");
    }
  });
  expect(entranceHeight).toBeGreaterThanOrEqual(44);
  for (const width of [320, 360, 412, 768, 1280]) {
    await page.setViewportSize({width,height:720});
    await expect(search).toHaveAttribute("placeholder", "Search entries");
    const controls = page.getByRole("region", {name:"Transactions", exact:true});
    const filterButton = controls.getByRole("button", {name:"Filters", exact:true});
    const searchBox = (await search.boundingBox())!;
    const filterBox = (await filterButton.boundingBox())!;
    expect(searchBox.width).toBeGreaterThan(100);
    expect(searchBox.height).toBeGreaterThanOrEqual(44);
    expect(filterBox.height).toBeGreaterThanOrEqual(44);
    expect(filterBox.x).toBeGreaterThan(searchBox.x + searchBox.width);
    expect(Math.abs(searchBox.y - filterBox.y)).toBeLessThanOrEqual(2);
    const chrome = await table.evaluate(el => {
      const frame = el.parentElement!;
      const style = getComputedStyle(frame);
      const cell = el.querySelector("th")!;
      return {
        border: style.borderLeftStyle,
        inset: cell.getBoundingClientRect().left - el.closest(".finance-ledger-card")!.getBoundingClientRect().left,
        headerBackground: getComputedStyle(cell).backgroundColor,
      };
    });
    expect(chrome.border).toBe("solid");
    expect(chrome.inset).toBeGreaterThanOrEqual(12);
    expect(chrome.headerBackground).toBe("rgba(0, 0, 0, 0)");
    for (const name of ["Date","Entry","Category","Amount"]) {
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
      widths:[...el.querySelectorAll("thead th:not(.finance-select)")].map(node => node.getBoundingClientRect().width),
      viewportFits:document.documentElement.scrollWidth <= innerWidth + 1,
    }));
    expect(positions).toMatchObject({head:"table-header-group",table:"table",row:"table-row",viewportFits:true});
    expect(positions.columns).toEqual([true,true,true,true,true]);
    expect(Math.max(...positions.widths) - Math.min(...positions.widths)).toBeLessThanOrEqual(1);
  }
});

test("ledger uses an inset frame and horizontal rules without a boxed grid", async ({ page }) => {
  await page.setViewportSize({width:320,height:720});
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({json:{items:[
    {id:"sample",transaction_type:"expense",transaction_date:"2026-12-11",currency:"INR",amount:123456.78,description:"A long transaction description with a very long reference string Reference1234567890"},
    {id:"sample2",transaction_type:"income",transaction_date:"2026-12-10",currency:"INR",amount:300,description:"Refund"},
  ]}}));
  await page.goto("/finance");
  for (const theme of ["light","dark"]) {
    await page.evaluate(mode => { localStorage.setItem("dl-theme",mode); localStorage.setItem("dayloop:appearance-preset","lavender"); }, theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme",theme);
    const table = page.getByRole("table",{name:"Monthly transactions"});
    await expect(table.getByRole("row")).toHaveCount(3);
    await expect(table.getByRole("columnheader",{name:"Entry",exact:true})).toBeVisible();
    const styles = await table.evaluate(el => {
      const cells = [...el.querySelectorAll("td")].map(cell => getComputedStyle(cell));
      return {
        edges: cells.map(cell => [cell.borderInlineStartWidth, cell.borderInlineEndWidth]),
        rowRule: cells.slice(0, 4).every(cell => cell.borderBottomStyle === "solid" && parseFloat(cell.borderBottomWidth) > 0),
        frame: getComputedStyle(el.closest(".finance-table-frame")!).borderTopStyle,
        fits: el.scrollWidth <= el.parentElement!.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
        scroll: getComputedStyle(el.parentElement!).overflowX,
      };
    });
    expect(styles.edges.every(([start,end]) => start === "0px" && end === "0px")).toBe(true);
    expect(styles.rowRule).toBe(true);
    expect(styles.frame).toBe("solid");
    expect(styles.fits).toBe(true);
    expect(styles.scroll).toBe("visible");
  }
});

test("Finance filters, assigns expenses, edits budget title, and orders passbook first", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  let assignments: Record<string, unknown>[] = [];
  await page.route("**/api/v1/finance/categories", route => route.fulfill({json:{items:[{id:"food",name:"Food",category_type:"expense",color:"persimmon"}]}}));
  await page.route("**/api/v1/finance/budgets", route => route.request().method()==="PATCH"
    ? route.fulfill({json:{item:{id:"b1",name:route.request().postDataJSON().name}}})
    : route.fulfill({json:{items:[{id:"b1",name:"Monthly",period_type:"monthly",period_start:"2026-12-01",period_end:"2026-12-31",total_limit:500,spent:20,currency:"INR"}]}}));
  await page.route("**/api/v1/finance/assign-transactions", route => { assignments.push(route.request().postDataJSON()); return route.fulfill({json:{assigned:1}}); });
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({json:{items:[
    {id:"tx1",transaction_type:"expense",transaction_date:"2026-12-10",currency:"INR",amount:20,description:"Lunch",category_id:"food"},
  ]}}));
  await page.goto("/finance");
  await page.getByRole("button",{name:"Filters",exact:true}).click();
  const filter=page.getByRole("dialog",{name:"Filter transactions"});
  await filter.getByRole("button",{name:"Date",exact:true}).click();
  await expect(filter.getByRole("button",{name:"3 months",exact:true})).toBeVisible();
  await filter.getByRole("button",{name:"Custom range",exact:true}).click();
  await filter.getByLabel("From").fill("2026-12-01");
  await filter.getByLabel("To").fill("2026-12-31");
  await filter.getByRole("button",{name:"Apply filters"}).click();
  await page.getByRole("checkbox",{name:"Select Lunch"}).check();
  await page.getByLabel("Assignment target").selectOption("b1");
  await page.getByRole("button",{name:"Assign",exact:true}).click();
  await expect.poll(()=>assignments.length).toBe(1);
  expect(assignments[0]).toMatchObject({target_type:"budget",target_id:"b1",transaction_ids:["tx1"]});
  await page.getByRole("button",{name:"Edit Monthly budget title"}).click();
  const edit=page.getByRole("dialog",{name:"Edit budget"});
  await edit.getByLabel("Budget Name").fill("Travel");
  await edit.getByRole("button",{name:"Save changes"}).click();
  const upi=page.locator(".upi-passbook");
  const savings=page.locator(".savings-ledger");
  expect(await upi.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('.savings-ledger')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBeTruthy();
  await expect(savings).toBeVisible();
});

test("editing core fields and payment opens from transaction details and retries without losing the selection", async ({ page }) => {
  await page.setViewportSize({width:320,height:680});
  const item = { id:"txn", transaction_type:"expense", transaction_date:"2026-12-11", currency:"INR", amount:12, description:"Bus ticket", payment_method:"cash" };
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({json:{items:[item]}}));
  await page.route("**/api/v1/finance/upi-accounts", route => route.fulfill({json:{items:[{id:"upi-1",name:"Everyday"}]}}));
  let attempts = 0;
  await page.route("**/api/v1/finance/transactions/txn", route => {
    attempts++;
    if (attempts === 1) return route.fulfill({status:409,json:{detail:"Retry payment update"}});
    const changes = route.request().postDataJSON();
    expect(changes).toMatchObject({ description: "Updated ticket", amount: "15.25", transaction_date: "2026-12-12", payment_method: "upi", upi_account_id: "upi-1" });
    Object.assign(item, changes, { upi_account_name: "Everyday" });
    return route.fulfill({json:{item}});
  });
  await page.goto("/finance");
  const trigger = page.getByRole("button",{name:"Bus ticket",exact:true});
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  const receipt = page.getByRole("dialog",{name:"Transaction details"});
  await expect(receipt.getByRole("region",{name:"Transaction amount"})).toContainText("₹12");
  await expect(receipt.getByRole("region",{name:"Payment information"})).toContainText("Cash");
  await expect(receipt.locator(`time[datetime="${item.transaction_date}"]`)).toBeVisible();
  expect(await receipt.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  await receipt.getByRole("button",{name:"Edit transaction",exact:true}).click();
  const edit = page.getByRole("dialog",{name:"Edit transaction"});
  await edit.getByLabel("Description").fill("Updated ticket");
  await edit.getByLabel("Amount").fill("15.25");
  await edit.getByLabel("Date").fill("2026-12-12");
  await edit.getByLabel("Payment method").selectOption("upi");
  await edit.getByLabel("UPI account").selectOption("upi-1");
  await edit.getByRole("button",{name:"Save transaction"}).click();
  await expect(edit.getByRole("alert")).toContainText("Retry payment update");
  await expect(edit.getByLabel("UPI account")).toHaveValue("upi-1");
  await expect(edit.getByLabel("Description")).toHaveValue("Updated ticket");
  await edit.getByRole("button",{name:"Save transaction"}).click();
  await expect(edit).toHaveCount(0);
  await page.getByRole("button",{name:"Updated ticket",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Transaction details"}).getByText("UPI · Everyday")).toBeVisible();
  expect(attempts).toBe(2);
});


test("ledger category filter and reset stay behind the single Filters button", async ({ page }) => {
  await page.route("**/api/v1/finance/categories", route => route.fulfill({json:{items:[{id:"travel",name:"Travel",category_type:"expense"}]}}));
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({json:{items:[
    {id:"ticket",transaction_type:"expense",transaction_date:"2026-12-11",currency:"INR",amount:25,category_id:"travel",description:"Bus ticket"},
    {id:"refund",transaction_type:"income",transaction_date:"2026-12-11",currency:"INR",amount:40,description:"Refund"},
  ]}}));
  await page.goto("/finance");
  const table=page.getByRole("table",{name:"Monthly transactions"});
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.locator(".finance-date-repeat")).toHaveCount(1);
  await expect(table.getByRole("columnheader",{name:"Select all transactions on this page"})).toBeVisible();
  const filters=page.getByRole("button",{name:"Filters",exact:true});
  await expect(filters).toHaveAttribute("aria-haspopup", "dialog");
  await filters.click();
  const dialog = page.getByRole("dialog", {name:"Filter transactions"});
  await expect(dialog.getByRole("button", {name:"Category", exact:true})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(filters).toBeFocused();
  await expect(table.getByRole("row")).toHaveCount(3);
  await filters.click();
  await dialog.getByRole("button",{name:"Category",exact:true}).click();
  await dialog.getByRole("group",{name:"Category"}).getByRole("button",{name:"Travel",exact:true}).click();
  await dialog.getByRole("button",{name:"Apply filters"}).click();
  const activeFilters = page.getByRole("button",{name:"Filters: 1 active"});
  await expect(activeFilters).toBeFocused();
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table.getByRole("button",{name:"Bus ticket"})).toBeVisible();
  await activeFilters.click();
  await expect(dialog.getByRole("button",{name:"Travel",exact:true})).toHaveAttribute("aria-pressed","true");
  await dialog.getByRole("button",{name:"Reset"}).click();
  await dialog.getByRole("button",{name:"Apply filters"}).click();
  await expect(table.getByRole("row")).toHaveCount(3);
});

test("cursor pages feed the phone ledger and full UPI totals; filters reset the page", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-19T12:00:00Z"));
  await page.setViewportSize({width:320,height:720});
  const entry = (index: number) => ({ id: "p-" + index, description: "Expense " + index,
    transaction_type: "expense", amount: 2, currency: "INR", transaction_date: "2026-12-11",
    payment_method: "upi", upi_account_id: "example", upi_account_name: "Daily" });
  await page.route("**/api/v1/finance/transactions?*", route => {
    const cursor = new URL(route.request().url()).searchParams.get("cursor");
    return route.fulfill({json: cursor ? {items: [entry(11)], next_cursor: null} :
      {items: Array.from({length: 10}, (_, i) => entry(i + 1)), next_cursor: "page-boundary"}});
  });
  await page.goto("/finance");
  const ledger = page.getByRole("region", { name: "Transactions", exact: true });
  const next = ledger.getByRole("button", {name: "Next", exact: true});
  await expect(ledger.getByRole("button", {name: "Expense 11", exact: true})).toHaveCount(0);
  await next.click();
  await expect(ledger.getByRole("button", {name: "Expense 11", exact: true})).toBeVisible();
  await expect(next).toBeDisabled();
  await ledger.getByRole("searchbox").fill("Expense 1");
  await expect(ledger.getByRole("button", {name: "Expense 1", exact: true})).toBeVisible();
  await expect(next).toHaveCount(0);
  expect(await ledger.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.getByRole("button", {name: "UPI spending", exact: true}).click();
  await expect(page.getByText("UPI expenses · INR")).toBeVisible();
  await expect(page.locator(".finance-upi-total")).toContainText("₹22");
  await page.getByRole("navigation", {name: "UPI expense pages"}).getByRole("button", {name: "Next", exact: true}).click();
  await expect(page.getByRole("list", {name: "Matching UPI expenses"})).toContainText("Expense 11");
});

test("UPI passbook follows month and account; manual allocation stays separate", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12));
  const lookups: Array<{ month: string; account: string | null }> = [];
  let submitted: unknown;
  await page.route("**/api/v1/finance/upi-passbook-accounts", route =>
    route.fulfill({ json: { items: [{ id: "daily", name: "Daily spending", archived: false }] } }));
  await page.route("**/api/v1/finance/upi-passbook/**", route => {
    const url = new URL(route.request().url());
    if (route.request().method() === "PUT") {
      submitted = route.request().postDataJSON();
      return route.fulfill({ status: 204 });
    }
    lookups.push({ month: url.pathname.split("/").at(-1)!, account: url.searchParams.get("account") });
    return route.fulfill({ json: { started_month: "2026-01", opening: "12.67", deposit: "0.00", editable_deposit: "0.00",
      spending: "25.01", closing: "-12.34" } });
  });
  await page.goto("/finance");
  await expect(page.getByText("Deficit carried forward")).toBeVisible();
  await expect(page.getByRole("combobox", {name:"UPI account"}).getByRole("option", {name:"All accounts",exact:true})).toHaveCount(1);
  await expect(page.getByText(/pooled view/i)).toHaveCount(0);
  const initial = lookups.find(lookup => lookup.account === null)?.month;
  await page.getByRole("button", { name: "Previous finance month" }).click();
  await expect.poll(() => lookups.some(lookup => lookup.account === null && lookup.month !== initial)).toBe(true);
  await page.getByRole("combobox", { name: "UPI account", exact: true }).selectOption("daily");
  await expect.poll(() => lookups.some(lookup => lookup.account === "daily" && lookup.month !== initial)).toBe(true);
  await page.getByRole("button", { name: "Edit account allocation" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Monthly allocation (INR)").fill("100.10");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => submitted).toEqual({ amount: "100.10", currency: "INR" });
  await expect(dialog).not.toBeVisible();
});

test("All accounts lists individual passbooks and keeps general allocations separate", async ({ page }) => {
  await page.setViewportSize({width:320,height:720});
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12));
  const requests: Array<{ id: string; month: string; currency: string }> = [];
  await page.route("**/api/v1/finance/upi-passbook-accounts", route => route.fulfill({json:{items:[
    {id:"daily",name:"Daily payment",archived:false},
    ...Array.from({length:4}, (_, i) => ({id:`active-${i}`,name:`Account ${i + 2}`,archived:false})),
    {id:"archived",name:"Old wallet",archived:true},
  ]}}));
  await page.route("**/api/v1/finance/transactions?*", route => route.fulfill({json:{items:[
    {id:"usd",transaction_type:"expense",transaction_date:"2026-12-11",currency:"USD",amount:1,description:"US expense"},
  ]}}));
  await page.route("**/api/v1/finance/upi-passbook/**", route => {
    const url = new URL(route.request().url());
    const id = url.searchParams.get("account") ?? "";
    const month = url.pathname.split("/").at(-1)!;
    const currency = url.searchParams.get("currency")!;
    requests.push({id,month,currency});
    return route.fulfill({json:{
      started_month: id && id !== "daily" && id !== "archived" ? null : "2026-01",
      opening: id === "daily" ? "55.00" : "0.00",
      deposit: id === "daily" ? "12.00" : id ? "0.00" : "112.00",
      editable_deposit: id === "daily" ? "12.00" : id ? "0.00" : "100.00",
      spending: id === "daily" ? "25.00" : "0.00",
      closing: id === "daily" ? "42.00" : "0.00",
    }});
  });
  await page.goto("/finance");
  const breakdown = page.getByRole("region", {name:"Individual UPI ledgers"});
  const general = breakdown.getByText("General allocation this month");
  await expect(general).toBeVisible();
  await expect(general.locator("..")).toContainText("₹100");
  const daily = breakdown.locator("li.passbook-account").filter({has:page.getByRole("button",{name:"Daily payment",exact:true})});
  await expect(daily.first()).toContainText("₹42");
  await expect(daily.first()).toContainText("₹25");
  await expect(daily.first()).not.toContainText("₹100");
  await expect(breakdown.getByRole("listitem")).toHaveCount(5);
  await expect(breakdown.getByText("No allocation yet")).toHaveCount(4);
  expect(requests.some(request => request.id === "archived")).toBe(false);
  expect(await breakdown.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);

  await breakdown.getByRole("button", {name:"Next",exact:true}).click();
  const archived = breakdown.getByRole("button", {name:"Old wallet (archived)",exact:true});
  await expect(archived).toBeVisible();
  await archived.click();
  await expect(breakdown).toHaveCount(0);
  const scope = page.getByRole("combobox", {name:"UPI account",exact:true});
  await expect(scope).toHaveValue("archived");
  await expect(page.getByRole("button", {name:"Edit account allocation"})).toBeVisible();

  await scope.selectOption("");
  await page.getByRole("button", {name:"Previous finance month"}).click();
  await expect.poll(() => requests.some(request => request.id === "daily" && request.month === "2026-11" && request.currency === "INR")).toBe(true);
  await page.getByRole("combobox", {name:"Transaction currency"}).selectOption("USD");
  await expect.poll(() => requests.some(request => request.id === "daily" && request.month === "2026-11" && request.currency === "USD")).toBe(true);
  await expect(daily.last()).toContainText("$42");
});

test("a lost save response preserves the draft and retries with the same request ID", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12));
  const attempted: Record<string, unknown>[] = [];
  const committed = new Map<unknown, Record<string, unknown>>();
  await page.route("**/api/v1/finance/transactions?*", route =>
    route.fulfill({ json: { items: [...committed.values()] } }));
  await page.route("**/api/v1/finance/transactions", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { items: [...committed.values()] } });
    const payload = route.request().postDataJSON();
    attempted.push(payload);
    if (!committed.has(payload.request_id)) committed.set(payload.request_id, { ...payload, id: "saved-one" });
    if (attempted.length === 1) return route.abort("connectionreset");
    return route.fulfill({ status: 201, json: { item: committed.get(payload.request_id) } });
  });
  await page.goto("/finance");
  await page.getByRole("button", { name: "Transaction", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add transaction" });
  await dialog.getByLabel("Amount (INR)").fill("17.00");
  await dialog.getByLabel("Description").fill("Bus ride");
  await dialog.getByRole("button", { name: "Save transaction" }).click();
  await expect(dialog.getByRole("alert")).toContainText("may have reached");
  await expect(dialog.getByLabel("Description")).toHaveValue("Bus ride");
  expect(attempted).toHaveLength(1);
  await dialog.getByRole("button", { name: "Save transaction" }).click();
  await expect(dialog).not.toBeVisible();
  expect(attempted).toHaveLength(2);
  expect(attempted[0].request_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(attempted[1]).toEqual(attempted[0]);
  await expect(page.getByRole("button", { name: "Bus ride", exact: true })).toHaveCount(1);
});

test("closing an uncertain transaction holds the exact draft and does not send another write", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12));
  const attempts: Record<string, unknown>[] = [];
  await page.route("**/api/v1/finance/transactions", route => {
    if (route.request().method() !== "POST") return route.fulfill({ json: { items: [] } });
    const payload = route.request().postDataJSON();
    attempts.push(payload);
    if (attempts.length === 1) return route.fulfill({ status: 502 });
    return route.fulfill({ status: 201, json: { item: { ...payload, id: "uncertain" } } });
  });
  await page.goto("/finance");
  const newTransaction = page.getByRole("button", { name: "Transaction", exact: true });
  await newTransaction.click();
  const dialog = page.getByRole("dialog", { name: "Add transaction" });
  await dialog.getByLabel("Amount (INR)").fill("21");
  await dialog.getByLabel("Description").fill("Kept draft");
  await dialog.getByRole("button", { name: "Save transaction" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Closing keeps this draft");
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(dialog).not.toBeVisible();
  await newTransaction.click();
  await expect(dialog.getByLabel("Description")).toHaveValue("Kept draft");
  await expect(dialog.getByLabel("Description")).toBeDisabled();
  expect(attempts).toHaveLength(1);
  await dialog.getByRole("button", { name: "Discard unresolved draft" }).click();
  await expect(dialog.getByRole("button", { name: "I checked, discard draft" })).toBeVisible();
  await dialog.getByRole("button", { name: "Keep draft" }).click();
  await dialog.getByRole("button", { name: "Save transaction" }).click();
  await expect(dialog).not.toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
});
