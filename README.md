# Wobble Royale

Wobbly humans on a rooftop, a moving train or a pirate ship, last one standing. Play solo against three bots, or
send friends a link and fight them online: up to eight players, free-for-all or teams, first to 3 round wins.

## Run it

Needs Node 20.19+ or 22.12+.

```bash
npm install
npm run build
npm start            # http://localhost:3000, game and rooms together
```

For development, with live reload, use two terminals:

```bash
npm run server       # rooms on port 3000
npm run dev          # game on the "Local" URL it prints
```

To play on a phone on the same Wi-Fi, open your computer's network address
(`http://<your-ip>:3000` after `npm start`, or the "Network" URL from `npm run dev`).
Turn the phone sideways.

```bash
npm test             # physics, rules, teams, rooms and netcode tests
node tests/stats.mjs normal 12   # bot-only rooftop matches: round length, causes of KO
```

## Put it online (Render, free)

1. Push this folder to a GitHub repository, with `render.yaml` at its root.
2. In the Render dashboard choose **New > Blueprint** and pick the repository.
3. When it goes live, send friends the `https://....onrender.com` address,
   or create a room and send them the room's link.

To set it up by hand instead, create a **Web Service** with:

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/healthz` |
| Environment variable | `NODE_VERSION` = `22.24.0` |
| Instance type | Free |

Pick the region closest to your players. A free service sleeps after 15 minutes
with no traffic and takes up to about a minute to wake, so the first visit can be
slow. Rooms live in memory: a sleep, restart or deploy closes them all.

Optional environment variables: `MAX_MATCHES` (default 3), `MAX_FIGHTERS`
(default 16, bots included), `MAX_ROOMS` (default 40). Run a single instance
only, since rooms are not shared between instances.

### What the free plan can carry

Measured with the server on one 2.1 GHz core; Render gives a free service a
tenth of a CPU and 512 MB, and its cores may be faster or slower.

| Running at once | Server CPU | Snapshot | Download per player |
| --- | --- | --- | --- |
| one 4-player match | 7 to 8% of a core | 560 bytes | 17 KB/s |
| one 8-player match | 8% | 724 bytes | 22 KB/s |
| two 8-player matches | 10% | 724 bytes | 22 KB/s |
| three 8-player matches | 12%, refused by the fighter limit | 724 bytes | 22 KB/s |

Memory stayed under 400 MB. The tighter limit is **bandwidth**: Render's free
workspace includes 5 GB a month. At the rates above that is about 8 hours of one
match with eight people in it, or 20 hours with four. Bots cost no bandwidth.
Past the allowance Render bills per GB if a card is on file, and otherwise stops
the service until the next month.

## Playing online

- The host picks the map in the lobby. Everyone sees the choice at once, it stays
  after a match, and the host's browser remembers it. Solo play picks it on the
  wobbler screen.
- Eight outfit colours, white and black included; every skin comes in all of them.
- A room holds 8. The host picks **Free-for-all**, **2v2**, **3v3**, **4v4** or
  **Custom Teams**; that choice, the map and bot fill are remembered in their
  browser.
- **Create room** gives a 4-number code like `4821` and a link (`?room=4821`).
  **Join room**, or opening the link, asks for a name.
- The host can start once one player is ready. **Fill empty seats with bots** is
  on by default: free-for-all fills to 8 and team modes fill their teams. With it
  off, only people play; every side needs at least 1.
- **Teams:** in 2v2, 3v3 and 4v4 you can tap to join a side with an open seat.
  The host can move anyone, and in Custom Teams only the host does. Custom allows
  2v1, 3v1, 4v3 and so on; with bot fill on, bots even the sides up, so turn it
  off to keep them uneven. **Auto-balance** is a button, never automatic.
- If someone drops, their seat is held for a minute. A bot covers for them (in
  free-for-all with bot fill off their wobbler just stands there). If the host
  leaves, the next player gets the crown.
- Guessing codes is limited: 5 wrong codes from one address means a wait that
  doubles each time (1 to 15 minutes), and 30 wrong codes a minute across the
  server pauses joining for everyone. Four numbers can still be guessed by a
  determined stranger; the host can remove them.
- Joining during a match puts you in the lobby for the next one.
- The server closes empty rooms after a minute and idle lobbies after 10 minutes.

## Controls

| Action | Keyboard / mouse | Touch |
| --- | --- | --- |
| Move | WASD or arrows | left stick |
| Jump | Space | Jump |
| Punch | J / K, or left / right click | Punch |
| Grab | hold L or Shift, or both mouse buttons | hold Grab |
| Throw | release grab; push a direction to aim; hold longer for more power | flick the stick, let go |
| Headbutt | H | Bonk |
| Climb | grab a ledge, push towards it or Space; E for ladders and people | grab a ledge, push up |
| Emote | 1 to 4 | smiley button |
| Pause (solo) / menu (online) | Esc or P | pause button |

## Rules as built

- First to 3 round wins takes the match, in solo and online. There is no round limit.
- Team games: the last team standing takes the round. Punches and bonks move a
  teammate far less and can't knock them off a ledge. You can still grab and throw
  each other; if your own side throws you out, the other team gets the round.
- 90 seconds per round. On time-out the survivor closest to the centre wins.
- Out if you fall off or go overboard. On the rooftop the cement vat and the shaft count too.
- Dizzy (knocked-out) wobblers are lifted overhead and fly much further than awake ones.
- The safety net off the left edge of the rooftop saves one faller per round, then breaks.

## Sound

Everything is synthesised in the browser, so there are no audio files to download.

- Each map has a background: city hum, horns and the crane on the rooftop; wind and rail joints on the train; waves, timbers and gulls on the ship.
- Which moment makes which sound is one table, `src/audio/cues.js`. Big moments (knockouts, eliminations, cannon, tunnel, round win) come from server events, so a room hears them together. Your own punch and jump sound on the key press.
- Settings has Music and Sound effects sliders and a mute switch, all remembered.
- Sound starts on the first tap or key, as browsers require. An iPhone in silent mode stays silent.

## Kill feed

Top right, four lines at most, each gone after four seconds. It can be switched off in Settings.

- Online, lines come from server events, and the server picks the wording, so a room reads the same feed. Solo uses the local match.
- Lines and the rules for picking them are in `src/shared/feed.js`. Write them in the past tense with no "'s" after a name, so they still read right for "You".

## Icons and home screen

The icons and `public/manifest.webmanifest` are ordinary files, so a push to GitHub is all Render needs. The drawings they were rendered from are in `art/` (`icon.svg`, a simpler `icon-small.svg` for 32px, and a pixel-drawn `icon-16.svg`).

- iPhone and iPad: in Safari, Share, then Add to Home Screen. Android: in Chrome, the menu, then Add to Home screen.
- Opened from the home screen, the game runs full screen. It keeps its own settings there, apart from the browser's, and invite links still open in the browser.

## Moving Train

- Three cars with gaps between them; the middle one is an open cargo wagon with a
  low floor. Jump the gaps, or catch a car's edge and climb back.
- The wind pushes everyone gently towards the back.
- Tunnels: a bell and red lamps give 3 seconds' warning. **Hold Grab** to drop and
  hold the floor, hang off a side, or stand down in the cargo wagon. Anyone else
  gets swept backwards.
- Sharp turns slide the cargo sideways, and on bridges the handrails fold away.

## Pirate Ship

- The deck rolls all the time. A big roll is called ("HOLD ON!") a second early.
- **Cannon:** a red lane shows where the ball will cross, 2 seconds ahead. Step
  out of it or jump.
- **Waves** shove anyone in their path and leave them slipping; a **gust** off the
  sail pushes everyone the way the arrow points.
- A rope ladder climbs to the crow's nest, and there is a plank. Anyone who goes
  in the water is out.

## Layout

```
src/sim/     physics, rules, map data. No DOM, no three.js, no Math.random.
src/sim/maps/ one file per map: geometry, hazards, online state, bot knowledge
src/bots/    bots: read sim state, output an input frame
src/input/   keyboard, mouse, touch -> the same input frame
src/net/     wire format, server connection, the client's mirror of a match
src/shared/  names, colours and skin ids used by browser and server
src/render/  three.js art, wobble springs, effects, camera
src/audio/   synthesised sound and music
src/ui/      menus and HUD
src/game.js  fixed-step loop and event routing
server/      HTTP + Socket.IO: rooms, lobby rules, the authoritative match loop
```

Tuning numbers are in `src/sim/constants.js`, bot personalities in `src/bots/bot.js`.

Adding `?debug` to the URL exposes `window.__wobble` for testing.

See [docs/STAGE2.md](docs/STAGE2.md) for how the netcode works and
[CREDITS.md](CREDITS.md).
