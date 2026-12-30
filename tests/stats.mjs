// Headless bot-only matches: how rounds end, how long they take, whether bots climb back.
import { initPhysics } from '../src/sim/sim.js';
import { Match } from '../src/sim/match.js';

await initPhysics();
const difficulty = process.argv[2] ?? 'normal';
const matches = Number(process.argv[3] ?? 10);
const causes = {};
const reasons = {};
const durations = [];
const sum = { kos: 0, throws: 0, climbs: 0, saves: 0, grabs: 0, ledges: 0 };
let ticks = 0;
let cpu = 0;
for (let m = 0; m < matches; m++) {
  const match = new Match({ seed: 100 + m, players: [0, 1, 2, 3].map((i) => ({ name: 'b' + i, bot: true, difficulty })) });
  while (match.phase !== 'matchEnd') {
    const t0 = performance.now();
    const events = match.step();
    cpu += performance.now() - t0;
    ticks++;
    for (const e of events) {
      if (e.type === 'out') causes[e.cause] = (causes[e.cause] ?? 0) + 1;
      if (e.type === 'grab') sum.grabs++;
      if (e.type === 'ledge') sum.ledges++;
      if (e.type === 'roundEnd') reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
    }
    if (ticks > 3e6) throw new Error('match never ended');
  }
  durations.push(...match.history.map((h) => h.duration));
  for (const t of match.totals) for (const k of Object.keys(t)) sum[k] += t[k];
}
durations.sort((a, b) => a - b);
console.log({
  difficulty,
  matches,
  rounds: durations.length,
  roundSeconds: { min: durations[0].toFixed(1), median: durations[durations.length >> 1].toFixed(1), max: durations.at(-1).toFixed(1) },
  endedBy: reasons,
  eliminations: causes,
  totals: sum,
  msPerTick: (cpu / ticks).toFixed(3),
});
