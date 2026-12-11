import { Zap, ChevronsUp, ChartNoAxesColumnIncreasing, Leaf, Check, X } from "lucide-react";
import { priorityLabel, statusLabel } from "../lib/format";
import type { Task } from "../lib/types";

const taskIdentity = {
  urgent: { label: priorityLabel.urgent, Badge: Zap },
  high: { label: priorityLabel.high, Badge: ChevronsUp },
  normal: { label: priorityLabel.normal, Badge: ChartNoAxesColumnIncreasing },
  low: { label: priorityLabel.low, Badge: Leaf },
  completed: { label: "Completed", Badge: Check },
  cancelled: { label: statusLabel.cancelled, Badge: X },
};

export function taskAppearance(task: Task) {
  return task.status === "completed" || task.status === "cancelled" ? task.status : task.priority;
}

export function TaskBadge({appearance}: {appearance:keyof typeof taskIdentity}) {
  const {label,Badge} = taskIdentity[appearance] ?? taskIdentity.normal;
  return <span className="task-card-badge" data-task-appearance={appearance}>
    {appearance==="urgent" && <i className="task-priority-dot" aria-hidden="true"/>}
    <Badge size={13} aria-hidden="true"/>{label}
  </span>;
}
