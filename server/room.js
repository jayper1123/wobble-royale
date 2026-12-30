// One room: lobby rules, host, and the authoritative match. Sockets are only used
// through `emit`, so the rules stay readable and testable.
import { randomBytes, randomInt } from 'node:crypto';
import { Match } from '../src/sim/match.js';
import { emptyInput } from '../src/sim/input.js';
import { COLORS, SKIN_TONES, BOT_NAMES, DIFFICULTIES, isPlayableMap, freeOutfit, botOutfit } from '../src/shared/roster.js';
import { MAX_PLAYERS, TEAMS, modeById, isMode, lineup, startProblem, emptierTeam, balanceTeams } from '../src/shared/teams.js';
import { cleanName, uniqueName, unpackInput, encodeSnapshot, SNAPSHOT_EVERY } from '../src/net/protocol.js';

const QUEUE_LIMIT = 8; // input frames; beyond this the client is ahead and we catch up
const SILENT_TICKS = 30; // no input for half a second: stop walking
const MAX_REWIND = 18; // 300 ms: the most lag punches and grabs are compensated for

const pick = (list) => list[randomInt(list.length)];
const hexOf = (id) => COLORS.find((c) => c.id === id).hex;
const fail = (error) => ({ ok: false, error });

export class Room {
  constructor(code, { io, config, canStartMatch }) {
    this.code = code;
    this.io = io;
    this.config = config;
    this.canStartMatch = canStartMatch;
    this.seats = Array(MAX_PLAYERS).fill(null);
    this.hostPid = null;
    this.botFill = true;
    this.difficulty = 'normal';
    this.map = 'rooftop';
    this.mode = 'ffa';
    this.game = null;
    this.results = null;
    this.banned = new Set();
    this.nextPid = 1;
    this.matchId = 0;
    this.touched = Date.now();
    this.emptySince = Date.now();
  }

  get humans() {
    return this.seats.filter(Boolean);
  }

  get connected() {
    return this.humans.filter((s) => s.socket);
  }

  seat(pid) {
    return this.humans.find((s) => s.pid === pid) ?? null;
  }

  // ---------------------------------------------------------------- membership

  join(socket, { name, skin, color, assist, clientId }) {
    const clean = cleanName(name);
    if (!clean) return fail('Enter a name first.');
    if (clientId && this.banned.has(clientId)) return fail('The host removed you from this room.');
    const index = this.seats.indexOf(null);
    if (index < 0) return fail(`Room ${this.code} is full. All ${MAX_PLAYERS} seats are taken.`);
    const seat = {
      pid: this.nextPid++,
      token: randomBytes(16).toString('hex'),
      clientId: typeof clientId === 'string' ? clientId.slice(0, 40) : null,
      name: uniqueName(clean, this.humans.map((s) => s.name)),
      ...this.#freeLook(null, skin, color),
      team: emptierTeam(this.humans),
      assist: assist !== false,
      ready: false,
      ping: null,
      socket,
      gone: null,
      order: Date.now() + index / 10,
    };
    this.seats[index] = seat;
    this.hostPid ??= seat.pid;
    this.#changed(socket);
    return { ok: true, code: this.code, pid: seat.pid, token: seat.token, room: this.state() };
  }

  holds(token) {
    return this.humans.some((s) => s.token === token);
  }

  /** Same player coming back after a dropped connection or a reload. */
  resume(socket, token) {
    const seat = this.humans.find((s) => s.token === token);
    if (!seat) return fail('That room has closed.');
    const old = seat.socket;
    seat.socket = socket;
    seat.gone = null;
    // A duplicated tab carries the same token: tell the older one, so they don't take turns.
    if (old && old !== socket) {
      old.emit('replaced');
      this.io.release(old, this.code);
    }
    this.#changed(socket);
    const slot = this.#slot(seat.pid);
    if (slot >= 0) {
      this.#takeOver(slot, false);
      // Sent after the reply, so the client has its player id first.
      queueMicrotask(() => this.#sendStart(seat, slot));
    }
    return { ok: true, code: this.code, pid: seat.pid, token: seat.token, room: this.state() };
  }

  /** The connection dropped. The seat is held for a while. */
  disconnect(pid) {
    const seat = this.seat(pid);
    if (!seat) return;
    seat.socket = null;
    seat.gone = Date.now();
    seat.ready = false;
    seat.ping = null;
    const slot = this.#slot(pid);
    if (slot >= 0) this.#takeOver(slot, true);
    this.#changed();
  }

  /** The player chose to go (or was kicked). */
  remove(pid) {
    const index = this.seats.findIndex((s) => s?.pid === pid);
    if (index < 0) return;
    const slot = this.#slot(pid);
    if (slot >= 0) {
      this.#takeOver(slot, true);
      this.game.slots[slot].pid = null;
    }
    this.seats[index] = null;
    if (this.hostPid === pid) this.#passHost();
    this.#changed();
  }

  #passHost() {
    const next = [...this.humans].sort((a, b) => !!b.socket - !!a.socket || a.order - b.order)[0];
    this.hostPid = next?.pid ?? null;
  }

  // ---------------------------------------------------------------- lobby

  #taken(exceptPid) {
    return this.humans.filter((s) => s.pid !== exceptPid);
  }

  #freeLook(pid, skin, color) {
    return freeOutfit(this.#taken(pid), skin, color);
  }

  look(pid, { skin, color, assist }) {
    const seat = this.seat(pid);
    if (!seat || this.game) return;
    if (typeof assist === 'boolean') seat.assist = assist;
    Object.assign(seat, this.#freeLook(pid, skin ?? seat.skin, color ?? seat.color));
    this.#changed();
  }

  ready(pid, value) {
    const seat = this.seat(pid);
    if (!seat || this.game) return;
    seat.ready = !!value;
    this.#changed();
  }

  options(pid, { botFill, difficulty, map, mode }) {
    if (pid !== this.hostPid || this.game) return;
    if (isMode(mode)) this.mode = mode;
    if (typeof botFill === 'boolean') this.botFill = botFill;
    if (isPlayableMap(map)) this.map = map;
    if (DIFFICULTIES.includes(difficulty)) this.difficulty = difficulty;
    this.#changed();
  }

  /** Move yourself, or (host) anyone, to a team. */
  team(pid, { target = pid, team }) {
    if (this.game) return fail('Wait until the match ends.');
    const mode = modeById(this.mode);
    if (!mode.teams) return fail('There are no teams in free-for-all.');
    if (team !== 0 && team !== 1) return fail('No such team.');
    const host = pid === this.hostPid;
    if (target !== pid && !host) return fail('Only the host can move other players.');
    if (!host && !mode.size) return fail('The host sets the teams in Custom Teams.');
    const seat = this.seat(target);
    if (!seat) return fail('That player already left.');
    if (seat.team === team) return { ok: true };
    const there = this.humans.filter((s) => s.team === team);
    if (mode.size && there.length >= mode.size) {
      if (!host) return fail(`Team ${TEAMS[team].name} is full.`);
      // The host moving someone into a full team swaps them with its newest member.
      there.sort((a, b) => b.order - a.order)[0].team = seat.team;
    }
    seat.team = team;
    this.#changed();
    return { ok: true };
  }

  balance(pid) {
    if (pid !== this.hostPid) return fail('Only the host can balance teams.');
    if (this.game) return fail('Wait until the match ends.');
    balanceTeams(this.humans);
    this.#changed();
    return { ok: true };
  }

  kick(pid, targetPid) {
    if (pid !== this.hostPid || targetPid === pid) return fail('Only the host can remove players.');
    if (this.game) return fail('Wait until the match ends.');
    const target = this.seat(targetPid);
    if (!target) return fail('That player already left.');
    if (target.clientId) this.banned.add(target.clientId);
    const socket = target.socket;
    this.remove(targetPid);
    if (socket) {
      socket.emit('kicked');
      this.io.release(socket, this.code);
    }
    return { ok: true };
  }

  // ---------------------------------------------------------------- match

  #slot(pid) {
    return this.game ? this.game.slots.findIndex((s) => s.pid === pid) : -1;
  }

  start(pid) {
    if (pid !== this.hostPid) return fail('Only the host can start.');
    if (this.game) return fail('A match is already running.');
    const humans = this.connected;
    if (!humans.some((s) => s.ready)) return fail('At least one player has to be ready.');
    const problem = startProblem(this.mode, this.botFill, humans);
    if (problem) return fail(problem);
    const plan = lineup(this.mode, this.botFill, humans);
    if (!this.canStartMatch(plan.total)) return fail('The server is busy. Try again in a minute.');

    const teams = modeById(this.mode).teams;
    const players = humans.map((s) => ({
      name: s.name, skin: s.skin, color: s.color, hex: hexOf(s.color), tone: SKIN_TONES[0], team: teams ? s.team : null, bot: false, assist: s.assist,
    }));
    const slots = humans.map((s) => ({ pid: s.pid }));
    const names = players.map((p) => p.name);
    plan.bots.forEach((count, t) => {
      for (let i = 0; i < count; i++) {
        const name = uniqueName(pick(BOT_NAMES), names);
        names.push(name);
        players.push({ name, ...botOutfit(players), tone: pick(SKIN_TONES), team: teams ? t : null, bot: true, difficulty: this.difficulty });
        slots.push({ pid: null });
      }
    });
    for (const s of slots) Object.assign(s, { queue: [], input: emptyInput(), ack: 0, silent: 0, view: null });

    const match = new Match({ players, map: this.map, seed: randomInt(1, 2 ** 30) });
    this.game = { match, slots, tick: 0, events: [] };
    this.matchId++;
    this.results = null;
    this.#changed();
    for (const s of humans) this.#sendStart(s, this.#slot(s.pid));
    return { ok: true };
  }

  #sendStart(seat, slot) {
    const g = this.game;
    if (!g || !seat.socket) return;
    g.slots[slot].queue.length = 0;
    g.slots[slot].ack = 0;
    seat.socket.emit('start', {
      matchId: this.matchId,
      you: slot,
      map: g.match.map,
      players: g.match.players.map(({ name, skin, color, hex, tone, team, bot }) => ({ name, skin, color, hex, tone, team, bot })),
      snap: encodeSnapshot(g.tick, g.match, g.slots.map((s) => s.ack)),
    });
  }

  /** Hand a fighter to a bot, or back to its player. */
  #takeOver(slot, bot) {
    const g = this.game;
    // With bot fill off only humans play: an absent player's wobbler just stands there.
    // Teams are the exception: a bot covers, so nobody's side is left a player short.
    if (bot && !this.botFill && !g.match.teams) {
      Object.assign(g.slots[slot], { queue: [], input: emptyInput(), view: null });
      g.match.sim.fighters[slot].viewLag = 0;
      return;
    }
    if (g.match.players[slot].bot === bot) return;
    g.match.setBot(slot, bot, this.difficulty);
    if (bot) g.events.push([g.tick, { type: 'takeover', id: slot }]); // for everyone's kill feed
    Object.assign(g.slots[slot], { queue: [], input: emptyInput(), ack: 0, silent: 0, view: null });
    g.match.sim.fighters[slot].viewLag = 0;
  }

  input(pid, message) {
    const slot = this.#slot(pid);
    if (slot < 0 || !Array.isArray(message) || message.length > 12) return;
    const s = this.game.slots[slot];
    let [seq, view] = message;
    if (!Number.isInteger(seq) || seq < 0) return;
    if (Number.isInteger(view)) s.view = view;
    for (let i = 2; i < message.length; i++) s.queue.push({ seq: seq++, frame: unpackInput(message[i]) });
    if (s.queue.length > 120) s.queue.splice(0, s.queue.length - 120);
  }

  /** One input frame per tick. Taps in frames we skip over are folded into the next one. */
  #nextInput(s) {
    if (!s.queue.length) {
      if (++s.silent > SILENT_TICKS) s.input = emptyInput();
      return s.input;
    }
    s.silent = 0;
    let next = s.queue.shift();
    while (s.queue.length >= QUEUE_LIMIT) {
      const later = s.queue.shift();
      for (const k of ['jump', 'punchL', 'punchR', 'headbutt', 'climb']) later.frame[k] ||= next.frame[k];
      later.frame.emote ||= next.frame.emote;
      next = later;
    }
    s.ack = next.seq;
    s.input = next.frame;
    return s.input;
  }

  /** Advance the match by one 60 Hz tick. */
  tick() {
    const g = this.game;
    if (!g || !this.connected.length) return; // nobody watching: don't burn CPU
    const inputs = g.slots.map((s, i) => (g.match.players[i].bot ? undefined : this.#nextInput(s)));
    g.slots.forEach((s, i) => {
      const behind = s.view === null || g.match.players[i].bot ? 0 : g.tick - s.view;
      g.match.sim.fighters[i].viewLag = Math.max(0, Math.min(MAX_REWIND, behind));
    });
    const events = g.match.step(inputs);
    g.tick++;
    let over = null;
    for (const e of events) {
      if (e.type === 'matchEnd') over = e;
      else g.events.push([g.tick, e]);
    }
    if (over || g.tick % SNAPSHOT_EVERY === 0) this.#broadcast();
    if (over) this.#finish(over.winner);
  }

  #broadcast() {
    const g = this.game;
    const snap = encodeSnapshot(g.tick, g.match, g.slots.map((s) => s.ack));
    for (const slot of g.slots) {
      const socket = slot.pid === null ? null : this.seat(slot.pid)?.socket;
      if (!socket) continue;
      // Events must arrive. A plain state update can be dropped if the phone is behind.
      if (g.events.length) socket.emit('snap', snap, g.events);
      else socket.volatile.emit('snap', snap, []);
    }
    g.events = [];
  }

  #finish(champion) {
    const { match, slots } = this.game;
    const rank = (i) => (i === champion ? 2 : match.side(i) === match.side(champion) ? 1 : 0);
    const rows = match.players
      .map((p, i) => ({ i, name: p.name, hex: p.hex, team: p.team, wins: match.wins[i], kos: match.totals[i].kos, throws: match.totals[i].throws, teamkills: match.totals[i].teamkills }))
      .sort((a, b) => rank(b.i) - rank(a.i) || b.wins - a.wins || b.kos - a.kos);
    this.results = { matchId: this.matchId, champion, team: match.teams ? match.players[champion].team : null, rows };
    for (const s of slots) {
      const socket = s.pid === null ? null : this.seat(s.pid)?.socket;
      socket?.emit('over', this.results);
    }
    this.dispose();
    for (const s of this.humans) s.ready = false;
    this.#changed();
  }

  dispose() {
    this.game?.match.sim.free();
    this.game = null;
  }

  // ---------------------------------------------------------------- housekeeping

  state() {
    return {
      code: this.code,
      host: this.hostPid,
      phase: this.game ? 'match' : 'lobby',
      botFill: this.botFill,
      difficulty: this.difficulty,
      map: this.map,
      mode: this.mode,
      results: this.results,
      seats: this.seats.map((s) =>
        s ? { pid: s.pid, name: s.name, skin: s.skin, color: s.color, team: s.team, ready: s.ready, ping: s.ping, connected: !!s.socket } : null,
      ),
    };
  }

  #changed(except) {
    this.touched = Date.now();
    this.emptySince = this.connected.length ? null : (this.emptySince ?? Date.now());
    const state = this.state();
    // The socket that caused a join or resume gets the state in its reply instead.
    for (const s of this.connected) if (s.socket !== except) s.socket.emit('room', state);
  }

  pings() {
    const map = Object.fromEntries(this.humans.map((s) => [s.pid, s.ping]));
    for (const s of this.connected) s.socket.volatile.emit('pings', map);
  }

  /** Called every second. Returns a reason when the room should be closed. */
  sweep(now = Date.now()) {
    const c = this.config;
    for (const s of this.humans) {
      if (!s.gone) continue;
      if (now - s.gone > c.seatGraceMs) this.remove(s.pid);
      else if (s.pid === this.hostPid && now - s.gone > c.hostGraceMs && this.connected.length) {
        this.#passHost();
        this.#changed();
      }
    }
    if (this.emptySince && now - this.emptySince > c.emptyRoomMs) return 'empty';
    if (!this.game && now - this.touched > c.idleRoomMs) return 'idle';
    return null;
  }
}
