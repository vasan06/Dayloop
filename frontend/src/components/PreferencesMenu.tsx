import { useEffect, useRef } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { preferenceGlyphs } from "../lib/preferenceGlyphs";
import "../styles/preferences-menu.css";

export type PreferenceItem = {
  key: keyof typeof preferenceGlyphs;
  label: string;
  description: string;
  tone: "blue" | "mint" | "violet" | "amber" | "rose";
};

export function PreferencesMenu({ label, path, groups }: {
  label: string; path: string; groups: {title: string; items: PreferenceItem[]}[];
}) {
  return <nav className="preferences-menu" aria-label={label}>
    {groups.map(group => <section key={group.title}>
      <h2>{group.title}</h2>
      <ul>{group.items.map(({key, label, description, tone}) => <li key={key}>
        <Link to={path + "#" + key}>
          <span className="preference-icon" data-tone={tone}><svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" focusable="false"><path fill="currentColor" fillRule="evenodd" d={preferenceGlyphs[key]} /></svg></span>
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
