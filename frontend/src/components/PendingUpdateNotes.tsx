import "../styles/release-info.css";

export default function PendingUpdateNotes({ notes }: {notes: string}) {
  const lines = notes.split(/\r?\n/).map(line => line.trim().replace(/^[-*]\s+/, "")).filter(Boolean);
  return <ul className="release-changes pending-update-notes" aria-label="New features">
    {(lines.length ? lines : ["A new version is available."]).map((line,index) =>
      <li key={index}><span aria-hidden="true"/><div>{line}</div></li>)}
  </ul>;
}
