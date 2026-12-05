import { AlertTriangle, ArrowDown, ChevronsUp, Clock3, Minus } from "lucide-react";
export default function PriorityMark({priority="normal",overdue=false}:{priority?:string;overdue?:boolean}){
  const level=overdue?"overdue":priority;
  const Icon=level==="overdue"?Clock3:level==="urgent"?AlertTriangle:level==="high"?ChevronsUp:level==="low"?ArrowDown:Minus;
  const label=level==="overdue"?"Overdue":level==="urgent"?"Urgent":level==="high"?"High":level==="low"?"Low":"Normal";
  return <span className={"priority-mark priority-mark-"+level} title={label} aria-label={label+" priority"}><Icon size={14} aria-hidden="true"/><span>{label}</span></span>;
}
