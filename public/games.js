// The games there are, and which one is picked. Each is public/games/<game>/client.js, and the style.css beside it,
// which only applies while that game is picked. See GameClient in kit.js for what client.js provides.

import { h } from './dom.js';
import { state } from './state.js';

const GAMES = ['coup', 'mahjong', 'bs']; // folders in public/games/, in the order the picker lists them

/** @type {Record<string, import('./kit.js').GameClient>} */
export const games = {}; // by id, once loaded
/** @type {Record<string, HTMLLinkElement>} */
const styles = {};

/** The one the host picked, if any. */
export const picked = () => games[state?.gameId];

/** Applies the picked game's stylesheet, or none. */
export function applyStyle() {
  for (const [id, link] of Object.entries(styles)) link.media = id === state?.gameId ? 'all' : 'not all';
}

/** Fetches a game's stylesheet without applying it, so that picking the game never shows it unstyled. */
const loadStyle = id => new Promise(done => {
  styles[id] = h('link', { rel: 'stylesheet', href: `games/${id}/style.css`, media: 'not all', onload: done, onerror: done });
  document.head.append(styles[id]);
});

async function load(id) {
  const { default: module } = await import(`./games/${id}/client.js`);
  if (!module.comingSoon) await loadStyle(id);
  return module;
}

export async function loadGames() {
  const modules = await Promise.all(GAMES.map(load));
  GAMES.forEach((id, i) => { games[id] = modules[i]; });
}
