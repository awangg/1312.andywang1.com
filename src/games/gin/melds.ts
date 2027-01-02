import { rankOf, type Card } from '../../cards.ts';

// Finds the best way to split a hand into melds and deadwood. The rules are in RULES.md.

/** A hand split up, with `points` being what its deadwood comes to. */
export interface Split {
  melds: Card[][]; // each from low to high
  deadwood: Card[];
  points: number;
}

export interface Layoff {
  card: Card;
  meld: number; // index into the knocker's melds
}

export const pointsOf = (card: Card) => Math.min(rankOf(card), 10);
export const total = (cards: Card[]) => cards.reduce((sum, card) => sum + pointsOf(card), 0);

const isRun = (meld: Card[]) => meld[1] === meld[0] + 1;
/** Cards are numbered along each suit, so the next card up is one more, unless this is a king. */
const up = (card: Card) => rankOf(card) < 13 ? card + 1 : undefined;
const down = (card: Card) => rankOf(card) > 1 ? card - 1 : undefined;

/** Every set and run in a hand, including those inside longer ones. */
export function meldsIn(hand: Card[]): Card[][] {
  const cards = [...hand].sort((a, b) => a - b);
  const melds: Card[][] = [];
  for (const first of cards) {
    const run = [first];
    for (let card = up(first); card !== undefined && cards.includes(card); card = up(card)) {
      run.push(card);
      if (run.length >= 3) melds.push([...run]);
    }
  }
  for (let rank = 1; rank <= 13; rank++) {
    const same = cards.filter(card => rankOf(card) === rank);
    if (same.length >= 3) melds.push(same);
    if (same.length === 4) melds.push(...same.map(out => same.filter(card => card !== out)));
  }
  return melds.sort((a, b) => a[0] - b[0]);
}

/** Every choice of melds that don't share a card, including none. */
const choices = (melds: Card[][]): Card[][][] =>
  [[], ...melds.flatMap((meld, i) =>
    choices(melds.slice(i + 1).filter(other => !other.some(card => meld.includes(card)))).map(rest => [meld, ...rest]))];

/** Of equally good splits: the fewest cards in runs, then the fewest melds, then the earliest cards in the deck's order. */
const tieBreak = ({ melds }: Split) => [melds.filter(isRun).flat().length, melds.length, ...melds.flat()];

/** The item with the lowest key, comparing keys number by number. */
function lowest<T>(items: T[], keyOf: (item: T) => number[]): T {
  const keyed = items.map(item => ({ item, key: keyOf(item) }));
  return keyed.reduce((best, next) => {
    const i = next.key.findIndex((n, i) => n !== best.key[i]);
    return i >= 0 && next.key[i] < best.key[i] ? next : best;
  }).item;
}

function splits(hand: Card[]): Split[] {
  return choices(meldsIn(hand)).map(melds => {
    const used = new Set(melds.flat());
    const deadwood = hand.filter(card => !used.has(card)).sort((a, b) => a - b);
    return { melds, deadwood, points: total(deadwood) };
  });
}

/** The split with the least deadwood. */
export const split = (hand: Card[]): Split => lowest(splits(hand), s => [s.points, ...tieBreak(s)]);

/** The split with the least deadwood once all that can be is laid off on the knocker's melds. */
export function splitAgainst(hand: Card[], knocker: Card[][]): Split & { layoffs: Layoff[] } {
  const all = splits(hand).map(({ melds, deadwood }) => {
    const layoffs = layOff(deadwood, knocker);
    const left = deadwood.filter(card => !layoffs.some(l => l.card === card));
    return { melds, layoffs, deadwood: left, points: total(left) };
  });
  return lowest(all, s => [s.points, s.layoffs.length, ...tieBreak(s)]);
}

/**
 * Lays off as many of these cards as possible. Runs go first: a card that fits both a run and a set
 * may make room for another on the run, but nothing else could go on the set.
 */
function layOff(cards: Card[], melds: Card[][]): Layoff[] {
  const layoffs: Layoff[] = [];
  const lay = (card: Card | undefined, meld: number) => {
    if (card === undefined || !cards.includes(card) || layoffs.some(l => l.card === card)) return false;
    layoffs.push({ card, meld });
    return true;
  };
  melds.forEach((meld, i) => {
    if (!isRun(meld)) return;
    for (let card = down(meld[0]); lay(card, i);) card = down(card!);
    for (let card = up(meld.at(-1)!); lay(card, i);) card = up(card!);
  });
  melds.forEach((meld, i) => {
    if (!isRun(meld)) for (const card of cards) if (rankOf(card) === rankOf(meld[0])) lay(card, i);
  });
  return layoffs;
}
