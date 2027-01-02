import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card } from '../../../src/cards.ts';
import { apply, leave, newGame, options, timeOut, type Move, type Result, type State } from '../../../src/games/gin/engine.ts';
import { gin } from '../../../src/games/gin/index.ts';
import { cards, everyCard, game } from './helpers.ts';

const pass: Move = { type: 'pass' };
const take: Move = { type: 'take' };
const draw: Move = { type: 'draw' };
const discard = (card: string): Move => ({ type: 'discard', card: cards(card)[0] });
const knock = (card: string): Move => ({ type: 'knock', card: cards(card)[0] });
const play = (s: State, ...moves: [id: string, move: Move][]) => moves.reduce((s, [id, move]) => apply(s, id, move), s);
const current = (s: State) => s.players[s.turn].id;
const handOf = (s: State, id: string) => s.players.find(p => p.id === id)!.hand;
const other = (id: string) => id === 'a' ? 'b' : 'a';
function resultOf<T extends Result['type']>(s: State, type: T) {
  assert.ok(s.phase.name === 'over');
  assert.equal(s.phase.result.type, type);
  return s.phase.result as Extract<Result, { type: 'knock' | 'gin' | 'undercut' }>;
}

const READY = '4c 5c 6c 9d 9h 9s Ad 2d 2s 5h'; // two melds and 10 deadwood
const JUNK = 'Ac Jc 7d Jd 2h 4h Kh 3s 8s Qs'; // 65 deadwood, and nothing to lay off on those

/** What happens when a knocks with READY. */
const knockOn = (b: string, totals?: [number, number]) =>
  play(game(READY, b, { next: 'Ks', totals }), ['a', draw], ['a', knock('Ks')]);

test('the deal gives 10 cards each, turns one up, and the non-dealer starts', () => {
  const s = newGame(['a', 'b']);
  assert.deepEqual([...s.players.map(p => p.hand.length), s.discards.length, s.stock.length], [10, 10, 1, 31]);
  assert.equal(new Set(everyCard(s)).size, 52);
  assert.equal(s.turn, 1 - s.dealer);
  assert.equal(new Set(Array.from({ length: 50 }, () => newGame(['a', 'b']).dealer)).size, 2);
  assert.throws(() => newGame(['a']), /2 players/);
  assert.throws(() => newGame(['a', 'b', 'c']), /2 players/);
  assert.throws(() => newGame(['a', 'a']), /unique/);
});

test('the non-dealer may take the upcard, then the dealer, and then the non-dealer draws', () => {
  const s = newGame(['a', 'b']);
  const [first, dealer] = [current(s), other(current(s))];
  const [up] = s.discards;
  assert.throws(() => apply(s, dealer, take), /not your turn/);
  assert.throws(() => apply(s, first, draw), /Take the card or pass/);

  const taken = apply(s, first, take);
  assert.ok(handOf(taken, first).includes(up));
  assert.deepEqual([taken.discards, taken.phase], [[], { name: 'discard', card: up, from: 'discards' }]);

  const passed = apply(s, first, pass);
  assert.deepEqual([current(passed), passed.phase.name], [dealer, 'upcard']);
  const byDealer = apply(passed, dealer, take);
  const after = apply(byDealer, dealer, { type: 'discard', card: handOf(s, dealer)[0] });
  assert.deepEqual([current(after), after.phase.name], [first, 'draw']);

  const both = apply(passed, dealer, pass);
  assert.equal(current(both), first);
  assert.deepEqual(both.phase, { name: 'discard', card: s.stock.at(-1), from: 'stock' });
  assert.deepEqual([both.discards, handOf(both, first).length, both.stock.length], [[up], 11, 30]);
});

test('a turn is drawing or taking the top discard, then discarding one', () => {
  const s = game(READY, JUNK, { discard: '3h 10h', next: '10s' });
  assert.throws(() => apply(s, 'a', pass), /Draw a card/);
  assert.throws(() => apply(s, 'a', discard('Ad')), /Draw a card/);
  assert.throws(() => apply(s, 'b', draw), /not your turn/);
  assert.throws(() => apply(s, 'c', draw), /not in this game/);

  const drawn = apply(s, 'a', draw);
  assert.ok(handOf(drawn, 'a').includes(cards('10s')[0]));
  assert.throws(() => apply(drawn, 'a', draw), /Choose a card/);
  assert.throws(() => apply(drawn, 'a', take), /Choose a card/);
  for (const card of [cards('Jc')[0], undefined, null, '3', -1, 99, [0], {}]) {
    assert.throws(() => apply(drawn, 'a', { type: 'discard', card: card as Card }), /from your hand/);
  }
  const back = apply(drawn, 'a', discard('10s'));
  assert.deepEqual([current(back), back.phase.name, back.discards.at(-1)], ['b', 'draw', cards('10s')[0]]);
});

test('the card just taken from the discard pile cannot be discarded until a later turn', () => {
  const s = game(READY, JUNK, { discard: '3h 10h' });
  const taken = apply(s, 'a', take);
  assert.deepEqual([handOf(taken, 'a').at(-1), taken.discards.at(-1)], cards('10h 3h'));
  assert.throws(() => apply(taken, 'a', discard('10h')), /just took/);
  assert.throws(() => apply(taken, 'a', knock('10h')), /just took/);
  assert.ok(options(taken).every(o => o.card !== cards('10h')[0]));
  const later = play(taken, ['a', discard('Ad')], ['b', draw], ['b', discard('Jc')], ['a', draw], ['a', discard('10h')]);
  assert.equal(later.discards.at(-1), cards('10h')[0]);
});

test('a move leaves the state before it as it was', () => {
  const s = game(READY, JUNK, { next: 'Ks' });
  const drawn = apply(s, 'a', draw);
  const copies = structuredClone([s, drawn]);
  apply(drawn, 'a', knock('Ks'));
  timeOut(s);
  leave(s, 'a');
  assert.deepEqual([s, drawn], copies);
});

test('knocking needs 10 or less deadwood after the discard, and is up to you', () => {
  const drawn = apply(game(READY, JUNK, { next: 'Ks' }), 'a', draw);
  assert.throws(() => apply(drawn, 'a', knock('5h')), /10 or less/); // leaves the king
  assert.equal(apply(drawn, 'a', discard('Ks')).phase.name, 'draw');
  assert.equal(resultOf(apply(drawn, 'a', knock('Ks')), 'knock').knocker, 'a');
  const eleven = apply(game(READY.replace('Ad', '3d'), JUNK.replace('3s', '4s'), { next: 'Ks' }), 'a', draw);
  assert.throws(() => apply(eleven, 'a', knock('Ks')), /10 or less/);
  assert.deepEqual([options(drawn)[0].card, options(drawn)[0].points], [cards('Ks')[0], 10]);
  assert.throws(() => apply(game(READY, JUNK), 'a', knock('5h')), /Draw a card/); // not before drawing
});

test('a knock scores the difference in deadwood', () => {
  const r = resultOf(knockOn(JUNK), 'knock');
  assert.deepEqual([r.winner, r.points, r.hands.map(h => h.points)], ['a', 55, [10, 65]]);
});

test('the other hand is melded and laid off in the way that leaves the least', () => {
  // Three 7s, leaving the 8, is better than 7-8-9 or laying all of those off.
  const over = knockOn('3c 7c 8c 9c 7d 7s Kh Qs Jd 2h');
  const r = resultOf(over, 'knock');
  const [three, nine] = cards('3c 9c');
  assert.deepEqual(r.hands[1].melds, [cards('7c 7d 7s')]);
  assert.deepEqual(r.hands[1].layoffs, [{ card: three, meld: 0 }, { card: nine, meld: 1 }]);
  assert.deepEqual([r.hands[1].points, r.points], [40, 30]);
  assert.deepEqual(r.hands[0].layoffs, []);
  assert.equal(new Set(everyCard(over)).size, 52);
});

test('equal or lower deadwood undercuts for 25 plus the difference', () => {
  const melds = '9c 10c Jc Qc Kc 7d 7h 7s ';
  const lower = resultOf(knockOn(melds + '3c As'), 'undercut'); // the 3 is laid off
  assert.deepEqual([lower.winner, lower.knocker, lower.points], ['b', 'a', 34]);
  const equal = resultOf(knockOn(melds + '3c 10h'), 'undercut');
  assert.deepEqual([equal.winner, equal.points], ['b', 25]);
  const higher = resultOf(knockOn(melds + '10h As'), 'knock');
  assert.deepEqual([higher.winner, higher.points], ['a', 1]);
});

test('gin scores 25 plus the deadwood, with nothing laid off and no undercut', () => {
  const GIN = '4c 5c 6c 7c 9d 9h 9s Kd Kh Ks';
  const r = resultOf(play(game(GIN, '3c 8c 9c Kc 2h 4h 6h 8s 10s Qs', { next: '2d' }), ['a', draw], ['a', knock('2d')]), 'gin');
  assert.deepEqual([r.winner, r.points, r.hands.map(h => h.points), r.hands[1].layoffs], ['a', 95, [0, 70], []]);
  const clean = game(GIN, '10c Jc Qc 7d 7h 7s Ah 2h 3h 4h', { next: '8c' });
  const eleven = play(clean, ['a', draw]); // every card melded, which earns nothing more
  const both = resultOf(apply(eleven, 'a', knock('8c')), 'gin');
  assert.deepEqual([both.winner, both.points], ['a', 25]);
});

test('the hand is drawn once two cards are left in the stock, unless the last player knocks', () => {
  const s = game(READY, JUNK, { next: 'Ks', stock: 3, totals: [20, 30] });
  const last = apply(s, 'a', draw);
  const drawn = apply(last, 'a', discard('Ks'));
  resultOf(drawn, 'drawn');
  assert.deepEqual([drawn.stock.length, drawn.match.totals], [2, { a: 20, b: 30 }]);
  resultOf(apply(last, 'a', knock('Ks')), 'knock');
  resultOf(timeOut(s), 'drawn');
  // With more than two left, or none drawn, it goes on.
  assert.equal(play(game(READY, JUNK, { next: 'Ks', stock: 4 }), ['a', draw], ['a', discard('Ks')]).phase.name, 'draw');
  assert.equal(play(s, ['a', take], ['a', discard('5h')]).phase.name, 'draw');
});

test('the loser deals next, and the same dealer after a drawn hand', () => {
  const dealer = (s: State, ids = ['a', 'b']) => { const n = newGame(ids, s); return n.players[n.dealer].id; };
  assert.equal(dealer(knockOn(JUNK)), 'b');
  assert.equal(dealer({ ...knockOn(JUNK), dealer: 0 }, ['b', 'a']), 'b');
  assert.equal(dealer(knockOn('9c 10c Jc Qc Kc 7d 7h 7s 3c As')), 'a');
  const drawn = play(game(READY, JUNK, { next: 'Ks', stock: 3 }), ['a', draw], ['a', discard('Ks')]);
  assert.equal(dealer(drawn), 'b');
  assert.equal(dealer({ ...drawn, dealer: 0 }, ['b', 'a']), 'a');
});

test('totals carry over until someone reaches 100, and then a new match starts', () => {
  const first = knockOn(JUNK);
  assert.deepEqual(first.match, { hands: [{ type: 'knock', winner: 'a', points: 55 }], totals: { a: 55, b: 0 } });
  const second = newGame(['a', 'b'], first);
  assert.equal(gin.history!(second), gin.history!(first)); // so it isn't sent again
  const short = knockOn(JUNK, [44, 90]);
  assert.deepEqual([short.match.totals.a, short.match.winner], [99, undefined]);

  const won = knockOn(JUNK, [45, 90]);
  assert.deepEqual([won.match.totals, won.match.winner], [{ a: 100, b: 90 }, 'a']);
  const next = newGame(['a', 'b'], won);
  assert.deepEqual(next.match, { hands: [], totals: { a: 0, b: 0 } });
  assert.equal(next.players[next.dealer].id, 'b');
});

test('totals start over if the players are not the same', () => {
  const over = knockOn(JUNK);
  const next = newGame(['a', 'c'], over);
  assert.deepEqual(next.match, { hands: [], totals: { a: 0, c: 0 } });
  const dealers = Array.from({ length: 50 }, () => newGame(['a', 'c'], over).dealer);
  assert.equal(new Set(dealers).size, 2);
  assert.deepEqual(newGame(['b', 'a'], over).match, over.match); // the same two in another order
});

test('timing out passes, or draws and discards that card, and never knocks', () => {
  const s = newGame(['a', 'b']);
  const first = current(s);
  const once = timeOut(s);
  assert.deepEqual([current(once), once.phase.name], [other(first), 'upcard']);
  const twice = timeOut(once);
  assert.deepEqual([current(twice), twice.phase.name], [first, 'discard']);

  const ready = game(READY, JUNK, { discard: '10h', next: 'Ks' });
  for (const from of [ready, apply(ready, 'a', draw)]) {
    const after = timeOut(from);
    assert.deepEqual([handOf(after, 'a'), after.discards.at(-1)], [cards(READY), cards('Ks')[0]]);
    assert.deepEqual([current(after), after.phase.name], ['b', 'draw']);
  }
  // The 10 can't go back, so the 5 is the most that can be saved.
  assert.equal(timeOut(apply(ready, 'a', take)).discards.at(-1), cards('5h')[0]);
  const over = knockOn(JUNK);
  assert.equal(timeOut(over), over);
});

test('leaving gives the other player the hand, but no points', () => {
  for (const s of [newGame(['a', 'b']), game(READY, JUNK), apply(game(READY, JUNK), 'a', draw)]) {
    for (const id of ['a', 'b']) {
      const over = leave(s, id);
      assert.equal(resultOf(over, 'left' as 'knock').winner, other(id));
      assert.deepEqual([over.match.totals, over.match.winner], [{ a: 0, b: 0 }, undefined]);
    }
  }
  const over = knockOn(JUNK);
  assert.equal(leave(over, 'a'), over);
  assert.throws(() => apply(over, 'b', draw), /hand is over/);
});

test('each player sees only their own hand, and not what the other drew', () => {
  const view = (s: State, id: string) => gin.view(s, id, id => id.toUpperCase()) as any;
  const s = game(READY, JUNK, { discard: '10h', next: 'Ks' });
  const drawn = apply(s, 'a', draw);
  const [mine, theirs] = [view(drawn, 'a'), view(drawn, 'b')];
  assert.deepEqual(mine.players[0].hand, handOf(drawn, 'a'));
  assert.deepEqual([mine.phase.card, mine.options.length], [cards('Ks')[0], 11]);
  assert.deepEqual(theirs.players[0], { id: 'a', name: 'A', count: 11 });
  assert.deepEqual(theirs.phase, { name: 'discard', from: 'stock' });
  assert.deepEqual([theirs.events, theirs.options], [[{ type: 'draw', player: 'a' }], undefined]);
  assert.equal(typeof theirs.stock, 'number');
  assert.deepEqual(view(drawn, 'someone else').players.map((p: any) => p.hand), [undefined, undefined]);

  assert.deepEqual(view(apply(s, 'a', take), 'b').phase, { name: 'discard', card: cards('10h')[0], from: 'discards' });
  assert.equal(view(knockOn(JUNK), 'b').phase.result.hands.length, 2); // both are shown at the end
});
