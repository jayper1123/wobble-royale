// Game modes and team arithmetic, shared by the lobby (browser) and the server.
export const MAX_PLAYERS = 8;

export const TEAMS = [
  { name: 'Red', hex: '#ff4d5a' },
  { name: 'Blue', hex: '#3b8cff' },
];

/** `size` is the fixed team size of a preset mode; `total` the fighters it holds. */
export const MODES = [
  { id: 'ffa', name: 'Free-for-all', teams: false, total: MAX_PLAYERS },
  { id: '2v2', name: '2v2', teams: true, size: 2, total: 4 },
  { id: '3v3', name: '3v3', teams: true, size: 3, total: 6 },
  { id: '4v4', name: '4v4', teams: true, size: 4, total: 8 },
  { id: 'custom', name: 'Custom Teams', teams: true, total: MAX_PLAYERS },
];
export const isMode = (id) => MODES.some((m) => m.id === id);
export const modeById = (id) => MODES.find((m) => m.id === id) ?? MODES[0];

export const teamCounts = (humans) => [0, 1].map((t) => humans.filter((h) => h.team === t).length);

/**
 * What a match started now would look like.
 * humans: [{ team }]. Returns { humans: [a, b] | [n], bots: same shape, total }.
 */
export function lineup(modeId, botFill, humans) {
  const mode = modeById(modeId);
  if (!mode.teams) {
    const bots = botFill ? Math.max(0, mode.total - humans.length) : 0;
    return { humans: [humans.length], bots: [bots], total: humans.length + bots };
  }
  const counts = teamCounts(humans);
  const bots = counts.map((n, t) => {
    if (!botFill) return 0;
    if (mode.size) return Math.max(0, mode.size - n);
    // Custom: bots only even things up, never past eight fighters.
    const other = counts[1 - t];
    const want = Math.max(n, other, 1);
    return Math.max(0, Math.min(want, mode.total - other) - n);
  });
  return { humans: counts, bots, total: counts[0] + counts[1] + bots[0] + bots[1] };
}

/** Why the host can't start yet, or null. */
export function startProblem(modeId, botFill, humans) {
  const mode = modeById(modeId);
  if (humans.length > mode.total) return `${mode.name} holds ${mode.total} players. Pick a bigger mode.`;
  const plan = lineup(modeId, botFill, humans);
  if (!mode.teams) return plan.total < 2 ? 'At least 2 players are needed. Invite a friend or turn bot fill on.' : null;
  if (mode.size && plan.humans.some((n) => n > mode.size)) return `A team has more than ${mode.size} players. Move someone across.`;
  if (plan.humans.some((n, t) => n + plan.bots[t] === 0)) return 'Each team needs at least 1 player. Move someone across or turn bot fill on.';
  return null;
}

/** The team a newcomer should go to: the emptier one. */
export function emptierTeam(humans) {
  const [a, b] = teamCounts(humans);
  return b < a ? 1 : 0;
}

/**
 * Even out the teams by moving the newest arrivals across. Changes `humans` in
 * place (they need `team` and `order`) and returns who moved.
 */
export function balanceTeams(humans) {
  const moved = [];
  for (;;) {
    const [a, b] = teamCounts(humans);
    if (Math.abs(a - b) <= 1) return moved;
    const from = a > b ? 0 : 1;
    const last = humans.filter((h) => h.team === from).sort((x, y) => y.order - x.order)[0];
    last.team = 1 - from;
    moved.push(last);
  }
}
