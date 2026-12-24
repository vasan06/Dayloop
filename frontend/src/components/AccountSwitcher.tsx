import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { UserRoundPlus, Users, LogOut, ShieldCheck } from "lucide-react";
import { addAccount, forgetAccount, savedAccounts, switchAccount, signOutAllAccounts } from "../lib/accounts";
import { firebaseAuth } from "../lib/firebase";
import { clearAccountAlerts } from "../lib/notifications";
import { flushNoteDrafts } from "../pages/Notes";
import { Card, CardHead, Modal } from "./ui";

export default function AccountSwitcher() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [saved, setSaved] = useState(savedAccounts);
  const [open, setOpen] = useState(false);
  const [step,setStep]=useState<"choice"|"signin">("choice");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const active = firebaseAuth?.currentUser;
  if (!active) return null;
  async function prepare() {
    await flushNoteDrafts(client);
    await clearAccountAlerts();
  }
  async function run(action: () => Promise<void>, navigateAfter = true) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
      setSaved(savedAccounts());
      setPassword("");
      setOpen(false);
      if (navigateAfter) navigate("/", { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change accounts.");
      setSaved(savedAccounts());
    } finally { setBusy(false); }
  }
  return <Card className="s12" id="accounts">
    <CardHead title="Switch accounts" mono="ON THIS DEVICE" />
    <p className="mute sm">Keep separate DayLoop workspaces without sharing their data. Add accounts only on a device you trust.</p>
    <div className="account-switch-list">
      <div className="account-switch-row"><Users className="ic" /><div><b>{active.displayName || active.email || "Current account"}</b><small>{active.email}</small></div><span className="pill ok">Current</span></div>
      {saved.filter(a => a.uid !== active.uid).map(account => <div className="account-switch-row" key={account.uid}>
        <button className="account-switch-target" disabled={busy} onClick={() => void run(() => switchAccount(account.uid, prepare))}><Users className="ic"/><span><b>{account.name || account.email || "Saved account"}</b><small>{account.email}</small></span></button>
        <button className="btn sm ghost" disabled={busy} onClick={() => void run(() => forgetAccount(account.uid), false)}>Remove</button>
      </div>)}
    </div>
    <button className="btn" disabled={busy} onClick={() => { setError(""); setStep("choice"); setOpen(true); }}><UserRoundPlus className="ic" />Add account</button>
    {!open && error && <p role="alert" className="err">{error}</p>}
    {open && <Modal title="Add another account" onClose={() => { if (!busy) { setOpen(false); setPassword(""); setError(""); } }}>
      {step==="choice"?<div className="account-add-options">
      <p className="mute">Choose how to sign in to a different DayLoop workspace.</p>
      <button className="account-add-option" disabled={busy} onClick={()=>setStep("signin")}><UserRoundPlus className="ic"/><span><b>Add another account</b><small>Keep your existing accounts and switch between them.</small></span></button>
      <button className="account-add-option" disabled={busy} onClick={()=>void run(()=>signOutAllAccounts(prepare))}><LogOut className="ic"/><span><b>Sign out of all accounts</b><small>End all saved sessions on this device. Your data stays intact.</small></span></button>
      </div>:<div className="account-add-options"><p className="mute sm"><ShieldCheck className="ic"/> Your current account stays signed in if the new sign-in is cancelled or fails.</p>
      {import.meta.env.VITE_DAYLOOP_DESKTOP !== "1" && <button className="btn" type="button" disabled={busy} onClick={() => void run(() => addAccount("google", "", "", prepare))}>Continue with Google</button>}
      <form onSubmit={e => { e.preventDefault(); void run(() => addAccount("email", email, password, prepare)); }}>
        <div className="field"><label htmlFor="switch-email">Email</label><input id="switch-email" type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></div>
        <div className="field"><label htmlFor="switch-password">Password</label><input id="switch-password" type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></div>
        <button className="btn pri" disabled={busy}>{busy ? "Signing in..." : "Add and switch"}</button>
      </form><button className="btn ghost" disabled={busy} onClick={()=>{setPassword("");setStep("choice");}}>Back</button></div>}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>}
  </Card>;
}
