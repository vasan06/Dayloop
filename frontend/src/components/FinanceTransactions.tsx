import { useWorkspaceState } from "../hooks/useWorkspaceState";



import { useMemo, useState } from "react";

import { PaymentFields } from "./PaymentFields";
import { Edit2, Plus, Search, Trash2 } from "lucide-react";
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
      <Card className="s12 finance-section" id="transactions" aria-label="Transactions">
        <CardHead title="Transactions" right={currencies.length > 1 &&
          <select className="btn" aria-label="Transaction currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {currencies.map((code) => <option key={code}>{code}</option>)}
          </select>} />
        <div className="row wrap finance-transaction-filters" style={{ marginBottom: 14, gap: 10 }}>
          {/* Filter tabs */}
          <div className="tabs" style={{ margin: 0 }}>
            {(["all", "income", "expense"] as TabType[]).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tab === t}
                className={tab === t ? "on" : ""}
                onClick={() => setTab(t)}
              >
                {t === "all" ? "All" : t === "income" ? "Income" : "Expenses"}
              </button>
            ))}
          </div>

          {/* Category filter dropdown */}
          <select
            className="btn"
            value={selectedCat}
            onChange={(e) => setSelectedCat(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Search filter input */}
          <label className="search">
            <Search className="ic" />
            <input
              placeholder="Search description, category, amount…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Search transactions"
            />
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
            <table role="table" aria-label="Monthly transactions">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col">Date</th>
                  <th scope="col">Description</th>
                  <th scope="col">Category</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {filtered.map((t) => {
                  const isInc = t.transaction_type === "income";
                  const catName = catMap.get(t.category_id ?? "") ?? "Uncategorised";
                  return (
                    <tr key={t.id} role="row">
                      <td role="cell" className="finance-date mono sm" style={{ color: "var(--mute)" }}>
                        {shortDate(t.transaction_date + "T00:00:00")}
                      </td>
                      <td role="cell" className="finance-description">
                        <b style={{ fontWeight: 500 }}>{t.description || "Untitled entry"}</b>
                        {t.payment_method && <small>{t.payment_method === "cash" ? "Cash" : "UPI · " + (t.upi_account_name || "Account")}</small>}
                      </td>
                      <td role="cell" className="finance-category">
                        <span className={`pill ${isInc ? "ok" : ""}`}>{catName}</span>
                      </td>
                      <td
                        role="cell" className="finance-amount num"
                        style={{
                          textAlign: "right",
                          fontWeight: 600,
                          color: isInc ? "var(--green)" : "var(--ink)",
                        }}
                      >
                        {isInc ? "+" : "−"}
                        {money(t.amount, t.currency || "INR")}
                      </td>
                      <td role="cell" className="finance-actions">
                        <button className="iconbtn" aria-label={"Edit payment method for "+t.description} onClick={()=>{
                          update.reset();setEditing(t);setMethod(t.payment_method ?? "");setAccount(t.upi_account_id ?? "");
                        }}><Edit2 size={14}/></button>
                        <button
                          className="iconbtn"
                          aria-label={`Delete transaction ${t.description}`}
                          onClick={() => { deleteTx.reset(); setDeletingTx(t); }}
                        >
                          <Trash2 className="ic" style={{ width: 14, height: 14 }} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>


      {editing && <Modal title="Edit payment method" onClose={()=>{if (!update.isPending) setEditing(null);}}>
        <form onSubmit={e=>{e.preventDefault();
          if (update.isPending || (method === "upi" && !accounts.data?.some(item => item.id === account))) return;
          update.mutate({id:editing.id,payment_method:method,
          upi_account_id:method==="upi" ? account : null,
          upi_account_name:method==="upi" ? accounts.data?.find(a=>a.id===account)?.name ?? null : null
        },{onSuccess:()=>setEditing(null)});}}>
          <PaymentFields method={method} account={account} onMethod={setMethod} onAccount={setAccount}/>
          {update.error && <p role="alert">{update.error.message}</p>}
          <button className="btn pri" disabled={update.isPending || (method === "upi" && !accounts.data?.some(item => item.id === account))}>Save payment method</button>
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
