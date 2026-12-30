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
