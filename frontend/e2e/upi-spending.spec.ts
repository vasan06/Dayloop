import { expect, test } from "playwright/test";

test("UPI spending keeps month and currency in sync and filters matching expenses", async ({ page }) => {
  await page.setViewportSize({width:320,height:740});
  await page.clock.setFixedTime(new Date("2026-12-12T12:00:00Z"));
  await page.addInitScript(() => localStorage.setItem("dayloop:local-access", "true"));
  await page.route("**/api/v1/**", route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/profile")) return route.fulfill({json:{item:{username:"reviewer",display_name:"Reviewer",age:30,role:"working",tour_completed:true}}});
    if (path.endsWith("/streaks/overview")) return route.fulfill({json:{combined:{current:0},habits:[],events:[]}});
    if (path.endsWith("/notifications/center")) return route.fulfill({json:{items:[],tasks:[],events:[],upcoming:[],native_habits:[]}});
    if (path.endsWith("/summary")) return route.fulfill({json:{month:"2026-12",currency:"INR",income:0,expenses:0,net:0,spending_by_category:[]}});
    return route.fulfill({json:{items:[]}});
  });
  const row = (id:string, extra: Record<string,unknown>={}) => ({
    id, description:id, amount:"0.10", currency:"INR", payment_method:"upi", transaction_type:"expense",
    transaction_date:"2026-12-11", category_id:"coffee", upi_account_id:"archived", upi_account_name:"Old payment wallet",
    ...extra,
  });
  await page.route("**/api/v1/finance/transactions?*", route => {
    const month = new URL(route.request().url()).searchParams.get("month");
    const items = month === "2026-11" ? [row("Old USD expense", {currency:"USD",transaction_date:"2026-11-05",amount:"3.10"})] : [
      row("Coffee A"), row("Coffee B", {amount:"0.20"}),
      row("Groceries", {category_id:"groceries",upi_account_id:"active",upi_account_name:"Former nickname",amount:"1.09"}),
      row("Cash Coffee", {payment_method:"cash"}),
      row("UPI refund", {transaction_type:"income",amount:"7.23"}),
      row("USD coffee", {currency:"USD",amount:"2.03"}),
      row("Other month", {transaction_date:"2026-11-01",amount:"10"}),
    ];
    return route.fulfill({json:{items}});
  });
  await page.route("**/api/v1/finance/upi-accounts", route => route.fulfill({json:{items:[{id:"active",name:"Daily"}]}}));
  await page.route("**/api/v1/finance/categories", route => route.fulfill({json:{items:[{id:"coffee",name:"Coffee"},{id:"groceries",name:"Grocery"}]}}));
  await page.goto("/finance#spending");
  const spending = page.getByRole("region",{name:"Spending",exact:true});
  await expect(spending.getByRole("button",{name:"All spending",exact:true})).toHaveAttribute("aria-pressed","true");
  await spending.getByRole("button",{name:"UPI spending",exact:true}).click();
  const list = spending.getByRole("list",{name:"Matching UPI expenses"});
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(spending.getByText("₹1.39",{exact:true})).toBeVisible();
  const group = spending.getByRole("button",{name:/Old payment wallet.*₹0\.30/});
  await group.click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByText("Coffee A",{exact:true})).toBeVisible();
  await spending.getByRole("button",{name:"Show all",exact:true}).click();
  await spending.getByRole("button",{name:"By category",exact:true}).click();
  await spending.getByRole("button",{name:/Grocery.*₹1\.09/}).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByText("Groceries",{exact:true})).toBeVisible();
  await expect(list.getByText(/Daily · Grocery/)).toBeVisible();
  expect(await spending.evaluate(el=>el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.getByRole("combobox",{name:"Transaction currency"}).selectOption("USD");
  await expect(list.getByText("USD coffee",{exact:true})).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button",{name:"Previous finance month"}).click();
  await expect(list.getByText("Old USD expense",{exact:true})).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(1);
});
