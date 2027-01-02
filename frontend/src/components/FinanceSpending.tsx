import { useMemo, useState } from "react";
import { useCategories, useSummary, useMonthlyTransactions, useUpiAccounts, type FinanceDateRange } from "../hooks/data";
import { PALETTE, spendingByCategory } from "../lib/derive";
import { money, shortDate } from "../lib/format";
import { FinancePager, useFinancePage } from "./FinancePager";
import { ListFilter } from "lucide-react";
import ChoiceSheet from "./ChoiceSheet";
import { Donut } from "./charts";
import { Card, CardHead, Empty, ErrorBox, Skeleton } from "./ui";
import "../styles/finance-spending.css";

function toMinor(value: string | number): bigint | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  return match ? BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0")) : null;
}

function moneyMinor(value: bigint, currency: string) {
  const whole = value / 100n;
  const fraction = String(value % 100n).padStart(2, "0");
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: fraction === "00" ? 0 : 2, maximumFractionDigits: 2 })
    .formatToParts(whole)
    .map(part => part.type === "fraction" ? fraction : part.value).join("");
}

export default function FinanceSpending({ month, monthLabel, currency, range }: {
  month: string; monthLabel: string; currency: string; range?: FinanceDateRange;
}) {
  const [view, setView] = useState<"all" | "upi">("all");
  const summary = useSummary(month, currency, range);
  const [groupBy, setGroupBy] = useState<"account" | "category">("account");
  const [category, setCategory] = useState("");
  const [chooseCategory, setChooseCategory] = useState(false);
  const categories = summary.data?.spending_by_category ?? [];
  const selection = categories.find(item => item.label === category);
  const spend = selection ? [{ label: selection.label, value: Number(selection.value) }] : spendingByCategory(summary.data, 6);
  return <Card className="s5 finance-spending-card">
    <CardHead mono={monthLabel} title="Spending mix" right={categories.length > 0 &&
      <button className="btn finance-category-button" type="button" aria-haspopup="dialog"
        aria-label={selection ? `Category: ${selection.label}` : "Category: All categories"}
        data-filtered={!!selection} onClick={() => setChooseCategory(true)}>
        <ListFilter size={17} aria-hidden="true" /><span>{selection?.label ?? "Category"}</span>
      </button>} />
    <div className="finance-spending-controls" role="group" aria-label="Spending view">
      <button type="button" className={view === "all" ? "on" : ""} aria-pressed={view === "all"} onClick={() => setView("all")}>All spending</button>
      <button type="button" className={view === "upi" ? "on" : ""} aria-pressed={view === "upi"} onClick={() => setView("upi")}>UPI spending</button>
    </div>
    {chooseCategory && categories.length > 0 && <ChoiceSheet title="Choose spending category"
      hint="Applies to All spending and UPI spending for this month."
      options={[{ key: "", label: "All categories" }, ...categories.map(item => ({ key: item.label, label: item.label }))]}
      value={selection?.label ?? ""} onClose={() => setChooseCategory(false)}
      onSelect={value => { setCategory(value); setChooseCategory(false); }} />}
    {view === "upi" ? <UpiSpending key={month + currency + (range?.start ?? "")} month={month} currency={currency} range={range}
      categoryFilter={selection?.label} groupBy={groupBy} setGroupBy={setGroupBy} /> :
      summary.isError ? <ErrorBox error={summary.error} retry={() => void summary.refetch()} /> : !summary.data ? <Skeleton rows={3} /> : spend.length ?
        <Donut size={150} slices={spend.map((s, i) => ({ ...s, color: PALETTE[i % PALETTE.length] }))} center={money(spend.reduce((a, s) => a + s.value, 0), currency)} sub="spent" /> :
        <Empty title="No spending yet" hint="Expenses appear here." />}
  </Card>;
}

function UpiSpending({ month, currency, categoryFilter, groupBy, setGroupBy, range }: {
  month: string; currency: string; categoryFilter?: string; range?: FinanceDateRange; groupBy: "account" | "category";
  setGroupBy: (mode: "account" | "category") => void;
}) {
  const transactions = useMonthlyTransactions(month, range);
  const categories = useCategories();
  const accounts = useUpiAccounts();
  const [selected, setSelected] = useState<string | null>(null);
  const { entries, groups, total } = useMemo(() => {
    const names = new Map(accounts.data?.map(account => [account.id, account.name]));
    const categoryNames = new Map(categories.data?.map(category => [category.id, category.name]));
    const groups = new Map<string, { key: string; label: string; amount: bigint }>();
    let total = 0n;
    const entries = (transactions.data?.items ?? []).flatMap(transaction => {
      if (transaction.payment_method !== "upi" || transaction.transaction_type !== "expense" ||
          transaction.currency !== currency || (range && (transaction.transaction_date < range.start || transaction.transaction_date > range.end)) ||
          (!range && transaction.transaction_date.slice(0, 7) !== month)) return [];
      const amount = toMinor(transaction.amount);
      if (amount === null || amount <= 0n) return [];
      const account = names.get(transaction.upi_account_id ?? "") || transaction.upi_account_name?.trim() || "Unknown account";
      const category = categoryNames.get(transaction.category_id ?? "") || "Uncategorised";
      if (categoryFilter && category !== categoryFilter) return [];
      const key = groupBy === "account"
        ? transaction.upi_account_id ? "id:" + transaction.upi_account_id : "name:" + account
        : transaction.category_id ? "id:" + transaction.category_id : "uncategorised";
      const label = groupBy === "account" ? account : category;
      const group = groups.get(key) ?? { key, label, amount: 0n };
      group.amount += amount;
      groups.set(key, group);
      total += amount;
      return [{ transaction, account, category, key, amount }];
    }).sort((a, b) => b.transaction.transaction_date.localeCompare(a.transaction.transaction_date));
    return { entries, groups: [...groups.values()].sort((a, b) => a.amount === b.amount ? a.label.localeCompare(b.label) : a.amount > b.amount ? -1 : 1), total };
  }, [accounts.data, categories.data, categoryFilter, currency, groupBy, month, transactions.data]);

  const active = groups.find(group => group.key === selected);
  const visible = active ? entries.filter(entry => entry.key === active.key) : entries;
  const page = useFinancePage(visible, JSON.stringify([month, range?.start, range?.end, currency, categoryFilter, groupBy, active?.key]));
  if (transactions.isError) return <ErrorBox error={transactions.error} retry={() => void transactions.refetch()} />;
  if (transactions.isPending) return <Skeleton rows={3} />;
  return <div className="finance-upi">
    <div className="finance-upi-total"><strong>{moneyMinor(total, currency)}</strong><span>UPI expenses · {currency}</span></div>
    {transactions.data?.isPartial && <p className="mute sm">Some transactions are unavailable. This total may be incomplete.</p>}
    {entries.length === 0 ? <Empty title="No UPI expenses" hint={categoryFilter ? "Choose another category or clear the filter." : "UPI expenses in this month and currency appear here."} /> : <>
      <div className="finance-spending-controls" role="group" aria-label="Group UPI spending by">
        <button type="button" className={groupBy === "account" ? "on" : ""} aria-pressed={groupBy === "account"} onClick={() => { setGroupBy("account"); setSelected(null); }}>By account</button>
        <button type="button" className={groupBy === "category" ? "on" : ""} aria-pressed={groupBy === "category"} onClick={() => { setGroupBy("category"); setSelected(null); }}>By category</button>
      </div>
      <ul className="finance-upi-chart" aria-label={groupBy === "account" ? "UPI spending by account" : "UPI spending by category"}>
        {groups.map((group, index) => <li key={group.key}>
          <button type="button" onClick={() => setSelected(active?.key === group.key ? null : group.key)}
            aria-pressed={active?.key === group.key}>
            <span>{group.label}</span><strong>{moneyMinor(group.amount, currency)}</strong>
            <span className="finance-upi-track" aria-hidden="true"><span style={{
              width: Number(group.amount * 1000n / total) / 10 + "%", backgroundColor: PALETTE[index % PALETTE.length],
            }} /></span>
          </button>
        </li>)}
      </ul>
      <div className="finance-upi-list-heading">
        <h3>{active ? active.label + " expenses" : "UPI expense entries"} <small>({visible.length})</small></h3>
        {active && <button className="btn sm" type="button" onClick={() => setSelected(null)}>Show all</button>}
      </div>
      <ul className="finance-upi-list" aria-label="Matching UPI expenses">
        {page.rows.map(({ transaction, account, category, amount }) => <li key={transaction.id}>
          <div><strong>{transaction.description || "Untitled expense"}</strong><small>{shortDate(transaction.transaction_date)} · {account} · {category}</small></div>
          <strong>{moneyMinor(amount, currency)}</strong>
        </li>)}
      </ul>
      <FinancePager label="UPI expense pages" {...page} />
    </>}
  </div>;
}
