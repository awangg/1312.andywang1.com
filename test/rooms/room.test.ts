import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Game } from '../../src/game.ts';
import { Registry } from '../../src/rooms/registry.ts';
import { Room, type Connection } from '../../src/rooms/room.ts';

// Rooms without a server. test/server.test.ts covers the same rules over real sockets.

/** Ends once anyone moves. Anyone who ever played is listed by name. */
const quick: Game<{ everyone: string[]; over: boolean }> = {
  minPlayers: 1,
  maxPlayers: 2,
  timers: {},
  newGame: (players, previous) => ({ everyone: [...new Set([...previous?.everyone ?? [], ...players])], over: false }),
  apply: state => ({ ...state, over: true }),
  timeOut: state => state,
  leave: state => ({ ...state, over: true }),
  isOver: state => state.over,
  decision: state => ({ key: String(state.over), timer: 'none' }),
  view: (state, _, nameOf) => ({ names: state.everyone.map(nameOf) }),
};

function browser() {
  const sent: any[] = [];
  const connection: Connection = { address: '10.0.0.1', send: message => { sent.push(message); }, close: () => {} };
  return { connection, last: () => sent.at(-1), seat: () => connection.place!.seat };
}

test('names outlast the players who leave, until another game is picked', () => {
  const room = new Room('BCDF', '10.0.0.1', { quick: quick as Game });
  const [ann, bo, cy] = [browser(), browser(), browser()];
  room.join(ann.connection, 'Ann');
  room.join(bo.connection, 'Bo');
  room.pick(ann.seat(), 'quick');
  assert.throws(() => room.join(cy.connection, 'Cy'), /full/);
  room.start(ann.seat());
  room.leave(bo.seat());
  assert.deepEqual([bo.last(), bo.connection.place], [{ type: 'left' }, undefined]);
  room.join(cy.connection, 'Cy');
  room.start(ann.seat());
  assert.deepEqual(cy.last().game.names, ['Ann', 'Bo', 'Cy']);
  room.move(cy.seat(), {});
  room.pick(ann.seat(), 'quick');
  room.start(ann.seat());
  assert.deepEqual(cy.last().game.names, ['Ann', 'Cy']);
});

test('rooms close once everyone has been away for a while', () => {
  mock.timers.enable({ apis: ['Date'] });
  try {
    const rooms = new Registry({ quick: quick as Game });
    const ann = browser();
    rooms.create(ann.connection, 'Ann');
    const { code, token } = { code: ann.connection.place!.room.code, token: ann.seat().token };
    const check = (minutes: number) => {
      mock.timers.tick(minutes * 60_000);
      rooms.closeIdle();
    };
    check(60);
    ann.connection.place!.room.disconnect(ann.seat());
    check(1); // it starts counting when it first notices
    check(9);
    rooms.rejoin(ann.connection, code, token);
    check(9);
    ann.connection.place!.room.disconnect(ann.seat());
    check(1);
    check(11);
    assert.throws(() => rooms.rejoin(ann.connection, code, token), /no longer/);
  } finally {
    mock.timers.reset();
  }
});
