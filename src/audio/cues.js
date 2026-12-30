// Which sound each moment of a match makes. No WebAudio here, so it can be tested.

/** Actions a player makes themselves: other people's are played quieter. */
const PERSONAL = new Set(['jump', 'swing', 'land', 'grab', 'ledge', 'climb', 'step', 'rung', 'slip']);

/**
 * The sounds for one sim or server event: [{ name, opts }].
 * `me` is our fighter id.
 */
export function cuesFor(event, { me = 0 } = {}) {
  const names = namesFor(event);
  return names.map((name) => ({
    name,
    opts: { emote: event.emote, charge: event.charge, far: PERSONAL.has(name) && event.id !== undefined && event.id !== me },
  }));
}

function namesFor(e) {
  switch (e.type) {
    case 'swing': case 'punch': case 'headbutt': case 'thunk': case 'tap': case 'grab': case 'throw':
    case 'jump': case 'land': case 'ledge': case 'ko': case 'wake': case 'emote': case 'net': case 'splash':
    case 'count': case 'go':
      return [e.type];
    case 'climbup': case 'ride': return ['climb'];
    case 'escape': return ['wake'];
    case 'duck': return ['ledge'];
    case 'swept': case 'blasted': return ['headbutt'];
    case 'out': return e.cause === 'sharks' ? ['splash', 'out'] : ['out'];
    case 'roundEnd': return ['roundwin'];
    case 'tunnel': return [e.stage === 'warn' ? 'bell' : 'whoosh'];
    case 'turn': return ['rumble'];
    case 'bridge': return e.stage === 'end' ? [] : ['clank'];
    case 'surge': return ['creak'];
    case 'gust': return e.stage === 'warn' ? ['gust'] : [];
    case 'wave': return e.stage === 'warn' ? [] : ['wave'];
    case 'cannon': return [e.stage === 'warn' ? 'fuse' : 'cannon'];
    default: return [];
  }
}

const STRIDE = 1.15; // metres between footsteps
const RUNG = 0.45;

/**
 * Sounds with no event of their own, worked out from how fighters move:
 * footsteps, ladder rungs, slipping and the scream on the way down.
 */
export class MotionCues {
  constructor() {
    this.reset();
  }

  reset() {
    this.seen = [];
  }

  /** fighters: [{ state, x, y, z, grounded, slipping }], `dt` seconds since the last call. */
  update(fighters, dt, me = 0) {
    const out = [];
    fighters.forEach((f, id) => {
      const was = this.seen[id];
      const now = (this.seen[id] = { state: f.state, x: f.x, y: f.y, z: f.z, slipping: !!f.slipping, walked: 0.7, climbed: 0, fell: was?.fell ?? false });
      const cue = (name) => out.push({ name, opts: { far: PERSONAL.has(name) && id !== me } });
      if (f.state === 'out') return;
      if (f.y < -1.4 && !now.fell) {
        now.fell = true;
        cue('scream');
      } else if (f.y > 0) now.fell = false;
      if (!was) return;
      const moved = Math.hypot(f.x - was.x, f.z - was.z);
      // Anything this fast is a respawn or a bounce, not walking.
      if (f.state === 'normal' && f.grounded && moved / dt > 1.5 && moved / dt < 12) {
        now.walked = was.walked + moved;
        if (now.walked >= STRIDE) {
          now.walked -= STRIDE;
          cue('step');
        }
      }
      if (f.state === 'ladder') {
        now.climbed = was.climbed + Math.abs(f.y - was.y);
        if (now.climbed >= RUNG) {
          now.climbed -= RUNG;
          cue('rung');
        }
      }
      // Feet going on a wet deck, or fingers coming off a ledge.
      if ((f.slipping && !was.slipping) || (was.state === 'hang' && f.state === 'normal' && !f.grounded)) cue('slip');
    });
    return out;
  }
}
