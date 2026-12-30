// Skins and touch-control layout: things that can be checked without a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { outfit } from '../src/render/skins.js';
import { merge } from '../src/render/toon.js';
import { SKINS, LOCKED_SKINS, COLORS } from '../src/shared/roster.js';
import { touchLayout } from '../src/input/touchLayout.js';

const NEW = ['Rabbi', 'Principal', 'Lifeguard', 'Astronaut', 'Sumo', 'Chicken Suit', 'Goalie'];

test('every skin builds, and shows the player colour', () => {
  assert.equal(SKINS.length, 11);
  for (const name of NEW) {
    assert.ok(SKINS.some((s) => s.name === name), `${name} is playable`);
    assert.ok(!LOCKED_SKINS.includes(name), `${name} is not also locked`);
  }
  const want = new THREE.Color(COLORS[1].hex);
  const shapes = new Set();
  for (const { id } of SKINS) {
    const { head, torso, look } = outfit(id, COLORS[1].hex, '#ffd2a8');
    const geometry = [merge(head), merge(torso)];
    assert.ok(geometry.every(Boolean), `${id} merges into one mesh`);
    const colours = geometry.flatMap((g) => Array.from(g.attributes.color.array));
    let found = false;
    for (let i = 0; i < colours.length && !found; i += 3) {
      found = Math.abs(colours[i] - want.r) + Math.abs(colours[i + 1] - want.g) + Math.abs(colours[i + 2] - want.b) < 1e-3;
    }
    assert.ok(found, `${id} wears the player colour`);
    assert.ok(look.arm && look.leg && look.hand && look.foot);
    shapes.add(`${geometry[0].attributes.position.count}/${geometry[1].attributes.position.count}`);
  }
  assert.equal(shapes.size, SKINS.length, 'no two skins are the same model');
});

// CSS sizes of real devices, both ways up.
const SCREENS = [[375, 667], [390, 844], [430, 932], [744, 1133], [820, 1180], [1024, 1366]].flatMap(([a, b]) => [[a, b], [b, a]]);

test('touch buttons: bigger on tablets, never overlapping, Punch and Jump swapped', () => {
  for (const [w, h] of SCREENS) {
    const { pad, buttons, size } = touchLayout(w, h);
    const list = Object.entries(buttons);
    const centre = (b) => [b.right + b.size / 2, b.bottom + b.size / 2];
    for (const [name, b] of list) {
      assert.ok(b.right >= 0 && b.bottom >= 0 && b.right + b.size <= pad.width && b.bottom + b.size <= pad.height, `${name} inside the pad at ${w}x${h}`);
      assert.ok(b.size >= 52, `${name} is big enough to hit at ${w}x${h}`);
    }
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i][1], list[j][1]];
        const gap = Math.hypot(centre(a)[0] - centre(b)[0], centre(a)[1] - centre(b)[1]) - (a.size + b.size) / 2;
        assert.ok(gap >= 4, `${list[i][0]} and ${list[j][0]} are ${gap.toFixed(1)}px apart at ${w}x${h}`);
      }
    }
    // Punch sits up and to the left, where Jump used to be.
    assert.ok(centre(buttons.punch)[0] > centre(buttons.jump)[0] && centre(buttons.punch)[1] > centre(buttons.jump)[1]);
    // The joystick zone is the left 46% of the screen: the pad stays clear of it.
    assert.ok(w - 8 - pad.width >= w * 0.46, `pad clear of the joystick at ${w}x${h}`);
    // And it leaves the score cards at the top alone.
    assert.ok(pad.height + 10 <= h * 0.55, `pad stays in the lower part at ${w}x${h}`);
    if (Math.min(w, h) >= 700) assert.ok(size >= 100, 'tablets get clearly bigger buttons');
    else assert.ok(size <= 90, 'phones stay compact');
  }
});
