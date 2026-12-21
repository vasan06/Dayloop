import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { ArrowDownLeft, ArrowUpRight, Plus, Wallet } from "lucide-react";
import { Card, CardHead, Empty, ErrorBox, FormModal, PageHead, Progress, Skeleton } from "../components/ui";
import { MonthNavigation, useHistoryMonth } from "../components/MonthNavigation";
import FinanceTransactions from "../components/FinanceTransactions";
import FinanceBudgets from "../components/FinanceBudgets";
import TransactionForm from "../components/TransactionForm";
import FinanceSpending from "../components/FinanceSpending";
import SavingsLedger from "../components/SavingsLedger";
import UpiPassbook from "../components/UpiPassbook";
import { useCreateSavings, useSavings, useSummary } from "../hooks/data";
import { useNewParam } from "../hooks/useNewParam";
import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { money, num } from "../lib/format";
import "../styles/finance.css";

export default function Finance() {
  const period = useHistoryMonth();
  const savings = useSavings();
  const createSaving = useCreateSavings();
  const [isNew, closeNew, showNew] = useNewParam();
  const [savingOpen, setSavingOpen] = useState(false);
  const [currency, setCurrency] = useWorkspaceState("finance-currency", "INR");
  const summary = useSummary(period.key, currency);
  const { hash } = useLocation();

  // Legacy links land at the relevant section after this lazy route has mounted.
  useEffect(() => {
    const section = hash === "#transactions" ? "transactions" : hash === "#spending" ? "spending" : null;
    if (!section) return;
    const frame = requestAnimationFrame(() => document.getElementById(section)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  return (
    <>
      <PageHead title="Finance" sub="Track income, spending, budgets and savings">
        <button className="btn" onClick={() => { createSaving.reset(); setSavingOpen(true); }}>Savings goal</button>
        <button className="btn pri" onClick={showNew}><Plus className="ic" />Transaction</button>
      </PageHead>
      <div className="g">
        <Card className="s12"><MonthNavigation month={period} context="finance" /></Card>
        <section className="s12 finance-month-summary" aria-label="Monthly totals">
          <dl className="finance-summary-metrics">
            {([
              ["income", "Income", ArrowDownLeft],
              ["expenses", "Expenses", ArrowUpRight],
              ["net", "Balance", Wallet],
            ] as const).map(([key, label, Icon]) => (
              <div key={key} className="finance-summary-card" data-metric={key}>
                <dt><span className="finance-summary-icon"><Icon size={17} aria-hidden="true" /></span>{label}</dt>
                <dd aria-label={!summary.data ? "Unavailable" : undefined}>{summary.data ? money(summary.data[key], currency) : "—"}</dd>
              </div>
            ))}
          </dl>
        </section>

        <FinanceTransactions month={period.key} currency={currency} setCurrency={setCurrency} showNew={showNew} />
        <SavingsLedger key={currency} currency={currency} />
        <UpiPassbook key={currency} month={period.key} monthLabel={period.label} currency={currency} />
        <section className="s12 g finance-section finance-spending" id="spending" aria-label="Spending">
          <FinanceSpending month={period.key} monthLabel={period.label} currency={currency} />
          <div className="s7"><FinanceBudgets /></div>
        </section>
        <Card className="s12"><CardHead title="Savings goals" />{savings.isError ? <ErrorBox error={savings.error} retry={() => void savings.refetch()} /> : savings.isLoading ? <Skeleton rows={3} /> : (savings.data ?? []).length === 0 ? <Empty title="No savings goals" hint="Name something you're saving for." /> : <div className="list">{savings.data!.map((s) => <div key={s.id} className="li" style={{ display: "block" }}><div className="row sb"><b>{s.name}</b><span className="mono">{money(s.current_amount, s.currency)} / {money(s.target_amount, s.currency)}</span></div><Progress value={(num(s.current_amount) / num(s.target_amount)) * 100} label={s.name} detail={`${money(s.current_amount, s.currency)} saved toward ${money(s.target_amount, s.currency)}.`} /></div>)}</div>}</Card>
      </div>

      {isNew && <TransactionForm currency={currency} onClose={closeNew} />}
      {savingOpen && <FormModal title="New savings goal" busy={createSaving.isPending} error={createSaving.error}
        onClose={() => { if (!createSaving.isPending) setSavingOpen(false); }}
        fields={[{ name: "name", label: "Name", required: true }, { name: "target_amount", label: "Target (₹)", type: "number", step: "0.01", min: 0.01, required: true, half: true }, { name: "target_date", label: "By", type: "date", half: true }]}
        onSubmit={(v) => createSaving.mutate({ name: v.name.trim(), target_amount: v.target_amount, target_date: v.target_date || null }, { onSuccess: () => setSavingOpen(false) })} />}
    </>
  );
}
