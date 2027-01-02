import { randomInt } from 'node:crypto';
import type { Game } from '../game.ts';
import { check } from '../lib/check.ts';
import { Room, type Connection } from './room.ts';

const MAX_ROOMS = 3;
const MAX_ROOMS_EACH = 2; // per address, so nobody can take every room
const MAX_WRONG_CODES = 20; // per address and minute, so codes can't be found by trying them all
const IDLE_ROOM_MS = 10 * 60_000; // short, because an abandoned room takes up a place
const CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ'; // no vowels, so no accidental words

/** Every open room, and the ways into one. */
export class Registry {
  readonly #games: Record<string, Game>;
  readonly #rooms = new Map<string, Room>(); // by code
  readonly #idleSince = new Map<Room, number>();
  readonly #wrongCodes = new Map<string, number>(); // by address, in the current minute

  constructor(games: Record<string, Game>) {
    this.#games = games;
  }

  create(connection: Connection, name: unknown) {
    const { address } = connection;
    check(this.#rooms.size < MAX_ROOMS, 'Every room is in use. Try again later');
    check([...this.#rooms.values()].filter(r => r.creator === address).length < MAX_ROOMS_EACH, 'You have too many rooms open. Close one first');
    const room = new Room(this.#newCode(), address, this.#games);
    room.join(connection, name);
    this.#rooms.set(room.code, room); // only now, in case the name was refused
  }

  join(connection: Connection, code: unknown, name: unknown) {
    const { address } = connection;
    const wrong = this.#wrongCodes.get(address) ?? 0;
    check(wrong < MAX_WRONG_CODES, 'Too many wrong codes. Try again in a minute');
    const room = this.#find(code);
    if (!room) this.#wrongCodes.set(address, wrong + 1);
    check(room, 'Room not found');
    room.join(connection, name);
  }

  /** Not limited, since a refusal makes the browser forget its seat. So it must not tell whether the room exists. */
  rejoin(connection: Connection, code: unknown, token: unknown) {
    check(this.#find(code)?.rejoin(connection, token), 'You are no longer in that room');
  }

  close(room: Room) {
    room.close();
    this.#rooms.delete(room.code);
    this.#idleSince.delete(room);
  }

  /** Closes rooms that everyone has been away from for a while. Call it now and then. */
  closeIdle() {
    const now = Date.now();
    for (const room of this.#rooms.values()) {
      const since = this.#idleSince.get(room) ?? now;
      if (room.online) this.#idleSince.delete(room);
      else if (now - since > IDLE_ROOM_MS) this.close(room);
      else this.#idleSince.set(room, since);
    }
  }

  /** Call it every minute. */
  forgetWrongCodes() {
    this.#wrongCodes.clear();
  }

  #find(code: unknown) {
    return this.#rooms.get(String(code).trim().toUpperCase());
  }

  #newCode(): string {
    const code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    return this.#rooms.has(code) ? this.#newCode() : code;
  }
}
