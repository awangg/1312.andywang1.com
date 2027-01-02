import { KINDS, is258, isHonor, kindOf, suitOf } from './tiles.ts';
import type { Big, Claim, Kind, Medium } from './types.ts';

/** One way to read a winning hand. */
export interface Reading {
  big: Big[];
  medium: Medium[];
  fours: number; // fours of a kind, in seven pairs
}

type Test = (kind: Kind) => boolean;

/**
 * Whether the tiles make this many sets, plus a pair if one is wanted. Wilds only stand for kinds that
 * pass `allowed`. They fill gaps, and never replace a real tile that is there: swapping the two changes nothing.
 */
function arranges(counts: number[], wilds: number, sets: number, pair: boolean, allowed: Test, pairOk: Test): boolean {
  const k = counts.findIndex(n => n > 0);
  if (k < 0) return wilds === sets * 3 + (pair ? 2 : 0); // wilds alone can make any set or pair

  const take = (kinds: Kind[]) => {
    const rest = [...counts];
    let left = wilds;
    for (const kind of kinds) {
      if (rest[kind]) rest[kind]--;
      else if (left && allowed(kind)) left--;
      else return false;
    }
    const isPair = kinds.length === 2;
    return arranges(rest, left, sets - (isPair ? 0 : 1), pair && !isPair, allowed, pairOk);
  };

  if (pair && pairOk(k) && take([k, k])) return true;
  if (!sets) return false;
  if (take([k, k, k])) return true;
  // k is the lowest real tile, but wilds can stand for lower ones.
  return !isHonor(k) && [k - 2, k - 1, k].some(low =>
    low >= 0 && suitOf(low) === suitOf(k) && suitOf(low + 2) === suitOf(k) && take([low, low + 1, low + 2]));
}

/** Every way the hand wins that could pay differently, or none if it does not win. */
export function readings({ winner, players, hand, tile, wild, source, rules }: Claim): Reading[] {
  const { melds } = players.find(p => p.id === winner)!;
  const sets = 4 - melds.length;
  if (sets < 0 || hand.length !== sets * 3 + 2) return [];

  const counts = Array<number>(KINDS).fill(0);
  for (const t of hand) counts[kindOf(t)]++;
  const wilds = wild === undefined ? 0 : counts[wild];
  if (wild !== undefined) counts[wild] = 0;

  const plainPair: Test = rules.anyPair ? () => true : is258;
  if (!rules.specialHands) {
    return arranges(counts, wilds, sets, true, () => true, plainPair) ? [{ big: [], medium: [], fours: 0 }] : [];
  }

  const drawn = source.type === 'draw';
  const claimed = melds.every(m => m.from !== undefined);
  const medium: Medium[] = [];
  if (drawn && melds.every(m => m.from === undefined)) medium.push('menQianQing');
  if (!drawn && claimed && !sets) medium.push('quanQiuRen');

  // For peng peng hu with three sets shown, the winning tile has to complete the fourth. This is what that leaves.
  const won = kindOf(tile);
  const gaps = Math.max(0, 3 - counts[won]);
  const triplets = claimed && melds.every(m => m.type !== 'chi');
  const completes = triplets && sets === 1 && !drawn && won !== wild && gaps <= wilds;
  const afterTriplet = counts.map((n, k) => k === won ? n - (3 - gaps) : n);

  const sevenPairs = !melds.length && counts.filter(n => n % 2).length <= wilds;
  const fours = counts.filter(n => n === 4).length;

  // The suit and number hus the real tiles allow, shown ones included. Wilds then have to fit in with them.
  const real = [...hand.map(kindOf).filter(k => k !== wild), ...melds.flatMap(m => m.tiles.map(kindOf))];
  const inSuit: Test = k => !isHonor(k) && suitOf(k) === suitOf(real[0]);
  const options: { big: Big[]; allowed: Test; anyShape?: boolean }[] = [
    { big: [], allowed: () => true },
    { big: ['qingYiSe'], allowed: inSuit },
    { big: ['fengYiSe'], allowed: isHonor, anyShape: true },
    { big: ['jiangYiSe'], allowed: is258, anyShape: true },
    { big: ['qingYiSe', 'jiangYiSe'], allowed: k => inSuit(k) && is258(k) },
  ];

  const found: Reading[] = [];
  for (const { big, allowed, anyShape } of options) {
    if (!real.every(allowed)) continue;
    const pairOk: Test = big.length ? () => true : plainPair;
    const fits = (tiles: number[], spare: number, n: number) => anyShape || arranges(tiles, spare, n, true, allowed, pairOk);
    if (fits(counts, wilds, sets)) {
      const pengPengHu = triplets && (!sets || (completes && fits(afterTriplet, wilds - gaps, 0)));
      found.push({ big, medium: pengPengHu ? [...medium, 'pengPengHu'] : medium, fours: 0 });
    }
    if (sevenPairs) found.push({ big: [...big, 'sevenPairs'], medium, fours });
  }
  return found;
}
