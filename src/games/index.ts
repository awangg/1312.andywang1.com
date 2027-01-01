import type { Game } from '../game.ts';
import { coup } from './coup/index.ts';

export const games = { coup } satisfies Record<string, Game>;
