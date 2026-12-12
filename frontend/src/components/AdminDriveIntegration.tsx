import { useState } from "react";
import { ArrowUpRight, Cloud, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";

const settings = [
  ["DAYLOOP_DRIVE_CLIENT_ID", "The ID of your Google OAuth Web application client."],
  ["DAYLOOP_DRIVE_CLIENT_SECRET", "The secret for that same OAuth client."],
  ["DAYLOOP_DRIVE_REDIRECT_URI", "The exact public HTTPS callback registered on that OAuth client."],
  ["DAYLOOP_DRIVE_ENCRYPTION_KEY", "A stable Fernet key kept in your server’s secret manager."],
] as const;

type CheckState = "configured" | "missing" | "invalid";
export type DriveReadiness = {
  status: "setup_required" | "ready_for_consent";
  checks: Array<{name:string;status:CheckState}>;
};

export default function AdminDriveIntegration({fetchStatus}: {fetchStatus: (signal?: AbortSignal) => Promise<DriveReadiness>}) {
  const result = useQuery({
    queryKey: ["admin","integrations","drive"],
    queryFn: ({signal}) => fetchStatus(signal),
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const [expanded, setExpanded] = useState(false);
  const current = result.isError ? undefined : result.data;
  const states = new Map(current?.checks.map(check => [check.name, check.status]));
  const ready = current?.status === "ready_for_consent";

  return <section className="admin-integration" aria-labelledby="admin-drive-heading">
    <div className="admin-integration-head">
      <span className="admin-feature-icon" aria-hidden="true"><Cloud /></span>
      <div>
        <p className="admin-eyebrow">Workspace integration</p>
        <h2 id="admin-drive-heading">Google Drive</h2>
        <p>Use Drive for original files and attachments in Tasks and Notes. Each user connects their own account.</p>
      </div>
    </div>
    <div className="admin-integration-state">
      <span className={`admin-status ${ready ? "active" : current ? "needs-setup" : "owner"}`} role="status">
        {ready ? "Ready for Google consent" : current ? "Server setup required" : result.isFetching ? "Checking setup…" : "Not checked"}
      </span>
      <button type="button" className="admin-refresh" disabled={result.isFetching} onClick={() => void result.refetch()}>
        <RefreshCw aria-hidden="true" /> Check setup again
      </button>
    </div>
    {result.isError && <p role="alert" className="err">Could not check Drive setup. Check your connection and try again.</p>}
    <p className="admin-integration-note">{ready
      ? "The API settings pass local checks. Connect an account to test Google consent; this status does not verify Google’s client or callback registration."
      : "Add the missing or invalid settings to the DayLoop API service. Never put secrets in the web app, Android app, or this page."}</p>
    <div className="admin-checklist" aria-label="Drive server settings">{settings.map(([name, description]) => {
      const state = states.get(name);
      return <div className="admin-checklist-row" key={name}>
        <div><code>{name}</code><small>{description}</small></div>
        <span className={`admin-status ${state === "configured" ? "active" : state === "invalid" ? "disabled" : state === "missing" ? "needs-setup" : "owner"}`}>
          {state === "configured" ? "Set" : state === "invalid" ? "Invalid" : state === "missing" ? "Missing" : "Unknown"}
        </span>
      </div>;
    })}</div>
    <button className="admin-refresh" aria-controls="drive-admin-setup-steps" aria-expanded={expanded} type="button" onClick={() => setExpanded(value => !value)}>
      {expanded ? "Hide setup steps" : "Show setup steps"}
    </button>
    {expanded && <div className="admin-setup-steps" id="drive-admin-setup-steps">
      <ol>
        <li>In Google Cloud, enable the Drive API and configure the consent screen. Keep access limited to <code>drive.file</code>.</li>
        <li>Create a Web application OAuth client. Register your public DayLoop API origin followed by <code>/api/v1/drive/callback</code> exactly.</li>
        <li>In the DayLoop API host’s Environment settings, add the four settings above. Generate the server encryption key with Python’s <code>Fernet.generate_key()</code> and keep that key stable.</li>
        <li>Redeploy the API and select <strong>Check setup again</strong>. When ready, test consent with an authorized Google account.</li>
      </ol>
      <a className="admin-guide-link" href="https://developers.google.com/identity/protocols/oauth2/web-server" target="_blank" rel="noreferrer">Google OAuth setup guide <ArrowUpRight aria-hidden="true" /></a>
    </div>}
    {ready && <Link className="admin-primary" to="/notes">Open Notes → Media Library</Link>}
  </section>;
}
