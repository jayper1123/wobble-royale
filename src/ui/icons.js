// Small hand-drawn style icons (24x24, stroke = currentColor).
const svg = (body) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  move: svg('<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>'),
  jump: svg('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20c3-2 11-2 14 0"/>'),
  punch: svg('<path d="M6 11V7a2 2 0 0 1 4 0V6a2 2 0 0 1 4 0v1a2 2 0 0 1 4 0v6c0 4-2.5 7-6.5 7S5 17.500 5 14l-1-2a1.8 1.800 0 0 1 3-1.500l2 2.500"/><path d="M10 7v4M14 7v4"/>'),
  grab: svg('<path d="M8 12V5a1.500 1.500 0 0 1 3 0v5-7a1.500 1.500 0 0 1 3 0v7-6a1.500 1.500 0 0 1 3 0v8-4a1.500 1.500 0 0 1 3 0v7c0 4-3 6-7 6-3 0-4.500-1-6-4l-2.500-4a1.600 1.600 0 0 1 2.700-1.600z"/>'),
  throw: svg('<circle cx="17" cy="6" r="3"/><path d="M4 20C4 12 8 8 13 7M4 20l-1-4M4 20l4-1"/>'),
  climb: svg('<path d="M4 21V10h8V3h8"/><circle cx="7" cy="4.500" r="1.800"/><path d="M12 10l-4-2-2 5"/>'),
  headbutt: svg('<circle cx="9" cy="12" r="6"/><path d="M18 6l3-2M19 12h3M18 18l3 2"/><path d="M7 11h.01M11 11h.01M7 15h4"/>'),
  emote: svg('<circle cx="12" cy="12" r="9"/><path d="M8 14c1 2 2.500 3 4 3s3-1 4-3M9 9h.01M15 9h.01"/>'),
  win: svg('<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4c0 3 1 5 4 5M17 6h3c0 3-1 5-4 5M12 14v4M8 21h8M10 18h4"/>'),
  pause: svg('<path d="M9 5v14M15 5v14"/>'),
  sound: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9c1.500 1.500 1.500 4.500 0 6M19 6c3 3 3 9 0 12"/>'),
  muted: svg('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  crown: svg('<path d="M4 18h16M4 15L3 6l5 4 4-6 4 6 5-4-1 9z"/>'),
  map_rooftop: svg('<path d="M3 21h18M5 21V11h9v10M8 14h3M8 17h3M18 21V3L8 5M18 3h3M10 5v3"/>'),
  map_train: svg('<path d="M3 17V8h6v9M9 11h7a4 4 0 0 1 4 4v2H3M6 8V5M15 11V7h2v4M2 21h20"/><circle cx="7" cy="18" r="1.800"/><circle cx="16" cy="18" r="1.800"/>'),
  map_pirate: svg('<path d="M3 15h18l-3 6H7zM12 15V3M12 4c4 1 6 4 6 8h-6M12 6c-3 1-5 3-5 6h5"/>'),
  trophy: svg('<path d="M7 4h10v5a5 5 0 0 1-10 0zM12 14v4M8 21h8M10 18h4"/>'),
};

// Kill feed: one small picture per way of going out.
export const FEED_ICONS = {
  punch: ICONS.punch,
  throw: ICONS.throw,
  bonk: svg('<circle cx="8" cy="14" r="6"/><path d="M15 9l5-5M17 14h5M14 5l1-3"/><path d="M6 13h.01M10 13h.01"/>'),
  prop: svg('<path d="M4 8h13v12H4zM4 8l13 12M20 4l-2 2M22 9h-2M15 2v2"/>'),
  cement: svg('<path d="M5 8h14l-2 12H7zM4 8h16"/><path d="M8 13c2-2 3 2 5 0s2 0 3 0"/>'),
  shaft: svg('<path d="M5 3v18M19 3v18M12 5v12M8 13l4 4 4-4"/>'),
  gap: svg('<path d="M2 7h7v8H2zM15 7h7v8h-7zM5 19h.01M19 19h.01M12 10v10M10 18l2 2 2-2"/>'),
  tunnel: svg('<path d="M3 21V12a9 9 0 0 1 18 0v9M8 21v-7a4 4 0 0 1 8 0v7"/>'),
  shark: svg('<path d="M4 17c3-1 5-4 6-12 4 2 7 6 8 12"/><path d="M2 21c2-2 3-2 5 0s3 2 5 0 3-2 5 0 3 2 5 0"/>'),
  cannon: svg('<circle cx="14" cy="12" r="7"/><path d="M2 8h4M1 12h4M2 16h4"/>'),
  teamkill: svg('<path d="M12 21C5 16 3 12 3 8.500a4.500 4.500 0 0 1 9-1 4.500 4.500 0 0 1 9 1c0 3.500-2 7.500-9 12.500z"/><path d="M12 7l-2 5 4 2-2 4"/>'),
  takeover: svg('<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M10 4h4M9 13h.01M15 13h.01M9 17h6"/>'),
  fall: svg('<path d="M12 3v13M7 11l5 5 5-5M4 21h16"/>'),
};
