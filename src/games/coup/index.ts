import type { Game } from '../../game.ts';
import { alive, apply, newGame, timeOut, type Move, type State } from './engine.ts';

export const coup: Game<State, Move> = {
  minPlayers: 2,
  maxPlayers: 6,
  timers: { turn: { label: 'Turn timer', choices: [0, 10, 15, 20, 25, 30], default: 20 } },
  newGame: players => newGame(players),
  apply: (state, player, move) => apply(state, player, move),
  timeOut: state => timeOut(state),

  leave(state, player) {
    const playing = state.players.some(p => p.id === player && alive(p));
    return playing ? apply(state, player, { type: 'forfeit' }) : state;
  },

  isOver: state => state.phase.name === 'over',

  /** Ignores who has yet to answer, so one answer doesn't restart the clock for the others. */
  decision: ({ turn, phase, pending }) => ({
    key: JSON.stringify([turn, { ...phase, waiting: undefined }, pending]),
    timer: 'turn',
  }),

  /** Leaves out the deck and other players' hands. */
  view: (state, player, nameOf) => ({
    players: state.players.map(p => ({
      id: p.id,
      name: nameOf(p.id),
      coins: p.coins,
      cards: p.hand.length,
      lost: p.lost,
      ...(p.id === player && { hand: p.hand }),
    })),
    deck: state.deck.length,
    turn: state.players[state.turn].id,
    phase: state.phase,
    pending: state.pending,
    events: state.events,
    moves: state.moves,
  }),
};
