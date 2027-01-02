import assert from 'node:assert/strict';
import { FULL } from '../../../public/shared/mahjong.js';
import { apply, leave, newGame, timeOut, type State } from '../../../src/games/mahjong/engine.ts';
import { mahjong } from '../../../src/games/mahjong/index.ts';
import type { Move, Tile } from '../../../src/games/mahjong/types.ts';

/** Repeatable random numbers, so a failure can be replayed from its seed. */
function seeded(seed: number) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}

const kind = (tile: Tile) => tile >> 2;
const ALL = Array.from({ length: 136 }, (_, i) => i);

function checkTiles(s: State) {
  const tiles = [...s.wall, ...s.flipped === undefined ? [] : [s.flipped],
    ...s.discards, ...s.players.flatMap(p => [...p.hand, ...p.melds.flatMap(m => m.tiles)])];
  assert.deepEqual(tiles.sort((a, b) => a - b), ALL);
  assert.equal(s.front + s.back + s.wall.length, 136);
  if (s.phase.name === 'pickDie' || s.phase.name === 'over') return;
  s.players.forEach((p, i) => {
    const extra = i === s.turn && (s.phase.name === 'turn' || s.phase.name === 'claims' && s.phase.robbing);
    assert.equal(p.hand.length + 3 * p.melds.length, extra ? 14 : 13);
  });
}

/** Each view must stay the same when everything that player cannot know is changed. */
function checkViews(s: State, random: () => number) {
  if (s.phase.name === 'over') return;
  for (const me of s.players) {
    const other = structuredClone(s);
    const theirs = other.players.filter(p => p.id !== me.id);
    const hidden = [...other.wall, ...theirs.flatMap(p => p.hand)]
      .map(tile => ({ tile, order: random() })).sort((a, b) => a.order - b.order).map(t => t.tile);
    for (const p of theirs) p.hand = hidden.splice(0, p.hand.length);
    other.wall = hidden;
    if (s.players[s.turn] !== me) {
      other.gangDraw = !s.gangDraw;
      if (other.drawn !== undefined) other.drawn = -1;
    }
    if (other.phase.name === 'claims') {
      for (const id in other.phase.answers) other.phase.answers[id] = { type: 'pass' };
    }
    assert.deepEqual(mahjong.view(other, me.id, id => id), mahjong.view(s, me.id, id => id));
  }
}

/** Plays a move, trying the keenest first. Wrong ones are refused, which also tests that. */
function bot(s: State, id: string, random: () => number, careless: boolean): State {
  const me = s.players.find(p => p.id === id)!;
  const attempt = (move: Move) => {
    try {
      const after = apply(s, id, move);
      return after.events[0]?.type === 'falseHu' ? undefined : after;
    } catch (error) {
      assert.match((error as Error).message, /^(Choose|Only|Those|That|There|You|Wild|Wait)/); // not a crash
    }
  };
  const plain = me.hand.filter(t => kind(t) !== s.wild);

  if (s.phase.name === 'claims') {
    const same = plain.filter(t => kind(t) === kind((s.phase as { tile: Tile }).tile));
    const near = plain.filter(t => Math.abs(kind(t) - kind((s.phase as { tile: Tile }).tile)) <= 2);
    const moves: Move[] = [{ type: 'hu' }];
    if (random() < 0.8) moves.push({ type: 'gang', tiles: same.slice(0, 3) });
    if (random() < 0.7) moves.push({ type: 'peng', tiles: same.slice(0, 2) });
    if (random() < 0.4) for (const a of near) for (const b of near) moves.push({ type: 'chi', tiles: [a, b] });
    moves.push({ type: 'pass' });
    for (const move of moves) {
      const after = attempt(move);
      if (after) return after;
    }
    assert.fail('Could not pass');
  }

  const won = attempt({ type: 'hu' });
  if (won) return won;
  if (random() < 0.8) {
    for (const t of plain) {
      const after = attempt({ type: 'gang', tiles: [t] }) ?? attempt({ type: 'gang', tiles: plain.filter(u => kind(u) === kind(t)) });
      if (after) return after;
    }
  }
  // Keeps tiles that go together, and 2s, 5s and 8s.
  const suit = (k: number) => Math.floor(k / 9);
  const worth = (t: Tile) => plain.reduce((sum, u) => {
    const [a, b] = [kind(t), kind(u)];
    const gap = Math.abs(a - b);
    return sum + (careless || t === u ? 0 : gap === 0 ? 4 : suit(a) === suit(b) && a < 27 && gap <= 2 ? 3 - gap : 0);
  }, random() + (kind(t) < 27 && kind(t) % 3 === 1 ? 1 : 0));
  const [worst] = plain.map(t => ({ t, worth: worth(t) })).sort((a, b) => a.worth - b.worth);
  return apply(s, id, { type: 'discard', tile: worst.t });
}

/** Plays many hands in a row, checking every state, and counts how they ended. */
export function simulate(ids: string[], hands: number, seed: number) {
  const random = seeded(seed);
  const ended = { won: 0, robbed: 0, gangDraw: 0, exhausted: 0 };
  let s: State | undefined;
  for (let hand = 0; hand < hands; hand++) {
    const on = () => random() < 0.5;
    const rules = on() ? FULL : { wilds: on(), specialHands: on(), gang: on(), anyPair: on() };
    s = newGame(ids, s && { ...s, scores: { ...s.scores, hands: [] } }, rules, random);
    const careless = random() < 0.2; // so the wall sometimes runs out
    const quitter = random() < 0.1 ? ids[Math.floor(random() * ids.length)] : undefined;
    try {
      for (let move = 0; s.phase.name !== 'over'; move++) {
        assert.ok(move < 2000, 'The hand never ends');
        const before: State = s;
        const { phase } = before;
        const waiting: string[] = phase.name === 'claims'
          ? s.players.filter(p => p.id !== phase.from && !p.gone && !phase.answers[p.id]).map(p => p.id)
          : [s.players[s.turn].id];
        const id = waiting[Math.floor(random() * waiting.length)];
        if (quitter && random() < 0.02) s = leave(s, quitter);
        else if (random() < 0.02) s = timeOut(s);
        else if (phase.name === 'pickDie') s = apply(s, id, { type: 'pickDie', die: random() < 0.5 ? 0 : 1 });
        else s = bot(s, id, random, careless);
        checkTiles(s);
        // Otherwise the server's clock would not restart, or would restart with every answer.
        const decided = s !== before && (s.events.some(e => e.type !== 'falseHu') || s.phase.name !== phase.name);
        assert.equal(mahjong.decision(s).key !== mahjong.decision(before).key, decided);
        if (random() < 0.1) checkViews(s, random);
      }
      const { result } = s.phase;
      const { points } = s.scores.hands.at(-1)!;
      assert.equal(Object.values(points).reduce((a, b) => a + b, 0), 0);
      if (!rules.gang) assert.ok(s.players.every(p => p.melds.every(m => m.type !== 'gang')));
      if (!rules.wilds) assert.equal(s.wild, undefined);
      if (!result) ended.exhausted++;
      else {
        ended.won++;
        if (result.source.type === 'robbed') ended.robbed++;
        if (result.source.type === 'draw' && result.source.gang) ended.gangDraw++;
        assert.equal(result.payments.length, ids.length - 1);
        if (!rules.specialHands) assert.deepEqual([...result.big, ...result.medium], []);
        if (!rules.wilds) assert.ok(result.payments.every(p => !p.doublings.includes('ying')));
        assert.ok(Object.entries(points).every(([id, n]) => id === result.winner ? n > 0 : n < 0));
      }
    } catch (error) {
      throw new Error(`Seed ${seed}, hand ${hand}`, { cause: error });
    }
  }
  return ended;
}
