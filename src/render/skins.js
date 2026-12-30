// Skins are built from primitives. The player colour drives the main clothing.
import * as THREE from 'three';
import { part, sphere, cyl, box, capsule, torus, cone } from './toon.js';

import { COLORS, SKIN_TONES, SKINS, LOCKED_SKINS, brightness } from '../shared/roster.js';

export { COLORS, SKIN_TONES, SKINS, LOCKED_SKINS };

const WHITE = '#fdfbf4';
const INK = '#241c3a';
const HIVIS = '#ff7a1a';
const YELLOW = '#ffc71f';
const SLATE = '#66728f'; // stands in for white trim on white clothes
const PALE_TRIM = '#b4afcc'; // and for ink trim on black ones

/** Geometry parts for one outfit. Head space: origin at head centre. Torso space: body centre. */
export function outfit(id, color, tone) {
  const pale = brightness(color) > 0.8;
  const dark = brightness(color) < 0.3;
  // Details have to stand out from the clothes, whatever colour those are.
  const trim = pale ? SLATE : WHITE; // white details sewn onto coloured cloth
  const edge = dark ? PALE_TRIM : INK; // dark details sewn onto coloured cloth
  const accent = pale ? SLATE : color; // coloured details on the outfits that are white
  // A darker fold of the main colour; on black it has to go lighter instead.
  const shade = (c, k) => (dark ? new THREE.Color(c).lerp(new THREE.Color(PALE_TRIM), 1 - k) : new THREE.Color(c).multiplyScalar(k));
  const head = [part(sphere(0.46, 28, 20), tone), part(sphere(0.085), tone, { p: [0, -0.04, 0.46], s: [1.1, 0.9, 0.9] })];
  for (const x of [-0.46, 0.46]) head.push(part(sphere(0.09), tone, { p: [x, 0, 0], s: [0.6, 1, 1] }));
  const torso = [];
  const look = { arm: color, hand: tone, leg: '#3b5b8c', foot: '#4a3423', handScale: 1 };

  const body = (main) => torso.push(part(capsule(0.35, 0.22), main, { p: [0, -0.12, 0], s: [1.12, 1, 0.95] }));
  const belt = (c) => torso.push(part(cyl(0.385, 0.385, 0.1, 24), c, { p: [0, -0.36, 0], s: [1.08, 1, 0.92] }));
  const shoulders = (c) => {
    for (const x of [-0.37, 0.37]) torso.push(part(sphere(0.15), c, { p: [x, 0.08, 0] }));
  };
  const mustache = (c, curl) => {
    for (const x of [-1, 1]) {
      head.push(part(capsule(0.045, 0.14), c, { p: [x * 0.1, -0.13, 0.45], r: [0, 0, x * 1.25] }));
      if (curl) head.push(part(torus(0.05, 0.025, 4), c, { p: [x * 0.21, -0.09, 0.43], r: [0, x * 0.4, x > 0 ? -1.6 : 0.8] }));
    }
  };

  if (id === 'construction') {
    body(color);
    torso.push(part(capsule(0.362, 0.2), HIVIS, { p: [0, -0.13, 0], s: [1.13, 0.86, 0.97] }));
    for (const y of [-0.04, -0.26]) torso.push(part(cyl(0.372, 0.372, 0.05, 24, true), '#e9ff5c', { p: [0, y, 0], s: [1.13, 1, 0.97] }));
    torso.push(part(box(0.08, 0.5, 0.05), color, { p: [0, 0, 0.345] }));
    belt('#7a4a25');
    for (const x of [-0.22, 0.24]) torso.push(part(box(0.18, 0.18, 0.1), '#8d5a2e', { p: [x, -0.42, 0.32] }));
    head.push(part(sphere(0.5, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), YELLOW, { p: [0, 0.13, -0.01], s: [1, 0.86, 1.02] }));
    head.push(part(cyl(0.54, 0.56, 0.06, 28), YELLOW, { p: [0, 0.15, 0.03] }));
    head.push(part(box(0.1, 0.1, 0.9, 0.04), '#ffe27a', { p: [0, 0.53, -0.01] }));
  } else if (id === 'hockey') {
    body(color);
    for (const y of [-0.27, -0.34]) torso.push(part(cyl(0.385, 0.385, 0.045, 24, true), y < -0.3 ? edge : trim, { p: [0, y, 0], s: [1.14, 1, 0.97] }));
    for (const x of [-0.37, 0.37]) torso.push(part(sphere(0.21), trim, { p: [x, 0.1, 0], s: [1, 0.72, 1.05] }));
    torso.push(part(cyl(0.11, 0.11, 0.03), trim, { p: [0, -0.04, 0.34], r: [Math.PI / 2, 0, 0] }));
    torso.push(part(box(0.035, 0.13, 0.03), INK, { p: [0, -0.04, 0.365] }));
    head.push(part(sphere(0.5, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.46), trim, { p: [0, 0.07, -0.02] }));
    head.push(part(torus(0.49, 0.035), color, { p: [0, 0.13, -0.02], r: [Math.PI / 2, 0, 0] }));
    for (const y of [-0.2, -0.3]) head.push(part(torus(0.47, 0.018, 1.7), '#b9c0cc', { p: [0, y, 0.05], r: [Math.PI / 2, 0, Math.PI / 2 - 0.85] }));
    for (const x of [-0.26, 0, 0.26]) head.push(part(cyl(0.018, 0.018, 0.34, 8), '#b9c0cc', { p: [x, -0.19, 0.52 - x * x * 0.7], r: [-0.1, 0, 0] }));
    Object.assign(look, { hand: INK, handScale: 1.3, leg: INK, foot: '#2d2d38' });
  } else if (id === 'coach') {
    body(color);
    shoulders(color);
    for (const x of [-1, 1]) torso.push(part(box(0.05, 0.56, 0.1), trim, { p: [x * 0.39, -0.14, 0] }));
    torso.push(part(box(0.03, 0.46, 0.03), trim, { p: [0, -0.02, 0.345] }));
    for (const x of [-1, 1]) torso.push(part(box(0.025, 0.34, 0.025), edge, { p: [x * 0.09, 0.02, 0.35], r: [0, 0, x * 0.5] }));
    torso.push(part(sphere(0.07), '#d8dde6', { p: [0, -0.14, 0.38] }));
    torso.push(part(box(0.09, 0.05, 0.07), '#d8dde6', { p: [0.07, -0.12, 0.38] }));
    head.push(part(sphere(0.48, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.4), '#e63946', { p: [0, 0.07, -0.01] }));
    head.push(part(cyl(0.26, 0.26, 0.04, 20), '#e63946', { p: [0, 0.3, 0.38], r: [0.16, 0, 0], s: [1, 1, 1] }));
    head.push(part(sphere(0.05), WHITE, { p: [0, 0.55, -0.01] }));
    mustache('#5a3418', false);
    Object.assign(look, { leg: color, foot: WHITE });
  } else if (id === 'rabbi') {
    const beard = '#8a6a4f';
    body(color);
    shoulders(color);
    torso.push(part(box(0.14, 0.34, 0.04), trim, { p: [0, 0, 0.335] }));
    // Prayer shawl: two white bands with blue stripes.
    for (const x of [-0.2, 0.2]) {
      torso.push(part(box(0.13, 0.6, 0.07), trim, { p: [x, -0.14, 0.32] }));
      for (const y of [-0.3, -0.38]) torso.push(part(box(0.135, 0.035, 0.075), '#2b4a9b', { p: [x, y, 0.322] }));
    }
    head.push(part(cyl(0.63, 0.63, 0.05, 28), INK, { p: [0, 0.3, 0] }));
    head.push(part(cyl(0.37, 0.42, 0.32, 24), INK, { p: [0, 0.47, -0.01] }));
    head.push(part(cyl(0.417, 0.423, 0.07, 24, true), dark ? PALE_TRIM : color, { p: [0, 0.37, -0.01] }));
    head.push(part(sphere(0.22), beard, { p: [0, -0.43, 0.22], s: [1.2, 1, 0.75] }));
    for (const x of [-1, 1]) head.push(part(sphere(0.13), beard, { p: [x * 0.27, -0.3, 0.26] }));
    mustache(beard, false);
    Object.assign(look, { leg: '#2d2a44', foot: INK });
  } else if (id === 'principal') {
    const hair = '#b9bdc9';
    body(color);
    shoulders(color);
    torso.push(part(box(0.18, 0.3, 0.04), trim, { p: [0, 0.01, 0.34] }));
    for (const x of [-1, 1]) torso.push(part(box(0.07, 0.3, 0.05), shade(color, 0.65), { p: [x * 0.13, 0.02, 0.345], r: [0, 0, x * 0.35] }));
    torso.push(part(box(0.065, 0.34, 0.03), INK, { p: [0, -0.04, 0.37] }));
    belt(edge);
    for (const x of [-0.4, 0.4]) head.push(part(sphere(0.17), hair, { p: [x, 0.14, -0.1], s: [0.65, 1, 1.1] }));
    head.push(part(sphere(0.3), hair, { p: [0, 0.02, -0.25] }));
    for (const x of [-0.12, 0.02, 0.16]) head.push(part(capsule(0.022, 0.3), hair, { p: [x, 0.455, 0], r: [Math.PI / 2, 0, 0.5] }));
    for (const x of [-0.17, 0.17]) head.push(part(torus(0.135, 0.02), INK, { p: [x, 0.08, 0.53] }));
    head.push(part(box(0.09, 0.025, 0.025), INK, { p: [0, 0.1, 0.55] }));
    Object.assign(look, { leg: '#3d3a52', foot: INK });
  } else if (id === 'lifeguard') {
    body(WHITE);
    torso.push(part(box(0.3, 0.1, 0.05), accent, { p: [0, -0.04, 0.35] }));
    torso.push(part(box(0.1, 0.3, 0.05), accent, { p: [0, -0.04, 0.35] }));
    torso.push(part(cyl(0.39, 0.37, 0.22, 24), accent, { p: [0, -0.4, 0], s: [1.1, 1, 0.95] }));
    torso.push(part(capsule(0.1, 0.5), HIVIS, { p: [0, -0.06, -0.42], r: [0, 0, 0.6] }));
    torso.push(part(sphere(0.055), YELLOW, { p: [0.14, 0.08, 0.37] }));
    head.push(part(sphere(0.485, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.38), accent, { p: [0, 0.07, -0.01] }));
    head.push(part(cyl(0.3, 0.3, 0.035, 20), WHITE, { p: [0, 0.3, 0.38], r: [0.2, 0, 0] }));
    head.push(part(box(0.15, 0.05, 0.03), '#ffffff', { p: [0, -0.005, 0.55] }));
    Object.assign(look, { arm: tone, leg: tone, foot: accent });
  } else if (id === 'astronaut') {
    body(WHITE);
    shoulders(accent);
    torso.push(part(box(0.3, 0.2, 0.06), '#d8dde6', { p: [0, -0.06, 0.34] }));
    for (const [x, c] of [[-0.07, '#ff4d5a'], [0.07, '#2fc66b']]) torso.push(part(sphere(0.035), c, { p: [x, -0.06, 0.38] }));
    torso.push(part(box(0.52, 0.54, 0.22, 0.08), '#d8dde6', { p: [0, -0.08, -0.42] }));
    torso.push(part(box(0.54, 0.09, 0.23), accent, { p: [0, -0.02, -0.42] }));
    belt(accent);
    // Helmet: a shell with a round window facing forward.
    head.push(part(sphere(0.6, 28, 20, 0, Math.PI * 2, 1.0, Math.PI - 1.0), WHITE, { r: [Math.PI / 2, 0, 0] }));
    head.push(part(torus(0.505, 0.045), accent, { p: [0, 0, 0.325] }));
    head.push(part(cyl(0.015, 0.015, 0.18, 8), INK, { p: [0.2, 0.64, -0.05] }));
    head.push(part(sphere(0.06), accent, { p: [0.2, 0.74, -0.05] }));
    Object.assign(look, { arm: WHITE, hand: accent, handScale: 1.25, leg: WHITE, foot: '#8b90a0' });
  } else if (id === 'sumo') {
    const hair = '#1d1830';
    torso.push(part(capsule(0.37, 0.18), tone, { p: [0, -0.08, 0], s: [1.15, 1, 0.95] }));
    torso.push(part(sphere(0.43), tone, { p: [0, -0.2, 0.05], s: [1.14, 0.86, 1.05] }));
    torso.push(part(cyl(0.45, 0.42, 0.17, 24), color, { p: [0, -0.4, 0.03], s: [1.12, 1, 1.04] }));
    torso.push(part(box(0.2, 0.3, 0.07), color, { p: [0, -0.48, 0.45] }));
    head.push(part(sphere(0.475, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.36), hair, { p: [0, 0.04, -0.03] }));
    head.push(part(sphere(0.3), hair, { p: [0, 0.06, -0.22] }));
    head.push(part(cyl(0.07, 0.09, 0.1, 12), color, { p: [0, 0.5, -0.04] }));
    head.push(part(sphere(0.14), hair, { p: [0, 0.6, -0.06], s: [1, 0.75, 1.2] }));
    Object.assign(look, { arm: tone, leg: tone, foot: tone, handScale: 1.15 });
  } else if (id === 'chicken') {
    const orange = '#ff9a1f';
    body(color);
    torso.push(part(sphere(0.3), '#fff2c4', { p: [0, -0.18, 0.11], s: [1, 1.1, 0.85] }));
    for (const x of [-0.43, 0.43]) torso.push(part(sphere(0.25), shade(color, 0.75), { p: [x, -0.12, -0.04], s: [0.36, 1.05, 0.85] }));
    for (const [x, y] of [[-0.13, -0.18], [0, -0.08], [0.13, -0.18]]) torso.push(part(capsule(0.06, 0.22), trim, { p: [x, y, -0.45], r: [-0.9, 0, -x * 2] }));
    head.push(part(sphere(0.555, 28, 20, 0, Math.PI * 2, 0.98, Math.PI - 0.98), color, { r: [Math.PI / 2, 0, 0] }));
    for (const [z, r] of [[0.16, 0.1], [0, 0.13], [-0.18, 0.1]]) head.push(part(sphere(r), '#e63946', { p: [0, 0.6, z] }));
    head.push(part(cone(0.13, 0.24), orange, { p: [0, 0.4, 0.52], r: [Math.PI / 2 + 0.25, 0, 0] }));
    head.push(part(sphere(0.07), '#e63946', { p: [0, -0.47, 0.34], s: [0.9, 1.3, 0.8] }));
    Object.assign(look, { hand: color, leg: orange, foot: orange });
  } else if (id === 'goalie') {
    const hair = '#5a3418';
    body(color);
    shoulders(color);
    torso.push(part(box(0.06, 0.28, 0.04), trim, { p: [0.01, -0.03, 0.35] }));
    torso.push(part(box(0.1, 0.05, 0.04), trim, { p: [-0.035, 0.085, 0.35], r: [0, 0, 0.6] }));
    for (const x of [-0.24, 0.24]) torso.push(part(box(0.07, 0.42, 0.06), shade(color, 0.6), { p: [x, -0.08, 0.3] }));
    torso.push(part(torus(0.24, 0.05), trim, { p: [0, 0.17, 0], r: [Math.PI / 2, 0, 0] }));
    torso.push(part(cyl(0.39, 0.37, 0.18, 24), edge, { p: [0, -0.4, 0], s: [1.1, 1, 0.95] }));
    head.push(part(sphere(0.485, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.34), hair, { p: [0, 0.05, -0.04] }));
    head.push(part(sphere(0.34), hair, { p: [0, 0.08, -0.2] }));
    head.push(part(torus(0.455, 0.045), color, { p: [0, 0.23, -0.01], r: [Math.PI / 2 - 0.12, 0, 0] }));
    Object.assign(look, { hand: trim, handScale: 1.65, leg: color, foot: INK });
  } else {
    body(WHITE);
    shoulders(WHITE);
    for (const x of [-0.11, 0.11]) for (const y of [0.0, -0.14, -0.28]) torso.push(part(sphere(0.035), INK, { p: [x, y, 0.35] }));
    torso.push(part(torus(0.26, 0.07), accent, { p: [0, 0.14, 0], r: [Math.PI / 2, 0, 0] }));
    torso.push(part(box(0.14, 0.18, 0.08), accent, { p: [0, 0.05, 0.31], r: [0.1, 0, 0.78] }));
    belt(accent);
    head.push(part(cyl(0.34, 0.33, 0.42, 24), WHITE, { p: [0, 0.55, -0.02] }));
    for (const [x, z] of [[0, 0], [-0.22, 0.05], [0.22, 0.05], [0, 0.22], [0, -0.22]]) head.push(part(sphere(0.26), WHITE, { p: [x, 0.8, z] }));
    mustache(INK, true);
    Object.assign(look, { arm: WHITE, leg: '#4b4f63', foot: INK });
  }
  return { head, torso, look };
}

export function spiralTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(32, 32, 31, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#241c3a';
  g.lineWidth = 6;
  g.lineCap = 'round';
  g.beginPath();
  for (let a = 0; a < Math.PI * 6; a += 0.2) g.lineTo(32 + Math.cos(a) * a * 1.45, 32 + Math.sin(a) * a * 1.45);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
