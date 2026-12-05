import { useState } from "react";
import { EmailAuthProvider, GoogleAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, signOut, deleteUser } from "firebase/auth";
import { useQueryClient } from "@tanstack/react-query";
import { firebaseAuth } from "../lib/firebase";
import { nativeGoogleCredential, forgetAccount } from "../lib/accounts";
import { apiRequest, ApiRequestError } from "../lib/api";
import { clearAccountAlerts } from "../lib/notifications";
import { eraseMobileAccount, isNativeMobile } from "../lib/mobileData";
import { resetMobileWorkspace } from "../lib/mobileApi";
import { toast } from "../lib/toast";
import { Card, CardHead, Modal } from "./ui";

export default function AccountDeletion() {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const user = firebaseAuth?.currentUser;
  const google = user?.providerData.some(p => p.providerId === "google.com");
  const email = user?.providerData.some(p => p.providerId === "password");
  if (!user || !firebaseAuth) return null;
  const auth = firebaseAuth;

  async function remove(method: "google" | "password") {
    if (!user || busy || confirmation !== "DELETE") return;
    setBusy(true);
    setError("");
    let accepted = false;
    try {
      if (method === "google") {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        if (isNativeMobile) await reauthenticateWithCredential(user, await nativeGoogleCredential());
        else await reauthenticateWithPopup(user, provider);
      } else {
        if (!user.email) throw new Error("Email authentication is unavailable.");
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
      }
      await user.getIdToken(true);
      if (auth.currentUser?.uid !== user.uid) throw new Error("Account changed. Please try again.");
      await apiRequest<{ status: string }>("/profile/account-deletion", {
        method: "POST", body: JSON.stringify({ confirmation }),
      });
      accepted = true;
      // The server has erased the workspace and recorded the old UID.
      // Recent reauthentication allows self-service Firebase deletion without Admin credentials.
      let identityRemoved = false;
      try { await deleteUser(user); identityRemoved = true; } catch { /* Durable server cleanup remains queued. */ }

      await client.cancelQueries().catch(() => {});
      client.clear();
      resetMobileWorkspace();
      const cleanup = await Promise.allSettled([clearAccountAlerts(), forgetAccount(user.uid)]);
      const sessionCleanup = await Promise.allSettled([signOut(auth)]);
      const databaseCleanup = await Promise.allSettled([eraseMobileAccount(user.uid)]);
      if ([...cleanup, ...sessionCleanup, ...databaseCleanup].some(result => result.status === "rejected")) throw new Error("Device cleanup incomplete.");
      toast(identityRemoved ? "Account and sign-in deleted. You can register again." : "Workspace deleted. Sign-in cleanup is pending.", "ok");
    } catch (reason) {
      if (accepted) {
        if (auth.currentUser?.uid === user.uid) await signOut(auth).catch(() => {});
        toast("Account deletion accepted, but device cleanup was incomplete. Clear DayLoop app data on this device.", "error");
        return;
      }
      setError(reason instanceof ApiRequestError && reason.status === 503
        ? "Account deletion is temporarily unavailable. No data was deleted."
        : reason instanceof Error ? reason.message : "Could not confirm deletion.");
    } finally { setBusy(false); setPassword(""); }
  }
  return <Card className="s12">
    <CardHead title="Delete account" mono="DANGER ZONE" />
    <p className="mute sm">Permanently remove this DayLoop account, its workspace and sign-in. This cannot be undone.</p>
    <button className="btn ghost" onClick={() => { setConfirmation(""); setError(""); setOpen(true); }}>Delete my account</button>
    {open && <Modal title="Permanently delete account" onClose={() => { if (!busy) { setOpen(false); setPassword(""); } }}>
      <p>Delete <b>{user.email || user.displayName || "this account"}</b> and all its tasks, projects, habits, notes, finances and other records? Unsynced changes will also be lost. Other signed-in accounts are not deleted.</p>
      <div className="field"><label htmlFor="delete-confirmation">Type DELETE to confirm</label><input id="delete-confirmation" autoComplete="off" value={confirmation} onChange={e => setConfirmation(e.target.value)} disabled={busy}/></div>
      {email && <form onSubmit={e => { e.preventDefault(); void remove("password"); }}>
        <div className="field"><label htmlFor="delete-password">Confirm your password</label><input id="delete-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} disabled={busy} required /></div>
        <button className="btn" disabled={busy || confirmation !== "DELETE" || !password}>Verify and permanently delete</button>
      </form>}
      {google && <button className="btn" disabled={busy || confirmation !== "DELETE"} onClick={() => void remove("google")}>Verify Google account and delete</button>}
      {!google && !email && <p role="alert">This sign-in method cannot currently confirm deletion. Contact support.</p>}
      {busy && <p role="status">Verifying your identity and submitting deletion...</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>}
  </Card>;
}
