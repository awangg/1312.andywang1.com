import { Refusal, check } from '../lib/check.ts';
import type { Registry } from './registry.ts';
import type { Connection } from './room.ts';

/** What browsers send. Nothing has checked the unknown fields yet, so whatever uses them must. */
type Message =
  | { type: 'create'; name: unknown }
  | { type: 'join'; code: unknown; name: unknown }
  | { type: 'rejoin'; code: unknown; token: unknown }
  | { type: 'pick'; game: unknown }
  | { type: 'start' }
  | { type: 'turnTimer' | 'claimTimer'; seconds: unknown }
  | { type: 'settings'; settings: unknown }
  | { type: 'remove'; player: unknown }
  | { type: 'leave' }
  | { type: 'move'; move: unknown };

/** Does what a browser asked, or tells it why not. */
export function receive(rooms: Registry, connection: Connection, data: string) {
  const room = connection.place?.room;
  try {
    handle(rooms, connection, parse(data));
  } catch (error) {
    if (error instanceof Refusal) return connection.send({ type: 'error', message: error.message });
    if (room) return room.fail(error);
    console.error('A message failed:', error);
    connection.send({ type: 'error', message: 'Something went wrong' });
  }
}

function parse(data: string): Message {
  let message;
  try {
    message = JSON.parse(data);
  } catch {}
  check(message && typeof message === 'object', 'Invalid message');
  return message;
}

function handle(rooms: Registry, connection: Connection, message: Message) {
  if (!connection.place) {
    switch (message.type) {
      case 'create': return rooms.create(connection, message.name);
      case 'join': return rooms.join(connection, message.code, message.name);
      case 'rejoin': return rooms.rejoin(connection, message.code, message.token);
    }
    throw new Refusal('Join a room first');
  }

  const { room, seat } = connection.place;
  switch (message.type) {
    case 'pick': return room.pick(seat, message.game);
    case 'start': return room.start(seat);
    case 'turnTimer':
    case 'claimTimer': return room.setTimer(seat, message.type, message.seconds);
    case 'settings': return room.changeSettings(seat, message.settings);
    case 'remove': return room.remove(seat, message.player);
    case 'move': return room.move(seat, message.move);
    case 'leave':
      room.leave(seat);
      if (room.empty) rooms.close(room);
      return;
  }
  throw new Refusal('You are already in a room');
}
