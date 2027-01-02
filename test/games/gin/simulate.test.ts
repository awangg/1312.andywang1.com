import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newDeck } from '../../../src/cards.ts';
import { KNOCK, TARGET, apply, leave, newGame, options, timeOut, type Move, type State } from '../../../src/games/gin/engine.ts';
import { gin } from '../../../src/games/gin/index.ts';
import { everyCard, seeded } from './helpers.ts';

const DECK = newDeck();
const IDS = ['a', 'b'];

/** Swaps around everything a player hasn't been shown. If that changes what they see, it tells them a secret. */
function checkSecrets(s: State, id: string) {
  const { phase } = s;
  const other = s.players.find(p => p.id !== id)!;
  const shown = phase.name === 'discard' && phase.from === 'discards' ? phase.card : undefined;
  const hidden = [...s.stock, ...other.hand].filter(card => card !== shown);
  const swap = (card: number) => hidden[(hidden.indexOf(card) + 7) % hidden.length] ?? card;
  const moved = (card: number) => hidden.includes(card) ? swap(card) : card;
  const swapped: State = {
    ...s,
    stock: s.stock.map(moved),
    players: s.players.map(p => p.id === id ? p : { ...p, hand: p.hand.map(moved) }),
    phase: 'card' in phase ? { ...phase, card: moved(phase.card) } : phase,
  };
  assert.notDeepEqual(swapped, s);
  assert.deepEqual(gin.view(swapped, id, id => id), gin.view(s, id, id => id));
  assert.equal(gin.history!(swapped), gin.history!(s));
}

test('random hands keep every card, hide secrets and end with the right totals', t => {
  const random = seeded(3);
  const ended: Record<string, number> = {};
  let previous: State | undefined;
  let matches = 0;
  for (let i = 0; i < 400; i++) {
    let s = newGame(IDS, previous, random);
    const before = previous && !previous.match.winner ? previous.match.totals : { a: 0, b: 0 };
    assert.deepEqual(s.match.totals, before);
    const eager = random(); // how likely they are to knock as soon as they can
    for (let moves = 0; s.phase.name !== 'over'; moves++) {
      assert.ok(moves < 300);
      assert.deepEqual(everyCard(s), DECK);
      for (const id of IDS) checkSecrets(s, id);
      const me = s.players[s.turn];
      assert.deepEqual(s.players.map(p => p.hand.length), s.players.map(p => p === me && s.phase.name === 'discard' ? 11 : 10));
      const chance = random();
      if (chance < .002) s = leave(s, IDS[Math.floor(random() * 2)]);
      else if (chance < .05) s = timeOut(s);
      else if (s.phase.name === 'discard') {
        const [best, ...rest] = options(s);
        const { card } = random() < .9 ? best : rest[Math.floor(random() * rest.length)];
        const points = options(s).find(o => o.card === card)!.points;
        const knocks = points <= KNOCK && random() < eager;
        if (points > KNOCK) assert.throws(() => apply(s, me.id, { type: 'knock', card }), /10 or less/);
        s = apply(s, me.id, { type: knocks ? 'knock' : 'discard', card });
      } else {
        const other: Move = { type: s.phase.name === 'upcard' ? 'pass' : 'draw' };
        s = apply(s, me.id, random() < .3 ? { type: 'take' } : other);
      }
    }
    assert.deepEqual(everyCard(s), DECK);
    const { result } = s.phase;
    ended[result.type] = (ended[result.type] ?? 0) + 1;
    result.hands.forEach((hand, p) => assert.deepEqual(
      [...hand.melds.flat(), ...hand.layoffs.map(l => l.card), ...hand.deadwood].sort(), [...s.players[p].hand].sort()));
    const points = 'points' in result ? result.points : 0;
    for (const id of IDS) assert.equal(s.match.totals[id], before[id as 'a'] + ('winner' in result && result.winner === id ? points : 0));
    assert.equal(s.match.winner, IDS.find(id => s.match.totals[id] >= TARGET));
    if (s.match.winner) matches++;
    previous = s;
  }
  t.diagnostic(JSON.stringify({ ...ended, matches }));
  assert.ok(matches && ['knock', 'gin', 'undercut', 'drawn', 'left'].every(type => ended[type]));
});
