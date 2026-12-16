import { useId, useRef, useState } from "react";
import { ConfirmModal } from "./ui";
import { useUpdateHabitEntryNote } from "../hooks/data";

export function HabitEntryNote({ id, date, note = "", required = false }: {
  id: string;
  date: string;
  note?: string;
  required?: boolean;
}) {
  const editor = useUpdateHabitEntryNote();
  const fieldId = useId();
  const sending = useRef(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [saved, setSaved] = useState<{ before: string; after: string } | null>(null);
  const displayed = saved?.before === note ? saved.after : note;
  const saveNote = async (value: string) => {
    const result = await editor.mutateAsync({ id, date, note: value });
    setSaved({ before: note, after: result.item.note ?? "" });
  };
  if (draft === null) return <div className="habit-entry-comment">
    {displayed && <p className="sm" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{displayed}</p>}
    <div className="row wrap">
      <button className="btn sm ghost" type="button" aria-label={`${displayed ? "Edit" : "Add"} comment for ${date}`}
        onClick={() => { editor.reset(); setDraft(displayed); }}>{displayed ? "Edit comment" : "Add comment"}</button>
      {displayed && !required && <button className="btn sm ghost" type="button" aria-label={`Remove comment for ${date}`}
        onClick={() => { editor.reset(); setConfirmRemoval(true); }}>Remove comment</button>}
    </div>
    {confirmRemoval && !required && <ConfirmModal title="Remove this comment?"
      body="The check-in, its result, and its recorded value will stay."
      confirm="Remove comment" onClose={() => setConfirmRemoval(false)} onConfirm={() => saveNote("")} />}
  </div>;

  return <form className="habit-entry-comment" aria-label="Edit habit comment" aria-busy={editor.isPending}
    onSubmit={async event => {
      event.preventDefault();
      if (sending.current || (required && !draft.trim())) return;
      sending.current = true;
      try {
        await saveNote(draft.trim());
        setDraft(null);
      } catch { /* Keep the draft and show the mutation error below. */ }
      finally { sending.current = false; }
    }}>
    <div className="field"><label htmlFor={fieldId}>Comment</label>
      <textarea id={fieldId} autoFocus required={required} value={draft} disabled={editor.isPending} onChange={event => setDraft(event.target.value)} /></div>
    {editor.error && <p className="sm" role="alert">{editor.error.message}</p>}
    <div className="row wrap">
      <button className="btn sm pri" type="submit" disabled={editor.isPending || (required && !draft.trim())}>{editor.isPending ? "Saving…" : "Save comment"}</button>
      <button className="btn sm ghost" type="button" disabled={editor.isPending} onClick={() => { if (!sending.current) setDraft(null); }}>Cancel edit</button>
    </div>
  </form>;
}
