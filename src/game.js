// Glue: runs the fixed-step sim, interpolates it for rendering, and routes events
// to effects, sound and UI. Game rules live in src/sim.
import * as THREE from 'three';
import { Match } from './sim/match.js';
import { emptyInput } from './sim/input.js';
import { Session, savedSeat } from './net/session.js';
import { RemoteMatch } from './net/remoteMatch.js';
import { cleanName, normalizeCode } from './net/protocol.js';
import { DT, HALF } from './sim/constants.js';
import { findGrabTarget, currentLedges, heldObject } from './sim/fighter.js';
import { Stage } from './render/stage.js';
import { buildArena, buildProp } from './render/arenaView.js';
import { LevelProbe } from './render/probe.js';
import { FighterView } from './render/fighterView.js';
import { Effects } from './render/effects.js';
import { SKINS, COLORS, SKIN_TONES } from './render/skins.js';
import { BOT_NAMES, isPlayableMap, botOutfit, brightness, lettering } from './shared/roster.js';
import { TEAMS, isMode } from './shared/teams.js';
import { feedLine } from './shared/feed.js';
import { AudioEngine } from './audio/audio.js';
import { cuesFor, MotionCues } from './audio/cues.js';
import { Input } from './input/input.js';
import { UI } from './ui/ui.js';

const DEFAULTS = { shake: true, killFeed: true, sfxVol: 80, musicVol: 65, muted: false, assist: true, quality: 'auto', difficulty: 'normal', botFill: true, skin: 'construction', color: 'red', name: '', map: 'rooftop', mode: 'ffa' };
const SEA_SPRAY = ['#ffffff', '#bfe6ff', '#5fb8e8'];
const OUT_WORDS = { fall: 'BYE BYE!', cement: 'SPLOOSH!', shaft: 'GOING DOWN!', crane: 'CRANE FAIL!', tracks: 'NEXT STOP: BYE!', sharks: 'SPLOOSH!' };
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const UP = new THREE.Vector3(0, 1, 0);

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('wobble-royale') ?? '{}');
    // Before there were sliders these were on/off switches.
    if (saved.sound === false) saved.sfxVol ??= 0;
    if (saved.music === false) saved.musicVol ??= 0;
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

const pose = () => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() });

export class Game {
  constructor(canvas) {
    this.settings = loadSettings();
    this.stage = new Stage(canvas);
    this.#useArena('rooftop');
    this.effects = new Effects(this.stage.scene);
    this.audio = new AudioEngine(this.settings);
    this.motion = new MotionCues();
    this.ui = new UI(document.getElementById('ui'), this.settings, this.#actions());
    this.input = new Input(canvas, document.getElementById('touch'), {
      onPause: () => this.#togglePause(),
      onGesture: () => this.audio.unlock(),
    });
    document.body.classList.toggle('has-touch', this.ui.touch);

    this.autoTier = this.ui.touch ? 'medium' : 'high';
    this.fps = { frames: 0, time: 0, value: 0, warmup: 3 };
    this.views = [];
    this.props = [];
    this.tags = [];
    this.rings = [];
    this.prev = null;
    this.cur = null;
    this.acc = 0;
    this.time = 0;
    this.slow = 0;
    this.showcase = null;
    this.showEmote = { type: 0, t: 0 };
    this.me = 0; // which fighter is ours
    this.online = false; // true while the server runs the match
    this.session = null;
    this.room = null;

    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.32, 4), new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false }));
    marker.rotation.x = Math.PI;
    marker.renderOrder = 9;
    this.stage.scene.add(marker);
    this.grabMarker = marker;

    this.#applyQuality();
    window.addEventListener('resize', () => this.stage.resize());
    document.addEventListener('visibilitychange', () => {
      this.audio.background(document.hidden);
      // Online matches can't pause; the server goes neutral when our inputs stop.
      if (document.hidden && this.mode === 'match' && !this.online) this.#togglePause();
    });

    // Read the invite code first: going home tidies ?room= out of the address bar.
    const invite = new URLSearchParams(location.search).get('room');
    const code = normalizeCode(invite);
    this.goHome(true);
    this.last = performance.now();
    this.renderer = this.stage.renderer;
    this.renderer.setAnimationLoop((t) => this.#frame(t));

    // An invite link goes straight to joining that room.
    if (invite !== null && !code) {
      this.openRoomForm('join');
      this.ui.formError("That link doesn't have a 4-number room code. Type the code from your host.");
    } else if (code) {
      this.openRoomForm('join', code);
      const saved = savedSeat();
      if (saved?.code === code) {
        this.#connect(async (session) => {
          const r = await session.resume(saved);
          if (!r.ok && this.session === session) this.ui.formError(r.error);
        });
      }
    }
  }

  /** Put up the scenery for a map, taking the old one down. */
  #useArena(id) {
    if (this.arena?.id === id) return;
    this.arena?.dispose();
    this.arena = buildArena(this.stage.scene, id);
    this.probe = new LevelProbe(this.arena.walkables, this.arena.occluders);
    this.stage.map = this.arena.camera;
    if (this.audio) this.#ambience();
  }

  get #chosenMap() {
    return isPlayableMap(this.settings.map) ? this.settings.map : 'rooftop';
  }

  // ---------------------------------------------------------------- screens

  #actions() {
    return {
      sound: (n) => {
        this.audio.unlock();
        this.audio.play(n);
      },
      set: (key, value) => this.#set(key, value),
      play: () => this.showSkins(true),
      skins: () => this.showSkins(false),
      home: () => this.goHome(),
      createRoom: () => this.openRoomForm('create'),
      joinRoom: () => this.openRoomForm('join'),
      submit: (mode, data) => this.#submit(mode, data),
      isOnline: () => this.online,
      ready: () => this.session?.request('ready', { ready: !this.session.mySeat?.ready }),
      startRoom: async () => {
        const r = await this.session?.request('start');
        if (r && !r.ok) this.#showLobby(r.error);
      },
      kick: (pid) => this.session?.request('kick', { pid: Number(pid) }),
      leave: () => this.goHome(),
      botFill: (value) => {
        const botFill = value === 'on';
        this.#set('botFill', botFill); // remembered for the next room we create
        this.session?.request('options', { botFill });
      },
      difficulty: (difficulty) => this.session?.request('options', { difficulty }),
      mode: (mode) => {
        this.#set('mode', mode); // remembered for the next room we host
        this.session?.request('options', { mode });
      },
      team: async (value) => {
        const [target, team] = value.split(':').map(Number);
        const r = await this.session?.request('team', { target, team });
        if (r && !r.ok) this.#showLobby(r.error);
      },
      balance: () => this.session?.request('balance'),
      map: (map) => {
        this.#set('map', map); // remembered for the next room we host
        if (this.room) return this.session?.request('options', { map });
        // Solo: show the chosen map behind the picker straight away.
        this.#startDemo(map);
        this.#setMode('skins');
        this.refreshSkins();
      },
      lobbySkin: (skin) => this.#look({ skin }),
      lobbyColor: (color) => this.#look({ color }),
      copyCode: () => this.#copy(this.room.code, 'Code copied.'),
      copyLink: () => this.#copy(this.#inviteLink(), 'Link copied.'),
      share: () => navigator.share({ title: 'Wobble Royale', text: `Join my room ${this.room.code}`, url: this.#inviteLink() }).catch(() => {}),
      toLobby: () => {
        this.#startDemo(this.room?.map);
        this.#showLobby();
      },
      start: () => this.startMatch(),
      pause: () => this.#togglePause(),
      resume: () => this.#togglePause(),
      isPaused: () => this.mode === 'paused',
      restartRound: () => {
        this.match.restartRound();
        this.#togglePause();
        this.#newSim();
      },
      pickSkin: (id) => {
        this.#set('skin', id);
        this.#makeShowcase();
        this.refreshSkins();
      },
      pickColor: (id) => {
        this.#set('color', id);
        this.#makeShowcase();
        this.refreshSkins();
      },
      refreshSkins: () => this.refreshSkins(),
      previewEmote: (v) => {
        this.showEmote = { type: Number(v), t: 2.4 };
        this.audio.play('emote', { emote: Number(v) });
      },
      emote: (v) => (this.input.emote = Number(v)),
    };
  }

  #set(key, value) {
    this.settings[key] = value;
    try {
      localStorage.setItem('wobble-royale', JSON.stringify(this.settings));
    } catch {
      /* private browsing */
    }
    this.audio.apply();
    if (key === 'quality') this.#applyQuality();
    if (key === 'assist') {
      if (this.online || this.room) this.session?.request('look', { assist: value });
      else if (this.match) this.match.players[0].assist = value;
    }
  }

  #applyQuality() {
    this.stage.setQuality(this.settings.quality === 'auto' ? this.autoTier : this.settings.quality);
    for (const v of this.views) v.setOutline(this.stage.outlines);
    this.showcase?.setOutline(this.stage.outlines);
    for (const p of this.props) p.children.forEach((c) => (c.visible = this.stage.outlines));
  }

  #setMode(mode) {
    this.mode = mode;
    const playing = mode === 'match';
    this.input.enabled = playing;
    this.input.reset();
    document.getElementById('touch').hidden = !(playing && this.ui.touch);
    const showcase = this.#isShowcase(mode);
    if (showcase) this.#makeShowcase();
    else this.#dropShowcase();
    for (const v of this.views) v.group.visible = !showcase;
    for (const r of this.rings) r.visible = false;
    for (const t of this.tags) t.hidden = true;
    this.grabMarker.visible = false;
    this.#ambience();
  }

  /** The map's background noise: full in a match, hushed behind menus. */
  #ambience() {
    this.audio.ambience(this.arena.id, this.mode === 'match' || this.mode === 'paused' ? 1 : 0.3);
  }

  #isShowcase(mode = this.mode) {
    return mode === 'skins' || mode === 'win' || mode === 'lobby';
  }

  goHome(first = false, notice = '') {
    this.#leaveRoom();
    const wasDemo = this.demo;
    if (first || !wasDemo || this.arena.id !== 'rooftop') this.#startDemo();
    this.ui.home(notice);
    this.#setMode('home');
  }

  // ---------------------------------------------------------------- online

  openRoomForm(mode, code = '') {
    if (!this.demo) this.#startDemo();
    this.ui.roomForm({ mode, name: this.settings.name, code });
    this.#setMode('online');
  }

  #submit(mode, data) {
    this.audio.unlock();
    const name = cleanName(data.name);
    if (!name) return this.ui.formError('Enter a name first.');
    const code = mode === 'join' ? normalizeCode(data.code) : null;
    if (mode === 'join' && !code) return this.ui.formError('Enter the 4-number room code.');
    this.ui.formError('');
    this.ui.formBusy(true);
    this.#set('name', name);
    const { skin, color, assist } = this.settings;
    const me = { name, skin, color, assist };
    this.#connect(async (session) => {
      const r = mode === 'join' ? await session.join({ ...me, code }) : await session.create({ ...me, botFill: this.settings.botFill, map: this.#chosenMap, mode: isMode(this.settings.mode) ? this.settings.mode : 'ffa' });
      if (!r.ok && this.session === session) {
        this.ui.formBusy(false);
        this.ui.formError(r.error);
      }
    });
  }

  /** Run `task` once the server answers, however long it takes to wake up. */
  #connect(task) {
    this.pending = task;
    if (!this.session) {
      const mine = (fn) => (...args) => this.session === session && fn(...args);
      const session = new Session({
        status: (online) => this.session === session && this.#onStatus(online),
        room: (room) => queueMicrotask(mine(() => this.#onRoom(room))),
        pings: (map) => this.ui.pings(map),
        start: (msg) => this.#onStart(msg),
        snap: (data, events) => this.online && this.match.push(data, events),
        over: (results) => this.#onOver(results),
        ended: (reason) => this.#onEnded(reason),
      });
      this.session = session;
    }
    if (this.session.connected) this.#runPending();
    else this.#onStatus(false);
  }

  #runPending() {
    const task = this.pending;
    this.pending = null;
    task?.(this.session);
  }

  #onStatus(online) {
    if (online) {
      clearTimeout(this.waitTimer);
      clearInterval(this.waitClock);
      this.waitTimer = this.waitClock = null;
      this.ui.stopWaiting();
      return this.#runPending();
    }
    if (this.waitTimer || this.waitClock) return;
    // A quick blip shouldn't flash a full-screen message.
    this.waitTimer = setTimeout(() => {
      this.waitTimer = null;
      const since = Date.now();
      const show = () => {
        const s = Math.round((Date.now() - since) / 1000);
        const inMatch = this.online;
        this.ui.waiting(
          inMatch ? 'Reconnecting...' : 'Waking up the wobblers...',
          inMatch ? (this.room?.botFill ? 'A bot is covering for you.' : 'Your seat is being held.') : s < 8 ? '' : `Still trying (${s}s). A sleeping server can take about a minute.`,
        );
      };
      show();
      this.waitClock = setInterval(show, 1000);
    }, 600);
  }

  #onRoom(room) {
    this.room = room;
    const url = new URL(location.href);
    if (url.searchParams.get('room') !== room.code) {
      url.searchParams.set('room', room.code);
      history.replaceState(null, '', url);
    }
    if (this.mode === 'online' || this.mode === 'lobby') this.#showLobby();
    // We were away when the match ended: go straight back to the lobby.
    else if (this.online && room.phase === 'lobby' && this.mode !== 'win') {
      this.#startDemo(room.map);
      this.#showLobby();
    }
  }

  #showLobby(message = '') {
    if (!this.room || !this.session) return;
    // Everyone sees the host's map behind the lobby as soon as it changes.
    const newMap = this.arena.id !== this.room.map;
    if (newMap) {
      this.#startDemo(this.room.map);
      if (this.mode === 'lobby') this.#setMode('lobby');
    }
    this.ui.lobby({ room: this.room, pid: this.session.pid, message });
    const seat = this.session.mySeat;
    const look = seat && `${seat.skin}.${seat.color}`;
    if (this.mode !== 'lobby') {
      this.shownLook = look;
      this.showEmote = { type: 1, t: 2 };
      this.#setMode('lobby');
    } else if (look !== this.shownLook) {
      this.shownLook = look;
      this.#makeShowcase();
    }
  }

  #look(change) {
    for (const [k, v] of Object.entries(change)) this.#set(k, v);
    this.session?.request('look', change);
  }

  #onStart(msg) {
    this.demo = false;
    this.online = true;
    this.me = msg.you;
    const session = this.session;
    this.#begin(msg.players, { remote: new RemoteMatch(msg, (m) => session.send(m)) });
    this.ui.match(msg.players, this.me);
    this.#setMode('match');
  }

  #onOver(results) {
    if (!this.online || results.matchId !== this.match.matchId) return;
    this.#showWin(results.champion, results.rows);
  }

  #onEnded(reason) {
    const why = {
      kicked: 'The host removed you from the room.',
      idle: 'The room closed after 10 quiet minutes.',
      restart: 'The server restarted, so the room closed. Create a new one.',
      error: 'The room hit a problem and closed.',
      replaced: 'Your seat is now open in another tab.',
    };
    const notice = why[reason] ?? 'That room has closed.';
    // A stale invite or saved seat: stay on the join form and say so.
    if (this.mode === 'online') {
      this.ui.formBusy(false);
      this.ui.formError(notice);
      return;
    }
    this.goHome(false, notice);
  }

  #leaveRoom() {
    clearTimeout(this.waitTimer);
    clearInterval(this.waitClock);
    this.waitTimer = this.waitClock = null;
    this.ui.stopWaiting();
    this.pending = null;
    const session = this.session;
    this.session = null;
    session?.close();
    this.room = null;
    this.online = false;
    const url = new URL(location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      history.replaceState(null, '', url);
    }
  }

  #inviteLink() {
    return `${location.origin}${location.pathname}?room=${this.room.code}`;
  }

  async #copy(text, done) {
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // Plain http on a local network has no clipboard API.
      const area = document.createElement('textarea');
      area.value = text;
      document.body.append(area);
      area.select();
      ok = document.execCommand('copy');
      area.remove();
    }
    this.#showLobby(ok ? done : `Copy this: ${text}`);
  }

  #startDemo(map = 'rooftop') {
    this.online = false;
    this.me = 0;
    const players = [];
    for (let i = 0; i < 4; i++) players.push(this.#botPlayer(players, 'normal'));
    this.demo = true;
    this.#begin(players, { map });
  }

  showSkins(prematch) {
    const map = prematch ? this.#chosenMap : 'rooftop';
    if (!this.demo || this.arena.id !== map) this.#startDemo(map);
    this.prematch = prematch;
    this.showEmote = { type: 1, t: 2 };
    this.#setMode('skins');
    this.refreshSkins();
  }

  refreshSkins() {
    this.ui.skins({ picked: this.settings.skin, color: this.settings.color, prematch: this.prematch });
  }

  #botPlayer(others, difficulty) {
    let name = pick(BOT_NAMES);
    while (others.some((p) => p.name === name)) name = pick(BOT_NAMES);
    return { name, ...botOutfit(others), tone: pick(SKIN_TONES), team: null, bot: true, difficulty };
  }

  startMatch(overrides = {}) {
    this.audio.unlock();
    const s = this.settings;
    const mine = COLORS.find((c) => c.id === s.color) ?? COLORS[0];
    const players = [{ name: 'You', hex: mine.hex, color: mine.id, skin: s.skin, tone: SKIN_TONES[0], team: null, bot: false, assist: s.assist }];
    for (let i = 0; i < 3; i++) players.push(this.#botPlayer(players, overrides.difficulty ?? s.difficulty));
    this.demo = false;
    this.online = false;
    this.me = 0;
    this.#begin(players, { seed: overrides.seed, map: overrides.map ?? this.#chosenMap });
    this.ui.match(players);
    this.#setMode('match');
  }

  #begin(players, { seed, map, remote } = {}) {
    this.match?.sim.free();
    if (this.match) this.match.sim = null;
    this.match = remote ?? new Match({ players, map, seed: seed ?? (Date.now() % 100000) + 1 });
    this.#useArena(this.match.sim.map.id);
    for (const v of this.views) v.dispose();
    this.views = players.map((p) => {
      const v = new FighterView({ skin: p.skin, color: p.hex, tone: p.tone });
      v.setOutline(this.stage.outlines);
      this.stage.scene.add(v.group);
      return v;
    });
    for (const r of this.rings) {
      r.removeFromParent();
      for (const m of [r, ...r.children]) m.geometry.dispose(), m.material.dispose();
    }
    this.rings = players.map((p, i) => {
      const ring = (inner, outer, color, order) => {
        const m = new THREE.Mesh(
          new THREE.RingGeometry(inner, outer, 32).rotateX(-Math.PI / 2),
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }),
        );
        m.renderOrder = order;
        return m;
      };
      const [inner, outer] = i === this.me ? [0.46, 0.66] : [0.38, 0.48];
      const r = ring(inner, outer, this.#flag(p), 2);
      // An edge in the opposite shade, so black and white rings show on every floor.
      r.add(ring(inner - 0.05, outer + 0.05, brightness(this.#flag(p)) < 0.3 ? '#ffffff' : '#241c3a', 1));
      this.stage.scene.add(r);
      return r;
    });
    for (const t of this.tags) t.remove();
    this.tags = players.map((p, i) => {
      const t = document.createElement('div');
      t.className = `tag-label${i === this.me && !p.bot ? ' you' : ''}${p.team === 0 || p.team === 1 ? ' team' : ''}`;
      t.style.setProperty('--c', this.#flag(p));
      t.innerHTML = '<b></b><s hidden><i></i></s>';
      t.firstChild.textContent = i === this.me && !p.bot ? 'YOU' : p.name;
      t.hidden = true;
      document.getElementById('labels').append(t);
      return t;
    });
    this.#newSim();
  }

  /** The colour that says whose side someone is on. */
  #flag(player) {
    return TEAMS[player.team]?.hex ?? player.hex;
  }

  /** A puff of each side's colour where everyone lands at the start of a round. */
  #spawnEffects() {
    if (this.demo) return;
    this.match.sim.fighters.forEach((f, i) => {
      const at = f.body.translation();
      this.effects.burst('star', { x: at.x, y: at.y + 0.3, z: at.z }, { n: 9, speed: 3.2, up: 2.6, size: 0.24, life: 0.9, gravity: -7, colors: [this.#flag(this.match.players[i]), '#ffffff'] });
    });
  }

  /** A new round has a fresh physics world: reset everything that tracks it. */
  #newSim() {
    const sim = this.match.sim;
    // Each map brings its own things to throw.
    if (this.propsMap !== sim.map.id) {
      this.propsMap = sim.map.id;
      for (const p of this.props) {
        p.geometry.dispose();
        p.removeFromParent();
      }
      this.props = sim.props.map((p) => {
        const m = buildProp(p.kind);
        this.stage.scene.add(m);
        return m;
      });
      this.#applyQuality();
    }
    this.prev = this.#snapshot();
    this.cur = this.#snapshot();
    this.motion.reset();
    this.views.forEach((v) => v.reset());
    this.effects.clear();
    this.#spawnEffects();
    this.acc = 0;
    this.slow = 0;
  }

  #snapshot(into) {
    const sim = this.match.sim;
    const s = into ?? { fighters: sim.fighters.map(pose), props: sim.props.map(pose), plank: pose(), crate: { x: 0, z: 0, angle: 0 }, map: {} };
    const copy = (dst, body) => {
      dst.p.copy(body.translation());
      dst.q.copy(body.rotation());
    };
    sim.fighters.forEach((f, i) => copy(s.fighters[i], f.body));
    sim.props.forEach((p, i) => copy(s.props[i], p.body));
    if (sim.plank) copy(s.plank, sim.plank);
    if (sim.crate) Object.assign(s.crate, { x: sim.crate.x, z: sim.crate.z, angle: sim.crate.angle });
    Object.assign(s.map, sim.map.visual?.(sim));
    return s;
  }

  #makeShowcase() {
    this.#dropShowcase();
    const champ = this.mode === 'win' ? this.match.players[this.champion] : null;
    const mine = (this.mode === 'lobby' && this.session?.mySeat) || this.settings;
    const color = champ?.hex ?? COLORS.find((c) => c.id === mine.color)?.hex;
    this.showcase = new FighterView({ skin: champ?.skin ?? mine.skin, color, tone: champ?.tone ?? SKIN_TONES[0] });
    this.showcase.setOutline(this.stage.outlines);
    this.stage.scene.add(this.showcase.group);
  }

  #dropShowcase() {
    this.showcase?.dispose();
    this.showcase = null;
  }

  #togglePause() {
    const submenu = this.ui.overlay && !this.ui.overlay.classList.contains('pause');
    if (submenu) return this.mode === 'paused' ? this.ui.pause() : this.ui.closeOverlay();
    if (this.mode === 'match') {
      this.#setMode('paused');
      this.ui.pause();
    } else if (this.mode === 'paused') {
      this.ui.closeOverlay();
      this.#setMode('match');
    }
  }

  #showWin(champion, serverRows) {
    const m = this.match;
    this.champion = champion;
    const rows =
      serverRows ??
      m.players
        .map((p, i) => ({ name: p.name, hex: p.hex, team: p.team, wins: m.wins[i], kos: m.totals[i].kos, throws: m.totals[i].throws, teamkills: m.totals[i].teamkills, i }))
        .sort((a, b) => (a.i === champion ? -1 : b.i === champion ? 1 : b.wins - a.wins || b.kos - a.kos));
    const team = m.teams ? m.players[champion].team : null;
    const mine = team !== null && m.players[this.me].team === team;
    this.ui.win({ champion: { ...m.players[champion], you: champion === this.me }, rows, online: this.online, team, mine });
    this.#setMode('win');
    this.audio.play('fanfare');
  }

  // ---------------------------------------------------------------- events

  #handle(events) {
    const fx = this.effects;
    const a = this.audio;
    const m = this.match;
    const live = !this.demo;
    const shake = (n) => live && this.stage.addShake(n);
    for (const e of events) {
      this.arena.event?.(e);
      // Behind the skin picker and win screen the fight stays quiet.
      if (this.#isShowcase() && e.type !== 'newRound' && e.type !== 'matchEnd') continue;
      // Sounds come from one table (audio/cues.js); the rest of this is pictures and words.
      if (live) for (const { name, opts } of cuesFor(e, { me: this.me })) a.play(name, opts);
      switch (e.type) {
        case 'punch':
          fx.hit(e, false);
          shake(0.1);
          if (Math.random() < 0.35) fx.word(pick(['POW!', 'BAP!', 'WHAP!']), e, { scale: 0.7 });
          break;
        case 'headbutt':
          fx.hit(e, true);
          fx.word('BONK!', e);
          shake(0.35);
          break;
        case 'thunk':
          fx.hit(e, true);
          fx.word(pick(['CLONK!', 'THWACK!']), e, { scale: 0.8 });
          shake(0.22);
          break;
        case 'tap': fx.hit(e, false); break;
        case 'throw':
          if (e.target !== null) {
            fx.word(e.charge > 0.8 ? 'YEEEET!' : 'YEET!', e, { color: '#8fe8ff' });
            shake(0.12);
          }
          break;
        case 'land': fx.burst('puff', e, { n: 6, speed: 2, size: 0.13, life: 0.35, up: 0.2 }); break;
        case 'ko':
          fx.word('DIZZY!', e, { color: '#ff9bd2' });
          fx.hit(e, true);
          shake(0.25);
          break;
        case 'escape': fx.word('NOPE!', e, { color: '#9bffb0', scale: 0.8 }); fx.poof(e, 6); break;
        case 'net': fx.word('BOING!', e, { color: '#ffb057' }); fx.poof(e, 10); shake(0.2); break;
        case 'splash': fx.splash(e, e.small, m.sim.map.id === 'pirate' ? SEA_SPRAY : undefined); shake(e.small ? 0.05 : 0.35); break;
        case 'takeover': if (live) this.#feed(e); break;
        case 'out': {
          if (live) this.#feed(e);
          const at = { x: e.x, y: Math.max(e.y, 0.2), z: e.z };
          if (e.cause === 'sharks') {
            // Right where they hit the water, not up at deck height.
            fx.splash(e, false, SEA_SPRAY);
          }
          fx.poof(at, 18);
          fx.burst('star', at, { n: 10, speed: 5, size: 0.3, life: 0.8, colors: ['#ffe14d', '#ffffff'] });
          fx.word(OUT_WORDS[e.cause], at, { color: e.cause === 'cement' ? '#d7d7e6' : '#ffe14d', scale: 1.15 });
          shake(0.3);
          // Slow motion on the knockout that decides the round: the clip moment.
          // (Not online: the server sets the pace.)
          if (!this.online && m.phase === 'fight' && m.sim.alive().length <= 1) this.slow = 0.9;
          if (live && e.id === this.me) this.ui.announce(e.teamThrow ? 'Thrown out by your own side!' : "You're out!", { color: '#ff8b8b', long: !!e.teamThrow });
          break;
        }
        case 'count': if (live) this.ui.announce(String(e.n)); break;
        case 'go': if (live) this.ui.announce('WOBBLE!'); break;
        case 'roundEnd':
          if (live) {
            const p = m.players[e.winner];
            let who = e.winner === this.me ? 'You take' : `${p.name} takes`;
            if (m.teams) who = p.team === m.players[this.me].team ? 'Your team takes' : `${TEAMS[p.team].name} takes`;
            const lead = { time: 'Time! ', teamkill: 'Own goal! ' }[e.reason] ?? '';
            this.ui.announce(`${lead}${who} the round!`, { color: lettering(this.#flag(p)), long: true });
          }
          break;
        case 'tunnel':
          if (live && e.stage === 'warn') this.ui.announce('TUNNEL!', { color: '#ff6b6b', long: true });
          break;
        case 'bridge':
          if (live && e.stage === 'warn') this.ui.announce('BRIDGE! Rails down', { color: '#8fe8ff', long: true });
          break;
        case 'swept':
          fx.word(pick(['SWOOSH!', 'CLANG!', 'DUCK!']), e, { color: '#ffd1d1' });
          fx.hit(e, true);
          shake(0.4);
          break;
        case 'surge':
          if (live) this.ui.announce('HOLD ON!', { color: '#ffe14d', long: true });
          break;
        case 'gust':
          if (live && e.stage === 'warn') this.ui.announce(e.dir > 0 ? 'GUST! \u25b6' : '\u25c0 GUST!', { color: '#ffffff', long: true });
          break;
        case 'wave':
          if (e.stage === 'warn') {
            if (live) this.ui.announce('BIG WAVE!', { color: '#8fe8ff', long: true });
          } else {
            fx.splash(e, false, SEA_SPRAY);
            shake(0.3);
          }
          break;
        case 'cannon':
          if (e.stage === 'warn') {
            if (live) this.ui.announce('CANNON!', { color: '#ff6b6b', long: true });
          } else {
            fx.poof(e, 14);
            shake(0.3);
          }
          break;
        case 'blasted':
          fx.word('KABOOM!', e, { color: '#ffb057', scale: 1.1 });
          fx.hit(e, true);
          shake(0.45);
          break;
        case 'newRound': this.#newSim(); break;
        case 'matchEnd':
          if (live) this.#showWin(e.winner);
          else this.#startDemo(m.sim.map.id), this.#setMode(this.mode);
          break;
      }
    }
  }

  /** A line in the corner about who just went, and how. */
  #feed(event) {
    if (!this.settings.killFeed) return;
    const { players, sim } = this.match;
    const line = feedLine(event, { players, map: sim.map.id });
    if (line) this.ui.feedAdd(line, players, this.me);
  }

  // ---------------------------------------------------------------- loop

  #tick() {
    const match = this.match;
    let events;
    if (this.online) {
      events = match.step(this.input.enabled ? this.input.sample() : emptyInput());
    } else {
      const human = match.players[0].bot ? null : this.input.sample();
      events = match.step(human ? [human] : []);
    }
    this.input.consume();
    this.#motionSounds();
    const changed = events.some((e) => e.type === 'newRound' || e.type === 'matchEnd');
    if (!changed) {
      [this.prev, this.cur] = [this.cur, this.prev];
      this.#snapshot(this.cur);
    }
    this.#handle(events);
  }

  /** Footsteps, rungs, slips and screams: heard from how the wobblers move. */
  #motionSounds() {
    if (this.demo || this.#isShowcase()) return;
    const sim = this.match.sim;
    const fighters = sim.fighters.map((f) => {
      const p = f.body.translation();
      return { state: f.state, x: p.x, y: p.y, z: p.z, grounded: f.grounded, slipping: f.slipping ?? f.slipUntil > sim.time };
    });
    for (const { name, opts } of this.motion.update(fighters, DT, this.me)) this.audio.play(name, { ...opts, map: sim.map.id });
  }

  /** Test hook (used with ?debug): stop the real-time loop and advance exact ticks. */
  step(ticks = 1, render = true) {
    this.manual = true;
    for (let i = 0; i < ticks; i++) {
      this.#tick();
      this.time += DT;
      this.acc = DT;
      this.#draw(DT, DT, render && i === ticks - 1);
    }
  }

  #frame(now) {
    if (this.manual) return;
    const raw = Math.max(0, (now - this.last) / 1000);
    const dt = Math.min(raw, 0.1);
    this.last = now;
    this.#measure(raw);
    // The online menu is only an overlay: the server's match carries on.
    const running = this.online || this.mode !== 'paused';
    if (running) {
      this.slow = Math.max(0, this.slow - dt);
      const scale = this.slow > 0 ? 0.35 : 1;
      this.acc += dt * scale;
      for (let n = 0; this.acc >= DT && n < 6; n++) {
        this.acc -= DT;
        this.#tick();
      }
      this.acc = Math.min(this.acc, DT);
      this.time += dt * scale;
    }
    this.#draw(running ? dt * (this.slow > 0 ? 0.35 : 1) : 0, dt);
  }

  #measure(dt) {
    const f = this.fps;
    f.frames++;
    f.time += dt;
    if (f.time < 1.5) return;
    f.value = f.frames / f.time;
    f.frames = f.time = 0;
    if (f.warmup > 0) return void f.warmup--;
    // Auto quality only ever steps down.
    if (this.settings.quality === 'auto' && f.value < 40 && this.autoTier !== 'low' && !document.hidden) {
      this.autoTier = this.autoTier === 'high' ? 'medium' : 'low';
      this.#applyQuality();
      f.warmup = 1;
    }
  }

  #draw(dt, realDt, render = true) {
    this.ui.feedTick();
    const sim = this.match.sim;
    const match = this.match;
    const alpha = Math.min(1, this.acc / DT);
    const lerp = (a, b, out) => {
      out.p.lerpVectors(a.p, b.p, alpha);
      out.q.slerpQuaternions(a.q, b.q, alpha);
      return out;
    };
    this.view ??= { plankPos: new THREE.Vector3(), plankQuat: new THREE.Quaternion(), crate: {}, netIntact: true, map: {} };
    const tmp = pose();
    lerp(this.prev.plank, this.cur.plank, tmp);
    this.view.plankPos.copy(tmp.p);
    this.view.plankQuat.copy(tmp.q);
    const a = this.prev.crate;
    const b = this.cur.crate;
    Object.assign(this.view.crate, { x: a.x + (b.x - a.x) * alpha, z: a.z + (b.z - a.z) * alpha, angle: a.angle + (b.angle - a.angle) * alpha });
    this.view.netIntact = sim.netIntact;
    for (const k in this.cur.map) this.view.map[k] = this.prev.map[k] + (this.cur.map[k] - this.prev.map[k]) * alpha;
    this.view.sim = sim;
    this.stage.roll = sim.map.id === 'pirate' ? this.view.map.tilt : 0;
    this.arena.update(dt, this.time, this.view);
    // The train lurching round a bend.
    if (sim.map.id === 'train' && !this.demo && this.settings.shake) this.stage.addShake(Math.abs(this.view.map.turn) * dt * 1.4);

    sim.props.forEach((p, i) => {
      const m = this.props[i];
      m.visible = !p.gone;
      lerp(this.prev.props[i], this.cur.props[i], tmp);
      m.position.copy(tmp.p);
      m.quaternion.copy(tmp.q);
    });

    const showcase = this.#isShowcase();
    const menu = this.mode === 'home' || this.mode === 'online';
    const focus = [];
    const all = [];
    const ledges = currentLedges(sim);
    sim.fighters.forEach((f, i) => {
      const view = this.views[i];
      const tag = this.tags[i];
      const ring = this.rings[i];
      const out = f.state === 'out';
      view.group.visible = !out && !showcase;
      ring.visible = false;
      if (out || showcase || menu) tag.hidden = true;
      if (out || showcase) return;
      lerp(this.prev.fighters[i], this.cur.fighters[i], tmp);
      const pos = tmp.p.clone();
      all.push(pos);
      if (pos.y > -2) focus.push(pos);

      let ledge = null;
      if (f.state === 'hang' || f.state === 'climbup') {
        const id = f.hang?.id ?? f.climb.id;
        const u = f.hang?.u ?? f.climb.u;
        const l = ledges[id];
        ledge = {
          point: new THREE.Vector3(l.ax + (l.bx - l.ax) * u, l.y + 0.05, l.az + (l.bz - l.az) * u),
          along: new THREE.Vector3(Math.abs(l.nz), 0, -Math.abs(l.nx)),
        };
      }
      let holdPoint = null;
      const held = heldObject(sim, f);
      if (held) {
        const list = f.holding.kind === 'fighter' ? [this.prev.fighters, this.cur.fighters] : [this.prev.props, this.cur.props];
        holdPoint = new THREE.Vector3().lerpVectors(list[0][held.id].p, list[1][held.id].p, alpha);
        if (held.state === 'ko') holdPoint.y -= 0.3;
      }
      const vel = new THREE.Vector3().copy(f.body.linvel());
      view.update(dt || 0.0001, {
        pos,
        quat: tmp.q,
        vel,
        yaw: f.yaw,
        state: f.state,
        held: f.heldBy !== null,
        grounded: f.grounded,
        punch: f.punch,
        butt: f.butt ? f.butt.t : null,
        emote: f.emote?.type ?? 0,
        holdPoint,
        ledge,
        win: match.phase === 'roundEnd' && match.side(match.winner) === match.side(i),
      });
      if (f.state === 'ko') this.effects.dizzy(view.head.position, this.time + i);

      const ground = this.probe.groundBelow(pos);
      if (ground !== null && !menu) {
        ring.visible = true;
        ring.position.set(pos.x, ground + 0.025, pos.z);
      }
    });

    if (showcase) this.#drawShowcase(realDt);
    this.stage.scene.updateMatrixWorld();

    const mode = showcase ? 'closeup' : menu ? 'menu' : 'match';
    this.stage.frame(realDt, showcase ? [this.#showcaseLook()] : focus, { shake: this.settings.shake, mode, time: this.time, zoom: this.mode === 'win' ? 12.5 : this.mode === 'lobby' && this.stage.camera.aspect < 1 ? 12 : 9 });
    this.stage.camera.updateMatrixWorld();
    this.probe.fade(this.stage.camera, showcase ? [] : all, realDt);
    this.effects.update(dt, this.stage.camera);
    if (render) this.stage.render(realDt);
    if (!this.demo && (this.mode === 'match' || this.mode === 'paused')) this.#drawHud(sim, match);
    else this.grabMarker.visible = false;
  }

  #showcaseLook() {
    const portrait = this.stage.camera.aspect < 1;
    const look = this.arena.showcase.clone();
    const sidePanel = this.mode === 'win' && !portrait && window.innerHeight <= 600;
    if (this.mode === 'lobby') {
      // Stand clear of the lobby panel: to its left, or above it on a tall screen.
      if (portrait) look.y -= 4;
      else look.x += 9 * 0.325 * this.stage.camera.aspect * 0.5;
    } else if (sidePanel) look.x += 12.5 * 0.325 * this.stage.camera.aspect * 0.46;
    else if (this.mode === 'win') look.y -= portrait ? 1.3 : 0.3;
    else if (portrait) look.y -= 2.1;
    else look.x += 9 * 0.325 * this.stage.camera.aspect * 0.46;
    return look;
  }

  #drawShowcase(dt) {
    this.showEmote.t -= dt;
    const win = this.mode === 'win';
    this.showcase.update(Math.min(dt, 0.05) || 0.0001, {
      pos: this.arena.showcase,
      quat: new THREE.Quaternion(),
      vel: new THREE.Vector3(),
      yaw: win ? 0 : Math.sin(this.time * 0.7) * 0.45,
      state: 'normal',
      held: false,
      grounded: true,
      punch: null,
      butt: null,
      emote: !win && this.showEmote.t > 0 ? this.showEmote.type : 0,
      holdPoint: null,
      ledge: null,
      win,
    });
    if (win && Math.random() < 0.5) {
      const at = this.arena.showcase;
      this.effects.burst('confetti', { x: at.x + (Math.random() - 0.5) * 7, y: 4.5, z: at.z - Math.random() * 2 }, {
        n: 2, speed: 1, up: 0, size: 0.18, life: 2.6, gravity: -3, colors: ['#ff4d5a', '#3b8cff', '#2fc66b', '#ffc22e', '#ff6fb5'],
      });
    }
  }

  #drawHud(sim, match) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const v = new THREE.Vector3();
    sim.fighters.forEach((f, i) => {
      const tag = this.tags[i];
      if (f.state === 'out' || this.mode !== 'match') return;
      v.copy(this.views[i].head.position).addScaledVector(UP, 0.82).project(this.stage.camera);
      if (v.z > 1) return;
      tag.hidden = false;
      tag.style.left = `${THREE.MathUtils.clamp(((v.x + 1) / 2) * w, 24, w - 24)}px`;
      tag.style.top = `${THREE.MathUtils.clamp(((1 - v.y) / 2) * h, 40, h - 20)}px`;
      const bar = tag.lastChild;
      bar.hidden = f.stamina > 0.96;
      if (!bar.hidden) {
        bar.classList.toggle('low', f.stamina < 0.3);
        bar.firstChild.style.width = `${f.stamina * 100}%`;
      }
    });

    const me = sim.fighters[this.me];
    // Point out what a grab press would take, so grabbing never feels like guesswork.
    this.grabMarker.visible = false;
    if (match.phase === 'fight' && me.state === 'normal' && !me.holding && me.heldBy === null) {
      const t = findGrabTarget(sim, me);
      if (t) {
        const pos = t.kind === 'fighter' ? this.views[t.id].head.position : this.props[t.id].position;
        this.grabMarker.visible = true;
        this.grabMarker.position.set(pos.x, pos.y + (t.kind === 'fighter' ? 1.55 : 0.85) + Math.sin(this.time * 8) * 0.08, pos.z);
        this.grabMarker.rotation.y = this.time * 3;
      }
    }

    const touch = this.ui.touch;
    let hint = '';
    if (me.state === 'out') hint = match.teams && match.phase === 'fight' ? "You're out. Your team fights on." : "You're out. Next round in a moment.";
    else if (me.state === 'ko') hint = 'Dizzy! Hang in there.';
    else if (me.state === 'duck') hint = 'Hold on tight...';
    else if (match.phase === 'fight' && sim.map.mustDuck?.(sim) && me.state === 'normal') hint = touch ? 'Tunnel! Hold Grab to duck' : 'Tunnel! Hold L to duck';
    else if (sim.map.id === 'pirate' && sim.m.cannon.phase === 1 && Math.abs(me.body.translation().x - sim.m.cannon.x) < 1.3) hint = 'Cannon! Get out of the red lane';
    else if (me.heldBy !== null) hint = touch ? 'Wiggle the stick to break free!' : 'Wiggle the move keys, punch or headbutt to break free!';
    else if (me.state === 'hang') hint = touch ? 'Push towards the ledge or tap Jump to climb' : 'Push towards the ledge or press Space to climb';
    else if (me.state === 'ladder') hint = 'Push up to climb, Jump to hop off';
    else if (me.state === 'ride') hint = 'Punch from up here. Jump to leap off.';
    else if (me.holding) {
      if (touch) hint = 'Flick the stick and let go of Grab to throw';
      else hint = me.holding.kind === 'fighter' ? 'Release grab to throw (aim with move keys). E climbs on top.' : 'Release grab to throw, aim with move keys';
    }
    if (!hint && touch && this.stage.camera.aspect < 1 && match.roundTime < 4) hint = 'Turn your phone sideways to see the whole map';
    this.ui.updateHud({
      round: match.round,
      time: match.timeLeft,
      wins: match.wins,
      kos: match.wins.map((_, i) => match.kos(i)),
      out: sim.fighters.map((f) => f.state === 'out'),
      stamina: me.stamina,
      hint,
    });
  }
}
