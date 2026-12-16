import { useEffect, useRef } from "react";
import { ArrowLeft, ChevronRight, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import "../styles/preferences-menu.css";

export type PreferenceItem = {
  key: string;
  label: string;
  description: string;
  icon: LucideIcon;
  tone: "blue" | "mint" | "violet" | "amber" | "rose";
};

export function PreferencesMenu({ label, path, groups }: {
  label: string; path: string; groups: {title: string; items: PreferenceItem[]}[];
}) {
  return <nav className="preferences-menu" aria-label={label}>
    {groups.map(group => <section key={group.title}>
      <h2>{group.title}</h2>
      <ul>{group.items.map(({key, label, description, icon: Icon, tone}) => <li key={key}>
        <Link to={path + "#" + key}>
          <span className="preference-icon" data-tone={tone}><Icon size={19} aria-hidden="true"/></span>
          <span className="preference-label"><strong>{label}</strong><small>{description}</small></span>
          <ChevronRight className="preference-chevron" size={17} aria-hidden="true"/>
        </Link>
      </li>)}</ul>
    </section>)}
  </nav>;
}

export function PreferenceHeading({ title, description, back, path }: {title:string; description:string; back:string; path:string}) {
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const frame=requestAnimationFrame(()=>heading.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[title]);
  return <header className="preference-heading">
    <Link className="preference-back" to={path}><ArrowLeft size={17} aria-hidden="true"/>Back to {back}</Link>
    <h1 tabIndex={-1} ref={heading}>{title}</h1>
    <p className="mute">{description}</p>
  </header>;
}
