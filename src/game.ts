/**
 * What the server needs from a game. Rooms, seats, hosting and the clock are the server's job;
 * it never looks inside State. Games must not import the server or each other.
 *
 * State is plain data. Functions return a new state and leave their input untouched.
 */
export interface Game<State = unknown, Move = unknown> {
  maxPlayers: number;
  /** The turn timer a new room starts with, in seconds. 0 is off. */
  defaultTimer?: number;
  /** Throws if that many players cannot play. `previous` is the room's last game, if it was this one. */
  newGame(players: string[], previous?: State): State;
  /** Throws if the move is illegal. Moves come straight from the browser, so check them fully. */
  apply(state: State, player: string, move: Move): State;
  /** Makes the default choice for whoever the game is waiting on. */
  timeOut(state: State): State;
  /** Carries on without a player who left. They may already be out of the game. */
  leave(state: State, player: string): State;
  isOver(state: State): boolean;
  /** Identifies what is being decided. The clock restarts whenever this changes. */
  decision(state: State): string;
  /** True while the clock should use the room's claim timer, which cannot be turned off, instead of the turn timer. */
  claiming?(state: State): boolean;
  /** Everything one player may see, and nothing that is secret from them. */
  view(state: State, player: string, nameOf: (player: string) => string): object;
}
