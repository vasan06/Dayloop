// Shared geometry for the in-app logo. Only the coloured ring rotates.
export default function DayLoopMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return <svg className={`dayloop-mark ${className}`} viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
    <circle cx="16" cy="16" r="12" fill="#0F1014" />
    <g className="dayloop-mark-ring">
      <circle cx="16" cy="16" r="12.5" fill="none" stroke="#2B4CFF" strokeWidth="4.5" />
      <path d="M16 3.5a12.5 12.5 0 0 1 12.5 12.5" fill="none" stroke="#F29A1F" strokeWidth="4.5" strokeLinecap="round" />
    </g>
    <circle cx="16" cy="16" r="3.5" fill="#FFFFFF" />
  </svg>;
}
