import DayLoopMark from "./DayLoopMark";
import { useEffect, useId, useState } from "react";
import { useAndroidUpdate } from "./AndroidUpdate";
import { useWindowsUpdate } from "./WindowsUpdate";
import { ArrowUpRight, ChevronDown, ChevronLeft, ChevronRight, GitCommitHorizontal, History, Sparkles } from "lucide-react";
import { Modal } from "./ui";
import PendingUpdateNotes from "./PendingUpdateNotes";
import { Capacitor } from "@capacitor/core";
import androidRelease from "../../../release.json";
import desktopRelease from "../../../desktop/release.json";

// A web/Windows patch must not advertise a new Android package.
const release = Capacitor.isNativePlatform() ? androidRelease : {
  version: desktopRelease.version, build: desktopRelease.build,
  releases: [desktopRelease, ...desktopRelease.previous, ...androidRelease.releases.filter(entry => entry.version !== desktopRelease.version && !desktopRelease.previous.some(old => old.version === entry.version))],
};
import "../styles/release-info.css";

const PAGE_SIZE = 3;
const currentRelease = release.releases.find(entry => entry.version === release.version);

export function CurrentReleaseNotes() {
  return <section className="release-about" aria-labelledby="about-current-version">
    <div className="release-history-label"><History size={16} aria-hidden="true"/><h3 id="about-current-version">Current version · v{release.version}</h3></div>
    <p className="mute sm">Build {release.build}</p>
    {currentRelease && <ul className="release-changes">{currentRelease.changes.map(note =>
      <li key={note}><span aria-hidden="true"/>{note}</li>
    )}</ul>}
  </section>;
}

export default function ReleaseInfo({ compact = false, iconOnly = false, logo = false, brand = false }: { compact?: boolean; iconOnly?: boolean; logo?: boolean; brand?: boolean }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const pageCount = Math.ceil(release.releases.length / PAGE_SIZE);
  const currentPage = release.releases.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const instanceId = useId();
  const androidUpdater = useAndroidUpdate();
  const windowsUpdater = useWindowsUpdate();
  const updater = windowsUpdater ?? androidUpdater;
  const updateAvailable = Boolean(updater?.release);
  useEffect(() => { if (!windowsUpdater && logo && updater?.open && updater.release && !updater.mandatory) { setOpen(true); updater.setOpen(false); } }, [logo, windowsUpdater, updater?.open, updater?.mandatory, updater?.release]);
  const [expanded, setExpanded] = useState<string[]>([release.version]);
  return <>
    <div className={logo ? "release-logo-anchor" : "release-link-anchor"}>
    <button type="button" className={`release-trigger ${compact ? "release-trigger-compact" : ""} ${iconOnly ? "release-trigger-icon" : ""} ${logo ? "release-trigger-logo" : ""} ${brand ? "release-trigger-brand" : ""}`} title="Release notes" onClick={() => { setPage(0); setOpen(true); }} aria-expanded={open} aria-label={logo && updateAvailable ? "DayLoop logo, update available" : `DayLoop version ${release.version}, release history${updateAvailable ? ", update available" : ""}`}>
      {logo ? <><DayLoopMark className="release-logo-mark" />{updateAvailable && <span className="release-update-dot" aria-hidden="true" />}</> : iconOnly ? <History size={18} aria-hidden="true"/> : <GitCommitHorizontal size={15} className="release-trigger-symbol" aria-hidden="true"/>}<span className="release-trigger-label">{brand ? "dayloop" : `DayLoop v${release.version}`}</span><ArrowUpRight size={13} className="release-trigger-arrow" aria-hidden="true"/>
    </button>
    </div>
    {open && <Modal title="What's new in DayLoop" onClose={() => setOpen(false)} className="release-dialog">
      <div className="release-history">
    {updateAvailable && updater?.release && <PendingUpdateNotes
      platform={windowsUpdater ? "Windows" : "Android"} notes={updater.release.notes} installed={updater.currentVersion} next={updater.release.version_name}
      phase={updater.phase} progress={updater.progress} bytes={updater.bytes} error={updater.error}
      busy={updater.busy} ready={updater.ready} onUpdate={() => void updater.update()} /> }
        {!updateAvailable && <section className="release-hero">
          <div className="release-brand"><DayLoopMark className="release-logo-mark" size={32} /><span>DAYLOOP / RELEASE NOTES</span></div>
          <div className="release-version-line"><strong>v{release.version}</strong><Sparkles size={24} aria-hidden="true"/></div>
          <div className="release-meta"><span>Build {release.build}</span><span>{release.releases.find(item=>item.version===release.version)?.status ?? "Current build"}</span></div>
        </section>}
        {windowsUpdater && !updateAvailable && <section className="release-entry"><div className="release-entry-head"><span><b>Windows updates</b><small role="status">{windowsUpdater.status}</small></span><button type="button" className="btn sm" disabled={windowsUpdater.checking} onClick={()=>void windowsUpdater.checkForUpdates()}>{windowsUpdater.checking ? "Checking…" : "Check for updates"}</button></div><div className="release-manual-download"><a href="https://github.com/vasan06/Dayloop/releases" target="_blank" rel="noopener noreferrer">Manual Windows downloads <ArrowUpRight size={13} aria-hidden="true"/></a><small>Manual releases are not installed automatically.</small></div></section>}
        <div className="release-history-label"><History size={16}/><h3>Release history</h3></div>
        <div className="release-timeline">
          {currentPage.map(item=>{
            const current=item.version===release.version, active=expanded.includes(item.version);
            return <section className={`release-entry ${current?"release-entry-current":""}`} key={item.version}>
              <button className="release-entry-head" aria-expanded={active} aria-controls={`${instanceId}-release-notes-${item.version}`} onClick={()=>setExpanded(old=>active?old.filter(v=>v!==item.version):[...old,item.version])}>
                <span><b>Version {item.version}</b><small>{item.status}</small></span><ChevronDown size={17} className={active?"release-chevron-open":""}/>
              </button>
              {active&&<ul id={`${instanceId}-release-notes-${item.version}`} className="release-changes">{item.changes.map(change=><li key={change}><span aria-hidden="true"/>{change}</li>)}</ul>}
            </section>;
          })}
        </div>
        {pageCount > 1 && <nav className="release-pagination" aria-label="Release history pages">
          <button type="button" className="btn sm" aria-label="Previous release page" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={16} aria-hidden="true"/></button>
          <span aria-live="polite">Page {page + 1} of {pageCount}</span>
          <button type="button" className="btn sm" aria-label="Next release page" disabled={page + 1 >= pageCount} onClick={() => setPage(page + 1)}><ChevronRight size={16} aria-hidden="true"/></button>
        </nav>}
        <p className="release-footer">One workspace. Better with every loop.</p>
      </div>
    </Modal>}
  </>;
}
