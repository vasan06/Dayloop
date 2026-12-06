export const habitIconOptions: [string, string][] = [
  ["target", "Target"], ["book", "Reading"], ["dumbbell", "Exercise"], ["droplets", "Water"],
  ["moon", "Sleep"], ["heart", "Health"], ["brain", "Mindfulness"], ["footprints", "Walking"],
  ["coffee", "Coffee"], ["music", "Music"], ["code", "Coding"], ["leaf", "Nature"],
];

export function habitIconKey(id: string, selected: unknown): string {
  if (typeof selected === "string" && habitIconOptions.some(([key]) => key === selected)) return selected;
  const hash = Array.from(id).reduce((value, char) => (Math.imul(value, 31) + char.charCodeAt(0)) >>> 0, 0);
  return habitIconOptions[hash % habitIconOptions.length][0];
}
