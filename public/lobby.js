// The room around the game: who is in it, choosing a game and its options, and starting it.

import { send } from './connection.js';
import { $, button, h, tip, toast } from './dom.js';
import { games, picked } from './games.js';
import { SITE } from './home.js';
import { nameOf, state } from './state.js';

/** @type {Record<string, { minPlayers: number, maxPlayers: number }>} */
let limits = {}; // by game, from the server
export const setLimits = next => { limits = next; };

const hosting = () => state.host === state.you;

async function share() {
  const link = { title: picked()?.title ?? SITE, url: location.href };
  try {
    if (navigator.share) await navigator.share(link);
    else {
      await navigator.clipboard.writeText(link.url);
      toast('Invite link copied');
    }
  } catch (error) {
    if (error.name !== 'AbortError') toast(`Share this code: ${state.code}`);
  }
}

// --- Players ---

const canRemove = id => hosting() && id !== state.you && state.players.some(p => p.id === id);
const removeButton = (id, name) => canRemove(id) && button('Remove', () => {
  if (confirm(`Remove ${name} from the room?`)) send({ type: 'remove', player: id });
}, { className: 'quiet small', ariaLabel: `Remove ${name}` });

const playerList = () => h('ul', { className: 'roster' }, state.players.map(p => h('li', {},
  h('span', { className: 'who' }, p.name),
  h('span', { className: 'tag' }, [p.id === state.you && 'you', p.id === state.host && 'host', !p.online && 'offline'].filter(Boolean).join(', ')),
  removeButton(p.id, p.name),
)));

/** Draws the dialog about the room, whether or not it is open. */
export function roomPanel() {
  $('room').replaceChildren(
    h('h2', {}, `Room ${state.code}`),
    playerList(),
    button('Share invite', share),
    button('Close', () => $('room').close(), { className: 'primary' }),
  );
}

// --- Starting a game ---

/** A slider for the host, with a stop for each of the game's choices. Everyone else just sees the setting. */
function timerSetting({ name, label, choices, seconds: current }) {
  const text = seconds => seconds ? `${seconds}s` : 'Off';
  const value = h('b', {}, text(current));
  const seconds = e => choices[e.target.value];
  return h('label', { className: 'timer' }, label,
    hosting() && h('input', {
      id: `timer-${name}`, type: 'range', min: 0, max: choices.length - 1, value: choices.indexOf(current),
      oninput: e => { value.textContent = e.target.ariaValueText = text(seconds(e)); },
      onchange: e => send({ type: 'timer', timer: name, seconds: seconds(e) }, false),
      ariaValueText: text(current),
    }),
    value);
}

/** The name of the preset in use, if any. */
const presetName = () => picked().presets.find(p => Object.entries(p.settings).every(([id, on]) => state.settings[id] === on))?.label;

/** Switches for the host. Everyone else sees them too, but can't change them. */
function settings() {
  if (!state.settings) return;
  const game = picked();
  const current = presetName();
  const change = values => send({ type: 'settings', settings: values }, false);
  return h('fieldset', { className: 'settings', disabled: !hosting() },
    h('legend', {}, 'Rules: ', h('b', {}, current ?? 'Custom')),
    hosting() && h('div', { className: 'presets' }, game.presets.map(p =>
      button(p.label, () => change(p.settings), { id: `preset-${p.label}`, ariaPressed: String(p.label === current) }))),
    h('ul', {}, game.settings.map(({ id, label, info }) => h('li', {},
      h('label', {}, h('input', { id: `setting-${id}`, type: 'checkbox', checked: state.settings[id], onchange: e => change({ [id]: e.target.checked }) }), label),
      tip('i', [info], { className: 'info', ariaLabel: `${label}: ${info}` })))),
  );
}

/** The picked game's options, and the host's buttons to start it or choose another. */
function startControls(label) {
  const missing = limits[state.gameId].minPlayers - state.players.length;
  return [
    settings(),
    ...state.timers.map(timerSetting),
    hosting()
      ? button(missing > 0 ? `Waiting for ${missing === 1 ? 'another player' : `${missing} more players`}` : label, () => send({ type: 'start' }), { className: 'primary', disabled: missing > 0 })
      : h('p', { className: 'hint' }, `Waiting for ${nameOf(state.host, null)} to start`),
    hosting() && button('Choose another game', () => pick(null), { className: 'quiet' }),
  ];
}

/** What comes after a game, for the game to put somewhere on its table. */
export const nextGame = () => [playerList(), ...startControls(picked().again ?? 'Play again')];

export function lobby() {
  const game = picked();
  return h('section', { className: 'lobby' },
    h('div', { className: 'invite' },
      h('p', {}, 'Room code'),
      h('p', { className: 'code' }, state.code),
      button('Share invite', share),
    ),
    game && h('section', { className: 'game' }, about(state.gameId)),
    h('div', {},
      h('h2', {}, `Players (${state.players.length}${game ? ` of ${limits[state.gameId].maxPlayers}` : ''})`),
      playerList(),
      game && startControls('Start game'),
      !game && !hosting() && h('p', { className: 'hint choosing' }, choosing()),
    ),
    !game && hosting() && picker(),
  );
}

// --- Choosing a game ---

const pick = id => send({ type: 'pick', game: id });
export const choosing = () => `${nameOf(state.host, null)} ${hosting() ? 'are' : 'is'} choosing a game…`;

const picker = () => h('div', {},
  h('h2', {}, 'Choose a game'),
  h('ul', { className: 'games' }, Object.entries(games).map(([id, g]) => {
    const unavailable = g.comingSoon ? 'Coming soon' : state.players.length > limits[id].maxPlayers && 'Too many players';
    return h('li', {}, button(about(id, unavailable), () => pick(id), { className: 'game', disabled: !!unavailable }));
  })),
);

/** What a game is, and what it needs. */
function about(id, unavailable) {
  const g = games[id];
  const { minPlayers: min, maxPlayers: max } = limits[id] ?? {}; // missing if it is coming soon
  const needs = [min && (min === max ? `${min} players` : `${min}–${max} players`), unavailable];
  return [
    h('img', { className: 'art', src: g.icon, alt: '' }),
    h('span', { className: 'about' },
      h('b', {}, g.title),
      h('span', {}, g.tagline),
      h('span', { className: 'needs' }, needs.filter(Boolean).map(text => h('span', {}, text))),
    ),
  ];
}
