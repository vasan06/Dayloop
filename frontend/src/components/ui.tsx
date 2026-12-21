import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { lazy, Suspense, useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, CircleAlert, X } from "lucide-react";
import { createPortal } from "react-dom";
import type { ToastDetail } from "../lib/toast";
import "../styles/form-choices.css";
const ProjectBannerPicker = lazy(() => import("./ProjectAppearancePicker").then(m=>({default:m.ProjectBannerPicker})));
const ProjectIconPicker = lazy(() => import("./ProjectAppearancePicker").then(m=>({default:m.ProjectIconPicker})));

// Kept in the shared UI barrel so module pages can use the same reference progress treatment.
export { Progress } from "./charts";

export function Card({ tone, className = "", i = 0, children, ...rest }: {
  tone?: "butter" | "mint" | "sky" | "blush" | "lilac" | "acc"; className?: string; i?: number; children: ReactNode;
} & React.HTMLAttributes<HTMLElement>) {
  return <section {...rest} className={`card ${tone ? `tn-${tone}` : ""} ${className}`} style={{ "--i": i, ...rest.style } as CSSProperties}>{children}</section>;
}

export function CardHead({ title, mono, right }: { title?: string; mono?: string; right?: ReactNode }) {
  return <div className="hd"><div>{mono && <div className="mono">{mono}</div>}{title && <h2>{title}</h2>}</div>{right}</div>;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="seg" role="group" aria-label="Chart time range">{options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} className={v === value ? "on" : ""} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return <div className="ph"><div><h1>{title}</h1>{sub && <p className="mute">{sub}</p>}</div>{children && <div className="row wrap">{children}</div>}</div>;
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div role="status" aria-label="Loading" style={{ display: "grid", gap: 14 }}>{Array.from({ length: rows }, (_, i) => <div key={i} className="skel" style={{ width: `${90 - i * 14}%` }} />)}</div>;
}

export function Empty({ title, hint, action }: { title: string; hint: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <svg viewBox="0 0 130 90" aria-hidden="true"><rect x="10" y="18" width="110" height="62" rx="16" fill="var(--track)" /><circle cx="42" cy="46" r="10" fill="var(--t-butter)" /><rect x="60" y="38" width="46" height="7" rx="3.5" fill="var(--line)" /><rect x="60" y="52" width="30" height="7" rx="3.5" fill="var(--line)" /></svg>
      <h3>{title}</h3><p className="mute" style={{ margin: "4px 0 14px" }}>{hint}</p>{action}
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return <div className="err" role="alert"><div className="row"><CircleAlert className="ic" /><b>Something went wrong</b></div><p className="sm" style={{ margin: "6px 0 10px" }}>{error instanceof Error ? error.message : "Please try again."}</p>{retry && <button className="btn sm" onClick={retry}>Retry</button>}</div>;
}

export function Modal({ title, onClose, children, className = "" }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const app = document.getElementById("root");
    const wasInert = app?.inert ?? false;
    if (app) app.inert = true;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusable = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
    ) ?? []);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        ref.current?.focus();
      } else if (!ref.current?.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKey);
    const first = ref.current?.querySelector<HTMLElement>("[data-initial-focus]") ?? focusable()[0];
    first?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
      if (app) app.inert = wasInert;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div className="ov" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} tabIndex={-1}>
        <div className="row sb" style={{ marginBottom: 14 }}><h2 id={titleId} style={{ fontSize: 18 }}>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose} style={{ width: 34, height: 34 }}><X className="ic" /></button></div>
        {children}
      </div>
    </div>, document.body
  );
}

export type FieldDef = {
  name: string; label: string; type?: "text" | "number" | "date" | "time" | "datetime-local" | "textarea" | "select" | "banner" | "icon";
  visibleWhen?: (values: Record<string, string>) => boolean; section?: string;
  required?: boolean; options?: [string, string][]; placeholder?: string; half?: boolean; step?: string; min?: number | string; max?: number | string;
};

function useModalAction(busy?: boolean) {
  const locked = useRef(false);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<Error | null>(null);
  const pending = Boolean(busy || working);
  const available = () => !busy && !locked.current;
  function run(action: () => void | Promise<unknown>, success?: (asyncAction: boolean) => void) {
    if (!available()) return;
    locked.current = true;
    setFailure(null);
    const fail = (error: unknown) => setFailure(error instanceof Error ? error : new Error("Please try again."));
    try {
      const operation = action();
      if (operation && typeof operation.then === "function") {
        setWorking(true);
        void Promise.resolve(operation).then(() => success?.(true)).catch(fail).finally(() => {
          locked.current = false;
          setWorking(false);
        });
        return;
      }
      success?.(false);
    } catch (error) { fail(error); }
    // Callback-style mutation callers own pending state; guard duplicate synchronous submits, too.
    window.setTimeout(() => { locked.current = false; }, 0);
  }
  return { pending, failure, available, run };
}

/** Generic form modal: renders fields, collects values, submits as strings. */
export function FormModal({ title, fields, initial = {}, submit = "Save", busy, error, onSubmit, onClose }: {
  title: string; fields: FieldDef[]; initial?: Record<string, string>; submit?: string; busy?: boolean; error?: Error | null;
  onSubmit: (values: Record<string, string>) => void | Promise<unknown>; onClose: () => void;
}) {
  const draftKey = "form:"+title+":"+JSON.stringify(initial);
  const [values, setValues, clearDraft] = useWorkspaceState<Record<string, string>>(draftKey, () => Object.fromEntries(fields.map((f) => [f.name, initial[f.name] ?? ((f.type === "select" || f.type === "banner") ? f.options?.[0]?.[0] ?? "" : "")])));
  const path = useRef(window.location.pathname);
  const mounted = useRef(0);
  useEffect(()=>{const generation=++mounted.current;return()=>{queueMicrotask(()=>{if(mounted.current===generation&&window.location.pathname===path.current)clearDraft();});};},[]);
  const action = useModalAction(busy);
  const close = () => { if (action.available()) { clearDraft(); onClose(); } };
  const set = (name: string, v: string) => setValues((cur) => ({ ...cur, [name]: v }));
  const handle = (e: FormEvent) => { e.preventDefault(); action.run(() => onSubmit(values)); };
  const [openChoice, setOpenChoice] = useState<string | null>(null);
  const rows: FieldDef[][] = [];
  for (const f of fields.filter(field => !field.visibleWhen || field.visibleWhen(values))) {
    const last = rows[rows.length - 1];
    if (f.half && last && last.length === 1 && last[0].half && last[0].section === f.section) last.push(f);
    else rows.push([f]);
  }
  return (
    <Modal title={title} onClose={close}>
      <form onSubmit={handle} aria-busy={action.pending}>
        {rows.map((row, index) => (
          <div key={row[0].name}>
            {row[0].section && row[0].section !== rows[index - 1]?.[0].section && <h3 className="form-section-title">{row[0].section}</h3>}
            <div className={row.length > 1 ? "fr" : ""}>
            {row.map((f) => (
              <div className="field" key={f.name}>
                <label htmlFor={`f-${f.name}`}>{f.label}{f.required ? " *" : ""}</label>
                {f.type === "textarea" ? <textarea id={`f-${f.name}`} required={f.required} placeholder={f.placeholder} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />
                  : f.type === "select" ? <FormChoice id={`f-${f.name}`} label={f.label} value={values[f.name]} options={f.options ?? []}
                    open={openChoice === f.name} disabled={action.pending} onOpen={open => setOpenChoice(open ? f.name : null)}
                    onSelect={value => set(f.name, value)} />
                  : f.type === "banner" ? <Suspense fallback={<p role="status">Loading covers...</p>}><ProjectBannerPicker id={`f-${f.name}`} options={f.options ?? []} value={values[f.name]} onChange={v => set(f.name,v)} /></Suspense>
                  : f.type === "icon" ? <Suspense fallback={<p role="status">Loading icons...</p>}><ProjectIconPicker id={`f-${f.name}`} options={f.options ?? []} value={values[f.name]} onChange={v => set(f.name,v)} /></Suspense>
                  : <input id={`f-${f.name}`} type={f.type ?? "text"} required={f.required} placeholder={f.placeholder} step={f.step} min={f.min} max={f.max} value={values[f.name]} onChange={(e) => set(f.name, e.target.value)} />}
              </div>
            ))}
            </div>
          </div>
        ))}
        {(action.failure ?? error) && <p role="alert" className="sm">{(action.failure ?? error)?.message}</p>}
        <div className="row" style={{ justifyContent: "flex-end", marginTop: 6 }}>
          <button type="button" className="btn ghost" disabled={action.pending} onClick={close}>Cancel</button>
          <button className="btn pri" disabled={action.pending}>{action.pending ? "Saving…" : submit}</button>
        </div>
      </form>
    </Modal>
  );
}

function FormChoice({ id, label, value, options, open, disabled, onOpen, onSelect }: {
  id: string; label: string; value: string; options: [string, string][]; open: boolean; disabled: boolean;
  onOpen: (open: boolean) => void; onSelect: (value: string) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const optionId = useId();
  const current = options.find(option => option[0] === value)?.[1] ?? "Choose an option";
  const close = () => { onOpen(false); trigger.current?.focus({ preventScroll: true }); };
  return <div className="form-choice" onKeyDown={event => {
    if (event.key === "Escape" && open) { event.stopPropagation(); close(); }
  }}>
    <button id={id} type="button" className="form-choice-trigger" aria-label={`${label}: ${current}`}
      aria-expanded={open} aria-controls={optionId} disabled={disabled || options.length === 0}
      ref={trigger} onClick={() => onOpen(!open)}>
      <span>{current}</span><ChevronDown size={16} aria-hidden="true" />
    </button>
    <div id={optionId} className="form-choice-items" role="group" aria-label={`${label} options`} hidden={!open}>
      {open && options.map(([key, name]) => <button key={key} type="button" className="form-choice-option" aria-pressed={key === value}
        disabled={disabled} onClick={() => { onSelect(key); close(); }}>
        <span>{name}</span>{key === value && <Check size={15} aria-hidden="true" />}
      </button>)}
    </div>
  </div>;
}

export function ConfirmModal({ title, body, confirm = "Delete", onConfirm, onClose, busy, error }: {
  title: string; body: string; confirm?: string; onConfirm: () => void | Promise<unknown>; onClose: () => void; busy?: boolean; error?: Error | null;
}) {
  const action = useModalAction(busy);
  const close = () => { if (action.available()) onClose(); };
  return <Modal title={title} onClose={close}>
    <p className="mute" style={{ marginTop: 0 }}>{body}</p>
    {(action.failure ?? error) && <p role="alert" className="sm">{(action.failure ?? error)?.message}</p>}
    <div className="row" style={{ justifyContent: "flex-end" }} aria-busy={action.pending}>
      <button className="btn ghost" disabled={action.pending} onClick={close}>Cancel</button>
      <button type="button" className="btn bad" disabled={action.pending} onClick={() => action.run(onConfirm, (asyncAction) => {
        if (asyncAction || busy === undefined) onClose();
      })}>{action.pending ? "Saving…" : confirm}</button>
    </div>
  </Modal>;
}

export function Check22({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return <button className={`chk ${on ? "on" : ""}`} aria-label={label} aria-pressed={on} onClick={onClick}><Check className="ic" /></button>;
}

export function Toaster() {
  const [list, setList] = useState<(ToastDetail & { id: number })[]>([]);
  useEffect(() => {
    let n = 0;
    const on = (e: Event) => {
      const detail = (e as CustomEvent<ToastDetail>).detail;
      const id = ++n;
      setList((cur) => [...cur.slice(-2), { ...detail, id }]);
      window.setTimeout(() => setList((cur) => cur.filter((t) => t.id !== id)), 3200);
    };
    window.addEventListener("dl-toast", on);
    return () => window.removeEventListener("dl-toast", on);
  }, []);
  return createPortal(<div className="toast-stack" aria-live="polite">{list.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.kind === "ok" ? <Check className="ic" /> : <CircleAlert className="ic" />}{t.message}</div>)}</div>, document.body);
}

/** Delegated tooltips (data-tip) and card spotlight, mounted once. */
export function GlobalFx() {
  const tip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.("[data-tip]") as HTMLElement | null;
      const el = tip.current;
      if (el) {
        if (target) { el.textContent = target.getAttribute("data-tip"); el.style.left = `${e.clientX}px`; el.style.top = `${e.clientY}px`; el.style.opacity = "1"; }
        else el.style.opacity = "0";
      }
      const card = (e.target as HTMLElement | null)?.closest?.(".card") as HTMLElement | null;
      if (card) { const r = card.getBoundingClientRect(); card.style.setProperty("--mx", `${e.clientX - r.left}px`); card.style.setProperty("--my", `${e.clientY - r.top}px`); }
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, []);
  return <div className="tip" ref={tip} role="tooltip" />;
}

export function confetti(_origin?: HTMLElement | null) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const cx = window.innerWidth / 2;
  const startY = window.innerHeight + 34;
  const centerY = window.innerHeight * 0.48;
  const colors = ["var(--acc)", "var(--amber)", "var(--green)", "var(--rose)", "var(--violet)", "#fff"];
  const core = document.createElement("div");
  Object.assign(core.style, { position:"fixed", left:`${cx-28}px`, top:`${startY}px`, width:"56px", height:"56px", borderRadius:"50%", background:"var(--acc)", zIndex:"850", pointerEvents:"none", boxShadow:"0 0 40px color-mix(in srgb,var(--acc) 55%,transparent)" });
  document.body.appendChild(core);
  const launch = core.animate([
    { transform:"translateY(0) scale(.55)", opacity:.15 },
    { transform:`translateY(${centerY-startY}px) scale(1.2)`, opacity:1, offset:.72 },
    { transform:`translateY(${centerY-startY}px) scale(1.75)`, opacity:0 }
  ], { duration:760, easing:"cubic-bezier(.18,.85,.2,1)" });
  launch.onfinish = () => core.remove();
  window.setTimeout(() => {
    for (let i=0;i<72;i++) {
      const p=document.createElement("i");
      const angle=Math.random()*Math.PI*2, dist=110+Math.random()*210;
      const size=6+Math.random()*8;
      Object.assign(p.style,{position:"fixed",left:`${cx}px`,top:`${centerY}px`,width:`${size}px`,height:`${Math.max(4,size*.55)}px`,borderRadius:i%3===0?"50%":"3px",background:colors[i%colors.length],zIndex:"851",pointerEvents:"none"});
      document.body.appendChild(p);
      const anim=p.animate([
        {transform:"translate(0,0) rotate(0) scale(.4)",opacity:1},
        {transform:`translate(${Math.cos(angle)*dist}px,${Math.sin(angle)*dist + 100}px) rotate(${360+Math.random()*720}deg) scale(1)`,opacity:0}
      ],{duration:1100+Math.random()*900,easing:"cubic-bezier(.12,.75,.22,1)"});
      anim.onfinish=()=>p.remove();
    }
  },520);
}

export function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setValue(target); return; }
    let raf = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      setValue(target * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}
