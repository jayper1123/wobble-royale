// Collision groups shared by the sim and its maps.
import RAPIER from '@dimforge/rapier3d-compat';

export const ALL = 0xffff;
// A fighter's only membership bit is its own, so "don't collide with whoever is
// holding you" is a single bit cleared from the held collider's filter.
export const G_STATIC = 1;
export const G_PROP = 4;
export const fighterBit = (i) => 8 << i;
export const groups = (member, filter) => ((member << 16) | filter) >>> 0;

/** An immovable box, given by its centre and half sizes. */
export function fixedBox(world, x, y, z, hx, hy, hz) {
  return world.createCollider(
    RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.8).setCollisionGroups(groups(G_STATIC, ALL)),
  );
}
