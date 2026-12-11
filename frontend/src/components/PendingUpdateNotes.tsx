import { ArrowDownToLine, ArrowRight, CircleAlert, Download, ListChecks } from "lucide-react";
import "../styles/release-info.css";

type UpdateDetails = {
  notes: string;
  installed: string;
  next: string;
  required?: boolean;
  phase: string;
  progress: number | null;
  error: string;
  busy: boolean;
  ready: boolean;
  onUpdate: () => void;
};

export default function PendingUpdateNotes({
  notes, installed, next, required, phase, progress, error, busy, ready, onUpdate,
}: UpdateDetails) {
  const lines = notes.split(/\r?\n/).map(line => line.trim().replace(/^[-*]\s+/, "")).filter(Boolean);
  return <section className="release-entry pending-update" aria-label="DayLoop update">
    <header className="pending-update-heading">
      <div className="pending-update-icon"><ArrowDownToLine size={20} aria-hidden="true"/></div>
      <div>
        <h3>{required ? "Update required" : "Update available"}</h3>
        <p>{required ? "Install this update to continue. An in-place update keeps your workspace." : "See what’s changing before you install."}</p>
      </div>
    </header>
    <div className="pending-update-versions">
      <div><span>Installed</span><b>v{installed}</b></div>
      <ArrowRight size={16} aria-hidden="true"/>
      <div><span>{required ? "Required" : "Available"}</span><b>v{next}</b></div>
    </div>
    <div className="pending-update-body">
      <h4><ListChecks size={16} aria-hidden="true"/> What’s included</h4>
      <ul className="release-changes pending-update-notes" aria-label="New features">
        {(lines.length ? lines : ["A new version is available."]).map((line,index) => {
          const colon = line.indexOf(": ");
          const hasLabel = colon > 0 && colon <= 30 && /^[a-z][\w &/’-]*$/i.test(line.slice(0, colon));
          return <li key={index}><span aria-hidden="true"/><div>
            {hasLabel ? <><strong>{line.slice(0, colon)}</strong>{line.slice(colon + 2)}</> : line}
          </div></li>;
        })}
      </ul>
    </div>
    <footer className="pending-update-footer">
      {phase && <div className="pending-update-status" role="status"><span>{phase}</span>{phase === "Downloading" && progress !== null && <span>{progress}%</span>}</div>}
      {phase === "Downloading" && <progress max={100} value={progress ?? undefined} aria-label="Download progress"/>}
      {error && <p className="pending-update-error" role="alert"><CircleAlert size={16} aria-hidden="true"/>{error}</p>}
      <button className="btn pri logo-update-action" disabled={busy} onClick={onUpdate}>
        <Download size={16} aria-hidden="true"/>{busy ? phase + "…" : ready ? "Install" : phase === "Failed" ? "Retry" : "Update"}
      </button>
    </footer>
  </section>;
}
