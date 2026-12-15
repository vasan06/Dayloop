export default function IdentityAvatar({ className = "" }: { className?: string }) {
  return <svg className={`identity-avatar ${className}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <rect className="identity-avatar-tile" x="1" y="1" width="46" height="46" rx="15" />
    <path className="identity-avatar-head" d="M30 18.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z" />
    <path className="identity-avatar-shoulders" d="M12.5 35c0-5 5.1-8.5 11.5-8.5S35.5 30 35.5 35" />
  </svg>;
}
