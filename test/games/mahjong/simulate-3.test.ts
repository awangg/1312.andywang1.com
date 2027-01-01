import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulate } from './simulate.ts';

test('random hands with 3 players keep every tile, hide secrets, end and balance', t => {
  const ended = simulate(['a', 'b', 'c'], 250, 3);
  t.diagnostic(JSON.stringify(ended));
  assert.ok(ended.won && ended.exhausted && ended.gangDraw);
});
