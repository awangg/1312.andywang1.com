// What the tiles are called and how they look. See shared/mahjong.js for how they are numbered.

import { h } from '../../kit.js';
import { HONORS, kindOf, suitOf } from '../../shared/mahjong.js';

const SUITS = ['discs', 'sticks', 'wan'];
const HONOR_NAMES = [
  ['east', 'east wind'], ['south', 'south wind'], ['west', 'west wind'], ['north', 'north wind'],
  ['hong_zhong', 'hong zhong'], ['fa_cai', 'fa cai'], ['bai_ban', 'bai ban'],
];

const file = kind => HONOR_NAMES[kind - HONORS]?.[0] ?? `${SUITS[suitOf(kind)]}-${kind % 9 + 1}`;
export const kindName = kind => HONOR_NAMES[kind - HONORS]?.[1] ?? `${kind % 9 + 1} of ${SUITS[suitOf(kind)]}`;

const COLORS = { 中: 'mj-zhong', 發: 'mj-fa' };
/** Text with 中 and 發 in the colors of their tiles. */
export const colored = text => text.split(/([中發])/).map(part => COLORS[part] ? h('span', { className: COLORS[part] }, part) : part);

/** A tile's name to show in a line of text, such as 9 and the sign for wan, or 東. */
export const shortName = kind => h('span', { className: 'mj-name', role: 'img', ariaLabel: kindName(kind) },
  kind >= HONORS ? colored('東南西北中發白'[kind - HONORS]) : [kind % 9 + 1, h('img', { src: `assets/mahjong/${['disc', 'stick', 'wan'][suitOf(kind)]}.svg`, alt: '' })]);

export const faceOf = (kind, props) =>
  h('img', { src: `assets/mahjong/${file(kind)}.svg`, alt: kindName(kind), draggable: false, ...props, className: `mj-tile ${props?.className ?? ''}` });
export const face = (tile, props) => faceOf(kindOf(tile), props);

const PIPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }; // in a 3 by 3 grid
export const die = (n, chosen) => h('span', { className: `mj-die ${chosen ? 'chosen' : ''}`, role: 'img', ariaLabel: `${n}${chosen ? ', picked' : ''}` },
  Array.from({ length: 9 }, (_, i) => h('i', { className: PIPS[n].includes(i) ? 'on' : '' })));
