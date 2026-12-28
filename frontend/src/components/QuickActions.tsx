import { useState } from "react";
import { LockKeyhole } from "lucide-react";
import { Modal } from "./ui";
import "../styles/quick-actions.css";

// Keep the beta locked on every platform until voice actions are ready.
export default function QuickActions() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="btn wh quick-action-launch quick-action-locked" aria-haspopup="dialog" aria-expanded={open}
      aria-label="Quick actions (locked)" title="Voice actions under development" onClick={() => setOpen(true)}>
      <LockKeyhole className="ic" aria-hidden="true" />Quick actions
    </button>
    {open && <Modal title="Voice actions" className="quick-action-lock-dialog" onClose={() => setOpen(false)}>
      <section className="quick-action-lock-content">
        <span className="quick-action-lock-mark"><LockKeyhole size={28} aria-hidden="true" /></span>
        <div><span className="quick-action-lock-label">Under development</span>
          <p>Voice actions are temporarily locked. We’re working on a smoother, reliable experience.</p>
        </div>
        <button type="button" className="btn pri" onClick={() => setOpen(false)}>Got it</button>
      </section>
    </Modal>}
  </>;
}
