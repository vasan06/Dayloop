import { getApps, initializeApp } from "firebase/app";
import { browserLocalPersistence, browserSessionPersistence, getAuth, GoogleAuthProvider, inMemoryPersistence, setPersistence, signInWithCredential, signInWithEmailAndPassword, signInWithPopup, signOut, updateCurrentUser, type Auth, type User } from "firebase/auth";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { FirebaseAuthentication } from "@capacitor-firebase/authentication";
import { firebaseApp, firebaseAuth } from "./firebase";
import { isNativeMobile } from "./mobileData";

type SavedAccount = { uid: string; email: string; name: string };
const KEY = "dayloop:saved-accounts";
const storage = () => isNativeMobile ? localStorage : sessionStorage;
const plugin = registerPlugin<{ signIn(): Promise<{ idToken: string }> }>("DayLoopGoogleSignIn");
let changing = false;

export function savedAccounts(): SavedAccount[] {
  try {
    const value: unknown = JSON.parse(storage().getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter((x): x is SavedAccount =>
      x && typeof x.uid === "string" && x.uid.length > 0 && x.uid.length <= 128 &&
      typeof x.email === "string" && typeof x.name === "string") : [];
  } catch { return []; }
}
function writeAccounts(accounts: SavedAccount[]) {
  storage().setItem(KEY, JSON.stringify(accounts));
}
function namedAuth(name: string) {
  if (!firebaseApp) throw new Error("Firebase authentication is unavailable.");
  return getAuth(getApps().find(app => app.name === name) ?? initializeApp(firebaseApp.options, name));
}
const slot = (uid: string) => namedAuth("dayloop-account:" + encodeURIComponent(uid));
async function storeUser(user: User) {
  const account = slot(user.uid);
  await account.authStateReady();
  await setPersistence(account, isNativeMobile ? browserLocalPersistence : browserSessionPersistence);
  await updateCurrentUser(account, user);
  try {
    writeAccounts([...savedAccounts().filter(a => a.uid !== user.uid),
      { uid: user.uid, email: user.email ?? "", name: user.displayName ?? "" }]);
  } catch (error) {
    await signOut(account);
    throw error;
  }
}
export async function forgetAccount(uid: string) {
  if (!savedAccounts().some(a => a.uid === uid)) return;
  const account = slot(uid);
  await account.authStateReady();
  await signOut(account);
  writeAccounts(savedAccounts().filter(a => a.uid !== uid));
}
export async function nativeGoogleCredential() {
  const token = Capacitor.getPlatform() === "android"
    ? (await plugin.signIn()).idToken
    : (await FirebaseAuthentication.signInWithGoogle({ skipNativeAuth: true, useCredentialManager: false })).credential?.idToken;
  if (!token) throw new Error("Google did not return an ID token.");
  return GoogleAuthProvider.credential(token);
}
export async function googleCredential(auth: Auth) {
  if (import.meta.env.VITE_DAYLOOP_DESKTOP === "1") throw new Error("Google sign-in is not available in the Windows preview. Use email or the web app.");
  if (isNativeMobile) return signInWithCredential(auth, await nativeGoogleCredential());
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}
async function changeAccount(resolve: () => Promise<User>, beforeChange: () => Promise<void>) {
  if (changing) throw new Error("An account change is already in progress.");
  const auth = firebaseAuth;
  const previous = auth?.currentUser;
  if (!auth || !previous) throw new Error("Sign in before switching accounts.");
  changing = true;
  try {
    const target = await resolve();
    if (target.uid === previous.uid) return;
    // Validate the target before changing or storing the active session.
    await target.getIdToken(true);
    if (auth.currentUser !== previous) throw new Error("The active session changed. Try again.");
    await beforeChange();
    if (auth.currentUser !== previous) throw new Error("The active session changed. Try again.");
    await storeUser(previous);
    if (auth.currentUser !== previous) throw new Error("The active session changed. Try again.");
    await updateCurrentUser(auth, target);
    // The active account is now persisted by the primary Firebase SDK instance.
    // Avoid retaining a redundant saved session for it.
    await forgetAccount(target.uid).catch(() => {});
  } finally { changing = false; }
}
export function switchAccount(uid: string, beforeChange: () => Promise<void>) {
  return changeAccount(async () => {
    if (!savedAccounts().some(a => a.uid === uid)) throw new Error("This account is not saved.");
    const account = slot(uid);
    await account.authStateReady();
    const user = account.currentUser;
    if (!user || user.uid !== uid) {
      await forgetAccount(uid);
      throw new Error("That session expired. Add the account again.");
    }
    return user;
  }, beforeChange);
}
export async function addAccount(method: "google" | "email", email: string, password: string, beforeChange: () => Promise<void>) {
  // A temporary SDK instance authenticates the new account without signing the
  // current user out. Firebase, not application code, manages refresh tokens.
  let temp: Auth | undefined;
  await changeAccount(async () => {
    temp = namedAuth("dayloop-add-account");
    await temp.authStateReady();
    await setPersistence(temp, inMemoryPersistence);
    await signOut(temp);
    const result = method === "google" ? await googleCredential(temp) : await signInWithEmailAndPassword(temp, email.trim(), password);
    return result.user;
  }, beforeChange).finally(() => temp ? signOut(temp).catch(() => {}) : undefined);
}

/** Sign out every saved session without deleting any account or workspace. */
export async function signOutAllAccounts(beforeChange:()=>Promise<void>) {
  if(changing)throw new Error("An account change is already in progress.");
  if(!firebaseAuth?.currentUser)return;
  changing=true;
  try{
    await beforeChange();
    for(const account of savedAccounts())await forgetAccount(account.uid);
    await signOut(firebaseAuth);
  }finally{changing=false;}
}
