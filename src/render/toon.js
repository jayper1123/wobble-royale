// Shared look: toon shading, vertex colours, and one merged mesh per body part or prop.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const ramp = new THREE.DataTexture(new Uint8Array([150, 205, 255]), 3, 1, THREE.RedFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
ramp.needsUpdate = true;

export const toon = (opts = {}) => new THREE.MeshToonMaterial({ gradientMap: ramp, ...opts });
const vertexToon = toon({ vertexColors: true });

export const outlineMaterial = new THREE.MeshBasicMaterial({ color: 0x241c3a, side: THREE.BackSide });
outlineMaterial.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normalize(normal) * 0.028;');
};

const tmpColor = new THREE.Color();

/** A primitive with a flat colour, placed in its parent's space. */
export function part(geometry, color, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] } = {}) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  g.deleteAttribute('uv');
  g.applyMatrix4(
    new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s)),
  );
  tmpColor.set(color);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) tmpColor.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

export const merge = (parts) => mergeGeometries(parts, false);

export function mesh(parts, { shadow = true, receive = false, material = vertexToon } = {}) {
  const m = new THREE.Mesh(Array.isArray(parts) ? merge(parts) : parts, material);
  m.castShadow = shadow;
  m.receiveShadow = receive;
  return m;
}

export const sphere = (r, w = 20, h = 14, ...rest) => new THREE.SphereGeometry(r, w, h, ...rest);
export const cyl = (rt, rb, h, seg = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
export const box = (w, h, d, radius = 0.05) => new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 2.1, h / 2.1, d / 2.1));
export const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 16);
export const torus = (r, tube, arc = Math.PI * 2) => new THREE.TorusGeometry(r, tube, 8, 28, arc);
export const cone = (r, h, seg = 16) => new THREE.ConeGeometry(r, h, seg);

export function canvasTexture(w, h, draw, { repeat } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(...repeat);
  }
  return t;
}

/** Box whose UVs are in world units, so textures tile evenly on any size. */
export function worldBox(w, h, d, tile) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let face = 0; face < 6; face++)
    for (let i = face * 4; i < face * 4 + 4; i++) uv.setXY(i, (uv.getX(i) * sizes[face][0]) / tile, (uv.getY(i) * sizes[face][1]) / tile);
  return g;
}

/** Strut between two points. */
export function strut(a, b, r, color) {
  const d = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const len = d.length();
  const g = part(cyl(r, r, len, 6), color);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/** Free a scenery group's buffers and textures. The shared materials stay. */
export function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose();
    for (const m of [].concat(o.material ?? [])) {
      if (m === vertexToon || m === outlineMaterial) continue;
      m.map?.dispose();
      m.dispose();
    }
    o.dispose?.(); // instanced meshes
  });
}
