import { kindOf } from './tiles.ts';
import type { Claim, Doubling, Meld, Payment, Result } from './types.ts';
import { readings, type Reading } from './win.ts';

/** What everyone pays, under the reading that pays the winner most. Undefined if the hand does not win. */
export function score(claim: Claim): Result | undefined {
  const { winner, hand, tile, source } = claim;
  const results = readings(claim).map(reading =>
    ({ winner, hand, tile, source, big: reading.big, medium: reading.medium, payments: payments(claim, reading) }));
  return results.sort((a, b) => sum(b) - sum(a))[0];
}

const sum = (result: Result) => result.payments.reduce((total, p) => total + p.total, 0);
const gangs = (melds: Meld[]) => melds.filter(m => m.type === 'gang').length;
const repeat = (doubling: Doubling, times: number) => Array<Doubling>(times).fill(doubling);

function payments({ winner, dealer, players, hand, wild, source }: Claim, { big, medium, fours }: Reading): Payment[] {
  const drawn = source.type === 'draw';
  const bonus = 10 * big.length + 5 * medium.length;
  const shared = [
    ...repeat('winnerGang', gangs(players.find(p => p.id === winner)!.melds)),
    ...repeat('ying', wild === undefined || hand.some(t => kindOf(t) === wild) ? 0 : 1),
    ...repeat('fourOfAKind', fours),
    ...repeat('gangDraw', drawn && source.gang ? 1 : 0),
  ];
  return players.filter(p => p.id !== winner).map(({ id, melds }) => {
    const base = (winner === dealer || id === dealer ? 2 : 1) * (drawn || source.from === id ? 2 : 1);
    const doublings = [...shared, ...repeat('ownGang', gangs(melds))];
    return { player: id, base, doublings, total: (base + bonus) * 2 ** doublings.length };
  });
}
