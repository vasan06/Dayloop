import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useMemo, useState } from "react";

import { FinancePager, useFinancePage } from "./FinancePager";
import EditTransactionForm from "./EditTransactionForm";
import { Check, Edit2, Plus, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import {
  Modal, Card,
  ConfirmModal,
  Empty,
  ErrorBox,
  CardHead,
  Skeleton,
} from "./ui";
import {
  useCategories,
  useBudgets,
  useAssignTransactions,
  useDeleteTransaction,
  useMonthlyTransactions,
  type FinanceDateRange,
} from "../hooks/data";
import { money, shortDate } from "../lib/format";
import type { Transaction } from "../lib/types";

type TabType = "all" | "income" | "expense";
const transactionTypes: ReadonlyArray<{ key: TabType; label: string }> = [
  { key: "all", label: "All types" },
  { key: "income", label: "Income" },
  { key: "expense", label: "Expenses" },
];

function FilterChoices<T extends string>({ label, options, value, onSelect, autoFocus = false }: {
  label: string; options: ReadonlyArray<{ key: T; label: string }>;
  value: T; onSelect: (value: T) => void; autoFocus?: boolean;
}) {
  return <fieldset className="finance-filter-options">
    <legend>{label}</legend>
    <div className="finance-filter-choices">
      {options.map(option => <button className="btn" key={option.key} type="button"
        aria-pressed={value === option.key} data-initial-focus={autoFocus && value === option.key ? "" : undefined}
        onClick={() => onSelect(option.key)}>
        <span>{option.label}</span>
        {value === option.key && <Check size={14} aria-hidden="true" />}
      </button>)}
    </div>
  </fieldset>;
}

export default function FinanceTransactions({ month, currency, setCurrency, showNew, range, rangePreset = "1", onRangeChange, onRangePresetChange }: {
  month: string; currency: string; setCurrency: (value: string) => void; showNew: () => void; range?: FinanceDateRange; rangePreset?: "1" | "3" | "6" | "12" | "custom"; onRangeChange?: (range: FinanceDateRange) => void; onRangePresetChange?: (preset: "1" | "3" | "6" | "12") => void;
}) {
  const [viewing, setViewing] = useState<Transaction | null>(null);
  const [filterDraft, setFilterDraft] = useState<{ type: TabType; category: string; mode: "category" | "date"; preset: "1" | "3" | "6" | "12" | "custom"; start: string; end: string } | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const txs = useMonthlyTransactions(month, range);
  const cats = useCategories();
  const budgets = useBudgets();
  const assign = useAssignTransactions();
  const deleteTx = useDeleteTransaction();

  const [tab, setTab] = useWorkspaceState<TabType>("tab", "all");
  const [selectedCat, setSelectedCat] = useWorkspaceState<string>("selectedCat", "all");
  const [searchQuery, setSearchQuery] = useWorkspaceState("searchQuery", "");
  const [deletingTx, setDeletingTx] = useState<Transaction | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [assignTarget, setAssignTarget] = useState("");
  const [assignType, setAssignType] = useState<"budget" | "category">("budget");

  const filterCount = Number(tab !== "all") + Number(selectedCat !== "all") + Number(rangePreset !== "1");
  const categories = cats.data ?? [];
  const allTxs = txs.data?.items ?? [];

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

  const page = useFinancePage(filtered, JSON.stringify([month, range?.start, range?.end, currency, tab, selectedCat, searchQuery]));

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
            <input type="search" placeholder="Search entries" value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)} aria-label="Search transactions" />
          </label>
          <button className="btn finance-filters-trigger" type="button" aria-haspopup="dialog"
            aria-label={filterCount ? `Filters: ${filterCount} active` : "Filters"}
            onClick={() => setFilterDraft({ type: tab, category: selectedCat, mode: "category", preset: rangePreset, start: range?.start ?? "", end: range?.end ?? "" })}>
            <SlidersHorizontal size={15} aria-hidden="true" />
            Filters{filterCount > 0 && <span className="finance-filter-count" aria-hidden="true">{filterCount}</span>}
          </button>
        </div>

        {txs.data?.isPartial && <p className="mute sm">Only cached or recent transactions are available. Connect and refresh to see the full month.</p>}
        {txs.isLoading ? (
          <Skeleton rows={6} />
        ) : txs.isError ? (
          <ErrorBox error={txs.error} retry={() => void txs.refetch()} />
        ) : filtered.length === 0 ? (
          <Empty
            title={allTxs.length ? "No matching transactions" : "No transactions recorded yet"}
            hint={
              allTxs.length
                ? "Try a different search or reset your filters."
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
            <div className="finance-table-frame">
            <table aria-label="Monthly transactions">
              <thead>
                <tr>
                  <th scope="col" className="finance-select"><input type="checkbox" aria-label="Select all transactions on this page" checked={page.rows.some(row => row.transaction_type === "expense") && page.rows.filter(row => row.transaction_type === "expense").every(row => selectedIds.includes(row.id))} onChange={event => { const selectable = page.rows.filter(row => row.transaction_type === "expense").map(row => row.id); setSelectedIds(event.target.checked ? [...new Set([...selectedIds, ...selectable])] : selectedIds.filter(id => !selectable.includes(id))); }} /></th>
                  <th scope="col" className="finance-date">Date</th>
                  <th scope="col" className="finance-description">Entry</th>
                  <th scope="col" className="finance-category">Category</th>
                  <th scope="col" className="finance-amount">Amount</th>
                </tr>
              </thead>
              <tbody>
                {page.rows.map((t, index) => {
                  const isIncome = t.transaction_type === "income";
                  const title = t.description || "Untitled entry";
                  const date = shortDate(t.transaction_date);
                  const [dateMonth, dateDay] = date.split(" ");
                  const repeatedDate = page.rows[index - 1]?.transaction_date === t.transaction_date;
                  return (
                    <tr key={t.id} onClick={event => {
                      event.currentTarget.querySelector("button")?.focus({preventScroll:true});
                      setViewing(t);
                    }}>
                      <td className="finance-select"><input type="checkbox" aria-label={`Select ${title}`} checked={selectedIds.includes(t.id)} disabled={t.transaction_type !== "expense"} onClick={event => event.stopPropagation()} onChange={event => setSelectedIds(event.target.checked ? [...selectedIds, t.id] : selectedIds.filter(id => id !== t.id))} /></td>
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
            </div>
            <FinancePager label="Transaction pages" {...page} />
            {selectedIds.length > 0 && <div className="finance-assignment row wrap" aria-label="Assign selected transactions">
              <span>{selectedIds.length} selected</span>
              <select className="btn" aria-label="Assignment type" value={assignType} onChange={event => { setAssignType(event.target.value as "budget" | "category"); setAssignTarget(""); }}><option value="budget">Budget</option><option value="category">Spending category</option></select>
              <select className="btn" aria-label="Assignment target" value={assignTarget} onChange={event => setAssignTarget(event.target.value)}>
                <option value="">Choose {assignType}</option>{assignType === "budget" ? (budgets.data ?? []).map(b => <option key={b.id} value={b.id}>{b.name}</option>) : categories.filter(category => category.category_type === "expense").map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
              <button className="btn pri sm" type="button" disabled={!assignTarget || assign.isPending} onClick={() => assign.mutate({ transaction_ids: selectedIds, target_type: assignType, target_id: assignTarget }, { onSuccess: () => { setSelectedIds([]); setAssignTarget(""); } })}>Assign</button>
              <button className="btn sm" type="button" onClick={() => setSelectedIds([])}>Clear</button>
              {assign.error && <span className="err" role="alert">Could not assign transactions.</span>}
            </div>}
          </div>
        )}
      </Card>

      {filterDraft && <Modal title="Filter transactions" className="finance-filter-dialog" onClose={() => setFilterDraft(null)}>
        <FilterChoices label="Filter by" options={[{ key: "category", label: "Category" }, { key: "date", label: "Date" }]} value={filterDraft.mode}
          onSelect={mode => setFilterDraft({ ...filterDraft, mode })} autoFocus />
        {filterDraft.mode === "date" ? <div className="finance-date-filter-options">
        <FilterChoices label="Date range" options={[{key:"1",label:"1 month"},{key:"3",label:"3 months"},{key:"6",label:"6 months"},{key:"12",label:"12 months"},{key:"custom",label:"Custom range"}]} value={filterDraft.preset} onSelect={preset => setFilterDraft({...filterDraft,preset})} />
        {filterDraft.preset === "custom" && <div className="row wrap"><label className="field">From<input type="date" value={filterDraft.start} onChange={event=>setFilterDraft({...filterDraft,start:event.target.value})}/></label><label className="field">To<input type="date" value={filterDraft.end} onChange={event=>setFilterDraft({...filterDraft,end:event.target.value})}/></label></div>}
        </div> : <>
        <FilterChoices label="Category" options={[
          { key: "all", label: "All categories" },
          ...categories.map(category => ({ key: category.id, label: category.name })),
        ]} value={filterDraft.category} onSelect={category => setFilterDraft({ ...filterDraft, category })} />
        </>}
        <div className="finance-filter-footer">
          <button className="btn ghost" type="button" onClick={() => { setTab("all"); setSelectedCat("all"); setFilterDraft({...filterDraft,type:"all",category:"all"}); }}>Reset</button>
          <button className="btn pri" type="button" onClick={() => {
            setTab(filterDraft.type); setSelectedCat(filterDraft.category);
            if (filterDraft.mode === "date") {
              if (filterDraft.preset === "custom" && filterDraft.start && filterDraft.end && filterDraft.start <= filterDraft.end) onRangeChange?.({start:filterDraft.start,end:filterDraft.end});
              else if (filterDraft.preset !== "custom") onRangePresetChange?.(filterDraft.preset);
            }
            setFilterDraft(null);
          }}>Apply filters</button>
        </div>
      </Modal>}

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
            setEditing(viewing); setViewing(null);
          }}><Edit2 size={15} aria-hidden="true"/> Edit transaction</button>
        </div>
      </Modal>}

      {editing && <EditTransactionForm transaction={editing} onClose={() => setEditing(null)} />}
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
