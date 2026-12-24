import { useEffect, useRef, useState } from "react";
import { AudioLines, LockKeyhole, Mic } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { parseQuickCommand } from "../lib/quickCommand";
import { Modal } from "./ui";
import "../styles/quick-actions.css";

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
}

function recognitionConstructor() {
  const scope = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

function isDesktopWebLocked() {
  return document.documentElement.dataset.webWorkspace === "true" &&
    window.matchMedia("(min-width: 901px)").matches;
}
export default function QuickActions({ onStreak }: { onStreak: () => void }) {
  const [open, setOpen] = useState(false);
  const [locked, setLocked] = useState(isDesktopWebLocked);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 901px)");
    const sync = () => setLocked(isDesktopWebLocked());
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const navigate = useNavigate();
  return <>
    <button type="button" className={"btn wh quick-action-launch" + (locked ? " quick-action-locked" : "")} aria-haspopup="dialog" aria-expanded={open}
      aria-label={locked ? "Quick actions (locked)" : "Quick actions"} title={locked ? "Voice actions under development" : "Quick actions"} onClick={() => setOpen(true)}>
      {locked ? <LockKeyhole className="ic" aria-hidden="true" /> : <AudioLines className="ic" aria-hidden="true" />}Quick actions
    </button>
    {open && (locked ? <Modal title="Voice actions" className="quick-action-lock-dialog" onClose={() => setOpen(false)}>
      <section className="quick-action-lock-content">
        <span className="quick-action-lock-mark"><LockKeyhole size={28} aria-hidden="true" /></span>
        <div><span className="quick-action-lock-label">Under development</span>
          <p>Voice actions are temporarily locked. We’re working on a smoother, reliable experience.</p>
        </div>
        <button type="button" className="btn pri" onClick={() => setOpen(false)}>Got it</button>
      </section>
    </Modal> : <QuickActionDialog close={() => setOpen(false)} onStreak={onStreak} navigate={navigate} />)}
  </>;
}

function QuickActionDialog({ close, onStreak, navigate }: {
  close: () => void;
  onStreak: () => void;
  navigate: ReturnType<typeof useNavigate>;
}) {
  const RecognitionAPI = recognitionConstructor();
  const active = useRef<Recognition | null>(null);
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [status, setStatus] = useState("");
  const command = parseQuickCommand(input);
  const stop = () => {
    const session = active.current;
    active.current = null;
    if (!session) return;
    session.onresult = session.onerror = session.onend = null;
    session.abort();
  };
  useEffect(() => stop, []);
  const listen = () => {
    if (!RecognitionAPI || active.current) return;
    setStatus("");
    const session = new RecognitionAPI();
    active.current = session;
    session.lang = navigator.language || "en-IN";
    session.continuous = false;
    session.interimResults = false;
    session.onresult = (event) => {
      if (active.current === session) setInput((event.results[0]?.[0]?.transcript ?? "").slice(0, 180));
    };
    session.onerror = () => {
      if (active.current !== session) return;
      active.current = null;
      setListening(false);
      setStatus("Voice input didn't work. You can type instead.");
    };
    session.onend = () => {
      if (active.current !== session) return;
      active.current = null;
      setListening(false);
    };
    try { setListening(true); session.start(); }
    catch { session.onerror(); }
  };
  return <Modal title="Quick actions" onClose={close}>
    <div className="quick-action-suggestions" role="group" aria-label="Example commands">
      {["Open Habits", "Show streak history", "Add task: Water plants"].map(example =>
        <button type="button" className="btn sm" key={example} disabled={listening}
          onClick={() => { setStatus(""); setInput(example); }}>{example}</button>
      )}
    </div>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (!command || listening) return;
      close();
      if (command.kind === "streak") onStreak();
      if (command.kind === "navigate") navigate(command.route);
      if (command.kind === "task") navigate("/tasks?new=1", {state:{quickTaskTitle:command.title}});
    }}>
      <label>Command <input type="text" value={input} onChange={(event) => setInput(event.target.value)} maxLength={180} /></label>
      <p className="sm mute" role="status">{status || (listening ? "Listening…" : command?.kind === "task" ? `Draft: ${command.title}` :
        command?.kind === "navigate" ? `Open ${command.label}` : command?.kind === "streak" ? "Open Streak History" : input.trim() ? "Command not recognized." : "")}</p>
      {RecognitionAPI ? <>
        <p className="sm mute">Voice is optional. Your browser or speech provider may process audio when you tap the mic. DayLoop does not record it.</p>
        <button type="button" className="btn" onClick={() => { if (listening) { stop(); setListening(false); } else listen(); }}>
          <Mic className="ic" aria-hidden="true" />{listening ? "Stop listening" : "Use microphone"}
        </button>
      </> : <p className="sm mute">Voice input is unavailable here. Type your command instead.</p>}
      {" "}
      <button type="submit" className="btn pri" disabled={!command || listening}>{command?.kind === "task" ? "Open task draft" : "Open"}</button>
    </form>
  </Modal>;
}
