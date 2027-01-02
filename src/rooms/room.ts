import { randomUUID } from 'node:crypto';
import type { Game } from '../game.ts';
import { check } from '../lib/check.ts';
import { Match, type Options } from './match.ts';

/** Someone's browser, however it is connected. */
export interface Connection {
  readonly address: string;
  send(message: object): void;
  close(code: number, reason: string): void;
  place?: { room: Room; seat: Seat }; // where they are sitting. Only Room changes it
}

export interface Seat {
  readonly id: string; // public
  readonly token: string; // secret: lets this browser rejoin
  readonly name: string;
  connection?: Connection; // missing while they are offline
  history?: unknown; // the last one sent to this connection
}

/**
 * The people in a room, and the game they picked. It knows nothing about any game beyond the Game interface,
 * or about sockets. Its methods refuse what a player can't do, and tell everyone about whatever changed.
 */
export class Room {
  readonly code: string;
  readonly creator: string; // their address
  readonly #games: Record<string, Game>;
  #seats: Seat[] = []; // longest-seated first
  #gameId?: string; // a key of games, once the host has picked one
  #options?: Options; // only set if gameId is
  #match?: Match; // the current or last game, until the host picks again

  constructor(code: string, creator: string, games: Record<string, Game>) {
    this.code = code;
    this.creator = creator;
    this.#games = games;
  }

  get empty() {
    return !this.#seats.length;
  }

  get online() {
    return this.#seats.some(s => s.connection);
  }

  get #game(): Game | undefined {
    return this.#gameId === undefined ? undefined : this.#games[this.#gameId];
  }

  get #playing() {
    return !!this.#match && !this.#match.over;
  }

  /** The longest-seated player who is online, so a room never gets stuck without a host. */
  get #host(): Seat {
    return this.#seats.find(s => s.connection) ?? this.#seats[0];
  }

  // --- Coming and going ---

  join(connection: Connection, name: unknown) {
    const clean = String(name ?? '').trim().slice(0, 20);
    check(clean, 'Enter a name');
    check(!this.#playing, 'That game has already started');
    const places = this.#game?.maxPlayers ?? Math.max(...Object.values(this.#games).map(g => g.maxPlayers));
    check(this.#seats.length < places, 'That room is full');
    check(!this.#seats.some(s => s.name.toLowerCase() === clean.toLowerCase()), 'That name is taken');
    const seat: Seat = { id: randomUUID(), token: randomUUID(), name: clean };
    this.#seats.push(seat);
    this.#sit(connection, seat);
  }

  /** Takes over from wherever else the seat is open. False if nobody here has that token. */
  rejoin(connection: Connection, token: unknown): boolean {
    const seat = this.#seats.find(s => s.token === token);
    if (!seat) return false;
    const old = seat.connection;
    if (old) {
      old.place = undefined;
      old.close(4000, 'Opened in another tab');
    }
    this.#sit(connection, seat);
    return true;
  }

  disconnect(seat: Seat) {
    if (seat.connection) seat.connection.place = undefined;
    seat.connection = undefined;
    this.#broadcast();
  }

  leave(seat: Seat) {
    this.#seats = this.#seats.filter(s => s !== seat);
    this.#guard(() => this.#match?.leave(seat.id));
    if (seat.connection) seat.connection.place = undefined;
    seat.connection?.send({ type: 'left' });
    seat.connection = undefined;
    if (this.empty) this.close();
    else this.#broadcast();
  }

  remove(by: Seat, id: unknown) {
    check(by === this.#host, 'Only the host can remove players');
    const target = this.#seats.find(s => s.id === id);
    check(target && target !== by, 'Choose another player');
    this.leave(target);
  }

  /** Nobody will use this room again. */
  close() {
    this.#match?.stopClock();
  }

  #sit(connection: Connection, seat: Seat) {
    seat.connection = connection;
    seat.history = undefined;
    connection.place = { room: this, seat };
    const games = Object.fromEntries(Object.entries(this.#games).map(([id, { minPlayers, maxPlayers }]) => [id, { minPlayers, maxPlayers }]));
    connection.send({ type: 'joined', code: this.code, token: seat.token, games });
    this.#broadcast();
  }

  // --- Choosing a game ---

  /** Null goes back to choosing. Picking the same game again starts it afresh. */
  pick(by: Seat, id: unknown) {
    this.#checkHost(by, 'choose the game');
    if (id !== null) {
      check(typeof id === 'string' && Object.hasOwn(this.#games, id), 'Choose a game from the list');
      check(this.#seats.length <= this.#games[id].maxPlayers, 'There are too many players for that game');
    }
    this.#gameId = id ?? undefined;
    const game = this.#game;
    this.#options = game && {
      timers: Object.fromEntries(Object.entries(game.timers).map(([name, timer]) => [name, timer.default])),
      settings: game.settings,
    };
    this.#endMatch();
    this.#broadcast();
  }

  setTimer(by: Seat, name: unknown, seconds: unknown) {
    this.#checkHost(by, 'change the timer');
    check(this.#game, 'Choose a game first');
    const { timers } = this.#game;
    check(typeof name === 'string' && Object.hasOwn(timers, name) && timers[name].choices.includes(seconds as number), 'Choose a time from the list');
    this.#options = { ...this.#options!, timers: { ...this.#options!.timers, [name]: seconds as number } };
    this.#broadcast();
  }

  /** Only needs the settings to change. */
  changeSettings(by: Seat, changes: unknown) {
    this.#checkHost(by, 'change the settings');
    const settings = this.#options?.settings;
    check(settings, 'This game has no settings');
    const entries = Object.entries(changes ?? {});
    check(entries.every(([id, on]) => Object.hasOwn(settings, id) && typeof on === 'boolean'), 'Choose a setting from the list');
    this.#options = { ...this.#options!, settings: { ...settings, ...Object.fromEntries(entries) } };
    this.#broadcast();
  }

  #checkHost(seat: Seat, what: string) {
    check(seat === this.#host, `Only the host can ${what}`);
    check(!this.#playing, 'The game has already started');
  }

  // --- Playing ---

  start(by: Seat) {
    this.#checkHost(by, 'start the game');
    check(this.#game, 'Choose a game first');
    check(this.#seats.length >= this.#game.minPlayers, `You need at least ${this.#game.minPlayers} players`);
    const ranOut = () => this.#guard(() => {
      this.#match!.timeOut();
      this.#broadcast();
    });
    this.#match = new Match(this.#game, this.#seats, this.#options!, ranOut, this.#match);
    this.#broadcast();
  }

  move(seat: Seat, move: unknown) {
    check(this.#match, 'The game has not started');
    check(move && typeof move === 'object', 'Invalid move');
    this.#match.move(seat.id, move);
    this.#broadcast();
  }

  /** After a bug in a game, ends only that game, so that the room and the server can carry on. */
  fail(error: unknown) {
    console.error(`${this.#gameId} failed:`, error);
    this.#endMatch();
    this.#broadcast();
    for (const s of this.#seats) s.connection?.send({ type: 'error', message: 'Something went wrong, so the game ended' });
  }

  /** Runs something the game has no reason to refuse, so any error is a bug in it. */
  #guard(run: () => void) {
    try {
      run();
    } catch (error) {
      this.fail(error);
    }
  }

  #endMatch() {
    this.#match?.stopClock();
    this.#match = undefined;
  }

  // --- Telling everyone ---

  #broadcast() {
    if (this.#match) this.#guard(() => this.#sendViews());
    else this.#sendViews();
  }

  #sendViews() {
    const history = this.#match?.history;
    const views = this.#seats.map(seat => ({ seat, view: this.#view(seat) })); // all of them first, in case one fails
    for (const { seat, view } of views) {
      seat.connection?.send({ ...view, ...(history !== seat.history && { history }) });
      seat.history = history;
    }
  }

  /** Everything one player may see: no tokens, and only their own view of the game. */
  #view(seat: Seat) {
    return {
      type: 'state',
      code: this.code,
      you: seat.id,
      host: this.#host.id,
      players: this.#seats.map(s => ({ id: s.id, name: s.name, online: !!s.connection })),
      timers: this.#game && Object.entries(this.#game.timers).map(([name, { label, choices }]) =>
        ({ name, label, choices, seconds: this.#options!.timers[name] })),
      settings: this.#options?.settings,
      clock: this.#match?.clock,
      gameId: this.#gameId,
      game: this.#match?.view(seat.id),
    };
  }
}
