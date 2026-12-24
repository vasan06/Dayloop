import { CalendarClock, DatabaseBackup, FileLock2, HardDrive, ShieldCheck } from "lucide-react";
import "../styles/local-media.css";

/** This surface intentionally reports no live server state and performs no backup operations. */
export default function ServerBackupInfo() {
  return <section className="backup-server" aria-label="Weekly server backup">
    <header className="backup-heading">
      <span className="backup-icon"><DatabaseBackup aria-hidden="true"/></span>
      <div className="backup-title"><span className="backup-eyebrow">WORKSPACE RECOVERY</span><h3>Weekly server backup</h3></div>
      <span className="backup-status">Status not reported</span>
    </header>
    <p className="backup-description">The scheduled recovery snapshots protect server-side workspace records when configured by the operator. DayLoop cannot verify backup activation or the last successful snapshot from this screen.</p>
    <div className="backup-facts">
      <div><CalendarClock aria-hidden="true"/><span><small>Scheduled time, when enabled</small><b>Sunday, 03:30 IST</b></span></div>
      <div><FileLock2 aria-hidden="true"/><span><small>Storage</small><b>Private, encrypted snapshots</b></span></div>
      <div><ShieldCheck aria-hidden="true"/><span><small>Recovery</small><b>Staging-only restore</b></span></div>
    </div>
    <div className="backup-note"><HardDrive aria-hidden="true"/><span>Device-only originals and unsynced changes are not included. Use the local recovery tools below to keep your own copies.</span></div>
  </section>;
}
