import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, afterEach, before, mock, test } from 'node:test';
import { WebSocket } from 'ws';
import type { Game } from '../src/game.ts';
import { games } from '../src/games/index.ts';
import { server } from '../src/server.ts';

let port: number;
const open: WebSocket[] = [];

before(async () => {
  server.listen(0);
  await once(server, 'listening');
  port = (server.address() as AddressInfo).port;
});
// Everyone leaves, so the next test starts with no rooms.
afterEach(async () => {
  await Promise.all(open.splice(0).filter(s => s.readyState === WebSocket.OPEN).map(socket => {
    socket.send(JSON.stringify({ type: 'leave' }));
    socket.close();
    return once(socket, 'close');
  }));
});
after(() => server.close());

async function connect() {
  const socket = new WebSocket(`ws://localhost:${port}`);
  open.push(socket);
  const inbox: any[] = [];
  let wake = () => {};
  socket.on('message', data => {
    inbox.push(JSON.parse(data.toString()));
    wake();
  });
  await once(socket, 'open');
  return {
    socket,
    send: (message: object) => socket.send(JSON.stringify(message)),
    /** Reads messages in order until one matches. */
    async until(type: string, matches: (m: any) => unknown = () => true) {
      const timeout = AbortSignal.timeout(2000);
      while (true) {
        while (inbox.length) {
          const message = inbox.shift();
          if (message.type === type && matches(message)) return message;
        }
        await new Promise<void>((resolve, reject) => {
          wake = resolve;
          timeout.onabort = () => reject(new Error(`Timed out waiting for ${type}`));
        });
      }
    },
  };
}

/** Seats the named players in a new room, with no game picked; the first is the host. */
async function newRoom(...names: string[]) {
  const clients = [];
  let code = '';
  for (const name of names) {
    const client = await connect();
    client.send(code ? { type: 'join', code: code.toLowerCase(), name } : { type: 'create', name });
    const joined = await client.until('joined');
    code = joined.code;
    const { you } = await client.until('state');
    clients.push({ ...client, id: you as string, token: joined.token as string });
  }
  return { code, clients };
}

/** A new room where the host has picked Coup. */
async function lobby(...names: string[]) {
  const room = await newRoom(...names);
  room.clients[0].send({ type: 'pick', game: 'coup' });
  for (const client of room.clients) await client.until('state', m => m.gameId === 'coup');
  return room;
}

test('the host picks the game, and can pick again until it starts', async () => {
  const { clients: [ann, bo] } = await newRoom('Ann', 'Bo');
  ann.send({ type: 'start' });
  assert.match((await ann.until('error')).message, /Choose a game first/);
  bo.send({ type: 'pick', game: 'coup' });
  assert.match((await bo.until('error')).message, /Only the host/);
  for (const game of ['chess', 'constructor', undefined, ['coup']]) {
    ann.send({ type: 'pick', game });
    assert.match((await ann.until('error')).message, /from the list/);
  }
  ann.send({ type: 'pick', game: 'coup' });
  await bo.until('state', m => m.gameId === 'coup');
  ann.send({ type: 'pick', game: null });
  await bo.until('state', m => !m.gameId);
  ann.send({ type: 'pick', game: 'coup' });
  ann.send({ type: 'start' });
  await ann.until('state', m => m.game);
  ann.send({ type: 'pick', game: null });
  assert.match((await ann.until('error')).message, /already started/);
});

test('after a game, the host can go back to choosing', async () => {
  const { code, clients: [ann, bo] } = await lobby('Ann', 'Bo');
  ann.send({ type: 'start' });
  await ann.until('state', m => m.game);
  bo.send({ type: 'leave' });
  await ann.until('state', m => m.game.phase.name === 'over');
  ann.send({ type: 'pick', game: null });
  const state = await ann.until('state');
  assert.deepEqual([state.gameId, state.game, state.players.length], [undefined, undefined, 1]);

  bo.send({ type: 'join', code, name: 'Bo' });
  await bo.until('joined');
  ann.send({ type: 'pick', game: 'coup' });
  ann.send({ type: 'start' });
  assert.equal((await ann.until('state', m => m.game)).game.players.length, 2);
});

test('a room fills up even before a game is picked', async () => {
  const { code } = await newRoom('A', 'B', 'C', 'D', 'E', 'F');
  const guest = await connect();
  guest.send({ type: 'join', code, name: 'G' });
  assert.match((await guest.until('error')).message, /full/);
});

test('players see their own hand and nothing else that is secret', async () => {
  const { clients } = await lobby('Ann', 'Bo', 'Cy');
  clients[0].send({ type: 'start' });
  for (const client of clients) {
    const state = await client.until('state', m => m.game);
    assert.equal(state.game.deck, 9);
    for (const p of state.game.players) {
      assert.equal(p.cards, 2);
      assert.equal(p.hand?.length, p.id === client.id ? 2 : undefined);
    }
    assert.ok(!clients.some(c => JSON.stringify(state).includes(c.token)));
  }
});

test('a whole game can be played, then restarted', async () => {
  const { clients } = await lobby('Ann', 'Bo');
  clients[0].send({ type: 'start' });
  let state = await clients[0].until('state', m => m.game);
  while (state.game.phase.name !== 'over') {
    const { phase, turn, players } = state.game;
    const id = phase.name === 'lose' ? phase.player : turn;
    const target = players.find((p: any) => p.id !== id).id;
    const rich = players.find((p: any) => p.id === id).coins >= 7;
    const move = phase.name === 'lose' ? { type: 'lose', card: 0 }
      : { type: 'action', ...(rich ? { action: 'coup', target } : { action: 'income' }) };
    clients.find(c => c.id === id)!.send({ type: 'move', move });
    state = await clients[0].until('state');
  }
  clients[0].send({ type: 'start' });
  assert.equal((await clients[0].until('state')).game.phase.name, 'action');
});

test('a token gets a player back into their seat', async () => {
  const { code, clients: [ann, bo] } = await lobby('Ann', 'Bo');
  ann.send({ type: 'start' });
  const { game } = await bo.until('state', m => m.game);
  bo.socket.close();
  await ann.until('state', m => m.players.some((p: any) => !p.online));

  const back = await connect();
  back.send({ type: 'rejoin', code, token: 'wrong' });
  assert.match((await back.until('error')).message, /no longer/);
  back.send({ type: 'rejoin', code, token: bo.token });
  const state = await back.until('state');
  assert.equal(state.you, bo.id);
  assert.deepEqual(state.game, game);

  const tab = await connect();
  tab.send({ type: 'rejoin', code, token: bo.token });
  const [closeCode] = await once(back.socket, 'close');
  assert.equal(closeCode, 4000);
  assert.ok((await tab.until('state')).players.every((p: any) => p.online));
});

test('only the host can start and remove players', async () => {
  const { code, clients: [ann, bo, cy] } = await lobby('Ann', 'Bo', 'Cy');
  bo.send({ type: 'start' });
  assert.match((await bo.until('error')).message, /Only the host/);
  bo.send({ type: 'remove', player: cy.id });
  assert.match((await bo.until('error')).message, /Only the host/);

  ann.send({ type: 'start' });
  await ann.until('state', m => m.game);
  ann.send({ type: 'remove', player: cy.id });
  await cy.until('left');
  const state = await ann.until('state', m => m.players.length === 2);
  const gone = state.game.players.find((p: any) => p.id === cy.id);
  assert.deepEqual([gone.name, gone.cards], ['Cy', 0]);
  cy.send({ type: 'rejoin', code, token: cy.token });
  assert.match((await cy.until('error')).message, /no longer/);

  ann.send({ type: 'leave' });
  const last = await bo.until('state', m => m.players.length === 1);
  assert.equal(last.host, bo.id);
  assert.deepEqual(last.game.phase, { name: 'over', winner: bo.id });
});

test('the clock decides for players who take too long', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { clients } = await lobby('Ann', 'Bo', 'Cy');
    const [ann] = clients;
    ann.send({ type: 'start' });
    const start = await ann.until('state', m => m.game);
    assert.deepEqual(start.clock, { total: 20_000, left: 20_000 });
    mock.timers.tick(20_000);
    const next = await ann.until('state');
    assert.notEqual(next.game.turn, start.game.turn);
    assert.equal(next.game.players.find((p: any) => p.id === start.game.turn).coins, 3);

    // One answer does not restart the clock for the others.
    clients.find(c => c.id === next.game.turn)!.send({ type: 'move', move: { type: 'action', action: 'tax' } });
    const claim = await ann.until('state');
    assert.deepEqual(claim.clock, { total: 20_000, left: 20_000 });
    mock.timers.tick(15_000);
    clients.find(c => c.id === claim.game.phase.waiting[0])!.send({ type: 'move', move: { type: 'pass' } });
    assert.deepEqual((await ann.until('state')).clock, { total: 20_000, left: 5_000 });
    mock.timers.tick(5_000);
    assert.equal((await ann.until('state')).game.phase.name, 'action');
  } finally {
    mock.timers.reset();
  }
});

test('the host can change the timer or turn it off before a game', async () => {
  const { clients: [ann, bo] } = await lobby('Ann', 'Bo');
  bo.send({ type: 'turnTimer', seconds: 0 });
  assert.match((await bo.until('error')).message, /Only the host/);
  for (const [type, seconds] of [['turnTimer', 60], ['turnTimer', '10'], ['claimTimer', 10]]) { // Coup has no claim timer
    ann.send({ type, seconds });
    assert.match((await ann.until('error')).message, /Choose a time/);
  }
  ann.send({ type: 'turnTimer', seconds: 10 });
  const { turnTimer, claimTimer } = await ann.until('state', m => m.turnTimer.seconds === 10);
  assert.deepEqual([turnTimer.choices, claimTimer], [[0, 10, 15, 20, 25, 30], undefined]);
  ann.send({ type: 'turnTimer', seconds: 0 });
  await ann.until('state', m => m.turnTimer.seconds === 0);
  ann.send({ type: 'start' });
  assert.equal((await ann.until('state', m => m.game)).clock, undefined);
  ann.send({ type: 'turnTimer', seconds: 10 });
  assert.match((await ann.until('error')).message, /already started/);
});

/** A game that counts its rounds and remembers everyone who ever played. Moves just set the phase. */
interface Tally { round: number; everyone: string[]; phase: 'turn' | 'claims' | 'over' }
const tally: Game<Tally, { phase: Tally['phase'] }> = {
  maxPlayers: 4,
  turnTimer: { choices: [0, 60, 120], default: 60 },
  claimTimer: { choices: [5, 10], default: 10 },
  newGame: (players, previous) => ({
    round: (previous?.round ?? 0) + 1,
    everyone: [...new Set([...(previous?.everyone ?? []), ...players])],
    phase: 'turn',
  }),
  apply: (state, _, { phase }) => ({ ...state, phase }),
  timeOut: state => ({ ...state, phase: 'turn' }),
  leave: state => ({ ...state, phase: 'over' }),
  isOver: state => state.phase === 'over',
  decision: state => state.phase,
  claiming: state => state.phase === 'claims',
  view: (state, _, nameOf) => ({ ...state, names: state.everyone.map(nameOf) }),
};

/** A new room where the host has picked the game above. */
async function tallyRoom(...names: string[]) {
  games.tally = tally as Game;
  const room = await newRoom(...names);
  room.clients[0].send({ type: 'pick', game: 'tally' });
  for (const client of room.clients) await client.until('state', m => m.gameId === 'tally');
  return room;
}

test('claims have their own timer, even with the turn timer off', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { clients: [ann, bo] } = await tallyRoom('Ann', 'Bo');
    bo.send({ type: 'claimTimer', seconds: 5 });
    assert.match((await bo.until('error')).message, /Only the host/);
    for (const seconds of [0, 7, '5', undefined]) {
      ann.send({ type: 'claimTimer', seconds });
      assert.match((await ann.until('error')).message, /Choose a time/);
    }
    ann.send({ type: 'turnTimer', seconds: 0 });
    assert.deepEqual((await ann.until('state', m => m.turnTimer.seconds === 0)).claimTimer, { choices: [5, 10], seconds: 10 });
    ann.send({ type: 'claimTimer', seconds: 5 });
    await ann.until('state', m => m.claimTimer.seconds === 5);

    ann.send({ type: 'start' });
    assert.equal((await ann.until('state', m => m.game)).clock, undefined);
    ann.send({ type: 'claimTimer', seconds: 10 });
    assert.match((await ann.until('error')).message, /already started/);
    ann.send({ type: 'move', move: { phase: 'claims' } });
    assert.deepEqual((await ann.until('state')).clock, { total: 5_000, left: 5_000 });
    mock.timers.tick(5_000);
    const after = await ann.until('state');
    assert.deepEqual([after.game.phase, after.clock], ['turn', undefined]);
  } finally {
    mock.timers.reset();
  }
});

test('each game brings its own timers', async () => {
  const { clients: [ann] } = await tallyRoom('Ann');
  const timers = ({ turnTimer, claimTimer }: any) => [turnTimer?.seconds, claimTimer?.seconds];
  ann.send({ type: 'turnTimer', seconds: 120 });
  assert.deepEqual(timers(await ann.until('state')), [120, 10]);
  ann.send({ type: 'pick', game: 'coup' });
  assert.deepEqual(timers(await ann.until('state')), [20, undefined]);
  ann.send({ type: 'pick', game: 'tally' });
  assert.deepEqual(timers(await ann.until('state')), [60, 10]);
  ann.send({ type: 'pick', game: null });
  assert.deepEqual(timers(await ann.until('state')), [undefined, undefined]);
  ann.send({ type: 'turnTimer', seconds: 60 });
  assert.match((await ann.until('error')).message, /Choose a game first/);
});

test('a new game follows on from the last, and still knows who left', async () => {
  const { code, clients: [ann, bo] } = await tallyRoom('Ann', 'Bo');
  ann.send({ type: 'start' });
  await ann.until('state', m => m.game);
  bo.send({ type: 'leave' });
  await ann.until('state', m => m.game?.phase === 'over');

  // Cy comes and goes between games, so never plays.
  const cy = await connect();
  cy.send({ type: 'join', code, name: 'Cy' });
  await cy.until('joined');
  cy.send({ type: 'leave' });
  await cy.until('left');

  const dee = await connect();
  dee.send({ type: 'join', code, name: 'Dee' });
  await dee.until('joined');
  for (const round of [2, 3]) {
    ann.send({ type: 'start' });
    const { game, players } = await ann.until('state', m => m.game?.round === round);
    assert.deepEqual(game.names, ['Ann', 'Bo', 'Dee']);
    assert.equal(players.length, 2);
    ann.send({ type: 'move', move: { phase: 'over' } });
    await ann.until('state', m => m.game.phase === 'over');
  }

  ann.send({ type: 'pick', game: 'tally' });
  await ann.until('state', m => !m.game);
  ann.send({ type: 'start' });
  const { game } = await ann.until('state', m => m.game);
  assert.deepEqual([game.round, game.names], [1, ['Ann', 'Dee']]);
});

test('another player hosts while the host is offline', async () => {
  const { code, clients: [ann, bo] } = await lobby('Ann', 'Bo');
  ann.socket.close();
  await bo.until('state', m => m.host === bo.id);
  const back = await connect();
  back.send({ type: 'rejoin', code, token: ann.token });
  await bo.until('state', m => m.host === ann.id);
});

test('only three rooms can be open at once', async () => {
  const { code } = await lobby('Ann');
  await lobby('Bo');
  const { clients: [cy] } = await lobby('Cy');

  const guest = await connect();
  guest.send({ type: 'create', name: 'Dee' });
  assert.match((await guest.until('error')).message, /in use/);
  guest.send({ type: 'join', code, name: 'Dee' });
  await guest.until('joined');

  cy.send({ type: 'leave' });
  await cy.until('left');
  cy.send({ type: 'create', name: 'Cy' });
  await cy.until('joined');
});

test('bad requests get an error and change nothing', async () => {
  const { code, clients: [ann] } = await lobby('Ann');
  ann.send({ type: 'start' });
  assert.match((await ann.until('error')).message, /2-6/);
  ann.send({ type: 'move', move: { type: 'pass' } });
  assert.match((await ann.until('error')).message, /not started/);
  ann.socket.send('not json');
  await ann.until('error');
  ann.socket.send('null');
  await ann.until('error');

  const guest = await connect();
  for (const [message, error] of [
    [{ type: 'start' }, /Join a room/],
    [{ type: 'join', code: 'AAAA', name: 'Bo' }, /not found/],
    [{ type: 'join', code, name: '  ' }, /Enter a name/],
    [{ type: 'join', code, name: 'ann' }, /taken/],
  ] as const) {
    guest.send(message);
    assert.match((await guest.until('error')).message, error);
  }
});

test('files in public/ are served, and nothing outside it', async () => {
  for (const path of ['/', '/shell.js', '/games/coup/client.js', '/games/mahjong/client.js', '/assets/coup/duke.svg', '/assets/entrance.jpg']) {
    assert.equal((await fetch(`http://localhost:${port}${path}`)).status, 200);
  }
  for (const path of ['/..%2fpackage.json', '/%2e%2e/src/server.ts', '/..%5cpackage.json', '/games/..%2f..%2fpackage.json', '/games/%2e%2e/%2e%2e/src/server.ts', '/games//shell.js', '/games/coup', '/missing.html']) {
    assert.equal((await fetch(`http://localhost:${port}${path}`)).status, 404);
  }
});
