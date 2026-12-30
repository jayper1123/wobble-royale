// Eight-player rooms, team modes, team rules and first to 3.
import test from 'node:test';
import assert from 'node:assert/strict';
import { initPhysics, Sim } from '../src/sim/sim.js';
import { Match } from '../src/sim/match.js';
import { emptyInput } from '../src/sim/input.js';
import * as C from '../src/sim/constants.js';
import { encodeSnapshot, decodeSnapshot } from '../src/net/protocol.js';
import { lineup, startProblem, balanceTeams, teamCounts } from '../src/shared/teams.js';
import { MAPS, SKINS, COLORS, freeOutfit, botOutfit, brightness, lettering } from '../src/shared/roster.js';
import { until, server, party } from './helpers.js';

await initPhysics();

const names = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);
const people = (...teams) => teams.map((team, order) => ({ team, order }));
const seatsOf = (client) => client.room.seats.filter(Boolean);
const teamsOf = (client) => teamCounts(seatsOf(client));
const fighters = (n, team = () => null) => Array.from({ length: n }, (_, i) => ({ name: `F${i}`, team: team(i), bot: false }));
const place = (match, id, x, z, y = C.HALF + 0.02) => {
  const f = match.sim.fighters[id];
  f.body.setTranslation({ x, y, z }, true);
  f.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  return f;
};
const toFight = (match) => {
  while (match.phase !== 'fight') match.step();
};
const drop = (match, ...ids) => {
  for (const id of ids) place(match, id, 30, 0, -12);
  return match.step();
};

// ---------------------------------------------------------------- arithmetic

test('line-ups: presets fill their teams, free-for-all fills to eight, custom only evens up', () => {
  assert.deepEqual(lineup('ffa', true, people(0, 1)).total, 8);
  assert.deepEqual(lineup('ffa', false, people(0, 1)).total, 2);
  assert.deepEqual(lineup('2v2', true, people(0, 0)).bots, [0, 2]);
  assert.deepEqual(lineup('3v3', true, people(0, 1)).bots, [2, 2]);
  assert.equal(lineup('4v4', true, people(0)).total, 8);
  assert.deepEqual(lineup('custom', true, people(0, 0, 1)).bots, [0, 1]);
  assert.deepEqual(lineup('custom', true, people(0, 0, 0, 0, 0, 1)).bots, [0, 2], 'never past eight');
  assert.deepEqual(lineup('custom', false, people(0, 0, 1)).bots, [0, 0], 'uneven stays uneven');
  assert.equal(startProblem('custom', false, people(0, 0, 1)), null, '2v1 can start');
  assert.equal(startProblem('custom', false, people(0, 0, 0, 1)), null, '3v1 can start');
  assert.match(startProblem('custom', false, people(0, 0)), /at least 1/);
  assert.match(startProblem('2v2', false, people(0, 0, 0, 1)), /more than 2/);
  assert.match(startProblem('2v2', true, people(0, 1, 0, 1, 0)), /holds 4/);
});

test('auto-balance evens the teams by moving the newest arrivals', () => {
  const humans = people(0, 0, 0, 0, 0, 1);
  balanceTeams(humans);
  assert.deepEqual(teamCounts(humans), [3, 3]);
  assert.deepEqual(humans.map((h) => h.team), [0, 0, 0, 1, 1, 1]);
});

test('outfits stay unique with eight players, even when everyone wants the same one', () => {
  const worn = [];
  for (let i = 0; i < 8; i++) worn.push(freeOutfit(worn, 'chef', 'red'));
  assert.equal(new Set(worn.map((w) => `${w.skin}.${w.color}`)).size, 8);
  for (let i = 0; i < 20; i++) {
    const bots = [];
    for (let n = 0; n < 8; n++) bots.push(botOutfit(bots));
    assert.equal(new Set(bots.map((w) => `${w.skin}.${w.color}`)).size, 8);
    assert.equal(new Set(bots.map((w) => w.color)).size, 8, 'eight colours, one each');
  }
});

test('white and black are colours for every skin', () => {
  assert.equal(COLORS.length, 8);
  for (const color of ['white', 'black']) {
    for (const skin of SKINS) assert.deepEqual(freeOutfit([], skin.id, color), { skin: skin.id, color });
  }
  const hex = (id) => COLORS.find((c) => c.id === id).hex;
  assert.ok(brightness(hex('white')) > 0.8 && brightness(hex('black')) < 0.3);
  assert.ok(brightness(lettering(hex('black'))) > 0.6, 'black players get readable lettering');
});

test('white and black work in the lobby and in a match, for people and bots', async () => {
  const s = await server();
  const [host, guest] = await party(s, 'Host', 'Guest');
  for (const color of ['white', 'black']) {
    for (const skin of SKINS) {
      await host.ask('look', { skin: skin.id, color });
      await until(() => guest.room.seats[0].skin === skin.id && guest.room.seats[0].color === color);
    }
  }
  await guest.ask('look', { skin: 'chef', color: 'white' });
  await until(() => host.room.seats[1].color === 'white');
  const players = await begin([host, guest]);
  assert.deepEqual(players.slice(0, 2).map((p) => [p.color, p.hex]), [['black', '#34323f'], ['white', '#eef0f7']]);
  assert.equal(new Set(players.map((p) => p.color)).size, 8, 'bots wear the colours nobody picked');
  await s.close();
});

// ---------------------------------------------------------------- maps

test('every map has eight clear places to start', () => {
  for (const { id } of MAPS) {
    const sim = new Sim({ map: id, count: 8, seed: 3 });
    const spots = sim.map.spawns;
    assert.equal(spots.length, 8, id);
    for (const [i, [x, z]] of spots.entries()) {
      for (const [j, [u, v]] of spots.entries()) if (i < j) assert.ok(Math.hypot(x - u, z - v) > 1.2, `${id}: spawns ${i} and ${j} overlap`);
      for (const prop of sim.props) {
        const p = prop.body.translation();
        if (p.y < 1.4 && p.y > -0.2) assert.ok(Math.hypot(x - p.x, z - p.z) > 0.7, `${id}: spawn ${i} is inside a ${prop.kind}`);
      }
    }
    for (let t = 0; t < 120; t++) sim.step(Array.from({ length: 8 }, emptyInput));
    for (const f of sim.fighters) assert.ok(f.state === 'normal' && f.body.translation().y > 0.5, `${id}: fighter ${f.id} did not start safely (${f.state})`);
    sim.free();
  }
});

test('teams start on opposite sides', () => {
  for (const { id } of MAPS) {
    const match = new Match({ map: id, seed: 9, players: fighters(8, (i) => i % 2) });
    const x = (team) => match.sim.fighters.filter((f) => f.team === team).map((f) => f.body.translation().x);
    assert.ok(Math.max(...x(0)) < Math.min(...x(1)), id);
    match.sim.free();
  }
});

// ---------------------------------------------------------------- team rules

test('the last team standing wins, and the first team to 3 takes the match', () => {
  const match = new Match({ seed: 4, players: fighters(4, (i) => (i < 2 ? 0 : 1)) });
  for (let round = 1; round <= 3; round++) {
    toFight(match);
    drop(match, 2);
    assert.equal(match.phase, 'fight', 'one of their team is still up');
    const events = drop(match, 3);
    assert.ok(events.some((e) => e.type === 'roundEnd'));
    assert.deepEqual(match.wins, [round, round, 0, 0]);
    let over = false;
    while (match.phase === 'roundEnd') over ||= match.step().some((e) => e.type === 'matchEnd');
    assert.equal(over, round === 3);
  }
  assert.equal(match.phase, 'matchEnd');
  assert.equal(match.players[match.champion()].team, 0);
});

test('free-for-all goes past five rounds if nobody has three wins', () => {
  const match = new Match({ seed: 5, players: fighters(4) });
  const winners = [0, 1, 2, 3, 0, 1, 2, 3, 0];
  for (const winner of winners) {
    toFight(match);
    drop(match, ...[0, 1, 2, 3].filter((i) => i !== winner));
    while (match.phase === 'roundEnd') match.step();
  }
  assert.equal(match.phase, 'matchEnd');
  assert.equal(match.history.length, 9);
  assert.deepEqual(match.wins, [3, 2, 2, 2]);
});

test('thrown off by a teammate: the other team scores and the throw is marked as a team KO', () => {
  const match = new Match({ seed: 6, players: fighters(4, (i) => (i < 2 ? 0 : 1)) });
  toFight(match);
  for (const p of match.sim.props) {
    p.gone = true;
    p.body.setEnabled(false);
  }
  place(match, 2, -9, -2);
  place(match, 3, -9, 2);
  place(match, 0, 8.6, 0).yaw = Math.PI / 2;
  place(match, 1, 9.7, 0);
  const go = (input, ticks) => {
    const events = [];
    for (let i = 0; i < ticks; i++) events.push(...match.step([input]));
    return events;
  };
  go({ ...emptyInput(), grab: true }, 20);
  assert.equal(match.sim.fighters[0].holding?.id, 1, 'a teammate can be grabbed');
  go({ ...emptyInput(), grab: true, mx: 1 }, 30);
  const events = go({ ...emptyInput(), mx: 1 }, 1).concat(go(emptyInput(), 240));
  const out = events.find((e) => e.type === 'out' && e.id === 1);
  assert.ok(out, 'the thrown teammate left the roof');
  assert.equal(out.by, 0);
  assert.equal(out.teamkill, true);
  const end = events.find((e) => e.type === 'roundEnd');
  assert.equal(end.reason, 'teamkill');
  assert.deepEqual(match.wins, [0, 0, 1, 1]);
  assert.equal(match.totals[0].teamkills, 1);
});

test('punches and headbutts move a teammate much less than an enemy', () => {
  const shove = (team, button) => {
    const sim = new Sim({ seed: 2, count: 4, teams: [0, team, 1, 1] });
    const put = (i, x, z) => {
      sim.fighters[i].body.setTranslation({ x, y: C.HALF + 0.02, z }, true);
      sim.fighters[i].yaw = 0;
    };
    put(0, -2, 0);
    put(1, -2, 1);
    put(2, 8, 4);
    put(3, 8, -4);
    const idle = () => Array.from({ length: 4 }, emptyInput);
    for (let i = 0; i < 5; i++) sim.step(idle());
    let speed = 0;
    for (let i = 0; i < 40; i++) {
      const inputs = idle();
      inputs[0][button] = i === 0;
      sim.step(inputs);
      const v = sim.fighters[1].body.linvel();
      speed = Math.max(speed, Math.hypot(v.x, v.z));
    }
    const daze = sim.fighters[1].daze;
    sim.free();
    return { speed, daze };
  };
  for (const button of ['punchL', 'headbutt']) {
    const enemy = shove(1, button);
    const friend = shove(0, button);
    assert.ok(enemy.speed > 2, `${button} lands on an enemy`);
    assert.ok(friend.speed > 0.3 && friend.speed < enemy.speed * 0.6, `${button}: ${friend.speed} against ${enemy.speed}`);
    assert.ok(friend.daze < enemy.daze);
  }
});

test('team bots fight each other to a finish on every map, 8 at once', () => {
  for (const { id } of MAPS) {
    const match = new Match({ map: id, seed: 11, players: Array.from({ length: 8 }, (_, i) => ({ team: i < 4 ? 0 : 1, bot: true, difficulty: 'hard' })) });
    let n = 0;
    while (match.phase !== 'matchEnd' && n++ < 60 * 60 * 12) match.step();
    assert.equal(match.phase, 'matchEnd', id);
    assert.equal(Math.max(...match.wins), 3);
    const teamkills = match.totals.reduce((sum, t) => sum + t.teamkills, 0);
    const kos = match.totals.reduce((sum, t) => sum + t.kos, 0);
    assert.ok(teamkills <= kos / 4, `${id}: bots mostly go for the other side (${teamkills} of ${kos})`);
    match.sim.free();
  }
});

test('an eight-fighter snapshot carries who holds whom, team wins and KOs', () => {
  const match = new Match({ seed: 1, players: fighters(8, (i) => i % 2) });
  match.sim.fighters[0].holding = { kind: 'fighter', id: 7 };
  match.sim.fighters[1].holding = { kind: 'prop', id: match.sim.props.length - 1 };
  match.sim.fighters[2].stats.kos = 3;
  const s = decodeSnapshot(encodeSnapshot(1, match, Array(8).fill(0)));
  assert.deepEqual(s.fighters[0].holding, { kind: 'fighter', id: 7 });
  assert.deepEqual(s.fighters[1].holding, { kind: 'prop', id: match.sim.props.length - 1 });
  assert.equal(s.kos[2], 3);
  assert.equal(s.fighters.length, 8);
});

// ---------------------------------------------------------------- rooms

/** Everyone readies up, the host starts, and every client gets the same line-up. */
async function begin(clients) {
  const [host] = clients;
  for (const c of clients) await c.ask('ready', { ready: true });
  const before = clients.map((c) => c.starts.length);
  const r = await host.ask('start');
  assert.ok(r.ok, r.error);
  await until(() => clients.every((c, i) => c.starts.length > before[i]));
  const starts = clients.map((c) => c.starts.at(-1));
  for (const s of starts) assert.deepEqual(s.players, starts[0].players, 'all screens see the same teams');
  assert.equal(new Set(starts.map((s) => s.you)).size, clients.length, 'everyone drives a different fighter');
  return starts[0].players;
}

/** Let bots finish the match for everybody, then check the winner and the lobby. */
async function finish(s, clients) {
  const [host] = clients;
  const room = s.app.rooms.get(host.code);
  const { match } = room.game;
  match.players.forEach((p, i) => {
    if (!p.bot) match.setBot(i, true, 'hard');
  });
  await until(() => clients.every((c) => c.over) && host.room.phase === 'lobby', 45_000);
  const { over } = host;
  for (const c of clients) assert.deepEqual(c.over, over);
  assert.equal(Math.max(...over.rows.map((r) => r.wins)), 3, 'first to 3');
  if (over.team !== null) {
    assert.ok(over.rows.filter((r) => r.team === over.team).every((r) => r.wins === 3));
    assert.ok(over.rows.filter((r) => r.team !== over.team).every((r) => r.wins < 3));
  }
  for (const c of clients) c.over = null;
  return over;
}

const count = (players, key) => players.filter(key).length;
const split = (players) => [count(players, (p) => p.team === 0), count(players, (p) => p.team === 1)];

test('eight humans play free-for-all: codes, joining, every map, back to the lobby', async () => {
  const s = await server({ speed: 40 });
  const clients = await party(s, ...names(8));
  const [host] = clients;
  assert.match(host.code, /^\d{4}$/);
  await until(() => seatsOf(host).length === 8);
  for (const { id } of MAPS) {
    await host.ask('options', { map: id, botFill: false });
    await until(() => clients.every((c) => c.room.map === id));
    const players = await begin(clients);
    assert.equal(players.length, 8);
    assert.ok(players.every((p) => !p.bot && p.team === null));
    assert.equal(new Set(players.map((p) => `${p.skin}.${p.color}`)).size, 8);
    const over = await finish(s, clients);
    assert.equal(over.team, null);
    assert.equal(over.rows.length, 8);
    assert.equal(host.room.map, id);
    assert.equal(seatsOf(host).length, 8, 'everyone is still in the room');
  }
  await s.close();
});

test('bot fill makes free-for-all eight, and 2v2, 3v3 and 4v4 start with full teams', async () => {
  const s = await server({ speed: 40 });
  const clients = await party(s, 'Host', 'Guest');
  const [host] = clients;
  for (const [mode, total] of [['ffa', 8], ['2v2', 4], ['3v3', 6], ['4v4', 8]]) {
    await host.ask('options', { mode, botFill: true });
    await until(() => clients.every((c) => c.room.mode === mode));
    const players = await begin(clients);
    assert.equal(players.length, total, mode);
    assert.equal(count(players, (p) => p.bot), total - 2);
    if (mode !== 'ffa') assert.deepEqual(split(players), [total / 2, total / 2], mode);
    assert.equal(new Set(players.map((p) => `${p.skin}.${p.color}`)).size, total);
    await finish(s, clients);
  }
  await s.close();
});

test('2v2 with four humans, and 2v1 uneven with bot fill off', async () => {
  const s = await server({ speed: 40 });
  const four = await party(s, 'A', 'B', 'C', 'D');
  const [host] = four;
  await host.ask('options', { mode: '2v2', botFill: false, map: 'train' });
  await until(() => teamsOf(host).join() === '2,2');
  let players = await begin(four);
  assert.deepEqual(split(players), [2, 2]);
  assert.ok(players.every((p) => !p.bot));
  await finish(s, four);

  const three = await party(s, 'X', 'Y', 'Z');
  await three[0].ask('options', { mode: 'custom', botFill: false, map: 'pirate' });
  await until(() => three[0].room.mode === 'custom' && teamsOf(three[0]).join() === '2,1');
  players = await begin(three);
  assert.deepEqual(split(players), [2, 1]);
  assert.equal(players.length, 3);
  await finish(s, three);
  await s.close();
});

test('the server refuses a match that would go past its fighter limit', async () => {
  const s = await server();
  const hosts = [];
  for (const name of ['One', 'Two', 'Three']) {
    const [host] = await party(s, name);
    await host.ask('ready', { ready: true });
    hosts.push(host);
  }
  assert.ok((await hosts[0].ask('start')).ok);
  assert.ok((await hosts[1].ask('start')).ok, 'two full eight-fighter matches fit');
  assert.match((await hosts[2].ask('start')).error, /busy/);
  await hosts[2].ask('options', { mode: '2v2' });
  assert.match((await hosts[2].ask('start')).error, /busy/, 'sixteen fighters is the ceiling');
  await s.close();
});

test('only the host changes the mode, and everyone, late joiners too, sees it', async () => {
  const s = await server();
  const [host, guest] = await party(s, 'Host', 'Guest');
  assert.equal(host.room.mode, 'ffa');
  await guest.ask('options', { mode: '4v4' });
  assert.equal(s.app.rooms.get(host.code).mode, 'ffa');
  await host.ask('options', { mode: '3v3' });
  await until(() => guest.room.mode === '3v3' && host.room.mode === '3v3');
  for (const junk of ['9v9', '__proto__', 7, null]) await host.ask('options', { mode: junk });
  assert.equal(s.app.rooms.get(host.code).mode, '3v3');

  // Joining during a match: a seat for next time, with the settings in view.
  for (const c of [host, guest]) await c.ask('ready', { ready: true });
  await host.ask('start');
  const late = await s.client();
  const r = await s.enter(late, 'join', { name: 'Late', code: host.code });
  assert.equal(r.room.phase, 'match');
  assert.equal(r.room.mode, '3v3');
  assert.equal(r.room.map, 'rooftop');
  assert.ok([0, 1].includes(r.room.seats.find((x) => x?.pid === r.pid).team));
  assert.equal(late.starts.length, 0);

  const again = await s.client();
  await s.enter(again, 'create', { name: 'Saved', mode: 'custom' });
  assert.equal(again.room.mode, 'custom', "the host's saved mode comes with a new room");
  await s.close();
});

test('switching teams: tap an open seat in presets, host moves anyone, custom is the host only', async () => {
  const s = await server();
  const [host, a, b, c] = await party(s, 'Host', 'A', 'B', 'C');
  const team = (client) => host.room.seats.find((x) => x?.pid === client.pid).team;
  assert.match((await a.ask('team', { team: 0 })).error, /no teams/);

  await host.ask('options', { mode: '3v3' });
  const before = team(a);
  assert.ok((await a.ask('team', { team: 1 - before })).ok, 'an open seat can be taken');
  await until(() => team(a) === 1 - before);
  assert.match((await a.ask('team', { target: b.pid, team: 0 })).error, /host/i);

  await host.ask('options', { mode: '2v2' });
  await host.ask('balance');
  await until(() => teamsOf(host).join() === '2,2');
  assert.match((await a.ask('team', { team: 1 - team(a) })).error, /full/);
  const was = team(a);
  assert.ok((await host.ask('team', { target: a.pid, team: 1 - was })).ok, 'the host can swap people');
  await until(() => team(a) === 1 - was);
  assert.deepEqual(teamsOf(host), [2, 2]);

  await host.ask('options', { mode: 'custom' });
  assert.match((await c.ask('team', { team: 1 - team(c) })).error, /host sets/);
  for (const p of [host, a, b, c]) await host.ask('team', { target: p.pid, team: p === c ? 1 : 0 });
  await until(() => teamsOf(host).join() === '3,1');

  assert.match((await c.ask('balance')).error, /host/);
  assert.equal(teamsOf(host).join(), '3,1', 'nothing moves until the host asks');
  assert.ok((await host.ask('balance')).ok);
  await until(() => teamsOf(host).join() === '2,2');
  await s.close();
});

test('a team player who drops is covered by a bot on the same team, and gets the seat back', async () => {
  const s = await server();
  const clients = await party(s, 'Host', 'Guest');
  const [host, guest] = clients;
  await host.ask('options', { mode: 'custom', botFill: false });
  await begin(clients);
  const room = s.app.rooms.get(host.code);
  const slot = guest.starts[0].you;
  const side = guest.starts[0].players[slot].team;
  const { token, code } = guest;
  guest.socket.close();
  await until(() => room.game.match.players[slot].bot);
  assert.equal(room.game.match.players[slot].team, side);
  assert.equal(room.game.match.sim.fighters[slot].team, side);

  const back = await s.client();
  assert.ok((await back.ask('resume', { code, token })).ok);
  await until(() => back.starts.length);
  assert.equal(back.starts[0].you, slot);
  assert.equal(room.game.match.players[slot].bot, false);
  await s.close();
});
