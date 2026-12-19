import { useState } from "react";
import { useSetUpiDeposit, useUpiPassbookAccounts, useUpiPassbook } from "../hooks/data";
import { money } from "../lib/format";
import { Card, CardHead, ErrorBox, FormModal, Skeleton } from "./ui";
import "../styles/finance-passbook.css";

export default function UpiPassbook({ month, monthLabel, currency }: { month: string; monthLabel: string; currency: string }) {
  const [account, setAccount] = useState("");
  const [editing, setEditing] = useState<{ month: string; currency: string; account: string; amount: string } | null>(null);
  const accounts = useUpiPassbookAccounts();
  const passbook = useUpiPassbook(month, currency, account);
  const save = useSetUpiDeposit();
  const data = passbook.data;
  const beforeStart = data && (!data.started_month || month < data.started_month);
  const overspent = data && Number(data.closing) < 0;

  return <Card className="s12 upi-passbook">
    <CardHead mono={monthLabel} title="UPI passbook" right={<label className="passbook-filter">
      <span>UPI account</span><select value={account} onChange={event => setAccount(event.target.value)}>
        <option value="">All accounts (pooled)</option>
        {(accounts.data ?? []).map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? " (archived)" : ""}</option>)}
      </select>
    </label>} />
    <p className="mute sm">Manual allocations and recorded UPI expenses. Not a bank balance.</p>
    {accounts.isError && <ErrorBox error={accounts.error} retry={() => void accounts.refetch()} />}
    {passbook.isError ? <ErrorBox error={passbook.error} retry={() => void passbook.refetch()} /> : !data ? <Skeleton rows={2} /> : <>
      {beforeStart ? <p className="mute sm">Start in this month by saving an allocation, even zero. Earlier spending won’t carry forward.</p> : <dl className="passbook-totals">
        <div><dt>Brought forward</dt><dd>{money(data.opening, currency)}</dd></div>
        <div><dt>Allocated this month</dt><dd>{money(data.deposit, currency)}</dd></div>
        <div><dt>UPI spent</dt><dd>{money(data.spending, currency)}</dd></div>
        <div data-deficit={Boolean(overspent)}><dt>{overspent ? "Deficit carried forward" : "Balance carried forward"}</dt><dd>{money(data.closing, currency)}</dd></div>
      </dl>}
      <button type="button" className="btn sm" onClick={() => {
        save.reset(); setEditing({ month, currency, account, amount: data.editable_deposit });
      }}>{beforeStart ? "Start passbook this month" : account ? "Edit account allocation" : "Edit general allocation"}</button>
      {!account && <p className="mute sm">The pooled view starts at the earliest allocation and counts all UPI spending after that. Each account view starts at its own first allocation. Allocate each amount only once.</p>}
    </>}
    {editing && <FormModal title={editing.account ? "Account allocation" : "General UPI allocation"}
      initial={{ amount: editing.amount }} fields={[{ name: "amount", label: `Monthly allocation (${editing.currency})`,
        type: "number", min: 0, step: "0.01", required: true }]}
      busy={save.isPending} error={save.error} onClose={() => { if (!save.isPending) setEditing(null); }}
      onSubmit={values => save.mutate({ ...editing, amount: values.amount }, { onSuccess: () => setEditing(null) })} />}
  </Card>;
}
