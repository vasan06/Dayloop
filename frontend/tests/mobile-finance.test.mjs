import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const month = new Date().toLocaleDateString("en-CA", {
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
}).slice(0, 7);
const rows = [
  { transaction_date: month + "-01", transaction_type: "income", currency: "INR", amount: 110 },
  { transaction_date: month + "-02", transaction_type: "expense", currency: "USD", amount: 25, category_id: "coffee" },
  { transaction_date: month + "-02", transaction_type: "expense", currency: "INR", amount: 75 },
  { transaction_date: month + "-02", transaction_type: "expense", currency: "INR", amount: 300, voided_at: month + "-03" },
  { transaction_date: "2020-01-01", transaction_type: "income", currency: "INR", amount: 900 },
];
const bundle = await build({
  absWorkingDir: fileURLToPath(new URL("..", import.meta.url)),
  entryPoints: ["src/lib/mobileDerived.ts"],
  bundle: true,
  write: false,
  format: "esm",
  plugins: [{
    name: "mock-mobile-finance",
    setup(builder) {
      builder.onResolve({ filter: /^\.\/mobileData$/ }, () => ({ path: "mobileData", namespace: "finance-test" }));
      builder.onLoad({ filter: /.*/, namespace: "finance-test" }, () => ({
        contents: `export const cachedResponse = async (path) =>
        path === "/finance/transactions" ? { items: ${JSON.stringify(rows)} } :
        path === "/finance/categories" ? { items: [{ id: "coffee", name: "Coffee" }] } : null;`,
      }));
    },
  }],
});
const { deriveOffline } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));

test("offline Finance summaries exclude other currencies, voided entries, and other months", async () => {
  const inr = await deriveOffline("/finance/summary?month=" + month);
  assert.deepEqual(inr, { month, currency: "INR", income: 110, expenses: 75, net: 35, spending_by_category: [{ label: "Uncategorised", value: 75 }] });
  const usd = await deriveOffline("/finance/summary?month=" + month + "&currency=USD");
  assert.deepEqual(usd, { month, currency: "USD", income: 0, expenses: 25, net: -25, spending_by_category: [{ label: "Coffee", value: 25 }] });
  assert.equal(await deriveOffline("/finance/summary?month=2020-01"), null);
});

test("offline Finance custom ranges include only matching dates", async () => {
  const start = month + "-01";
  const end = month + "-02";
  const summary = await deriveOffline("/finance/summary?start_date=" + start + "&end_date=" + end);
  assert.equal(summary.start_date, start);
  assert.equal(summary.end_date, end);
  assert.equal(summary.income, 110);
  assert.equal(summary.expenses, 75);
  const transactions = await deriveOffline("/finance/transactions?start_date=" + start + "&end_date=" + end);
  assert.deepEqual(transactions.items.map(item => item.amount), [110, 25, 75]);
});
