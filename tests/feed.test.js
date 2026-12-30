// The kill feed: which line an elimination gets, what it reads as, and how long it stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEED, Feed, feedKind, feedLine, feedText, linesFor } from '../src/shared/feed.js';
import { FEED_ICONS } from '../src/ui/icons.js';
import { SKINS } from '../src/shared/roster.js';
import { Match } from '../src/sim/match.js';
import { Sim, initPhysics } from '../src/sim/sim.js';
import { emptyInput } from '../src/sim/input.js';
import { until, server, party } from './helpers.js';

await initPhysics();

const players = [
  { name: 'Zed', skin: 'goalie' },
  { name: 'Moxie', skin: 'chef' },
  { name: 'Pip', skin: 'rabbi' },
];
const out = (extra) => ({ type: 'out', id: 1, cause: 'fall', by: null, how: null, hazard: null, mate: null, teamkill: false, teamThrow: false, n: 0, ...extra });
const read = (event, map = 'rooftop') => feedText(feedLine(event, { players, map }), players);
const all = (event, map) => Array.from({ length: 60 }, (_, n) => read({ ...event, n }, map));

const KINDS = ['punch', 'bonk', 'throw', 'prop', 'cement', 'shaft', 'gap', 'shark', 'tunnel', 'cannon', 'teamkill', 'takeover', 'fall'];

test('lines use the display names of whoever was involved', () => {
  const lines = all(out({ by: 0, how: 'punch' }));
  assert.ok(lines.every((l) => l.includes('Zed') && l.includes('Moxie')), lines.join('\n'));
  assert.ok(lines.includes('Zed yeeted Moxie off the roof'));
  assert.ok(all(out({ by: 0, how: 'throw' }), 'train').includes('Zed dropped Moxie off the train'));
  assert.ok(all(out({ by: 0, how: 'bonk' })).includes('Zed bonked Moxie into next week'));
});

test('a teammate throwing you off gets the teamkill line', () => {
  const event = out({ by: 0, how: 'throw', mate: 0, teamkill: true, teamThrow: true });
  assert.equal(feedKind(event), 'teamkill');
  assert.equal(read(event), 'Zed teamkilled Moxie. Classic.');
  assert.ok(all(event).every((l) => l.includes('Zed') && l.includes('Moxie')));
  // Even when an enemy hit them last, the line names the teammate who threw.
  assert.match(read(out({ by: 2, how: 'punch', mate: 0, teamThrow: true })), /^Zed teamkilled Moxie/);
});

test('with nobody to blame the hazard does the talking', () => {
  assert.ok(all(out({ cause: 'cement' })).includes('Moxie got cemented'));
  assert.ok(all(out({ cause: 'sharks' }), 'pirate').includes('Shark chose Moxie'));
  assert.ok(all(out({ cause: 'tracks' }), 'train').includes('Train gap ate Moxie'));
  assert.ok(all(out({ cause: 'tracks', hazard: 'tunnel' }), 'train').includes('Tunnel said no to Moxie'));
  assert.ok(all(out({ cause: 'sharks', hazard: 'cannon' }), 'pirate').includes('Cannonball met Moxie'));
  for (const cause of ['cement', 'shaft', 'tracks', 'sharks']) assert.ok(all(out({ cause })).every((l) => !l.includes('Zed')));
});

test('going out by yourself gets a self-elimination line', () => {
  const lines = all(out({}));
  assert.ok(lines.includes('Moxie walked off. No thoughts.'));
  assert.ok(lines.includes('Moxie could not fly'));
  assert.ok(lines.includes('Moxie got sent back to the kitchen'), 'skins add lines of their own');
  // Attacker and victim the same player: never "Moxie yeeted Moxie".
  const own = all(out({ by: 1, how: 'throw' }));
  assert.ok(own.every((l) => l.split('Moxie').length === 2), own.join('\n'));
  assert.ok(own.includes('Moxie walked off. No thoughts.'));
  assert.ok(all(out({ id: 0 })).includes('Zed let that one in'));
});

test('a bot stepping in is announced by name', () => {
  assert.equal(read({ type: 'takeover', id: 2 }), 'Bot took over for Pip');
  assert.equal(feedLine({ type: 'jump', id: 1 }, { players, map: 'rooftop' }), null);
});

test('every kind has an icon and lines that read right for "You"', () => {
  for (const kind of KINDS) {
    assert.ok(FEED_ICONS[kind], `no icon for ${kind}`);
    for (const attacker of [false, true]) {
      if ((kind === 'fall' || kind === 'takeover') && attacker) continue;
      if (kind === 'teamkill' && !attacker) continue;
      if (attacker === false && ['punch', 'bonk', 'throw'].includes(kind)) continue;
      for (const map of ['rooftop', 'train', 'pirate']) {
        for (const skin of SKINS.map((s) => s.id)) {
          for (const line of linesFor(kind, { attacker, map, skin })) {
            assert.ok(line.length <= 52, `too long: ${line}`);
            // The solo player is called "You": no possessives, no "is"/"their".
            assert.doesNotMatch(line, /\}'s|\b(is|has|their|them|themself)\b/, line);
            if (attacker) assert.match(line, /\{attacker\}/, line);
            else assert.doesNotMatch(line, /\{attacker\}/, line);
          }
        }
      }
    }
  }
});

test('four lines at most, and each fades after four seconds', () => {
  assert.deepEqual([FEED.max, FEED.life], [4, 4]);
  const feed = new Feed();
  for (let i = 0; i < 6; i++) feed.add({ i }, i * 0.1);
  assert.deepEqual(feed.lines.map((l) => l.i), [2, 3, 4, 5]);
  assert.ok(feed.update(4.1).every((l) => !l.going), 'all still solid before four seconds');
  assert.deepEqual(feed.update(4.35).map((l) => [l.i, l.going]), [[2, true], [3, true], [4, false], [5, false]]);
  assert.deepEqual(feed.update(4.65).map((l) => l.i), [3, 4, 5]);
  assert.deepEqual(feed.update(10), []);
});

// ------------------------------------------------------------- from the game

test('the sim records how each elimination happened', () => {
  const sim = new Sim({ seed: 3, count: 2 });
  const [a, b] = sim.fighters;
  const eliminate = (setup) => {
    const s = new Sim({ seed: 3, count: 2 });
    for (let i = 0; i < 10; i++) s.step([emptyInput(), emptyInput()]);
    setup(s.fighters[1], s);
    s.eliminate(s.fighters[1], 'fall');
    const event = s.events.find((e) => e.type === 'out');
    s.free();
    return event;
  };
  assert.ok(a && b);
  sim.free();
  const hit = eliminate((f, s) => Object.assign(f, { lastHitBy: 0, lastHow: 'bonk', lastHitTick: s.tick }));
  assert.equal(feedKind(hit), 'bonk');
  assert.equal(feedKind(eliminate((f, s) => Object.assign(f, { hazard: 'tunnel', hazardTick: s.tick }))), 'tunnel');
  // Punched after the cannonball: the punch gets the line.
  const later = eliminate((f, s) => Object.assign(f, { hazard: 'cannon', hazardTick: s.tick - 60, lastHitBy: 0, lastHow: 'punch', lastHitTick: s.tick }));
  assert.equal(feedKind(later), 'punch');
  assert.equal(feedKind(eliminate(() => {})), 'fall');
});

test('bot matches on every map give a readable line for every elimination', () => {
  const kinds = new Set();
  for (const map of ['rooftop', 'train', 'pirate']) {
    for (let seed = 1; seed <= 4; seed++) {
      const roster = Array.from({ length: 8 }, (_, i) => ({ name: `Fighter${i}`, skin: SKINS[i].id, bot: true, difficulty: 'hard' }));
      const match = new Match({ players: roster, seed, map });
      for (let i = 0; i < 60 * 200 && match.phase !== 'matchEnd'; i++) {
        for (const e of match.step()) {
          if (e.type !== 'out') continue;
          const line = feedLine(e, { players: roster, map });
          const text = feedText(line, roster);
          assert.ok(text.includes(roster[e.id].name), text);
          assert.doesNotMatch(text, /undefined|\{|\}/);
          kinds.add(line.kind);
        }
      }
      match.sim.free();
    }
  }
  for (const kind of ['cement', 'gap', 'shark']) assert.ok(kinds.has(kind), `${kind} never came up: ${[...kinds]}`);
  assert.ok(['punch', 'throw', 'bonk'].some((k) => kinds.has(k)), [...kinds].join());
});

// ------------------------------------------------------------------- online

test('a whole room reads the same feed, on every map, and hears of bot takeovers', async () => {
  for (const map of ['rooftop', 'train', 'pirate']) {
    const s = await server({ speed: 30 });
    const [host, guest, quitter] = await party(s, 'Ana', 'Ben', 'Cal');
    await host.ask('options', { map });
    await host.ask('ready', { ready: true });
    await guest.ask('ready', { ready: true });
    await quitter.ask('ready', { ready: true });
    assert.equal((await host.ask('start')).ok, true);
    await until(() => host.starts.length && guest.starts.length);
    quitter.socket.close();
    await until(() => host.over && guest.over, 40_000);
    const feed = (c) => {
      const roster = c.starts[0].players;
      return c.events.map((e) => feedLine(e, { players: roster, map })).filter(Boolean).map((l) => feedText(l, roster));
    };
    assert.deepEqual(feed(host), feed(guest), map);
    assert.ok(feed(host).includes('Bot took over for Cal'), feed(host).join('\n'));
    assert.ok(feed(host).length > 3);
    await s.close();
  }
});
