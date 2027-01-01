import { randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Game } from './game.ts';
import { games } from './games/index.ts';

const PING_MS = 30_000;
const MAX_ROOMS = 3;
const IDLE_ROOM_MS = 10 * 60_000; // short, because an abandoned room takes up a place
const TIMERS = [0, 10, 15, 20, 25, 30, 60, 120]; // seconds per decision; 0 is off
const CLAIM_TIMERS = [5, 10, 15, 20]; // while a game is claiming; it can't be off
const DEFAULT_TIMER = 20;
const MAX_GONE = 50; // how many players who left a room keeps the names of
const MAX_SEATS = Math.max(...Object.values(games).map(g => g.maxPlayers)); // until a game is picked
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words

interface Seat {
  id: string; // public
  token: string; // secret: lets this browser rejoin
  name: string;
  socket?: WebSocket;
  played?: boolean; // since the game was picked, so its state may mention them
  gone?: boolean; // left after playing; kept so the game can still show their name
}

interface Room {
  code: string;
  seats: Seat[];
  gameId?: string; // a key of games, once the host has picked one
  state?: unknown; // of the current or last game, so only set if gameId is; change it with setState
  timer: number; // one of TIMERS
  claimTimer: number; // one of CLAIM_TIMERS
  clock?: { total: number; endsAt: number; timeout: NodeJS.Timeout }; // in ms
  idleSince?: number;
}

type Message =
  | { type: 'create'; name: string }
  | { type: 'join'; code: string; name: string }
  | { type: 'rejoin'; code: string; token: string }
  | { type: 'pick'; game: string | null } // null goes back to choosing
  | { type: 'start' }
  | { type: 'timer' | 'claimTimer'; seconds: number }
  | { type: 'remove'; player: string }
  | { type: 'leave' }
  | { type: 'move'; move: unknown };

const rooms = new Map<string, Room>();
const seated = new Map<WebSocket, { room: Room; seat: Seat }>();

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

const send = (socket: WebSocket | undefined, message: object) => socket?.send(JSON.stringify(message));
const active = (room: Room) => room.seats.filter(s => !s.gone);
const gameOf = (room: Room): Game | undefined => room.gameId === undefined ? undefined : games[room.gameId];
const playing = (room: Room) => room.state !== undefined && !gameOf(room)!.isOver(room.state);

/** The longest-seated player who is online, so a room never gets stuck without a host. */
const hostOf = (room: Room) => active(room).find(s => s.socket) ?? active(room)[0];

function setState(room: Room, state: unknown) {
  const game = gameOf(room)!;
  const same = room.state !== undefined && game.decision(room.state) === game.decision(state);
  room.state = state;
  if (same) return;
  stopClock(room);
  const seconds = game.claiming?.(state) ? room.claimTimer : room.timer;
  if (!seconds || !playing(room)) return;
  const total = seconds * 1000;
  const timeout = setTimeout(() => {
    setState(room, game.timeOut(room.state));
    broadcast(room);
  }, total).unref();
  room.clock = { total, endsAt: Date.now() + total, timeout };
}

function stopClock(room: Room) {
  clearTimeout(room.clock?.timeout);
  room.clock = undefined;
}

function deleteRoom(room: Room) {
  stopClock(room);
  rooms.delete(room.code);
}

/** Everything one player may see: no tokens, and only their own view of the game. */
function view(room: Room, seat: Seat) {
  const { state, clock } = room;
  return {
    type: 'state',
    code: room.code,
    you: seat.id,
    host: hostOf(room).id,
    players: active(room).map(s => ({ id: s.id, name: s.name, online: !!s.socket })),
    timer: room.timer,
    claimTimer: room.claimTimer,
    clock: clock && { total: clock.total, left: clock.endsAt - Date.now() }, // not a time of day, since devices disagree on it
    gameId: room.gameId,
    game: state === undefined ? undefined : gameOf(room)!.view(state, seat.id, id => room.seats.find(s => s.id === id)?.name ?? 'Someone'),
  };
}

function broadcast(room: Room) {
  for (const seat of active(room)) send(seat.socket, view(room, seat));
}

function sit(socket: WebSocket, room: Room, seat: Seat) {
  seat.socket = socket;
  seated.set(socket, { room, seat });
  send(socket, { type: 'joined', code: room.code, token: seat.token });
  broadcast(room);
}

function addSeat(socket: WebSocket, room: Room, name: unknown) {
  const clean = String(name ?? '').trim().slice(0, 20);
  check(clean, 'Enter a name');
  check(!playing(room), 'That game has already started');
  check(active(room).length < (gameOf(room)?.maxPlayers ?? MAX_SEATS), 'That room is full');
  check(!active(room).some(s => s.name.toLowerCase() === clean.toLowerCase()), 'That name is taken');
  const seat: Seat = { id: randomUUID(), token: randomUUID(), name: clean };
  room.seats.push(seat);
  rooms.set(room.code, room);
  sit(socket, room, seat);
}

function removeSeat(room: Room, seat: Seat) {
  if (seat.played) {
    seat.gone = true;
    if (playing(room)) setState(room, gameOf(room)!.leave(room.state, seat.id));
  } else {
    room.seats = room.seats.filter(s => s !== seat);
  }
  if (seat.socket) seated.delete(seat.socket);
  send(seat.socket, { type: 'left' });
  seat.socket = undefined;
  if (active(room).length) broadcast(room);
  else deleteRoom(room);
}

function newCode(): string {
  const code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
  return rooms.has(code) ? newCode() : code;
}

function findRoom(code: unknown): Room {
  const room = rooms.get(String(code).trim().toUpperCase());
  check(room, 'Room not found');
  return room;
}

function handle(socket: WebSocket, message: Message) {
  const here = seated.get(socket);

  if (!here) {
    switch (message.type) {
      case 'create':
        check(rooms.size < MAX_ROOMS, 'Every room is in use. Try again later');
        return addSeat(socket, { code: newCode(), seats: [], timer: DEFAULT_TIMER, claimTimer: 10 }, message.name);
      case 'join':
        return addSeat(socket, findRoom(message.code), message.name);
      case 'rejoin': {
        const room = findRoom(message.code);
        const seat = active(room).find(s => s.token === message.token);
        check(seat, 'You are no longer in that room');
        if (seat.socket) {
          seated.delete(seat.socket);
          seat.socket.close(4000, 'Opened in another tab');
        }
        return sit(socket, room, seat);
      }
    }
    throw new Error('Join a room first');
  }

  const { room, seat } = here;
  switch (message.type) {
    case 'pick': {
      check(seat === hostOf(room), 'Only the host can choose the game');
      check(!playing(room), 'The game has already started');
      const id = message.game;
      if (id !== null) {
        check(typeof id === 'string' && Object.hasOwn(games, id), 'Choose a game from the list');
        check(active(room).length <= games[id].maxPlayers, 'There are too many players for that game');
      }
      room.gameId = id ?? undefined;
      if (id !== null) room.timer = games[id].defaultTimer ?? DEFAULT_TIMER;
      room.state = undefined; // back to the lobby, if a game just ended
      room.seats = active(room);
      for (const s of room.seats) s.played = false;
      return broadcast(room);
    }
    case 'start':
      check(seat === hostOf(room), 'Only the host can start the game');
      check(!playing(room), 'The game has already started');
      check(room.gameId !== undefined, 'Choose a game first');
      setState(room, gameOf(room)!.newGame(active(room).map(s => s.id), room.state));
      room.seats = [...room.seats.filter(s => s.gone).slice(-MAX_GONE), ...active(room)];
      for (const s of active(room)) s.played = true;
      return broadcast(room);
    case 'timer':
      check(seat === hostOf(room), 'Only the host can change the timer');
      check(!playing(room), 'The game has already started');
      check(TIMERS.includes(message.seconds), 'Choose a time from the list');
      room.timer = message.seconds;
      return broadcast(room);
    case 'claimTimer':
      check(seat === hostOf(room), 'Only the host can change the timer');
      check(!playing(room), 'The game has already started');
      check(CLAIM_TIMERS.includes(message.seconds), 'Choose a time from the list');
      room.claimTimer = message.seconds;
      return broadcast(room);
    case 'remove': {
      check(seat === hostOf(room), 'Only the host can remove players');
      const target = active(room).find(s => s.id === message.player);
      check(target && target !== seat, 'Choose another player');
      return removeSeat(room, target);
    }
    case 'leave':
      return removeSeat(room, seat);
    case 'move':
      check(room.state !== undefined, 'The game has not started');
      check(message.move && typeof message.move === 'object', 'Invalid move');
      setState(room, gameOf(room)!.apply(room.state, seat.id, message.move));
      return broadcast(room);
  }
  throw new Error('You are already in a room');
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

export const server = createServer(async (req, res) => {
  const path = req.url!.split('?')[0];
  const file = path === '/' ? 'index.html' : path.slice(1);
  const type = TYPES[extname(file)];
  try {
    // Only plain file and folder names, and folder names have no dots, so path traversal is impossible.
    check(type && /^([\w-]+\/)*[\w-]+\.\w+$/.test(file), 'Not found');
    const body = await readFile(new URL(`../public/${file}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

const sockets = new WebSocketServer({ server, maxPayload: 4096 });
const unanswered = new WeakSet<WebSocket>();

sockets.on('connection', socket => {
  socket.on('error', () => {}); // 'close' always follows
  socket.on('pong', () => unanswered.delete(socket));
  socket.on('message', data => {
    try {
      handle(socket, JSON.parse(data.toString()));
    } catch (error) {
      send(socket, { type: 'error', message: (error as Error).message });
    }
  });
  socket.on('close', () => {
    const here = seated.get(socket);
    if (!here) return;
    seated.delete(socket);
    here.seat.socket = undefined;
    broadcast(here.room);
  });
});

setInterval(() => {
  for (const socket of sockets.clients) {
    if (unanswered.has(socket)) {
      socket.terminate();
    } else {
      unanswered.add(socket);
      socket.ping();
    }
  }
  for (const room of rooms.values()) {
    if (room.seats.some(s => s.socket)) room.idleSince = undefined;
    else if (Date.now() - (room.idleSince ??= Date.now()) > IDLE_ROOM_MS) deleteRoom(room);
  }
}, PING_MS).unref();

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => console.log(`Listening on http://localhost:${port}`));
}
