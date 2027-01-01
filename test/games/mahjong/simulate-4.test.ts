import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulate } from './simulate.ts';

test('random hands with 4 players keep every tile, hide secrets, end and balance', t => {
  const ended = simulate(['a', 'b', 'c', 'd'], 250, 4);
  t.diagnostic(JSON.stringify(ended));
  assert.ok(ended.won && ended.exhausted && ended.gangDraw);
});
