// A standard deck, for any game that uses one. public/cards.js draws it and numbers it the same way.

/** 0-51, thirteen of each suit in a row: clubs, diamonds, hearts, spades. */
export type Card = number;

export const SUITS = ['clubs', 'diamonds', 'hearts', 'spades'] as const;
export type Suit = (typeof SUITS)[number];

/** In order, not shuffled. */
export const newDeck = (): Card[] => Array.from({ length: 52 }, (_, i) => i);

/** Moves come straight from the browser, so check their cards with this. */
export const isCard = (card: unknown): card is Card => Number.isInteger(card) && (card as number) >= 0 && (card as number) < 52;

export const suitOf = (card: Card): Suit => SUITS[Math.floor(card / 13)];

/** 1-13, where 1 is an ace and 11-13 are a jack, queen and king. Whether aces are high is up to the game. */
export const rankOf = (card: Card) => card % 13 + 1;
