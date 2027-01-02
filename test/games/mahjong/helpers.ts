import { FULL, type State } from '../../../src/games/mahjong/engine.ts';
import type { Kind, Rules, Tile } from '../../../src/games/mahjong/types.ts';

/** Kinds written like '123d 55b 7c 1z': dots, bamboo, characters, and z for honors, where 1-7 is east to bai. */
export const kinds = (text: string): Kind[] =>
  [...text.matchAll(/(\d+)([dbcz])/g)].flatMap(([, digits, suit]) => [...digits].map(n => 'dbcz'.indexOf(suit) * 9 + Number(n) - 1));

export const SIMPLE: Rules = { wilds: false, specialHands: false, gang: false, anyPair: true };

interface Setup {
  rules?: Rules;
  flipped?: string; // the next kind is wild; fa unless given, so bai is wild
  melds?: Record<string, [type: 'chi' | 'peng' | 'gang', tiles: string, from?: string][]>;
  next?: string; // what will be drawn first
  last?: string; // and the gang replacements, the first one last
  wall?: number; // tiles left
  dealer?: string;
}

/** A hand in play on a's turn, where a just drew the last tile given. Unused tiles are in the wall. */
export function game(hands: Record<string, string>, { rules = FULL, flipped = '6z', melds = {}, next = '', last = '', wall, dealer = 'a' }: Setup = {}): State {
  const left = new Set(Array.from({ length: 136 }, (_, i) => i));
  const take = (text: string): Tile[] => kinds(text).map(kind => {
    const tile = [0, 1, 2, 3].map(copy => kind * 4 + copy).find(t => left.delete(t));
    if (tile === undefined) throw new Error(`Too many copies in ${text}`);
    return tile;
  });
  const ids = Object.keys(hands);
  const [flip] = rules.wilds ? take(flipped) : [];
  const players = ids.map(id => ({
    id,
    hand: take(hands[id]),
    melds: (melds[id] ?? []).map(([type, tiles, from]) => ({ type, tiles: take(tiles), ...(from && { from }) })),
    gone: false,
  }));
  const first = take(next);
  const end = take(last);
  const middle = [...left];
  const discards = wall === undefined ? [] : middle.splice(wall - first.length - end.length);
  const wild = flip === undefined ? undefined : { 8: 0, 17: 9, 26: 18, 33: 27 }[flip >> 2] ?? (flip >> 2) + 1;
  return {
    rules,
    players,
    dealer: ids.indexOf(dealer),
    turn: 0,
    discards,
    dice: [1, 2],
    die: 0,
    start: 35,
    ...(flip !== undefined && { flipped: flip, wild }),
    wall: [...first, ...middle, ...end],
    front: rules.wilds ? 53 : 52,
    back: 0,
    drawn: players[0].hand.at(-1),
    gangDraw: false,
    phase: { name: 'turn' },
    events: [],
    moves: 1,
    scores: { players: ids, hands: [] },
  };
}
