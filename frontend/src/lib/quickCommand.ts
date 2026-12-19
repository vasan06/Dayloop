export type QuickCommand =
  | { kind: "navigate"; route: "/tasks" | "/habits"; label: string }
  | { kind: "streak" }
  | { kind: "task"; title: string };

export function parseQuickCommand(input: string): QuickCommand | null {
  const value = input.trim();
  const destination = value.toLowerCase().replace(/[.!?]+$/, "");
  if (/^(?:(?:open|show) )?tasks$/.test(destination)) return {kind:"navigate", route:"/tasks", label:"Tasks"};
  if (/^(?:(?:open|show) )?habits$/.test(destination)) return {kind:"navigate", route:"/habits", label:"Habits"};
  if (/^(?:(?:open|show) )?streak(?: history)?$/.test(destination)) return {kind:"streak"};
  const draft = value.match(/^(?:add|create) (?:a )?task(?:\s*:\s*|\s+)(.+)$/i)?.[1]?.trim();
  return draft && draft.length <= 160 ? {kind:"task", title:draft} : null;
}
