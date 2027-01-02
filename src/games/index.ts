import type { Game } from '../game.ts';
import { bs } from './bs/index.ts';
import { coup } from './coup/index.ts';
import { mahjong } from './mahjong/index.ts';

/** By id, which is also the name of the game's folder in public/games/. */
export const games: Record<string, Game> = { coup, mahjong, bs };
