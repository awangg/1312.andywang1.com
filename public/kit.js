// Everything a game can use from the site. Games import this, and nothing else outside their own folder but cards.js.

export { move } from './connection.js';
export { button, h, tip } from './dom.js';
export { clock, nameOf, plain, playerColor, render, rich, state, verb, who } from './state.js';

/**
 * Text with names in it: plain strings, and { text, id | role } parts. See `who` in state.js.
 * @typedef {(string | { text: string, id?: string, role?: string })[]} Line
 */

/**
 * The default export of public/games/<game>/client.js. Here `game` is the server's view of the game, state.game.
 * Its players must each have an id and a name. Screens are always at least 44rem by 30rem: style.css covers the
 * site with a message on anything smaller.
 *
 * @typedef {object} GameClient
 * @property {string} title
 * @property {string} tagline shown in the game picker, like icon
 * @property {string} icon
 * @property {string} leaveWarning what leaving mid-game costs you
 * @property {string} [again] the button that starts the next game, if not "Play again"
 * @property {{ id: string, label: string, info: string }[]} [settings] the host's switches, if the server has any. `info` is a line about it
 * @property {{ label: string, settings: Record<string, boolean> }[]} [presets] each with a value for every setting
 * @property {boolean} [comingSoon] true to list it without letting anyone choose it. It then needs only a title, tagline and icon
 * @property {(game: any) => boolean} isOver
 * @property {(before: any, next: any) => void} update called before each draw, when `state` is already `next`. `before` may be undefined
 * @property {() => void} reset you left the game or the room, so forget anything kept about it
 * @property {(game: any) => Line} headline what is happening now
 * @property {(game: any, next?: any[]) => any} table the elements to draw during and after a game. Once it is over, `next` is who is here and the buttons to play again, to put somewhere
 * @property {() => any[]} help the elements of the rules
 */
