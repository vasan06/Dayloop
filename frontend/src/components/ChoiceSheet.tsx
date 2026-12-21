import { Check, ChevronDown } from "lucide-react";
import { Modal } from "./ui";
import "../styles/choice-sheet.css";

export function ChoiceTrigger({ label, value, compact, disabled, onClick }: {
  label: string; value: string; compact?: boolean; disabled?: boolean; onClick: () => void;
}) {
  return <button className={`choice-trigger ${compact ? "choice-trigger-compact" : ""}`} type="button"
    aria-label={`${label}: ${value}`} aria-haspopup="dialog" disabled={disabled} onClick={onClick}>
    <span>{!compact && <small>{label}</small>}<strong>{value}</strong></span><ChevronDown aria-hidden="true" />
  </button>;
}

export default function ChoiceSheet<T extends string>({ title, hint, options, value, onSelect, onClose, presentation = "sheet" }: {
  title: string; hint?: string; options: ReadonlyArray<{ key: T; label: string; detail?: number | string }>;
  presentation?: "sheet" | "popup"; value: T; onSelect: (value: T) => void; onClose: () => void;
}) {
  return <Modal title={title} className={presentation === "popup" ? "choice-sheet choice-popup" : "choice-sheet"} onClose={onClose}>
    {hint && <p className="choice-sheet-hint">{hint}</p>}
    <div className="choice-sheet-options" role="group" aria-label={title}>
      {options.map(option => <button type="button" className="choice-sheet-option" key={option.key} aria-pressed={value === option.key}
        data-initial-focus={value === option.key ? "" : undefined} onClick={() => onSelect(option.key)}>
        <span>{option.label}</span><span className="choice-sheet-detail">{option.detail}{value === option.key && <Check size={16} aria-hidden="true" />}</span>
      </button>)}
    </div>
  </Modal>;
}
