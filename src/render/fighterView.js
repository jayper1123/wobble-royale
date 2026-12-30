// The wobble. The sim gives one body per fighter; head, hands and feet here are
// springs that lag, overshoot and flop around it. Visual only, so it never needs syncing.
import * as THREE from 'three';
import { part, mesh, merge, sphere, cyl, box, torus, outlineMaterial } from './toon.js';
import { outfit, spiralTexture } from './skins.js';

const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const tmp = V();
const tmp2 = V();
const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
let spiral;

const limbGeo = (r, color) => part(cyl(r, r * 0.9, 1, 10, true), color, { p: [0, 0.5, 0] });

function outlined(geometry) {
  const m = mesh(geometry);
  const o = new THREE.Mesh(geometry, outlineMaterial);
  o.userData.outline = true;
  m.add(o);
  return m;
}

function makeSpring(k, damp, max) {
  return { p: V(), v: V(), k, damp, max, set: false };
}

export class FighterView {
  constructor({ skin, color, tone }) {
    this.group = new THREE.Group();
    this.root = new THREE.Object3D(); // transform only; parts live in world space
    this.quat = new THREE.Quaternion();
    this.phase = 0;
    this.time = Math.random() * 10;
    this.lean = new THREE.Vector2();
    this.lastVel = V();
    this.squash = 0;

    const { head, torso, look } = outfit(skin, color, tone);
    this.torso = outlined(merge(torso));
    this.head = outlined(merge(head));
    this.#buildFace();
    this.arms = [0, 1].map(() => outlined(limbGeo(0.105, look.arm)));
    this.legs = [0, 1].map(() => outlined(limbGeo(0.13, look.leg)));
    this.hands = [0, 1].map((i) =>
      outlined(merge([part(sphere(0.16 * look.handScale), look.hand), part(sphere(0.075 * look.handScale), look.hand, { p: [i ? -0.11 : 0.11, 0.07, 0.05] })])),
    );
    this.feet = [0, 1].map(() => outlined(merge([part(box(0.28, 0.19, 0.42, 0.09), look.foot, { p: [0, 0, 0.06] })])));
    this.group.add(this.torso, this.head, ...this.arms, ...this.legs, ...this.hands, ...this.feet);

    this.spring = {
      head: makeSpring(260, 15, 0.2),
      hands: [makeSpring(190, 13, 0.85), makeSpring(190, 13, 0.85)],
      feet: [makeSpring(320, 20, 0.62), makeSpring(320, 20, 0.62)],
    };
  }

  #buildFace() {
    spiral ??= spiralTexture();
    const eyes = [];
    for (const x of [-0.16, 0.16]) {
      eyes.push(part(sphere(0.115), '#ffffff', { p: [x, 0.08, 0.385] }));
      eyes.push(part(sphere(0.055), '#241c3a', { p: [x * 0.92, 0.075, 0.485] }));
      eyes.push(part(sphere(0.018, 8, 6), '#ffffff', { p: [x * 0.92 + 0.02, 0.105, 0.535] }));
    }
    this.eyes = mesh(eyes, { shadow: false });
    this.dizzy = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ map: spiral, transparent: true });
    this.spirals = [-0.17, 0.17].map((x) => {
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.14, 24), mat);
      m.position.set(x, 0.08, 0.5);
      m.rotation.y = x * 1.2;
      this.dizzy.add(m);
      return m;
    });
    this.smile = mesh([part(torus(0.11, 0.028, Math.PI), '#5b2030', { p: [0, -0.18, 0.43], r: [0.35, 0, Math.PI] })], { shadow: false });
    this.scream = mesh([part(sphere(0.11), '#5b2030', { p: [0, -0.22, 0.41], s: [0.9, 1.15, 0.45] })], { shadow: false });
    this.tongue = mesh(
      [
        part(torus(0.1, 0.028, Math.PI), '#5b2030', { p: [0, -0.2, 0.425], r: [0.35, 0, Math.PI] }),
        part(sphere(0.07), '#ff7b93', { p: [0.06, -0.3, 0.41], s: [1, 1.3, 0.5] }),
      ],
      { shadow: false },
    );
    this.head.add(this.eyes, this.dizzy, this.smile, this.scream, this.tongue);
    this.#face('normal');
  }

  #face(mood) {
    this.eyes.visible = mood !== 'dizzy';
    this.dizzy.visible = mood === 'dizzy';
    this.smile.visible = mood === 'normal';
    this.scream.visible = mood === 'scream';
    this.tongue.visible = mood === 'dizzy';
  }

  setOutline(on) {
    this.group.traverse((o) => {
      if (o.userData.outline) o.visible = on;
    });
  }

  /**
   * s: { pos, quat, vel, yaw, state, held, grounded, punch, butt, emote, holdPoint, ledge, stateT, win }
   */
  update(dt, s) {
    this.time += dt;
    const t = this.time;
    const tumbling = s.state === 'ko' || s.state === 'thrown';
    const speed = Math.hypot(s.vel.x, s.vel.z);

    // Lean into acceleration, with a little overshoot.
    const ax = THREE.MathUtils.clamp((s.vel.x - this.lastVel.x) / Math.max(dt, 0.008), -60, 60);
    const az = THREE.MathUtils.clamp((s.vel.z - this.lastVel.z) / Math.max(dt, 0.008), -60, 60);
    this.lastVel.copy(s.vel);
    this.lean.x += (ax * 0.006 + s.vel.x * 0.028 - this.lean.x) * Math.min(1, dt * 9);
    this.lean.y += (az * 0.006 + s.vel.z * 0.028 - this.lean.y) * Math.min(1, dt * 9);

    const target = tmpQ.setFromAxisAngle(UP, s.yaw);
    if (tumbling) target.premultiply(s.quat);
    else {
      const sway = Math.sin(t * 3.1) * 0.03 + (s.emote === 2 || s.win ? Math.sin(t * 9) * 0.22 : 0);
      target.premultiply(new THREE.Quaternion().setFromEuler(tmpE.set(this.lean.y, 0, -this.lean.x + sway)));
      if (s.win) target.multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.sin(t * 2.2) * 0.9));
      if (s.state === 'hang') target.premultiply(new THREE.Quaternion().setFromEuler(tmpE.set(0, 0, Math.sin(t * 4) * 0.08)));
    }
    if (s.held && s.state === 'ko') this.quat.copy(target);
    else this.quat.slerp(target, 1 - Math.exp(-dt * (tumbling ? 25 : 14)));

    const root = this.root;
    root.position.copy(s.pos);
    // A knocked-out body lies on its side; lift the art so it doesn't sink into the floor.
    if (tumbling) root.position.y += 0.08;
    if (s.state === 'duck') root.position.y -= 0.24;
    if (s.win) root.position.y += Math.abs(Math.sin(t * 6)) * 0.45;
    root.quaternion.copy(this.quat);
    root.updateMatrix();
    const at = (x, y, z, out = V()) => out.set(x, y, z).applyMatrix4(root.matrix);

    this.phase += dt * speed * 2.4;
    const amp = s.grounded ? Math.min(1, speed / 4) : 0;
    const air = !s.grounded && s.state === 'normal';

    const hand = [
      [-0.6, -0.3 + Math.sin(t * 2.3) * 0.03, 0.06],
      [0.6, -0.3 + Math.sin(t * 2.3 + 1) * 0.03, 0.06],
    ];
    const foot = [
      [-0.21, -0.8, 0.02],
      [0.21, -0.8, 0.02],
    ];
    const head = [0, 0.56, 0.02];
    const handWorld = [null, null];
    let stiff = 1;

    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const ph = this.phase + i * Math.PI;
      foot[i][2] += Math.sin(ph) * 0.34 * amp;
      foot[i][1] += Math.max(0, Math.cos(ph)) * 0.24 * amp;
      hand[i][2] -= Math.sin(ph) * 0.4 * amp;
      hand[i][1] += 0.1 * amp;
      if (air) {
        hand[i] = [side * 0.72, 0.3 + Math.sin(t * 14 + i * 3) * 0.12, 0];
        foot[i] = [side * 0.25, -0.68, side * 0.16];
      }
    }

    if (s.state === 'stunned') {
      for (let i = 0; i < 2; i++) hand[i] = [(i ? 1 : -1) * 0.7, 0.1 + Math.sin(t * 17 + i * 2) * 0.25, -0.2];
      head[2] -= 0.14;
    }
    if (s.held && s.state !== 'ko') {
      for (let i = 0; i < 2; i++) {
        hand[i] = [(i ? 1 : -1) * 0.65, 0.3 + Math.sin(t * 19 + i * Math.PI) * 0.4, 0.2];
        foot[i] = [(i ? 1 : -1) * 0.24, -0.72, Math.sin(t * 17 + i * Math.PI) * 0.45];
      }
    }
    if (s.state === 'thrown') {
      for (let i = 0; i < 2; i++) {
        hand[i] = [(i ? 1 : -1) * 0.75, Math.sin(t * 22 + i * 2.5) * 0.6, Math.cos(t * 19 + i) * 0.4];
        foot[i] = [(i ? 1 : -1) * 0.35, -0.7, Math.sin(t * 20 + i * Math.PI) * 0.4];
      }
    }

    if (s.punch) {
      const i = s.punch.hand;
      const out = s.punch.t > 0.05 && s.punch.t < 0.18;
      hand[i] = out ? [(i ? 1 : -1) * 0.14, 0.1, 1.2] : [(i ? 1 : -1) * 0.5, 0.02, -0.2];
      stiff = 4;
    }
    if (s.butt !== null) {
      const fwd = s.butt > 0.08 ? 0.5 : -0.25;
      head[2] += fwd;
      head[1] -= fwd > 0 ? 0.12 : 0;
      for (let i = 0; i < 2; i++) hand[i] = [(i ? 1 : -1) * 0.62, 0, -0.5];
    }

    if (s.holdPoint) {
      tmp2.set(1, 0, 0).applyQuaternion(this.quat);
      for (let i = 0; i < 2; i++) handWorld[i] = V().copy(s.holdPoint).addScaledVector(tmp2, (i ? 1 : -1) * 0.34);
    }
    if (s.ledge) {
      for (let i = 0; i < 2; i++) handWorld[i] = V().copy(s.ledge.point).addScaledVector(s.ledge.along, (i ? 1 : -1) * 0.28);
      for (let i = 0; i < 2; i++) foot[i] = [(i ? 1 : -1) * 0.22, -0.82, Math.sin(t * (s.state === 'climbup' ? 24 : 5) + i * Math.PI) * 0.25];
    }
    if (s.state === 'ladder') {
      for (let i = 0; i < 2; i++) {
        const up = Math.sin(s.pos.y * 7 + i * Math.PI) * 0.22;
        hand[i] = [(i ? 1 : -1) * 0.28, 0.4 + up, 0.45];
        foot[i] = [(i ? 1 : -1) * 0.22, -0.7 - up, 0.2];
      }
    }
    if (s.state === 'ride') {
      for (let i = 0; i < 2; i++) {
        hand[i] = [(i ? 1 : -1) * 0.3, -0.05, 0.55];
        foot[i] = [(i ? 1 : -1) * 0.5, -0.75, 0.25];
      }
    }

    if (s.emote === 1) hand[1] = [0.55 + Math.sin(t * 13) * 0.3, 0.85, 0.1];
    if (s.emote === 2 || s.win) {
      const beat = Math.sin(t * 9);
      hand[0] = [-0.7, beat > 0 ? 0.7 : -0.25, 0.15];
      hand[1] = [0.7, beat > 0 ? -0.25 : 0.7, 0.15];
      foot[beat > 0 ? 0 : 1][1] += 0.18;
    }
    if (s.emote === 3) {
      const pump = 0.06 * Math.sin(t * 7);
      for (let i = 0; i < 2; i++) hand[i] = [(i ? 1 : -1) * (0.52 + pump), 0.52 + pump, 0.1];
    }
    if (s.emote === 4) {
      const ha = Math.abs(Math.sin(t * 14));
      hand[1] = [0.2, 0.15, 1.15];
      hand[0] = [-0.15, -0.28, 0.45];
      head[1] += ha * 0.08 - 0.03;
      head[2] -= 0.08;
    }

    // Flat to the floor, hanging on for dear life.
    if (s.state === 'duck') {
      for (let i = 0; i < 2; i++) {
        hand[i] = [(i ? 1 : -1) * 0.5, -0.56, 0.62];
        foot[i] = [(i ? 1 : -1) * 0.42, -0.57, -0.28];
      }
      head[1] = 0.3;
      head[2] = 0.3;
    }

    // Dizzy heads roll around.
    if (s.state === 'ko') {
      head[0] += Math.sin(t * 6) * 0.08;
    }

    const anchorsHand = [at(-0.4, 0.1, 0), at(0.4, 0.1, 0)];
    const anchorsFoot = [at(-0.18, -0.42, 0), at(0.18, -0.42, 0)];
    const headTarget = at(head[0], head[1], head[2]);
    this.#spring(this.spring.head, headTarget, headTarget, dt, tumbling ? 0.6 : 1, 0);
    const floppy = s.state === 'ko' && !s.held ? 0.12 : s.state === 'ko' ? 0.08 : 1;
    const gravity = floppy < 1 ? -16 : 0;
    for (let i = 0; i < 2; i++) {
      this.#spring(this.spring.hands[i], handWorld[i] ?? at(...hand[i]), anchorsHand[i], dt, handWorld[i] ? 3 : floppy * stiff, gravity, handWorld[i] ? 1.3 : 0);
      this.#spring(this.spring.feet[i], at(...foot[i]), anchorsFoot[i], dt, floppy, gravity);
    }

    this.torso.position.copy(root.position);
    this.torso.quaternion.copy(this.quat);
    const breathe = 1 + Math.sin(t * 3) * 0.012 + (s.emote === 3 ? 0.08 : 0);
    if (s.state === 'duck') this.torso.scale.set(1.14, 0.7, 1.14);
    else this.torso.scale.set(breathe, 2 - breathe, breathe);

    const hp = this.spring.head.p;
    this.head.position.copy(hp);
    tmp.copy(hp).sub(headTarget);
    this.head.quaternion.copy(this.quat).premultiply(tmpQ.setFromEuler(tmpE.set(tmp.z * 1.6, 0, -tmp.x * 1.6)));

    for (let i = 0; i < 2; i++) {
      const h = this.spring.hands[i].p;
      this.#limb(this.arms[i], anchorsHand[i], h);
      this.hands[i].position.copy(h);
      this.hands[i].quaternion.copy(this.quat);
      const f = this.spring.feet[i].p;
      this.#limb(this.legs[i], anchorsFoot[i], f);
      this.feet[i].position.copy(f);
      this.feet[i].quaternion.copy(this.quat);
    }

    const scared = s.state === 'thrown' || s.held || s.state === 'hang' || s.state === 'duck' || (!s.grounded && s.vel.y < -6) || s.butt !== null || s.emote === 4;
    this.#face(s.state === 'ko' ? 'dizzy' : scared ? 'scream' : 'normal');
    for (const [i, m] of this.spirals.entries()) m.rotation.z = t * (i ? -7 : 7);
  }

  #spring(sp, target, anchor, dt, stiffness, gravity, stretch = 0) {
    if (!sp.set || sp.p.distanceToSquared(target) > 9) {
      sp.p.copy(target);
      sp.v.set(0, 0, 0);
      sp.set = true;
      return;
    }
    // Two sub-steps keep the stiff punch spring stable at low frame rates.
    const h = Math.min(dt, 1 / 30) / 2;
    const k = sp.k * stiffness;
    const damp = sp.damp * Math.sqrt(Math.max(stiffness, 0.35));
    for (let i = 0; i < 2; i++) {
      sp.v.addScaledVector(tmp.copy(target).sub(sp.p), k * h);
      sp.v.y += gravity * h;
      sp.v.multiplyScalar(Math.exp(-damp * h));
      sp.p.addScaledVector(sp.v, h);
    }
    tmp.copy(sp.p).sub(anchor);
    const max = anchor === target ? sp.max : sp.max + stretch;
    const len = tmp.length();
    if (len > max) sp.p.copy(anchor).addScaledVector(tmp, max / len);
  }

  #limb(m, from, to) {
    tmp.copy(to).sub(from);
    const len = tmp.length() || 0.001;
    m.position.copy(from);
    m.quaternion.setFromUnitVectors(UP, tmp.divideScalar(len));
    m.scale.set(1, len, 1);
  }

  reset() {
    for (const s of [this.spring.head, ...this.spring.hands, ...this.spring.feet]) s.set = false;
  }

  dispose() {
    this.group.traverse((o) => o.geometry?.dispose());
    this.group.removeFromParent();
  }
}

