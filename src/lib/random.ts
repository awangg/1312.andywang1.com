import { randomInt } from 'node:crypto';

/** From 0 up to but not including 1, like Math.random. Tests pass their own, to be repeatable. */
export type Random = () => number;

/** Like Math.random, but nobody can work out what comes next from what they have seen. */
export const secure: Random = () => randomInt(2 ** 32) / 2 ** 32;

/** A whole number from 0 up to but not including `count`. */
export const below = (count: number, random: Random) => Math.floor(random() * count);

/** Shuffles the array itself, and returns it. */
export function shuffle<T>(items: T[], random: Random): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = below(i + 1, random);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
