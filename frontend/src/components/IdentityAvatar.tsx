import { useId } from "react";

/** A deterministic geometric identity mark, without sending user data to an avatar service. */
export default function IdentityAvatar({name,className=""}:{name:string;className?:string}){
  const id=useId().replace(/:/g,"");
  const seed=Array.from(name).reduce((value,char)=>(Math.imul(value,31)+char.charCodeAt(0))>>>0,17);
  const hue=seed%360;
  return <svg className={"identity-avatar "+className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop stopColor={`hsl(${hue} 70% 48%)`}/><stop offset="1" stopColor={`hsl(${(hue+56)%360} 75% 28%)`}/></linearGradient></defs>
    <rect width="48" height="48" rx="14" fill={`url(#${id})`}/>
    <circle cx="34" cy="13" r="17" fill="#fff" opacity=".13"/>
    <path d="M0 42 17 26 36 48H0Z" fill="#fff" opacity=".18"/>
    <circle cx="24" cy="18" r="8" fill="#fff" opacity=".94"/>
    <path d="M10 39c0-8 6-13 14-13s14 5 14 13" fill="#fff" opacity=".94"/>
    <path d="M37 5v8m-4-4h8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round"/>
  </svg>;
}
