import { Zap, ChevronsUp, Minus, ChevronsDown, Check, X } from "lucide-react";
import { priorityLabel, statusLabel } from "../lib/format";
import type { Task } from "../lib/types";

const taskIdentity = {
  urgent: { label: priorityLabel.urgent, Badge: Zap },
  high: { label: priorityLabel.high, Badge: ChevronsUp },
  normal: { label: priorityLabel.normal, Badge: Minus },
  low: { label: priorityLabel.low, Badge: ChevronsDown },
  completed: { label: "Completed", Badge: Check },
  cancelled: { label: statusLabel.cancelled, Badge: X },
};

export function taskAppearance(task: Task) {
  return task.status === "completed" || task.status === "cancelled" ? task.status : task.priority;
}

export function TaskBadge({appearance}: {appearance:keyof typeof taskIdentity}) {
  const {label,Badge} = taskIdentity[appearance] ?? taskIdentity.normal;
  return <span className="task-card-badge" data-task-appearance={appearance}>
    <span className="task-badge-icon"><Badge size={13} aria-hidden="true"/></span>
    <span>{label}</span>
    {appearance==="urgent" && <i className="task-priority-dot" aria-hidden="true"/>}
  </span>;
}
