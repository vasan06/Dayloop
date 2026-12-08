import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { TablePagination, useTablePagination } from "./TablePagination";


import { useMemo, useState } from "react";

import { Plus, Search, Trash2 } from "lucide-react";
import {
  Card,
  ConfirmModal,
  Empty,
  ErrorBox,
  CardHead,
  Skeleton,
} from "./ui";
import {
  useCategories,
  useDeleteTransaction,
  useTransactions,
} from "../hooks/data";
import { money, shortDate } from "../lib/format";
import type { Transaction } from "../lib/types";

type TabType = "all" | "income" | "expense";

export default function FinanceTransactions({ month, currency, setCurrency, showNew }: {
  month: string; currency: string; setCurrency: (value: string) => void; showNew: () => void;
}) {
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

  const pagination = useTablePagination(filtered, JSON.stringify([month, currency, tab, selectedCat, searchQuery]));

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
          <><div className="tw">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 120 }}>Date</th>
                  <th>Description</th>
                  <th>Category</th>
                  <th style={{ textAlign: "right", width: 140 }}>Amount</th>
                  <th style={{ width: 50 }} />
                </tr>
              </thead>
              <tbody>
                {pagination.rows.map((t) => {
                  const isInc = t.transaction_type === "income";
                  const catName = catMap.get(t.category_id ?? "") ?? "Uncategorised";
                  return (
                    <tr key={t.id}>
                      <td className="mono sm" style={{ color: "var(--mute)" }}>
                        {shortDate(t.transaction_date + "T00:00:00")}
                      </td>
                      <td>
                        <b style={{ fontWeight: 500 }}>{t.description || "Untitled entry"}</b>
                      </td>
                      <td>
                        <span className={`pill ${isInc ? "ok" : ""}`}>{catName}</span>
                      </td>
                      <td
                        className="num"
                        style={{
                          textAlign: "right",
                          fontWeight: 600,
                          color: isInc ? "var(--green)" : "var(--ink)",
                        }}
                      >
                        {isInc ? "+" : "−"}
                        {money(t.amount, t.currency || "INR")}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <button
                          className="iconbtn"
                          style={{ width: 30, height: 30 }}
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
          </div><TablePagination {...pagination} /></>
        )}
      </Card>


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
