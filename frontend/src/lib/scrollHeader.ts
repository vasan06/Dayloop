type HeaderPosition = {anchor:number; hidden:boolean};

// Ignore small touchpad/touch reversals so the bar does not flicker.
export function headerScroll(current:HeaderPosition, top:number, barHeight:number):HeaderPosition {
  const y = Math.max(0, top);
  if (y <= 8) return {anchor:y, hidden:false};
  if (current.hidden && current.anchor - y >= 10) return {anchor:y, hidden:false};
  if (!current.hidden && y > barHeight && y - current.anchor >= 10) return {anchor:y, hidden:true};
  if ((current.hidden && y > current.anchor) || (!current.hidden && (y < current.anchor || y <= barHeight))) {
    return {anchor:y, hidden:current.hidden};
  }
  return current;
}
