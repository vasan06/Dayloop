import {useEffect, useRef, useState} from "react";
import {headerScroll} from "../lib/scrollHeader";

export function useScrollHeader(route:string) {
  const bar = useRef<HTMLDivElement>(null);
  const [hidden,setHidden] = useState(false);
  useEffect(()=>{
    let current = {anchor:Math.max(0,window.scrollY),hidden:false};
    let frame = 0;
    setHidden(false);
    const onScroll=()=>{
      if(frame)return;
      frame = requestAnimationFrame(()=>{
        frame=0;
        const next=headerScroll(current,window.scrollY,(bar.current?.offsetHeight??46)+14);
        if(next.hidden!==current.hidden)setHidden(next.hidden);
        current=next;
      });
    };
    window.addEventListener("scroll",onScroll,{passive:true});
    return ()=>{
      window.removeEventListener("scroll",onScroll);
      cancelAnimationFrame(frame);
    };
  },[route]);
  return {bar,hidden};
}
