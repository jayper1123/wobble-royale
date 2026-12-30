// HTTP + Socket.IO on one origin: serves the built game and runs the rooms.
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { Server } from 'socket.io';
import { initPhysics } from '../src/sim/sim.js';
import { normalizeCode, PROTOCOL, TICK_RATE } from '../src/net/protocol.js';
import { Room } from './room.js';
import { isPlayableMap } from '../src/shared/roster.js';
import { isMode } from '../src/shared/teams.js';
import { staticFiles } from './static.js';
import { createGuard, clientAddress } from './guard.js';

export const DEFAULTS = {
  seatGraceMs: 60_000, // a dropped player can come back within this
  hostGraceMs: 30_000, // then the crown moves on (long enough to go and paste the link)
  emptyRoomMs: 60_000,
  idleRoomMs: 10 * 60_000,
  maxRooms: 40,
  // One 8-player match measured about 8% of a 2.1 GHz core, two about 10%, three about 12%,
  // and the free tier has a tenth of a core. So: at most two full matches, or three small ones.
  maxMatches: 3,
  maxFighters: 16, // bots included, across all matches
  speed: 1, // tests run matches faster than real time
  // Guessing room codes: see guard.js.
  joinMisses: 5, // wrong codes from one address before it has to wait
  joinWindowMs: 10 * 60_000,
  joinBlockMs: 60_000, // first wait; doubles each time
  joinMaxBlockMs: 15 * 60_000,
  serverMisses: 30, // wrong codes from everyone together
  serverWindowMs: 60_000,
  closedCodeMs: 30 * 60_000, // how long a closed room's code is remembered and not reused
  trustProxy: !!process.env.RENDER, // Render sets RENDER=true; its proxy tells us the client address
};

const CLOSED_KEPT = 500;

/** "45 seconds" or "4 minutes". */
const span = (seconds) => (seconds < 90 ? `${seconds} seconds` : `${Math.ceil(seconds / 60)} minutes`);
const tooMany = ({ seconds, everyone }) => ({
  ok: false,
  error: everyone
    ? `Too many wrong codes are being tried on this server. Try again in ${span(seconds)}.`
    : `Too many wrong codes. Try again in ${span(seconds)}.`,
});

/** Allows `max` calls per `ms` for one socket. */
function limiter(max, ms) {
  let count = 0;
  let from = Date.now();
  return () => {
    const now = Date.now();
    if (now - from > ms) {
      from = now;
      count = 0;
    }
    return ++count <= max;
  };
}

export async function createApp(options = {}) {
  const config = { ...DEFAULTS, ...options };
  await initPhysics();
  const rooms = new Map();
  const closed = new Map(); // code -> when its room closed
  const guard = createGuard(config);
  let addressLogged = false;

  const serve = staticFiles(options.dist);
  const http = createServer((req, res) => {
    if (req.url === '/healthz') {
      const matches = [...rooms.values()].filter((r) => r.game).length;
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ ok: true, rooms: rooms.size, matches, uptime: Math.round(process.uptime()) }));
    }
    serve(req, res);
  });

  const io = new Server(http, { maxHttpBufferSize: 4096, pingInterval: 10_000, pingTimeout: 12_000, serveClient: false });

  const release = (socket, code) => {
    socket.leave(code);
    if (socket.data.code === code) socket.data.code = socket.data.pid = null;
  };

  const close = (room, reason) => {
    for (const seat of room.connected) {
      seat.socket.emit('closed', reason);
      release(seat.socket, room.code);
    }
    room.dispose();
    rooms.delete(room.code);
    closed.delete(room.code);
    closed.set(room.code, Date.now());
    if (closed.size > CLOSED_KEPT) closed.delete(closed.keys().next().value);
  };

  // Four digits, never one in use, and not one an old invite link still points at.
  const newCode = () => {
    for (;;) {
      const code = String(randomInt(10_000)).padStart(4, '0');
      if (!rooms.has(code) && !closed.has(code)) return code;
    }
  };

  // ---------------------------------------------------------------- match clock

  let clock = null;
  let last = 0;
  let owed = 0;
  const step = 1000 / TICK_RATE;
  const runClock = () => {
    if (clock) return;
    last = performance.now();
    owed = 0;
    clock = setInterval(() => {
      const now = performance.now();
      owed += (now - last) * config.speed;
      last = now;
      // After a CPU stall, drop time instead of spiralling.
      owed = Math.min(owed, step * 5 * config.speed);
      let busy = false;
      for (; owed >= step; owed -= step) {
        busy = false;
        for (const room of rooms.values()) {
          if (!room.game) continue;
          busy = true;
          try {
            room.tick();
          } catch (err) {
            console.error(`room ${room.code} failed`, err);
            close(room, 'error');
          }
        }
        if (!busy) break;
      }
      if (![...rooms.values()].some((r) => r.game)) {
        clearInterval(clock);
        clock = null;
      }
    }, step);
  };

  // ---------------------------------------------------------------- sockets

  io.on('connection', (socket) => {
    const allow = { input: limiter(150, 1000), action: limiter(30, 2000), room: limiter(8, 10_000) };
    const current = () => rooms.get(socket.data.code);
    const address = clientAddress(socket.handshake, config.trustProxy);
    if (config.trustProxy && !addressLogged) {
      addressLogged = true;
      // Header names only, so a deploy can be checked without logging anyone's address.
      const used = ['cf-connecting-ip', 'true-client-ip', 'x-forwarded-for'].find((h) => socket.handshake.headers[h]);
      console.log(`join limit: client address taken from ${used ?? 'the socket'}`);
    }

    const leave = () => {
      const room = current();
      if (!room) return;
      room.remove(socket.data.pid);
      release(socket, room.code);
      if (!room.humans.length) close(room, 'empty');
    };

    const enter = (room, result) => {
      if (result.ok) {
        socket.data.code = room.code;
        socket.data.pid = result.pid;
        socket.join(room.code);
      }
      return result;
    };

    // Every request gets an answer through its acknowledgement callback.
    const on = (event, limit, handler) => {
      socket.on(event, (data, reply) => {
        const answer = typeof reply === 'function' ? reply : () => {};
        if (!limit()) return answer({ ok: false, error: 'Slow down a little.' });
        try {
          answer(handler(data && typeof data === 'object' ? data : {}) ?? { ok: true });
        } catch (err) {
          console.error(`${event} failed`, err);
          answer({ ok: false, error: 'Something broke on the server.' });
        }
      });
    };

    // A tab left open across an update would misread the new match messages.
    const outdated = (data) => data.v !== PROTOCOL && { ok: false, error: 'Wobble Royale was updated. Reload the page.' };

    on('create', allow.room, (data) => {
      if (outdated(data)) return outdated(data);
      leave();
      if (rooms.size >= config.maxRooms) return { ok: false, error: 'The server is full. Try again in a minute.' };
      const room = new Room(newCode(), {
        io: { release },
        config,
        canStartMatch: (fighters) => {
          const running = [...rooms.values()].filter((r) => r.game);
          const busy = running.reduce((n, r) => n + r.game.match.players.length, 0);
          return running.length < config.maxMatches && busy + fighters <= config.maxFighters;
        },
      });
      // The host's saved choices.
      if (typeof data.botFill === 'boolean') room.botFill = data.botFill;
      if (isPlayableMap(data.map)) room.map = data.map;
      if (isMode(data.mode)) room.mode = data.mode;
      const result = enter(room, room.join(socket, data));
      if (result.ok) rooms.set(room.code, room);
      return result;
    });
    on('join', allow.room, (data) => {
      if (outdated(data)) return outdated(data);
      const code = normalizeCode(data.code);
      if (!code) return { ok: false, error: 'Enter the 4-number room code.' };
      const blocked = guard.wait(address);
      if (blocked) return tooMany(blocked);
      leave();
      const room = rooms.get(code);
      if (!room) {
        const now = guard.miss(address);
        if (now) return tooMany(now);
        return {
          ok: false,
          error: closed.has(code)
            ? `Room ${code} has closed. Ask your host for a new code.`
            : `No room has code ${code}. Check the numbers with your host.`,
        };
      }
      return enter(room, room.join(socket, data));
    });
    on('resume', allow.room, (data) => {
      if (outdated(data)) return outdated(data);
      const room = rooms.get(normalizeCode(data.code));
      // A wrong code and a wrong seat token look the same and change nothing,
      // so this can't be used to find rooms around the join limit.
      if (!room?.holds(data.token)) return { ok: false, error: 'That room has closed.' };
      if (current() && current() !== room) leave();
      return enter(room, room.resume(socket, data.token));
    });
    on('look', allow.action, (data) => current()?.look(socket.data.pid, data));
    on('ready', allow.action, (data) => current()?.ready(socket.data.pid, data.ready));
    on('options', allow.action, (data) => current()?.options(socket.data.pid, data));
    on('team', allow.action, (data) => current()?.team(socket.data.pid, data));
    on('balance', allow.action, () => current()?.balance(socket.data.pid));
    on('kick', allow.action, (data) => current()?.kick(socket.data.pid, data.pid));
    on('start', allow.action, () => {
      const result = current()?.start(socket.data.pid) ?? { ok: false, error: 'That room has closed.' };
      if (result.ok) runClock();
      return result;
    });
    on('leave', allow.action, () => leave());

    socket.on('in', (message) => {
      if (allow.input()) current()?.input(socket.data.pid, message);
    });
    socket.on('echo', (data, reply) => {
      const seat = current()?.seat(socket.data.pid);
      if (seat && Number.isFinite(data)) seat.ping = Math.max(0, Math.min(9999, Math.round(data)));
      if (typeof reply === 'function') reply();
    });
    socket.on('disconnect', () => {
      const room = current();
      if (!room) return;
      const seat = room.seat(socket.data.pid);
      // A resume may already have moved the seat to a newer socket.
      if (seat?.socket === socket) room.disconnect(seat.pid);
    });
  });

  let beat = 0;
  const janitor = setInterval(() => {
    beat++;
    guard.sweep();
    for (const [code, at] of closed) if (Date.now() - at > config.closedCodeMs) closed.delete(code);
    for (const room of rooms.values()) {
      const reason = room.sweep();
      if (reason) close(room, reason);
      else if (beat % 2 === 0 && !room.game) room.pings();
    }
    if ([...rooms.values()].some((r) => r.game)) runClock();
  }, config.sweepMs ?? 1000);

  return {
    http,
    io,
    rooms,
    listen: (port = 0, host) => new Promise((resolve) => http.listen(port, host, () => resolve(http.address().port))),
    async close(reason = 'restart') {
      clearInterval(janitor);
      clearInterval(clock);
      clock = null;
      for (const room of [...rooms.values()]) close(room, reason);
      await new Promise((resolve) => io.close(() => resolve()));
    },
  };
}
