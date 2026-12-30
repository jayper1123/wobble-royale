// Renderer, lights, camera rig and quality tiers.
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, SMAAEffect, BloomEffect, VignetteEffect, HueSaturationEffect } from 'postprocessing';

const FORE_AFT = new THREE.Vector3(0, 0, 1);

const QUALITY = {
  low: { pixelRatio: 1, shadow: 0, post: false, outline: false },
  medium: { pixelRatio: 1.5, shadow: 1024, post: 'aa', outline: true },
  high: { pixelRatio: 2, shadow: 2048, post: 'full', outline: true },
};

export class Stage {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.5, 260);

    this.scene.add(new THREE.HemisphereLight('#dcecff', '#c79a86', 1.55));
    const sun = new THREE.DirectionalLight('#fff0d4', 1.75);
    sun.position.set(-9, 20, 11);
    sun.target.position.set(1, 0, 0);
    sun.shadow.camera.left = -19;
    sun.shadow.camera.right = 19;
    sun.shadow.camera.top = 15;
    sun.shadow.camera.bottom = -15;
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 48;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.035;
    sun.shadow.radius = 4;
    this.sun = sun;
    this.scene.add(sun, sun.target);

    this.tier = null;
    this.composer = null;
    this.drawStats = { calls: 0, triangles: 0 };
    this.renderer.info.autoReset = false;

    this.look = new THREE.Vector3(1, 0, -0.3);
    this.aim = new THREE.Vector3();
    this.distance = 27;
    this.shake = 0;
    /** The ship's roll. The camera turns against it, so the deck is seen to tilt. */
    this.roll = 0;
    /** Framing for the map on screen; the arena supplies it. */
    this.map = null;
  }

  setQuality(tier) {
    if (tier === this.tier) return;
    this.tier = tier;
    const q = QUALITY[tier];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    this.renderer.shadowMap.enabled = q.shadow > 0;
    this.sun.castShadow = q.shadow > 0;
    if (q.shadow) {
      this.sun.shadow.mapSize.set(q.shadow, q.shadow);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.composer?.dispose();
    this.composer = null;
    if (q.post) {
      this.composer = new EffectComposer(this.renderer, { multisampling: 0 });
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      const effects = [new SMAAEffect()];
      if (q.post === 'full') {
        effects.push(
          new BloomEffect({ intensity: 0.45, luminanceThreshold: 0.82, luminanceSmoothing: 0.15, mipmapBlur: true, radius: 0.6 }),
          new HueSaturationEffect({ saturation: 0.1 }),
          new VignetteEffect({ darkness: 0.32, offset: 0.28 }),
        );
      }
      this.composer.addPass(new EffectPass(this.camera, ...effects));
    }
    // Materials must recompile when shadows are switched on or off.
    this.scene.traverse((o) => {
      for (const m of [].concat(o.material ?? [])) m.needsUpdate = true;
    });
    this.resize();
  }

  get outlines() {
    return QUALITY[this.tier].outline;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = this.camera.aspect < 1 ? 50 : 36;
    this.camera.updateProjectionMatrix();
  }

  addShake(amount) {
    this.shake = Math.min(0.55, this.shake + amount);
  }

  /**
   * focus: points to keep in frame. Keeps the whole arena visible, drifting and
   * zooming a little as fighters spread out or bunch up.
   */
  frame(dt, focus, { shake = true, snap = false, mode = 'match', time = 0, zoom = 9 } = {}) {
    const portrait = this.camera.aspect < 1;
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const tanH = tanV * this.camera.aspect;
    const m = this.map;
    let x = m.cx;
    let z = m.cz;
    let y = 0;
    let want = 24;

    if (mode === 'match' && focus.length) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of focus) {
        const px = THREE.MathUtils.clamp(p.x, m.x0, m.x1);
        // Anyone up high (crate, scaffold) reads as further back, so make room above them.
        const pz = THREE.MathUtils.clamp(p.z - Math.max(0, p.y - 1) * 1.5, m.z0, m.z1);
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        z0 = Math.min(z0, pz);
        z1 = Math.max(z1, pz);
      }
      // Blend towards the arena centre so edges and hazards stay on screen.
      const keep = portrait ? 0.15 : 0.55;
      x = THREE.MathUtils.lerp((x0 + x1) / 2, m.cx, keep);
      z = THREE.MathUtils.lerp((z0 + z1) / 2, m.cz, keep) + (portrait ? 0 : 1);
      // Someone at the front edge must not end up hidden under the control bar.
      z = Math.max(z, z1 - 6.2);
      const halfW = Math.max((x1 - x0) / 2 + 3, portrait ? 6.5 : m.halfW);
      const halfD = Math.max((z1 - z0) / 2 + 3, 6.5);
      want = Math.max(halfW / tanH, (halfD * 0.72) / tanV) + 2;
      want = THREE.MathUtils.clamp(want, m.near ?? 20, portrait ? m.farPortrait : m.far);
    } else if (mode === 'menu') {
      x = portrait ? 0 : m.menuX + Math.sin(time * 0.12) * 1.5;
      want = portrait ? m.menuPortrait : m.menu;
      y = portrait ? -3 : 0;
    } else if (mode === 'closeup' && focus.length) {
      x = focus[0].x;
      y = focus[0].y + 0.1;
      z = focus[0].z;
      want = zoom;
    }

    const k = snap ? 1 : 1 - Math.exp(-dt * (mode === 'closeup' ? 3.5 : 2.6));
    this.look.x += (x - this.look.x) * k;
    this.look.y += (y - this.look.y) * k;
    this.look.z += (z - this.look.z) * k;
    this.distance += (want - this.distance) * k;

    const pitch = mode === 'closeup' ? 0.28 : portrait ? 0.78 : 0.66;
    this.camera.position.set(this.look.x, this.look.y + Math.sin(pitch) * this.distance, this.look.z + Math.cos(pitch) * this.distance);
    this.camera.position.applyAxisAngle(FORE_AFT, -this.roll);
    this.camera.up.set(0, 1, 0).applyAxisAngle(FORE_AFT, -this.roll);
    this.camera.lookAt(this.aim.copy(this.look).applyAxisAngle(FORE_AFT, -this.roll));
    this.shake *= Math.exp(-dt * 7);
    if (shake && this.shake > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shake;
      this.camera.position.y += (Math.random() - 0.5) * this.shake;
    }
  }

  render(dt) {
    this.renderer.info.reset();
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
    this.drawStats.calls = this.renderer.info.render.calls;
    this.drawStats.triangles = this.renderer.info.render.triangles;
  }
}
