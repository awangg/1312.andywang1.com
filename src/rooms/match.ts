import type { Game } from '../game.ts';

/** What the host chose for a game. */
export interface Options {
  turnTimer: number; // in seconds, like claimTimer; 0 is off
  claimTimer?: number;
  settings?: Record<string, boolean>; // all of the game's, if it has any
}

/** One game, from its start until the next one. Nothing else touches a game's state or its clock. */
export class Match {
  readonly #game: Game;
  readonly #options: Options;
  readonly #names: Map<string, string>; // by player id, including whoever has left
  readonly #ranOut: () => void;
  #state: unknown;
  #clock?: { total: number; endsAt: number; timeout: NodeJS.Timeout }; // in ms

  /** Follows on from `previous` if it was the same game. `ranOut` is called when a decision takes too long. */
  constructor(game: Game, players: { id: string; name: string }[], options: Options, ranOut: () => void, previous?: Match) {
    this.#game = game;
    this.#options = options;
    this.#ranOut = ranOut;
    this.#names = new Map([...previous ? previous.#names : [], ...players.map(p => [p.id, p.name] as const)]);
    this.#state = game.newGame(players.map(p => p.id), previous && previous.#state, options.settings);
    this.#startClock();
  }

  get over(): boolean {
    return this.#game.isOver(this.#state);
  }

  /** Time left, not a time of day, since devices disagree on it. */
  get clock() {
    return this.#clock && { total: this.#clock.total, left: this.#clock.endsAt - Date.now() };
  }

  /** The same object for as long as nothing in it changes. */
  get history(): object | undefined {
    return this.#game.history?.(this.#state);
  }

  view(player: string): object {
    return this.#game.view(this.#state, player, id => this.#names.get(id) ?? 'Someone');
  }

  move(player: string, move: unknown) {
    this.#advance(this.#game.apply(this.#state, player, move));
  }

  timeOut() {
    this.#advance(this.#game.timeOut(this.#state));
  }

  leave(player: string) {
    if (!this.over) this.#advance(this.#game.leave(this.#state, player));
  }

  stopClock() {
    clearTimeout(this.#clock?.timeout);
    this.#clock = undefined;
  }

  /** The clock only restarts if there is something new to decide. */
  #advance(state: unknown) {
    const same = this.#game.decision(this.#state) === this.#game.decision(state);
    this.#state = state;
    if (!same) this.#startClock();
  }

  #startClock() {
    this.stopClock();
    const { turnTimer, claimTimer } = this.#options;
    const seconds = this.#game.claiming?.(this.#state) ? claimTimer : turnTimer;
    if (!seconds || this.over) return;
    const total = seconds * 1000;
    this.#clock = { total, endsAt: Date.now() + total, timeout: setTimeout(this.#ranOut, total).unref() };
  }
}
