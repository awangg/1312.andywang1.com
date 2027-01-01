// Mahjong, as players see it. See shell.js for what a game provides.
// Only its entry in the game picker and its phone screen exist so far. The rules and the table are still to come.

import { h } from '../../shell.js';

const tile = name => h('img', { src: `assets/mahjong/${name}.svg`, alt: '' });

/** A table of tiles can't be read at this size, so phones get this instead. */
const phone = () => h('section', { className: 'notice' },
  h('div', { className: 'tiles' }, ['east', 'hong_zhong', 'wan-1'].map(tile)),
  h('h2', {}, 'Mahjong needs a bigger screen'),
  h('p', {}, 'There are too many tiles to fit on a phone. Play on a tablet or a computer.'),
);

export default {
  title: 'Mahjong',
  tagline: 'Draw and discard tiles to build a winning hand.',
  icon: 'assets/mahjong/hong_zhong.svg',
  minPlayers: 3,
  maxPlayers: 4,
  largeScreen: true,
  comingSoon: true,
  phone,
};
