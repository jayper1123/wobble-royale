import { rooftop } from './rooftop.js';
import { train } from './train.js';
import { pirate } from './pirate.js';

const MAPS = { rooftop, train, pirate };

/** Unknown names fall back to the rooftop, never to nothing. */
export const mapById = (id) => (Object.hasOwn(MAPS, id) ? MAPS[id] : rooftop);
