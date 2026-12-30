/**
 * The only thing that may steer a fighter. Keyboard, mouse, touch, bots and
 * (in stage 2) the network all produce this same shape, once per tick.
 */
export function emptyInput() {
  return { mx: 0, mz: 0, jump: false, punchL: false, punchR: false, grab: false, headbutt: false, climb: false, emote: 0 };
}
