// Turns keyboard, mouse and touch into one input frame per sim tick.
// Presses are latched until a tick has seen them, so quick taps never get lost.
import { emptyInput } from '../sim/input.js';
import { applyTouchLayout } from './touchLayout.js';

const KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  punchL: ['KeyJ'],
  punchR: ['KeyK'],
  grab: ['KeyL', 'ShiftLeft', 'ShiftRight'],
  headbutt: ['KeyH'],
  climb: ['KeyE'],
};
const ALL_CODES = new Set(Object.values(KEYS).flat());
const CHORD_MS = 90;

export class Input {
  constructor(canvas, touchRoot, { onPause, onGesture }) {
    this.held = new Set();
    this.latched = new Set();
    this.enabled = false;
    this.mouse = { down: [false, false], pending: [null, null], chord: false, spent: false };
    this.stick = { x: 0, y: 0, id: null, origin: null };
    this.flick = { x: 0, y: 0, at: -1 };
    this.touch = new Set();
    this.hand = 0;
    this.emote = 0;
    this.wasGrab = false;

    window.addEventListener('keydown', (e) => {
      onGesture();
      // Typing a name or room code is not steering (and "P" must not pause).
      if (e.target instanceof HTMLInputElement) return;
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!e.repeat) onPause();
        return;
      }
      if (!this.enabled) return;
      if (ALL_CODES.has(e.code)) {
        e.preventDefault();
        this.held.add(e.code);
        if (!e.repeat) this.latched.add(e.code);
      }
      const digit = /^Digit([1-4])$/.exec(e.code);
      if (digit && !e.repeat) this.emote = Number(digit[1]);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    // A finger only counts as the gesture that unlocks audio once it lifts (iOS),
    // so listen for every end of a tap, not just the start of one.
    for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) window.addEventListener(type, onGesture, { capture: true, passive: true });
    this.#bindMouse(canvas);
    this.#bindTouch(touchRoot);
    const layout = () => applyTouchLayout(touchRoot);
    layout();
    window.addEventListener('resize', layout);
  }

  reset() {
    this.held.clear();
    this.latched.clear();
    this.touch.clear();
    for (const t of this.mouse.pending) clearTimeout(t);
    this.mouse = { down: [false, false], pending: [null, null], chord: false, spent: false };
    Object.assign(this.stick, { x: 0, y: 0, id: null });
    this.emote = 0;
    this.wasGrab = false;
    for (const el of document.querySelectorAll('.touch-btn.on')) el.classList.remove('on');
    document.querySelector('.stick')?.classList.remove('on');
  }

  #bindMouse(canvas) {
    const m = () => this.mouse;
    const fire = (b) => {
      clearTimeout(m().pending[b]);
      m().pending[b] = null;
      this.latched.add(b ? 'mouseR' : 'mouseL');
    };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.enabled || (e.button !== 0 && e.button !== 2)) return;
      e.preventDefault();
      const b = e.button === 0 ? 0 : 1;
      m().down[b] = true;
      if (m().down[1 - b]) {
        clearTimeout(m().pending[1 - b]);
        m().pending[1 - b] = null;
        m().chord = m().spent = true;
      } else m().pending[b] = setTimeout(() => fire(b), CHORD_MS);
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button !== 0 && e.button !== 2) return;
      const b = e.button === 0 ? 0 : 1;
      if (m().pending[b] !== null) fire(b);
      m().down[b] = false;
      m().chord = false;
      if (!m().down[0] && !m().down[1]) m().spent = false;
    });
  }

  #bindTouch(root) {
    const zone = root.querySelector('.stick-zone');
    const stick = root.querySelector('.stick');
    const knob = stick.querySelector('i');
    const RADIUS = 52;
    const move = (e) => {
      let x = (e.clientX - this.stick.origin[0]) / RADIUS;
      let y = (e.clientY - this.stick.origin[1]) / RADIUS;
      const len = Math.hypot(x, y);
      if (len > 1) {
        x /= len;
        y /= len;
      }
      this.stick.x = x;
      this.stick.y = y;
      if (len > 0.55) this.flick = { x, y, at: performance.now() };
      knob.style.transform = `translate(${x * RADIUS * 0.75}px, ${y * RADIUS * 0.75}px)`;
    };
    zone.addEventListener('pointerdown', (e) => {
      if (!this.enabled || this.stick.id !== null) return;
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      this.stick.id = e.pointerId;
      this.stick.origin = [e.clientX, e.clientY];
      stick.style.left = `${e.clientX}px`;
      stick.style.top = `${e.clientY}px`;
      stick.classList.add('on');
      move(e);
    });
    zone.addEventListener('pointermove', (e) => e.pointerId === this.stick.id && move(e));
    const end = (e) => {
      if (e.pointerId !== this.stick.id) return;
      Object.assign(this.stick, { x: 0, y: 0, id: null });
      knob.style.transform = '';
      stick.classList.remove('on');
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);

    for (const btn of root.querySelectorAll('.touch-btn')) {
      const action = btn.dataset.action;
      btn.addEventListener('pointerdown', (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        btn.classList.add('on');
        if (action === 'punch') {
          this.hand ^= 1;
          this.latched.add(this.hand ? 'mouseR' : 'mouseL');
        } else {
          this.touch.add(action);
          this.latched.add(`touch-${action}`);
        }
      });
      const up = () => {
        btn.classList.remove('on');
        this.touch.delete(action);
      };
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  #is(action) {
    return KEYS[action].some((c) => this.held.has(c) || this.latched.has(c)) || this.touch.has(action) || this.latched.has(`touch-${action}`);
  }

  /** Read the frame for the next sim tick. */
  sample() {
    const f = emptyInput();
    if (!this.enabled) return f;
    f.mx = (this.#is('right') ? 1 : 0) - (this.#is('left') ? 1 : 0) + this.stick.x;
    f.mz = (this.#is('down') ? 1 : 0) - (this.#is('up') ? 1 : 0) + this.stick.y;
    const len = Math.hypot(f.mx, f.mz);
    if (len > 1) {
      f.mx /= len;
      f.mz /= len;
    }
    for (const a of ['jump', 'grab', 'headbutt', 'climb', 'punchL', 'punchR']) f[a] = this.#is(a);
    f.punchL ||= this.latched.has('mouseL');
    f.punchR ||= this.latched.has('mouseR');
    f.grab ||= this.mouse.chord;
    // Flick and let go: remember where the stick was pointing a moment ago.
    if (this.wasGrab && !f.grab && Math.hypot(f.mx, f.mz) < 0.3 && performance.now() - this.flick.at < 260) {
      f.mx = this.flick.x;
      f.mz = this.flick.y;
    }
    this.wasGrab = f.grab;
    f.emote = this.emote;
    return f;
  }

  /** Call after the sim has consumed a sampled frame. */
  consume() {
    this.latched.clear();
    this.emote = 0;
  }
}
