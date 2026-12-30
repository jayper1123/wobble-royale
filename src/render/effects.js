// Cartoon feedback: poofs, stars, splashes, comic words, confetti. No blood, ever.
import * as THREE from 'three';
import { canvasTexture } from './toon.js';

const dummy = new THREE.Object3D();
const color = new THREE.Color();

function pool(geometry, material, size, scene) {
  const m = new THREE.InstancedMesh(geometry, material, size);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  for (let i = 0; i < size; i++) m.setColorAt(i, color.set('#fff'));
  m.count = 0;
  scene.add(m);
  return { mesh: m, live: [], size };
}

function starGeometry() {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? 0.45 : 1;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s);
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.puffs = pool(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial(), 220, scene);
    this.stars = pool(starGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 90, scene);
    this.confetti = pool(new THREE.PlaneGeometry(1, 0.6), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 260, scene);
    this.orbits = [];
    this.words = [];
    this.textures = new Map();
  }

  #add(p, opts) {
    if (p.live.length >= p.size) p.live.shift();
    p.live.push({ age: 0, spin: Math.random() * 6, ...opts });
  }

  burst(kind, at, { n = 10, speed = 3, size = 0.18, life = 0.6, colors = ['#ffffff'], gravity = 0, up = 1 } = {}) {
    const p = kind === 'star' ? this.stars : kind === 'confetti' ? this.confetti : this.puffs;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.6);
      this.#add(p, {
        pos: new THREE.Vector3(at.x, at.y, at.z),
        vel: new THREE.Vector3(Math.cos(a) * s, (Math.random() - 0.3) * s + up, Math.sin(a) * s),
        size: size * (0.6 + Math.random() * 0.8),
        life: life * (0.7 + Math.random() * 0.6),
        color: colors[(Math.random() * colors.length) | 0],
        gravity,
      });
    }
  }

  poof(at, n = 12) {
    this.burst('puff', at, { n, speed: 2.6, size: 0.22, colors: ['#ffffff', '#f4ecff', '#fff3d6'] });
  }

  hit(at, big) {
    this.burst('star', at, { n: big ? 9 : 4, speed: big ? 6 : 3.5, size: big ? 0.3 : 0.18, life: 0.45, colors: ['#ffe14d', '#fff6b0', '#ff9a3c'] });
    this.burst('puff', at, { n: big ? 6 : 2, speed: 2, size: 0.14, life: 0.3 });
  }

  splash(at, small, colors = ['#8d8d9e', '#a9a9ba', '#76768a']) {
    this.burst('puff', at, { n: small ? 12 : 44, speed: small ? 2 : 4.2, up: small ? 2 : 5.5, size: small ? 0.12 : 0.24, life: 1, colors, gravity: -16 });
  }

  word(text, at, { color: fill = '#ffe14d', scale = 1 } = {}) {
    const key = text + fill;
    let tex = this.textures.get(key);
    if (!tex) {
      tex = canvasTexture(512, 160, (g, w, h) => {
        g.font = '104px "Lilita One", sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        g.lineWidth = 22;
        g.strokeStyle = '#2b2546';
        g.strokeText(text, w / 2, h / 2, w - 30);
        g.fillStyle = fill;
        g.fillText(text, w / 2, h / 2, w - 30);
      });
      this.textures.set(key, tex);
    }
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sprite.position.set(at.x, Math.max(at.y, -0.5) + 1.2, at.z);
    sprite.renderOrder = 10;
    this.scene.add(sprite);
    this.words.push({ sprite, age: 0, scale, tilt: (Math.random() - 0.5) * 0.3 });
    sprite.material.rotation = this.words.at(-1).tilt;
    if (this.words.length > 8) this.#dropWord(0);
  }

  #dropWord(i) {
    const [w] = this.words.splice(i, 1);
    this.scene.remove(w.sprite);
    w.sprite.material.dispose();
  }

  /** Stars circling a dizzy head, re-submitted every frame. */
  dizzy(headPos, time) {
    this.orbits.push({ pos: headPos, time });
  }

  clear() {
    for (const p of [this.puffs, this.stars, this.confetti]) p.live.length = 0;
    while (this.words.length) this.#dropWord(0);
  }

  update(dt, camera) {
    for (const p of [this.puffs, this.stars, this.confetti]) {
      let n = 0;
      p.live = p.live.filter((q) => (q.age += dt) < q.life);
      for (const q of p.live) {
        q.vel.y += q.gravity * dt;
        q.vel.multiplyScalar(Math.exp(-dt * (p === this.confetti ? 1.8 : 3)));
        if (p === this.confetti) q.vel.x += Math.sin(q.age * 6 + q.spin) * dt * 2;
        q.pos.addScaledVector(q.vel, dt);
        const k = q.age / q.life;
        dummy.position.copy(q.pos);
        if (p === this.stars) dummy.quaternion.copy(camera.quaternion);
        else dummy.rotation.set(q.age * 5 + q.spin, q.age * 3, q.spin);
        const s = p === this.confetti ? q.size : q.size * (k < 0.2 ? 0.5 + k * 2.5 : 1 - (k - 0.2) / 0.8);
        dummy.scale.setScalar(Math.max(s, 0.001));
        dummy.updateMatrix();
        p.mesh.setMatrixAt(n, dummy.matrix);
        p.mesh.setColorAt(n, color.set(q.color));
        n++;
      }
      if (p === this.stars) {
        for (const o of this.orbits) {
          for (let i = 0; i < 3 && n < p.size; i++) {
            const a = o.time * 5 + (i * Math.PI * 2) / 3;
            dummy.position.set(o.pos.x + Math.cos(a) * 0.55, o.pos.y + 0.62 + Math.sin(a * 2) * 0.06, o.pos.z + Math.sin(a) * 0.4);
            dummy.quaternion.copy(camera.quaternion);
            dummy.scale.setScalar(0.17);
            dummy.updateMatrix();
            p.mesh.setMatrixAt(n, dummy.matrix);
            p.mesh.setColorAt(n, color.set('#ffe14d'));
            n++;
          }
        }
        this.orbits.length = 0;
      }
      p.mesh.count = n;
      p.mesh.instanceMatrix.needsUpdate = true;
      p.mesh.instanceColor.needsUpdate = true;
    }
    for (let i = this.words.length - 1; i >= 0; i--) {
      const w = this.words[i];
      w.age += dt;
      if (w.age > 1) {
        this.#dropWord(i);
        continue;
      }
      const pop = w.age < 0.15 ? 0.4 + (w.age / 0.15) * 0.8 : 1.2 - Math.min(0.2, (w.age - 0.15) * 1.5);
      w.sprite.scale.set(3.4 * pop * w.scale, 1.06 * pop * w.scale, 1);
      w.sprite.position.y += dt * 0.6;
      w.sprite.material.opacity = w.age > 0.7 ? 1 - (w.age - 0.7) / 0.3 : 1;
    }
  }
}
