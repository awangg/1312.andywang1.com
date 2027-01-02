// A standard deck, for any game that uses one. public/cards.js draws it.

import type { Card } from '../public/shared/cards.js';

export { SUITS, rankOf, suitOf, type Card, type Suit } from '../public/shared/cards.js';

/** In order, not shuffled. */
export const newDeck = (): Card[] => Array.from({ length: 52 }, (_, i) => i);

/** Moves come straight from the browser, so check their cards with this. */
export const isCard = (card: unknown): card is Card => Number.isInteger(card) && (card as number) >= 0 && (card as number) < 52;
