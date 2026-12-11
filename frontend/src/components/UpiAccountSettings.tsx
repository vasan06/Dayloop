import { useState } from "react";
import { useAddUpiAccount, useArchiveUpiAccount, useUpiAccounts } from "../hooks/data";
import { Card, CardHead, Modal } from "./ui";
import "../styles/payment-fields.css";
import "../styles/finance-dialogs.css";

export default function UpiAccountSettings() {
  const accounts = useUpiAccounts();
  const add = useAddUpiAccount();
  const archive = useArchiveUpiAccount();
  const [open,setOpen] = useState(false);
  const [nickname, setNickname] = useState("");
  const busy = add.isPending || archive.isPending;
  const error = accounts.error || archive.error;

  return <section id="upi-accounts" className="settings-upi" aria-label="UPI accounts">
    <Card>
      <CardHead title="UPI accounts" />
      <p className="mute sm">Use nicknames for the accounts you use to pay. No UPI ID or PIN is needed.</p>
      <button type="button" className="btn pri" disabled={busy} onClick={() => {add.reset(); setOpen(true);}}>Add account</button>
      {open && <Modal className="finance-entry-modal upi-create-modal" title="Add UPI account" onClose={() => {if (!add.isPending) {setOpen(false);setNickname("");}}}>
      <form className="finance-entry-form" onSubmit={event => {
        event.preventDefault();
        if (busy || !nickname.trim()) return;
        archive.reset();
        add.mutate(nickname.trim(), {onSuccess: () => {setNickname("");setOpen(false);}});
      }}>
        <p className="mute">Choose a name you’ll recognise when recording a transaction.</p>
        <label className="field">Account nickname
          <input data-initial-focus value={nickname} onChange={event => setNickname(event.target.value)} maxLength={80} required placeholder="e.g. Everyday spending" />
        </label>
        {add.error && <p role="alert" className="err">{add.error.message}</p>}
        <div className="finance-form-footer">
          <button type="button" className="btn ghost" disabled={busy} onClick={() => {setOpen(false);setNickname("");}}>Cancel</button>
          <button className="btn pri" disabled={busy || !nickname.trim()}>Save account</button>
        </div>
      </form></Modal>}
      {accounts.isPending && <p role="status">Loading accounts…</p>}
      {accounts.data?.length === 0 && <p className="mute">No UPI accounts yet.</p>}
      {accounts.data?.length ? <ul className="upi-account-list">
        {accounts.data.map(account => <li key={account.id} className="row sb">
          <span>{account.name}</span>
          <button type="button" className="btn sm" aria-label={"Archive " + account.name} disabled={busy} onClick={() => {
            add.reset();
            archive.mutate(account.id);
          }}>Archive</button>
        </li>)}
      </ul> : null}
      {error && <p role="alert" className="err">{error.message}</p>}
    </Card>
  </section>;
}
