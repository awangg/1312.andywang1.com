// Playing cards, for any game that uses them. They are numbered 0-51 as in src/cards.ts.
// The pictures are assets/cards/<suit>-<rank>.svg and back-<color>.svg. Clubs are green and diamonds are blue.
// The fronts are recolored from Dmitry Fomin's "English pattern playing cards deck" on Wikimedia Commons (CC0).

import { h } from './shell.js';

const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'];
const NAMES = { 1: 'ace', 11: 'jack', 12: 'queen', 13: 'king' };

export const suitOf = card => SUITS[Math.floor(card / 13)];
/** 1-13, where 1 is an ace and 11-13 are a jack, queen and king. */
export const rankOf = card => card % 13 + 1;

export const rankName = rank => NAMES[rank] ?? String(rank);
export const cardName = card => `${rankName(rankOf(card))} of ${suitOf(card)}`;

const picture = (file, alt, props) =>
  h('img', { src: `assets/cards/${file}.svg`, alt, draggable: false, ...props, className: `playing-card ${props?.className ?? ''}` });

export const face = (card, props) => picture(`${suitOf(card)}-${rankOf(card)}`, cardName(card), props);
/** `color` is red or blue. */
export const back = (color = 'red', props) => picture(`back-${color}`, 'face-down card', props);
