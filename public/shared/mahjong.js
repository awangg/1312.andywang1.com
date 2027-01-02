// The facts of Mahjong that both the server and the browser need.

/**
 * 0-135, four copies of each kind in a row.
 * @typedef {number} Tile
 */
/**
 * 0-33: dots 1-9, bamboo 1-9, characters 1-9, east, south, west, north, zhong, fa, bai.
 * @typedef {number} Kind
 */

export const HONORS = 27; // the first honor

/** @type {(tile: Tile) => Kind} */
export const kindOf = tile => Math.floor(tile / 4);

/**
 * 0 dots, 1 bamboo, 2 characters, 3 honors.
 * @type {(kind: Kind) => number}
 */
export const suitOf = kind => Math.floor(kind / 9);

/**
 * What the host can turn on and off. RULES.md says what each one changes.
 * @typedef {{ wilds: boolean, specialHands: boolean, gang: boolean, anyPair: boolean }} Rules
 */

/** @type {Rules} */
export const SIMPLE = { wilds: false, specialHands: false, gang: false, anyPair: true };
/** @type {Rules} */
export const FULL = { wilds: true, specialHands: true, gang: true, anyPair: false };
