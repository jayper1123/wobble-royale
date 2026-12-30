// Drives the real server with real Socket.IO clients.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createApp } from '../server/app.js';
import { clientAddress } from '../server/guard.js';
import { SKINS } from '../src/shared/roster.js';
import { RemoteMatch } from '../src/net/remoteMatch.js';
import { cleanName, uniqueName, normalizeCode, packInput, unpackInput, decodeSnapshot, encodeSnapshot } from '../src/net/protocol.js';
import { emptyInput } from '../src/sim/input.js';
import { Match } from '../src/sim/match.js';
import { initPhysics } from '../src/sim/sim.js';

await initPhysics();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (check, ms = 8000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${check}`);
    await sleep(10);
  }
};

const running = [];
// Close servers even when an assertion fails, or the test process would never exit.
afterEach(async () => {
  for (const close of running.splice(0)) await close();
});

async function server(options = {}) {
  const app = await createApp({ speed: 1, sweepMs: 40, ...options });
  const port = await app.listen(0, '127.0.0.1');
  const clients = [];
  const url = `http://127.0.0.1:${port}`;
  const client = async () => {
    const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    const c = { socket, room: null, starts: [], snaps: [], events: [], over: null, kicked: false, closed: null };
    socket.on('room', (r) => (c.room = r));
    socket.on('start', (m) => c.starts.push(m));
    socket.on('snap', (data, events) => {
      c.snaps.push(data);
      c.events.push(...events.map((e) => e[1]));
      if (c.snaps.length > 50) c.snaps.shift();
    });
    socket.on('over', (r) => (c.over = r));
    socket.on('kicked', () => (c.kicked = true));
    socket.on('closed', (reason) => (c.closed = reason));
    c.ask = (event, data = {}) => socket.timeout(3000).emitWithAck(event, data);
    c.latest = () => decodeSnapshot(c.snaps.at(-1));
    await new Promise((resolve, reject) => socket.once('connect', resolve).once('connect_error', reject));
    clients.push(c);
    return c;
  };
  const enter = async (c, event, data) => {
    const r = await c.ask(event, { skin: 'construction', color: 'red', assist: true, ...data });
    if (r.ok) Object.assign(c, { pid: r.pid, token: r.token, code: r.code, room: r.room });
    return r;
  };
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    for (const c of clients) c.socket.close();
    await app.close();
  };
  running.push(close);
  return { app, url, client, enter, close };
}

/** Host plus guests in one room. */
async function party(s, ...names) {
  const host = await s.client();
  await s.enter(host, 'create', { name: names[0] });
  const all = [host];
  for (const name of names.slice(1)) {
    const c = await s.client();
    const r = await s.enter(c, 'join', { name, code: host.code });
    assert.ok(r.ok, r.error);
    all.push(c);
  }
  return all;
}

test('names, codes and input frames survive the wire', () => {
  assert.equal(cleanName('  <b>Bo\u0000b</b>  '), 'bBob/b');
  assert.equal(cleanName('a very long name indeed'), 'a very long');
  assert.equal(cleanName('   '), '');
  assert.equal(uniqueName('Sam', ['sam', 'Sam 2']), 'Sam 3');
  assert.ok([...uniqueName('abcdefghijkl', ['abcdefghijkl'])].length <= 12);
  for (const raw of ['4821', ' 4821 ', 4821]) assert.equal(normalizeCode(raw), '4821');
  assert.equal(normalizeCode('0007'), '0007');
  for (const bad of ['482', '48211', 'WOB-4821', '48a1', '48 21', '', undefined]) assert.equal(normalizeCode(bad), null);
  const f = { ...emptyInput(), mx: -0.5, mz: 1, jump: true, grab: true, emote: 3 };
  assert.deepEqual(unpackInput(packInput(f)), f);
  assert.deepEqual(unpackInput('junk'), emptyInput());
  assert.deepEqual(unpackInput([1e9, NaN, 'x', 99]), { ...emptyInput(), mx: 1 });
});

test('a snapshot round-trips to within a centimetre', () => {
  const match = new Match({ players: [0, 1, 2, 3].map((i) => ({ name: `b${i}`, bot: true, difficulty: 'hard' })), seed: 3 });
  for (let i = 0; i < 900; i++) match.step();
  const snap = decodeSnapshot(encodeSnapshot(900, match, [1, 2, 3, 4]));
  assert.equal(snap.tick, 900);
  assert.equal(snap.phase, match.phase);
  assert.deepEqual(snap.acks, [1, 2, 3, 4]);
  match.sim.fighters.forEach((f, i) => {
    const p = f.body.translation();
    assert.ok(Math.hypot(snap.fighters[i].p.x - p.x, snap.fighters[i].p.y - p.y, snap.fighters[i].p.z - p.z) < 0.011);
    assert.equal(snap.fighters[i].state, f.state);
  });
  assert.equal(snap.props.length, match.sim.props.length);
});

test('health route answers, and unknown paths do not escape dist/', async () => {
  const s = await server();
  const health = await (await fetch(`${s.url}/healthz`)).json();
  assert.equal(health.ok, true);
  for (const path of ['/..%2f..%2fpackage.json', '/%2e%2e/package.json', '/nope']) {
    const res = await fetch(s.url + path);
    assert.ok([404, 503].includes(res.status), `${path} -> ${res.status}`);
    assert.doesNotMatch(await res.text(), /dependencies/);
  }
  await s.close();
});

test('create and join: codes, names, unique outfits, full room', async () => {
  const s = await server();
  const [host, b, c, d] = await party(s, 'Sam', 'sam', 'Sam', 'Ali');
  assert.match(host.code, /^\d{4}$/);
  await until(() => host.room.seats.every(Boolean));
  assert.deepEqual(host.room.seats.map((x) => x.name), ['Sam', 'sam 2', 'Sam 3', 'Ali']);
  const looks = new Set(host.room.seats.map((x) => `${x.skin}.${x.color}`));
  assert.equal(looks.size, 4, 'everyone asked for the same outfit; all got different ones');
  assert.equal(host.room.host, host.pid);

  // Asking for a taken outfit does not produce a clash.
  d.socket.emit('look', { skin: host.room.seats[0].skin, color: host.room.seats[0].color }, () => {});
  await sleep(80);
  assert.equal(new Set(host.room.seats.map((x) => `${x.skin}.${x.color}`)).size, 4);

  const extra = await s.client();
  assert.match((await s.enter(extra, 'join', { name: 'Eve', code: host.code })).error, /full/);
  const unused = host.code === '0000' ? '0001' : '0000';
  assert.match((await s.enter(extra, 'join', { name: 'Eve', code: unused })).error, /No room has code/);
  assert.match((await s.enter(extra, 'join', { name: 'Eve', code: '12' })).error, /4-number/);
  assert.match((await s.enter(extra, 'create', { name: ' <> ' })).error, /name/);
  await s.close();
});

test('start rules and bot fill', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  assert.match((await host.ask('start')).error, /ready/);
  await host.ask('options', { botFill: false });
  await host.ask('ready', { ready: true });
  assert.match((await host.ask('start')).error, /At least 2 players/);
  const guest = await s.client();
  await s.enter(guest, 'join', { name: 'Guest', code: host.code });
  assert.match((await guest.ask('start')).error, /host/);
  assert.equal((await host.ask('start')).ok, true);
  await until(() => guest.starts.length && host.starts.length);
  assert.equal(guest.starts[0].players.length, 2, 'bot fill off: empty seats stay empty');
  assert.ok(guest.starts[0].players.every((p) => !p.bot));
  assert.notEqual(guest.starts[0].you, host.starts[0].you);
  await s.close();
});

test('the server moves a fighter from its owner input and confirms it', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  await host.ask('ready', { ready: true });
  await host.ask('start');
  await until(() => host.snaps.length && host.latest().phase === 'fight', 6000);
  const me = host.starts[0].you;
  const from = host.latest().fighters[me].p;
  const dir = from.x > 0 ? -1 : 1;
  let seq = 1;
  const walk = setInterval(() => {
    const frame = packInput({ ...emptyInput(), mx: dir });
    host.socket.emit('in', [seq, host.latest().tick - 6, frame, frame]);
    seq += 2;
  }, 33);
  await sleep(500);
  clearInterval(walk);
  const snap = host.latest();
  assert.ok((snap.fighters[me].p.x - from.x) * dir > 0.8 || snap.fighters[me].state !== 'normal', 'walked');
  assert.ok(snap.acks[me] > 10);
  // Garbage must not hurt the room.
  host.socket.emit('in', 'nonsense');
  host.socket.emit('in', [-1, null]);
  host.socket.emit('start', null);
  host.socket.emit('options', 7);
  await sleep(100);
  assert.equal(s.app.rooms.size, 1);
  await s.close();
});

test('a full best-of-5 finishes, returns to the lobby, and can be replayed', async () => {
  const s = await server({ speed: 30 });
  const [host, guest] = await party(s, 'Host', 'Guest');
  await host.ask('ready', { ready: true });
  await host.ask('start');
  await until(() => host.over && guest.over, 40_000);
  assert.deepEqual(host.over, guest.over);
  assert.equal(host.over.rows.length, 4);
  const wins = host.over.rows.reduce((n, r) => n + r.wins, 0);
  assert.ok(wins >= 3 && wins <= 5);
  assert.ok(Math.max(...host.over.rows.map((r) => r.wins)) >= 2);
  await until(() => host.room.phase === 'lobby');
  assert.ok(host.room.seats.filter(Boolean).every((x) => !x.ready), 'ready states reset');
  assert.equal(host.room.results.rows.length, 4);
  assert.ok(host.events.some((e) => e.type === 'roundEnd'));
  assert.ok(host.events.some((e) => e.type === 'out'));
  await guest.ask('ready', { ready: true });
  assert.equal((await host.ask('start')).ok, true);
  await until(() => guest.starts.length === 2);
  await s.close();
});

test('lobby: kick, and the crown moves when the host leaves', async () => {
  const s = await server();
  const host = await s.client();
  await s.enter(host, 'create', { name: 'Host' });
  const a = await s.client();
  const b = await s.client();
  await s.enter(a, 'join', { name: 'A', code: host.code, clientId: 'browser-a' });
  await s.enter(b, 'join', { name: 'B', code: host.code, clientId: 'browser-b' });
  assert.equal((await a.ask('kick', { pid: b.pid })).ok, false);
  await host.ask('kick', { pid: a.pid });
  await until(() => a.kicked);
  assert.match((await s.enter(a, 'join', { name: 'A', code: host.code, clientId: 'browser-a' })).error, /removed/);
  await host.ask('leave');
  await until(() => b.room.host === b.pid);
  assert.equal(b.room.seats.filter(Boolean).length, 1);
  await s.close();
});

test('dropping mid-match: a bot covers, the match goes on, and the player can return', async () => {
  const s = await server({ speed: 3 });
  const [host, guest] = await party(s, 'Host', 'Guest');
  await guest.ask('ready', { ready: true });
  await host.ask('start');
  await until(() => guest.starts.length && host.starts.length);
  const room = s.app.rooms.get(host.code);
  const slot = host.starts[0].you;
  host.socket.close(); // the host vanishes
  await until(() => room.game.match.players[slot].bot);
  const tick = room.game.tick;
  await sleep(200);
  assert.ok(room.game.tick > tick, 'still simulating');

  const again = await s.client();
  const r = await again.ask('resume', { code: host.code, token: host.token });
  assert.equal(r.ok, true);
  await until(() => again.starts.length && again.snaps.length);
  assert.equal(again.starts[0].you, slot);
  assert.equal(room.game.match.players[slot].bot, false);

  // Leaving on purpose hands the fighter to a bot for good.
  await again.ask('leave');
  await until(() => room.game.match.players[slot].bot && room.hostPid === guest.pid);
  await s.close();
});

test('joining mid-match waits for the next one', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  await host.ask('ready', { ready: true });
  await host.ask('start');
  const late = await s.client();
  const r = await s.enter(late, 'join', { name: 'Late', code: host.code });
  assert.equal(r.ok, true);
  assert.equal(r.room.phase, 'match');
  await sleep(200);
  assert.equal(late.starts.length, 0);
  assert.equal(late.snaps.length, 0);
  await s.close();
});

test('the server cleans up: dropped seats, empty rooms, idle rooms', async () => {
  const s = await server({ seatGraceMs: 150, hostGraceMs: 80, emptyRoomMs: 250, idleRoomMs: 1200 });
  const [host, guest] = await party(s, 'Host', 'Guest');
  host.socket.close();
  await until(() => guest.room.host === guest.pid && guest.room.seats.filter(Boolean).length === 1, 3000);
  guest.socket.close();
  await until(() => s.app.rooms.size === 0, 3000);

  const [idler] = await party(s, 'Idler');
  await until(() => idler.closed === 'idle', 4000);
  assert.equal(s.app.rooms.size, 0);
  await s.close();
});

test('the client mirror interpolates others and predicts only your own movement', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  await host.ask('ready', { ready: true });
  let mirror = null;
  let queue = [];
  host.socket.on('start', (m) => (mirror = new RemoteMatch(m, (msg) => host.socket.emit('in', msg))));
  host.socket.on('snap', (d, e) => queue.push([d, e]));
  await host.ask('start');
  await until(() => mirror);
  // Nothing else may bump into us: idle bots and no loose props.
  const game = s.app.rooms.get(host.code).game;
  game.match.bots = game.match.players.map((p) => (p.bot ? { update: () => emptyInput() } : null));
  for (const prop of game.match.sim.props) {
    prop.gone = true;
    prop.body.setEnabled(false);
  }
  const run = async (ticks, input) => {
    const seen = [];
    for (let i = 0; i < ticks; i++) {
      for (const [d, e] of queue) mirror.push(d, e);
      queue = [];
      seen.push(...mirror.step(input));
      await sleep(1000 / 60);
    }
    return seen;
  };
  const events = await run(180, emptyInput());
  assert.ok(events.some((e) => e.type === 'go'));
  assert.equal(mirror.phase, 'fight');
  const me = mirror.sim.fighters[mirror.me];
  const x0 = me.body.translation().x;
  const dir = x0 > 0 ? -1 : 1;
  await run(8, { ...emptyInput(), mx: dir }); // ~130 ms: less than the interpolation delay plus a round trip
  assert.equal(me.state, 'normal');
  assert.ok((me.body.translation().x - x0) * dir > 0.25, `predicted ahead: ${me.body.translation().x - x0}`);
  assert.equal(me.holding, null);
  mirror.sim.free();
  await s.close();
});

test('an online punch is judged where the attacker saw the target', () => {
  const sim = new Match({ players: [0, 1].map((i) => ({ name: `p${i}`, bot: false })), seed: 1 }).sim;
  const [a, b] = sim.fighters;
  const put = (f, x) => {
    f.body.setTranslation({ x, y: 0.92, z: 1.5 }, true);
    f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  };
  const run = (n, input = emptyInput()) => {
    for (let i = 0; i < n; i++) sim.step([input, emptyInput()]);
  };
  const punch = (viewLag) => {
    a.viewLag = viewLag;
    put(a, -1);
    put(b, 0.2);
    a.yaw = Math.PI / 2;
    a.punchCd = [0, 0];
    a.punch = null;
    run(20);
    put(b, 2.2); // stepped out of reach a moment ago
    run(1);
    const hits = a.stats.hits;
    run(1, { ...emptyInput(), punchL: true });
    run(8);
    return a.stats.hits - hits;
  };
  assert.equal(punch(0), 0, 'no lag: it is a miss');
  assert.equal(punch(15), 1, '250 ms behind: on their screen the target was still there');
  sim.free();
});

test('a second connection with the same seat token takes over, and the first is told', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  let told = false;
  host.socket.on('replaced', () => (told = true));
  const copy = await s.client();
  assert.equal((await copy.ask('resume', { code: host.code, token: host.token })).ok, true);
  await until(() => told);
  host.socket.emit('leave', {}, () => {}); // the old tab no longer speaks for the seat
  await sleep(80);
  assert.equal(s.app.rooms.get(host.code).connected.length, 1);
  assert.equal((await copy.ask('resume', { code: host.code, token: 'wrong' })).ok, false);
  await s.close();
});

/** A code no room has. */
const wrong = (s, i) => {
  let n = i;
  while (s.app.rooms.has(String(n).padStart(4, '0'))) n++;
  return String(n).padStart(4, '0');
};

test('guessing codes is slowed, then blocked, even with the right code', async () => {
  const s = await server({ joinBlockMs: 400, joinMaxBlockMs: 2000, serverMisses: 1000 });
  const [host] = await party(s, 'Host');
  const guess = async (code) => {
    const c = await s.client(); // a new socket each time: reconnecting must not reset anything
    return s.enter(c, 'join', { name: 'Guess', code });
  };
  for (let i = 0; i < 4; i++) assert.match((await guess(wrong(s, i))).error, /No room/);
  assert.match((await guess(wrong(s, 4))).error, /Too many wrong codes/);
  assert.match((await guess(host.code)).error, /Too many wrong codes/, 'a blocked address learns nothing');
  await sleep(450);
  assert.equal((await guess(host.code)).ok, true);
  // The second block lasts twice as long, and joining successfully did not reset it.
  for (let i = 0; i < 5; i++) await guess(wrong(s, 10 + i));
  await sleep(450);
  assert.match((await guess(host.code)).error, /Too many/);
  await sleep(450);
  assert.equal((await guess(host.code)).ok, true);
  await s.close();
});

test('a server-wide cap holds when the address keeps changing', async () => {
  const s = await server({ trustProxy: true, serverMisses: 8, serverWindowMs: 500 });
  const [host] = await party(s, 'Host');
  const from = async (ip, code) => {
    const socket = io(s.url, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders: { 'cf-connecting-ip': ip } });
    await new Promise((resolve) => socket.once('connect', resolve));
    const r = await socket.timeout(3000).emitWithAck('join', { name: 'Guess', code });
    socket.close();
    return r;
  };
  for (let i = 0; i < 8; i++) await from(`10.0.0.${i}`, wrong(s, i));
  assert.match((await from('10.0.1.1', host.code)).error, /on this server/);
  await sleep(550);
  assert.equal((await from('10.0.1.2', host.code)).ok, true);
  await s.close();
});

test('client address: proxy headers only count behind a proxy', () => {
  const handshake = { address: '::ffff:10.1.1.1', headers: { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-for': '6.6.6.6, 10.0.0.1' } };
  assert.equal(clientAddress(handshake, false), '::ffff:10.1.1.1');
  assert.equal(clientAddress(handshake, true), '203.0.113.9');
  assert.equal(clientAddress({ address: '::1', headers: {} }, true), '0:0:0:0');
  const six = (ip) => clientAddress({ address: ip, headers: {} }, false);
  assert.equal(six('2001:db8:1:2::5'), six('2001:0db8:0001:0002:aaaa::1'));
  assert.notEqual(six('2001:db8:1:2::5'), six('2001:db8:1:3::5'));
});

test('a closed room is reported as closed, and resume cannot probe for rooms', async () => {
  const s = await server();
  const [gone] = await party(s, 'Gone');
  await gone.ask('leave');
  const late = await s.client();
  assert.match((await s.enter(late, 'join', { name: 'Late', code: gone.code })).error, /has closed/);

  const [host] = await party(s, 'Host');
  const [other] = await party(s, 'Other');
  const real = await other.ask('resume', { code: host.code, token: 'nope' });
  const fake = await other.ask('resume', { code: wrong(s, 0), token: 'nope' });
  assert.deepEqual(real, fake);
  assert.ok(s.app.rooms.has(other.code), 'a failed resume leaves you where you were');
  await s.close();
});

test('bot fill: the saved choice applies, and off means humans only', async () => {
  const s = await server();
  const host = await s.client();
  await s.enter(host, 'create', { name: 'Host', botFill: false });
  assert.equal(host.room.botFill, false);
  const guests = [];
  for (const name of ['Bea', 'Cy']) {
    const c = await s.client();
    await s.enter(c, 'join', { name, code: host.code });
    guests.push(c);
  }
  // Guests see the setting but cannot change it.
  await guests[0].ask('options', { botFill: true });
  assert.equal(s.app.rooms.get(host.code).botFill, false);
  await host.ask('ready', { ready: true });
  assert.equal((await host.ask('start')).ok, true);
  await until(() => host.starts.length);
  assert.equal(host.starts[0].players.length, 3);
  // Someone dropping does not bring a bot in.
  guests[1].socket.disconnect();
  await sleep(150);
  const { match } = s.app.rooms.get(host.code).game;
  assert.ok(match.players.every((p) => !p.bot));
  assert.ok(match.bots.every((b) => !b));
  await s.close();
});

test('bot fill off also allows a full room of four', async () => {
  const s = await server();
  const all = await party(s, 'A', 'B', 'C', 'D');
  await all[0].ask('options', { botFill: false });
  await all[0].ask('ready', { ready: true });
  assert.equal((await all[0].ask('start')).ok, true);
  await until(() => all[0].starts.length);
  assert.deepEqual(all[0].starts[0].players.map((p) => p.bot), [false, false, false, false]);
  await s.close();
});

test('the new skins work in the lobby and in a match', async () => {
  const s = await server();
  const [host] = await party(s, 'Host');
  const guest = await s.client();
  await s.enter(guest, 'join', { name: 'Guest', code: host.code, skin: 'sumo', color: 'blue' });
  await until(() => host.room.seats[1]?.skin === 'sumo');
  for (const skin of ['rabbi', 'principal', 'lifeguard', 'astronaut', 'chicken', 'goalie']) {
    await host.ask('look', { skin, color: 'blue' });
    await until(() => host.room.seats[0].skin === skin);
    assert.equal(host.room.seats[0].color, 'blue', 'different skins may share a colour');
  }
  // Same skin and colour as someone else: the colour changes.
  await host.ask('look', { skin: 'sumo', color: 'blue' });
  await until(() => host.room.seats[0].skin === 'sumo');
  assert.notEqual(host.room.seats[0].color, 'blue');
  await host.ask('ready', { ready: true });
  await host.ask('start');
  await until(() => guest.starts.length);
  assert.equal(guest.starts[0].players[1].skin, 'sumo');
  assert.ok(guest.starts[0].players.filter((p) => p.bot).every((p) => SKINS.some((k) => k.id === p.skin)));
  await s.close();
});
