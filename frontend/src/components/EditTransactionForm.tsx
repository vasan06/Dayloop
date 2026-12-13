import { useId, useRef, useState, type FormEvent } from "react";
import { useCategories, useEditTransaction, useUpiAccounts } from "../hooks/data";
import type { Transaction } from "../lib/types";
import { Modal } from "./ui";
import "./../styles/finance-dialogs.css";

export default function EditTransactionForm({ transaction, onClose }: { transaction: Transaction; onClose: () => void }) {
  const [kind, setKind] = useState(transaction.transaction_type);
  const [category, setCategory] = useState(transaction.category_id ?? "");
  const [payment, setPayment] = useState<"cash" | "upi" | "">(transaction.payment_method ?? "");
  const [account, setAccount] = useState(transaction.upi_account_id ?? "");
  const categories = useCategories();
  const accounts = useUpiAccounts();
  const update = useEditTransaction();
  const group = useId();
  const busy = useRef(false);
  const cancel = () => { if (!busy.current) onClose(); };
  const changedPayment = payment !== (transaction.payment_method ?? "") || account !== (transaction.upi_account_id ?? "");
  const canSave = !changedPayment || payment !== "upi" || !!accounts.data?.some(item => item.id === account);
  const choices = categories.data?.filter(item => item.category_type === kind) ?? [];
  const missingCategory = category && !choices.some(item => item.id === category);
  const missingAccount = account && !accounts.data?.some(item => item.id === account);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !canSave) return;
    busy.current = true;
    const form = new FormData(event.currentTarget);
    const fields = {
      transaction_type: kind,
      transaction_date: String(form.get("date")),
      description: String(form.get("description")),
      currency: String(form.get("currency")).toUpperCase(),
      amount: String(form.get("amount")),
    } satisfies Partial<Record<keyof Transaction, unknown>>;
    update.mutate({
      id: transaction.id,
      ...Object.fromEntries(Object.entries(fields).filter(([key, value]) => value !== String(transaction[key as keyof typeof fields]))),
      ...(category !== (transaction.category_id ?? "") ? { category_id: category || null } : {}),
      ...(changedPayment ? { payment_method: payment || null, upi_account_id: payment === "upi" ? account : null } : {}),
    }, { onSuccess: onClose, onSettled: () => { busy.current = false; } });
  }

  return <Modal className="finance-entry-modal" title="Edit transaction" onClose={cancel}>
    <form className="finance-entry-form" onSubmit={submit}>
      <label className="field">Description
        <input data-initial-focus name="description" defaultValue={transaction.description} maxLength={240} />
      </label>
      <div className="finance-form-grid">
        <label className="field">Amount
          <input name="amount" type="number" inputMode="decimal" min="0.01" max="999999999999.99" step="0.01" defaultValue={transaction.amount} required />
        </label>
        <label className="field">Currency
          <input name="currency" defaultValue={transaction.currency} autoCapitalize="characters" pattern="[A-Za-z]{3}" maxLength={3} required />
        </label>
      </div>
      <label className="field">Date
        <input name="date" type="date" defaultValue={transaction.transaction_date} required />
      </label>
      <fieldset className="finance-type-field">
        <legend>Transaction type</legend>
        <div className="finance-type-options">
          {(["expense", "income"] as const).map(value => <label key={value}>
            <input type="radio" name={group + "-type"} checked={kind === value} onChange={() => { setKind(value); setCategory(""); }} />
            <span>{value === "expense" ? "Expense" : "Income"}</span>
          </label>)}
        </div>
      </fieldset>
      <label className="field">Category
        <select value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">Uncategorised</option>
          {missingCategory && <option value={category}>Current category</option>}
          {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <div className="finance-form-grid finance-payment-section">
        <label className="field">Payment method
          <select value={payment} onChange={event => { setPayment(event.target.value as typeof payment); setAccount(""); }}>
            <option value="">Not set</option><option value="cash">Cash</option><option value="upi">UPI</option>
          </select>
        </label>
        {payment === "upi" && <label className="field">UPI account
          <select value={account} onChange={event => setAccount(event.target.value)} required>
            <option value="">Select an account</option>
            {missingAccount && <option value={account}>{transaction.upi_account_name || "Current account"}</option>}
            {accounts.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          {!account && accounts.data?.length === 0 && <small>Add an account in Settings → UPI accounts.</small>}
        </label>}
      </div>
      {update.error && <p className="err" role="alert">{update.error.message}</p>}
      <div className="finance-form-footer">
        <button type="button" className="btn ghost" disabled={update.isPending} onClick={cancel}>Cancel</button>
        <button className="btn pri" disabled={update.isPending || !canSave}>{update.isPending ? "Saving…" : "Save transaction"}</button>
      </div>
    </form>
  </Modal>;
}
