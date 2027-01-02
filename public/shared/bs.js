// The facts of BS that both the server and the browser need.

/** The most cards in one play. */
export const MOST = 4;

/**
 * The rank claimed `turns` after this one. They go around from 1 (an ace) to 13 (a king).
 * @type {(rank: number, turns?: number) => number}
 */
export const rankAfter = (rank, turns = 1) => (rank - 1 + turns) % 13 + 1;
