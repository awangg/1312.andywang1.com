import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACTIONS, ROLES, type Action, type Role } from '../../../public/shared/coup.js';
import { alive, apply, newGame, timeOut, type Move, type State } from '../../../src/games/coup/engine.ts';

/** A game on a's turn with the given hands; the deck holds the remaining cards. */
function game(hands: Record<string, Role[]>, coins = 2): State {
  const deck: Role[] = [...ROLES, ...ROLES, ...ROLES];
  for (const card of Object.values(hands).flat()) deck.splice(deck.indexOf(card), 1);
  const players = Object.entries(hands).map(([id, hand]) => ({ id, coins, hand, lost: [] }));
  return { players, deck, turn: 0, phase: { name: 'action' }, events: [], moves: 0 };
}

const play = (s: State, ...moves: [string, Move][]) => moves.reduce((s, [id, move]) => apply(s, id, move), s);
const player = (s: State, id: string) => s.players.find(p => p.id === id)!;
const act = (action: Action, target?: string): Move => ({ type: 'action', action, target });
const block = (role: Role): Move => ({ type: 'block', role });
const lose = (card: number): Move => ({ type: 'lose', card });
const pass: Move = { type: 'pass' };
const challenge: Move = { type: 'challenge' };

test('new games deal two cards and two coins each', () => {
  const s = newGame(['a', 'b', 'c', 'd', 'e', 'f']);
  assert.equal(s.deck.length, 3);
  assert.ok(s.players.every(p => p.hand.length === 2 && p.coins === 2));
});

test('apply does not change its input', () => {
  const s = game({ a: ['duke', 'duke'], b: ['captain', 'captain'] });
  const before = structuredClone(s);
  apply(s, 'a', act('income'));
  assert.deepEqual(s, before);
});

test('a successful challenge refunds an assassination', () => {
  const s = play(game({ a: ['duke', 'duke'], b: ['captain', 'captain'] }, 3),
    ['a', act('assassinate', 'b')], ['b', challenge], ['a', lose(0)]);
  assert.equal(player(s, 'a').coins, 3);
  assert.deepEqual(player(s, 'a').lost, ['duke']);
  assert.equal(player(s, 'b').hand.length, 2);
  assert.equal(s.turn, 1);
});

test('a blocked assassination is not refunded', () => {
  const s = play(game({ a: ['assassin', 'duke'], b: ['contessa', 'captain'] }, 3),
    ['a', act('assassinate', 'b')], ['b', pass], ['b', block('contessa')], ['a', pass]);
  assert.equal(player(s, 'a').coins, 0);
  assert.equal(player(s, 'b').hand.length, 2);
  assert.equal(s.turn, 1);
});

test('wrongly challenging an assassin can cost both cards', () => {
  const s = play(game({ a: ['assassin', 'duke'], b: ['duke', 'captain'], c: ['duke', 'captain'] }, 3),
    ['a', act('assassinate', 'b')], ['b', challenge], ['b', lose(0)], ['b', pass]);
  assert.deepEqual(player(s, 'b'), { id: 'b', coins: 0, hand: [], lost: ['duke', 'captain'] });
  assert.equal(s.turn, 2, "b's turn is skipped");
});

test('bluffing a contessa against an assassin can cost both cards', () => {
  const s = play(game({ a: ['assassin', 'duke'], b: ['duke', 'captain'] }, 3),
    ['a', act('assassinate', 'b')], ['b', pass], ['b', block('contessa')], ['a', challenge], ['b', lose(0)]);
  assert.deepEqual(s.phase, { name: 'over', winner: 'a' });
  assert.throws(() => apply(s, 'a', act('income')), /over/);
});

test('a proven card is shuffled back and replaced', () => {
  const start = game({ a: ['duke', 'captain'], b: ['assassin', 'assassin'] });
  // Always picking index 0 rotates the deck, so the duke is swapped for the old second card.
  const s = apply(apply(start, 'a', act('tax')), 'b', challenge, () => 0);
  const replacement = start.deck[0];
  assert.notEqual(replacement, 'duke');
  assert.deepEqual(player(s, 'a').hand, ['captain', replacement]);
  assert.equal(s.deck.length, start.deck.length);
  const dukes = (cards: Role[]) => cards.filter(c => c === 'duke').length;
  assert.equal(dukes(s.deck), dukes(start.deck) + 1);
  assert.equal(player(apply(s, 'b', lose(0)), 'a').coins, 5, 'the tax still goes through');
});

test('10+ coins forces a coup', () => {
  const s = game({ a: ['duke', 'assassin'], b: ['captain', 'captain'] }, 10);
  for (const move of [act('income'), act('tax'), act('assassinate', 'b')]) {
    assert.throws(() => apply(s, 'a', move), /must coup/);
  }
  const after = play(s, ['a', act('coup', 'b')], ['b', lose(1)]);
  assert.equal(player(after, 'a').coins, 3);
  assert.equal(player(after, 'b').hand.length, 1);
});

test('anyone can block foreign aid, and the block can be challenged', () => {
  const s = play(game({ a: ['captain', 'captain'], b: ['contessa', 'contessa'], c: ['duke', 'assassin'] }),
    ['a', act('foreignAid')], ['b', pass], ['c', block('duke')]);
  const allowed = play(s, ['a', pass], ['b', pass]);
  assert.equal(player(allowed, 'a').coins, 2);
  const proven = play(s, ['b', challenge], ['b', lose(0)]);
  assert.equal(player(proven, 'a').coins, 2);

  const bluff = play(game({ a: ['captain', 'captain'], b: ['contessa', 'contessa'] }),
    ['a', act('foreignAid')], ['b', block('duke')], ['a', challenge], ['b', lose(0)]);
  assert.equal(player(bluff, 'a').coins, 4);
});

test('only the target blocks a steal, which takes at most what they have', () => {
  const start = game({ a: ['captain', 'duke'], b: ['duke', 'duke'], c: ['ambassador', 'captain'] });
  player(start, 'b').coins = 1;
  const s = play(start, ['a', act('steal', 'b')], ['b', pass], ['c', pass]);
  assert.throws(() => apply(s, 'c', block('captain')), /nothing to respond/);
  assert.throws(() => apply(s, 'b', block('contessa')), /does not block/);
  const after = apply(s, 'b', pass);
  assert.deepEqual(after.players.map(p => p.coins), [3, 0, 2]);
});

test('exchange draws two cards and returns two', () => {
  const s = play(game({ a: ['ambassador', 'duke'], b: ['duke', 'captain'] }), ['a', act('exchange')], ['b', pass]);
  const { hand } = player(s, 'a');
  assert.equal(hand.length, 4);
  for (const keep of [[0], [0, 0], [0, 4]]) {
    assert.throws(() => apply(s, 'a', { type: 'exchange', keep }), /Choose 2/);
  }
  const after = apply(s, 'a', { type: 'exchange', keep: [1, 3] });
  assert.deepEqual(player(after, 'a').hand, [hand[1], hand[3]]);
  assert.equal(after.deck.length, s.deck.length + 2);
});

test('illegal actions are rejected', () => {
  const s = game({ a: ['duke', 'duke'], b: ['captain', 'captain'] });
  assert.throws(() => apply(s, 'b', act('income')), /not your turn/);
  assert.throws(() => apply(s, 'a', act('coup', 'b')), /Not enough coins/);
  assert.throws(() => apply(s, 'a', act('steal', 'a')), /another player/);
  assert.throws(() => apply(s, 'a', act('steal')), /another player/);
  assert.throws(() => apply(s, 'a', act('toString' as Action)), /Choose an action/);
  assert.throws(() => apply(s, 'a', pass), /Choose an action/);
});

test('forfeiting never stalls the game', () => {
  const s = apply(game({ a: ['duke', 'duke'], b: ['captain', 'captain'], c: ['contessa', 'contessa'] }), 'a', act('foreignAid'));
  const quit: Move = { type: 'forfeit' };
  assert.equal(apply(s, 'a', quit).turn, 1, "the actor's action is dropped");
  assert.deepEqual(apply(s, 'b', quit).phase, { name: 'block', waiting: ['c'] });
  assert.deepEqual(play(s, ['b', block('duke')], ['b', quit]).phase, { name: 'block', waiting: ['c'] });
  assert.deepEqual(play(s, ['b', quit], ['c', quit]).phase, { name: 'over', winner: 'a' });

  const exchanging = play(game({ a: ['ambassador', 'duke'], b: ['duke', 'captain'] }), ['a', act('exchange')], ['b', pass]);
  const won = apply(exchanging, 'b', quit);
  assert.deepEqual(player(won, 'a').hand, ['ambassador', 'duke'], 'drawn cards go back');
});

test('running out of time makes the safe choice', () => {
  const s = game({ a: ['duke', 'captain'], b: ['contessa', 'assassin'], c: ['duke', 'captain'] });
  assert.equal(player(timeOut(s), 'a').coins, 3, 'takes income');

  const taxed = timeOut(play(s, ['a', act('tax')], ['b', pass]));
  assert.equal(player(taxed, 'a').coins, 5, 'lets a claim pass');
  assert.equal(taxed.turn, 1);

  const exchanged = timeOut(play(s, ['a', act('exchange')], ['b', pass], ['c', pass]));
  assert.deepEqual(player(exchanged, 'a').hand, ['duke', 'captain'], 'keeps the same cards');

  const forced = timeOut(game({ a: ['duke', 'captain'], b: ['contessa', 'assassin'] }, 10));
  assert.deepEqual(forced.phase, { name: 'lose', player: 'b', then: 'end' }, 'launches a forced coup');
  assert.equal(player(timeOut(forced), 'b').hand.length, 1, 'gives up a card');
});

test('random games keep every card and coin legal and always finish', () => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];

  for (let i = 0; i < 2000; i++) {
    let s = newGame(['a', 'b', 'c', 'd', 'e', 'f'].slice(0, 2 + (i % 5)), random);
    for (let n = 0; s.phase.name !== 'over'; n++) {
      assert.ok(n < 2000, 'game did not finish');
      const { phase } = s;
      const living = s.players.filter(alive).map(p => p.id);
      let id = s.players[s.turn].id;
      let move: Move | undefined;
      if (random() < 0.05) {
        // nobody answers in time
      } else if (random() < 0.005) {
        id = pick(living);
        move = { type: 'forfeit' };
      } else if (phase.name === 'action') {
        const { coins } = player(s, id);
        const options = (Object.keys(ACTIONS) as Action[]).filter(a => coins >= (ACTIONS[a].cost ?? 0));
        move = act(coins >= 10 ? 'coup' : pick(options), pick(living.filter(p => p !== id)));
      } else if (phase.name === 'lose') {
        id = phase.player;
        move = lose(pick([0, 1]));
      } else if (phase.name === 'exchange') {
        move = { type: 'exchange', keep: player(s, id).hand.length === 4 ? pick([[0, 1], [1, 2], [0, 3]]) : [pick([0, 1, 2])] };
      } else {
        id = pick(phase.waiting);
        const response = phase.name === 'block' ? block(pick(ACTIONS[s.pending!.action].blockedBy!)) : challenge;
        move = random() < 0.6 ? pass : response;
      }
      s = move ? apply(s, id, move, random) : timeOut(s, random);
      const cards = [...s.deck, ...s.players.flatMap(p => [...p.hand, ...p.lost])];
      assert.deepEqual(cards.sort(), [...ROLES, ...ROLES, ...ROLES].sort());
      assert.ok(s.players.every(p => p.coins >= 0 && p.hand.length + p.lost.length === (s.phase.name === 'exchange' && p === s.players[s.turn] ? 4 : 2)));
    }
    assert.deepEqual(s.players.filter(alive).map(p => p.id), [s.phase.winner]);
  }
});

test('events say what each move caused, in order', () => {
  const types = (s: State) => s.events.map(e => e.type);
  const bluff = play(game({ a: ['duke', 'duke'], b: ['captain'] }, 3), ['a', act('assassinate', 'b')], ['b', challenge]);
  assert.deepEqual(bluff.events, [{ type: 'challenge', player: 'b', claimant: 'a', role: 'assassin', honest: false }]);
  const caught = apply(bluff, 'a', lose(0));
  assert.deepEqual([caught.events, caught.moves], [[{ type: 'lost', player: 'a', role: 'duke' }], 3]);

  const honest = play(game({ a: ['duke', 'duke'], b: ['captain'], c: ['captain'] }), ['a', act('tax')], ['b', challenge]);
  assert.deepEqual(types(honest), ['challenge', 'lost', 'done']);
  const blocked = play(game({ a: ['duke'], b: ['captain'] }), ['a', act('foreignAid')], ['b', block('duke')]);
  assert.deepEqual([types(blocked), types(apply(blocked, 'a', pass))], [['block'], ['unchallenged']]);
  const last = play(game({ a: ['duke'], b: ['captain'] }, 7), ['a', act('coup', 'b')]);
  assert.deepEqual(types(last), ['action', 'lost', 'won']);
  assert.deepEqual(types(apply(game({ a: ['duke'], b: ['captain', 'duke'] }), 'b', { type: 'forfeit' })), ['left', 'won']);
});

test('when time runs out, the events of everyone passing are kept together', () => {
  const s = timeOut(apply(game({ a: ['duke'], b: ['captain'], c: ['captain'] }), 'a', act('tax')));
  assert.deepEqual([s.events, s.moves], [[{ type: 'done', action: 'tax' }], 3]);
});
