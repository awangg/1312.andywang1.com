// What the server last sent, and ways to put it into words.

import { h } from './dom.js';

/**
 * The latest view from the server, or undefined outside a room. state.game is the game's own view, and
 * state.history is what the game keeps from one game to the next, if it keeps anything.
 * @type {any}
 */
export let state;
let clockEnds = 0; // when this decision times out, by this device's clock
let draw;

export function setState(next) {
  state = next;
  clockEnds = Date.now() + (next?.clock?.left ?? 0);
}

/** Draws the page again, after something changed that the server doesn't know about. */
export const render = () => draw();
export const renderWith = run => { draw = run; };

export const nameOf = (id, g = state.game) =>
  id === state.you ? 'You' : (g?.players ?? state.players).find(p => p.id === id)?.name ?? 'Someone';

// Event lines are lists of plain text and { text, id | role } parts, so names and roles can be colored.
// A role is a class name from the game's stylesheet.
export const who = (id, text = nameOf(id)) => ({ id, text });
export const verb = (id, plural, singular) => [who(id), ` ${id === state.you ? plural : singular}`];
export const plain = line => line.map(part => part.text ?? part).join('');
export const rich = line => line.map(part => part.text ? h('b', { className: part.role ?? playerColor(part.id) }, part.text) : part);
export const playerColor = id => `player-${state.game.players.findIndex(p => p.id === id)}`;

/** A bar that shrinks as time runs out. Redrawing it picks up where it was. */
export function clock() {
  if (!state.clock) return;
  const { total } = state.clock;
  const bar = h('span', { className: 'clock', ariaHidden: 'true' });
  bar.style.setProperty('--total', `${total}ms`);
  bar.style.setProperty('--gone', `${total - (clockEnds - Date.now())}ms`);
  return bar;
}
