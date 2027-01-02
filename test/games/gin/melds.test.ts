import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newDeck, rankOf, suitOf, type Card } from '../../../src/cards.ts';
import { meldsIn, pointsOf, split, splitAgainst } from '../../../src/games/gin/melds.ts';
import { cards, seeded, sorted } from './helpers.ts';

// --- A slow version that only knows what a meld is, and tries everything ---

const isSet = (meld: Card[]) => meld.length >= 3 && new Set(meld.map(rankOf)).size === 1;
const isRun = (meld: Card[]) => {
  const ranks = meld.map(rankOf).sort((a, b) => a - b);
  return meld.length >= 3 && new Set(meld.map(suitOf)).size === 1 && ranks.every((rank, i) => rank === ranks[0] + i);
};
const isMeld = (meld: Card[]) => isSet(meld) || isRun(meld);
const points = (hand: Card[]) => hand.reduce((sum, card) => sum + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 10, 10][card % 13], 0);

/** Every way to take melds out of a hand, as [melds, what is left], trying every group of cards. */
function everySplit(hand: Card[]): [Card[][], Card[]][] {
  const pick = (mask: number) => hand.filter((_, i) => mask & 1 << i);
  const melds: number[] = [];
  for (let mask = 1; mask < 1 << hand.length; mask++) if (isMeld(pick(mask))) melds.push(mask);
  const found: [Card[][], Card[]][] = [];
  const go = (used: number, from: number, taken: number[]) => {
    found.push([taken.map(pick), hand.filter((_, i) => !(used & 1 << i))]);
    for (let i = from; i < melds.length; i++) if (!(used & melds[i])) go(used | melds[i], i + 1, [...taken, melds[i]]);
  };
  go(0, 0, []);
  return found;
}

/** The least that can be left after laying these cards off in any order. */
function leastLeft(left: Card[], melds: Card[][], seen = new Map<string, number>()): number {
  const key = JSON.stringify([left, melds]);
  if (!seen.has(key)) {
    seen.set(key, Math.min(points(left), ...left.flatMap(card => melds.flatMap((meld, i) => isMeld([...meld, card])
      ? [leastLeft(left.filter(c => c !== card), melds.with(i, sorted([...meld, card])), seen)] : []))));
  }
  return seen.get(key)!;
}

/** Cards from a deck of only some ranks, so that melds overlap a lot. */
function deal(random: () => number, count: number, ranks: number) {
  const low = 1 + Math.floor(random() * (14 - ranks));
  return newDeck().filter(card => rankOf(card) >= low && rankOf(card) < low + ranks)
    .map(card => ({ card, at: random() })).sort((a, b) => a.at - b.at).slice(0, count).map(({ card }) => card);
}

test('an ace is 1 point and low, and face cards are 10', () => {
  assert.deepEqual(cards('Ac 2d 9h 10s Jc Qd Kh').map(pointsOf), [1, 2, 9, 10, 10, 10, 10]);
  assert.deepEqual(meldsIn(cards('Ac 2c 3c')), [cards('Ac 2c 3c')]);
  assert.deepEqual(meldsIn(cards('Qc Kc Ac')), []);
  assert.deepEqual(meldsIn(cards('Qc Kc Ad 2d')), []); // the next number, but another suit
  assert.deepEqual(meldsIn(cards('Kc Ad 2d 3d')), [cards('Ad 2d 3d')]);
});

test('a card is only in one meld, whichever way leaves the least', () => {
  const both = split(cards('7c 7d 7h 8h 9h 10h Kc Qd 2s 3s'));
  assert.deepEqual([both.melds, both.deadwood, both.points], [[cards('7c 7d 7h'), cards('8h 9h 10h')], cards('Kc Qd 2s 3s'), 25]);
  // Here they compete for the 7 of hearts.
  assert.deepEqual(split(cards('7c 7d 7h 8h 9h')).melds, [cards('7h 8h 9h')]);
  assert.deepEqual(split(cards('7c 7d 5h 6h 7h')).melds, [cards('7c 7d 7h')]);
});

test('equal splits prefer fewer cards in runs, then fewer melds, then the earliest cards', () => {
  assert.deepEqual(split(cards('4c 5c 6c 4d 5d 6d 4h 5h 6h Ks')).melds, [cards('4c 4d 4h'), cards('5c 5d 5h'), cards('6c 6d 6h')]);
  assert.deepEqual(split(cards('4c 5c 6c 7c 8c 9c Ad 3h 5s Ks')).melds, [cards('4c 5c 6c 7c 8c 9c')]);
  // The 5s can take the 5 from either run.
  assert.deepEqual(split(cards('4c 5c 6c 4d 5d 6d 5h 5s')).melds, [cards('4c 5c 6c'), cards('5d 5h 5s')]);
});

test('the fourth of a set and the ends of a run are laid off', () => {
  const laid = (hand: string, ...knocker: string[]) => {
    const s = splitAgainst(cards(hand), knocker.map(cards));
    return [sorted(s.layoffs.map(l => l.card)), s.points];
  };
  assert.deepEqual(laid('7s 2c 9d', '7c 7d 7h'), [cards('7s'), 11]);
  assert.deepEqual(laid('3h 4h 8h 9h Jh', '5h 6h 7h'), [cards('3h 4h 8h 9h'), 10]);
  assert.deepEqual(laid('Ac Kd 2h', 'Jc Qc Kc', 'Ad 2d 3d'), [[], 13]); // nothing goes round the corner
  // The 7 goes on the run so that the 8 can follow it
  assert.deepEqual(laid('7h 8h Ks', '7c 7d 7s', '4h 5h 6h'), [cards('7h 8h'), 10]);
});

test('melds are broken up when laying off leaves less', () => {
  // Keeping 4-5-6 leaves the other 4s. As a set of 4s, the 5 and 6 go on the run instead
  const s = splitAgainst(cards('4h 5h 6h 4c 4d Ks'), [cards('7h 8h 9h')]);
  assert.deepEqual([s.melds, sorted(s.layoffs.map(l => l.card)), s.points], [[cards('4c 4d 4h')], cards('5h 6h'), 10]);
  // A meld is kept whole when laying part of it off would leave the same
  assert.deepEqual(splitAgainst(cards('7s 8s 9s'), [cards('7c 7d 7h')]).layoffs, []);
});

test('random hands are split as well as trying everything can', () => {
  const random = seeded(1);
  for (let i = 0; i < 2000; i++) {
    const hand = deal(random, 10 + i % 2, [3, 4, 5, 7, 13][i % 5]);
    const s = split(hand);
    assert.ok(s.melds.every(isMeld));
    assert.deepEqual(sorted([...s.melds.flat(), ...s.deadwood]), sorted(hand));
    assert.equal(points(s.deadwood), s.points);
    const rate = (melds: Card[][], left: Card[]) => points(left) * 10_000 + melds.filter(isRun).flat().length * 100 + melds.length;
    assert.equal(rate(s.melds, s.deadwood), Math.min(...everySplit(hand).map(([melds, left]) => rate(melds, left))), String(hand));
    assert.deepEqual(split([...hand].reverse()), s); // the order you keep them in makes no difference
  }
});

test('random hands are laid off as well as trying everything can', () => {
  const random = seeded(2);
  let brokenUp = 0;
  for (let i = 0; i < 2000; i++) {
    const both = deal(random, 20, [5, 6, 8, 13][i % 4]);
    const [hand, other] = [both.slice(0, 10), both.slice(10)];
    const { melds: knocker } = split(other);
    const s = splitAgainst(hand, knocker);
    assert.deepEqual(sorted([...s.melds.flat(), ...s.layoffs.map(l => l.card), ...s.deadwood]), sorted(hand));
    assert.equal(points(s.deadwood), s.points);
    assert.ok(s.melds.every(isMeld));
    knocker.forEach((meld, m) => assert.ok(isMeld([...meld, ...s.layoffs.filter(l => l.meld === m).map(l => l.card)])));
    const ways = everySplit(hand);
    assert.equal(s.points, Math.min(...ways.map(([, left]) => leastLeft(left, knocker))), `${hand} against ${other}`);
    if (s.points < leastLeft(split(hand).deadwood, knocker)) brokenUp++;
  }
  assert.ok(brokenUp > 10); // so this has tried hands where their best melds alone aren't the best way to lay off
});
