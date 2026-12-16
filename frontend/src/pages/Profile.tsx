import IdentityAvatar, {AvatarEditor} from "../components/IdentityAvatar";
import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useLocation } from "react-router-dom";
import { useContext, useState } from "react";
import { sendPasswordResetEmail } from "firebase/auth";
import { CircleHelp, Contact, KeyRound, Save, ShieldCheck, Trash2, Users } from "lucide-react";
import { Card, CardHead, ErrorBox, PageHead, Skeleton } from "../components/ui";
import { useProfile, useSaveProfile } from "../hooks/data";
import { ReplayTour } from "../app/AuthGate";
import { firebaseAuth } from "../lib/firebase";
import { toast } from "../lib/toast";
import AccountSwitcher from "../components/AccountSwitcher";
import AccountDeletion from "../components/AccountDeletion";
import { PreferenceHeading, PreferencesMenu, type PreferenceItem } from "../components/PreferencesMenu";

const ROLES: [string, string][] = [["school_student", "School student"], ["student", "College / university student"], ["working", "Working professional"], ["freelancer", "Freelancer"], ["entrepreneur", "Entrepreneur"], ["organization", "Organization"], ["educator", "Educator"], ["other", "Other"]];

const PROFILE_GROUPS: { title:string; items:PreferenceItem[] }[] = [
  {title:"Your account",items:[
    {key:"details",label:"Personal information",description:"Name, profile illustration, and role",icon:Contact,tone:"blue"},
    {key:"security",label:"Account security",description:"Password reset and sign-in information",icon:ShieldCheck,tone:"mint"},
    {key:"accounts",label:"Switch accounts",description:"Accounts saved on this device",icon:Users,tone:"violet"},
  ]},
  {title:"Support and data",items:[
    {key:"tour",label:"Product tour",description:"Replay the DayLoop walkthrough",icon:CircleHelp,tone:"amber"},
    {key:"delete-account",label:"Delete account",description:"Manage permanent account removal",icon:Trash2,tone:"rose"},
  ]},
];

export default function Profile() {
  const profile = useProfile();
  const location = useLocation();
  const panel = PROFILE_GROUPS.flatMap(group=>group.items).find(item=>location.hash===("#"+item.key));
  const replayTour = useContext(ReplayTour);
  const save = useSaveProfile();
  const [draft, setDraft] = useWorkspaceState<{display_name:string;username:string;age:string;role:string}|null>("profile-draft", null);
  const p=profile.data;
  const f=draft??{display_name:p?.display_name??"",username:p?.username??"",age:p?.age?String(p.age):"",role:p?.role??"other"};
  const setF=setDraft;
  const [resetBusy, setResetBusy] = useState(false);


  const resetPassword = async () => {
    const email = profile.data?.email;
    if (!email || !firebaseAuth) {
      toast("Password reset is unavailable for this sign-in method.", "error");
      return;
    }
    setResetBusy(true);
    try {
      await sendPasswordResetEmail(firebaseAuth, email);
      toast("Password reset email sent. Check your inbox.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not send the reset email.", "error");
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <>
      {panel?<PreferenceHeading title={panel.label} description={panel.description} path="/profile" back="Profile"/>:
        <PageHead title="Profile" sub="Your account details and security" />}
      {!panel&&<><div className="profile-summary profile-menu-summary"><IdentityAvatar className="profile-summary-avatar"/><span><b>{p?.display_name||p?.username||"DayLoop user"}</b><small>{p?.email}</small></span></div>
        <PreferencesMenu label="Profile menu" path="/profile" groups={PROFILE_GROUPS}/></>}

      {panel&&(profile.isLoading ? <div className="g profile-page"><Card className="s7"><Skeleton rows={5} /></Card><Card className="s5"><Skeleton rows={3} /></Card></div> : profile.isError ? <ErrorBox error={profile.error} retry={() => void profile.refetch()} /> : <div className="profile-page preferences-panel">
        {panel.key==="details"&&<Card>
          <CardHead title="Personal information" />
          <div className="profile-summary"><IdentityAvatar className="profile-summary-avatar"/><span><b>{f.display_name||f.username||"DayLoop user"}</b><small>{profile.data?.email}</small></span></div>
          <AvatarEditor/>
          <form onSubmit={(e) => { e.preventDefault(); save.mutate({ ...f, age: Number(f.age) },{onSuccess:()=>setDraft(null)}); }}>
            <div className="field"><label htmlFor="profile-name">Display name</label><input id="profile-name" required maxLength={80} value={f.display_name} onChange={e=>setF({...f,display_name:e.target.value})}/></div>
            <div className="field"><label htmlFor="profile-username">Username</label><input id="profile-username" required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]{3,24}" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })} /></div>
            <div className="fr">
              <div className="field"><label htmlFor="profile-age">Age</label><input id="profile-age" type="number" min={13} max={120} required value={f.age} onChange={(e) => setF({ ...f, age: e.target.value })} /></div>
              <div className="field"><label htmlFor="profile-role">Role</label><select id="profile-role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            </div>
            <div className="field"><label htmlFor="profile-email">Email address</label><input id="profile-email" value={profile.data?.email ?? ""} disabled /></div>
            <button className="btn pri" disabled={save.isPending}><Save className="ic" />{save.isPending ? "Saving…" : "Save profile"}</button>
          </form>
        </Card>}
        {panel.key==="security"&&<Card>
          <CardHead title="Account security" />
          <div className="security-intro"><span className="security-icon"><ShieldCheck className="ic" /></span><div><b>Keep your account secure</b><p className="mute sm">Request a secure password reset link sent to your account email.</p></div></div>
          <div className="security-email">{profile.data?.email || "No email address available"}</div>
          <button className="btn" onClick={() => void resetPassword()} disabled={resetBusy || !profile.data?.email || !firebaseAuth}><KeyRound className="ic" />{resetBusy ? "Sending…" : "Send password reset link"}</button>
          {!firebaseAuth && <p className="mute sm">Password reset is managed by your current authentication provider.</p>}
        </Card>}
        {panel.key==="accounts"&&(firebaseAuth?.currentUser?<AccountSwitcher />:<Card><p className="mute">Sign in to manage saved accounts.</p></Card>)}
        {panel.key==="tour"&&<Card><p className="mute">Learn the main shortcuts and explore the workspace again.</p><button className="btn" onClick={replayTour}>Replay product tour</button></Card>}
        {panel.key==="delete-account"&&(firebaseAuth?.currentUser?<AccountDeletion />:<Card><p className="mute">Sign in to manage account deletion.</p></Card>)}
      </div>)}
    </>
  );
}
