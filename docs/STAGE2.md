# Online play: how it works

## Authority

The server runs `src/sim` (the same `Match` as solo play) at 60 Hz and decides
everything: map, seed, timer, phase, scores, props, fighter bodies, hits,
knockouts, grabs, throws, climbing, stamina, eliminations and credit, plus each
map's moving parts (crane, seesaw and net; tunnels, turns and bridges; ship tilt,
cannon, waves and gusts).
Clients send input frames only.

This is not lockstep. `@dimforge/rapier3d-compat` is only deterministic on one
machine and build, and the sim uses `Math.sin` and friends.

## Protocol (Socket.IO)

| Direction | Message | Contents |
| --- | --- | --- |
| client | `create`, `join`, `resume`, `leave` | name, outfit, code or seat token |
| client | `look`, `ready`, `options`, `kick`, `start` | lobby actions |
| client | `in` | `[firstSeq, tickOnScreen, frame, frame]`, 30 a second |
| server | `room`, `pings` | lobby state |
| server | `start` | players, your seat, first snapshot |
| server | `snap` | binary state (`src/net/protocol.js`) and sim events, 30 a second |
| server | `over` | champion and score table |
| server | `kicked`, `closed`, `replaced` | why you are no longer in the room |

`create`, `join` and `resume` carry `PROTOCOL`, so a tab left open across an
update is asked to reload instead of misreading the new messages. Each map writes
and reads its own part of the snapshot (`write`, `read`, `apply` in
`src/sim/maps/`).

## What the client does

- Draws other players and objects about 100 ms in the past, blending snapshots.
- Predicts its own walking and jumping with a private copy of the sim, replaying
  inputs the server has not confirmed. Arm swings start on the key press.
- Never predicts grabs, hits or throws.
- `RemoteMatch` exposes the same fields as a local `Match`, so the renderer and
  HUD are shared with solo play.

## Lag compensation

Punches and grabs by a person are judged against where the target was on that
person's screen, up to 300 ms back (`MAX_REWIND` in `server/room.js`). This
favours the attacker: on a slow link, the person being hit may feel they had
already got away. Bots get no compensation.

## Free-tier limits

One full match costs roughly 3% of a 2.1 GHz Xeon core, and Render's free
instance has about a tenth of a CPU, so `MAX_MATCHES` defaults to 3. That has not
been measured on Render itself. Each player downloads about 17 KB/s.

## Not built

2v2, accounts, payments, public matchmaking, chat, trophies, spectating,
rooms that survive a server restart, more than one server instance.
