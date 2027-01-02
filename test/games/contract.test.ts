import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Game } from '../../src/game.ts';
import { games } from '../../src/games/index.ts';

// What src/game.ts asks of every game, whatever its rules are.

/** So that changing a state, instead of returning a new one, throws. */
function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

function check(game: Game, state: unknown, players: string[]) {
  assert.deepEqual(structuredClone(state), state, 'State is plain data');
  assert.ok(Object.hasOwn(game.timers, game.decision(state).timer), 'The decision uses one of the timers');
  for (const id of [...players, 'someone who just joined']) {
    const view = JSON.parse(JSON.stringify(game.view(state, id, id => `Name of ${id}`)));
    assert.ok(view.players.every((p: any) => p.id && p.name === `Name of ${p.id}`), 'The shell needs ids and names');
  }
  return freeze(state);
}

for (const [id, game] of Object.entries(games)) {
  const tables = [game.minPlayers, game.maxPlayers].map(n => Array.from({ length: n }, (_, i) => `p${i}`));

  test(`${id}: every timer starts on one of its choices`, () => {
    assert.ok(game.minPlayers <= game.maxPlayers);
    for (const { choices, default: start } of Object.values(game.timers)) assert.ok(choices.includes(start));
  });

  test(`${id}: games end even if nobody ever answers, and the next one follows on`, () => {
    for (const players of tables) {
      let previous: unknown;
      for (let round = 0; round < 3; round++) {
        let state = check(game, game.newGame(players, previous, game.settings), players);
        for (let turn = 0; !game.isOver(state); turn++) {
          assert.ok(turn < 2000, 'It never ends');
          const next = check(game, game.timeOut(state), players);
          assert.notEqual(game.decision(next).key, game.decision(state).key, 'The clock has to restart');
          state = next;
        }
        previous = state;
      }
    }
  });

  test(`${id}: anyone can leave at any point`, () => {
    for (const players of tables) {
      for (let wait = 0; wait < 30; wait++) {
        let state = check(game, game.newGame(players, undefined, game.settings), players);
        for (let turn = 0; turn < wait && !game.isOver(state); turn++) state = check(game, game.timeOut(state), players);
        for (let i = 0; i < players.length && !game.isOver(state); i++) {
          state = check(game, game.leave(state, players[(i + wait) % players.length]), players);
        }
        assert.ok(game.isOver(state), 'It ends once everyone has left');
      }
    }
  });
}
