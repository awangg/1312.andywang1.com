import { randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { alive, apply, newGame, type Move, type State } from './engine.ts';

const PING_MS = 30_000;
const IDLE_ROOM_MS = 60 * 60_000;
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words

interface Seat {
  id: string; // public
  token: string; // secret: lets this browser rejoin
  name: string;
  socket?: WebSocket;
  gone?: boolean; // left mid-game; kept so the game can still show their name
}

interface Room {
  code: string;
  seats: Seat[];
  game?: State;
  idleSince?: number;
}

type Message =
  | { type: 'create'; name: string }
  | { type: 'join'; code: string; name: string }
  | { type: 'rejoin'; code: string; token: string }
  | { type: 'start' }
  | { type: 'remove'; player: string }
  | { type: 'leave' }
  | { type: 'move'; move: Move };

const rooms = new Map<string, Room>();
const seated = new Map<WebSocket, { room: Room; seat: Seat }>();

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

const send = (socket: WebSocket | undefined, message: object) => socket?.send(JSON.stringify(message));
const active = (room: Room) => room.seats.filter(s => !s.gone);
const playing = (room: Room) => room.game !== undefined && room.game.phase.name !== 'over';

/** The longest-seated player who is online, so a room never gets stuck without a host. */
const hostOf = (room: Room) => active(room).find(s => s.socket) ?? active(room)[0];

/** Everything one player may see: no deck, tokens or other players' hands. */
function view(room: Room, seat: Seat) {
  const { game } = room;
  return {
    type: 'state',
    code: room.code,
    you: seat.id,
    host: hostOf(room).id,
    players: active(room).map(s => ({ id: s.id, name: s.name, online: !!s.socket })),
    game: game && {
      players: game.players.map(p => ({
        id: p.id,
        name: room.seats.find(s => s.id === p.id)!.name,
        coins: p.coins,
        cards: p.hand.length,
        lost: p.lost,
        ...(p.id === seat.id && { hand: p.hand }),
      })),
      deck: game.deck.length,
      turn: game.players[game.turn].id,
      phase: game.phase,
      pending: game.pending,
    },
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
  check(active(room).length < 6, 'That room is full');
  check(!active(room).some(s => s.name.toLowerCase() === clean.toLowerCase()), 'That name is taken');
  const seat: Seat = { id: randomUUID(), token: randomUUID(), name: clean };
  room.seats.push(seat);
  rooms.set(room.code, room);
  sit(socket, room, seat);
}

function removeSeat(room: Room, seat: Seat) {
  if (room.game) {
    seat.gone = true;
    const player = room.game.players.find(p => p.id === seat.id);
    if (playing(room) && player && alive(player)) room.game = apply(room.game, seat.id, { type: 'forfeit' });
  } else {
    room.seats = room.seats.filter(s => s !== seat);
  }
  if (seat.socket) seated.delete(seat.socket);
  send(seat.socket, { type: 'left' });
  seat.socket = undefined;
  if (active(room).length) broadcast(room);
  else rooms.delete(room.code);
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
        return addSeat(socket, { code: newCode(), seats: [] }, message.name);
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
    case 'start':
      check(seat === hostOf(room), 'Only the host can start the game');
      check(!playing(room), 'The game has already started');
      room.game = newGame(active(room).map(s => s.id));
      room.seats = active(room);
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
      check(room.game, 'The game has not started');
      check(message.move && typeof message.move === 'object', 'Invalid move');
      room.game = apply(room.game, seat.id, message.move);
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
    // Only plain file names, at the top level or in assets/, so path traversal is impossible.
    check(type && /^(assets\/)?[\w-]+\.\w+$/.test(file), 'Not found');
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
    else if (Date.now() - (room.idleSince ??= Date.now()) > IDLE_ROOM_MS) rooms.delete(room.code);
  }
}, PING_MS).unref();

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  server.listen(port, () => console.log(`Listening on http://localhost:${port}`));
}
