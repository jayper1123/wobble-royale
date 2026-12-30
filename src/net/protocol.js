// Wire format shared by client and server. No DOM, no three.js, no Node APIs.
import { emptyInput } from '../sim/input.js';
import { MAPS } from '../shared/roster.js';
import { MAX_PLAYERS } from '../shared/teams.js';
import { mapById } from '../sim/maps/index.js';

/** Bumped whenever messages change shape, so a tab from before an update says so. */
export const PROTOCOL = 4;
export const TICK_RATE = 60;
export const SNAPSHOT_EVERY = 2; // ticks, so 30 snapshots a second
export const INPUT_BATCH = 2; // input frames per message
export const NAME_MAX = 12;

export const STATES = ['normal', 'stunned', 'ko', 'thrown', 'hang', 'climbup', 'ladder', 'ride', 'out', 'duck'];
export const PHASES = ['intro', 'fight', 'roundEnd', 'matchEnd'];
const BUTTONS = ['jump', 'punchL', 'punchR', 'grab', 'headbutt', 'climb'];

// ---------------------------------------------------------------- names and codes

/** Printable, no markup characters, at most 12. Returns '' if nothing is left. */
export function cleanName(raw) {
  const s = String(raw ?? '')
    .replace(/[\p{C}<>&"'`]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return [...s].slice(0, NAME_MAX).join('').trim();
}

export function uniqueName(name, taken) {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const next = `${[...name].slice(0, NAME_MAX - suffix.length).join('').trim()}${suffix}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** A room code is exactly four digits, "0000" to "9999". Returns null for anything else. */
export function normalizeCode(raw) {
  const s = String(raw ?? '').trim();
  return /^\d{4}$/.test(s) ? s : null;
}

// ---------------------------------------------------------------- input frames

export function packInput(f) {
  let bits = 0;
  BUTTONS.forEach((b, i) => {
    if (f[b]) bits |= 1 << i;
  });
  return [Math.round(f.mx * 100), Math.round(f.mz * 100), bits, f.emote];
}

/** Never trusts the sender: anything malformed becomes a neutral value. */
export function unpackInput(a) {
  const f = emptyInput();
  if (!Array.isArray(a)) return f;
  const axis = (v) => (Number.isFinite(v) ? Math.max(-100, Math.min(100, v)) / 100 : 0);
  f.mx = axis(a[0]);
  f.mz = axis(a[1]);
  const bits = a[2] | 0;
  BUTTONS.forEach((b, i) => (f[b] = !!(bits & (1 << i))));
  f.emote = a[3] >= 1 && a[3] <= 4 ? a[3] | 0 : 0;
  return f;
}

// ---------------------------------------------------------------- snapshots

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const i16 = (v) => clamp(Math.round(v), -32767, 32767);
const u8 = (v) => clamp(Math.round(v), 0, 255);

class Writer {
  constructor(size) {
    this.buf = new ArrayBuffer(size);
    this.v = new DataView(this.buf);
    this.o = 0;
  }
  u8(x) { this.v.setUint8(this.o, x); this.o += 1; }
  i8(x) { this.v.setInt8(this.o, x); this.o += 1; }
  u16(x) { this.v.setUint16(this.o, x); this.o += 2; }
  i16(x) { this.v.setInt16(this.o, i16(x)); this.o += 2; }
  u32(x) { this.v.setUint32(this.o, x); this.o += 4; }
  f32(x) { this.v.setFloat32(this.o, x); this.o += 4; }
  vec(p) { this.i16(p.x * 100); this.i16(p.y * 100); this.i16(p.z * 100); }
  quat(q) { this.i16(q.x * 32767); this.i16(q.y * 32767); this.i16(q.z * 32767); this.i16(q.w * 32767); }
}

class Reader {
  constructor(data) {
    // ArrayBuffer in the browser, Buffer (a view) in Node.
    this.v = ArrayBuffer.isView(data) ? new DataView(data.buffer, data.byteOffset, data.byteLength) : new DataView(data);
    this.o = 0;
  }
  u8() { return this.v.getUint8(this.o++); }
  i8() { return this.v.getInt8(this.o++); }
  u16() { const x = this.v.getUint16(this.o); this.o += 2; return x; }
  i16() { const x = this.v.getInt16(this.o); this.o += 2; return x; }
  u32() { const x = this.v.getUint32(this.o); this.o += 4; return x; }
  f32() { const x = this.v.getFloat32(this.o); this.o += 4; return x; }
  vec() { return { x: this.i16() / 100, y: this.i16() / 100, z: this.i16() / 100 }; }
  quat() { return { x: this.i16() / 32767, y: this.i16() / 32767, z: this.i16() / 32767, w: this.i16() / 32767 }; }
}

/** Everything a client needs to draw one tick. `acks[i]` is the last input seq used for fighter i. */
export function encodeSnapshot(tick, match, acks) {
  const sim = match.sim;
  const nf = sim.fighters.length;
  const np = sim.props.length;
  const w = new Writer(64 + nf * 48 + np * 16);
  w.u32(tick);
  w.u32(sim.tick);
  w.u8(match.round);
  w.u8(match.attempt);
  w.u8(PHASES.indexOf(match.phase));
  w.i8(match.winner ?? -1);
  w.u16(Math.round(match.roundTime * 100));
  w.u8(MAPS.findIndex((m) => m.id === sim.map.id));
  w.u8(nf);
  w.u8(np);
  sim.map.write(w, sim);
  for (let i = 0; i < nf; i++) {
    const f = sim.fighters[i];
    w.u8(match.wins[i]);
    w.u8(u8(match.kos(i)));
    w.u32(acks[i] ?? 0);
    w.vec(f.body.translation());
    w.vec(f.body.linvel());
    w.quat(f.body.rotation());
    w.i16(Math.atan2(Math.sin(f.yaw), Math.cos(f.yaw)) * 10000);
    w.u8(STATES.indexOf(f.state));
    w.u8((f.grounded ? 1 : 0) | (f.groundKind === 'crate' ? 2 : 0) | (f.assist ? 4 : 0) | (f.slipUntil > sim.time ? 8 : 0));
    w.u8(u8(f.stamina * 255));
    w.u8(u8(f.airTime * 100));
    w.i8(f.heldBy ?? -1);
    w.i8(f.holding ? (f.holding.kind === 'fighter' ? f.holding.id : MAX_PLAYERS + f.holding.id) : -1);
    w.i8(f.punch ? f.punch.hand : -1);
    w.u8(f.punch ? u8(f.punch.t * 100) : 0);
    w.u8(f.butt ? u8(Math.min(f.butt.t * 100, 254)) : 255);
    w.u8(f.emote?.type ?? 0);
    const climb = f.state === 'hang' ? f.hang : f.state === 'climbup' ? f.climb : null;
    w.u8(climb ? climb.id : 255);
    w.u8(climb ? u8(climb.u * 255) : 0);
    w.i8(f.state === 'ride' ? f.mount : -1);
  }
  for (const p of sim.props) {
    w.vec(p.body.translation());
    w.quat(p.body.rotation());
    w.u8(p.gone ? 1 : 0);
    w.i8(p.heldBy ?? -1);
  }
  return new Uint8Array(w.buf, 0, w.o);
}

export function decodeSnapshot(data) {
  const r = new Reader(data);
  const s = { tick: r.u32(), roundTick: r.u32(), round: r.u8(), attempt: r.u8(), phase: PHASES[r.u8()], winner: r.i8() };
  if (s.winner < 0) s.winner = null;
  s.roundTime = r.u16() / 100;
  s.map = MAPS[r.u8()].id;
  const nf = r.u8();
  const np = r.u8();
  s.m = mapById(s.map).read(r);
  s.wins = [];
  s.kos = [];
  s.acks = [];
  s.fighters = [];
  s.props = [];
  for (let i = 0; i < nf; i++) {
    s.wins.push(r.u8());
    s.kos.push(r.u8());
    s.acks.push(r.u32());
    const f = { p: r.vec(), v: r.vec(), q: r.quat(), yaw: r.i16() / 10000, state: STATES[r.u8()] };
    const flags = r.u8();
    f.grounded = !!(flags & 1);
    f.groundKind = flags & 2 ? 'crate' : 'roof';
    f.assist = !!(flags & 4);
    f.slipping = !!(flags & 8);
    f.stamina = r.u8() / 255;
    f.airTime = r.u8() / 100;
    const heldBy = r.i8();
    f.heldBy = heldBy < 0 ? null : heldBy;
    const held = r.i8();
    f.holding = held < 0 ? null : held < MAX_PLAYERS ? { kind: 'fighter', id: held } : { kind: 'prop', id: held - MAX_PLAYERS };
    const hand = r.i8();
    const pt = r.u8() / 100;
    f.punch = hand < 0 ? null : { hand, t: pt };
    const bt = r.u8();
    f.butt = bt === 255 ? null : { t: bt / 100 };
    const emote = r.u8();
    f.emote = emote ? { type: emote } : null;
    const ledge = r.u8();
    const u = r.u8() / 255;
    f.hang = f.state === 'hang' && ledge !== 255 ? { id: ledge, u } : null;
    f.climb = f.state === 'climbup' && ledge !== 255 ? { id: ledge, u } : null;
    const mount = r.i8();
    f.mount = mount < 0 ? null : mount;
    s.fighters.push(f);
  }
  for (let i = 0; i < np; i++) {
    const p = { p: r.vec(), q: r.quat(), gone: r.u8() === 1 };
    const heldBy = r.i8();
    p.heldBy = heldBy < 0 ? null : heldBy;
    s.props.push(p);
  }
  return s;
}
