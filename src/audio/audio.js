// Every sound is synthesised with WebAudio: no samples, no real voices.
const NOTE = (n) => 440 * 2 ** ((n - 69) / 12);

// Rapid fire of the same thing is thinned out, so eight people punching stays clear.
const GAP = {
  step: 0.09, rung: 0.12, slip: 0.2, climb: 0.15, jump: 0.08, land: 0.1, swing: 0.1, punch: 0.09, thunk: 0.09,
  tap: 0.1, grab: 0.08, ledge: 0.1, throw: 0.1, scream: 0.25, ko: 0.25, out: 0.12, splash: 0.15, emote: 0.15,
  bell: 1, fuse: 0.5, cannon: 0.3, roundwin: 1, fanfare: 1,
};
// When a lot is already sounding, these are the ones to skip.
const CHATTER = new Set(['step', 'rung', 'slip', 'climb', 'jump', 'land', 'swing', 'tap', 'ledge', 'emote']);
const BUSY = 24; // sound sources at once

/** What each map sounds like underneath: looping filtered noise. */
const BEDS = {
  rooftop: [{ type: 'lowpass', freq: 380, gain: 0.34, swell: 0.07, depth: 0.1 }], // city hum
  train: [
    { type: 'bandpass', freq: 750, q: 0.6, gain: 0.22, swell: 0.21, depth: 0.09 }, // wind
    { type: 'lowpass', freq: 130, gain: 0.5 }, // wheels
  ],
  pirate: [
    { type: 'lowpass', freq: 520, gain: 0.4, swell: 0.13, depth: 0.3 }, // waves
    { type: 'highpass', freq: 3800, gain: 0.035, swell: 0.13, depth: 0.03 }, // surf
  ],
};
const between = (a, b) => a + Math.random() * (b - a);

export class AudioEngine {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.last = {};
    this.voices = 0;
    this.wanted = { map: 'rooftop', level: 0.3 };
    this.bed = null;
  }

  /** Browsers only allow audio after a user gesture, so every tap and key calls this. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createDynamicsCompressor();
      this.master.connect(this.ctx.destination);
      this.sfx = this.ctx.createGain();
      this.music = this.ctx.createGain();
      this.sfx.connect(this.master);
      this.music.connect(this.master);
      // Other people's actions, and the background, sit behind your own.
      this.far = this.ctx.createGain();
      this.far.gain.value = 0.45;
      this.far.connect(this.sfx);
      this.amb = this.ctx.createGain();
      this.amb.gain.value = 0;
      this.amb.connect(this.sfx);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 3, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.step = 0;
      this.nextNote = this.ctx.currentTime + 0.1;
      setInterval(() => this.#schedule(), 60);
      this.apply();
      this.#setBed();
    }
    if (this.ctx.state === 'running') return;
    this.#resume();
    // Older iOS only opens the output once something is started inside the tap.
    const blip = this.ctx.createBufferSource();
    blip.buffer = this.noise;
    blip.connect(this.ctx.destination);
    blip.start(0);
    blip.stop(this.ctx.currentTime + 0.001);
  }

  #resume() {
    // 'suspended' before the first tap, 'interrupted' on iOS after a call or app switch.
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume()?.catch?.(() => {});
  }

  /** Silence while the tab or app is in the background. */
  background(hidden) {
    if (!this.ctx) return;
    if (hidden) this.ctx.suspend()?.catch?.(() => {});
    else this.#resume();
  }

  apply() {
    if (!this.ctx) return;
    const s = this.settings;
    const level = (v) => (s.muted ? 0 : Math.max(0, Math.min(100, Number(v) || 0)) / 100);
    this.sfx.gain.value = level(s.sfxVol) * 0.7;
    this.music.gain.value = level(s.musicVol) * 0.3;
  }

  /** The background for a map; `level` is lower in menus than in a match. */
  ambience(map, level = 1) {
    this.wanted = { map, level };
    this.#setBed();
  }

  #setBed() {
    const c = this.ctx;
    if (!c) return;
    const { map, level } = this.wanted;
    this.amb.gain.setTargetAtTime(level, c.currentTime, 0.4);
    if (this.bed?.map === map) return;
    for (const node of this.bed?.nodes ?? []) node.stop();
    const nodes = [];
    for (const layer of BEDS[map] ?? []) {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = layer.type;
      filter.frequency.value = layer.freq;
      filter.Q.value = layer.q ?? 0.7;
      const gain = c.createGain();
      gain.gain.value = layer.gain;
      src.connect(filter).connect(gain).connect(this.amb);
      src.start(0, Math.random());
      nodes.push(src);
      if (layer.swell) {
        const lfo = c.createOscillator();
        const depth = c.createGain();
        lfo.frequency.value = layer.swell;
        depth.gain.value = layer.depth;
        lfo.connect(depth).connect(gain.gain);
        lfo.start();
        nodes.push(lfo);
      }
    }
    this.bed = { map, nodes, next: {} };
  }

  /** The things that happen now and then: crane, track joints, gulls. */
  #scenery() {
    const bed = this.bed;
    if (!bed) return;
    const now = this.ctx.currentTime;
    const out = this.amb;
    const due = (key, gap, first = gap) => {
      bed.next[key] ??= now + first();
      if (bed.next[key] > now + 0.2) return null;
      const at = Math.max(0, bed.next[key] - now);
      bed.next[key] = now + at + gap();
      return at;
    };
    let at;
    if (bed.map === 'rooftop') {
      if ((at = due('crane', () => between(8, 14), () => between(2, 5))) !== null) {
        this.#tone({ from: 68, to: 96, dur: 2.4, type: 'sawtooth', gain: 0.07, vibrato: 5, rate: 17, attack: 0.3, at, out });
        for (let i = 0; i < 3; i++) this.#noise({ dur: 0.06, gain: 0.12, from: 4200, to: 1600, at: at + 2.4 + i * 0.16, out });
      }
      if ((at = due('horn', () => between(9, 19))) !== null) {
        for (const from of [330, 415]) this.#tone({ from, dur: 0.45, type: 'square', gain: 0.018, at, out });
      }
    } else if (bed.map === 'train') {
      // Two wheels over a rail joint: clickety-clack.
      if ((at = due('clack', () => 0.66, () => 0.1)) !== null) {
        for (const beat of [0, 0.13]) {
          this.#tone({ from: 110, to: 48, dur: 0.09, gain: 0.3, at: at + beat, out });
          this.#noise({ dur: 0.035, gain: 0.14, from: 2600, to: 1200, at: at + beat, out });
        }
      }
    } else if (bed.map === 'pirate') {
      if ((at = due('creak', () => between(3.5, 8), () => between(1, 3))) !== null) {
        const from = between(80, 130);
        this.#tone({ from, to: from * 0.7, dur: between(0.7, 1.4), type: 'sawtooth', gain: 0.055, vibrato: 14, rate: 9, attack: 0.2, at, out });
      }
      if ((at = due('gull', () => between(5, 11), () => between(1.5, 4))) !== null) {
        const pitch = between(1300, 1750);
        for (let i = 0; i < 2 + (Math.random() < 0.5); i++) {
          this.#tone({ from: pitch * 1.15, to: pitch * 0.75, dur: 0.24, type: 'triangle', gain: 0.07, vibrato: 60, rate: 28, attack: 0.04, at: at + i * 0.3, out });
        }
      }
    }
  }

  /** Count what is sounding, so a pile-up can be thinned. */
  #track(source, out) {
    if (out !== this.sfx && out !== this.far) return;
    this.voices++;
    source.onended = () => this.voices--;
  }

  #tone({ from, to = from, dur = 0.2, type = 'sine', gain = 0.4, at = 0, out = this.out, vibrato = 0, rate = 12, attack = 0.008 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    if (vibrato) {
      const lfo = c.createOscillator();
      const depth = c.createGain();
      lfo.frequency.value = rate;
      depth.gain.value = vibrato;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur);
    }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    this.#track(o, out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  #noise({ dur = 0.2, gain = 0.3, from = 1000, to = from, q = 1, type = 'bandpass', at = 0, out = this.out }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    this.#track(src, out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur);
  }

  /** A silly formant "voice": buzzy source through a moving vowel filter. */
  #voice({ pitch, to = pitch, vowel = [700, 1100], vowelTo = vowel, dur = 0.18, at = 0, gain = 0.3 }) {
    const c = this.ctx;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(pitch, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    for (let i = 0; i < 2; i++) {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 7;
      f.frequency.setValueAtTime(vowel[i], t);
      f.frequency.exponentialRampToValueAtTime(vowelTo[i], t + dur);
      o.connect(f).connect(g);
    }
    g.connect(this.out);
    this.#track(o, this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  play(name, opts = {}) {
    if (!this.ctx || this.ctx.state !== 'running' || this.settings.muted) return;
    const now = this.ctx.currentTime;
    // Your own action is never swallowed by the same sound from someone else.
    const key = opts.far ? `${name}~` : name;
    if (now - (this.last[key] ?? -9) < (GAP[name] ?? 0.05)) return;
    if (this.voices >= BUSY && CHATTER.has(name)) return;
    this.last[key] = now;
    this.out = opts.far ? this.far : this.sfx;
    const r = 0.9 + Math.random() * 0.2;
    switch (name) {
      case 'step': {
        const wood = opts.map === 'pirate';
        const metal = opts.map === 'train';
        this.#tone({ from: (wood ? 330 : metal ? 520 : 260) * r, to: wood ? 190 : metal ? 380 : 150, dur: 0.07, type: 'triangle', gain: 0.18 });
        this.#noise({ dur: 0.06, gain: 0.18, from: wood ? 900 : metal ? 3200 : 1600, to: 600 });
        break;
      }
      case 'climb': // scrabble, heave
        this.#noise({ dur: 0.12, gain: 0.22, from: 900, to: 1700 });
        this.#noise({ dur: 0.1, gain: 0.18, from: 800, to: 1500, at: 0.14 });
        this.#voice({ pitch: 190 * r, to: 290 * r, vowel: [450, 900], vowelTo: [650, 1100], dur: 0.24, gain: 0.2 });
        break;
      case 'rung':
        this.#tone({ from: 520 * r, to: 470, dur: 0.05, type: 'square', gain: 0.09 });
        break;
      case 'slip': // the banana-skin whistle
        this.#tone({ from: 1300 * r, to: 380, dur: 0.24, type: 'sine', gain: 0.22, vibrato: 50, rate: 22 });
        break;
      case 'out': // eliminated: a pop and a sad trombone slide
        this.#noise({ dur: 0.12, gain: 0.9, from: 2400, to: 700 });
        [[62, 0], [58, 0.13], [53, 0.26]].forEach(([n, at], i) => this.#tone({ from: NOTE(n), to: NOTE(n - (i === 2 ? 3 : 0)), dur: i === 2 ? 0.45 : 0.14, type: 'sawtooth', gain: 0.28, at }));
        break;
      case 'roundwin':
        [72, 76, 79, 84].forEach((n, i) => this.#tone({ from: NOTE(n), dur: i === 3 ? 0.5 : 0.11, type: 'square', gain: 0.16, at: i * 0.09 }));
        this.#tone({ from: NOTE(60), dur: 0.7, type: 'triangle', gain: 0.22 });
        break;
      case 'jump': // boing
        this.#tone({ from: 180 * r, to: 520 * r, dur: 0.22, type: 'triangle', gain: 0.3, vibrato: 30, rate: 24 });
        break;
      case 'land':
        this.#tone({ from: 140, to: 60, dur: 0.12, gain: 0.3 });
        break;
      case 'swing':
        this.#noise({ dur: 0.09, gain: 0.12, from: 600, to: 2400, q: 2 });
        break;
      case 'punch': // thud
        this.#tone({ from: 190 * r, to: 55, dur: 0.16, gain: 0.8 });
        this.#noise({ dur: 0.08, gain: 0.4, from: 900, to: 200, type: 'lowpass' });
        break;
      case 'headbutt':
        this.#tone({ from: 320 * r, to: 40, dur: 0.3, gain: 0.9 });
        this.#tone({ from: 620 * r, to: 210, dur: 0.18, type: 'square', gain: 0.15 });
        this.#noise({ dur: 0.14, gain: 0.5, from: 1500, to: 150, type: 'lowpass' });
        break;
      case 'grab': // squeak
        this.#tone({ from: 700 * r, to: 1500 * r, dur: 0.09, type: 'sine', gain: 0.3 });
        this.#tone({ from: 1400 * r, to: 900, dur: 0.08, gain: 0.2, at: 0.07 });
        break;
      case 'throw': // whoosh
        this.#noise({ dur: 0.38, gain: 0.8, from: 300, to: 3200 - (opts.charge ?? 0) * 800, q: 1.6 });
        this.#voice({ pitch: 300 * r, to: 520 * r, vowel: [500, 900], vowelTo: [800, 1400], dur: 0.25 });
        break;
      case 'ko': // dizzy stars
        for (let i = 0; i < 6; i++) this.#tone({ from: NOTE(84 + [0, 4, 7, 12, 7, 4][i]), dur: 0.16, gain: 0.16, at: i * 0.09 });
        break;
      case 'wake':
        this.#voice({ pitch: 200 * r, to: 330 * r, vowel: [350, 800], vowelTo: [700, 1200], dur: 0.3 });
        break;
      case 'scream': // falling
        this.#voice({ pitch: 640 * r, to: 170, vowel: [850, 1500], vowelTo: [500, 900], dur: 0.9, gain: 0.8 });
        break;
      case 'splash':
        this.#noise({ dur: 0.55, gain: 0.8, from: 1800, to: 120, type: 'lowpass' });
        this.#tone({ from: 260, to: 50, dur: 0.35, gain: 0.5 });
        for (let i = 0; i < 4; i++) this.#tone({ from: 140 + i * 40, to: 420 + i * 60, dur: 0.09, gain: 0.2, at: 0.2 + i * 0.1 });
        break;
      case 'thunk':
        this.#tone({ from: 300 * r, to: 110, dur: 0.16, type: 'square', gain: 0.45 });
        this.#noise({ dur: 0.1, gain: 0.7, from: 2000, to: 500 });
        break;
      case 'tap':
        this.#tone({ from: 420 * r, to: 260, dur: 0.06, type: 'triangle', gain: 0.2 });
        break;
      case 'ledge':
        this.#tone({ from: 260, to: 200, dur: 0.07, type: 'square', gain: 0.15 });
        break;
      case 'net':
        this.#tone({ from: 110, to: 700, dur: 0.45, type: 'triangle', gain: 0.5, vibrato: 60, rate: 18 });
        this.#noise({ dur: 0.2, gain: 0.3, from: 3000, to: 800, at: 0.1 });
        break;
      case 'ui':
        this.#tone({ from: 520, to: 780, dur: 0.07, type: 'triangle', gain: 0.25 });
        break;
      case 'bell': // the level-crossing kind: ding-ding, ding-ding
        for (let i = 0; i < 9; i++) {
          this.#tone({ from: i % 2 ? 880 : 1108, dur: 0.26, type: 'triangle', gain: 0.34, at: i * 0.32 });
          this.#tone({ from: i % 2 ? 2350 : 2960, dur: 0.14, gain: 0.08, at: i * 0.32 });
        }
        break;
      case 'whoosh':
        this.#noise({ dur: 1.7, gain: 0.7, from: 2600, to: 180, q: 0.7 });
        this.#tone({ from: 90, to: 60, dur: 1.5, type: 'sawtooth', gain: 0.16 });
        break;
      case 'rumble':
        this.#noise({ dur: 1.6, gain: 0.55, from: 220, to: 90, type: 'lowpass' });
        this.#tone({ from: 1500, to: 1150, dur: 0.7, type: 'sawtooth', gain: 0.05, vibrato: 90, rate: 31 }); // wheel squeal
        break;
      case 'clank':
        for (let i = 0; i < 3; i++) {
          this.#tone({ from: 700 - i * 110, to: 500 - i * 90, dur: 0.14, type: 'square', gain: 0.16, at: i * 0.13 });
          this.#noise({ dur: 0.08, gain: 0.3, from: 4000, to: 900, at: i * 0.13 });
        }
        break;
      case 'fuse': // the cannon is about to go
        this.#noise({ dur: 1.9, gain: 0.2, from: 3000, to: 6500, q: 3 });
        for (let i = 0; i < 4; i++) this.#tone({ from: 660 + i * 80, dur: 0.09, type: 'square', gain: 0.14, at: i * 0.45 });
        break;
      case 'cannon':
        this.#tone({ from: 150, to: 34, dur: 0.6, gain: 1 });
        this.#noise({ dur: 0.7, gain: 0.9, from: 1600, to: 80, type: 'lowpass' });
        break;
      case 'wave':
        this.#noise({ dur: 1.5, gain: 0.75, from: 300, to: 2400, q: 0.6 });
        this.#noise({ dur: 1.1, gain: 0.5, from: 2600, to: 200, type: 'lowpass', at: 0.5 });
        break;
      case 'gust':
        this.#noise({ dur: 2.2, gain: 0.45, from: 250, to: 900, q: 2.5 });
        for (let i = 0; i < 5; i++) this.#noise({ dur: 0.1, gain: 0.3, from: 500, to: 180, type: 'lowpass', at: i * 0.17 }); // flap flap
        break;
      case 'creak':
        this.#tone({ from: 110, to: 78, dur: 1.1, type: 'sawtooth', gain: 0.12, vibrato: 14, rate: 9 });
        this.#tone({ from: 230, to: 300, dur: 0.6, type: 'triangle', gain: 0.1, at: 0.35, vibrato: 30, rate: 13 });
        break;
      case 'count':
        this.#tone({ from: 520, dur: 0.18, type: 'square', gain: 0.18 });
        break;
      case 'go':
        this.#tone({ from: 1040, dur: 0.4, type: 'square', gain: 0.2 });
        break;
      case 'fanfare':
        [[67, 0], [72, 0.14], [76, 0.28], [79, 0.42], [76, 0.62], [79, 0.74]].forEach(([n, at], i) => {
          const dur = i === 5 ? 0.9 : 0.18;
          this.#tone({ from: NOTE(n), dur, type: 'square', gain: 0.18, at });
          this.#tone({ from: NOTE(n - 12), dur, type: 'triangle', gain: 0.25, at });
        });
        break;
      case 'emote': {
        const base = 240 * r;
        if (opts.emote === 1) [0, 0.16].forEach((at, i) => this.#voice({ pitch: base * (i ? 1.3 : 1), vowel: [350, 2000], vowelTo: [500, 1800], at }));
        if (opts.emote === 2) [0, 0.15, 0.3, 0.45].forEach((at, i) => this.#voice({ pitch: base * [1, 1.25, 1.1, 1.5][i], vowel: [400, 900], vowelTo: [700, 1200], dur: 0.13, at }));
        if (opts.emote === 3) this.#voice({ pitch: base * 0.6, to: base * 0.45, vowel: [650, 1000], dur: 0.6, gain: 0.45 });
        if (opts.emote === 4) for (let i = 0; i < 5; i++) this.#voice({ pitch: base * (1.6 - i * 0.12), vowel: [800, 1300], dur: 0.09, at: i * 0.13 });
        break;
      }
    }
  }

  // Upbeat 2-bar construction groove, scheduled slightly ahead of time.
  #schedule() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.settings.muted && this.settings.sfxVol > 0) this.#scenery();
    if (this.nextNote < this.ctx.currentTime) this.nextNote = this.ctx.currentTime + 0.05;
    const eighth = 60 / 118 / 2;
    const roots = [48, 48, 53, 55, 48, 45, 53, 55];
    const tune = [72, 0, 76, 79, 0, 76, 74, 0, 72, 74, 0, 76, 79, 0, 81, 79];
    while (this.nextNote < this.ctx.currentTime + 0.2) {
      const s = this.step % 64;
      const at = this.nextNote - this.ctx.currentTime;
      const out = this.music;
      const root = roots[(s >> 3) % 8];
      if (s % 4 === 0) this.#tone({ from: 120, to: 45, dur: 0.16, gain: 0.9, at, out });
      if (s % 4 === 2) this.#noise({ dur: 0.1, gain: 0.45, from: 1800, q: 0.8, at, out });
      this.#noise({ dur: 0.03, gain: s % 2 ? 0.18 : 0.1, from: 8000, type: 'highpass', at, out });
      this.#tone({ from: NOTE(root + [0, 0, 12, 0, 7, 0, 12, 7][s % 8] - 12), dur: eighth * 0.9, type: 'triangle', gain: 0.55, at, out });
      const n = tune[s % 16];
      if (n && s >= 16) this.#tone({ from: NOTE(n + (root - 48)), dur: eighth * 1.2, type: 'square', gain: 0.1, at, out });
      if (s % 16 === 14) this.#tone({ from: 2100, to: 1900, dur: 0.12, type: 'square', gain: 0.12, at, out }); // hammer clink
      this.step++;
      this.nextNote += eighth;
    }
  }
}
