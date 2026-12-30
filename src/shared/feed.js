// The kill feed: what happened, who did it, and a short funny way to say it.
// No DOM here, so it can be tested.
//
// Writing a line: past tense, and no "their", "is" or "'s" after a name, because
// the solo player's display name is "You".

export const FEED = { max: 4, life: 4, fade: 0.4 };

// Somebody did this. Keyed by how.
const BY = {
  punch: ['{attacker} boxed {victim} out', '{attacker} popped {victim} right off', '{attacker} showed {victim} the exit', '{victim} met the fist of {attacker}'],
  bonk: ['{attacker} bonked {victim} into next week', '{attacker} rang {victim} like a bell', '{victim} lost a noggin duel to {attacker}'],
  throw: ['{attacker} yeeted {victim}', '{attacker} mailed {victim} away', '{victim} flew {attacker} Airlines', '{attacker} returned {victim} to sender'],
  prop: ['{attacker} threw stuff at {victim}', '{attacker} delivered to {victim} by air', '{victim} caught what {attacker} threw'],
  cement: ['{attacker} got {victim} cemented', '{attacker} gave {victim} a cement bath', '{attacker} made a statue of {victim}'],
  shaft: ['{attacker} sent {victim} to the basement', '{attacker} pressed down for {victim}'],
  gap: ['{attacker} fed {victim} to the train gap', '{attacker} made {victim} miss the train'],
  shark: ['{attacker} introduced {victim} to a shark', '{attacker} booked {victim} a shark tour', '{attacker} sent {victim} for a swim'],
  tunnel: ['{attacker} served {victim} to the tunnel', '{attacker} set {victim} up with a tunnel'],
  cannon: ['{attacker} served {victim} to the cannon', '{attacker} volunteered {victim} for cannon duty'],
};

/** Where you get knocked off matters. */
const BY_MAP = {
  rooftop: ['{attacker} yeeted {victim} off the roof'],
  train: ['{attacker} dropped {victim} off the train'],
  pirate: ['{attacker} sent {victim} overboard'],
};

// Nobody to blame: the hazard does the talking.
const ALONE = {
  cement: ['{victim} got cemented', '{victim} tested the wet cement', '{victim} set in cement'],
  shaft: ['{victim} took the express elevator', '{victim} found the basement', '{victim} skipped the stairs'],
  gap: ['Train gap ate {victim}', '{victim} did not mind the gap', '{victim} got off between stops'],
  shark: ['Shark chose {victim}', '{victim} forgot how to swim', '{victim} left the ship'],
  tunnel: ['Tunnel said no to {victim}', '{victim} forgot to duck', 'Tunnel 1, {victim} 0'],
  cannon: ['Cannonball met {victim}', '{victim} stood in the wrong spot', 'Special delivery for {victim}'],
  prop: ['{victim} lost to a loose object', 'Flying junk found {victim}'],
  fall: ['{victim} walked off. No thoughts.', '{victim} could not fly', '{victim} bounced out', '{victim} took the long way down', '{victim} waved goodbye to the floor'],
};

/** Extra lines that suit what the victim is wearing. */
const SKIN = {
  construction: ['{victim} clocked out'],
  hockey: ['{victim} got benched'],
  coach: ['{victim} got benched'],
  chef: ['{victim} got sent back to the kitchen'],
  principal: ['{victim} got sent to the office'],
  lifeguard: ['Nobody lifeguarded {victim}'],
  astronaut: ['{victim} lost contact with base'],
  sumo: ['{victim} left the ring'],
  chicken: ['{victim} flapped, then dropped'],
  goalie: ['{victim} let that one in'],
};

const TEAMKILL = ['{attacker} teamkilled {victim}. Classic.', '{victim} got betrayed by {attacker}', '{attacker} yeeted a teammate: {victim}', '{attacker} mixed up the teams, sorry {victim}'];
const TAKEOVER = ['Bot took over for {player}'];

const CAUSES = { cement: 'cement', shaft: 'shaft', tracks: 'gap', sharks: 'shark' };

/** Which icon and which pile of lines an 'out' event belongs to. */
export function feedKind(e) {
  if (e.type === 'takeover') return 'takeover';
  if (e.teamkill || e.teamThrow) return 'teamkill';
  if (e.hazard === 'tunnel' || e.hazard === 'cannon') return e.hazard;
  if (CAUSES[e.cause]) return CAUSES[e.cause];
  if (e.by !== null && e.by !== undefined) return e.how === 'grab' ? 'throw' : (e.how ?? 'punch');
  return e.hazard === 'prop' ? 'prop' : 'fall';
}

/** Every line that could be said, for tests and for picking from. */
export function linesFor(kind, { attacker = false, map = 'rooftop', skin } = {}) {
  if (kind === 'takeover') return TAKEOVER;
  if (kind === 'teamkill') return TEAMKILL;
  // Punches, bonks and throws can mention the map; hazards already do.
  if (attacker) return ['punch', 'bonk', 'throw', 'prop'].includes(kind) ? [...BY[kind], ...(BY_MAP[map] ?? [])] : BY[kind];
  return [...(ALONE[kind] ?? ALONE.fall), ...(SKIN[skin] ?? [])];
}

/**
 * The line for an event: { kind, parts }, where a part is { text } or { id } (a
 * fighter, to be written with their display name). Returns null for events the
 * feed doesn't mention. The pick comes from the event, so everyone reads the same.
 */
export function feedLine(e, { players, map }) {
  if (e.type !== 'out' && e.type !== 'takeover') return null;
  let kind = feedKind(e);
  const victim = e.id;
  let attacker = e.type === 'out' ? (kind === 'teamkill' ? (e.mate ?? e.by) : e.by) : null;
  attacker ??= null;
  // Doing it to yourself is its own kind of line.
  if (attacker === victim) {
    attacker = null;
    kind = feedKind({ ...e, by: null, teamkill: false, teamThrow: false });
  }
  // Nobody to name for a teamkill without a thrower.
  if (kind === 'teamkill' && attacker === null) kind = 'fall';
  const lines = linesFor(kind, { attacker: attacker !== null, map, skin: players[victim]?.skin });
  const template = lines[(e.n ?? victim) % lines.length];
  const ids = { attacker, victim, player: victim };
  const parts = template
    .split(/(\{\w+\})/)
    .filter(Boolean)
    .map((piece) => (piece.startsWith('{') ? { id: ids[piece.slice(1, -1)] } : { text: piece }));
  return { kind, parts };
}

/** What a line reads as. */
export const feedText = (line, players) => line.parts.map((p) => p.text ?? players[p.id].name).join('');

/** The few lines on screen: the newest four, each gone after four seconds. Times in seconds. */
export class Feed {
  constructor() {
    this.lines = [];
  }

  add(line, now) {
    const entry = { ...line, born: now, going: false };
    this.lines.push(entry);
    while (this.lines.length > FEED.max) this.lines.shift();
    return entry;
  }

  /** Start fading what has had its time, and drop what has faded. */
  update(now) {
    this.lines = this.lines.filter((l) => now - l.born < FEED.life + FEED.fade);
    for (const l of this.lines) l.going = now - l.born >= FEED.life;
    return this.lines;
  }

  clear() {
    this.lines = [];
  }
}
