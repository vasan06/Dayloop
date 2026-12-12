import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useId, useMemo, useRef, useState } from "react";

import { PaymentFields } from "./PaymentFields";
import { Edit2, Plus, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import {
  Modal, Card,
  ConfirmModal,
  Empty,
  ErrorBox,
  CardHead,
  Skeleton,
} from "./ui";
import {
  useEditPayment, useUpiAccounts, useCategories,
  useDeleteTransaction,
  useTransactions,
} from "../hooks/data";
import { money, shortDate } from "../lib/format";
import type { Transaction } from "../lib/types";

type TabType = "all" | "income" | "expense";

export default function FinanceTransactions({ month, currency, setCurrency, showNew }: {
  month: string; currency: string; setCurrency: (value: string) => void; showNew: () => void;
}) {
  const [viewing, setViewing] = useState<Transaction | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterId = useId();
  const updating = useRef(false);

  const [editing,setEditing] = useState<Transaction|null>(null);
  const [method,setMethod] = useState("");
  const [account,setAccount] = useState("");
  const update = useEditPayment();
  const accounts = useUpiAccounts();
  const txs = useTransactions(month);
  const cats = useCategories();
  const deleteTx = useDeleteTransaction();

  const [tab, setTab] = useWorkspaceState<TabType>("tab", "all");
  const [selectedCat, setSelectedCat] = useWorkspaceState<string>("selectedCat", "all");
  const [searchQuery, setSearchQuery] = useWorkspaceState("searchQuery", "");
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);

  const categories = cats.data ?? [];
  const allTxs = txs.data ?? [];

  const currencies = [...new Set(["INR", currency, ...allTxs.map((item) => item.currency)])].sort();

  const catMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.id, c.name);
    }
    return map;
  }, [categories]);

  // Filtered list
  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTxs
      .filter((t) => {
        if (t.currency !== currency) return false;
        if (tab !== "all" && t.transaction_type !== tab) return false;
        if (selectedCat !== "all" && t.category_id !== selectedCat) return false;
        if (q) {
          const catName = (catMap.get(t.category_id ?? "") ?? "").toLowerCase();
          const desc = (t.description ?? "").toLowerCase();
          const amt = String(t.amount);
          if (!desc.includes(q) && !catName.includes(q) && !amt.includes(q)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => (b.transaction_date ?? "").localeCompare(a.transaction_date ?? ""));
  }, [allTxs, currency, tab, selectedCat, searchQuery, catMap]);


  return (
    <>
      <Card className="s12 finance-section finance-ledger-card" id="transactions" aria-label="Transactions">
        <CardHead title="Transactions" right={currencies.length > 1 &&
          <select className="btn" aria-label="Transaction currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {currencies.map((code) => <option key={code}>{code}</option>)}
          </select>} />
        <div className="finance-transaction-filters">
          <label className="search">
            <Search className="ic" aria-hidden="true"/>
            <input type="search" placeholder="Find a transaction" value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)} aria-label="Search transactions" />
          </label>
          <button className="btn" type="button" aria-expanded={filtersOpen} aria-controls={filterId}
            onClick={() => setFiltersOpen(open => !open)}>
            <SlidersHorizontal size={15} aria-hidden="true"/>
            Filters{tab !== "all" || selectedCat !== "all" ? " •" : ""}
          </button>
        </div>
        <div id={filterId} className="finance-filter-panel" hidden={!filtersOpen}>
          <label>Type
            <select className="btn" aria-label="Filter by type" value={tab} onChange={e => setTab(e.target.value as TabType)}>
              <option value="all">All transactions</option><option value="income">Income</option><option value="expense">Expenses</option>
            </select>
          </label>
          <label>Category
            <select className="btn" value={selectedCat} onChange={e => setSelectedCat(e.target.value)} aria-label="Filter by category">
              <option value="all">All categories</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>

        {txs.isLoading ? (
          <Skeleton rows={6} />
        ) : txs.isError ? (
          <ErrorBox error={txs.error} retry={() => void txs.refetch()} />
        ) : filtered.length === 0 ? (
          <Empty
            title={allTxs.length ? "No matching transactions" : "No transactions recorded yet"}
            hint={
              allTxs.length
                ? "Try adjusting your search query or category filter."
                : "Record your first expense or income entry."
            }
            action={
              <button className="btn pri sm" onClick={showNew}>
                <Plus className="ic" style={{ width: 14, height: 14 }} />
                Add transaction
              </button>
            }
          />
        ) : (
          <div className="finance-table">
            <div className="finance-ledger-caption" aria-live="polite">{filtered.length} {filtered.length === 1 ? "entry" : "entries"}</div>
            <table aria-label="Monthly transactions">
              <thead>
                <tr>
                  <th scope="col" className="finance-date">Date</th>
                  <th scope="col" className="finance-description">Entry</th>
                  <th scope="col" className="finance-category">Category</th>
                  <th scope="col" className="finance-amount">Amount</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((t, index) => {
                  const isIncome = t.transaction_type === "income";
                  const title = t.description || "Untitled entry";
                  const date = shortDate(t.transaction_date);
                  const [dateMonth, dateDay] = date.split(" ");
                  const repeatedDate = filtered[index - 1]?.transaction_date === t.transaction_date;
                  return (
                    <tr key={t.id} onClick={event => {
                      event.currentTarget.querySelector("button")?.focus({preventScroll:true});
                      setViewing(t);
                    }}>
                      <td className="finance-date">
                        <time dateTime={t.transaction_date} aria-label={date}>
                          {repeatedDate ? <span className="finance-date-repeat" aria-hidden="true">·</span>
                            : <span aria-hidden="true"><b>{dateDay}</b>{dateMonth}</span>}
                        </time>
                      </td>
                      <td className="finance-description">
                        <button className="finance-entry-trigger" type="button" aria-haspopup="dialog">{title}</button>
                      </td>
                      <td className="finance-category">{catMap.get(t.category_id ?? "") ?? "Uncategorised"}</td>
                      <td className={`finance-amount num ${isIncome ? "finance-income" : ""}`}>
                        {isIncome ? "+" : "−"}{money(t.amount, t.currency || "INR")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="finance-ledger-hint">Tap an entry for payment details and actions.</p>
          </div>
        )}
      </Card>

      {viewing && <Modal title="Transaction details" className="finance-entry-modal finance-receipt" onClose={() => setViewing(null)}>
        <section className="finance-receipt-total" aria-label="Transaction amount">
          <div className="mono">Total amount</div>
          <strong className={`num ${viewing.transaction_type === "income" ? "finance-income" : ""}`}>{viewing.transaction_type === "income" ? "+" : "−"}{money(viewing.amount, viewing.currency)}</strong>
          <span className="pill">{viewing.transaction_type === "income" ? "Income" : "Expense"}</span>
        </section>
        <section className="finance-entry-summary" aria-label="Payment information">
          <div><span className="mono">Entry</span><b>{viewing.description || "Untitled entry"}</b></div>
          <div><span className="mono">Payment</span><b>{viewing.payment_method === "cash" ? "Cash" : viewing.payment_method === "upi" ? "UPI · " + (viewing.upi_account_name || "Account") : "Not set"}</b></div>
        </section>
        <h3 className="finance-receipt-subheading">Details</h3>
        <dl className="finance-entry-facts">
          <div><dt>Date</dt><dd><time dateTime={viewing.transaction_date}>{new Date(viewing.transaction_date + "T12:00:00").toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"})}</time></dd></div>
          <div><dt>Category</dt><dd>{catMap.get(viewing.category_id ?? "") ?? "Uncategorised"}</dd></div>
        </dl>
        <div className="finance-form-footer finance-entry-actions">
          <button type="button" className="btn ghost" onClick={() => {
            deleteTx.reset(); setDeletingTx(viewing); setViewing(null);
          }}><Trash2 size={15} aria-hidden="true"/> Delete</button>
          <button type="button" className="btn pri" onClick={() => {
            update.reset(); setEditing(viewing); setMethod(viewing.payment_method ?? "cash");
            setAccount(viewing.upi_account_id ?? ""); setViewing(null);
          }}><Edit2 size={15} aria-hidden="true"/> Edit payment</button>
        </div>
      </Modal>}

      {editing && <Modal title="Edit payment method" className="finance-entry-modal" onClose={()=>{if (!updating.current) setEditing(null);}}>
        <form className="finance-entry-form" onSubmit={e=>{e.preventDefault();
          if (updating.current || (method === "upi" && !accounts.data?.some(item => item.id === account))) return;
          updating.current = true;
          update.mutate({id:editing.id,payment_method:method,
          upi_account_id:method==="upi" ? account : null,
          upi_account_name:method==="upi" ? accounts.data?.find(a=>a.id===account)?.name ?? null : null
        },{onSuccess:()=>setEditing(null),onSettled:()=>{updating.current = false;}});}}>
          <div className="finance-edit-context">
            <strong>{editing.description || "Untitled entry"}</strong>
            <span>{money(editing.amount, editing.currency)} · {shortDate(editing.transaction_date + "T00:00:00")}</span>
          </div>
          <PaymentFields method={method} account={account} onMethod={setMethod} onAccount={setAccount}/>
          {update.error && <p className="err" role="alert">{update.error.message}</p>}
          <div className="finance-form-footer">
            <button type="button" className="btn ghost" disabled={update.isPending} onClick={()=>{if (!updating.current) setEditing(null);}}>Cancel</button>
            <button className="btn pri" disabled={update.isPending || (method === "upi" && !accounts.data?.some(item => item.id === account))}>{update.isPending ? "Saving…" : "Save payment method"}</button>
          </div>
        </form>
      </Modal>}
      {/* Delete Confirmation Modal */}
      {deletingTx && (
        <ConfirmModal
          title="Delete transaction?"
          body={`Remove ${money(deletingTx.amount, deletingTx.currency)} (${deletingTx.description || "transaction"}) from your records?`}
          confirm="Delete"
          busy={deleteTx.isPending}
          error={deleteTx.error}
          onConfirm={() => deleteTx.mutate(deletingTx.id, { onSuccess: () => setDeletingTx(null) })}
          onClose={() => setDeletingTx(null)}
        />
      )}
    </>
  );
}
