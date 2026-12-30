// Map choice in the lobby, and matches on maps other than the rooftop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initPhysics } from '../src/sim/sim.js';
import { RemoteMatch } from '../src/net/remoteMatch.js';
import { emptyInput } from '../src/sim/input.js';
import { sleep, until, server, party } from './helpers.js';

await initPhysics();

test('only the host picks the map; everyone sees it at once, late joiners too', async () => {
  const s = await server();
  const [host, guest] = await party(s, 'Host', 'Guest');
  assert.equal(host.room.map, 'rooftop');
  await guest.ask('options', { map: 'train' });
  assert.equal(s.app.rooms.get(host.code).map, 'rooftop', 'a guest cannot change it');
  await host.ask('options', { map: 'train' });
  await until(() => guest.room.map === 'train' && host.room.map === 'train', 1000);
  for (const junk of ['moon', '__proto__', 7, null]) await host.ask('options', { map: junk });
  assert.equal(s.app.rooms.get(host.code).map, 'train');
  const late = await s.client();
  assert.equal((await s.enter(late, 'join', { name: 'Late', code: host.code })).room.map, 'train');
  await s.close();
});

test('the host saved map comes with a new room', async () => {
  const s = await server();
  const host = await s.client();
  await s.enter(host, 'create', { name: 'Host', map: 'train' });
  assert.equal(host.room.map, 'train');
  await s.enter(host, 'create', { name: 'Host', map: 'moon' });
  assert.equal(host.room.map, 'rooftop');
  await s.close();
});

/** Ready up, start, wait for the winner and check the room came back the same. */
async function playThrough(host, everyone, map) {
  for (const c of everyone) await c.ask('ready', { ready: true });
  const before = host.starts.length;
  host.over = null;
  assert.equal((await host.ask('start')).ok, true);
  await until(() => host.starts.length > before);
  assert.equal(host.starts.at(-1).map, map);
  await until(() => host.over && host.room.phase === 'lobby', 40_000);
  assert.equal(host.latest().map, map);
  assert.equal(host.room.map, map, 'the lobby keeps the map');
  assert.ok(Math.max(...host.over.rows.map((r) => r.wins)) >= 2);
  return host.over;
}

test('a Pirate Ship match finishes online, with bot fill on and off', async () => {
  const s = await server({ speed: 30 });
  const [host, guest] = await party(s, 'Host', 'Guest');
  await host.ask('options', { map: 'pirate' });
  await until(() => guest.room.map === 'pirate', 1000);
  await playThrough(host, [host, guest], 'pirate');
  assert.ok(host.events.some((e) => e.type === 'out' && e.cause === 'sharks'));
  await host.ask('options', { botFill: false });
  assert.equal((await playThrough(host, [host, guest], 'pirate')).rows.length, 2);
  await s.close();
});

test('a Moving Train match finishes online, with bot fill on and off', async () => {
  const s = await server({ speed: 30 });
  const [host, guest] = await party(s, 'Host', 'Guest');
  await host.ask('options', { map: 'train' });
  const withBots = await playThrough(host, [host, guest], 'train');
  assert.equal(withBots.rows.length, 4);
  assert.ok(host.events.some((e) => e.type === 'out' && e.cause === 'tracks'));
  await host.ask('options', { botFill: false });
  const humans = await playThrough(host, [host, guest], 'train');
  assert.equal(humans.rows.length, 2);
  await s.close();
});

test('the client mirror follows the train: wind is predicted and the tunnel arrives', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  await host.ask('options', { map: 'train' });
  await host.ask('ready', { ready: true });
  let mirror = null;
  let queue = [];
  host.socket.on('start', (m) => (mirror = new RemoteMatch(m, (msg) => host.socket.emit('in', msg))));
  host.socket.on('snap', (d, e) => queue.push([d, e]));
  await host.ask('start');
  await until(() => mirror);
  assert.equal(mirror.sim.map.id, 'train');
  const game = s.app.rooms.get(host.code).game;
  game.match.bots = game.match.players.map((p) => (p.bot ? { update: () => emptyInput() } : null));
  const events = [];
  const run = async (ticks, input) => {
    for (let i = 0; i < ticks; i++) {
      for (const [d, e] of queue) mirror.push(d, e);
      queue = [];
      events.push(...mirror.step(input));
      await sleep(1000 / 60);
    }
  };
  await run(170, emptyInput());
  assert.equal(mirror.phase, 'fight');
  game.match.sim.m.nextTunnel = 0;
  game.match.sim.m.nextTurn = 999;
  await run(30, emptyInput());
  assert.ok(events.some((e) => e.type === 'tunnel' && e.stage === 'warn'));
  assert.equal(mirror.sim.m.tunnel.phase, 1);
  assert.equal(mirror.sim.map.mustDuck(mirror.sim), true);
  await run(30, { ...emptyInput(), grab: true });
  assert.equal(mirror.sim.fighters[mirror.me].state, 'duck', 'the server ducked us; the mirror shows it');
  mirror.sim.free();
  await s.close();
});

test('the client mirror follows the ship: it rolls with the server', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  await host.ask('options', { map: 'pirate' });
  await host.ask('ready', { ready: true });
  let mirror = null;
  let queue = [];
  host.socket.on('start', (m) => (mirror = new RemoteMatch(m, (msg) => host.socket.emit('in', msg))));
  host.socket.on('snap', (d, e) => queue.push([d, e]));
  await host.ask('start');
  await until(() => mirror);
  const game = s.app.rooms.get(host.code).game;
  game.match.bots = game.match.players.map((p) => (p.bot ? { update: () => emptyInput() } : null));
  const events = [];
  const run = async (ticks) => {
    for (let i = 0; i < ticks; i++) {
      for (const [d, e] of queue) mirror.push(d, e);
      queue = [];
      events.push(...mirror.step(emptyInput()));
      await sleep(1000 / 60);
    }
  };
  await run(170);
  game.match.sim.m.surge.next = 0;
  game.match.sim.m.cannon.next = 0;
  await run(170);
  assert.ok(events.some((e) => e.type === 'surge'));
  assert.ok(events.some((e) => e.type === 'cannon' && e.stage === 'warn'));
  assert.ok(Math.abs(mirror.sim.m.tilt - game.match.sim.m.tilt) < 0.03);
  // The gentle swell alone never passes 0.05.
  assert.ok(Math.abs(mirror.sim.m.tilt) > 0.06, `rolled ${mirror.sim.m.tilt}`);
  mirror.sim.free();
  await s.close();
});
