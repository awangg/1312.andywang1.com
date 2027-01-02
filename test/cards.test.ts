import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { isCard, newDeck, rankOf, suitOf, SUITS } from '../src/cards.ts';

test('a deck has every rank of every suit once, and a picture of each', () => {
  const names = newDeck().map(card => `${suitOf(card)}-${rankOf(card)}`);
  const expected = SUITS.flatMap(suit => Array.from({ length: 13 }, (_, i) => `${suit}-${i + 1}`));
  assert.deepEqual(names, expected);
  for (const name of [...names, 'back-red', 'back-blue']) {
    assert.ok(existsSync(new URL(`../public/assets/cards/${name}.svg`, import.meta.url)), name);
  }
});

test('only whole numbers from 0 to 51 are cards', () => {
  assert.ok(newDeck().every(isCard));
  for (const card of [-1, 52, 1.5, NaN, '3', null, undefined, [3]]) assert.ok(!isCard(card));
});
