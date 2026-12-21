import { useId, useRef, useState, type FormEvent } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, Eye, EyeOff, Trash2 } from "lucide-react";
import { ApiRequestError, apiRequest } from "../lib/api";
import { isoDate, money } from "../lib/format";
import { Card, ErrorBox, Modal, Skeleton } from "./ui";
import "../styles/savings-ledger.css";

type EntryKind = "deposit" | "withdrawal";
type Entry = { id: string; entry_type: EntryKind; amount: string; entry_date: string; note: string };
type LedgerPage = { balance: string; items: Entry[]; next_cursor: string | null };
type NewEntry = Entry & { currency: string };

const api = "/finance/savings-ledger";
const actionName = { deposit: "Deposit", withdrawal: "Withdrawal" };
const longDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function SavingsLedger({ currency }: { currency: string }) {
  const [shown, setShown] = useState(false);
  const contentId = useId();
  return <Card className="s12 savings-ledger" aria-label="Savings ledger">
    <div className="savings-ledger-head">
      <div><h2>Savings</h2><p className="mute">{shown ? "Separate from your everyday transactions." : "Balance and history hidden."}</p></div>
      <button className="btn savings-visibility" type="button" aria-expanded={shown} aria-controls={contentId}
        aria-label={shown ? "Hide savings" : "Show savings"} onClick={() => setShown(value => !value)}>
        {shown ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
        <span>{shown ? "Hide" : "Show"}</span>
      </button>
    </div>
    <div id={contentId} hidden={!shown}>{shown && <SavingsDetails currency={currency} />}</div>
  </Card>;
}

function SavingsDetails({ currency }: { currency: string }) {
  const key = ["savings-ledger", currency];
  const ledger = useInfiniteQuery({
    queryKey: key,
    gcTime: 0,
    staleTime: 0,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => apiRequest<LedgerPage>(api + "?" + new URLSearchParams({
      currency, ...(pageParam ? { cursor: pageParam } : {}),
    }), { cache: "no-store", signal }),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  });
  const [adding, setAdding] = useState<EntryKind | null>(null);
  const [removing, setRemoving] = useState<Entry | null>(null);
  const items = ledger.data?.pages.flatMap(page => page.items) ?? [];
  const refresh = () => { void ledger.refetch(); };
  return <div className="savings-details">
    {ledger.isPending ? <Skeleton rows={2} /> : !ledger.data ?
      <ErrorBox error={ledger.error} retry={refresh} /> : <>
        <div className="savings-balance">
          <span className="mono">Savings balance · {currency}</span>
          <strong>{money(ledger.data.pages[0].balance, currency)}</strong>
          <small className="mute">All dates</small>
        </div>
        <div className="savings-quick-actions">
          <button type="button" className="btn pri" onClick={() => setAdding("deposit")}><ArrowDownLeft size={17} aria-hidden="true" />Deposit</button>
          <button type="button" className="btn" onClick={() => setAdding("withdrawal")}><ArrowUpRight size={17} aria-hidden="true" />Withdrawal</button>
        </div>
        <h3>Savings history</h3>
        {items.length ? <ul className="savings-history" aria-label="Savings history">
          {items.map(entry => <li key={entry.id}>
            <div className="savings-history-name"><strong>{actionName[entry.entry_type]}</strong>
              {entry.note && <span>{entry.note}</span>}
              <time className="mute" dateTime={entry.entry_date}>{longDate.format(new Date(`${entry.entry_date}T12:00:00`))}</time>
            </div>
            <span className="savings-entry-amount">{entry.entry_type === "deposit" ? "+" : "−"}{money(entry.amount, currency)}</span>
            <button type="button" className="btn iconbtn savings-remove" aria-label={`Remove ${entry.entry_type}`} onClick={() => setRemoving(entry)}><Trash2 aria-hidden="true" size={16} /></button>
          </li>)}
        </ul> : <p className="savings-empty mute">No savings entries</p>}
        {ledger.error && <ErrorBox error={ledger.error} retry={ledger.isFetchNextPageError ? () => { void ledger.fetchNextPage(); } : refresh} />}
        {ledger.hasNextPage && <button type="button" className="btn savings-more" disabled={ledger.isFetching}
          onClick={() => void ledger.fetchNextPage()}>{ledger.isFetchingNextPage ? "Loading entries…" : "Load older entries"}</button>}
      </>}
    {adding && <AddSavingsEntry currency={currency} kind={adding} onClose={() => setAdding(null)} onSaved={refresh} />}
    {removing && <RemoveSavingsEntry id={removing.id} onClose={() => setRemoving(null)} onSaved={refresh} />}
  </div>;
}

function AddSavingsEntry({ currency, kind, onClose, onSaved }: {
  currency: string; kind: EntryKind; onClose: () => void; onSaved: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [uncertain, setUncertain] = useState(false);
  const flight = useRef(false);
  const lastAttempt = useRef<NewEntry | null>(null);
  const id = useId();
  const close = () => {
    if (flight.current) return;
    if (uncertain) onSaved();
    onClose();
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current) return;
    const form = new FormData(event.currentTarget);
    const payload = uncertain && lastAttempt.current ? lastAttempt.current : {
      id: crypto.randomUUID(), currency, entry_type: kind, amount: String(form.get("amount")),
      entry_date: String(form.get("date")), note: String(form.get("note") ?? "").trim(),
    };
    flight.current = true;
    lastAttempt.current = payload;
    setPending(true);
    setError(null);
    try {
      await apiRequest(api, { method: "POST", body: JSON.stringify(payload), cache: "no-store" });
      onSaved();
      onClose();
    } catch (error) {
      setError(error);
      // When transport or server health is uncertain, retry the identical operation.
      if (!(error instanceof ApiRequestError) || error.status === 0 || error.status >= 500) setUncertain(true);
    } finally {
      flight.current = false;
      setPending(false);
    }
  }

  return <Modal title={`Record ${kind}`} onClose={close} className="savings-dialog">
    <form onSubmit={submit} aria-busy={pending}>
      <fieldset disabled={pending || uncertain} className="savings-fields">
        <label className="field" htmlFor={id + "-amount"}>Amount ({currency})
          <input data-initial-focus name="amount" id={id + "-amount"} type="number" inputMode="decimal" min="0.01" step="0.01" max="999999999999.99" required placeholder="0.00" />
        </label>
        <label className="field" htmlFor={id + "-date"}>Date
          <input name="date" id={id + "-date"} type="date" defaultValue={isoDate()} required />
        </label>
        <label className="field savings-note" htmlFor={id + "-note"}>Note (optional)
          <input name="note" id={id + "-note"} maxLength={240} />
        </label>
      </fieldset>
      {Boolean(error) && <ErrorBox error={uncertain ? new Error("This save might have reached the server. Retry this entry, or close and check your savings history before adding it again.") : error} />}
      <div className="savings-dialog-actions">
        <button type="button" className="btn ghost" onClick={close} disabled={pending}>{uncertain ? "Close" : "Cancel"}</button>
        <button className="btn pri" type="submit" disabled={pending}>{pending ? "Saving…" : `Save ${kind}`}</button>
      </div>
    </form>
  </Modal>;
}

function RemoveSavingsEntry({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const flight = useRef(false);
  const close = () => { if (!flight.current) { onSaved(); onClose(); } };
  async function remove() {
    if (flight.current) return;
    flight.current = true;
    setError(null);
    setPending(true);
    try {
      await apiRequest(api + "/" + id, { method: "DELETE", cache: "no-store" });
      onSaved();
      onClose();
    } catch (error) {
      setError(error);
    } finally {
      flight.current = false;
      setPending(false);
    }
  }
  return <Modal title="Remove savings entry?" onClose={close} className="savings-dialog">
    <p className="mute">This updates your savings balance only. Your other transactions won’t change.</p>
    {Boolean(error) && <ErrorBox error={error} />}
    <div className="savings-dialog-actions">
      <button type="button" className="btn ghost" data-initial-focus onClick={close} disabled={pending}>Cancel</button>
      <button type="button" className="btn bad" onClick={() => void remove()} disabled={pending}>{pending ? "Removing…" : "Remove entry"}</button>
    </div>
  </Modal>;
}
