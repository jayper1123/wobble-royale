// three-mesh-bvh ray queries against the *visual* level. Used for the landing
// markers under fighters and for fading scenery that hides them. Never affects physics.
import * as THREE from 'three';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';

export class LevelProbe {
  constructor(walkables, occluders) {
    const prepare = (m) => {
      m.geometry.boundsTree ??= new MeshBVH(m.geometry);
      m.raycast = acceleratedRaycast;
    };
    walkables.forEach(prepare);
    occluders.forEach(prepare);
    this.walkables = walkables;
    this.occluders = occluders;
    this.ray = new THREE.Raycaster();
    this.ray.firstHitOnly = true;
    this.down = new THREE.Vector3(0, -1, 0);
    this.dir = new THREE.Vector3();
    this.hits = [];
  }

  /** Height of the first surface below a point, or null over a drop. */
  groundBelow(point) {
    this.ray.set(point, this.down);
    this.ray.far = 12;
    this.hits.length = 0;
    this.ray.intersectObjects(this.walkables, false, this.hits);
    return this.hits.length ? this.hits[0].point.y : null;
  }

  /** Fade any occluder standing between the camera and one of the points. */
  fade(camera, points, dt) {
    for (const o of this.occluders) {
      let blocked = false;
      for (const p of points) {
        this.dir.copy(p).sub(camera.position);
        const dist = this.dir.length();
        this.ray.set(camera.position, this.dir.divideScalar(dist));
        this.ray.far = dist - 0.7;
        this.hits.length = 0;
        this.ray.intersectObject(o, false, this.hits);
        if (this.hits.length) {
          blocked = true;
          break;
        }
      }
      o.material.opacity += ((blocked ? 0.28 : 1) - o.material.opacity) * Math.min(1, dt * 8);
    }
  }
}
