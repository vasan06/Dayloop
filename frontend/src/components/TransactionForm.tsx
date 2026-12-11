import { PaymentFields } from "./PaymentFields";
import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useRef, type FormEvent } from "react";
import { useCategories, useCreateTransaction, useUpiAccounts } from "../hooks/data";
import { isoDate } from "../lib/format";
import { Modal } from "./ui";
import "../styles/finance-dialogs.css";

export default function TransactionForm({ currency, onClose }: { currency: string; onClose: () => void }) {
  const [draft,setDraft,clear]=useWorkspaceState("transaction-form",{type:"expense",amount:"",description:"",category:"",date:isoDate(),payment:"cash",account:""});
  const accounts = useUpiAccounts();
  const method = draft.payment || "cash";
  const canPay = method !== "upi" || accounts.data?.some(account => account.id === draft.account);
  const type=draft.type;
  const set=(name:keyof typeof draft,value:string)=>setDraft(old=>({...old,[name]:value}));
  const inFlight = useRef(false);
  const close=()=>{clear();onClose();};
  const cancel=()=>{if (!inFlight.current) close();};
  const categories = useCategories();
  const create = useCreateTransaction();
  const choices = (categories.data ?? []).filter((category) => category.category_type === type);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !canPay) return;
    inFlight.current = true;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("category") ?? "").trim();
    const existing = choices.find((category) => category.name.toLowerCase() === name.toLowerCase());
    create.mutate({
      transaction_type: type,
      currency, payment_method: method, ...(method === "upi" ? {upi_account_id:draft.account,upi_account_name:accounts.data?.find(a=>a.id===draft.account)?.name} : {}),
      amount: form.get("amount"),
      transaction_date: form.get("date"),
      description: form.get("description"),
      ...(existing ? { category_id: existing.id } : { category_name: name }),
    }, { onSuccess: close, onSettled: () => { inFlight.current = false; } });
  }

  return <Modal className="finance-entry-modal" title="Add transaction" onClose={cancel}>
    <form className="finance-entry-form" onSubmit={submit}>
      <section className="finance-form-section" aria-label="Transaction details">
      <h3>Transaction details</h3>
      <div className="finance-form-grid">
        <label className="field">Type
          <select value={type} onChange={(event) => set("type",event.target.value)}>
            <option value="expense">Expense</option><option value="income">Income</option>
          </select>
        </label>
        <label className="field">Amount ({currency})
          <input name="amount" value={draft.amount} onChange={e=>set("amount",e.target.value)} type="number" step="0.01" min="0.01" max="999999999999.99" required />
        </label>
      </div>
      <label className="field">Description<input name="description" value={draft.description} onChange={e=>set("description",e.target.value)} maxLength={240} /></label>
      <div className="finance-form-grid">
        <label className="field">Category
          <input name="category" value={draft.category} onChange={e=>set("category",e.target.value)} key={type} list="transaction-categories" maxLength={80} placeholder="Choose or type a name" />
          <datalist id="transaction-categories">{choices.map((item) => <option key={item.id} value={item.name} />)}</datalist>
        </label>
        <label className="field">Date<input name="date" value={draft.date} onChange={e=>set("date",e.target.value)} type="date" required /></label>
      </div>
      </section>
      <section className="finance-form-section" aria-label="Payment">
        <h3>Payment</h3>
        <PaymentFields method={method} account={draft.account} onMethod={v=>set("payment",v)} onAccount={v=>set("account",v)}/>
      </section>
      {create.error && <p role="alert" className="err">{create.error.message}</p>}
      <div className="finance-form-footer">
        <button type="button" className="btn ghost" onClick={cancel} disabled={create.isPending}>Cancel</button>
        <button className="btn pri" disabled={create.isPending || !canPay}>Save transaction</button>
      </div>
    </form>
  </Modal>;
}
