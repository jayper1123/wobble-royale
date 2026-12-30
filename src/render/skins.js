// Starter skins are built from primitives. The player colour drives the main clothing.
import * as THREE from 'three';
import { part, sphere, cyl, box, capsule, torus } from './toon.js';

import { COLORS, SKIN_TONES, SKINS, LOCKED_SKINS } from '../shared/roster.js';

export { COLORS, SKIN_TONES, SKINS, LOCKED_SKINS };

const WHITE = '#fdfbf4';
const INK = '#241c3a';
const HIVIS = '#ff7a1a';
const YELLOW = '#ffc71f';

/** Geometry parts for one outfit. Head space: origin at head centre. Torso space: body centre. */
export function outfit(id, color, tone) {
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
    for (const y of [-0.27, -0.34]) torso.push(part(cyl(0.385, 0.385, 0.045, 24, true), y < -0.3 ? INK : WHITE, { p: [0, y, 0], s: [1.14, 1, 0.97] }));
    for (const x of [-0.37, 0.37]) torso.push(part(sphere(0.21), WHITE, { p: [x, 0.1, 0], s: [1, 0.72, 1.05] }));
    torso.push(part(cyl(0.11, 0.11, 0.03), WHITE, { p: [0, -0.04, 0.34], r: [Math.PI / 2, 0, 0] }));
    torso.push(part(box(0.035, 0.13, 0.03), INK, { p: [0, -0.04, 0.365] }));
    head.push(part(sphere(0.5, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.46), WHITE, { p: [0, 0.07, -0.02] }));
    head.push(part(torus(0.49, 0.035), color, { p: [0, 0.13, -0.02], r: [Math.PI / 2, 0, 0] }));
    for (const y of [-0.2, -0.3]) head.push(part(torus(0.47, 0.018, 1.7), '#b9c0cc', { p: [0, y, 0.05], r: [Math.PI / 2, 0, Math.PI / 2 - 0.85] }));
    for (const x of [-0.26, 0, 0.26]) head.push(part(cyl(0.018, 0.018, 0.34, 8), '#b9c0cc', { p: [x, -0.19, 0.52 - x * x * 0.7], r: [-0.1, 0, 0] }));
    Object.assign(look, { hand: INK, handScale: 1.3, leg: INK, foot: '#2d2d38' });
  } else if (id === 'coach') {
    body(color);
    shoulders(color);
    for (const x of [-1, 1]) torso.push(part(box(0.05, 0.56, 0.1), WHITE, { p: [x * 0.39, -0.14, 0] }));
    torso.push(part(box(0.03, 0.46, 0.03), WHITE, { p: [0, -0.02, 0.345] }));
    for (const x of [-1, 1]) torso.push(part(box(0.025, 0.34, 0.025), INK, { p: [x * 0.09, 0.02, 0.35], r: [0, 0, x * 0.5] }));
    torso.push(part(sphere(0.07), '#d8dde6', { p: [0, -0.14, 0.38] }));
    torso.push(part(box(0.09, 0.05, 0.07), '#d8dde6', { p: [0.07, -0.12, 0.38] }));
    head.push(part(sphere(0.48, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.4), '#e63946', { p: [0, 0.07, -0.01] }));
    head.push(part(cyl(0.26, 0.26, 0.04, 20), '#e63946', { p: [0, 0.3, 0.38], r: [0.16, 0, 0], s: [1, 1, 1] }));
    head.push(part(sphere(0.05), WHITE, { p: [0, 0.55, -0.01] }));
    mustache('#5a3418', false);
    Object.assign(look, { leg: color, foot: WHITE });
  } else {
    body(WHITE);
    shoulders(WHITE);
    for (const x of [-0.11, 0.11]) for (const y of [0.0, -0.14, -0.28]) torso.push(part(sphere(0.035), INK, { p: [x, y, 0.35] }));
    torso.push(part(torus(0.26, 0.07), color, { p: [0, 0.14, 0], r: [Math.PI / 2, 0, 0] }));
    torso.push(part(box(0.14, 0.18, 0.08), color, { p: [0, 0.05, 0.31], r: [0.1, 0, 0.78] }));
    belt(color);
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
