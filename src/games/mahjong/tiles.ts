import type { Kind, Tile } from './types.ts';

export const TILES = 136;
export const KINDS = 34;
export const HONORS = 27; // the first honor

export const kindOf = (tile: Tile): Kind => Math.floor(tile / 4);

/** 0 dots, 1 bamboo, 2 characters, 3 honors. */
export const suitOf = (kind: Kind) => Math.floor(kind / 9);
export const isHonor = (kind: Kind) => kind >= HONORS;
/** A 2, 5 or 8 of any suit. */
export const is258 = (kind: Kind) => !isHonor(kind) && kind % 3 === 1;

/** The kind that is wild when this one is flipped. */
export function wildAfter(kind: Kind): Kind {
  if (isHonor(kind)) return kind === KINDS - 1 ? HONORS : kind + 1;
  return kind % 9 === 8 ? kind - 8 : kind + 1;
}

/** All of one kind, for a peng or gang. Does not check how many there are. */
export const isSame = (tiles: Tile[]) => tiles.every(t => kindOf(t) === kindOf(tiles[0]));

/** Three in a row in one suit, in any order. */
export function isStraight(tiles: Tile[]): boolean {
  const [a, b, c] = tiles.map(kindOf).sort((x, y) => x - y);
  return tiles.length === 3 && !isHonor(c) && suitOf(a) === suitOf(c) && b === a + 1 && c === b + 1;
}
