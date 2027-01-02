import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FULL } from '../../../src/games/mahjong/engine.ts';
import { score } from '../../../src/games/mahjong/score.ts';
import { is258, isHonor, isSame, isStraight, kindOf, suitOf, wildAfter } from '../../../src/games/mahjong/tiles.ts';
import type { Claim, Kind, Meld, Rules, Source, Tile } from '../../../src/games/mahjong/types.ts';

// Hands are written like '123d 55b 99c ESWNZFB': dots, bamboo, characters and honors, with * for a wild.
const HONOR = 'ESWNZFB';
const kind = (text: string): Kind => HONOR.includes(text) ? 27 + HONOR.indexOf(text) : 'dbc'.indexOf(text[1]) * 9 + Number(text[0]) - 1;

/** Turns text into real tiles, never using one twice. */
function dealer(wild: Kind) {
  const used = new Map<Kind, number>();
  const take = (k: Kind): Tile => {
    const n = used.get(k) ?? 0;
    assert(n < 4, 'This hand has five of a kind');
    used.set(k, n + 1);
    return k * 4 + n;
  };
  return (text: string): Tile[] => text.split(' ').flatMap(group => {
    const suit = group.at(-1)!;
    const tiles = 'dbc'.includes(suit) ? [...group.slice(0, -1)].map(n => n + suit) : [...group];
    return tiles.map(t => take(t[0] === '*' ? wild : kind(t)));
  });
}

interface Options {
  melds?: [type: Meld['type'], tiles: string, from?: string][];
  last?: string; // the winning tile, if not the last one written
  source?: Source;
  dealer?: string;
  wild?: string;
  rules?: Partial<Rules>;
  gangs?: Record<string, number>; // of the other players
}

const DRAW: Source = { type: 'draw', gang: false };
const discard = (from: string): Source => ({ type: 'discard', from });

/** Player a wins, on b's discard and with d dealing unless told otherwise. */
function win(text: string, { melds = [], last, source = discard('b'), dealer: dealt = 'd', wild = '9c', rules, gangs = {} }: Options = {}) {
  const tiles = dealer(kind(wild));
  const shown = melds.map(([type, text, from]): Meld => ({ type, tiles: tiles(text), ...(from && { from }) }));
  const hand = tiles(text);
  const other = (id: string) => ({ id, melds: Array.from({ length: gangs[id] ?? 0 }, (): Meld => ({ type: 'gang', tiles: [0, 1, 2, 3] })) });
  return score({
    winner: 'a', dealer: dealt, hand, source, rules: { ...FULL, ...rules },
    ...(rules?.wilds !== false && { wild: kind(wild) }),
    players: [{ id: 'a', melds: shown }, other('b'), other('c'), other('d')],
    tile: last ? hand.find(t => kindOf(t) === kind(last))! : hand.at(-1)!,
  });
}

/** The hus it counts as: '' for a plain win, undefined for none. */
function hus(text: string, options?: Options) {
  const result = win(text, options);
  return result && [...result.big, ...result.medium].sort().join(' ');
}

const pays = (text: string, options?: Options) => Object.fromEntries(win(text, options)!.payments.map(p => [p.player, p.total]));

test('the wild order, straights and sets', () => {
  for (const [flipped, wild] of [['1d', '2d'], ['9d', '1d'], ['9b', '1b'], ['9c', '1c'], ['E', 'S'], ['N', 'Z'], ['Z', 'F'], ['F', 'B'], ['B', 'E']]) {
    assert.equal(wildAfter(kind(flipped)), kind(wild), flipped);
  }
  const tiles = (text: string) => text.split(' ').map(t => kind(t) * 4);
  assert(isStraight(tiles('3b 1b 2b')));
  for (const not of ['8d 9d 1b', 'E S W', '1d 2d 4d', '1d 1d 2d', '1d 2d']) assert(!isStraight(tiles(not)), not);
  assert(isSame([0, 1, 2]));
  assert(!isSame([2, 3, 4]));
});

test('the examples in RULES.md', () => {
  assert.deepEqual(pays('123456789d 222d 11d', { source: discard('d') }), { b: 22, c: 22, d: 28 });

  const second: Options = { dealer: 'a', source: DRAW, melds: [['gang', 'EEEE']] };
  assert.deepEqual(pays('123d 456b 78*c 22c', second), { b: 18, c: 18, d: 18 });
  assert.deepEqual(pays('123d 456b 78*c 22c', { ...second, gangs: { c: 1 } }), { b: 18, c: 36, d: 18 });

  const third: Options = { source: { type: 'draw', gang: true }, melds: [['gang', 'EEEE', 'b'], ['chi', '123d', 'd']] };
  assert.deepEqual(pays('456b 78*c 22c', third), { b: 8, c: 8, d: 16 });
});

test('a standard hand needs four sets and a 2, 5 or 8 pair', () => {
  for (const pair of ['22d', '55b', '88c']) assert.equal(hus(`123d 456b 777c EEE ${pair}`), '');
  for (const pair of ['11d', '44b', 'SS']) assert.equal(hus(`123d 456b 777c EEE ${pair}`), undefined);
  assert.equal(hus('111222333d 456b 55c'), '');
  assert.equal(hus('123d 456b 777c ESW 22d'), undefined, 'honors make no straights');
  assert.equal(hus('89d 1b 456b 777c EEE 22d'), undefined, 'straights stay in one suit');
  assert.equal(hus('123d 456b 777c EE 222d'), undefined);
  assert.equal(hus('123d 456b 777c EEE 2d'), undefined, 'too few tiles');
});

test('wilds fill gaps', () => {
  for (const hand of ['*23d 456b 777c EEE 22c', '1*3d 456b 777c EEE 22c', '12*d 456b 777c EEE 22c', '123d 456b 7**c EEE 22c',
    '123d 456b 777c E** 22c', '123d 456b 777c EEE 2*c', '123d 456b 777c EEE **', '1**d 456b 777c EEE 22c']) {
    assert.equal(hus(hand, { last: 'E' }), '', hand);
  }
  assert.equal(hus('123d 456b 777c EEE *S'), undefined, 'the pair still has to be 2, 5 or 8');
  assert.equal(hus('123d 456b 777c ES* 22c'), undefined);
});

test('any wild loses ying, even one standing for itself', () => {
  assert.deepEqual(pays('123d 456b 22d EEE 777c'), { b: 4, c: 2, d: 4 });
  assert.deepEqual(pays('123d 456b 22d EEE 777c', { wild: '2d' }), { b: 2, c: 1, d: 2 });
});

test('the dealer, a draw, and giving up the winning tile double the base', () => {
  const hand = '1*3d 456b 777c EEE 22d';
  assert.deepEqual(pays(hand, { source: discard('c') }), { b: 1, c: 2, d: 2 });
  assert.deepEqual(pays(hand, { source: discard('d') }), { b: 1, c: 1, d: 4 });
  assert.deepEqual(pays(hand, { source: { type: 'robbed', from: 'd' } }), { b: 1, c: 1, d: 4 });
  assert.deepEqual(pays(hand, { dealer: 'a' }), { b: 4, c: 2, d: 2 });
  assert.deepEqual(pays('456b 777c EE* 22d', { melds: [['chi', '123d', 'd']], source: DRAW }), { b: 2, c: 2, d: 4 });
});

test('every gang doubles, for the winner and for each loser', () => {
  const melds: Options['melds'] = [['gang', 'EEEE', 'b'], ['gang', '1111d']];
  const hand = '456b 77*c 22d';
  assert.deepEqual(pays(hand, { melds, source: discard('c') }), { b: 4, c: 8, d: 8 });
  assert.deepEqual(pays(hand, { melds, source: discard('c'), gangs: { b: 2 } }), { b: 16, c: 8, d: 8 });
  assert.deepEqual(win(hand, { melds, gangs: { b: 1 } })!.payments[0], { player: 'b', base: 2, doublings: ['winnerGang', 'winnerGang', 'ownGang'], total: 16 });
});

test('qing yi se takes any pair, but needs sets or seven pairs', () => {
  assert.equal(hus('123456789d 111d 99d'), 'qingYiSe');
  assert.equal(hus('12345678*d 111d 99d'), 'qingYiSe');
  assert.equal(hus('789d 111d 99d', { melds: [['chi', '123d', 'd'], ['peng', '555d', 'c']] }), 'qingYiSe');
  assert.equal(hus('123456789d 99d', { melds: [['peng', '111b', 'c']] }), undefined, 'shown sets count too');
  assert.equal(hus('123456789d EEE 11d'), undefined, 'honors do not');
  assert.equal(hus('1133557799d 2468d'), undefined, 'no shape');
});

test('feng yi se and jiang yi se take any shape', () => {
  assert.equal(hus('EESSWWNNZZFFBE'), 'fengYiSe');
  assert.equal(hus('SSWNZF*B', { melds: [['peng', 'EEE', 'b'], ['peng', 'NNN', 'c']] }), 'fengYiSe');
  assert.equal(hus('EESSWWNNZZFFB 1d'), undefined);
  assert.equal(hus('258d 258b 258c 2255d 8b'), 'jiangYiSe');
  assert.equal(hus('258d 258b 258c * 225d 8b'), 'jiangYiSe');
  assert.equal(hus('258d 258b 258c 225d 8b 3b'), undefined);
  assert.equal(hus('258d 25b', { melds: [['peng', '222c', 'b'], ['peng', '555c', 'b'], ['peng', '888c', 'b']] }), 'jiangYiSe');
  assert.equal(hus('258d 25b', { melds: [['peng', '222c', 'b'], ['peng', '555c', 'b'], ['chi', '123c', 'd']] }), undefined);
});

test('seven pairs, and adding big hus up', () => {
  assert.equal(hus('1133d 4466b 99b EESS'), 'sevenPairs');
  assert.equal(hus('113*d 4466b 99b EESS'), 'sevenPairs');
  assert.equal(hus('1133d 4466b 99b EESW'), undefined);
  assert.equal(hus('1133557799d 2244d', { source: DRAW }), 'menQianQing qingYiSe sevenPairs');
  assert.equal(hus('EESSWWNNZZF** F'), 'fengYiSe sevenPairs');
  assert.equal(hus('2258d 25b 8c ** 58d 25b 8c'), 'jiangYiSe sevenPairs');
  assert.equal(hus('*** 25888d', { melds: [['peng', '222d', 'b'], ['peng', '555d', 'b']] }), 'jiangYiSe qingYiSe');
});

test('each real four of a kind doubles seven pairs', () => {
  const base = { b: 12, c: 11, d: 12 };
  const times = (n: number) => ({ b: 12 * n, c: 11 * n, d: 12 * n });
  assert.deepEqual(pays('1133d 4466b 99b EESS'), times(2), 'just ying');
  assert.deepEqual(pays('1111d 4466b 99b EESS'), times(4));
  assert.deepEqual(pays('1111d 4444b 99b EESS'), times(8));
  assert.deepEqual(pays('111*d 4466b 99b EESS'), base, 'a wild cannot be the fourth');
  assert.deepEqual(pays('**** 1133d 4466b SS'), base, 'nor can four wilds');
});

test('the medium hus', () => {
  const three: Options['melds'] = [['peng', '111d', 'b'], ['peng', 'EEE', 'c'], ['gang', '9999b', 'd']];
  const four: Options['melds'] = [...three, ['peng', 'SSS', 'b']];
  assert.equal(hus('22d', { melds: four }), 'pengPengHu quanQiuRen');
  assert.equal(hus('*2d', { melds: four }), 'pengPengHu quanQiuRen');
  assert.equal(hus('22d', { melds: four, source: DRAW }), 'pengPengHu');
  assert.equal(hus('11c', { melds: four }), undefined, 'neither lifts the 2, 5 or 8 rule');
  assert.equal(hus('22d', { melds: [...three, ['chi', '345c', 'd']] }), 'quanQiuRen');
  assert.equal(hus('22d', { melds: [...three, ['gang', 'SSSS']] }), '', 'a gang you drew yourself rules out both');

  assert.equal(hus('22d 777c', { melds: three }), 'pengPengHu', 'the winning tile completes the fourth triplet');
  assert.equal(hus('22d *77c', { melds: three }), 'pengPengHu', 'with help from a wild');
  assert.equal(hus('22d 777c', { melds: three, source: { type: 'robbed', from: 'c' } }), 'pengPengHu');
  assert.equal(hus('22d 777c', { melds: three, source: DRAW }), '', 'you drew it');
  assert.equal(hus('777c 22d', { melds: three }), '', 'the winning tile made the pair instead');
  assert.equal(hus('22d 678c', { melds: three }), '');
  assert.equal(hus('22d 777c', { melds: [...three.slice(1), ['chi', '123d', 'd']] }), '');

  assert.equal(hus('123d 456b 777c EEE 22d', { source: DRAW }), 'menQianQing');
  assert.equal(hus('123d 456b 777c EEE 22d'), '');
  assert.equal(hus('123d 456b 777c 22d', { source: DRAW, melds: [['gang', 'EEEE']] }), 'menQianQing');
  assert.equal(hus('123d 456b 777c 22d', { source: DRAW, melds: [['peng', 'EEE', 'b']] }), '');
});

// --- Against brute force: give the wilds every possible meaning, and judge the plain hands that result ---

function onlySets(counts: number[], n: number): boolean {
  if (!n) return true;
  const k = counts.findIndex(c => c > 0);
  const without = (kinds: Kind[]) => {
    const rest = counts.slice();
    return kinds.every(x => rest[x]-- > 0) && onlySets(rest, n - 1);
  };
  return without([k, k, k]) || (k < 27 && k % 9 < 7 && without([k, k + 1, k + 2]));
}

/** One plus the bonuses, times the fours, for a hand whose wilds have all been decided. -1 if it does not win. */
function judge(hand: Kind[], fours: number, melds: Meld[], won: Kind, drawn: boolean): number {
  const all = [...hand, ...melds.flatMap(m => m.tiles.map(kindOf))];
  const counts = Array<number>(34).fill(0);
  for (const k of hand) counts[k]++;
  const less = (k: Kind, n: number) => counts.map((c, i) => i === k ? c - n : c);
  const suit = all.every(k => !isHonor(k) && suitOf(k) === suitOf(all[0])) ? 10 : 0;
  const loose = all.every(isHonor) || all.every(is258) ? 10 : 0;
  const claimed = melds.every(m => m.from);
  const medium = (drawn && melds.every(m => !m.from) ? 5 : 0) + (!drawn && claimed && melds.length === 4 ? 5 : 0);

  let best = -1;
  if (!melds.length && counts.every(n => n % 2 === 0)) best = (11 + medium + suit + loose) * 2 ** fours;
  const pairs = counts.flatMap((n, k) => n >= 2 && (suit || loose || is258(k)) ? [k] : []);
  const shaped = pairs.some(k => onlySets(less(k, 2), 4 - melds.length));
  if (!shaped && !loose) return best;

  let pengs = claimed && melds.every(m => m.type !== 'chi');
  if (melds.length < 4) {
    const rest = less(won, 3);
    pengs &&= melds.length === 3 && !drawn && rest[won] >= 0 && (!!loose || pairs.some(k => rest[k] === 2));
  }
  return Math.max(best, 1 + medium + loose + (shaped ? suit : 0) + (pengs ? 5 : 0));
}

function bruteForce({ hand, tile, wild, source, players }: Claim): number {
  const real = hand.map(kindOf).filter(k => k !== wild);
  const fours = new Set(real.filter(k => real.filter(x => x === k).length === 4)).size;
  const assign = (kinds: Kind[], low: Kind): number => {
    if (kinds.length === hand.length) return judge(kinds, fours, players[0].melds, kindOf(tile), source.type === 'draw');
    let best = -1;
    for (let k = low; k < 34; k++) best = Math.max(best, assign([...kinds, k], k));
    return best;
  };
  return assign(real, 0);
}

test('agrees with brute force on random hands', () => {
  let seed = 7;
  const random = (n: number) => Math.floor((seed = (seed * 48271) % 2147483647) / 2147483647 * n);
  const pick = <T>(items: T[]) => items[random(items.length)];
  let wins = 0;
  let losses = 0;

  for (let i = 0; i < 10000; i++) {
    const wild = random(34);
    const style = pick(['any', 'suit', 'honors', '258', 'pairs']);
    const pool = Array.from({ length: 34 }, (_, k) => k).filter(k => k !== wild
      && (style === 'suit' ? k < 9 : style === 'honors' ? isHonor(k) : style === '258' ? is258(k) : true));
    const left = Array<number>(34).fill(4);
    const deal = (kinds: Kind[]): Tile[] => {
      if (kinds.some(k => !pool.includes(k) || left[k] < kinds.filter(x => x === k).length)) return [];
      return kinds.map(k => k * 4 + --left[k]);
    };
    const group = (): Kind[] => {
      const k = pick(pool);
      return k < 27 && k % 9 < 7 && style !== '258' && random(2) ? [k, k + 1, k + 2] : [k, k, k];
    };

    // Start from a winning hand, mostly.
    const shown = style === 'pairs' ? 0 : random(5);
    const melds: Meld[] = [];
    while (melds.length < shown) {
      const tiles = deal(group());
      if (tiles.length) melds.push({ type: isSame(tiles) ? 'peng' : 'chi', tiles, ...(random(8) && { from: 'b' }) });
    }
    const hand: Tile[] = [];
    while (hand.length < 12 - 3 * shown) hand.push(...deal(style === 'pairs' ? Array<Kind>(2).fill(pick(pool)) : group()));
    while (hand.length < 14 - 3 * shown) hand.push(...deal(Array<Kind>(2).fill(pick(pool))));
    // Then spoil some, and swap in wilds.
    for (let n = random(3); n > 0; n--) hand.splice(random(hand.length), 1, ...[deal([pick(pool)]), deal([pick(pool)])].flat().slice(0, 1));
    if (hand.length !== 14 - 3 * shown) continue;
    const wilds = Math.min(hand.length - 1, i % 300 === 0 ? 4 : i % 60 === 1 ? 3 : random(20) ? random(2) : 2);
    for (let n = 0; n < wilds; n++) hand[n] = wild * 4 + n;

    const claim: Claim = {
      rules: FULL,
      winner: 'a', dealer: 'c', players: [{ id: 'a', melds }, { id: 'b', melds: [] }, { id: 'c', melds: [] }],
      hand, tile: hand.at(-1 - random(hand.length - wilds))!, wild, source: random(2) ? DRAW : discard('c'),
    };
    const result = score(claim);
    const points = result
      ? (1 + 10 * result.big.length + 5 * result.medium.length) * 2 ** result.payments[0].doublings.filter(d => d === 'fourOfAKind').length
      : -1;
    assert.equal(points, bruteForce(claim), JSON.stringify({ hand: hand.map(kindOf), won: kindOf(claim.tile), wild, source: claim.source, melds }));
    if (result) wins++;
    else losses++;
  }
  assert(wins > 500 && losses > 300, `${wins} wins, ${losses} losses`);
});

test('the settings change what wins and what it pays', () => {
  const simple = { wilds: false, specialHands: false, gang: false, anyPair: true };
  const plain = '123d 456d 789b 111c EE';
  assert.equal(hus(plain), undefined); // the pair has to be 2, 5 or 8
  assert.equal(hus(plain, { rules: { anyPair: true } }), '');
  assert.deepEqual(pays(plain, { rules: simple }), { b: 2, c: 1, d: 2 });
  assert.deepEqual(pays(plain, { rules: simple, source: DRAW }), { b: 2, c: 2, d: 4 });
  assert.deepEqual(pays(plain, { rules: { anyPair: true } }), { b: 4, c: 2, d: 4 }); // no wilds used, which doubles

  for (const special of ['11d 22d 44b 66b 77c EE SS', 'EESSWWNNZZFFBB', '258d 258d 258b 258c 25c']) {
    assert.equal(hus(special, { rules: simple }), undefined, special);
  }
  const oneSuit = '123d 456d 789d 111d 22d';
  assert.equal(hus(oneSuit, { source: DRAW }), 'menQianQing qingYiSe');
  assert.equal(hus(oneSuit, { source: DRAW, rules: { specialHands: false } }), '');
  assert.equal(hus('123d 456d 789d 111d 33d', { rules: { specialHands: false } }), undefined); // and now its pair matters

  const withWild = '123d 456d 789b 11c 9c 22c';
  assert.equal(hus(withWild), '');
  assert.equal(hus(withWild, { rules: { wilds: false } }), undefined);
});

test('a hand with four wilds is quick to score', () => {
  const start = performance.now();
  for (let i = 0; i < 20; i++) win('**** 1357d 2468b 19c', { wild: 'E' });
  assert((performance.now() - start) / 20 < 50);
});
