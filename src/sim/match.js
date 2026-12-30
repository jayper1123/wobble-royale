// Best-of-5 rules. Owns the current round's Sim and the bots. Headless.
import { Sim } from './sim.js';
import { ROUND, DT } from './constants.js';
import { emptyInput } from './input.js';
import { createBot } from '../bots/bot.js';

export class Match {
  /** players: [{ name, skin, color, bot, difficulty, assist }] */
  constructor({ players, seed = 1, map = 'rooftop' }) {
    this.map = map;
    this.players = players;
    this.seed = seed;
    this.wins = players.map(() => 0);
    this.totals = players.map(() => ({ kos: 0, throws: 0, climbs: 0, saves: 0 }));
    this.round = 1;
    this.attempt = 0;
    this.sim = null;
    this.history = [];
    this.startRound();
  }

  startRound() {
    this.sim?.free();
    const seed = this.seed + this.round * 7919 + this.attempt * 131;
    this.sim = new Sim({ seed, map: this.map, count: this.players.length, assist: this.players.map((p) => p.assist ?? true) });
    this.bots = this.players.map((p, i) => (p.bot ? createBot(i, p.difficulty, seed) : null));
    this.phase = 'intro';
    this.phaseTime = 0;
    this.roundTime = 0;
    this.winner = null;
    this.lastCount = null;
  }

  /** Instant restart of the round in progress; nothing from it is scored. */
  restartRound() {
    if (this.phase === 'matchEnd' || this.phase === 'roundEnd') return;
    this.attempt++;
    this.startRound();
  }

  /** Hand a fighter to a bot (its player dropped) or back to a player. Online only. */
  setBot(i, on, difficulty = 'normal') {
    this.players[i].bot = on;
    if (on) this.players[i].difficulty ??= difficulty;
    this.bots[i] = on ? createBot(i, this.players[i].difficulty, this.seed + this.round * 7919 + i) : null;
  }

  get timeLeft() {
    return Math.max(0, ROUND.time - this.roundTime);
  }

  step(humanInputs = []) {
    const sim = this.sim;
    this.phaseTime += DT;
    const inputs = this.players.map((p, i) => {
      if (this.phase === 'intro' || this.phase === 'matchEnd') return emptyInput();
      if (this.phase === 'roundEnd' && i === this.winner) return { ...emptyInput(), emote: this.phaseTime > 0.5 ? 2 : 0 };
      if (this.phase === 'roundEnd' && p.bot) return emptyInput();
      return p.bot ? this.bots[i].update(sim, this.wins) : (humanInputs[i] ?? emptyInput());
    });
    const events = sim.step(inputs);

    if (this.phase === 'intro') {
      const n = Math.ceil((ROUND.intro - this.phaseTime) / (ROUND.intro / 3));
      if (n !== this.lastCount && n > 0) events.push({ type: 'count', n });
      this.lastCount = n;
      if (this.phaseTime >= ROUND.intro) {
        this.phase = 'fight';
        this.phaseTime = 0;
        events.push({ type: 'go' });
      }
    } else if (this.phase === 'fight') {
      this.roundTime += DT;
      const alive = sim.alive();
      if (alive.length <= 1) {
        const last = alive[0] ?? [...sim.fighters].sort((a, b) => b.outTick - a.outTick)[0];
        this.#endRound(last.id, 'standing', events);
      } else if (this.roundTime >= ROUND.time) {
        const center = (f) => Math.hypot(f.body.translation().x, f.body.translation().z);
        this.#endRound([...alive].sort((a, b) => center(a) - center(b))[0].id, 'time', events);
      }
    } else if (this.phase === 'roundEnd' && this.phaseTime >= ROUND.outro) {
      if (this.wins[this.winner] >= ROUND.winsNeeded || this.round >= ROUND.maxRounds) {
        this.phase = 'matchEnd';
        events.push({ type: 'matchEnd', winner: this.champion() });
      } else {
        this.round++;
        this.attempt = 0;
        this.startRound();
        events.push({ type: 'newRound' });
      }
    }
    return events;
  }

  #endRound(winner, reason, events) {
    this.phase = 'roundEnd';
    this.phaseTime = 0;
    this.winner = winner;
    this.wins[winner]++;
    for (const f of this.sim.fighters) {
      const t = this.totals[f.id];
      for (const k of Object.keys(t)) t[k] += f.stats[k];
    }
    this.history.push({
      round: this.round,
      winner,
      reason,
      duration: this.roundTime,
      outs: this.sim.fighters.filter((f) => f.state === 'out').map((f) => ({ id: f.id, cause: f.outCause })),
    });
    events.push({ type: 'roundEnd', winner, reason });
  }

  /** Most round wins; ties go to KOs, then throws landed. */
  champion() {
    return this.players
      .map((_, i) => i)
      .sort((a, b) => this.wins[b] - this.wins[a] || this.totals[b].kos - this.totals[a].kos || this.totals[b].throws - this.totals[a].throws)[0];
  }
}
