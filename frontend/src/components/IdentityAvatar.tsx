function initialsFor(name: string): string {
  const parts = name.trim().split(/[\s_-]+/u).filter(Boolean);
  const selected = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return selected.map(part => {
    const first = [...part.normalize()].find(char => /[\p{Letter}\p{Number}]/u.test(char));
    return first ? [...first.toUpperCase()][0] : "";
  }).join("");
}

export default function IdentityAvatar({ name, className = "" }: { name: string; className?: string }) {
  const initials = initialsFor(name);
  return <svg className={`identity-avatar ${className}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="23" fill="var(--acc-soft)" stroke="var(--acc)" strokeWidth="1.5" />
    {initials ? <text x="24" y="24" textAnchor="middle" dominantBaseline="central" fill="var(--ink)"
      fontFamily="system-ui, sans-serif" fontSize={initials.length > 1 ? 19 : 23} fontWeight="700">{initials}</text>
      : <path d="M15 34c1-5 4-8 9-8s8 3 9 8m-3-15a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z"
          fill="none" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round"/>}
  </svg>;
}
