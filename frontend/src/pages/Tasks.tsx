import { TaskBadge, taskAppearance } from "../components/TaskBadge";
import { useWorkspaceState } from "../hooks/useWorkspaceState";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Edit2, Plus, Search, Trash2, CalendarClock, Layers3 } from "lucide-react";
import { Card, ConfirmModal, Empty, ErrorBox, FormModal, PageHead, Check22, Skeleton, confetti, type FieldDef } from "../components/ui";
import { useCreateTask, useDeleteTask, useProjects, useTasks, useUpdateTask } from "../hooks/data";
import { useCollectionCreate } from "../hooks/useCollectionCreate";
import { isOpen, isOverdue, isToday } from "../lib/derive";
import { isoDate, priorityLabel, shortDate, statusLabel } from "../lib/format";
import type { Task, TaskPriority, TaskStatus } from "../lib/types";

const taskOrder = (task: Task) => task.status === "completed" ? 2 : task.status === "cancelled" ? 1 : 0;

type Tab = "open" | "today" | "overdue" | "done" | "all";
const toInput = (iso: string | null) => (iso ? isoDate(new Date(iso)) : "");
const toIso = (date: string, time = "18:00") => (date ? new Date(`${date}T${time || "18:00"}:00`).toISOString() : null);

export default function Tasks() {
  const tasks = useTasks();
  const projects = useProjects();
  const create = useCreateTask();
  const update = useUpdateTask();
  const remove = useDeleteTask();
  const { isNew, closeNew, showNew, submit } = useCollectionCreate();
  const [tab, setTab] = useWorkspaceState<Tab>("tab", "all");
  const [q, setQ] = useWorkspaceState("q", "");
  const [project, setProject] = useWorkspaceState("project", "");
  const [editing, setEditing] = useWorkspaceState<Task | null>("editing", null);
  const [deleting, setDeleting] = useState<Task | null>(null);

  const all = (tasks.data ?? []).filter((t) => !t.parent_task_id);
  const counts = { open: all.filter(isOpen).length, today: all.filter(isToday).length, overdue: all.filter(isOverdue).length, done: all.filter((t) => t.status === "completed").length, all: all.length };
  const shown = all.filter((t) => {
    if (tab === "open" && !isOpen(t)) return false;
    if (tab === "today" && !isToday(t)) return false;
    if (tab === "overdue" && !isOverdue(t)) return false;
    if (tab === "done" && t.status !== "completed") return false;
    if (project && t.project_id !== project) return false;
    return !q || t.title.toLowerCase().includes(q.toLowerCase());
  }).sort((a, b) => taskOrder(a) - taskOrder(b) || Number(isOverdue(b))-Number(isOverdue(a)) || ["urgent","high","normal","low"].indexOf(a.priority)-["urgent","high","normal","low"].indexOf(b.priority) || (a.due_at ?? "9").localeCompare(b.due_at ?? "9"));

  function changeStatus(task: Task, status: TaskStatus) {
    if (update.isPending || task.status === status) return;
    update.mutate({ id: task.id, status }, {
      onSuccess: () => { if (status === "completed") confetti(); },
    });
  }

  const projectName = (id: string | null) => projects.data?.find((p) => p.id === id)?.name;
  const fields = (): FieldDef[] => [
    { name: "title", label: "Title", required: true, placeholder: "What needs doing?" },
    { name: "project_id", label: "Project", type: "select", options: [["", "No project"], ...(projects.data ?? []).map((p) => [p.id, p.name] as [string, string])], half: true },
    { name: "priority", label: "Priority", type: "select", options: Object.entries(priorityLabel), half: true },
    { name: "due", label: "Due date", type: "date", half: true },
    { name: "due_time", label: "Due time", type: "time", half: true },
    { name: "status", label: "Status", type: "select", options: Object.entries(statusLabel), half: true },
  ];
  const payload = (v: Record<string, string>) => ({ title: v.title.trim(), project_id: v.project_id || null, priority: v.priority as TaskPriority, status: v.status as TaskStatus, due_at: toIso(v.due, v.due_time) });

  return (
    <>
      <PageHead title="Tasks" sub={`${counts.open} open · ${counts.done} completed`}>
        <button className="btn pri" onClick={() => { create.reset(); showNew(); }}><Plus className="ic" />New task</button>
      </PageHead>
      <Card className="task-list-card">
        <div className="row wrap task-filter-bar" style={{ marginBottom: 12 }}>
          <div className="tabs" style={{ margin: 0 }}>{(["open", "today", "overdue", "done", "all"] as Tab[]).map((k) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{k[0].toUpperCase() + k.slice(1)} <span className="num">{counts[k]}</span></button>)}</div>
          <div className="task-filter-spacer" style={{ flex: 1 }} />
          <select className="btn" aria-label="Filter by project" value={project} onChange={(e) => setProject(e.target.value)}><option value="">All projects</option>{(projects.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <label className="search"><Search className="ic" /><input placeholder="Filter tasks" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter tasks" /></label>
        </div>
        {tasks.isLoading ? <Skeleton rows={5} /> : tasks.isError ? <ErrorBox error={tasks.error} retry={() => void tasks.refetch()} /> : shown.length === 0 ? (
          <Empty title={all.length ? "Nothing here" : "No tasks yet"} hint={all.length ? "Try another filter." : "Capture your first task — it takes two seconds."} />
        ) : <div className="task-collection">{shown.map((t) => {
          const appearance = taskAppearance(t);
          const projectLabel = projectName(t.project_id);
          return (
          <div key={t.id} data-task-id={t.id} data-priority={t.priority} data-task-status={t.status} data-task-appearance={appearance} className="li task-list-row task-priority-frame">
            <Check22 on={t.status === "completed"} label={`Toggle ${t.title}`} onClick={() => changeStatus(t, t.status === "completed" ? "not_started" : "completed")} />
            <div className="task-card-body">
              <TaskBadge appearance={appearance} />
              <Link to={`/tasks/${t.id}`} className="t lnk task-list-title"><b>{t.title}</b></Link>
              <div className="task-list-meta">
                {t.due_at && <span className={`pill task-due ${isOverdue(t) ? "is-overdue" : ""}`}><CalendarClock size={13} aria-hidden="true"/>{isOverdue(t) ? "Overdue · " : ""}{shortDate(t.due_at)}</span>}
                {projectLabel && <span className="task-card-project"><Layers3 size={13} aria-hidden="true"/>{projectLabel}</span>}
              </div>
            </div>
            <div className="task-list-actions"><select className="task-status-select" aria-label={`Status for ${t.title}`} value={t.status} disabled={update.isPending} onChange={(event) => changeStatus(t, event.target.value as TaskStatus)}>
              {Object.entries(statusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select><button className="iconbtn" style={{ width: 32, height: 32 }} aria-label={`Edit ${t.title}`} onClick={() => { update.reset(); setEditing(t); }}><Edit2 className="ic" style={{ width: 14, height: 14 }} /></button>
            <button className="iconbtn" style={{ width: 32, height: 32 }} aria-label={`Delete ${t.title}`} onClick={() => { remove.reset(); setDeleting(t); }}><Trash2 className="ic" style={{ width: 15, height: 15 }} /></button></div>
          </div>
        ); })}</div>}
      </Card>

      {isNew && <FormModal title="New task" fields={fields()} initial={{ priority: "normal", status: "not_started", project_id: project }} busy={create.isPending} error={create.error} onClose={closeNew} onSubmit={(v) => submit(() => create.mutateAsync(payload(v)), () => { if (v.status === "completed") confetti(); })} />}
      {editing && (
        <FormModal title="Edit task" submit="Save changes" fields={fields()} busy={update.isPending} error={update.error} onClose={() => setEditing(null)}
          initial={{ title: editing.title, project_id: editing.project_id ?? "", priority: editing.priority, status: editing.status, due: toInput(editing.due_at), due_time: editing.due_at ? new Date(editing.due_at).toTimeString().slice(0,5) : "" }}
          onSubmit={(v) => update.mutate({ id: editing.id, ...payload(v) }, { onSuccess: () => { if (editing.status !== "completed" && v.status === "completed") confetti(); setEditing(null); } })} />
      )}
      {deleting && <ConfirmModal title="Delete task?" body={`“${deleting.title}” and its subtasks will be removed.`} busy={remove.isPending} error={remove.error} onConfirm={() => remove.mutateAsync(deleting.id)} onClose={() => setDeleting(null)} />}
    </>
  );
}
