// Names, colours and skin ids shared by the browser and the server. No three.js here.
export const COLORS = [
  { id: 'red', hex: '#ff4d5a' },
  { id: 'blue', hex: '#3b8cff' },
  { id: 'green', hex: '#2fc66b' },
  { id: 'purple', hex: '#9a5cff' },
  { id: 'orange', hex: '#ff8a1f' },
  { id: 'pink', hex: '#ff6fb5' },
];
export const SKIN_TONES = ['#ffd2a8', '#f2b183', '#c98559', '#8d5a3b'];

export const SKINS = [
  { id: 'construction', name: 'Construction Worker' },
  { id: 'hockey', name: 'Hockey Player' },
  { id: 'coach', name: 'Gym Coach' },
  { id: 'chef', name: 'Chef' },
  { id: 'rabbi', name: 'Rabbi' },
  { id: 'principal', name: 'Principal' },
  { id: 'lifeguard', name: 'Lifeguard' },
  { id: 'astronaut', name: 'Astronaut' },
  { id: 'sumo', name: 'Sumo' },
  { id: 'chicken', name: 'Chicken Suit' },
  { id: 'goalie', name: 'Goalie' },
];
export const LOCKED_SKINS = ['Snowboarder'];

export const BOT_NAMES = ['Gary', 'Brenda', 'Dave', 'Noodle', 'Pat', 'Mo', 'Biscuit', 'Lou', 'Tina', 'Chuck'];
export const DIFFICULTIES = ['easy', 'normal', 'hard'];

/** `soon` maps are shown but can't be picked. Order matters: it goes over the wire. */
export const MAPS = [
  { id: 'rooftop', name: 'Construction Rooftop', blurb: 'Crane, cement and a long way down' },
  { id: 'train', name: 'Moving Train', blurb: 'Wind, gaps and tunnels' },
  { id: 'pirate', name: 'Pirate Ship', blurb: 'Tilting deck and sharks', soon: true },
];
export const isPlayableMap = (id) => MAPS.some((m) => m.id === id && !m.soon);
