export type ProfileArtCategory = "Nature" | "Animals" | "Abstract" | "Gadgets";
type Palette = readonly [night: string, light: string, accent: string];
function illustration([night, light, accent]: Palette, subject: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 140">
  <defs>
    <linearGradient id="sky" x2=".84" y2="1"><stop stop-color="${night}"/><stop offset="1" stop-color="#0a1023"/></linearGradient>
    <linearGradient id="metal" x2="1" y2="1"><stop stop-color="#f4fbff"/><stop offset=".36" stop-color="${light}"/><stop offset="1" stop-color="${night}"/></linearGradient>
    <radialGradient id="halo"><stop stop-color="${light}" stop-opacity=".55"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
    <pattern id="grid" width="14" height="14" patternUnits="userSpaceOnUse"><path d="M0 14V0h14" fill="none" stroke="${light}" stroke-opacity=".1"/></pattern>
  </defs>
  <path d="M0 0h240v140H0Z" fill="url(#sky)"/>
  <path d="M0 0h240v140H0Z" fill="url(#grid)"/>
  <ellipse cx="120" cy="72" rx="112" ry="78" fill="url(#halo)"/>
  <g fill="none" stroke="${light}" opacity=".34" stroke-width=".7">
    <circle cx="120" cy="69" r="54" stroke-dasharray="1 5"/><circle cx="120" cy="69" r="57"/>
    <path d="M15 34h38l9 9m115 55 10 10h38M23 94h21m158-57h17M120 8v10m0 107v8"/>
  </g>
  <g fill="${accent}"><circle cx="19" cy="36" r="2"/><circle cx="207" cy="51" r="1.5"/><circle cx="222" cy="108" r="2"/><circle cx="41" cy="94" r="1.5"/></g>
  ${subject}</svg>`;
}
const art = (category: ProfileArtCategory, name: string, palette: Palette, scene: string) =>
  ({ category, name, source: illustration(palette, scene) });
const cyan = ["#112d5f", "#69e9ff", "#f895fd"] as const;
const violet = ["#30215c", "#b495ff", "#52fcde"] as const;
const teal = ["#103841", "#7df3c0", "#ffbc87"] as const;
const amber = ["#402147", "#ffc883", "#85f5fc"] as const;

// Append-only: previously saved avatar selections use their catalog indices.
export const futureProfileArt = [
  art("Nature", "Lunar greenhouse", teal, `
    <ellipse cx="120" cy="118" rx="71" ry="11" fill="#102438" stroke="#5fb09b"/>
    <path d="M58 115A62 62 0 0 1 182 115Z" fill="#1b5154" fill-opacity=".85" stroke="#c6fdf0" stroke-width="2"/>
    <path d="M79 114q5-53 39-59m44 59q-7-53-38-59M66 89h108M60 104h120" fill="none" stroke="#8ceecb" opacity=".62"/>
    <path d="M120 113V69m0 19Q92 87 97 70q20 2 23 18m0 13q4-22 24-24 4 21-24 24m-1-24q-8-14 3-20 7 12-3 20" fill="#86f3a4" stroke="#e2ffc6" stroke-width="1.4"/>
    <path d="M57 114h126l-8 10H65Z" fill="url(#metal)"/><path d="M78 119h24m34 0h24" stroke="#304e61" stroke-width="2"/>
    <circle cx="171" cy="36" r="15" fill="#e0f4bc" opacity=".85"/><path d="M151 43q19-16 45-13" fill="none" stroke="#ebffdb"/>`),
  art("Nature", "Neon coral reef", cyan, `
    <path d="M54 125q34-26 63-15t69 13Z" fill="#143953"/>
    <path d="M115 113V61l-18-17V25m18 60 22-16V43l13-13m-30 78-23-10-12-21-19-2m52 30 26-16 20 2 12-15" fill="none" stroke="#3fcddd" stroke-width="5" stroke-linecap="round"/>
    <path d="M125 121V90l24-34 20-7m-45 61-19-23-19-9-5-27m44 57 38-14 11-22" fill="none" stroke="#cd73cd" stroke-width="3" stroke-linecap="round"/>
    <g fill="#d6ffff"><circle cx="97" cy="25" r="4"/><circle cx="150" cy="30" r="4"/><circle cx="66" cy="75" r="3"/><circle cx="176" cy="76" r="3"/><circle cx="168" cy="49" r="3"/></g>
    <path d="M72 53q8-8 17 0-9 9-17 0l-8 5v-10Zm86 7q9-7 18 0-9 8-18 0l-8 5v-9Z" fill="#f7b3ef"/>`),
  art("Animals", "Cyber lynx", amber, `
    <path d="M74 60 80 24l26 19 28-1 25-18 9 36-7 35-41 28-41-28Z" fill="#332348" stroke="#ffc887" stroke-width="2"/>
    <path d="m80 32 22 17-17 12Zm79 0-22 17 22 12ZM85 68l19-13h30l21 13-7 30-28 18-30-18Z" fill="url(#metal)"/>
    <path d="m94 73 21 7-8 7-13-4m51-10-20 7 8 7 12-4" fill="#16213c" stroke="#85f5fc" stroke-width="2"/>
    <path d="m112 96 8-4 8 4-8 7Zm-15 6-24-6m22 14-22 2m71-10 24-6m-22 14 22 2" fill="#1a2945" stroke="#ffd4a1" stroke-linecap="round"/>
    <path d="M83 26l-1-9m74 9 2-9m-51 44 13-7 13 7" stroke="#f7edf4" fill="none"/>`),
  art("Animals", "Aurora manta", cyan, `
    <path d="M39 68q29-3 67-26l14 13 15-13q36 23 66 26l-17 21-30 5-34 24-35-24-27-4Z" fill="url(#metal)" stroke="#90fbff" stroke-width="1.7"/>
    <path d="M120 55q-5 27 0 63m0-54-28 19-34 7m62-26 29 19 35 6m-92-6-12-12m69 12 12-12m-41 42 18 15-5 9" stroke="#172b57" fill="none" stroke-width="2"/>
    <path d="M45 68q32-2 60-23m90 23q-32-2-60-23m-32 48 17 15 16-15" stroke="#e9fdff" fill="none"/>
    <g fill="#fba0ff"><circle cx="110" cy="72" r="2.6"/><circle cx="131" cy="72" r="2.6"/><circle cx="86" cy="85" r="2"/><circle cx="154" cy="85" r="2"/></g>`),
  art("Abstract", "Glass singularity", violet, `
    <ellipse cx="120" cy="77" rx="68" ry="23" transform="rotate(-20 120 77)" fill="none" stroke="#9e8aff" stroke-width="1.3"/>
    <path d="m120 23 42 29 8 35-50 35-49-35 7-35Z" fill="#34245e" stroke="#c0aaff" stroke-width="2"/>
    <path d="m120 23 17 47-17 52-18-52Zm42 29-25 18 33 17m-92-35 24 18-31 17" fill="url(#metal)" fill-opacity=".88" stroke="#edddff" stroke-width="1.2"/>
    <path d="M78 52 120 84l42-32M71 87l49-3 50 3m-50-3v38" stroke="#bafcec" opacity=".86" fill="none"/>
    <ellipse cx="120" cy="77" rx="69" ry="9" transform="rotate(16 120 77)" fill="none" stroke="#5dffdd" stroke-width="1.5"/>
    <circle cx="141" cy="57" r="4" fill="#f6e6ff"/>`),
  art("Abstract", "Phase ribbon", amber, `
    <path d="M63 69c4-20 33-34 62-28 25 5 38 20 42 35 5 17-12 35-33 38-27 3-56-16-50-35 5-16 30-20 46-11 11 6 13 18 2 23" fill="none" stroke="#160e2d" stroke-width="21" stroke-linecap="round"/>
    <path d="M63 69c4-20 33-34 62-28 25 5 38 20 42 35 5 17-12 35-33 38-27 3-56-16-50-35 5-16 30-20 46-11 11 6 13 18 2 23" fill="none" stroke="url(#metal)" stroke-width="13" stroke-linecap="round"/>
    <path d="M65 70c9-22 40-31 65-23 17 5 32 17 35 30" stroke="#fff1cc" fill="none" stroke-width="1.5"/>
    <path d="M62 92 175 59m-98 61 89-95" stroke="#93f9ff" stroke-width=".7" opacity=".74"/>
    <circle cx="176" cy="59" r="3" fill="#eaffff"/>`),
  art("Gadgets", "Orbital receiver", cyan, `
    <path d="m68 110 37-17 28 5 16 12-32 13-40-5Z" fill="url(#metal)" stroke="#a6efff"/>
    <path d="m107 99 5-24 9-1 14 26-18 8Z" fill="#346982" stroke="#9de8ff"/>
    <path d="M74 37q38 4 79 51-42 14-75-12-14-12-4-39Z" fill="url(#metal)" stroke="#effdff" stroke-width="1.7"/>
    <path d="M74 37q-13 39 35 54m-25-41q0 23 35 36m-22-28-6 16m17-7-5 15" fill="none" stroke="#476097"/>
    <path d="m103 72 34-26m-18 35 18-35" stroke="#162c58" stroke-width="2"/>
    <circle cx="138" cy="46" r="5" fill="#f5b3ff" stroke="#fff"/>
    <path d="M151 50q4-12-7-17m18 21q7-20-14-29m26 31q10-28-21-39" fill="none" stroke="#8ceeff" stroke-linecap="round"/>
    <path d="M129 111h7m-23 7 9-3" stroke="#fcb4ff" stroke-width="2"/>`),
  art("Gadgets", "Pocket rover", teal, `
    <ellipse cx="120" cy="119" rx="65" ry="7" fill="#09232b"/>
    <path d="m65 64 24-19 51 3 36 22-2 27-24 15-62-6-23-13Z" fill="url(#metal)" stroke="#dcffe8" stroke-width="1.7"/>
    <path d="m66 64 60 6 48 1-24 17-62-6Zm24-19 36 25 13-22M89 82v24m61-18v24" fill="none" stroke="#347064"/>
    <path d="M92 56l19 1 11 9-26-3Zm36 23 24 1-9 12-15-1Z" fill="#253b60" stroke="#7bfce5"/>
    <path d="M146 62V36l11-9" fill="none" stroke="#d7ffe5" stroke-width="2"/><circle cx="158" cy="26" r="4" fill="#ffba84"/>
    <g fill="#192631" stroke="#8bebca" stroke-width="2"><circle cx="80" cy="103" r="12"/><circle cx="116" cy="109" r="12"/><circle cx="161" cy="105" r="10"/></g>
    <g fill="#afeec9"><circle cx="80" cy="103" r="4"/><circle cx="116" cy="109" r="4"/><circle cx="161" cy="105" r="3"/></g>`),
];
