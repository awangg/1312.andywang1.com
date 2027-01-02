import { newDeck, type Card } from '../../../src/cards.ts';
import type { State } from '../../../src/games/gin/engine.ts';

/** Cards written like 'Ac 10d Kh'. */
export const cards = (text: string): Card[] => text.split(' ').filter(Boolean).map(name => {
  const rank = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].indexOf(name.slice(0, -1));
  const suit = 'cdhs'.indexOf(name.at(-1)!);
  if (rank < 0 || suit < 0) throw new Error(`No such card: ${name}`);
  return suit * 13 + rank;
});

export const sorted = (hand: Card[]) => [...hand].sort((a, b) => a - b);

/** The same numbers every time for the same seed (mulberry32). */
export function seeded(seed: number) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}

interface Setup {
  discard?: string; // the top of the pile
  next?: string; // what will be drawn first
  stock?: number; // cards left
  totals?: [number, number];
}

/** A hand in play between a and b, with b dealing and a about to draw. Unused cards are in the stock. */
export function game(a: string, b: string, { discard = '', next = '', stock, totals = [0, 0] }: Setup = {}): State {
  const hands = [cards(a), cards(b)];
  const first = cards(next);
  const pile = cards(discard);
  const used = new Set([...hands.flat(), ...first, ...pile]);
  const rest = newDeck().filter(card => !used.has(card));
  const buried = pile.length ? 0 : 1; // the pile is never empty
  const under = rest.splice(0, stock === undefined ? buried : rest.length + first.length - stock);
  return {
    players: [{ id: 'a', hand: hands[0] }, { id: 'b', hand: hands[1] }],
    dealer: 1,
    turn: 0,
    stock: [...rest, ...first.reverse()],
    discards: [...under, ...pile],
    phase: { name: 'draw' },
    events: [],
    match: { hands: [], totals: { a: totals[0], b: totals[1] } },
  };
}

/** All 52, wherever they are. */
export const everyCard = (s: State) => sorted([...s.stock, ...s.discards, ...s.players.flatMap(p => p.hand)]);
