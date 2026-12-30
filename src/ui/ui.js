// DOM screens and HUD. Knows nothing about physics or three.js.
import { ICONS, FEED_ICONS } from './icons.js';
import { Feed } from '../shared/feed.js';
import { SKINS, LOCKED_SKINS, COLORS, DIFFICULTIES, MAPS, lettering } from '../shared/roster.js';
import { TEAMS, MODES, modeById, lineup, startProblem, teamCounts } from '../shared/teams.js';
import { ROUND } from '../sim/constants.js';

const el = (html) => {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
};
/** Player names come from other people: always escape them before they reach innerHTML. */
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const keys = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join('');
const EMOTES = ['Wave', 'Dance', 'Flex', 'Point and laugh'];
const PIPS = '<i></i>'.repeat(ROUND.winsNeeded);
const FIRST_TO = `First to ${ROUND.winsNeeded}`;

const HOWTO = [
  ['move', 'Move', keys('W', 'A', 'S', 'D') + ' or arrows', 'Left stick'],
  ['jump', 'Jump', keys('Space'), 'Jump button'],
  ['punch', 'Punch', keys('J') + keys('K') + ' or left / right click', 'Punch button. Enough hits knocks them out.'],
  ['grab', 'Grab', 'Hold ' + keys('L') + ' or ' + keys('Shift') + ', or both mouse buttons', 'Hold Grab'],
  ['throw', 'Throw', 'Let go of grab. Push a direction to aim, hold longer to charge.', 'Flick the stick and let go'],
  ['headbutt', 'Headbutt', keys('H') + '. Huge hit, but it rattles you too.', 'Headbutt button'],
  ['climb', 'Climb', 'Grab a ledge, then push towards it or jump. ' + keys('E') + ' climbs ladders and people.', 'Grab a ledge, push up'],
  ['emote', 'Emote', keys('1') + keys('2') + keys('3') + keys('4'), 'Smiley button'],
  ['win', 'Win', 'Be the last one, or the last team, standing. Knock everyone else off the roof, train or ship. First to 3 round wins takes the match.', 'Same'],
];

export class UI {
  constructor(root, settings, actions) {
    this.root = root;
    this.settings = settings;
    this.a = actions;
    this.screen = null;
    this.hud = null;
    this.overlay = null;
    this.feed = new Feed();
    this.touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    for (const b of document.querySelectorAll('.touch-btn')) {
      const a = b.dataset.action;
      b.innerHTML = `${ICONS[a]}<span>${a === 'headbutt' ? 'Bonk' : a[0].toUpperCase() + a.slice(1)}</span>`;
    }
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled) return;
      this.a.sound('ui');
      this.#act(b.dataset.act, b.dataset.value, b);
      b.blur(); // keep Space from re-pressing a button mid-fight
    });
    root.addEventListener('submit', (e) => {
      e.preventDefault();
      this.a.sound('ui');
      const data = Object.fromEntries(new FormData(e.target));
      document.activeElement?.blur(); // close the phone keyboard
      this.a.submit(e.target.dataset.mode, data);
    });
    root.addEventListener('input', (e) => {
      const slider = e.target.dataset.volume;
      if (slider) {
        this.a.set(slider, Number(e.target.value));
        e.target.nextElementSibling.textContent = e.target.value;
        return;
      }
      if (e.target.name !== 'code') return;
      const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
      if (digits !== e.target.value) e.target.value = digits;
      // The iPhone number pad has no Go key and hides the button: put it away when done.
      if (this.touch && digits.length === 4 && e.target.form.elements.name.value.trim()) e.target.blur();
    });
    // Let go of a slider: hear the new level, and give the keys back to the game.
    root.addEventListener('pointerup', (e) => {
      if (!e.target.dataset?.volume) return;
      this.a.sound(e.target.dataset.volume === 'sfxVol' ? 'punch' : 'ui');
      e.target.blur();
    });
    root.addEventListener('keydown', (e) => {
      const code = e.target.form?.elements.code;
      if (e.key !== 'Enter' || e.target.name !== 'name' || !code || code.value) return;
      e.preventDefault(); // "next" on the name field moves on to the code
      code.focus();
    });
    // iOS can leave the page shifted after the keyboard closes.
    root.addEventListener('focusout', () =>
      setTimeout(() => !(document.activeElement instanceof HTMLInputElement) && window.scrollTo(0, 0), 60),
    );
  }

  #act(act, value) {
    if (act === 'how') return this.showOverlay(this.#howTo());
    if (act === 'settings') return this.showOverlay(this.#settings());
    // Settings and How to play opened from the pause menu go back to it.
    if (act === 'close') return this.a.isPaused() ? this.pause() : this.closeOverlay();
    if (act === 'toggle') {
      this.a.set(value, !this.settings[value]);
      this.#syncMute();
      return this.showOverlay(this.#settings());
    }
    if (act === 'option') {
      const [key, v] = value.split(':');
      this.a.set(key, v);
      if (this.overlay) this.showOverlay(this.#settings());
      else this.a.refreshSkins();
      return;
    }
    if (act === 'mute') {
      this.a.set('muted', !this.settings.muted);
      this.#syncMute();
      return;
    }
    if (act === 'emotes') return this.hud.querySelector('.emote-menu').toggleAttribute('hidden');
    if (act === 'emote') this.hud.querySelector('.emote-menu').hidden = true;
    this.a[act]?.(value);
  }

  #syncMute() {
    for (const m of this.root.querySelectorAll('[data-act=mute]')) m.innerHTML = this.settings.muted ? ICONS.muted : ICONS.sound;
  }

  #mute() {
    return `<button class="round" data-act="mute" aria-label="Mute or unmute">${this.settings.muted ? ICONS.muted : ICONS.sound}</button>`;
  }

  #set(node) {
    this.closeOverlay();
    this.screen?.remove();
    this.screen = node;
    this.hud = null;
    if (node) this.root.prepend(node);
  }

  showOverlay(node) {
    this.closeOverlay();
    this.overlay = node;
    this.root.append(node);
  }

  closeOverlay() {
    this.overlay?.remove();
    this.overlay = null;
  }

  /** Map cards. `canPick` is false for guests, who see the host's choice. */
  #mapPicker(selected, canPick) {
    return `<div class="maps" role="group" aria-label="Map">${MAPS.map(
      (m) => `<button class="map ${m.id === selected ? 'on' : ''}" data-act="map" data-value="${m.id}" aria-pressed="${m.id === selected}" ${m.soon || !canPick ? 'disabled' : ''}>
        ${ICONS[`map_${m.id}`]}<b>${m.name}</b><small>${m.soon ? 'Coming soon' : m.blurb}</small>
      </button>`,
    ).join('')}</div>`;
  }

  home(notice = '') {
    const letters = (word) => [...word].map((c, i) => `<b style="--i:${i}">${c}</b>`).join('');
    this.#set(
      el(`<section class="home">
        <div class="home-col">
          <h1 class="logo" aria-label="Wobble Royale"><span aria-hidden="true">${letters('WOBBLE')}</span><span aria-hidden="true">${letters('ROYALE')}</span></h1>
          <p class="tag">Grab your friends. Throw them off the roof.</p>
          ${notice ? `<p class="notice" role="alert">${esc(notice)}</p>` : ''}
          <nav>
            <button class="btn big" data-act="play">Play solo</button>
            <button class="btn online" data-act="createRoom">Create room</button>
            <button class="btn online" data-act="joinRoom">Join room</button>
            <button class="btn" data-act="skins">Skins</button>
            <button class="btn" data-act="how">How to play</button>
            <button class="btn" data-act="settings">Settings</button>
          </nav>
        </div>
        <div class="corner">${this.#mute()}</div>
      </section>`),
    );
  }

  skins({ picked, color, prematch }) {
    const s = this.settings;
    const node = el(`<section class="skins">
      <div class="panel">
        <h2>${prematch ? 'Pick your wobbler' : 'Skins'}</h2>
        ${prematch ? this.#mapPicker(MAPS.some((m) => m.id === s.map && !m.soon) ? s.map : 'rooftop', true) : ''}
        <div class="cards">
          ${SKINS.map((k) => `<button class="card ${k.id === picked ? 'on' : ''}" data-act="pickSkin" data-value="${k.id}" aria-pressed="${k.id === picked}">${k.name}</button>`).join('')}
        </div>
        <div class="swatches" role="group" aria-label="Colour">
          ${COLORS.map((c) => `<button style="--c:${c.hex}" class="${c.id === color ? 'on' : ''}" data-act="pickColor" data-value="${c.id}" aria-label="${c.id}"></button>`).join('')}
        </div>
        <div class="row">${EMOTES.map((n, i) => `<button class="chip" data-act="previewEmote" data-value="${i + 1}">${n}</button>`).join('')}</div>
        ${
          prematch
            ? `<div class="row seg"><span>Bots</span>${['easy', 'normal', 'hard']
                .map((d) => `<button class="chip ${s.difficulty === d ? 'on' : ''}" data-act="option" data-value="difficulty:${d}">${d[0].toUpperCase() + d.slice(1)}</button>`)
                .join('')}</div>`
            : ''
        }
        <div class="row actions">
          <button class="btn" data-act="home">Back</button>
          ${prematch ? '<button class="btn big" data-act="start">Start match</button>' : ''}
        </div>
        <h3>Coming later</h3>
        <div class="locked">
          ${LOCKED_SKINS.map((n) => `<div>${ICONS.lock}<span>${n}</span></div>`).join('')}
        </div>
        <div class="locked trophies">
          ${['First yeet', 'Cement chef', 'Crane king'].map((n) => `<div>${ICONS.trophy}<span>${n}</span></div>`).join('')}
        </div>
      </div>
    </section>`);
    const scroll = this.screen?.querySelector('.panel')?.scrollTop ?? 0;
    this.#set(node);
    node.querySelector('.panel').scrollTop = scroll;
  }

  roomForm({ mode, name, code }) {
    const join = mode === 'join';
    this.#set(
      el(`<section class="room-form">
        <form class="panel narrow" data-mode="${mode}" novalidate>
          <h2>${join ? 'Join a room' : 'Create a room'}</h2>
          <label>Your name<input name="name" maxlength="12" autocomplete="nickname" enterkeyhint="${join ? 'next' : 'go'}" value="${esc(name)}"></label>
          ${join ? `<label>Room code (4 numbers)<input name="code" type="text" inputmode="numeric" pattern="[0-9]*" placeholder="1234" autocomplete="off" spellcheck="false" enterkeyhint="go" value="${esc(code ?? '')}"></label>` : ''}
          <p class="error" role="alert" hidden></p>
          <button class="btn big" type="submit">${join ? 'Join room' : 'Create room'}</button>
          <button class="btn" type="button" data-act="home">Back</button>
        </form>
      </section>`),
    );
    if (!this.touch) this.screen.querySelector(name ? (join && !code ? '[name=code]' : '[type=submit]') : '[name=name]').focus();
  }

  formError(text) {
    const p = this.screen?.querySelector('.error');
    if (!p) return;
    p.textContent = text;
    p.hidden = !text;
  }

  formBusy(busy) {
    const b = this.screen?.querySelector('[type=submit]');
    if (b) b.disabled = busy;
  }

  lobby({ room, pid, message }) {
    const me = room.seats.find((s) => s?.pid === pid);
    if (!me) return;
    const host = room.host === pid;
    const running = room.phase === 'match';
    const mode = modeById(room.mode);
    const seated = room.seats.filter(Boolean);
    const others = seated.filter((s) => s.pid !== pid);
    const humans = seated.filter((s) => s.connected);
    const readyCount = humans.filter((s) => s.ready).length;
    const problem = startProblem(room.mode, room.botFill, humans);
    const plan = lineup(room.mode, room.botFill, humans);
    const skinName = (id) => SKINS.find((k) => k.id === id)?.name;
    const hex = (id) => COLORS.find((c) => c.id === id)?.hex;
    const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

    const seat = (s) => `<li style="--c:${mode.teams ? TEAMS[s.team].hex : hex(s.color)}" class="${s.connected ? '' : 'away'}">
        <div class="who"><b>${esc(s.name)}</b>${s.pid === room.host ? `<i class="crown" role="img" aria-label="Host">${ICONS.crown}</i>` : ''}${s.pid === pid ? '<em>you</em>' : ''}
          <small><i class="dot" style="background:${hex(s.color)}"></i>${skinName(s.skin)}, ${s.color}</small></div>
        <span class="ping" data-ping="${s.pid}">${s.ping ? `${s.ping} ms` : ''}</span>
        <span class="state ${s.ready ? 'ok' : ''}">${!s.connected ? 'Reconnecting' : running ? '' : s.ready ? 'Ready' : 'Not ready'}</span>
        ${host && mode.teams && !running ? `<button class="chip move" data-act="team" data-value="${s.pid}:${1 - s.team}" aria-label="Move ${esc(s.name)} to ${TEAMS[1 - s.team].name}">To ${TEAMS[1 - s.team].name}</button>` : ''}
        ${host && s.pid !== pid && !running ? `<button class="chip kick" data-act="kick" data-value="${s.pid}" aria-label="Remove ${esc(s.name)}">Kick</button>` : ''}
      </li>`;

    let seats;
    if (!mode.teams) {
      const free = mode.total - seated.length;
      const rest = !free ? '' : `<li class="open">${room.botFill ? `${count(free, 'bot fills', 'bots fill')} the other ${free === 1 ? 'seat' : 'seats'}` : count(free, 'open seat')}</li>`;
      seats = `<ol class="seats">${seated.map(seat).join('')}${rest}</ol>`;
    } else {
      const block = (t) => {
        const team = TEAMS[t];
        const members = seated.filter((s) => s.team === t);
        const open = mode.size ? Math.max(0, mode.size - members.length) : plan.bots[t];
        const join = !running && mode.size && me.team !== t && open > 0;
        let rest = '';
        if (open) {
          const what = room.botFill ? count(open, 'bot') : count(open, 'open seat');
          rest = `<li class="open" style="--c:${team.hex}"><span>${what}</span>${join ? `<button class="chip" data-act="team" data-value="${pid}:${t}">Join ${team.name}</button>` : ''}</li>`;
        } else if (!members.length) rest = `<li class="open" style="--c:${team.hex}">Nobody yet</li>`;
        const size = plan.humans[t] + plan.bots[t];
        return `<div class="team-block" style="--c:${team.hex}">
          <h3><span>${team.name} team</span><small>${count(size, 'player')}</small></h3>
          <ol class="seats">${members.map(seat).join('')}${rest}</ol>
        </div>`;
      };
      const size = (t) => plan.humans[t] + plan.bots[t];
      const uneven = Math.abs(teamCounts(seated)[0] - teamCounts(seated)[1]) > 1;
      seats = `<div class="versus" role="status"><b style="--c:${TEAMS[0].hex}">${size(0)}</b><span>vs</span><b style="--c:${TEAMS[1].hex}">${size(1)}</b>
          ${host ? `<button class="chip" data-act="balance" ${running || !uneven ? 'disabled' : ''}>Auto-balance</button>` : ''}</div>
        ${block(0)}${block(1)}`;
    }

    let status = message;
    if (!status && running) status = "A match is being played. You're in the next one.";
    else if (!status && problem) status = problem;
    else if (!status && !readyCount) status = 'Press Ready when you are set.';
    else if (!status) status = host ? `${readyCount} of ${humans.length} ready.` : 'Waiting for the host to start.';

    const top = room.results?.rows[0];
    const winner = room.results && (room.results.team ?? null) !== null ? `${TEAMS[room.results.team].name} team` : top && esc(top.name);
    const last = top && !running ? `<p class="last">${winner} won the last match, ${count(top.wins, 'round')}.</p>` : '';

    const results = room.results
      ? `<h3>Last match</h3>${this.#table(room.results.rows)}`
      : '';

    const node = el(`<section class="lobby"><div class="panel">
      <div class="code-head"><span>Room code</span><strong class="code">${room.code}</strong></div>
      <div class="row share">
        <button class="chip" data-act="copyCode">Copy code</button>
        <button class="chip" data-act="copyLink">Copy link</button>
        ${navigator.share ? '<button class="chip" data-act="share">Share</button>' : ''}
        <span class="on-map">${mode.name}, ${MAPS.find((m) => m.id === room.map)?.name ?? ''}</span>
      </div>
      <div class="map-head"><h3>Mode</h3><small>${host ? `${FIRST_TO} round wins` : 'The host picks'}</small></div>
      <div class="row modes" role="group" aria-label="Mode">${MODES.map(
        (m) => `<button class="chip ${room.mode === m.id ? 'on' : ''}" data-act="mode" data-value="${m.id}" aria-pressed="${room.mode === m.id}" ${running || !host ? 'disabled' : ''}>${m.name}</button>`,
      ).join('')}</div>
      ${seats}
      <div class="fill" role="group" aria-label="Fill empty seats with bots">
        <span>${mode.id === 'custom' ? 'Bots even up the teams' : 'Fill empty seats with bots'}${host ? '' : `<small>${room.botFill ? `${cap(room.difficulty)} bots. ` : ''}Only the host can change this.</small>`}</span>
        <div class="onoff">${[true, false]
          .map((v) => `<button class="chip ${room.botFill === v ? 'on' : ''}" data-act="botFill" data-value="${v ? 'on' : 'off'}" aria-pressed="${room.botFill === v}" ${running || !host ? 'disabled' : ''}>${v ? 'On' : 'Off'}</button>`)
          .join('')}</div>
      </div>
      <div class="map-head"><h3>Map</h3>${host ? '' : '<small>The host picks</small>'}</div>
      ${this.#mapPicker(room.map, host && !running)}
      ${last}
      <p class="status" role="status">${esc(status)}</p>
      <div class="row actions">
        <button class="btn" data-act="leave">Leave</button>
        <button class="btn ${host ? '' : 'big'} ${me.ready ? 'on' : ''}" data-act="ready" aria-pressed="${me.ready}" ${running ? 'disabled' : ''}>${me.ready ? 'Ready!' : 'Ready up'}</button>
        ${host ? `<button class="btn big" data-act="startRoom" ${running || !readyCount || problem ? 'disabled' : ''}>Start</button>` : ''}
      </div>
      ${results}
      <h3>Your wobbler</h3>
      <div class="cards">${SKINS.map((k) => {
        const taken = others.some((s) => s.skin === k.id && s.color === me.color);
        return `<button class="card ${k.id === me.skin ? 'on' : ''}" data-act="lobbySkin" data-value="${k.id}" aria-pressed="${k.id === me.skin}" ${running ? 'disabled' : ''}>${k.name}${taken ? '<small>new colour</small>' : ''}</button>`;
      }).join('')}</div>
      <div class="swatches" role="group" aria-label="Colour">${COLORS.map((c) => {
        const taken = others.some((s) => s.skin === me.skin && s.color === c.id);
        return `<button style="--c:${c.hex}" class="${c.id === me.color ? 'on' : ''}" data-act="lobbyColor" data-value="${c.id}" aria-label="${c.id}${taken ? ', taken' : ''}" ${running || taken ? 'disabled' : ''}></button>`;
      }).join('')}</div>
      ${
        host && room.botFill
          ? `<div class="row seg"><span>Bots</span>${DIFFICULTIES.map((d) => `<button class="chip ${room.difficulty === d ? 'on' : ''}" data-act="difficulty" data-value="${d}" ${running ? 'disabled' : ''}>${cap(d)}</button>`).join('')}</div>`
          : ''
      }
    </div></section>`);
    const scroll = this.screen?.classList.contains('lobby') ? this.screen.querySelector('.panel').scrollTop : 0;
    this.#set(node);
    node.querySelector('.panel').scrollTop = scroll;
  }

  /** Scoreboard shared by the victory screen and the lobby. */
  #table(rows) {
    const dot = (r) => (r.team === 0 || r.team === 1 ? TEAMS[r.team].hex : r.hex);
    return `<table><thead><tr><th>Wobbler</th><th>Rounds</th><th>KOs</th><th>Throws</th></tr></thead><tbody>${rows
      .map(
        (r) => `<tr><td><i style="background:${dot(r)}"></i>${esc(r.name)}${r.teamkills ? `<small class="oops">${r.teamkills} team KO</small>` : ''}</td><td>${r.wins}</td><td>${r.kos}</td><td>${r.throws}</td></tr>`,
      )
      .join('')}</tbody></table>`;
  }

  pings(map) {
    if (!this.screen?.classList.contains('lobby')) return;
    for (const span of this.screen.querySelectorAll('[data-ping]')) {
      const ms = map[span.dataset.ping];
      span.textContent = ms ? `${ms} ms` : '';
    }
  }

  /** Full-screen "please wait" that always has a way out. */
  waiting(title, detail = '') {
    if (!this.wait) {
      this.wait = el(`<div class="waiting" role="status"><div class="boot-face"></div><p></p><small></small><button class="btn" data-act="home">Back to home</button></div>`);
      this.root.append(this.wait);
    }
    this.wait.querySelector('p').textContent = title;
    this.wait.querySelector('small').textContent = detail;
  }

  stopWaiting() {
    this.wait?.remove();
    this.wait = null;
  }

  #howTo() {
    return el(`<div class="overlay"><div class="panel wide">
      <h2>How to play</h2>
      <ul class="howto">
        ${HOWTO.map(([icon, name, desk, touch]) => `<li>${ICONS[icon]}<div><b>${name}</b><p>${this.touch ? (touch === 'Same' ? desk : touch) : desk}</p></div></li>`).join('')}
      </ul>
      <button class="btn big" data-act="close">Got it</button>
    </div></div>`);
  }

  #settings() {
    const s = this.settings;
    const toggle = (key, label) => `<button class="toggle" data-act="toggle" data-value="${key}" role="switch" aria-checked="${s[key]}"><span>${label}</span><i></i></button>`;
    const seg = (key, label, options) =>
      `<div class="row seg"><span>${label}</span>${options.map((o) => `<button class="chip ${s[key] === o ? 'on' : ''}" data-act="option" data-value="${key}:${o}">${o[0].toUpperCase() + o.slice(1)}</button>`).join('')}</div>`;
    const volume = (key, label) =>
      `<label class="volume"><span>${label}</span><input type="range" min="0" max="100" step="5" value="${s[key]}" data-volume="${key}" /><b>${s[key]}</b></label>`;
    return el(`<div class="overlay"><div class="panel">
      <h2>Settings</h2>
      ${volume('musicVol', 'Music')}
      ${volume('sfxVol', 'Sound effects')}
      ${toggle('muted', 'Mute everything')}
      ${toggle('shake', 'Camera shake')}
      ${toggle('killFeed', 'Kill feed')}
      ${toggle('assist', 'Auto-grab assist')}
      <p class="note">Assist gives a longer grab reach and catches ledges when you slip. Applies from the next round.</p>
      ${seg('quality', 'Quality', ['auto', 'low', 'medium', 'high'])}
      ${seg('difficulty', 'Bots', ['easy', 'normal', 'hard'])}
      <button class="btn big" data-act="close">Done</button>
    </div></div>`);
  }

  match(players, me = 0) {
    const teams = players.some((p) => p.team === 0 || p.team === 1);
    this.teamOf = teams ? players.map((p) => p.team) : null;
    const order = players.map((_, i) => i).sort((x, y) => (teams ? players[x].team - players[y].team : 0) || x - y);
    const side = (t) => `<div class="side" style="--c:${TEAMS[t].hex}" data-t="${t}"><strong>0</strong><div><b>${TEAMS[t].name}</b><span class="pips">${PIPS}</span></div></div>`;
    const node = el(`<section class="hud ${teams ? 'teams' : ''} ${players.length > 4 ? 'crowd' : ''}">
      <div class="topbar">
        ${teams ? side(0) : ''}
        <div class="clock"><span class="round-no"></span><strong></strong><span>${FIRST_TO}</span></div>
        ${teams ? side(1) : ''}
      </div>
      <div class="scores">
        ${order
          .map((i) => {
            const p = players[i];
            return `<div class="score ${i === me ? 'me' : ''}" style="--c:${teams ? TEAMS[p.team].hex : p.hex}" data-i="${i}">
              <b>${esc(p.name)}</b><small class="kos"></small>${teams ? '' : `<span class="pips">${PIPS}</span>`}
              ${i === me ? '<span class="stam"><i></i></span>' : ''}
            </div>`;
          })
          .join('')}
      </div>
      <div class="corner">
        <button class="round" data-act="pause" aria-label="Pause">${ICONS.pause}</button>
        ${this.#mute()}
        <button class="round" data-act="emotes" aria-label="Emotes">${ICONS.emote}</button>
      </div>
      <ol class="feed" aria-label="Who went out"></ol>
      <div class="emote-menu" hidden>${EMOTES.map((n, i) => `<button class="chip" data-act="emote" data-value="${i + 1}">${n}</button>`).join('')}</div>
      <div class="announce" aria-live="polite"></div>
      <p class="hint"></p>
      ${
        this.touch
          ? ''
          : `<div class="controls">
        ${[
          ['move', 'Move', keys('WASD')],
          ['jump', 'Jump', keys('Space')],
          ['punch', 'Punch', keys('J', 'K')],
          ['grab', 'Grab, release to throw', keys('L')],
          ['headbutt', 'Headbutt', keys('H')],
          ['climb', 'Climb', keys('E')],
        ]
          .map(([i, n, k]) => `<div>${ICONS[i]}<span>${n}</span>${k}</div>`)
          .join('')}
      </div>`
      }
    </section>`);
    this.#set(node);
    this.hud = node;
    this.hudCache = {};
    this.feed.clear();
  }

  /** A new kill-feed line. Names are coloured for their team or wobbler; yours stands out. */
  feedAdd(line, players, me) {
    const box = this.hud?.querySelector('.feed');
    if (!box) return;
    const node = el(`<li>${FEED_ICONS[line.kind] ?? FEED_ICONS.fall}</li>`);
    for (const part of line.parts) {
      const player = part.text === undefined ? players[part.id] : null;
      const piece = document.createElement(player ? 'b' : 'span');
      piece.textContent = player ? player.name : part.text;
      if (player) {
        const hex = this.teamOf ? TEAMS[player.team].hex : player.hex;
        piece.style.setProperty('--c', hex);
        piece.style.setProperty('--ink-c', lettering(hex));
        if (part.id === me) piece.className = 'me';
      }
      node.append(piece);
    }
    this.feed.add({ node }, performance.now() / 1000);
    // Held upright, the scores wrap across the top in as many rows as they need.
    const upright = this.touch && matchMedia('(orientation: portrait)').matches;
    box.style.top = upright ? `${this.hud.querySelector('.scores').getBoundingClientRect().bottom + 6}px` : '';
    box.append(node);
    this.feedTick();
  }

  /** Fade and clear old lines. Called every frame. */
  feedTick() {
    const box = this.hud?.querySelector('.feed');
    if (!box) return;
    if (!this.settings.killFeed) this.feed.clear();
    const lines = this.feed.update(performance.now() / 1000);
    for (const l of lines) l.node.classList.toggle('going', l.going);
    if (box.childElementCount === lines.length) return;
    for (const node of [...box.children]) if (!lines.some((l) => l.node === node)) node.remove();
  }

  #put(key, value, apply) {
    if (this.hudCache[key] === value) return;
    this.hudCache[key] = value;
    apply(value);
  }

  updateHud({ round, time, wins, kos, out, stamina, hint }) {
    if (!this.hud) return;
    const q = (s) => this.hud.querySelector(s);
    this.#put('round', round, (v) => (q('.round-no').textContent = `Round ${v}`));
    this.#put('time', Math.ceil(time), (v) => {
      q('.clock strong').textContent = `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
      q('.clock').classList.toggle('low', v <= 10);
    });
    const light = (box, w) => [...box.children].forEach((pip, n) => pip.classList.toggle('on', n < w));
    wins.forEach((w, i) => {
      if (!this.teamOf) this.#put(`w${i}`, w, () => light(q(`.score[data-i="${i}"] .pips`), w));
      this.#put(`k${i}`, kos[i], (v) => (q(`.score[data-i="${i}"] .kos`).textContent = v ? `${v} KO` : ''));
      this.#put(`o${i}`, out[i], (v) => q(`.score[data-i="${i}"]`).classList.toggle('out', v));
    });
    if (this.teamOf) {
      for (const t of [0, 1]) {
        const w = wins[this.teamOf.indexOf(t)];
        this.#put(`t${t}`, w, () => {
          const box = q(`.side[data-t="${t}"]`);
          box.querySelector('strong').textContent = w;
          light(box.querySelector('.pips'), w);
        });
      }
    }
    this.#put('stam', Math.round(stamina * 50), () => {
      q('.stam i').style.width = `${stamina * 100}%`;
      q('.stam').classList.toggle('low', stamina < 0.3);
    });
    this.#put('hint', hint, (v) => {
      q('.hint').textContent = v;
      q('.hint').hidden = !v;
    });
  }

  announce(text, { color = '#ffc22e', long = false } = {}) {
    const box = this.hud?.querySelector('.announce');
    if (!box) return;
    const node = el(`<div class="${long ? 'long' : ''}"></div>`);
    node.textContent = text;
    node.style.color = color;
    box.replaceChildren(node);
  }

  pause(online = this.a.isOnline()) {
    this.showOverlay(
      el(`<div class="overlay pause"><div class="panel narrow">
        <h2>${online ? 'Menu' : 'Paused'}</h2>
        ${online ? '<p class="note">The match keeps going.</p>' : ''}
        <button class="btn big" data-act="resume">Resume</button>
        ${online ? '' : '<button class="btn" data-act="restartRound">Restart round</button>'}
        <button class="btn" data-act="how">How to play</button>
        <button class="btn" data-act="settings">Settings</button>
        <button class="btn" data-act="home">${online ? 'Leave match' : 'Quit to home'}</button>
      </div></div>`),
    );
  }

  win({ champion, rows, online, team = null, mine = false }) {
    const side = team === null ? null : TEAMS[team];
    const title = side ? (mine ? 'Your team wins!' : `${side.name} team wins!`) : champion.you ? 'You win!' : `${esc(champion.name)} wins!`;
    this.#set(
      el(`<section class="win">
        <h2 style="color:${side?.hex ?? lettering(champion.hex)}">${title}</h2>
        <div class="panel">
          <p class="first-to">${FIRST_TO} round wins</p>
          ${this.#table(rows)}
          <div class="row actions">
            ${
              online
                ? '<button class="btn big" data-act="toLobby">Back to lobby</button><button class="btn" data-act="home">Leave room</button>'
                : '<button class="btn big" data-act="start">Play again</button><button class="btn" data-act="play">Change skin</button><button class="btn" data-act="home">Home</button>'
            }
          </div>
        </div>
      </section>`),
    );
  }
}
