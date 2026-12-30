// Names, colours and skin ids shared by the browser and the server. No three.js here.
export const COLORS = [
  { id: 'red', hex: '#ff4d5a' },
  { id: 'blue', hex: '#3b8cff' },
  { id: 'green', hex: '#2fc66b' },
  { id: 'purple', hex: '#9a5cff' },
  { id: 'orange', hex: '#ff8a1f' },
  { id: 'pink', hex: '#ff6fb5' },
  { id: 'white', hex: '#eef0f7' },
  { id: 'black', hex: '#34323f' },
];

/** How bright a colour looks, 0 to 1. */
export const brightness = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};
/** A player's colour for big lettering with a dark edge: black clothes get pale letters. */
export const lettering = (hex) => (brightness(hex) < 0.3 ? '#cfcbe6' : hex);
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

/** The outfit asked for, or the nearest one that nobody in `others` is wearing. */
export function freeOutfit(others, skin, color) {
  const clash = (s, c) => others.some((o) => o.skin === s && o.color === c);
  const wantSkin = SKINS.some((s) => s.id === skin) ? skin : SKINS[0].id;
  const wantColor = COLORS.some((c) => c.id === color) ? color : COLORS[0].id;
  if (!clash(wantSkin, wantColor)) return { skin: wantSkin, color: wantColor };
  // Same skin in a colour nobody has, then one not yet worn with this skin.
  const spare = COLORS.find((c) => !others.some((o) => o.color === c.id)) ?? COLORS.find((c) => !clash(wantSkin, c.id));
  if (spare) return { skin: wantSkin, color: spare.id };
  return { skin: SKINS.find((s) => !clash(s.id, wantColor)).id, color: wantColor };
}

/** A bot's outfit: one of the least-worn colours, in a skin nobody else wears in it. */
export function botOutfit(others) {
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const worn = (id) => others.filter((o) => o.color === id).length;
  const fewest = Math.min(...COLORS.map((c) => worn(c.id)));
  const color = pick(COLORS.filter((c) => worn(c.id) === fewest));
  const skin = pick(SKINS.filter((s) => !others.some((o) => o.skin === s.id && o.color === color.id)));
  return { skin: skin.id, color: color.id, hex: color.hex };
}

export const BOT_NAMES = ['Gary', 'Brenda', 'Dave', 'Noodle', 'Pat', 'Mo', 'Biscuit', 'Lou', 'Tina', 'Chuck'];
export const DIFFICULTIES = ['easy', 'normal', 'hard'];

/** Order matters: it goes over the wire. A map marked `soon` is shown but can't be picked. */
export const MAPS = [
  { id: 'rooftop', name: 'Construction Rooftop', blurb: 'Crane, cement and a long way down' },
  { id: 'train', name: 'Moving Train', blurb: 'Wind, gaps and tunnels' },
  { id: 'pirate', name: 'Pirate Ship', blurb: 'Tilting deck and sharks' },
];
export const isPlayableMap = (id) => MAPS.some((m) => m.id === id && !m.soon);
