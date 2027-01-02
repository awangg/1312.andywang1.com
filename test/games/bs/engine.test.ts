import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newDeck, rankOf, type Card } from '../../../src/cards.ts';
import { apply, leave, newGame, timeOut, type Move, type State } from '../../../src/games/bs/engine.ts';
import { bs } from '../../../src/games/bs/index.ts';

/** A game on a's turn with the given hands; every other card is in the pile. */
function game(hands: Record<string, Card[]>, rank = 1): State {
  const held = Object.values(hands).flat();
  const players = Object.entries(hands).map(([id, hand]) => ({ id, hand, gone: false }));
  return { players, pile: newDeck().filter(c => !held.includes(c)), turn: 0, rank, plays: 0, phase: { name: 'play' }, events: [], moves: 0 };
}

const play = (...cards: Card[]): Move => ({ type: 'play', cards });
const pass = (s: State, ...ids: string[]) => ids.reduce((s, id) => apply(s, id, { type: 'pass', play: s.plays }), s);
const call = (s: State, id: string) => apply(s, id, { type: 'call', play: s.plays });
const hand = (s: State, id: string) => s.players.find(p => p.id === id)!.hand;
const turn = (s: State) => s.players[s.turn].id;
const view = (s: State, id: string) => bs.view(s, id, id => id.toUpperCase());

const ALL = newDeck();
function checkCards(s: State) {
  const cards = [...s.pile, ...s.players.flatMap(p => p.hand), ...s.phase.name === 'claim' ? s.phase.cards : []];
  assert.deepEqual(cards.sort((a, b) => a - b), ALL);
}

// Aces are 0, 13, 26 and 39, twos are 1, 14, 27 and 40, and so on.
const start = () => game({ a: [0, 13, 5], b: [1, 2, 3], c: [14, 15, 16] });

test('new games deal the whole deck as evenly as possible', () => {
  for (let n = 2; n <= 4; n++) {
    const s = newGame(['a', 'b', 'c', 'd'].slice(0, n));
    checkCards(s);
    const sizes = s.players.map(p => p.hand.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
    assert.equal(sizes[s.turn], Math.max(...sizes), 'the starter gets an extra card first');
    assert.deepEqual([s.rank, s.pile, s.phase], [1, [], { name: 'play' }]);
  }
});

test('anyone can start', () => {
  const starters = [0, .4, .9].map(r => newGame(['a', 'b', 'c'], () => r).turn);
  assert.deepEqual(starters, [0, 1, 2]);
});

test('moves do not change their input', () => {
  const s = start();
  const claim = apply(s, 'a', play(0));
  for (const [state, run] of [
    [s, () => apply(s, 'a', play(0))], [claim, () => call(claim, 'b')], [claim, () => pass(claim, 'b')],
    [claim, () => leave(claim, 'a')], [s, () => timeOut(s)], [claim, () => timeOut(claim)],
  ] as const) {
    const before = structuredClone(state);
    run();
    assert.deepEqual(state, before);
  }
});

test('only the player whose turn it is can play, and only 1-4 cards of their own', () => {
  const s = start();
  assert.throws(() => apply(s, 'b', play(1)), /not your turn/);
  assert.throws(() => apply(s, 'z', play(1)), /not in this game/);
  for (const cards of [[], [0, 13, 5, 1, 2], undefined, null, 'a', { length: 1 }]) {
    assert.throws(() => apply(s, 'a', { type: 'play', cards } as Move), /1-4 cards/);
  }
  for (const cards of [[1], [0, 0], ['0'], [0.5], [null], [-1], [52], [[0]]]) {
    assert.throws(() => apply(s, 'a', { type: 'play', cards } as Move), /from your hand/);
  }
  assert.throws(() => apply(s, 'a', {} as Move), /Play cards, pass or call/);
  assert.throws(() => apply(s, 'a', { type: 'forfeit' } as unknown as Move), /Play cards, pass or call/);
  const claim = apply(s, 'a', play(0));
  assert.throws(() => apply(claim, 'a', play(13)), /not your turn/, 'not twice');
  assert.throws(() => apply(claim, 'b', play(1)), /not your turn/, 'not before the claim is settled');
});

test('the rank comes from the turn, not the player', () => {
  const s = apply(start(), 'a', { type: 'play', cards: [5], rank: 6 } as Move);
  assert.equal(s.rank, 1);
});

test('once everyone else passes, the cards join the pile and the next player has the next rank', () => {
  const before = start();
  let s = apply(before, 'a', play(0, 5));
  assert.deepEqual(hand(s, 'a'), [13]);
  s = pass(s, 'c');
  assert.equal(s.phase.name, 'claim');
  s = pass(s, 'b');
  assert.deepEqual([s.phase.name, turn(s), s.rank, s.pile.length], ['play', 'b', 2, before.pile.length + 2]);
  assert.deepEqual(s.events, [{ type: 'unchallenged' }]);
  checkCards(s);
});

test('ranks go from kings back to aces', () => {
  const s = pass(apply(game({ a: [0, 1], b: [2], c: [3] }, 13), 'a', play(0)), 'b', 'c');
  assert.equal(s.rank, 1);
});

test('only the others can answer, once each, and only the play in front of them', () => {
  const s = apply(start(), 'a', play(0));
  assert.throws(() => call(s, 'a'), /your own/);
  assert.throws(() => pass(s, 'a'), /your own/);
  assert.throws(() => pass(s, 'b', 'b'), /already passed/);
  assert.throws(() => call(pass(s, 'b'), 'b'), /already passed/);
  const called = call(s, 'b');
  assert.throws(() => apply(called, 'c', { type: 'call', play: 1 }), /Too late/, 'only the first call counts');
  const next = apply(called, 'b', play(1));
  assert.throws(() => apply(next, 'c', { type: 'call', play: 1 }), /Too late/, 'a late call does not hit the next play');
  assert.throws(() => apply(next, 'c', { type: 'call' } as Move), /Too late/);
});

test('calling a bluff gives the whole pile to whoever played it', () => {
  const before = start();
  const s = call(apply(before, 'a', play(0, 5)), 'c'); // one real ace is not enough
  assert.equal(hand(s, 'a').length, 3 + before.pile.length);
  assert.deepEqual(s.pile, []);
  assert.deepEqual(s.events, [{ type: 'called', by: 'c', player: 'a', rank: 1, cards: [0, 5], honest: false, taken: 2 + before.pile.length }]);
  assert.deepEqual([s.phase.name, turn(s), s.rank], ['play', 'b', 2]);
  checkCards(s);
});

test('a wrong call gives the whole pile to the caller', () => {
  const before = start();
  const s = call(apply(before, 'a', play(0, 13)), 'c');
  assert.equal(hand(s, 'c').length, 3 + 2 + before.pile.length);
  assert.deepEqual(hand(s, 'a'), [5]);
  assert.deepEqual(s.pile, []);
  assert.partialDeepStrictEqual(s.events, [{ type: 'called', honest: true }]);
  assert.deepEqual([s.phase.name, turn(s), s.rank], ['play', 'b', 2]);
  checkCards(s);
});

test('a picked-up pile is put in order, so it does not show who played what', () => {
  const s = game({ a: [0, 5], b: [1], c: [2] });
  s.pile.reverse();
  const taken = hand(call(apply(s, 'a', play(5)), 'b'), 'a');
  assert.deepEqual(taken, [...taken].sort((a, b) => rankOf(a) - rankOf(b) || a - b));
});

test('you win by emptying your hand if nobody calls', () => {
  const s = apply(game({ a: [5], b: [1], c: [2] }), 'a', play(5));
  assert.equal(s.phase.name, 'claim', 'not before the others have answered');
  const over = pass(s, 'b', 'c');
  assert.deepEqual(over.phase, { name: 'over', winner: 'a' });
  assert.deepEqual(over.events, [{ type: 'unchallenged' }, { type: 'won', player: 'a' }]);
  assert.ok(bs.isOver(over));
  checkCards(over);
  assert.throws(() => apply(over, 'b', play(1)), /over/);
  assert.equal(timeOut(over), over);
  assert.equal(leave(over, 'b'), over);
});

test('you win by emptying your hand if the call is wrong', () => {
  const s = call(apply(game({ a: [0], b: [1], c: [2] }), 'a', play(0)), 'b');
  assert.deepEqual(s.phase, { name: 'over', winner: 'a' });
  assert.partialDeepStrictEqual(s.events, [{ type: 'called', honest: true }, { type: 'won', player: 'a' }]);
  checkCards(s);
});

test('you do not win if your last play is called as a bluff', () => {
  const s = call(apply(game({ a: [5], b: [1], c: [2] }), 'a', play(5)), 'b');
  assert.equal(s.phase.name, 'play');
  assert.equal(hand(s, 'a').length, 50);
});

test('running out of time plays a card of the claimed rank, or else a random one', () => {
  const claimed = (s: State) => s.phase.name === 'claim' && s.phase.cards;
  assert.deepEqual(claimed(timeOut(start(), () => .99)), [0]);
  const none = game({ a: [5, 6, 7], b: [1], c: [2] });
  assert.deepEqual([0, .5, .99].map(r => claimed(timeOut(none, () => r))), [[5], [6], [7]]);
});

test('running out of time passes for everyone who has not answered', () => {
  const s = timeOut(pass(apply(start(), 'a', play(0)), 'b'));
  assert.deepEqual([s.phase.name, turn(s), s.rank, s.events], ['play', 'b', 2, [{ type: 'unchallenged' }]]);
  const won = timeOut(apply(game({ a: [5], b: [1], c: [2] }), 'a', play(5)));
  assert.deepEqual(won.phase, { name: 'over', winner: 'a' });
});

test('the clock only restarts for a new decision, and claims use the claim timer', () => {
  const s = start();
  const claim = apply(s, 'a', play(0));
  const settled = pass(claim, 'b', 'c');
  assert.equal(bs.decision(claim).key, bs.decision(pass(claim, 'b')).key);
  assert.equal(new Set([s, claim, settled].map(state => bs.decision(state).key)).size, 3);
  assert.deepEqual([s, claim, settled].map(state => bs.decision(state).timer), ['turn', 'claim', 'turn']);
});

test('leaving on your turn puts your hand in the pile and leaves the rank to the next player', () => {
  const before = start();
  const s = leave(before, 'a');
  assert.deepEqual([s.phase.name, turn(s), s.rank, s.pile.length], ['play', 'b', 1, before.pile.length + 3]);
  assert.notEqual(bs.decision(s).key, bs.decision(before).key);
  assert.deepEqual(s.events, [{ type: 'left', player: 'a', count: 3 }]);
  assert.equal(leave(s, 'a'), s, 'leaving twice does nothing');
  assert.throws(() => apply(s, 'a', play(0)), /not in this game/);
  checkCards(s);
  const next = pass(apply(s, 'b', play(1)), 'c');
  assert.equal(turn(next), 'c');
  assert.equal(turn(pass(apply(next, 'c', play(14)), 'b')), 'b', 'and the turn skips them');
});

test("leaving on someone else's turn changes nothing else", () => {
  const s = leave(start(), 'b');
  assert.deepEqual([s.phase.name, turn(s), s.rank], ['play', 'a', 1]);
  checkCards(s);
});

test('leaving your own claim settles it without a winner', () => {
  for (const cards of [[0], [0, 13, 5]]) {
    const s = leave(apply(start(), 'a', play(...cards)), 'a');
    assert.deepEqual([s.phase.name, turn(s), s.rank], ['play', 'b', 2]);
    checkCards(s);
  }
});

test('leaving during a claim does not hold up the others', () => {
  const claim = apply(start(), 'a', play(5));
  const waiting = leave(claim, 'b');
  assert.deepEqual(waiting.phase, { name: 'claim', cards: [5], waiting: ['c'] });
  checkCards(waiting);
  checkCards(call(waiting, 'c'));
  const last = leave(pass(claim, 'b'), 'c');
  assert.deepEqual([last.phase.name, turn(last), last.rank], ['play', 'b', 2]);
  const passed = leave(pass(claim, 'b'), 'b');
  assert.deepEqual(passed.phase, { name: 'claim', cards: [5], waiting: ['c'] });
});

test('the last player left wins', () => {
  for (const s of [start(), apply(start(), 'a', play(0))]) {
    for (const [first, second, winner] of ['abc', 'bac', 'bca', 'cab', 'cba', 'acb']) {
      const over = leave(leave(s, first), second);
      assert.deepEqual(over.phase, { name: 'over', winner });
      checkCards(over);
    }
  }
});

test('a view has sizes and your own hand, and no other cards until a call', () => {
  const claim = apply(start(), 'a', play(0, 5));
  const b = view(claim, 'b');
  assert.deepEqual(b, {
    players: [
      { id: 'a', name: 'A', count: 1, gone: false },
      { id: 'b', name: 'B', count: 3, gone: false, hand: [1, 2, 3] },
      { id: 'c', name: 'C', count: 3, gone: false },
    ],
    pile: 43, turn: 'a', rank: 1, plays: 1,
    phase: { name: 'claim', count: 2, waiting: ['b', 'c'] },
    events: [{ type: 'played', player: 'a', count: 2, rank: 1 }], moves: 1,
  });
  const settled = JSON.stringify(view(pass(claim, 'b', 'c'), 'b'));
  assert.doesNotMatch(settled, /cards/);
  const called = view(call(claim, 'b'), 'c') as { events: State['events'] };
  assert.partialDeepStrictEqual(called.events, [{ type: 'called', cards: [0, 5] }]);
});

/** Everything a player can see or be told must stay the same when every card hidden from them is changed. */
function checkSecrets(s: State, random: () => number) {
  for (const me of s.players) {
    const other = structuredClone(s);
    const theirs = other.players.filter(p => p.id !== me.id);
    const mine = s.players[s.turn] === me; // you know what you played
    const played = other.phase.name === 'claim' && !mine ? other.phase.cards : [];
    const hidden = [...other.pile, ...played, ...theirs.flatMap(p => p.hand)]
      .map(card => ({ card, order: random() })).sort((a, b) => a.order - b.order).map(c => c.card);
    for (const p of theirs) p.hand = hidden.splice(0, p.hand.length);
    if (other.phase.name === 'claim' && !mine) other.phase.cards = hidden.splice(0, played.length);
    other.pile = hidden;
    assert.deepEqual(view(other, me.id), view(s, me.id));
    assert.deepEqual(bs.decision(other), bs.decision(s));
    for (const move of [{ type: 'pass', play: s.plays }, { type: 'pass', play: s.plays - 1 }, { type: 'call', play: s.plays }, play(0), play()] as Move[]) {
      if (move.type === 'play' && s.phase.name === 'play' && mine) continue;
      assert.equal(refusal(other, me.id, move), refusal(s, me.id, move));
    }
  }
}

function refusal(s: State, id: string, move: Move) {
  try {
    apply(s, id, move);
  } catch (error) {
    return (error as Error).message;
  }
}

/** Repeatable random numbers, so a failure can be replayed from its seed. */
function seeded(seed: number) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}

test('whole random games end, keep every card and leak nothing', () => {
  let steps = 0;
  for (let seed = 0; seed < 100; seed++) {
    const random = seeded(seed);
    const one = <T>(items: T[]) => items[Math.floor(random() * items.length)];
    let s = newGame(['a', 'b', 'c', 'd'].slice(0, 2 + seed % 3), random);
    let n = 0;
    for (; s.phase.name !== 'over'; n++) {
      assert.ok(n < 20_000, `seed ${seed} never ends`);
      const { phase } = s;
      if (random() < .001) s = leave(s, one(s.players).id);
      else if (random() < .05) s = timeOut(s, random);
      else if (phase.name === 'claim') {
        const id = one(phase.waiting);
        s = random() < .1 ? call(s, id) : pass(s, id);
      } else {
        const { id, hand } = s.players[s.turn];
        const real = hand.filter(c => rankOf(c) === s.rank);
        const cards = real.length && random() < .8 ? real : hand.toSorted(() => random() - .5).slice(0, 1 + Math.floor(random() * 4));
        s = apply(s, id, play(...cards));
      }
      checkCards(s);
      assert.ok(s.players.every(p => !p.gone || !p.hand.length));
      assert.ok(s.phase.name === 'over' || !s.players[s.turn].gone);
      if (n % 10 === 0) checkSecrets(s, random);
    }
    steps += n;
    const { winner } = s.phase as { winner: string };
    const won = s.players.find(p => p.id === winner)!;
    assert.ok(!won.gone);
    assert.ok(!won.hand.length || s.players.every(p => p === won || p.gone));
  }
  assert.ok(steps > 10_000);
});
