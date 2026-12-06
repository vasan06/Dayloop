export default function IdentityAvatar({ name, className = "" }: { name: string; className?: string }) {
  const initial = Array.from(name.trim())[0]?.toLocaleUpperCase() || "Y";
  return <svg className={`identity-avatar ${className}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <rect width="48" height="48" rx="12" fill="var(--acc-soft)" />
    <text x="24" y="25" textAnchor="middle" dominantBaseline="central" fill="var(--ink)"
      fontFamily="system-ui, sans-serif" fontSize="24" fontWeight="650">{initial}</text>
  </svg>;
}
