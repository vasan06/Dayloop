// Solid 24-unit silhouettes for small Profile and Settings tiles. Interior
// cutouts use even-odd fill so the current theme always shows through.
export const preferenceGlyphs = {
  details: "M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5ZM5 17h8a4 4 0 0 0-8 0ZM15 8v2h4V8Zm0 5v2h4v-2Z",
  security: "M12 2 21 6v5c0 5-3.5 9-9 11-5.5-2-9-6-9-11V6Zm-1 13.5 6.5-6.5-1.5-1.5-5 5-2.5-2.5L7 11.5Z",
  accounts: "M9 3a4 4 0 1 0 0 8 4 4 0 1 0 0-8ZM2 20v-2a7 7 0 0 1 14 0v2ZM16 4a3.5 3.5 0 1 1 0 7l-.8-.1a6 6 0 0 0 .3-6.8Zm1 9a6 6 0 0 1 5 6v1h-4v-2c0-1.9-.6-3.6-1.6-5Z",
  tour: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM9 7v10l8-5Z",
  "delete-account": "M8 3h8l1 2h4v2H3V5h4Zm-3 6h14l-1 12H6Zm4 2 .4 7h1.5v-7Zm4.1 0v7h1.5l.4-7Z",
  appearance: "M12 2a10 10 0 0 1 10 10c0 3-2 4.5-4.5 4.5H16a1 1 0 0 0-1 1c0 .7.7 1.2.7 2 0 1.4-1.2 2.5-3.7 2.5a10 10 0 0 1 0-20ZM7 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3Zm5-3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3Zm5 3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 1 0 0-3ZM5.5 14a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0Z",
  interface: "M2 5h5V3h4v2h11v2H11v2H7V7H2Zm0 6h12V9h4v2h4v2h-4v2h-4v-2H2Zm0 6h5v-2h4v2h11v2H11v2H7v-2H2Z",
  "upi-accounts": "M4 4h13a3 3 0 0 1 3 3H4a1 1 0 0 0 0 2h17a1 1 0 0 1 1 1v2h-5a3 3 0 0 0 0 6h5v1a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a3 3 0 0 1 2-3Zm13 10h5v2h-5a1 1 0 0 1 0-2Z",
  storage: "M5 4h14l3 9v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5Zm0 9v2h14v-2Zm1 3v2h2v-2Zm4 0v2h2v-2Z",
  offline: "M3 3h18a1 1 0 0 1 1 1v3H2V4a1 1 0 0 1 1-1Zm1 6h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Zm4 3v2h8v-2Z",
  about: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20Zm0 4a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 1 0 0-2.8Zm-1 5v7h2v-7Z",
  administration: "M12 2 21 6v5c0 5-3.5 9-9 11-5.5-2-9-6-9-11V6Zm0 5-1.3 2.8-3 .4 2.1 2.2-.5 3.1 2.7-1.5 2.7 1.5-.5-3.1 2.1-2.2-3-.4Z",
} as const;
