// The client's view of a match the server is running. It offers the same fields the
// renderer reads from a local Match and Sim, filled from snapshots about 100 ms in
// the past. Only your own movement is predicted; grabs, hits and throws never are.
import { Sim } from '../sim/sim.js';
import { PROP_KINDS } from '../sim/arenaData.js';
import { mapById } from '../sim/maps/index.js';
import { DT, ROUND, PUNCH } from '../sim/constants.js';
import { emptyInput } from '../sim/input.js';
import { decodeSnapshot, packInput, INPUT_BATCH } from './protocol.js';

export const DELAY_TICKS = 6; // 100 ms
const REPLAY_LIMIT = 45; // never predict more than 750 ms ahead

const lerp = (a, b, t) => a + (b - a) * t;
const copyVec = (out, v) => {
  out.x = v.x;
  out.y = v.y;
  out.z = v.z;
};
const lerpVec = (out, a, b, t) => {
  out.x = lerp(a.x, b.x, t);
  out.y = lerp(a.y, b.y, t);
  out.z = lerp(a.z, b.z, t);
};
/** Normalised lerp: plenty for two orientations 33 ms apart. */
const lerpQuat = (out, a, b, t) => {
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = lerp(a.x, b.x * s, t);
  const y = lerp(a.y, b.y * s, t);
  const z = lerp(a.z, b.z * s, t);
  const w = lerp(a.w, b.w * s, t);
  const n = Math.hypot(x, y, z, w) || 1;
  out.x = x / n;
  out.y = y / n;
  out.z = z / n;
  out.w = w / n;
};

const LERP = { num: lerp, vec: lerpVec, quat: lerpQuat };

function mirrorBody() {
  const p = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0, w: 1 };
  const v = { x: 0, y: 0, z: 0 };
  return { p, q, v, translation: () => p, rotation: () => q, linvel: () => v };
}

/** Movement only: what the server will do with these keys, minus anything we don't predict. */
const movementOnly = (f) => ({ ...emptyInput(), mx: f.mx, mz: f.mz, jump: f.jump });

/** A private one-fighter copy of the sim, used to run our own movement ahead of the server. */
class Predictor {
  constructor(map) {
    this.sim = new Sim({ seed: 1, count: 1, map });
    this.sim.frozen = true; // the server alone decides what the map does next
    for (const p of this.sim.props) {
      p.gone = true;
      p.body.setEnabled(false);
    }
    this.carry = 1;
  }

  reset(snap, me, lastInput) {
    const sim = this.sim;
    const s = snap.fighters[me];
    const f = sim.fighters[0];
    sim.tick = snap.roundTick;
    sim.time = snap.roundTick * DT;
    sim.map.restore(sim, snap.m);
    f.body.setEnabled(true);
    f.body.setTranslation(s.p, true);
    f.body.setLinvel(s.v, true);
    Object.assign(f, {
      state: 'normal',
      yaw: s.yaw,
      stamina: s.stamina,
      grounded: s.grounded,
      groundKind: s.groundKind,
      slipUntil: s.slipping ? sim.time + 0.5 : 0,
      airTime: s.airTime,
      assist: false,
      jumpBuffer: 0,
      grabLock: 99,
      daze: 0,
      punch: null,
      butt: null,
      emote: null,
      prev: movementOnly(lastInput ?? emptyInput()),
    });
    // Carrying someone slows you down.
    this.carry = !s.holding ? 1 : s.holding.kind === 'fighter' ? (snap.fighters[s.holding.id].state === 'ko' ? 0.76 : 0.66) : 0.92;
  }

  step(input) {
    const f = movementOnly(input);
    f.mx *= this.carry;
    f.mz *= this.carry;
    return this.sim.step([f]);
  }

  get fighter() {
    return this.sim.fighters[0];
  }

  free() {
    this.sim.free();
  }
}

export class RemoteMatch {
  /** start: the server's 'start' message. send: (message) => void. */
  constructor(start, send) {
    this.matchId = start.matchId;
    this.me = start.you;
    this.players = start.players;
    this.send = send;
    this.wins = this.players.map(() => 0);
    this.koCounts = this.players.map(() => 0);
    this.teams = this.players.some((p) => p.team === 0 || p.team === 1);
    this.phase = 'intro';
    this.winner = null;
    this.round = 1;
    this.roundTime = 0;
    this.seq = 1;
    this.outbox = [];
    this.history = []; // inputs the server has not confirmed yet
    this.snaps = [];
    this.events = [];
    this.renderTick = null;
    this.shown = null; // round/attempt currently on screen

    this.map = mapById(start.map).id;
    const map = mapById(this.map);
    this.sim = {
      map,
      fighters: this.players.map((p, id) => ({ id, team: p.team ?? null, body: mirrorBody(), state: 'normal', yaw: 0, stamina: 1, heldBy: null, holding: null, assist: true })),
      props: map.props.map(([kind], id) => ({ id, kind, def: PROP_KINDS[kind], body: mirrorBody(), gone: false, heldBy: null })),
      alive() {
        return this.fighters.filter((f) => f.state !== 'out');
      },
      free: () => this.predictor.free(),
    };

    map.mirror(this.sim, mirrorBody);

    this.predictor = new Predictor(this.map);
    this.predicting = false;
    this.error = { x: 0, y: 0, z: 0 };
    this.shownMe = null;
    this.localPunch = null;
    this.heard = {}; // own actions already sounded, by the input that made them
    this.local = [];
    this.prevButtons = emptyInput();

    this.push(start.snap, []);
    this.#playback();
    this.shown = this.#roundKey(this.snaps[0]);
  }

  get timeLeft() {
    return Math.max(0, ROUND.time - this.roundTime);
  }

  side(i) {
    return this.teams ? this.players[i].team : i;
  }

  kos(i) {
    return this.koCounts[i];
  }

  #roundKey(s) {
    return `${s.round}.${s.attempt}`;
  }

  /** A snapshot arrived. */
  push(data, events) {
    const snap = decodeSnapshot(data);
    const latest = this.snaps.at(-1);
    if (latest && snap.tick <= latest.tick) return;
    this.snaps.push(snap);
    if (this.snaps.length > 90) this.snaps.shift();
    for (const [tick, event] of events) this.events.push({ tick, event });
    this.#reconcile(snap);
  }

  #canPredict(s) {
    const f = s.fighters[this.me];
    if (!f) return false;
    const driving = s.phase === 'fight' || (s.phase === 'roundEnd' && this.side(s.winner) !== this.side(this.me));
    return driving && f.state === 'normal' && f.heldBy === null && !f.butt;
  }

  /** Restart the prediction from the server's state and replay what it has not seen. */
  #reconcile(snap) {
    const ack = snap.acks[this.me];
    let lastAcked = null;
    while (this.history.length && this.history[0].seq <= ack) lastAcked = this.history.shift().frame;
    if (lastAcked) this.lastAcked = lastAcked;
    const can = this.#canPredict(snap);
    const before = can && this.predicting ? { ...this.predictor.fighter.body.translation() } : null;
    if (can) {
      this.predictor.reset(snap, this.me, this.lastAcked);
      for (const h of this.history.slice(-REPLAY_LIMIT)) this.predictor.step(h.frame);
      if (before) {
        // Keep drawing where we were and ease over to the corrected position.
        const after = this.predictor.fighter.body.translation();
        this.error.x += before.x - after.x;
        this.error.y += before.y - after.y;
        this.error.z += before.z - after.z;
      }
    }
    this.switched = can !== this.predicting;
    this.predicting = can;
  }

  /** Advance the picture by one tick and send this tick's keys. Returns sim events. */
  step(input = emptyInput()) {
    const seq = this.seq++;
    this.history.push({ seq, frame: input });
    if (this.history.length > 180) this.history.shift();
    this.outbox.push(packInput(input));
    if (this.outbox.length >= INPUT_BATCH) {
      // The tick being drawn tells the server how far behind our view of others is.
      this.send([seq - this.outbox.length + 1, Math.round(this.renderTick), ...this.outbox]);
      this.outbox = [];
    }
    this.local = [];
    if (this.predicting) {
      // Our own jump is heard at once, not when the server's word of it comes back.
      for (const e of this.predictor.step(input)) if (e.type === 'jump') this.#own('jump');
    }
    const events = this.#playback();
    this.#predictPose(input);
    return events.concat(this.local);
  }

  #own(type) {
    this.heard[type] = this.seq;
    this.local.push({ type, id: this.me });
  }

  #playback() {
    const newest = this.snaps.at(-1);
    const target = newest.tick - DELAY_TICKS;
    if (this.renderTick === null) this.renderTick = newest.tick;
    else {
      // Drift towards 100 ms behind the newest snapshot; jump if we fell far back.
      const gap = target - this.renderTick;
      this.renderTick += gap > 30 ? gap : 1 + Math.max(-0.5, Math.min(0.6, (gap - 1) * 0.08));
      this.renderTick = Math.min(this.renderTick, newest.tick);
    }
    let i = this.snaps.length - 1;
    while (i > 0 && this.snaps[i].tick > this.renderTick) i--;
    const a = this.snaps[i];
    let b = this.snaps[i + 1] ?? a;
    if (this.#roundKey(a) !== this.#roundKey(b)) b = a; // never slide between rounds
    const t = b.tick > a.tick ? Math.max(0, Math.min(1, (this.renderTick - a.tick) / (b.tick - a.tick))) : 0;
    this.#apply(a, b, t);

    const out = [];
    const key = this.#roundKey(a);
    if (this.shown !== null && key !== this.shown) {
      this.shown = key;
      this.error = { x: 0, y: 0, z: 0 };
      this.shownMe = null;
      out.push({ type: 'newRound' });
    }
    while (this.events.length && this.events[0].tick <= this.renderTick) {
      const { tick, event } = this.events.shift();
      // Sounds and effects from long ago (the tab was hidden) are not replayed.
      const echo = event.id === this.me && this.seq - (this.heard[event.type] ?? -999) < 45;
      if (this.renderTick - tick < 60 && event.type !== 'newRound' && !echo) out.push(event);
    }
    if (i > 0) this.snaps.splice(0, i);
    return out;
  }

  #apply(a, b, t) {
    const sim = this.sim;
    this.round = a.round;
    this.phase = a.phase;
    this.winner = a.winner;
    this.roundTime = lerp(a.roundTime, b.roundTime, t);
    this.wins = a.wins;
    this.koCounts = a.kos;
    sim.map.apply(sim, a.m, b.m, t, LERP);
    sim.fighters.forEach((f, i) => {
      const x = a.fighters[i];
      const y = b.fighters[i];
      lerpVec(f.body.p, x.p, y.p, t);
      lerpVec(f.body.v, x.v, y.v, t);
      lerpQuat(f.body.q, x.q, y.q, t);
      const turn = Math.atan2(Math.sin(y.yaw - x.yaw), Math.cos(y.yaw - x.yaw));
      f.yaw = x.yaw + turn * t;
      for (const k of ['state', 'stamina', 'grounded', 'slipping', 'assist', 'heldBy', 'holding', 'punch', 'butt', 'emote', 'hang', 'climb', 'mount']) f[k] = x[k];
    });
    sim.props.forEach((p, i) => {
      const x = a.props[i];
      const y = b.props[i];
      lerpVec(p.body.p, x.p, y.p, t);
      lerpQuat(p.body.q, x.q, y.q, t);
      p.gone = x.gone;
      p.heldBy = x.heldBy;
    });
  }

  /** Draw our own wobbler where the server is about to put it, not where it was. */
  #predictPose(input) {
    const me = this.sim.fighters[this.me];
    const past = { ...me.body.p };
    const newest = this.snaps.at(-1).fighters[this.me];
    const usePrediction = this.predicting && me.state !== 'out';
    const base = usePrediction ? this.predictor.fighter.body.translation() : past;

    const err = this.error;
    if (this.switched && this.shownMe) {
      err.x = this.shownMe.x - base.x;
      err.y = this.shownMe.y - base.y;
      err.z = this.shownMe.z - base.z;
    }
    this.switched = false;
    // Big differences are teleports (respawn, net bounce): don't slide across the roof.
    if (Math.hypot(err.x, err.y, err.z) > 2.5) err.x = err.y = err.z = 0;
    err.x *= 0.85;
    err.y *= 0.85;
    err.z *= 0.85;
    const shown = { x: base.x + err.x, y: base.y + err.y, z: base.z + err.z };
    this.shownMe = shown;

    // Whatever we are carrying, or whoever is riding us, moves with us.
    const dx = shown.x - past.x;
    const dy = shown.y - past.y;
    const dz = shown.z - past.z;
    const shift = (o) => {
      o.body.p.x += dx;
      o.body.p.y += dy;
      o.body.p.z += dz;
    };
    if (me.holding) shift(me.holding.kind === 'fighter' ? this.sim.fighters[me.holding.id] : this.sim.props[me.holding.id]);
    for (const f of this.sim.fighters) if (f.state === 'ride' && f.mount === this.me) shift(f);
    copyVec(me.body.p, shown);

    if (usePrediction) {
      const ghost = this.predictor.fighter;
      me.yaw = ghost.yaw;
      me.grounded = ghost.grounded;
      copyVec(me.body.v, ghost.body.linvel());
      this.#predictSwing(input, me, newest);
    }
    this.prevButtons = input;
  }

  /** Start the arm swing on the key press. Whether it lands is the server's call. */
  #predictSwing(input, me, newest) {
    if (!newest.holding) {
      for (const [hand, key] of [[0, 'punchL'], [1, 'punchR']]) {
        if (input[key] && !this.prevButtons[key] && (!this.localPunch || this.localPunch.t > 0.12)) {
          this.localPunch = { hand, t: 0 };
          this.#own('swing');
        }
      }
    }
    if (this.localPunch) {
      this.localPunch.t += DT;
      if (this.localPunch.t >= PUNCH.duration) this.localPunch = null;
    }
    me.punch = this.localPunch;
  }
}
