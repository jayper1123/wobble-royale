// Sounds: which moments make one, and that the synth behaves (on a stand-in WebAudio).
import test, { afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../src/audio/audio.js';
import { cuesFor, MotionCues } from '../src/audio/cues.js';
import { RemoteMatch } from '../src/net/remoteMatch.js';
import { emptyInput } from '../src/sim/input.js';
import { Sim, initPhysics } from '../src/sim/sim.js';
import { sleep, until, server, party } from './helpers.js';

await initPhysics();

// ------------------------------------------------------------ stand-in WebAudio

const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { this.value = v; } });
const node = (extra = {}) => ({ connect: (to) => to, gain: param(), frequency: param(), Q: param(), ...extra });

class FakeContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.state = 'suspended';
    this.destination = node();
    this.sources = [];
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }
  createGain() { return node(); }
  createDynamicsCompressor() { return node(); }
  createBiquadFilter() { return node(); }
  createBuffer(channels, length) {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }
  createOscillator() { return this.#source(); }
  createBufferSource() { return this.#source(); }
  #source() {
    const s = node({ start: () => {}, stop: (at) => (s.stopAt = at ?? this.currentTime) });
    this.sources.push(s);
    return s;
  }
  /** Move time on and let finished sounds report it. */
  advance(seconds) {
    this.currentTime += seconds;
    for (const s of this.sources) {
      if (s.stopAt === undefined || s.stopAt > this.currentTime || s.done) continue;
      s.done = true;
      s.onended?.();
    }
  }
}

// The server runs on real timers, so give them back after each test.
afterEach(() => mock.timers.reset());

function engine(settings = {}) {
  mock.timers.enable({ apis: ['setInterval'] });
  globalThis.window = { AudioContext: FakeContext };
  const a = new AudioEngine({ sfxVol: 80, musicVol: 65, muted: false, ...settings });
  a.unlock();
  delete globalThis.window; // the physics engine looks for one, so don't leave a fake lying about
  return a;
}

/** How many sound sources a call starts. */
const made = (a, fn) => {
  const before = a.ctx.sources.length;
  fn();
  return a.ctx.sources.length - before;
};

// ------------------------------------------------------------------ which sounds

const EVENTS = [
  { type: 'jump' }, { type: 'land' }, { type: 'swing' }, { type: 'punch' }, { type: 'headbutt' }, { type: 'grab' },
  { type: 'throw', charge: 1 }, { type: 'thunk' }, { type: 'tap' }, { type: 'ledge' }, { type: 'climbup' }, { type: 'ride' },
  { type: 'ko' }, { type: 'wake' }, { type: 'escape' }, { type: 'emote', emote: 2 }, { type: 'net' }, { type: 'splash' },
  { type: 'out', cause: 'fall' }, { type: 'out', cause: 'sharks' }, { type: 'roundEnd' }, { type: 'count' }, { type: 'go' },
  { type: 'tunnel', stage: 'warn' }, { type: 'tunnel', stage: 'pass' }, { type: 'cannon', stage: 'warn' }, { type: 'cannon', stage: 'fire' },
  { type: 'bridge', stage: 'warn' }, { type: 'turn' }, { type: 'surge' }, { type: 'gust', stage: 'warn' }, { type: 'wave', stage: 'crash' },
  { type: 'swept' }, { type: 'blasted' }, { type: 'duck' },
];

test('every action and hazard has a sound, and the synth can play it', () => {
  const a = engine();
  for (const e of EVENTS) {
    const cues = cuesFor(e);
    assert.ok(cues.length, `${e.type} ${e.stage ?? ''} is silent`);
    for (const { name, opts } of cues) {
      a.ctx.advance(10);
      assert.ok(made(a, () => a.play(name, opts)) > 0, `no synth for "${name}"`);
    }
  }
  for (const name of ['step', 'rung', 'slip', 'scream', 'ui', 'fanfare']) {
    a.ctx.advance(10);
    assert.ok(made(a, () => a.play(name)) > 0, `no synth for "${name}"`);
  }
  assert.deepEqual(cuesFor({ type: 'newRound' }), []);
  assert.deepEqual(cuesFor({ type: 'out', cause: 'fall' }).map((c) => c.name), ['out']);
  assert.deepEqual(cuesFor({ type: 'roundEnd' }).map((c) => c.name), ['roundwin']);
});

test("other players' actions are quieter; big moments are full volume for everyone", () => {
  assert.equal(cuesFor({ type: 'jump', id: 3 }, { me: 3 })[0].opts.far, false);
  assert.equal(cuesFor({ type: 'jump', id: 5 }, { me: 3 })[0].opts.far, true);
  for (const e of [{ type: 'out', id: 5, cause: 'fall' }, { type: 'ko', id: 5 }, { type: 'cannon', stage: 'fire' }]) {
    assert.equal(cuesFor(e, { me: 3 })[0].opts.far, false);
  }
});

test('footsteps, rungs, slips and screams come from how fighters move', () => {
  const cues = new MotionCues();
  const still = { state: 'normal', x: 0, y: 1, z: 0, grounded: true, slipping: false };
  const run = (fighter, ticks, move = () => ({})) => {
    const names = [];
    for (let i = 0; i < ticks; i++) {
      Object.assign(fighter, move(fighter));
      names.push(...cues.update([fighter], 1 / 60).map((c) => c.name));
    }
    return names;
  };
  const f = { ...still };
  assert.deepEqual(run(f, 30), []);
  const steps = run(f, 60, (w) => ({ x: w.x + 5 / 60 })); // a second at a run
  assert.ok(steps.length >= 3 && steps.length <= 6 && steps.every((n) => n === 'step'), steps.join());
  assert.deepEqual(run(f, 1, () => ({ x: -8 })), [], 'a respawn is not a footstep');
  assert.deepEqual(run(f, 5, () => ({ slipping: true })), ['slip']);
  const climbed = run(f, 60, (w) => ({ state: 'ladder', slipping: false, y: w.y + 2 / 60 }));
  assert.ok(climbed.length >= 3 && climbed.every((n) => n === 'rung'), climbed.join());
  assert.deepEqual(run(f, 40, (w) => ({ state: 'normal', grounded: false, y: w.y - 0.2 })), ['scream'], 'once per fall');
});

// ---------------------------------------------------------------------- the mix

test('rapid punching does not pile up into noise', () => {
  const a = engine();
  let punches = 0;
  // Eight fighters punching on every tick for two seconds.
  for (let tick = 0; tick < 120; tick++) {
    for (let i = 0; i < 8; i++) punches += made(a, () => a.play('punch', { far: i > 0 })) > 0 ? 1 : 0;
    a.ctx.advance(1 / 60);
  }
  assert.ok(punches <= 48, `${punches} punch sounds from 960 punches`);
  assert.ok(punches >= 10);
  // With plenty already sounding, chatter gives way but a knockout does not.
  for (let i = 0; i < 40; i++) {
    a.ctx.advance(0.001);
    a.last = {};
    a.play('punch');
  }
  a.last = {};
  assert.equal(made(a, () => a.play('jump')), 0);
  assert.ok(made(a, () => a.play('out')) > 0);
});

test('volume sliders and mute set the levels', () => {
  const a = engine({ sfxVol: 50, musicVol: 0 });
  assert.equal(a.sfx.gain.value, 0.35);
  assert.equal(a.music.gain.value, 0);
  a.settings.muted = true;
  a.apply();
  assert.equal(a.sfx.gain.value, 0);
  assert.equal(made(a, () => a.play('punch')), 0);
});

test('nothing sounds, and nothing breaks, before the first tap', () => {
  const a = new AudioEngine({ sfxVol: 80, musicVol: 65, muted: false });
  a.ambience('train');
  a.play('punch');
  a.apply();
  a.background(true);
  assert.equal(a.ctx, null);
});

test('each map has its own background, which changes with the map', () => {
  const a = engine();
  for (const map of ['rooftop', 'train', 'pirate']) {
    const before = a.ctx.sources.length;
    a.ambience(map, 1);
    a.ctx.advance(0.1);
    assert.equal(a.bed.map, map);
    assert.ok(a.bed.nodes.length >= 1);
    let oneShots = 0;
    for (let i = 0; i < 600; i++) {
      // half a minute of scenery: crane and horns, rail joints, gulls and timbers
      a.ctx.advance(0.05);
      const n = a.ctx.sources.length;
      mock.timers.tick(60);
      if (a.settings.musicVol) a.settings.musicVol = 0;
      oneShots += a.ctx.sources.length - n;
    }
    assert.ok(a.ctx.sources.length > before && oneShots > 20, `${map} is silent`);
  }
  const pirate = a.bed.nodes;
  a.ambience('rooftop', 0.3);
  assert.ok(pirate.every((n) => n.stopAt !== undefined), 'the old loops stop');
});

// ----------------------------------------------------------------------- online

test('hazards warn and fire with events the sounds hang from', () => {
  for (const [id, wanted] of [['train', ['tunnel:warn', 'tunnel:pass']], ['pirate', ['cannon:warn', 'cannon:fire']]]) {
    const sim = new Sim({ seed: 1, count: 1, map: id });
    const seen = new Set();
    for (let i = 0; i < 60 * 90 && !wanted.every((w) => seen.has(w)); i++) {
      for (const e of sim.step([emptyInput()])) {
        seen.add(`${e.type}:${e.stage}`);
        if (e.type === 'tunnel' || e.type === 'cannon') assert.ok(cuesFor(e).length);
      }
    }
    for (const w of wanted) assert.ok(seen.has(w), `${id} never sent ${w}`);
    sim.free();
  }
});

test('every player is sent the same knockouts, eliminations and round wins', async () => {
  const s = await server({ speed: 30 });
  const [host, guest] = await party(s, 'Host', 'Guest');
  await host.ask('ready', { ready: true });
  await guest.ask('ready', { ready: true });
  const started = await host.ask('start');
  assert.equal(started.ok, true, started.error);
  await until(() => host.over && guest.over, 40_000);
  const big = (c) => c.events.filter((e) => ['ko', 'out', 'roundEnd', 'cannon', 'tunnel'].includes(e.type));
  assert.deepEqual(big(host), big(guest));
  assert.ok(big(host).some((e) => e.type === 'out'));
  assert.ok(big(host).filter((e) => e.type === 'roundEnd').length >= 3);
  await s.close();
});

test('your own punch and jump sound at once online, and only once', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  await host.ask('ready', { ready: true });
  let mirror = null;
  let queue = [];
  host.socket.on('start', (m) => (mirror = new RemoteMatch(m, (msg) => host.socket.emit('in', msg))));
  host.socket.on('snap', (d, e) => queue.push([d, e]));
  await host.ask('start');
  await until(() => mirror);
  const game = s.app.rooms.get(host.code).game;
  game.match.bots = game.match.players.map((p) => (p.bot ? { update: () => emptyInput() } : null));
  const run = async (ticks, input = emptyInput()) => {
    const seen = [];
    for (let i = 0; i < ticks; i++) {
      for (const [d, e] of queue) mirror.push(d, e);
      queue = [];
      seen.push(...mirror.step(input));
      await sleep(1000 / 60);
    }
    return seen;
  };
  await run(180);
  assert.equal(mirror.phase, 'fight');
  for (const [key, type] of [['punchL', 'swing'], ['jump', 'jump']]) {
    const mine = (list) => list.filter((e) => e.type === type && e.id === mirror.me);
    const first = mine(await run(2, { ...emptyInput(), [key]: true }));
    assert.equal(first.length, 1, `${type} is heard on the key press`);
    assert.equal(mine(await run(40)).length, 0, `${type} is not repeated when the server reports it`);
  }
  mirror.sim.free();
  await s.close();
});
