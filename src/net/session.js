// The browser's connection to the room server: same origin, retries for as long as
// the player waits, and re-takes its seat after a dropped connection.
import { io } from 'socket.io-client';
import { PROTOCOL } from './protocol.js';

const store = {
  get(area, key) {
    try {
      return area.getItem(key);
    } catch {
      return null;
    }
  },
  set(area, key, value) {
    try {
      if (value === null) area.removeItem(key);
      else area.setItem(key, value);
    } catch {
      /* private browsing */
    }
  },
};

/** A stable id per browser, only so a kicked player can't walk straight back in. */
function clientId() {
  let id = store.get(localStorage, 'wobble-client');
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    store.set(localStorage, 'wobble-client', id);
  }
  return id;
}

/** Our seat survives a reload of this tab. */
export const savedSeat = () => {
  try {
    return JSON.parse(store.get(sessionStorage, 'wobble-seat'));
  } catch {
    return null;
  }
};
const saveSeat = (seat) => store.set(sessionStorage, 'wobble-seat', seat && JSON.stringify(seat));

export class Session {
  /** handlers: status(online), room(state), start(msg), snap(data, events), over(results), ended(reason) */
  constructor(handlers) {
    this.on = handlers;
    this.seat = null;
    this.room = null;
    this.pid = null;
    this.ping = null;
    this.clientId = clientId();
    this.socket = io({ reconnectionDelay: 700, reconnectionDelayMax: 6000, timeout: 20_000 });
    const s = this.socket;

    s.on('connect', async () => {
      if (this.seat) {
        const r = await this.request('resume', this.seat);
        if (this.socket !== s) return;
        // No answer on a fresh connection: drop it and try again.
        if (r.offline) return void s.disconnect().connect();
        if (!r.ok) return this.#end('gone');
        this.#entered(r);
      }
      this.on.status(true);
    });
    s.on('disconnect', (reason) => {
      this.on.status(false);
      // The server hung up on purpose (restart): socket.io won't retry by itself.
      if (reason === 'io server disconnect') setTimeout(() => this.socket === s && s.connect(), 1000);
    });
    s.on('connect_error', () => this.on.status(false));
    s.on('room', (room) => this.#update(room));
    s.on('pings', (map) => this.on.pings?.(map));
    s.on('start', (msg) => this.on.start(msg));
    s.on('snap', (data, events) => this.on.snap(data, events));
    s.on('over', (results) => this.on.over(results));
    s.on('kicked', () => this.#end('kicked'));
    s.on('replaced', () => this.#end('replaced'));
    s.on('closed', (reason) => this.#end(reason));

    this.timer = setInterval(() => this.#measure(), 2000);
  }

  get connected() {
    return !!this.socket?.connected;
  }

  get isHost() {
    return this.room?.host === this.pid;
  }

  get mySeat() {
    return this.room?.seats.find((s) => s?.pid === this.pid) ?? null;
  }

  #measure() {
    if (!this.connected || !this.seat) return;
    const sent = performance.now();
    this.socket.emit('echo', this.ping, () => (this.ping = Math.round(performance.now() - sent)));
  }

  /** Ask the server something. Resolves to its answer, or {ok:false, offline:true}. */
  request(event, data = {}) {
    return new Promise((resolve) => {
      const offline = { ok: false, offline: true, error: 'No answer from the server. Try again.' };
      if (!this.connected) return resolve(offline);
      this.socket.timeout(8000).emit(event, { v: PROTOCOL, ...data }, (err, reply) => resolve(err ? offline : reply));
    });
  }

  send(message) {
    if (this.connected) this.socket.volatile.emit('in', message);
  }

  #entered(r) {
    this.pid = r.pid;
    this.seat = { code: r.code, token: r.token };
    saveSeat(this.seat);
    this.#update(r.room);
  }

  #update(room) {
    this.room = room;
    this.on.room(room);
  }

  async create(data) {
    const r = await this.request('create', { ...data, clientId: this.clientId });
    if (r.ok) this.#entered(r);
    return r;
  }

  async join(data) {
    const r = await this.request('join', { ...data, clientId: this.clientId });
    if (r.ok) this.#entered(r);
    return r;
  }

  /** Re-take a seat saved before a page reload. */
  async resume(seat) {
    const r = await this.request('resume', seat);
    if (r.ok) this.#entered(r);
    else if (!r.offline) saveSeat(null);
    return r;
  }

  #end(reason) {
    this.on.ended(reason);
  }

  /** Leave the room (if any) and drop the connection, so an idle tab keeps nothing awake. */
  close({ forget = true } = {}) {
    const s = this.socket;
    if (!s) return;
    this.socket = null;
    clearInterval(this.timer);
    s.removeAllListeners();
    if (forget) {
      saveSeat(null);
      if (s.connected) s.emit('leave', {});
    }
    setTimeout(() => s.close(), 50);
  }
}
