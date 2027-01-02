// How playing cards are numbered, for the server and the browser. See src/cards.ts and public/cards.js for the rest.

/**
 * 0-51, thirteen of each suit in a row.
 * @typedef {number} Card
 */

export const SUITS = /** @type {const} */ (['clubs', 'diamonds', 'hearts', 'spades']);
/** @typedef {(typeof SUITS)[number]} Suit */

/** @type {(card: Card) => Suit} */
export const suitOf = card => SUITS[Math.floor(card / 13)];

/**
 * 1-13, where 1 is an ace and 11-13 are a jack, queen and king. Whether aces are high is up to the game.
 * @type {(card: Card) => number}
 */
export const rankOf = card => card % 13 + 1;
