// A real server and real Socket.IO clients, shared by the online tests.
import { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';
import { createApp } from '../server/app.js';
import { PROTOCOL, decodeSnapshot } from '../src/net/protocol.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (check, ms = 8000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${check}`);
    await sleep(10);
  }
};

const running = [];
// Close servers even when an assertion fails, or the test process would never exit.
afterEach(async () => {
  for (const close of running.splice(0)) await close();
});

export async function server(options = {}) {
  const app = await createApp({ speed: 1, sweepMs: 40, ...options });
  const port = await app.listen(0, '127.0.0.1');
  const clients = [];
  const url = `http://127.0.0.1:${port}`;
  const client = async () => {
    const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    const c = { socket, room: null, starts: [], snaps: [], events: [], over: null, kicked: false, closed: null };
    socket.on('room', (r) => (c.room = r));
    socket.on('start', (m) => c.starts.push(m));
    socket.on('snap', (data, events) => {
      c.snaps.push(data);
      c.events.push(...events.map((e) => e[1]));
      if (c.snaps.length > 50) c.snaps.shift();
    });
    socket.on('over', (r) => (c.over = r));
    socket.on('kicked', () => (c.kicked = true));
    socket.on('closed', (reason) => (c.closed = reason));
    c.ask = (event, data = {}) => socket.timeout(3000).emitWithAck(event, { v: PROTOCOL, ...data });
    c.latest = () => decodeSnapshot(c.snaps.at(-1));
    await new Promise((resolve, reject) => socket.once('connect', resolve).once('connect_error', reject));
    clients.push(c);
    return c;
  };
  const enter = async (c, event, data) => {
    const r = await c.ask(event, { skin: 'construction', color: 'red', assist: true, ...data });
    if (r.ok) Object.assign(c, { pid: r.pid, token: r.token, code: r.code, room: r.room });
    return r;
  };
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    for (const c of clients) c.socket.close();
    await app.close();
  };
  running.push(close);
  return { app, url, client, enter, close };
}

/** Host plus guests in one room. */
export async function party(s, ...names) {
  const host = await s.client();
  await s.enter(host, 'create', { name: names[0] });
  const all = [host];
  for (const name of names.slice(1)) {
    const c = await s.client();
    const r = await s.enter(c, 'join', { name, code: host.code });
    assert.ok(r.ok, r.error);
    all.push(c);
  }
  return all;
}
