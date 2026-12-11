import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Plus } from "lucide-react";
import { Card, CardHead, Empty, ErrorBox, FormModal, PageHead, Progress, Skeleton } from "../components/ui";
import { Donut } from "../components/charts";
import { MonthNavigation, useHistoryMonth } from "../components/MonthNavigation";
import FinanceTransactions from "../components/FinanceTransactions";
import FinanceBudgets from "../components/FinanceBudgets";
import TransactionForm from "../components/TransactionForm";
import { PALETTE, spendingByCategory } from "../lib/derive";
import { useUpiAccounts, useAddUpiAccount, useArchiveUpiAccount, useCreateSavings, useSavings, useSummary } from "../hooks/data";
import { useNewParam } from "../hooks/useNewParam";
import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { money, num } from "../lib/format";
import "../styles/finance.css";

export default function Finance() {
  const period = useHistoryMonth();
  const accounts = useUpiAccounts();
  const addAccount = useAddUpiAccount();
  const archive = useArchiveUpiAccount();
  const [name,setName] = useState("");
  const savings = useSavings();
  const createSaving = useCreateSavings();
  const [isNew, closeNew, showNew] = useNewParam();
  const [savingOpen, setSavingOpen] = useState(false);
  const [currency, setCurrency] = useWorkspaceState("finance-currency", "INR");
  const summary = useSummary(period.key, currency);
  const spend = spendingByCategory(summary.data, 6);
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
        <Card tone="mint" className="s4"><div className="mono">Income · {currency}</div><div className="big">{!summary.data ? "—" : money(summary.data.income, currency)}</div></Card>
        <Card tone="blush" className="s4"><div className="mono">Expenses · {currency}</div><div className="big">{!summary.data ? "—" : money(summary.data.expenses, currency)}</div></Card>
        <Card tone="sky" className="s4"><div className="mono">Net · {currency}</div><div className="big">{!summary.data ? "—" : money(summary.data.net, currency)}</div></Card>

        <Card className="s12"><details><summary>Finance settings · UPI accounts</summary>
          <form onSubmit={e=>{e.preventDefault();addAccount.mutate(name.trim(),{onSuccess:()=>setName("")});}}>
            <label className="field">Account nickname<input required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
            <button className="btn" disabled={addAccount.isPending || !name.trim()}>Add account</button>
          </form>
          {accounts.data?.map(a=><div className="row sb" key={a.id}>{a.name}<button className="btn" aria-label={"Archive "+a.name} disabled={archive.isPending} onClick={()=>archive.mutate(a.id)}>Archive</button></div>)}
          {(accounts.error || addAccount.error || archive.error) && <p role="alert">{(accounts.error || addAccount.error || archive.error)?.message}</p>}
        </details></Card>
        <FinanceTransactions month={period.key} currency={currency} setCurrency={setCurrency} showNew={showNew} />
        <section className="s12 g finance-section finance-spending" id="spending" aria-label="Spending">
          <Card className="s5">
            <CardHead mono={period.label} title="Spending mix" />
            {summary.isError ? <ErrorBox error={summary.error} retry={() => void summary.refetch()} /> : !summary.data ? <Skeleton rows={3} /> : spend.length ?
              <Donut size={150} slices={spend.map((s, i) => ({ ...s, color: PALETTE[i % PALETTE.length] }))} center={money(spend.reduce((a, s) => a + s.value, 0), currency)} sub="spent" /> :
              <Empty title="No spending yet" hint="Expenses appear here." />}
          </Card>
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
