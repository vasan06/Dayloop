import { priorityLabel } from "../lib/format";
import type { Task, TaskPriority } from "../lib/types";

// Priority is a task identity, not a synonym for progress.
export function taskAppearance(task: Task): TaskPriority {
  return task.priority;
}

export function TaskBadge({ appearance }: { appearance: TaskPriority }) {
  return <span className="task-card-badge" data-task-appearance={appearance}>{priorityLabel[appearance]}</span>;
}
