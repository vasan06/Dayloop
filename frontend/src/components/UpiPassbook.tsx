import { useId, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { useSetUpiDeposit, useUpiPassbookAccounts, useUpiPassbook } from "../hooks/data";
import { money } from "../lib/format";
import { Card, CardHead, ErrorBox, FormModal, Skeleton } from "./ui";
import { FinancePager, useFinancePage } from "./FinancePager";
import "../styles/finance-passbook.css";

type PassbookAccount = { id: string; name: string; archived: boolean };

function AccountPassbook({ item, month, currency, onOpen }: {
  item: PassbookAccount; month: string; currency: string; onOpen: (id: string) => void;
}) {
  const query = useUpiPassbook(month, currency, item.id);
  const data = query.data;
  const ready = data?.started_month && data.started_month <= month;
  return <li className="passbook-account">
    <button type="button" className="passbook-account-open" onClick={() => onOpen(item.id)}
      aria-label={item.name + (item.archived ? " (archived)" : "")}>
      <span className="passbook-account-name">
        <strong>{item.name}</strong>
        {item.archived && <small className="mute">Archived</small>}
      </span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>
    {query.isError ? <ErrorBox error={query.error} retry={() => void query.refetch()} />
      : !data ? <Skeleton rows={1} />
      : !ready ? <p className="mute sm">No allocation yet</p>
      : <dl className="passbook-account-values">
        <div><dt>UPI spent</dt><dd>{money(data.spending, currency)}</dd></div>
        <div><dt>{Number(data.closing) < 0 ? "Deficit" : "Balance carried forward"}</dt><dd>{money(data.closing, currency)}</dd></div>
      </dl>}
  </li>;
}

export default function UpiPassbook({ month, monthLabel, currency }: { month: string; monthLabel: string; currency: string }) {
  const [account, setAccount] = useState("");
  const [editing, setEditing] = useState<{ month: string; currency: string; account: string; amount: string } | null>(null);
  const accounts = useUpiPassbookAccounts();
  const accountPage = useFinancePage(accounts.data ?? [], JSON.stringify([month, currency]), 5);
  const breakdownId = useId();
  const scopeControl = useRef<HTMLSelectElement>(null);
  const openAccount = (id: string) => {
    scopeControl.current?.focus();
    setAccount(id);
  };
  const passbook = useUpiPassbook(month, currency, account);
  const save = useSetUpiDeposit();
  const data = passbook.data;
  const beforeStart = data && (!data.started_month || month < data.started_month);
  const overspent = data && Number(data.closing) < 0;
  const showGeneral = !passbook.isError && Boolean(Number(data?.editable_deposit));

  return <Card className="s12 upi-passbook">
    <CardHead mono={monthLabel} title="UPI passbook" right={<label className="passbook-filter">
      <span>UPI account</span><select ref={scopeControl} value={account} onChange={event => setAccount(event.target.value)}>
        <option value="">All accounts</option>
        {(accounts.data ?? []).map(item => <option key={item.id} value={item.id}>{item.name}{item.archived ? " (archived)" : ""}</option>)}
      </select>
    </label>} />
    <p className="mute sm">Track your budget and recorded UPI spending. This is not a bank balance.</p>
    {accounts.isError && <ErrorBox error={accounts.error} retry={() => void accounts.refetch()} />}
    {passbook.isError ? <ErrorBox error={passbook.error} retry={() => void passbook.refetch()} /> : !data ? <Skeleton rows={2} /> : <>
      {beforeStart ? <p className="mute sm">Set this month’s allocation to start. Earlier spending is not included.</p> : <dl className="passbook-totals">
        <div><dt>Brought forward</dt><dd>{money(data.opening, currency)}</dd></div>
        <div><dt>Allocated this month</dt><dd>{money(data.deposit, currency)}</dd></div>
        <div><dt>UPI spent</dt><dd>{money(data.spending, currency)}</dd></div>
        <div data-deficit={Boolean(overspent)}><dt>{overspent ? "Deficit carried forward" : "Balance carried forward"}</dt><dd>{money(data.closing, currency)}</dd></div>
      </dl>}
      <button type="button" className="btn sm" onClick={() => {
        save.reset(); setEditing({ month, currency, account, amount: data.editable_deposit });
      }}>{beforeStart ? "Start passbook this month" : account ? "Edit account allocation" : "Edit general allocation"}</button>
    </>}
    {!account && (accountPage.count > 0 || showGeneral) &&
      <section className="passbook-breakdown" aria-labelledby={breakdownId}>
        <h3 id={breakdownId}>Individual UPI ledgers</h3>
        {accountPage.count > 0 && <p className="mute sm">Each ledger starts with its own first allocation.</p>}
        {showGeneral && <p className="passbook-general">
          <span>General allocation this month</span><strong>{money(data?.editable_deposit, currency)}</strong>
        </p>}
        {accountPage.count > 0 && <>
          <ul className="passbook-account-list">
            {accountPage.rows.map(item => <AccountPassbook key={item.id} item={item}
              month={month} currency={currency} onOpen={openAccount} />)}
          </ul>
          <FinancePager label="UPI account pages" {...accountPage} />
        </>}
      </section>}
    {editing && <FormModal title={editing.account ? "Account allocation" : "General UPI allocation"}
      initial={{ amount: editing.amount }} fields={[{ name: "amount", label: `Monthly allocation (${editing.currency})`,
        type: "number", min: 0, step: "0.01", required: true }]}
      busy={save.isPending} error={save.error} onClose={() => { if (!save.isPending) setEditing(null); }}
      onSubmit={values => save.mutate({ ...editing, amount: values.amount }, { onSuccess: () => setEditing(null) })} />}
  </Card>;
}
